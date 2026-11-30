import 'dart:async';
import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:intl/intl.dart';
import 'package:lucide_icons/lucide_icons.dart';

import '../../../core/theme/app_colors.dart';
import '../../../core/widgets/lapaktani_ui.dart';
import '../../auth/auth_repository.dart';
import '../models/chat_models.dart';
import '../services/chat_service.dart';
import 'chat_room_screen.dart';

class ChatListScreen extends StatefulWidget {
  final String initialTab; // 'DIRECT' | 'ORDER'

  const ChatListScreen({super.key, this.initialTab = 'DIRECT'});

  @override
  State<ChatListScreen> createState() => _ChatListScreenState();
}

class _RoleFilterOption {
  final String role;
  final String label;
  final IconData icon;

  const _RoleFilterOption(this.role, this.label, this.icon);
}

class _ChatListScreenState extends State<ChatListScreen> {
  final ChatService _chatService = ChatService();
  final TextEditingController _searchCtrl = TextEditingController();
  Timer? _searchDebounce;

  bool _isLoading = true;
  bool _isSearching = false;
  String _searchQuery = '';
  String _selectedRoleFilter = 'ALL';
  late String _activeFilter; // DIRECT | ORDER
  List<ChatConversationModel> _conversations = [];
  List<ChatParticipant> _contacts = [];
  List<ChatParticipant> _searchResults = [];
  final Map<String, bool> _typingConvs = {};
  final Map<String, Timer> _typingTimers = {};
  StreamSubscription<ChatRealtimeEvent>? _realtimeSub;
  bool _isInRoom = false;

  String get _currentUserId => AuthRepository().currentUser?.id ?? '';

  String get _currentUserRole =>
      (AuthRepository().currentUser?.role ?? '').toLowerCase();

  bool get _canAccessOrderChat =>
      _currentUserRole == 'pembeli' || _currentUserRole == 'admin';

  List<_RoleFilterOption> get _roleFilterOptions {
    switch (_currentUserRole) {
      case 'superadmin':
        return const [
          _RoleFilterOption('ALL', 'Semua', LucideIcons.messageSquare),
          _RoleFilterOption('dinas', 'Dinas Pertanian', LucideIcons.landmark),
          _RoleFilterOption('penyuluh', 'Penyuluh BPP', LucideIcons.stethoscope),
          _RoleFilterOption('admin', 'Penjual', LucideIcons.store),
          _RoleFilterOption('petani', 'Petani Desa', LucideIcons.user),
        ];
      case 'dinas':
        return const [
          _RoleFilterOption('ALL', 'Semua', LucideIcons.messageSquare),
          _RoleFilterOption('penyuluh', 'Penyuluh BPP', LucideIcons.stethoscope),
          _RoleFilterOption('superadmin', 'Super Admin', LucideIcons.shield),
        ];
      case 'penyuluh':
        return const [
          _RoleFilterOption('ALL', 'Semua', LucideIcons.messageSquare),
          _RoleFilterOption('dinas', 'Dinas Pertanian', LucideIcons.landmark),
          _RoleFilterOption('petani', 'Petani Desa', LucideIcons.user),
          _RoleFilterOption('admin', 'Penjual', LucideIcons.store),
        ];
      case 'admin':
        return const [
          _RoleFilterOption('ALL', 'Semua', LucideIcons.messageSquare),
          _RoleFilterOption('pembeli', 'Pembeli', LucideIcons.shoppingBag),
          _RoleFilterOption('petani', 'Petani', LucideIcons.user),
          _RoleFilterOption('penyuluh', 'Penyuluh BPP', LucideIcons.stethoscope),
          _RoleFilterOption('dinas', 'Dinas Pertanian', LucideIcons.landmark),
        ];
      default:
        return const [
          _RoleFilterOption('ALL', 'Semua', LucideIcons.messageSquare),
          _RoleFilterOption('penyuluh', 'Penyuluh BPP', LucideIcons.stethoscope),
          _RoleFilterOption('admin', 'Penjual', LucideIcons.store),
          _RoleFilterOption('dinas', 'Dinas Pertanian', LucideIcons.landmark),
        ];
    }
  }

  List<ChatConversationModel> _sortByLatest(List<ChatConversationModel> list) {
    final sorted = List<ChatConversationModel>.from(list);
    sorted.sort((a, b) {
      final aTime =
          a.lastMessage?.createdAt ?? a.updatedAt ?? DateTime.fromMillisecondsSinceEpoch(0);
      final bTime =
          b.lastMessage?.createdAt ?? b.updatedAt ?? DateTime.fromMillisecondsSinceEpoch(0);
      return bTime.compareTo(aTime);
    });
    return sorted;
  }

