import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  fetchWebChatContacts,
  fetchWebChatConversations,
  fetchWebChatMessagesWithMeta,
  markWebChatRead,
  openWebDirectConversation,
  sendWebChatMessage,
  sendWebChatTyping,
  subscribeWebChatStream,
  type AuthUser,
  type WebChatConversation,
  type WebChatMessage,
  type WebChatParticipant,
} from '../services/api';

interface WebDirectMessageDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser?: AuthUser | null;
  onShowToast?: (message: string, type?: 'success' | 'error' | 'info') => void;
  onUnreadCountChange?: (totalUnread: number) => void;
}

type LocalMessage = WebChatMessage & {
  _localStatus?: 'sending' | 'failed';
};

type RoleFilterValue = 'ALL' | 'dinas' | 'penyuluh' | 'petani' | 'admin' | 'superadmin';

const ROLE_LABELS: Record<string, string> = {
  superadmin: 'Super Admin',
  dinas: 'Dinas Pertanian',
  penyuluh: 'Penyuluh BPP',
  admin: 'Penjual / Mitra Tani',
  petani: 'Petani Desa',
  pembeli: 'Pembeli',
};

function getConvTimestamp(conv: WebChatConversation): number {
  const raw = conv.last_message?.created_at || conv.updated_at;
  if (!raw) return 0;
  const ms = new Date(raw).getTime();
  return Number.isNaN(ms) ? 0 : ms;
}

function sortConversationsByLatest(list: WebChatConversation[]): WebChatConversation[] {
  return [...list].sort((a, b) => getConvTimestamp(b) - getConvTimestamp(a));
}

function mergeIncomingMessage(prev: LocalMessage[], incoming: WebChatMessage): LocalMessage[] {
  if (prev.some((m) => m.id === incoming.id)) {
    return prev;
  }
  const tempIdx = prev.findIndex(
    (m) =>
      m.id.startsWith('temp-') &&
      m.sender_id === incoming.sender_id &&
      m.body === incoming.body
  );
  if (tempIdx !== -1) {
    const next = [...prev];
    next[tempIdx] = incoming;
    return next;
  }
  return [...prev, incoming];
}