  @override
  void initState() {
    super.initState();
    _activeFilter =
        (_canAccessOrderChat && widget.initialTab.toUpperCase() == 'ORDER')
            ? 'ORDER'
            : 'DIRECT';
    _chatService.retainRealtime();
    _realtimeSub = _chatService.realtimeEvents.listen(_handleRealtimeEvent);
    _loadData();
  }

  @override
  void dispose() {
    _realtimeSub?.cancel();
    _searchDebounce?.cancel();
    _searchCtrl.dispose();
    for (final timer in _typingTimers.values) {
      timer.cancel();
    }
    _typingTimers.clear();
    _chatService.releaseRealtime();
    super.dispose();
  }

  void _handleRealtimeEvent(ChatRealtimeEvent event) {
    if (!mounted) return;

    if (event.type == 'chat:connected') {
      setState(() {
        _conversations = _conversations.map((c) {
          final oid = c.otherParticipant?.id ?? '';
          return oid.isNotEmpty
              ? c.copyWith(otherOnline: _chatService.onlineUserIds.contains(oid))
              : c;
        }).toList();
      });
      _loadData(silent: true);
      return;
    }

    if (event.type == 'chat:presence') {
      final uid = (event.data['user_id'] ?? '').toString();
      final online = event.data['online'] == true;
      setState(() {
        _conversations = _conversations.map((c) {
          if (c.otherParticipant?.id == uid) {
            return c.copyWith(otherOnline: online);
          }
          return c;
        }).toList();
      });
      return;
    }

    if (event.type == 'chat:typing') {
      final convId = (event.data['conversation_id'] ?? '').toString();
      final uid = (event.data['user_id'] ?? '').toString();
      if (convId.isEmpty || uid == _currentUserId) return;
      final isTyping = event.data['is_typing'] == true;
      _typingTimers[convId]?.cancel();
      setState(() {
        if (isTyping) {
          _typingConvs[convId] = true;
        } else {
          _typingConvs.remove(convId);
        }
      });
      if (isTyping) {
        _typingTimers[convId] = Timer(const Duration(milliseconds: 3500), () {
          if (mounted) {
            setState(() => _typingConvs.remove(convId));
          }
        });
      }
      return;
    }

    if (event.type == 'chat:read') {
      final convId = (event.data['conversation_id'] ?? '').toString();
      final readerId = (event.data['reader_id'] ?? '').toString();
      if (readerId == _currentUserId) {
        setState(() {
          _conversations = _conversations.map((c) {
            if (c.id == convId) return c.copyWith(unreadCount: 0);
            return c;
          }).toList();
        });
      }
      return;
    }

    if (event.type == 'chat:message') {
      final rawMsg = event.data['message'];
      if (rawMsg is! Map) return;
      final incoming = ChatMessageModel.fromJson(
        Map<String, dynamic>.from(rawMsg),
      );
      final idx =
          _conversations.indexWhere((c) => c.id == incoming.conversationId);
      if (idx == -1) {
        _loadData(silent: true);
        return;
      }

      setState(() {
        _typingConvs.remove(incoming.conversationId);
        final current = _conversations[idx];
        final bumpUnread =
            !_isInRoom && incoming.senderId != _currentUserId;
        final updated = current.copyWith(
          lastMessage: incoming,
          updatedAt: incoming.createdAt ?? DateTime.now(),
          unreadCount:
              bumpUnread ? current.unreadCount + 1 : current.unreadCount,
        );
        _conversations.removeAt(idx);
        _conversations.insert(0, updated);
        _conversations = _sortByLatest(_conversations);
      });
    }
  }

  Future<void> _loadData({bool silent = false}) async {
    if (!silent) {
      setState(() => _isLoading = true);
    }
    try {
      final results = await Future.wait([
        _chatService.fetchConversations(),
        _chatService.fetchContacts(),
      ]);
      if (!mounted) return;
      setState(() {
        final hydrated = (results[0] as List<ChatConversationModel>).map((c) {
          final oid = c.otherParticipant?.id ?? '';
          final isOnline = c.otherOnline ||
              (oid.isNotEmpty && _chatService.onlineUserIds.contains(oid));
          return c.copyWith(otherOnline: isOnline);
        }).toList();
        _conversations = _sortByLatest(hydrated);
        _contacts = results[1] as List<ChatParticipant>;
        _isLoading = false;
      });
    } catch (_) {
      if (mounted && !silent) {
        setState(() => _isLoading = false);
      }
    }
  }