export const WebDirectMessageDrawer: React.FC<WebDirectMessageDrawerProps> = ({
  isOpen,
  onClose,
  currentUser,
  onShowToast,
  onUnreadCountChange,
}) => {
  const isDinas =
    currentUser?.role?.toLowerCase() === 'dinas' || currentUser?.role_id === 5;
  const isSuperAdmin =
    currentUser?.role?.toLowerCase() === 'superadmin' || currentUser?.role_id === 6;

  const [conversations, setConversations] = useState<WebChatConversation[]>([]);
  const [contacts, setContacts] = useState<WebChatParticipant[]>([]);
  const [roleFilter, setRoleFilter] = useState<RoleFilterValue>('ALL');
  const [contactQuery, setContactQuery] = useState<string>('');
  const [searchedContacts, setSearchedContacts] = useState<WebChatParticipant[]>([]);
  const [isSearchingContacts, setIsSearchingContacts] = useState<boolean>(false);
  const [activeConv, setActiveConv] = useState<WebChatConversation | null>(null);
  const [messages, setMessages] = useState<LocalMessage[]>([]);
  const [otherLastReadAt, setOtherLastReadAt] = useState<string | null>(null);
  const [onlineUserIds, setOnlineUserIds] = useState<Set<string>>(new Set());
  const [typingByConv, setTypingByConv] = useState<Record<string, string>>({});
  const [draft, setDraft] = useState<string>('');
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [isLoadingMessages, setIsLoadingMessages] = useState<boolean>(false);
  const [isSending, setIsSending] = useState<boolean>(false);

  const isOpenRef = useRef<boolean>(isOpen);
  const activeConvRef = useRef<WebChatConversation | null>(activeConv);
  const currentUserRef = useRef<AuthUser | null | undefined>(currentUser);
  const typingTimersRef = useRef<Record<string, number>>({});
  const lastTypingSentRef = useRef<number>(0);
  const idleTypingTimerRef = useRef<number | null>(null);
  const searchDebounceRef = useRef<number | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const onShowToastRef = useRef(onShowToast);

  useEffect(() => {
    isOpenRef.current = isOpen;
  }, [isOpen]);

  useEffect(() => {
    activeConvRef.current = activeConv;
  }, [activeConv]);

  useEffect(() => {
    currentUserRef.current = currentUser;
  }, [currentUser]);

  useEffect(() => {
    onShowToastRef.current = onShowToast;
  }, [onShowToast]);

  useEffect(() => {
    const total = conversations.reduce((sum, c) => sum + (c.unread_count || 0), 0);
    onUnreadCountChange?.(total);
  }, [conversations, onUnreadCountChange]);

  useEffect(() => {
    if (isOpen && messages.length > 0) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [isOpen, messages.length]);

  const roleFilterOptions = useMemo<
    { id: RoleFilterValue; label: string; icon: string }[]
  >(() => {
    if (isSuperAdmin) {
      return [
        { id: 'ALL', label: 'Semua', icon: 'forum' },
        { id: 'dinas', label: 'Dinas Pertanian', icon: 'account_balance' },
        { id: 'penyuluh', label: 'Penyuluh BPP', icon: 'agriculture' },
        { id: 'admin', label: 'Penjual', icon: 'storefront' },
        { id: 'petani', label: 'Petani Desa', icon: 'person' },
      ];
    }
    if (isDinas) {
      return [
        { id: 'ALL', label: 'Semua', icon: 'forum' },
        { id: 'penyuluh', label: 'Penyuluh BPP', icon: 'agriculture' },
        { id: 'superadmin', label: 'Super Admin', icon: 'admin_panel_settings' },
      ];
    }
    return [
      { id: 'ALL', label: 'Semua', icon: 'forum' },
      { id: 'dinas', label: 'Dinas Pertanian', icon: 'account_balance' },
      { id: 'petani', label: 'Petani Desa', icon: 'person' },
      { id: 'admin', label: 'Penjual', icon: 'storefront' },
    ];
  }, [isDinas, isSuperAdmin]);

  const filterByRoleVisibility = useCallback(
    (list: WebChatParticipant[], activeRoleFilter: RoleFilterValue = 'ALL') => {
      const base = isSuperAdmin
        ? list
        : isDinas
          ? list.filter(
              (c) =>
                ['penyuluh', 'superadmin'].includes(c.role) ||
                c.role_id === 2 ||
                c.role_id === 6
            )
          : list.filter((c) =>
              ['dinas', 'penyuluh', 'petani', 'admin', 'superadmin'].includes(c.role)
            );
      if (activeRoleFilter === 'ALL') return base;
      return base.filter((c) => c.role?.toLowerCase() === activeRoleFilter);
    },
    [isDinas, isSuperAdmin]
  );

  const loadInbox = useCallback(
    async (silent = false) => {
      if (!currentUserRef.current) return;
      if (!silent) setIsLoading(true);
      try {
        const [convs, ctcs] = await Promise.all([
          fetchWebChatConversations(),
          fetchWebChatContacts(),
        ]);
        const directOnly = sortConversationsByLatest(
          convs.filter((c) => c.type !== 'ORDER')
        );
        setConversations(directOnly);
        setContacts(ctcs);

        setOnlineUserIds((prev) => {
          const next = new Set(prev);
          for (const c of directOnly) {
            if (c.other_online && c.other_participant?.id) {
              next.add(c.other_participant.id);
            }
          }
          for (const u of ctcs) {
            if (u.online) {
              next.add(u.id);
            }
          }
          return next;
        });

        setActiveConv((prev) => {
          if (prev && directOnly.some((c) => c.id === prev.id)) {
            return directOnly.find((c) => c.id === prev.id) || prev;
          }
          return directOnly[0] || null;
        });
      } catch (err) {
        if (!silent) {
          onShowToastRef.current?.(
            err instanceof Error ? err.message : 'Gagal memuat kotak masuk DM.',
            'error'
          );
        }
      } finally {
        if (!silent) setIsLoading(false);
      }
    },
    []
  );

  const loadMessages = useCallback(async (convId: string, silent = false) => {
    if (!silent) setIsLoadingMessages(true);
    try {
      const result = await fetchWebChatMessagesWithMeta(convId);
      setMessages(result.messages);
      setOtherLastReadAt(result.other_last_read_at);
      setConversations((prev) =>
        prev.map((c) => (c.id === convId ? { ...c, unread_count: 0 } : c))
      );
    } catch (err) {
      if (!silent) {
        onShowToastRef.current?.(
          err instanceof Error ? err.message : 'Gagal memuat riwayat pesan.',
          'error'
        );
      }
    } finally {
      if (!silent) setIsLoadingMessages(false);
    }
  }, []);

  useEffect(() => {
    if (currentUser) {
      void loadInbox(false);
    } else {
      setConversations([]);
      setContacts([]);
      setSearchedContacts([]);
      setContactQuery('');
      setRoleFilter('ALL');
      setActiveConv(null);
      setMessages([]);
    }
  }, [currentUser, loadInbox]);

  useEffect(() => {
    if (isOpen && currentUser) {
      void loadInbox(true);
    }
  }, [isOpen, currentUser, loadInbox]);

  useEffect(() => {
    if (isOpen && activeConv) {
      setOtherLastReadAt(activeConv.other_last_read_at ?? null);
      void loadMessages(activeConv.id, false);
    } else if (!activeConv) {
      setMessages([]);
      setOtherLastReadAt(null);
    }
  }, [isOpen, activeConv?.id, loadMessages]);

  // Persistent real-time SSE stream while user is logged in
  useEffect(() => {
    if (!currentUser?.id) return;

    const unsubscribe = subscribeWebChatStream({
      onEvent: (event) => {
        const myId = currentUserRef.current?.id;
        if (event.type === 'chat:connected') {
          setOnlineUserIds(new Set(event.data.online_user_ids || []));
          if (isOpenRef.current) {
            void loadInbox(true);
            if (activeConvRef.current) {
              void loadMessages(activeConvRef.current.id, true);
            }
          }
          return;
        }

        if (event.type === 'chat:presence') {
          setOnlineUserIds((prev) => {
            const next = new Set(prev);
            if (event.data.online) {
              next.add(event.data.user_id);
            } else {
              next.delete(event.data.user_id);
            }
            return next;
          });
          return;
        }

        if (event.type === 'chat:typing') {
          const { conversation_id, user_id, user_name, is_typing } = event.data;
          if (user_id === myId) return;
          if (typingTimersRef.current[conversation_id]) {
            window.clearTimeout(typingTimersRef.current[conversation_id]);
            delete typingTimersRef.current[conversation_id];
          }
          setTypingByConv((prev) => {
            const next = { ...prev };
            if (is_typing) {
              next[conversation_id] = user_name || 'Sedang mengetik';
            } else {
              delete next[conversation_id];
            }
            return next;
          });
          if (is_typing) {
            typingTimersRef.current[conversation_id] = window.setTimeout(() => {
              setTypingByConv((prev) => {
                const next = { ...prev };
                delete next[conversation_id];
                return next;
              });
            }, 3500);
          }
          return;
        }

        if (event.type === 'chat:read') {
          const { conversation_id, reader_id, read_at } = event.data;
          if (reader_id === myId) {
            setConversations((prev) =>
              prev.map((c) => (c.id === conversation_id ? { ...c, unread_count: 0 } : c))
            );
            return;
          }
          if (activeConvRef.current?.id === conversation_id) {
            setOtherLastReadAt(read_at);
          }
          setConversations((prev) =>
            prev.map((c) =>
              c.id === conversation_id ? { ...c, other_last_read_at: read_at } : c
            )
          );
          return;
        }

        if (event.type === 'chat:message') {
          const msg = event.data.message;
          const isActiveThread =
            isOpenRef.current && activeConvRef.current?.id === msg.conversation_id;

          if (msg.sender_id !== myId) {
            setTypingByConv((prev) => {
              if (!prev[msg.conversation_id]) return prev;
              const next = { ...prev };
              delete next[msg.conversation_id];
              return next;
            });
          }

          if (isActiveThread) {
            setMessages((prev) => mergeIncomingMessage(prev, msg));
            if (msg.sender_id !== myId) {
              void markWebChatRead(msg.conversation_id);
            }
          } else if (!isOpenRef.current && msg.sender_id !== myId) {
            const preview = msg.body.length > 55 ? `${msg.body.slice(0, 55)}...` : msg.body;
            onShowToastRef.current?.(`Pesan DM dari ${msg.sender_name}: "${preview}"`, 'info');
          }

          let foundConversation = false;
          setConversations((prev) => {
            const idx = prev.findIndex((c) => c.id === msg.conversation_id);
            if (idx === -1) return prev;
            foundConversation = true;
            const current = prev[idx];
            const nextUnread =
              msg.sender_id !== myId && !isActiveThread
                ? (current.unread_count || 0) + 1
                : isActiveThread
                  ? 0
                  : current.unread_count || 0;
            const updated: WebChatConversation = {
              ...current,
              last_message: msg,
              updated_at: msg.created_at,
              unread_count: nextUnread,
            };
            const remaining = prev.filter((c) => c.id !== msg.conversation_id);
            return sortConversationsByLatest([updated, ...remaining]);
          });

          if (!foundConversation) {
            void loadInbox(true);
          }
        }
      },
    });

    return () => {
      unsubscribe();
      Object.values(typingTimersRef.current).forEach((t) => window.clearTimeout(t));
      typingTimersRef.current = {};
      if (searchDebounceRef.current !== null) {
        window.clearTimeout(searchDebounceRef.current);
      }
    };
  }, [currentUser?.id, loadInbox, loadMessages]);

  const roleUnreadCounts = useMemo(() => {
    const counts: Record<string, number> = { ALL: 0 };
    for (const c of conversations) {
      const u = c.unread_count || 0;
      counts.ALL += u;
      const role = c.other_participant?.role?.toLowerCase();
      if (role) {
        counts[role] = (counts[role] || 0) + u;
      }
    }
    return counts;
  }, [conversations]);

  const filteredConversations = useMemo(() => {
    const sorted = sortConversationsByLatest(conversations);
    if (roleFilter === 'ALL') return sorted;
    return sorted.filter(
      (c) => c.other_participant?.role?.toLowerCase() === roleFilter
    );
  }, [conversations, roleFilter]);

  const runContactSearch = useCallback(
    (value: string, activeRole: RoleFilterValue) => {
      setContactQuery(value);
      if (searchDebounceRef.current !== null) {
        window.clearTimeout(searchDebounceRef.current);
        searchDebounceRef.current = null;
      }

      const trimmed = value.trim();
      if (!trimmed) {
        setSearchedContacts([]);
        setIsSearchingContacts(false);
        return;
      }

      const q = trimmed.toLowerCase();
      const visibleContacts = filterByRoleVisibility(contacts, activeRole);
      const localHits = visibleContacts.filter(
        (c) =>
          c.full_name.toLowerCase().includes(q) ||
          c.email.toLowerCase().includes(q) ||
          (c.village_name || '').toLowerCase().includes(q) ||
          (ROLE_LABELS[c.role] || c.role).toLowerCase().includes(q)
      );
      setSearchedContacts(localHits);
      setIsSearchingContacts(true);

      searchDebounceRef.current = window.setTimeout(() => {
        void (async () => {
          try {
            const remote = await fetchWebChatContacts(
              trimmed,
              activeRole === 'ALL' ? undefined : activeRole
            );
            setSearchedContacts(filterByRoleVisibility(remote, activeRole));
          } catch {
            // Keep local hits if network search fails
          } finally {
            setIsSearchingContacts(false);
          }
        })();
      }, 250);
    },
    [contacts, filterByRoleVisibility]
  );

  const handleSelectRoleFilter = (nextRole: RoleFilterValue) => {
    setRoleFilter(nextRole);
    if (contactQuery.trim().length > 0) {
      runContactSearch(contactQuery, nextRole);
    }
  };

  const handleOpenContact = async (payload: {
    target_user_id?: string;
    target_role?: string;
    title: string;
  }) => {
    try {
      const conv = await openWebDirectConversation(payload);
      setContactQuery('');
      setSearchedContacts([]);
      await loadInbox(true);
      setActiveConv(conv);
    } catch (err) {
      onShowToast?.(
        err instanceof Error ? err.message : 'Gagal membuka ruang obrolan DM.',
        'error'
      );
    }
  };

  const handleDraftChange = (value: string) => {
    setDraft(value);
    if (!activeConv) return;
    const convId = activeConv.id;
    const now = Date.now();

    if (value.trim().length > 0 && now - lastTypingSentRef.current > 2400) {
      lastTypingSentRef.current = now;
      void sendWebChatTyping(convId, true);
    }

    if (idleTypingTimerRef.current !== null) {
      window.clearTimeout(idleTypingTimerRef.current);
    }
    if (value.trim().length === 0) {
      void sendWebChatTyping(convId, false);
    } else {
      idleTypingTimerRef.current = window.setTimeout(() => {
        void sendWebChatTyping(convId, false);
      }, 2000);
    }
  };

  const handleSend = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!activeConv || !draft.trim() || isSending || !currentUser) return;
    const convId = activeConv.id;
    const text = draft.trim();
    const tempId = `temp-${Date.now()}`;

    if (idleTypingTimerRef.current !== null) {
      window.clearTimeout(idleTypingTimerRef.current);
      idleTypingTimerRef.current = null;
    }
    void sendWebChatTyping(convId, false);

    const optimistic: LocalMessage = {
      id: tempId,
      conversation_id: convId,
      sender_id: currentUser.id,
      sender_name: currentUser.full_name || 'Anda',
      sender_role: currentUser.role,
      message_type: 'TEXT',
      body: text,
      created_at: new Date().toISOString(),
      _localStatus: 'sending',
    };

    setMessages((prev) => [...prev, optimistic]);
    setDraft('');
    setIsSending(true);

    try {
      const created = await sendWebChatMessage(convId, text);
      setMessages((prev) => {
        if (prev.some((m) => m.id === created.id)) {
          return prev.filter((m) => m.id !== tempId);
        }
        return prev.map((m) => (m.id === tempId ? created : m));
      });
      setConversations((prev) => {
        const current = prev.find((c) => c.id === convId);
        if (!current) return prev;
        const updated: WebChatConversation = {
          ...current,
          last_message: created,
          updated_at: created.created_at,
        };
        return sortConversationsByLatest([updated, ...prev.filter((c) => c.id !== convId)]);
      });
    } catch (err) {
      setMessages((prev) =>
        prev.map((m) => (m.id === tempId ? { ...m, _localStatus: 'failed' } : m))
      );
      onShowToast?.(
        err instanceof Error ? err.message : 'Gagal mengirim pesan DM.',
        'error'
      );
    } finally {
      setIsSending(false);
    }
  };

  if (!isOpen) return null;

  const activeOtherId = activeConv?.other_participant?.id;
  const isOtherOnline = Boolean(
    activeOtherId && (onlineUserIds.has(activeOtherId) || activeConv?.other_online)
  );
  const isOtherTyping = Boolean(activeConv && typingByConv[activeConv.id]);
  const searchPlaceholder =
    roleFilter === 'ALL'
      ? 'Cari petani, penyuluh, penjual, atau desa terdaftar...'
      : `Cari ${ROLE_LABELS[roleFilter] || roleFilter} terdaftar...`;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-[1px]">
      <div className="w-full max-w-3xl bg-lt-surface-card h-full shadow-md border-l border-lt-border flex flex-col">
        {/* Header */}
        <div className="px-5 py-4 bg-lt-surface-card border-b border-lt-border border-l-4 border-l-lt-primary flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-lt-primary-tint text-lt-primary flex items-center justify-center">
              <span className="material-symbols-outlined text-[20px]">forum</span>
            </div>
            <div>
              <h2 className="text-[15px] font-extrabold text-lt-neutral leading-tight">
                Pesan Langsung (DM) 6-Role Terpadu
              </h2>
              <p className="text-[11px] text-lt-neutral-muted">
                {isSuperAdmin
                  ? 'Komando langsung Super Admin ↔ Dinas Pertanian, Penyuluh BPP, & Penjual'
                  : isDinas
                    ? 'Koordinasi langsung Dinas Pertanian ↔ Penyuluh BPP Kab. Sumenep & Super Admin'
                    : 'Koordinasi langsung Penyuluh ↔ Dinas Pertanian, Petani Desa, & Penjual'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg bg-lt-surface-canvas hover:bg-lt-error-tint text-lt-neutral-muted hover:text-lt-error border border-lt-border transition-colors"
            title="Tutup"
          >
            <span className="material-symbols-outlined text-[18px]">close</span>
          </button>
        </div>

        {/* Role Filter Toggles & Real-Time Contact Search */}
        <div className="px-5 py-3 bg-lt-surface-canvas border-b border-lt-border space-y-2.5">
          <div className="text-[10.5px] font-extrabold uppercase tracking-wider text-lt-primary">
            Filter Role &amp; Pencarian Kontak Koordinasi
          </div>
          <div className="flex flex-wrap gap-2">
            {roleFilterOptions.map((opt) => {
              const selected = roleFilter === opt.id;
              const unread = roleUnreadCounts[opt.id] || 0;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handleSelectRoleFilter(opt.id)}
                  className={`px-3 py-1.5 rounded-xl text-[11.5px] font-bold flex items-center gap-1.5 border transition-colors ${
                    selected
                      ? 'bg-lt-primary text-white border-lt-primary'
                      : 'bg-lt-surface-card text-lt-neutral border-lt-border hover:border-lt-primary'
                  }`}
                >
                  <span className="material-symbols-outlined text-[15px]">{opt.icon}</span>
                  <span>{opt.label}</span>
                  {unread > 0 && (
                    <span
                      className={`px-1.5 py-0.5 rounded-full text-[9.5px] font-extrabold leading-none ${
                        selected
                          ? 'bg-white text-lt-primary'
                          : 'bg-lt-error text-white'
                      }`}
                    >
                      {unread > 99 ? '99+' : unread}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Real-Time Registered Contact Search */}
          <div className="relative">
            <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-lt-neutral-subtle text-[18px]">
              search
            </span>
            <input
              type="text"
              value={contactQuery}
              onChange={(e) => runContactSearch(e.target.value, roleFilter)}
              placeholder={searchPlaceholder}
              className="w-full h-9 pl-9 pr-9 rounded-xl bg-lt-surface-card border border-lt-border text-[12px] text-lt-neutral placeholder-lt-neutral-subtle focus:border-lt-primary focus:ring-2 focus:ring-lt-primary/15 outline-none transition-all"
            />
            {contactQuery.length > 0 && (
              <button
                type="button"
                onClick={() => runContactSearch('', roleFilter)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-lt-neutral-subtle hover:text-lt-neutral"
                title="Bersihkan pencarian"
              >
                <span className="material-symbols-outlined text-[16px]">close</span>
              </button>
            )}
          </div>

          {contactQuery.trim().length > 0 && (
            <div className="max-h-48 overflow-y-auto rounded-xl bg-lt-surface-card border border-lt-border divide-y divide-lt-surface-canvas">
              {isSearchingContacts && searchedContacts.length === 0 ? (
                <div className="px-3.5 py-2.5 text-[11.5px] text-lt-neutral-muted">
                  Mencari kontak terdaftar...
                </div>
              ) : searchedContacts.length === 0 ? (
                <div className="px-3.5 py-2.5 text-[11.5px] text-lt-neutral-muted">
                  Tidak ada kontak terdaftar untuk &ldquo;{contactQuery.trim()}&rdquo;.
                </div>
              ) : (
                searchedContacts.map((c) => {
                  const peerOnline = Boolean(c.online || onlineUserIds.has(c.id));
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() =>
                        void handleOpenContact({
                          target_user_id: c.id,
                          title: `DM — ${c.full_name}`,
                        })
                      }
                      className="w-full px-3.5 py-2 text-left hover:bg-lt-primary-tint/50 flex items-center justify-between gap-2 transition-colors"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`w-2 h-2 rounded-full flex-shrink-0 ${
                            peerOnline ? 'bg-lt-primary' : 'bg-lt-neutral-subtle/40'
                          }`}
                        />
                        <div className="min-w-0">
                          <div className="text-[12px] font-bold text-lt-neutral truncate">
                            {c.full_name}
                          </div>
                          <div className="text-[10.5px] text-lt-neutral-muted truncate">
                            {c.village_name ? `${c.village_name} · ` : ''}
                            {c.email}
                          </div>
                        </div>
                      </div>
                      <span className="px-2 py-0.5 rounded-md bg-lt-primary-tint text-lt-primary-dark text-[10px] font-bold flex-shrink-0">
                        {ROLE_LABELS[c.role] || c.role}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          )}
        </div>

        {/* Body Split: Conversation List + Thread */}
        <div className="flex-1 grid grid-cols-1 md:grid-cols-12 min-h-0">
          {/* Conversations sidebar */}
          <div className="md:col-span-5 border-r border-lt-border overflow-y-auto divide-y divide-lt-surface-canvas">
            {isLoading ? (
              <div className="p-6 text-center text-[12px] text-lt-neutral-muted">Memuat daftar DM...</div>
            ) : filteredConversations.length === 0 ? (
              <div className="p-6 text-center text-[12px] text-lt-neutral-muted">
                {roleFilter === 'ALL'
                  ? 'Belum ada riwayat DM. Gunakan pencarian kontak terdaftar di atas.'
                  : `Belum ada percakapan dengan ${ROLE_LABELS[roleFilter] || roleFilter}. Cari kontak di kolom pencarian di atas.`}
              </div>
            ) : (
              filteredConversations.map((conv) => {
                const selected = activeConv?.id === conv.id;
                const other = conv.other_participant;
                const convOnline = Boolean(other?.id && (onlineUserIds.has(other.id) || conv.other_online));
                const convTyping = Boolean(typingByConv[conv.id]);

                return (
                  <button
                    key={conv.id}
                    type="button"
                    onClick={() => setActiveConv(conv)}
                    className={`w-full text-left p-3.5 transition-colors ${
                      selected ? 'bg-lt-primary-tint border-l-4 border-l-lt-primary' : 'hover:bg-lt-surface-canvas'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span
                          className={`w-2 h-2 rounded-full flex-shrink-0 ${
                            convOnline ? 'bg-lt-primary' : 'bg-lt-neutral-subtle/40'
                          }`}
                          title={convOnline ? 'Online' : 'Offline'}
                        />
                        <span className="text-[12.5px] font-extrabold text-lt-neutral truncate">
                          {other?.full_name || conv.title || 'Obrolan Langsung'}
                        </span>
                      </div>
                      {conv.unread_count > 0 && (
                        <span className="px-1.5 py-0.5 rounded-full bg-lt-primary text-white text-[10px] font-extrabold">
                          {conv.unread_count}
                        </span>
                      )}
                    </div>
                    {other && (
                      <div className="text-[10.5px] font-bold text-lt-primary mt-0.5">
                        {ROLE_LABELS[other.role] || other.role}
                      </div>
                    )}
                    <p
                      className={`text-[11.5px] truncate mt-1 ${
                        convTyping ? 'text-lt-primary font-semibold italic' : 'text-lt-neutral-muted'
                      }`}
                    >
                      {convTyping
                        ? 'Sedang mengetik...'
                        : conv.last_message?.body || 'Ketuk untuk membaca pesan...'}
                    </p>
                  </button>
                );
              })
            )}
          </div>

          {/* Active Thread */}
          <div className="md:col-span-7 flex flex-col min-h-0 bg-lt-surface-canvas">
            {!activeConv ? (
              <div className="flex-1 flex items-center justify-center p-6 text-center text-[12.5px] text-lt-neutral-muted">
                Pilih percakapan atau cari kontak terdaftar di atas.
              </div>
            ) : (
              <>
                <div className="px-4 py-3 bg-lt-surface-card border-b border-lt-border flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-[13px] font-extrabold text-lt-neutral truncate">
                        {activeConv.other_participant?.full_name || activeConv.title}
                      </span>
                      {activeOtherId && (
                        <span
                          className={`inline-flex items-center gap-1 text-[10.5px] font-bold ${
                            isOtherTyping || isOtherOnline ? 'text-lt-primary' : 'text-lt-neutral-subtle'
                          }`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              isOtherOnline ? 'bg-lt-primary' : 'bg-lt-neutral-subtle/50'
                            }`}
                          />
                          {isOtherTyping
                            ? 'Sedang mengetik...'
                            : isOtherOnline
                              ? 'Online'
                              : 'Offline'}
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-lt-neutral-muted truncate">
                      {activeConv.other_participant
                        ? `${ROLE_LABELS[activeConv.other_participant.role] || activeConv.other_participant.role} · ${activeConv.other_participant.email}`
                        : 'Ruang Koordinasi LapakTani'}
                    </div>
                  </div>
                </div>

                <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
                  {isLoadingMessages ? (
                    <div className="text-center text-[12px] text-lt-neutral-muted py-8">
                      Memuat pesan...
                    </div>
                  ) : messages.length === 0 ? (
                    <div className="text-center text-[12px] text-lt-neutral-muted py-8">
                      Belum ada pesan. Mulai diskusi di bawah ini.
                    </div>
                  ) : (
                    messages.map((m) => {
                      const isMe = m.sender_id === currentUser?.id;
                      const isAdvisory = m.message_type === 'ADVISORY_CARD';
                      const isReadByPeer = Boolean(
                        isMe &&
                          !m._localStatus &&
                          otherLastReadAt &&
                          new Date(m.created_at).getTime() <= new Date(otherLastReadAt).getTime()
                      );

                      return (
                        <div
                          key={m.id}
                          className={`flex ${isMe ? 'justify-end' : 'justify-start'}`}
                        >
                          <div
                            className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-[12.5px] shadow-sm ${
                              isAdvisory
                                ? 'bg-lt-tertiary-tint border border-lt-tertiary-border text-lt-tertiary-text'
                                : isMe
                                  ? 'bg-lt-primary text-white'
                                  : 'bg-lt-surface-card border border-lt-border text-lt-neutral'
                            }`}
                          >
                            {!isMe && (
                              <div className="text-[10.5px] font-extrabold text-lt-primary mb-0.5">
                                {m.sender_name}
                              </div>
                            )}
                            <div className="whitespace-pre-wrap leading-relaxed">{m.body}</div>
                            <div
                              className={`flex items-center gap-1 text-[9.5px] mt-1 ${
                                isMe && !isAdvisory
                                  ? 'justify-end text-lt-primary-tint'
                                  : 'text-lt-neutral-subtle'
                              }`}
                            >
                              <span>
                                {new Date(m.created_at).toLocaleTimeString('id-ID', {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}
                              </span>
                              {isMe && !isAdvisory && (
                                <span
                                  className={`material-symbols-outlined text-[13px] ${
                                    m._localStatus === 'failed'
                                      ? 'text-lt-tertiary'
                                      : isReadByPeer
                                        ? 'text-lt-tertiary'
                                        : 'text-white/80'
                                  }`}
                                  title={
                                    m._localStatus === 'sending'
                                      ? 'Mengirim...'
                                      : m._localStatus === 'failed'
                                        ? 'Gagal mengirim'
                                        : isReadByPeer
                                          ? 'Dibaca'
                                          : isOtherOnline
                                            ? 'Terkirim ke perangkat'
                                            : 'Terkirim ke server'
                                  }
                                >
                                  {m._localStatus === 'sending'
                                    ? 'schedule'
                                    : m._localStatus === 'failed'
                                      ? 'error_outline'
                                      : isReadByPeer || isOtherOnline
                                        ? 'done_all'
                                        : 'done'}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })
                  )}
                  <div ref={messagesEndRef} />
                </div>

                <form
                  onSubmit={handleSend}
                  className="p-3 bg-lt-surface-card border-t border-lt-border flex items-center gap-2"
                >
                  <input
                    type="text"
                    value={draft}
                    onChange={(e) => handleDraftChange(e.target.value)}
                    placeholder="Tulis pesan DM koordinasi..."
                    className="flex-1 px-3.5 py-2 rounded-xl bg-lt-surface-canvas border border-lt-border text-[12.5px] focus:bg-lt-surface-card focus:border-lt-primary outline-none"
                  />
                  <button
                    type="submit"
                    disabled={isSending || !draft.trim()}
                    className="px-4 py-2 rounded-xl bg-lt-primary hover:bg-lt-primary-dark text-white text-[12.5px] font-bold disabled:opacity-50"
                  >
                    {isSending ? 'Kirim...' : 'Kirim'}
                  </button>
                </form>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