  void _onSearchChanged(String value, [String? roleOverride]) {
    _searchDebounce?.cancel();
    final trimmed = value.trim();
    final activeRole = roleOverride ?? _selectedRoleFilter;

    if (trimmed.isEmpty) {
      setState(() {
        _searchQuery = '';
        _searchResults = [];
        _isSearching = false;
      });
      return;
    }

    final q = trimmed.toLowerCase();
    final localHits = _contacts.where((c) {
      final matchesRole =
          activeRole == 'ALL' || c.role.toLowerCase() == activeRole;
      if (!matchesRole) return false;
      return c.fullName.toLowerCase().contains(q) ||
          c.email.toLowerCase().contains(q) ||
          (c.villageName ?? '').toLowerCase().contains(q) ||
          c.roleLabel.toLowerCase().contains(q);
    }).toList();

    setState(() {
      _searchQuery = value;
      _searchResults = localHits;
      _isSearching = true;
    });

    _searchDebounce = Timer(const Duration(milliseconds: 300), () async {
      try {
        final remote = await _chatService.fetchContacts(
          search: trimmed,
          role: activeRole == 'ALL' ? null : activeRole,
        );
        if (!mounted || _searchCtrl.text.trim() != trimmed) return;
        setState(() {
          _searchResults = remote;
          _isSearching = false;
        });
      } catch (_) {
        if (mounted) {
          setState(() => _isSearching = false);
        }
      }
    });
  }

  Future<void> _openChatRoom(ChatConversationModel conv) async {
    _isInRoom = true;
    await Navigator.push(
      context,
      MaterialPageRoute(builder: (_) => ChatRoomScreen(conversation: conv)),
    );
    _isInRoom = false;
    _loadData(silent: true);
  }

  Future<void> _openChatWithParticipant(ChatParticipant participant) async {
    try {
      final conv = await _chatService.openDirectConversation(
        targetUserId: participant.id,
        title: 'DM — ${participant.fullName}',
      );
      if (!mounted) return;
      _searchCtrl.clear();
      _onSearchChanged('');
      await _openChatRoom(conv);
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text('Gagal membuka obrolan: $e'),
          backgroundColor: AppColors.error,
        ),
      );
    }
  }

  Map<String, int> get _roleUnreadCounts {
    final counts = <String, int>{'ALL': 0};
    final baseList = (_activeFilter == 'ORDER' && _canAccessOrderChat)
        ? _conversations.where((c) => c.isOrderChat)
        : _conversations.where((c) => !c.isOrderChat);

    for (final c in baseList) {
      counts['ALL'] = (counts['ALL'] ?? 0) + c.unreadCount;
      final role = c.otherParticipant?.role.toLowerCase() ?? '';
      if (role.isNotEmpty) {
        counts[role] = (counts[role] ?? 0) + c.unreadCount;
      }
    }
    return counts;
  }

  List<ChatConversationModel> get _filteredConversations {
    final byType = (_activeFilter == 'ORDER' && _canAccessOrderChat)
        ? _conversations.where((c) => c.isOrderChat).toList()
        : _conversations.where((c) => !c.isOrderChat).toList();

    final byRole = _selectedRoleFilter == 'ALL'
        ? byType
        : byType
            .where(
              (c) =>
                  (c.otherParticipant?.role ?? '').toLowerCase() ==
                  _selectedRoleFilter,
            )
            .toList();

    return _sortByLatest(byRole);
  }

  String _activeRoleLabel() {
    for (final opt in _roleFilterOptions) {
      if (opt.role == _selectedRoleFilter) return opt.label;
    }
    return 'Kontak';
  }

  @override
  Widget build(BuildContext context) {
    final unreadCounts = _roleUnreadCounts;

    return Scaffold(
      backgroundColor: AppColors.surfaceCanvas,
      appBar: const LapakTaniAppBar(
        title: 'Pesan',
      ),
      body: RefreshIndicator(
        onRefresh: () => _loadData(),
        color: AppColors.primary,
        child: _isLoading
            ? const Center(
                child: CircularProgressIndicator(color: AppColors.primary),
              )
            : ListView(
                padding: const EdgeInsets.all(16),
                children: [
                  SingleChildScrollView(
                    scrollDirection: Axis.horizontal,
                    child: Row(
                      children: _roleFilterOptions.map((opt) {
                        final selected = _selectedRoleFilter == opt.role;
                        final unread = unreadCounts[opt.role] ?? 0;
                        return Padding(
                          padding: const EdgeInsets.only(right: 8),
                          child: _RoleFilterChip(
                            icon: opt.icon,
                            label: opt.label,
                            selected: selected,
                            unreadCount: unread,
                            onTap: () {
                              setState(() => _selectedRoleFilter = opt.role);
                              if (_searchCtrl.text.trim().isNotEmpty) {
                                _onSearchChanged(_searchCtrl.text, opt.role);
                              }
                            },
                          ),
                        );
                      }).toList(),
                    ),
                  ),
                  const SizedBox(height: 12),
                  _buildContactSearchBar(),
                  if (_searchQuery.trim().isNotEmpty) ...[
                    const SizedBox(height: 8),
                    _buildContactSearchResults(),
                  ],
                  if (_canAccessOrderChat) ...[
                    const SizedBox(height: 14),
                    Row(
                      children: [
                        _buildFilterChip('DIRECT', 'Pesan Langsung (DM)'),
                        const SizedBox(width: 8),
                        _buildFilterChip('ORDER', 'Chat Penjualan'),
                      ],
                    ),
                  ],
                  const SizedBox(height: 12),
                  if (_filteredConversations.isEmpty)
                    LapakTaniCard(
                      padding: const EdgeInsets.symmetric(
                        vertical: 20,
                        horizontal: 16,
                      ),
                      child: LapakTaniEmptyState(
                        icon: LucideIcons.messageSquare,
                        title: _selectedRoleFilter == 'ALL'
                            ? 'Belum ada percakapan'
                            : 'Belum ada chat dengan ${_activeRoleLabel()}',
                        subtitle:
                            'Cari kontak terdaftar di atas untuk memulai chat.',
                      ),
                    )
                  else
                    ..._filteredConversations.map(_buildConversationTile),
                ],
              ),
      ),
    );
  }

  Widget _buildContactSearchBar() {
    final hint = _selectedRoleFilter == 'ALL'
        ? 'Cari kontak terdaftar...'
        : 'Cari ${_activeRoleLabel()}...';

    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 2),
      decoration: BoxDecoration(
        color: AppColors.surfaceCard,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: AppColors.border),
      ),
      child: Row(
        children: [
          const Icon(
            LucideIcons.search,
            size: 16,
            color: AppColors.neutralMuted,
          ),
          const SizedBox(width: 8),
          Expanded(
            child: TextField(
              controller: _searchCtrl,
              onChanged: (val) => _onSearchChanged(val),
              textInputAction: TextInputAction.search,
              style: GoogleFonts.plusJakartaSans(
                fontSize: 12.5,
                fontWeight: FontWeight.w500,
                color: AppColors.textPrimary,
              ),
              decoration: InputDecoration(
                isDense: true,
                contentPadding: const EdgeInsets.symmetric(vertical: 10),
                hintText: hint,
                hintStyle: GoogleFonts.plusJakartaSans(
                  fontSize: 12,
                  color: AppColors.neutralSubtle,
                ),
                border: InputBorder.none,
              ),
            ),
          ),
          if (_searchCtrl.text.isNotEmpty)
            InkWell(
              onTap: () {
                _searchCtrl.clear();
                _onSearchChanged('');
              },
              borderRadius: BorderRadius.circular(12),
              child: const Padding(
                padding: EdgeInsets.all(4),
                child: Icon(
                  LucideIcons.x,
                  size: 16,
                  color: AppColors.neutralMuted,
                ),
              ),
            ),
        ],
      ),
    );
  }

  Widget _buildContactSearchResults() {
    return LapakTaniCard(
      padding: const EdgeInsets.symmetric(vertical: 6, horizontal: 4),
      child: _isSearching && _searchResults.isEmpty
          ? Padding(
              padding: const EdgeInsets.all(14),
              child: Row(
                children: [
                  const SizedBox(
                    width: 15,
                    height: 15,
                    child: CircularProgressIndicator(
                      strokeWidth: 2,
                      color: AppColors.primary,
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Text(
                      'Mencari kontak terdaftar "${_searchQuery.trim()}"...',
                      style: GoogleFonts.plusJakartaSans(
                        fontSize: 12,
                        color: AppColors.textMuted,
                      ),
                    ),
                  ),
                ],
              ),
            )
          : _searchResults.isEmpty
              ? Padding(
                  padding: const EdgeInsets.all(14),
                  child: Text(
                    'Tidak ada kontak terdaftar untuk "${_searchQuery.trim()}".',
                    style: GoogleFonts.plusJakartaSans(
                      fontSize: 12,
                      color: AppColors.textMuted,
                    ),
                  ),
                )
              : Column(
                  children: _searchResults.map((c) {
                    final peerOnline =
                        c.online || _chatService.onlineUserIds.contains(c.id);
                    return ListTile(
                      dense: true,
                      leading: Stack(
                        clipBehavior: Clip.none,
                        children: [
                          CircleAvatar(
                            radius: 17,
                            backgroundColor: AppColors.primaryTint,
                            child: Text(
                              c.fullName.isNotEmpty
                                  ? c.fullName[0].toUpperCase()
                                  : 'U',
                              style: GoogleFonts.plusJakartaSans(
                                fontSize: 12.5,
                                fontWeight: FontWeight.w800,
                                color: AppColors.primaryDark,
                              ),
                            ),
                          ),
                          if (peerOnline)
                            Positioned(
                              right: -1,
                              bottom: -1,
                              child: Container(
                                width: 9,
                                height: 9,
                                decoration: BoxDecoration(
                                  color: AppColors.primary,
                                  shape: BoxShape.circle,
                                  border: Border.all(
                                    color: Colors.white,
                                    width: 1.5,
                                  ),
                                ),
                              ),
                            ),
                        ],
                      ),
                      title: Text(
                        c.fullName,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: GoogleFonts.plusJakartaSans(
                          fontSize: 12.5,
                          fontWeight: FontWeight.w700,
                          color: AppColors.textPrimary,
                        ),
                      ),
                      subtitle: Text(
                        c.villageName != null && c.villageName!.isNotEmpty
                            ? '${c.villageName} • ${c.email}'
                            : c.email,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: GoogleFonts.plusJakartaSans(
                          fontSize: 11,
                          color: AppColors.textMuted,
                        ),
                      ),
                      trailing: LapakTaniStatusPill(
                        label: c.roleLabel,
                        backgroundColor: AppColors.primaryTint,
                        textColor: AppColors.primaryDark,
                        fontSize: 9.5,
                      ),
                      onTap: () => _openChatWithParticipant(c),
                    );
                  }).toList(),
                ),
    );
  }

  Widget _buildFilterChip(String code, String label) {
    final selected = _activeFilter == code;
    return ChoiceChip(
      label: Text(
        label,
        style: GoogleFonts.plusJakartaSans(
          fontSize: 11.5,
          fontWeight: FontWeight.w700,
          color: selected ? Colors.white : AppColors.textSecondary,
        ),
      ),
      selected: selected,
      selectedColor: AppColors.primary,
      backgroundColor: Colors.white,
      side: BorderSide(
        color: selected ? AppColors.primary : AppColors.outline,
      ),
      onSelected: (_) => setState(() => _activeFilter = code),
    );
  }

  Widget _buildConversationTile(ChatConversationModel conv) {
    final other = conv.otherParticipant;
    final last = conv.lastMessage;
    final isTyping = _typingConvs[conv.id] == true;
    final timeStr = (last?.createdAt ?? conv.updatedAt) != null
        ? DateFormat('dd/MM HH:mm')
            .format((last?.createdAt ?? conv.updatedAt)!.toLocal())
        : '';

    return Container(
      margin: const EdgeInsets.only(bottom: 10),
      decoration: BoxDecoration(
        color: AppColors.surfaceCard,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: AppColors.border),
      ),
      child: ListTile(
        contentPadding:
            const EdgeInsets.symmetric(horizontal: 14, vertical: 6),
        leading: Stack(
          clipBehavior: Clip.none,
          children: [
            CircleAvatar(
              backgroundColor: conv.isOrderChat
                  ? AppColors.warningSoft
                  : AppColors.surfaceSoft,
              child: Icon(
                conv.isOrderChat
                    ? LucideIcons.shoppingBag
                    : LucideIcons.messageCircle,
                color: conv.isOrderChat
                    ? AppColors.tertiaryText
                    : AppColors.primary,
                size: 20,
              ),
            ),
            if (conv.otherOnline)
              Positioned(
                right: -1,
                bottom: -1,
                child: Container(
                  width: 11,
                  height: 11,
                  decoration: BoxDecoration(
                    color: AppColors.primary,
                    shape: BoxShape.circle,
                    border: Border.all(color: Colors.white, width: 2),
                  ),
                ),
              ),
          ],
        ),
        title: Row(
          children: [
            Expanded(
              child: Text(
                conv.displayTitle,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: GoogleFonts.plusJakartaSans(
                  fontSize: 13.5,
                  fontWeight: FontWeight.w700,
                  color: AppColors.textPrimary,
                ),
              ),
            ),
            if (timeStr.isNotEmpty) ...[
              const SizedBox(width: 8),
              Text(
                timeStr,
                style: GoogleFonts.plusJakartaSans(
                  fontSize: 10.5,
                  color: AppColors.textMuted,
                ),
              ),
            ],
          ],
        ),
        subtitle: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const SizedBox(height: 3),
            Wrap(
              spacing: 6,
              runSpacing: 4,
              children: [
                if (other != null)
                  LapakTaniStatusPill(
                    label: other.roleLabel,
                    backgroundColor: AppColors.primaryTint,
                    textColor: AppColors.primaryDark,
                    fontSize: 9.5,
                  ),
                if (conv.isOrderChat)
                  const LapakTaniStatusPill(
                    label: 'ORDER',
                    backgroundColor: AppColors.tertiaryTint,
                    textColor: AppColors.tertiaryText,
                    fontSize: 9.5,
                  ),
              ],
            ),
            const SizedBox(height: 4),
            Row(
              children: [
                Expanded(
                  child: Text(
                    isTyping
                        ? 'Sedang mengetik...'
                        : (last?.body ?? 'Ketuk untuk mulai menulis pesan...'),
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: GoogleFonts.plusJakartaSans(
                      fontSize: 12,
                      fontWeight:
                          isTyping ? FontWeight.w700 : FontWeight.w400,
                      fontStyle:
                          isTyping ? FontStyle.italic : FontStyle.normal,
                      color: isTyping
                          ? AppColors.primary
                          : AppColors.textSecondary,
                    ),
                  ),
                ),
                if (conv.unreadCount > 0)
                  Container(
                    margin: const EdgeInsets.only(left: 8),
                    padding: const EdgeInsets.symmetric(
                      horizontal: 7,
                      vertical: 2,
                    ),
                    decoration: BoxDecoration(
                      color: AppColors.primary,
                      borderRadius: BorderRadius.circular(10),
                    ),
                    child: Text(
                      '${conv.unreadCount}',
                      style: GoogleFonts.plusJakartaSans(
                        fontSize: 10.5,
                        fontWeight: FontWeight.w700,
                        color: Colors.white,
                      ),
                    ),
                  ),
              ],
            ),
          ],
        ),
        onTap: () => _openChatRoom(conv),
      ),
    );
  }
}

class _RoleFilterChip extends StatelessWidget {
  final IconData icon;
  final String label;
  final bool selected;
  final int unreadCount;
  final VoidCallback onTap;

  const _RoleFilterChip({
    required this.icon,
    required this.label,
    required this.selected,
    required this.unreadCount,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(12),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
        decoration: BoxDecoration(
          color: selected ? AppColors.primary : Colors.white,
          borderRadius: BorderRadius.circular(12),
          border: Border.all(
            color: selected ? AppColors.primary : AppColors.border,
          ),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(
              icon,
              size: 15,
              color: selected ? Colors.white : AppColors.neutralMuted,
            ),
            const SizedBox(width: 6),
            Text(
              label,
              style: GoogleFonts.plusJakartaSans(
                fontSize: 11.5,
                fontWeight: FontWeight.w700,
                color: selected ? Colors.white : AppColors.textPrimary,
              ),
            ),
            if (unreadCount > 0) ...[
              const SizedBox(width: 6),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1),
                decoration: BoxDecoration(
                  color: selected ? Colors.white : AppColors.error,
                  borderRadius: BorderRadius.circular(10),
                ),
                child: Text(
                  unreadCount > 99 ? '99+' : '$unreadCount',
                  style: GoogleFonts.plusJakartaSans(
                    fontSize: 9.5,
                    fontWeight: FontWeight.w800,
                    color: selected ? AppColors.primary : Colors.white,
                  ),
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }
}
