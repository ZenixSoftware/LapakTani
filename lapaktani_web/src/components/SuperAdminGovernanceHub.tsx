import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  discoverSuperAdminAiModels,
  fetchPlatformFeeLedger,
  fetchSumenepVillages,
  fetchSuperAdminAuthorities,
  fetchSuperAdminOverview,
  fetchSuperAdminServerMetrics,
  fetchSuperAdminSettings,
  fetchSuperAdminStores,
  provisionAuthorityAccount,
  testSuperAdminAiConnection,
  toggleAuthorityStatus,
  updateSuperAdminSettings,
  updateSuperAdminStoreStatus,
  type AiConnectionTestResult,
  type AuthorityAccountRecord,
  type AuthUser,
  type DiscoveredAiModel,
  type PlatformFeeLedgerEntry,
  type ServerMetricsSnapshot,
  type SumenepVillageOption,
  type SuperAdminOverviewResponse,
  type SuperAdminStoreRecord,
  type SuperAdminSystemSettings,
} from '../services/api';
import { KpiCard, PageHeader, StatePanel, SurfaceCard } from './ui/PagePrimitives';

export type SuperAdminSection =
  | 'authorities'
  | 'stores'
  | 'ledger'
  | 'ai'
  | 'settings'
  | 'server'
  | 'overview';

interface SuperAdminGovernanceHubProps {
  section: SuperAdminSection;
  currentUser: AuthUser | null;
  onShowToast: (message: string, type?: 'success' | 'error' | 'info') => void;
  onSettingsUpdated?: () => void;
}

const SECTION_META: Record<SuperAdminSection, { title: string; subtitle: string }> = {
  authorities: {
    title: 'Provisioning Otoritas',
    subtitle: 'Terbitkan dan kelola akun resmi Dinas Pertanian & Penyuluh BPP (registrasi publik terkunci).',
  },
  stores: {
    title: 'Pengawasan Toko (B2B & Retail)',
    subtitle: 'Audit status toko Penjual Retail instan dan Penjual B2B Terverifikasi.',
  },
  ledger: {
    title: 'Platform Fee Ledger (Refund 2%)',
    subtitle: 'Rekap biaya platform Refund Hybrid 2% (minimal Rp 10.000, maksimal Rp 50.000).',
  },
  ai: {
    title: 'Konfigurasi AI & Keamanan Key',
    subtitle: 'Hubungkan API Key provider AI (Gemini / OpenRouter / OpenAI / Groq / 9router) & pilih model aktif secara otomatis.',
  },
  settings: {
    title: 'Kontrol Fitur Sistem',
    subtitle: 'Atur kebijakan pendaftaran publik, aktivasi toko retail, Google OAuth, dan pengumuman portal.',
  },
  server: {
    title: 'Monitoring Server & Perangkat Host',
    subtitle: 'Pantau suhu perangkat, penggunaan CPU, RAM, penyimpanan, dan kesehatan database secara langsung.',
  },
  overview: {
    title: 'Audit 6-Role & Kesehatan MVP',
    subtitle: 'Distribusi pengguna 6-role serta diagnostik kepatuhan 9 modul MVP backend.',
  },
};

const ROLE_BADGE_MAP: Record<string, { label: string; cls: string }> = {
  superadmin: { label: 'Super Admin', cls: 'bg-lt-tertiary-tint text-lt-tertiary-text border border-lt-tertiary-border' },
  dinas: { label: 'Dinas Pertanian', cls: 'bg-lt-tertiary-tint text-lt-tertiary-text' },
  penyuluh: { label: 'Penyuluh BPP', cls: 'bg-lt-primary-tint text-lt-primary' },
  admin: { label: 'Penjual', cls: 'bg-lt-secondary-tint text-lt-secondary-dark' },
  petani: { label: 'Petani', cls: 'bg-lt-primary-tint text-lt-primary-dark' },
  pembeli: { label: 'Pembeli / B2B', cls: 'bg-lt-surface-canvas text-lt-neutral' },
};

const STORE_STATUS_CLS: Record<string, string> = {
  APPROVED: 'bg-lt-primary-tint text-lt-primary border-lt-primary-border',
  PENDING_PPL: 'bg-lt-tertiary-tint text-lt-tertiary-text border-lt-tertiary-border',
  SUSPENDED: 'bg-lt-error-tint text-lt-error border-lt-error-border',
  REJECTED: 'bg-lt-error-tint text-lt-error border-lt-error-border',
  DRAFT_FROZEN: 'bg-lt-surface-canvas text-lt-neutral border-lt-border',
};

function formatRupiah(value: number | string | undefined | null): string {
  const num = Number(value || 0);
  if (!Number.isFinite(num)) return 'Rp 0';
  return `Rp ${Math.round(num).toLocaleString('id-ID')}`;
}

function formatUptime(totalSec?: number | null): string {
  const sec = Math.max(0, Math.floor(Number(totalSec || 0)));
  const days = Math.floor(sec / 86400);
  const hours = Math.floor((sec % 86400) / 3600);
  const mins = Math.floor((sec % 3600) / 60);
  if (days > 0) return `${days}h ${hours}j ${mins}m`;
  if (hours > 0) return `${hours}j ${mins}m`;
  return `${mins}m ${sec % 60}d`;
}

const DEFAULT_PROVIDER_LIST = [
  { id: 'gemini', label: 'Google Gemini', default_base_url: 'https://generativelanguage.googleapis.com/v1beta', default_model: 'gemini-3.8-flash' },
  { id: 'openrouter', label: 'OpenRouter', default_base_url: 'https://openrouter.ai/api/v1', default_model: 'google/gemini-2.5-flash' },
  { id: 'openai', label: 'OpenAI', default_base_url: 'https://api.openai.com/v1', default_model: 'gpt-4o-mini' },
  { id: 'groq', label: 'Groq', default_base_url: 'https://api.groq.com/openai/v1', default_model: 'llama-3.3-70b-versatile' },
  { id: 'custom', label: 'Custom / 9router', default_base_url: '', default_model: '' },
];

export const SuperAdminGovernanceHub: React.FC<SuperAdminGovernanceHubProps> = ({
  section,
  currentUser,
  onShowToast,
  onSettingsUpdated,
}) => {
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  const [overview, setOverview] = useState<SuperAdminOverviewResponse | null>(null);
  const [authorities, setAuthorities] = useState<AuthorityAccountRecord[]>([]);
  const [stores, setStores] = useState<SuperAdminStoreRecord[]>([]);
  const [ledger, setLedger] = useState<PlatformFeeLedgerEntry[]>([]);
  const [ledgerSummary, setLedgerSummary] = useState<{
    count: number;
    total_fees: number;
    total_refunded: number;
  }>({ count: 0, total_fees: 0, total_refunded: 0 });
  const [villages, setVillages] = useState<SumenepVillageOption[]>([]);

  // System Settings & AI Security State (9router/Hermes model discovery)
  const [sysSettings, setSysSettings] = useState<SuperAdminSystemSettings | null>(null);
  const [geminiApiKeyInput, setGeminiApiKeyInput] = useState<string>('');
  const [showGeminiKeyInput, setShowGeminiKeyInput] = useState<boolean>(false);
  const [aiRagEnabled, setAiRagEnabled] = useState<boolean>(true);
  const [aiProvider, setAiProvider] = useState<string>('gemini');
  const [aiBaseUrl, setAiBaseUrl] = useState<string>('');
  const [aiModel, setAiModel] = useState<string>('gemini-3.8-flash');
  const [discoveredModels, setDiscoveredModels] = useState<DiscoveredAiModel[]>([]);
  const [isDiscoveringModels, setIsDiscoveringModels] = useState<boolean>(false);
  const [modelSearchQuery, setModelSearchQuery] = useState<string>('');
  const [discoveryMessage, setDiscoveryMessage] = useState<string | null>(null);

  const [publicRegistrationEnabled, setPublicRegistrationEnabled] = useState<boolean>(true);
  const [retailAutoApproveEnabled, setRetailAutoApproveEnabled] = useState<boolean>(true);
  const [googleClientIdInput, setGoogleClientIdInput] = useState<string>('');
  const [portalAnnouncementActive, setPortalAnnouncementActive] = useState<boolean>(false);
  const [portalAnnouncementInput, setPortalAnnouncementInput] = useState<string>('');
  const [isSavingSettings, setIsSavingSettings] = useState<boolean>(false);
  const [isTestingAi, setIsTestingAi] = useState<boolean>(false);
  const [aiTestResult, setAiTestResult] = useState<AiConnectionTestResult | null>(null);

  // Live Server Monitor State
  const [serverMetrics, setServerMetrics] = useState<ServerMetricsSnapshot | null>(null);
  const [isLoadingServer, setIsLoadingServer] = useState<boolean>(false);
  const [autoRefreshServer, setAutoRefreshServer] = useState<boolean>(true);

  const [storeTierFilter, setStoreTierFilter] = useState<string>('ALL');
  const [storeStatusFilter, setStoreStatusFilter] = useState<string>('ALL');

  // Authority Provisioning Form State
  const [roleType, setRoleType] = useState<'penyuluh' | 'dinas'>('penyuluh');
  const [fullName, setFullName] = useState<string>('');
  const [email, setEmail] = useState<string>('');
  const [password, setPassword] = useState<string>('LapakTani#2026');
  const [villageId, setVillageId] = useState<number>(109);
  const [bppUnit, setBppUnit] = useState<string>('BPP Kecamatan Gapura');
  const [nip, setNip] = useState<string>('');
  const [phone, setPhone] = useState<string>('');

  const syncSettingsToForm = useCallback((settings: SuperAdminSystemSettings | null) => {
    if (!settings) return;
    setSysSettings(settings);
    setAiRagEnabled(settings.ai_rag_enabled);
    setAiProvider(settings.ai_provider || 'gemini');
    setAiBaseUrl(settings.ai_base_url || '');
    setAiModel(settings.ai_model || 'gemini-3.8-flash');
    setPublicRegistrationEnabled(settings.public_registration_enabled);
    setRetailAutoApproveEnabled(settings.retail_auto_approve_enabled);
    setGoogleClientIdInput(settings.google_oauth_client_id || '');
    setPortalAnnouncementActive(settings.portal_announcement_active);
    setPortalAnnouncementInput(settings.portal_announcement || '');
  }, []);

  const loadGovernanceData = useCallback(async () => {
    setIsLoading(true);
    try {
      const [ov, authList, storeList, ledgerRes, villageList, settingsData] = await Promise.all([
        fetchSuperAdminOverview(),
        fetchSuperAdminAuthorities(),
        fetchSuperAdminStores(),
        fetchPlatformFeeLedger(),
        fetchSumenepVillages(),
        fetchSuperAdminSettings().catch(() => null),
      ]);
      setOverview(ov);
      setAuthorities(authList);
      setStores(storeList);
      setLedger(ledgerRes.data);
      setLedgerSummary(ledgerRes.summary);
      syncSettingsToForm(settingsData);
      if (villageList.length > 0) {
        setVillages(villageList);
        if (!villageList.some((v) => v.id === villageId)) {
          setVillageId(villageList[0].id);
        }
      }
    } catch (err) {
      onShowToast(
        err instanceof Error ? err.message : 'Gagal memuat pusat tata kelola Super Admin.',
        'error'
      );
    } finally {
      setIsLoading(false);
    }
  }, [onShowToast, syncSettingsToForm, villageId]);

  useEffect(() => {
    void loadGovernanceData();
  }, [loadGovernanceData]);

  const handleProvision = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName.trim() || !email.trim() || !password.trim()) {
      onShowToast('Nama lengkap, email resmi, dan kata sandi wajib diisi.', 'error');
      return;
    }
    setIsSubmitting(true);
    try {
      const created = await provisionAuthorityAccount({
        full_name: fullName.trim(),
        email: email.trim().toLowerCase(),
        password: password.trim(),
        role: roleType,
        village_id: villageId,
        bpp_unit: roleType === 'dinas' ? 'Dinas Pertanian Kab. Sumenep' : bppUnit.trim(),
        nip: nip.trim() || undefined,
        phone: phone.trim() || undefined,
      });
      onShowToast(
        `Akun ${created.role.toUpperCase()} '${created.full_name}' berhasil diterbitkan.`,
        'success'
      );
      setFullName('');
      setEmail('');
      setNip('');
      setPhone('');
      await loadGovernanceData();
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Gagal menerbitkan akun otoritas.', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleToggleAuthority = async (auth: AuthorityAccountRecord) => {
    try {
      await toggleAuthorityStatus(auth.id, !auth.is_active);
      onShowToast(
        `Akun '${auth.full_name}' kini ${!auth.is_active ? 'AKTIF' : 'DINONAKTIFKAN'}.`,
        'info'
      );
      await loadGovernanceData();
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Gagal memperbarui status otoritas.', 'error');
    }
  };

  const handleStoreAction = async (
    store: SuperAdminStoreRecord,
    action: 'APPROVE' | 'SUSPEND' | 'REACTIVATE'
  ) => {
    const reason =
      action === 'SUSPEND'
        ? window.prompt(`Alasan pembekuan toko '${store.nama_toko}':`, 'Audit kepatuhan 2-Tier Super Admin') ||
          'Dibekukan oleh Super Admin'
        : undefined;
    try {
      await updateSuperAdminStoreStatus(store.id, action, reason);
      onShowToast(`Status toko '${store.nama_toko}' diperbarui (${action}).`, 'success');
      await loadGovernanceData();
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Gagal memperbarui status toko.', 'error');
    }
  };

  const runDiscoverModels = useCallback(
    async (opts?: { silent?: boolean; overrideKey?: string; overrideProvider?: string; overrideBaseUrl?: string }) => {
      const targetProvider = opts?.overrideProvider ?? aiProvider;
      const targetBaseUrl = opts?.overrideBaseUrl ?? aiBaseUrl;
      const keyArg = opts?.overrideKey !== undefined ? opts.overrideKey : geminiApiKeyInput.trim();
      setIsDiscoveringModels(true);
      try {
        const res = await discoverSuperAdminAiModels({
          gemini_api_key: keyArg || undefined,
          ai_provider: targetProvider,
          ai_base_url: targetBaseUrl.trim() || undefined,
        });
        setDiscoveredModels(res.models || []);
        setDiscoveryMessage(res.message);
        if (res.connected && res.models.length > 0) {
          setAiModel((prev) => {
            const exists = res.models.some((m) => m.id === prev);
            return exists ? prev : res.recommended_model || res.models[0].id;
          });
        }
        if (!opts?.silent) {
          onShowToast(res.message, res.connected ? 'success' : 'error');
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Gagal mendeteksi model AI.';
        setDiscoveryMessage(msg);
        if (!opts?.silent) {
          onShowToast(msg, 'error');
        }
      } finally {
        setIsDiscoveringModels(false);
      }
    },
    [aiBaseUrl, aiProvider, geminiApiKeyInput, onShowToast]
  );

  // Auto-discover available models like 9router/Hermes when a key is pasted (>= 20 chars)
  useEffect(() => {
    if (section !== 'ai') return;
    const trimmed = geminiApiKeyInput.trim();
    if (trimmed.length >= 20 && !/\s/.test(trimmed)) {
      const timer = window.setTimeout(() => {
        void runDiscoverModels({ silent: true, overrideKey: trimmed });
      }, 650);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [section, geminiApiKeyInput, aiProvider, aiBaseUrl, runDiscoverModels]);

  // Also load live model list automatically on entering AI tab when a key is already configured
  useEffect(() => {
    if (
      section === 'ai' &&
      sysSettings?.ai_key_configured &&
      discoveredModels.length === 0 &&
      !geminiApiKeyInput.trim()
    ) {
      void runDiscoverModels({ silent: true, overrideKey: '' });
    }
  }, [section, sysSettings?.ai_key_configured, discoveredModels.length, geminiApiKeyInput, runDiscoverModels]);

  const loadServerMetrics = useCallback(async () => {
    setIsLoadingServer(true);
    try {
      const metrics = await fetchSuperAdminServerMetrics();
      setServerMetrics(metrics);
    } catch (err) {
      onShowToast(
        err instanceof Error ? err.message : 'Gagal memuat status perangkat server.',
        'error'
      );
    } finally {
      setIsLoadingServer(false);
    }
  }, [onShowToast]);

  useEffect(() => {
    if (section !== 'server') return undefined;
    void loadServerMetrics();
    if (!autoRefreshServer) return undefined;
    const interval = window.setInterval(() => {
      void loadServerMetrics();
    }, 5000);
    return () => window.clearInterval(interval);
  }, [section, autoRefreshServer, loadServerMetrics]);

  const handleSaveGeminiKey = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = geminiApiKeyInput.trim();
    if (!trimmed) {
      onShowToast('Tempelkan API Key terlebih dahulu.', 'error');
      return;
    }
    setIsSavingSettings(true);
    try {
      const updated = await updateSuperAdminSettings({
        gemini_api_key: trimmed,
        ai_provider: aiProvider,
        ai_base_url: aiBaseUrl.trim(),
        ai_model: aiModel,
        ai_rag_enabled: aiRagEnabled,
      });
      syncSettingsToForm(updated);
      setGeminiApiKeyInput('');
      setShowGeminiKeyInput(false);
      setAiTestResult(null);
      onSettingsUpdated?.();
      onShowToast('API Key dienkripsi (AES-256) & disimpan dengan aman.', 'success');
      void runDiscoverModels({ silent: true, overrideKey: '' });
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Gagal menyimpan API Key.', 'error');
    } finally {
      setIsSavingSettings(false);
    }
  };

  const handleClearGeminiKey = async () => {
    setIsSavingSettings(true);
    try {
      const updated = await updateSuperAdminSettings({ clear_gemini_key: true });
      syncSettingsToForm(updated);
      setDiscoveredModels([]);
      setDiscoveryMessage(null);
      setAiTestResult(null);
      onSettingsUpdated?.();
      onShowToast('Override API Key database dihapus; sistem kembali memakai fallback .env.', 'info');
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Gagal menghapus API Key database.', 'error');
    } finally {
      setIsSavingSettings(false);
    }
  };

  const handleTestAiConnection = async () => {
    setIsTestingAi(true);
    setAiTestResult(null);
    try {
      const result = await testSuperAdminAiConnection({
        gemini_api_key: geminiApiKeyInput.trim() || undefined,
        ai_provider: aiProvider,
        ai_base_url: aiBaseUrl.trim() || undefined,
        ai_model: aiModel,
      });
      setAiTestResult(result);
      onShowToast(result.message, result.connected ? 'success' : 'error');
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Gagal menguji koneksi AI.', 'error');
    } finally {
      setIsTestingAi(false);
    }
  };

  const handleSaveAiConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSavingSettings(true);
    try {
      const updated = await updateSuperAdminSettings({
        ai_rag_enabled: aiRagEnabled,
        ai_provider: aiProvider,
        ai_base_url: aiBaseUrl.trim(),
        ai_model: aiModel,
      });
      syncSettingsToForm(updated);
      onSettingsUpdated?.();
      onShowToast(`Konfigurasi AI (${aiModel}) berhasil disimpan.`, 'success');
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Gagal menyimpan konfigurasi AI.', 'error');
    } finally {
      setIsSavingSettings(false);
    }
  };

  const handleSaveFeatureSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSavingSettings(true);
    try {
      const updated = await updateSuperAdminSettings({
        public_registration_enabled: publicRegistrationEnabled,
        retail_auto_approve_enabled: retailAutoApproveEnabled,
        google_oauth_client_id: googleClientIdInput.trim(),
        portal_announcement_active: portalAnnouncementActive,
        portal_announcement: portalAnnouncementInput.trim(),
      });
      syncSettingsToForm(updated);
      onSettingsUpdated?.();
      onShowToast('Kontrol fitur sistem berhasil diperbarui.', 'success');
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Gagal menyimpan kontrol fitur sistem.', 'error');
    } finally {
      setIsSavingSettings(false);
    }
  };

  const totalUsers = useMemo(
    () => (overview?.users_by_role || []).reduce((sum, r) => sum + Number(r.total || 0), 0),
    [overview]
  );

  const b2bCount = useMemo(
    () => stores.filter((s) => (s.admin_tier || 'B2B_OFFTAKER') === 'B2B_OFFTAKER').length,
    [stores]
  );
  const retailCount = useMemo(
    () => stores.filter((s) => s.admin_tier === 'RETAIL_MERCHANT').length,
    [stores]
  );

  const filteredStores = useMemo(() => {
    return stores.filter((s) => {
      const tier = s.admin_tier || 'B2B_OFFTAKER';
      const tierOk = storeTierFilter === 'ALL' || tier === storeTierFilter;
      const statusOk = storeStatusFilter === 'ALL' || s.status === storeStatusFilter;
      return tierOk && statusOk;
    });
  }, [stores, storeTierFilter, storeStatusFilter]);

  const filteredDiscoveredModels = useMemo(() => {
    const q = modelSearchQuery.trim().toLowerCase();
    if (!q) return discoveredModels;
    return discoveredModels.filter(
      (m) =>
        m.id.toLowerCase().includes(q) ||
        m.display_name.toLowerCase().includes(q)
    );
  }, [discoveredModels, modelSearchQuery]);

  const headerMeta = SECTION_META[section];

  return (
    <div className="space-y-6">
      <PageHeader
        title={headerMeta.title}
        subtitle={headerMeta.subtitle}
        actions={
          <>
            <div className="px-4 py-2 rounded-xl bg-lt-surface-canvas border border-lt-border text-right">
              <div className="text-[10.5px] uppercase tracking-wider text-lt-neutral-muted font-bold">
                Kesehatan 9 Modul MVP
              </div>
              <div className="text-[16px] font-extrabold text-lt-primary">
                {overview?.mvp_9_health?.compliance_score || '9/9 (100%)'}
              </div>
            </div>
            <button
              type="button"
              onClick={() =>
                void (section === 'server' ? loadServerMetrics() : loadGovernanceData())
              }
              disabled={section === 'server' ? isLoadingServer : isLoading}
              className="px-4 py-2.5 rounded-xl bg-lt-primary hover:bg-lt-primary-dark text-white font-extrabold text-[12.5px] flex items-center gap-1.5 shadow-sm transition-colors disabled:opacity-60"
            >
              <span
                className={`material-symbols-outlined text-[18px] ${
                  (section === 'server' ? isLoadingServer : isLoading) ? 'animate-spin' : ''
                }`}
              >
                refresh
              </span>
              <span>Muat Ulang</span>
            </button>
          </>
        }
      />

      {/* KPI Strip (shown on operational governance sections) */}
      {section !== 'ai' && section !== 'settings' && section !== 'server' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          <KpiCard
            label="Total Pengguna 6-Role"
            value={`${totalUsers} Akun`}
            sub={
              <div className="text-[11.5px] text-lt-neutral-muted">
                Operator aktif: <strong className="text-lt-primary">{currentUser?.full_name || 'Super Admin'}</strong>
              </div>
            }
          />
          <KpiCard
            label="Akun Otoritas Resmi"
            value={
              <span className="text-lt-primary">
                {authorities.filter((a) => a.is_active).length} / {authorities.length} Aktif
              </span>
            }
            sub={
              <div className="text-[11.5px] text-lt-neutral-muted">
                Dinas Pertanian &amp; Penyuluh BPP terkunci dari daftar mandiri
              </div>
            }
          />
          <KpiCard
            label="Toko 2-Tier Terdaftar"
            value={`${stores.length} Toko`}
            sub={
              <div className="text-[11.5px] text-lt-neutral-muted">
                <span className="font-bold text-lt-primary">{b2bCount} B2B Offtaker</span> ·{' '}
                <span className="font-bold text-lt-tertiary-text">{retailCount} Retail Auto-KYC</span>
              </div>
            }
          />
          <KpiCard
            label="Pendapatan Fee Refund 2%"
            value={
              <span className="text-lt-tertiary-text">
                {formatRupiah(overview?.fee_ledger_summary?.total_fee_collected ?? ledgerSummary.total_fees)}
              </span>
            }
            sub={
              <div className="text-[11.5px] text-lt-neutral-muted">
                Total refund bersih: {formatRupiah(overview?.fee_ledger_summary?.total_refunded_to_users ?? ledgerSummary.total_refunded)}
              </div>
            }
          />
        </div>
      )}

      {/* SECTION 1: AUTHORITIES PROVISIONING & TABLE */}
      {section === 'authorities' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={handleProvision}
            className="xl:col-span-5 bg-lt-surface-card rounded-xl p-6 border border-lt-border shadow-sm space-y-4"
          >
            <div>
              <h2 className="text-[16px] font-extrabold text-lt-neutral">
                Terbitkan Akun Dinas / Penyuluh BPP
              </h2>
              <p className="text-[12px] text-lt-neutral-muted mt-0.5">
                Hanya Super Admin yang dapat membuat akun otoritas (endpoint `/auth/register` publik diblokir 403).
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {(['penyuluh', 'dinas'] as const).map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setRoleType(r)}
                  className={`py-2.5 px-3 rounded-xl border text-[12.5px] font-extrabold transition-all ${
                    roleType === r
                      ? 'bg-lt-primary-tint border-lt-primary text-lt-neutral ring-2 ring-lt-primary/25'
                      : 'bg-lt-surface-canvas border-lt-border text-lt-neutral-muted'
                  }`}
                >
                  {r === 'penyuluh' ? 'Penyuluh BPP (Role 2)' : 'Dinas Pertanian (Role 5)'}
                </button>
              ))}
            </div>

            <div>
              <label className="block text-[11.5px] font-bold text-lt-neutral mb-1">
                Nama Lengkap &amp; Gelar
              </label>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Ir. Ahmad Fathoni, M.P."
                className="w-full h-10 px-3 rounded-xl border border-lt-border text-[13px] focus:border-lt-primary outline-none"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11.5px] font-bold text-lt-neutral mb-1">
                  Email Resmi
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="ppl.gapura@lapaktani.id"
                  className="w-full h-10 px-3 rounded-xl border border-lt-border text-[13px] focus:border-lt-primary outline-none"
                />
              </div>
              <div>
                <label className="block text-[11.5px] font-bold text-lt-neutral mb-1">
                  Kata Sandi Awal
                </label>
                <input
                  type="text"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl border border-lt-border text-[13px] focus:border-lt-primary outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11.5px] font-bold text-lt-neutral mb-1">
                  Wilayah Desa / Kecamatan
                </label>
                <select
                  value={villageId}
                  onChange={(e) => setVillageId(Number(e.target.value))}
                  className="w-full h-10 px-3 rounded-xl border border-lt-border text-[13px] bg-lt-surface-card focus:border-lt-primary outline-none"
                >
                  {villages.length > 0 ? (
                    villages.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name} {v.district_name ? `(${v.district_name})` : ''}
                      </option>
                    ))
                  ) : (
                    <>
                      <option value={109}>Desa Bangselok / Kota Sumenep (#109)</option>
                      <option value={108}>Desa Karangduak (#108)</option>
                      <option value={107}>Kec. Gapura (#107)</option>
                    </>
                  )}
                </select>
              </div>
              <div>
                <label className="block text-[11.5px] font-bold text-lt-neutral mb-1">
                  Unit BPP / Instansi
                </label>
                <input
                  type="text"
                  value={roleType === 'dinas' ? 'Dinas Pertanian Kab. Sumenep' : bppUnit}
                  disabled={roleType === 'dinas'}
                  onChange={(e) => setBppUnit(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl border border-lt-border text-[13px] disabled:bg-lt-surface-canvas focus:border-lt-primary outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11.5px] font-bold text-lt-neutral mb-1">
                  NIP (Opsional)
                </label>
                <input
                  type="text"
                  value={nip}
                  onChange={(e) => setNip(e.target.value)}
                  placeholder="198507122015031002"
                  className="w-full h-10 px-3 rounded-xl border border-lt-border text-[13px] focus:border-lt-primary outline-none"
                />
              </div>
              <div>
                <label className="block text-[11.5px] font-bold text-lt-neutral mb-1">
                  No. HP (Opsional)
                </label>
                <input
                  type="text"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="081234567890"
                  className="w-full h-10 px-3 rounded-xl border border-lt-border text-[13px] focus:border-lt-primary outline-none"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full py-3 rounded-xl bg-lt-primary hover:bg-lt-primary-dark text-white font-extrabold text-[13px] shadow-sm transition-colors disabled:opacity-60"
            >
              {isSubmitting ? 'Menerbitkan Akun...' : 'Terbitkan Akun Otoritas'}
            </button>
          </form>

          <SurfaceCard
            className="xl:col-span-7"
            bodyClassName="space-y-4"
            title={`Daftar Akun Dinas & Penyuluh BPP (${authorities.length})`}
          >
            <div className="space-y-3 max-h-[540px] overflow-y-auto pr-1">
              {authorities.map((auth) => (
                <div
                  key={auth.id}
                  className="p-4 rounded-2xl border border-lt-border bg-lt-surface-canvas flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-extrabold text-[14px] text-lt-neutral">
                        {auth.full_name}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold uppercase ${
                          auth.role === 'dinas'
                            ? 'bg-lt-tertiary-tint text-lt-tertiary-text'
                            : 'bg-lt-primary-tint text-lt-primary'
                        }`}
                      >
                        {auth.role === 'dinas' ? 'DINAS' : 'PENYULUH BPP'}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold ${
                          auth.is_active
                            ? 'bg-lt-primary text-white'
                            : 'bg-lt-error-tint text-lt-error'
                        }`}
                      >
                        {auth.is_active ? 'AKTIF' : 'NONAKTIF'}
                      </span>
                    </div>
                    <div className="text-[12px] text-lt-neutral-muted">
                      {auth.email} {auth.nip ? `· NIP ${auth.nip}` : ''}
                    </div>
                    <div className="text-[11.5px] text-lt-neutral-muted">
                      {auth.bpp_unit || '-'} · {auth.village_name || 'Kab. Sumenep'}{' '}
                      {auth.district_name ? `(${auth.district_name})` : ''}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleToggleAuthority(auth)}
                    className={`px-3.5 py-2 rounded-xl text-[12px] font-extrabold shrink-0 transition-colors ${
                      auth.is_active
                        ? 'bg-lt-error-tint text-lt-error border border-lt-error-border hover:bg-lt-error-tint'
                        : 'bg-lt-primary-tint text-lt-primary border border-lt-primary-border hover:bg-lt-primary-tint'
                    }`}
                  >
                    {auth.is_active ? 'Nonaktifkan' : 'Aktifkan Kembali'}
                  </button>
                </div>
              ))}
              {authorities.length === 0 && !isLoading && (
                <StatePanel
                  compact
                  variant="empty"
                  title="Belum ada akun otoritas Dinas / Penyuluh terdaftar."
                />
              )}
            </div>
          </SurfaceCard>
        </div>
      )}

      {/* SECTION 2: 2-TIER STORE OVERSIGHT */}
      {section === 'stores' && (
        <div className="bg-lt-surface-card rounded-xl p-6 border border-lt-border shadow-sm space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div>
              <h2 className="text-[16px] font-extrabold text-lt-neutral">
                Pengawasan Penjual (Retail Instan &amp; B2B Terverifikasi)
              </h2>
              <p className="text-[12px] text-lt-neutral-muted">
                Penjual Retail langsung aktif saat mendaftar, dan dapat mengajukan upgrade menjadi Penjual B2B Terverifikasi melalui verifikasi Penyuluh BPP.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <select
                value={storeTierFilter}
                onChange={(e) => setStoreTierFilter(e.target.value)}
                className="h-9 px-3 rounded-xl border border-lt-border text-[12px] font-bold bg-lt-surface-canvas"
              >
                <option value="ALL">Semua Level Penjual</option>
                <option value="B2B_OFFTAKER">Penjual B2B Terverifikasi</option>
                <option value="RETAIL_MERCHANT">Penjual Retail</option>
              </select>
              <select
                value={storeStatusFilter}
                onChange={(e) => setStoreStatusFilter(e.target.value)}
                className="h-9 px-3 rounded-xl border border-lt-border text-[12px] font-bold bg-lt-surface-canvas"
              >
                <option value="ALL">Semua Status</option>
                <option value="APPROVED">APPROVED</option>
                <option value="PENDING_PPL">PENDING_PPL</option>
                <option value="SUSPENDED">SUSPENDED</option>
                <option value="REJECTED">REJECTED</option>
              </select>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-[12.5px]">
              <thead>
                <tr className="border-b border-lt-border text-[11px] uppercase tracking-wider text-lt-neutral-muted">
                  <th className="py-3 pr-3">Nama Toko &amp; Pemilik</th>
                  <th className="py-3 pr-3">Tier 2-Lapis</th>
                  <th className="py-3 pr-3">Wilayah Desa &amp; Gudang</th>
                  <th className="py-3 pr-3">Status</th>
                  <th className="py-3 text-right">Aksi Tata Kelola</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-lt-border">
                {filteredStores.map((store) => {
                  const tier = store.admin_tier || 'B2B_OFFTAKER';
                  const statusCls = STORE_STATUS_CLS[store.status] || 'bg-lt-surface-canvas text-lt-neutral';
                  return (
                    <tr key={store.id} className="hover:bg-lt-surface-canvas">
                      <td className="py-3.5 pr-3">
                        <div className="font-extrabold text-lt-neutral">{store.nama_toko}</div>
                        <div className="text-[11.5px] text-lt-neutral-muted">
                          {store.owner_name || '-'} · {store.owner_email || store.user_id}
                        </div>
                        {store.rejection_reason && (
                          <div className="text-[11px] text-lt-error mt-0.5">
                            Catatan: {store.rejection_reason}
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 pr-3">
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10.5px] font-extrabold ${
                            tier === 'RETAIL_MERCHANT'
                              ? 'bg-lt-tertiary-tint text-lt-tertiary-text'
                              : 'bg-lt-secondary-tint text-lt-secondary-dark border border-lt-secondary-border'
                          }`}
                        >
                          {tier === 'RETAIL_MERCHANT' ? 'PENJUAL RETAIL' : 'PENJUAL B2B TERVERIFIKASI'}
                        </span>
                        {store.auto_kyc_passed && (
                          <div className="text-[10.5px] text-lt-primary-dark font-bold mt-1">
                            ✓ Retail Aktif Instan
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 pr-3">
                        <div className="font-semibold text-lt-neutral">
                          {store.resolved_village_name || store.village_name || 'Kab. Sumenep'}
                        </div>
                        <div className="text-[11px] text-lt-neutral-muted">
                          Gudang: {Number(store.kapasitas_gudang_kg || 0).toLocaleString('id-ID')} kg
                        </div>
                      </td>
                      <td className="py-3.5 pr-3">
                        <span
                          className={`inline-block px-2.5 py-1 rounded-lg border text-[10.5px] font-extrabold ${statusCls}`}
                        >
                          {store.status}
                        </span>
                      </td>
                      <td className="py-3.5 text-right space-x-2 whitespace-nowrap">
                        {store.status !== 'APPROVED' && (
                          <button
                            type="button"
                            onClick={() =>
                              void handleStoreAction(
                                store,
                                store.status === 'SUSPENDED' ? 'REACTIVATE' : 'APPROVE'
                              )
                            }
                            className="px-3 py-1.5 rounded-xl bg-lt-primary hover:bg-lt-primary-dark text-white text-[11.5px] font-bold"
                          >
                            {store.status === 'SUSPENDED' ? 'Aktifkan Ulang' : 'Setujui'}
                          </button>
                        )}
                        {store.status !== 'SUSPENDED' && (
                          <button
                            type="button"
                            onClick={() => void handleStoreAction(store, 'SUSPEND')}
                            className="px-3 py-1.5 rounded-xl bg-lt-error-tint hover:bg-lt-error-tint text-lt-error border border-lt-error-border text-[11.5px] font-bold"
                          >
                            Suspend
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {filteredStores.length === 0 && !isLoading && (
                  <tr>
                    <td colSpan={5}>
                      <StatePanel
                        compact
                        variant="empty"
                        title="Tidak ada toko yang cocok dengan filter saat ini."
                      />
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SECTION 3: PLATFORM FEE LEDGER */}
      {section === 'ledger' && (
        <div className="bg-lt-surface-card rounded-xl p-6 border border-lt-border shadow-sm space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="text-[16px] font-extrabold text-lt-neutral">
                Platform Fee Ledger (Refund Hybrid 2% · Floor Rp 10rb / Cap Rp 50rb)
              </h2>
              <p className="text-[12px] text-lt-neutral-muted">
                Pembatalan sepihak oleh Pembeli dikenakan biaya platform 2% (min Rp 10.000, maks Rp 50.000); pembatalan oleh Penjual mengembalikan 100% tanpa potongan.
              </p>
            </div>
            <div className="text-[12px] font-extrabold text-lt-primary bg-lt-primary-tint px-3 py-1.5 rounded-xl border border-lt-primary-border">
              {ledgerSummary.count} Entri · Total Fee {formatRupiah(ledgerSummary.total_fees)}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-[12.5px]">
              <thead>
                <tr className="border-b border-lt-border text-[11px] uppercase tracking-wider text-lt-neutral-muted">
                  <th className="py-3 pr-3">Tipe &amp; Referensi</th>
                  <th className="py-3 pr-3">Pembatal</th>
                  <th className="py-3 pr-3">Bruto</th>
                  <th className="py-3 pr-3">Fee Platform</th>
                  <th className="py-3 pr-3">Dana Kembali</th>
                  <th className="py-3">Alasan &amp; Waktu</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-lt-border">
                {ledger.map((item) => {
                  const grossVal = Number(item.gross_amount || 0);
                  const feeVal = Number(item.fee_charged || 0);
                  const pctVal =
                    item.fee_percent !== undefined
                      ? Number(item.fee_percent)
                      : grossVal > 0
                        ? Math.round((feeVal / grossVal) * 1000) / 10
                        : 0;
                  return (
                  <tr key={item.id} className="hover:bg-lt-surface-canvas">
                    <td className="py-3 pr-3">
                      <span className="px-2 py-0.5 rounded bg-lt-primary-tint text-lt-neutral text-[10.5px] font-extrabold">
                        {item.ref_type || item.reference_type || 'ORDER'}
                      </span>
                      <div className="text-[11px] font-mono text-lt-neutral-muted mt-0.5">
                        {item.order_or_bid_id || item.reference_id || '-'}
                      </div>
                    </td>
                    <td className="py-3 pr-3">
                      <span
                        className={`px-2 py-0.5 rounded text-[10.5px] font-extrabold ${
                          item.cancelled_by_role === 'SELLER'
                            ? 'bg-lt-secondary-tint text-lt-secondary-dark'
                            : 'bg-lt-tertiary-tint text-lt-tertiary-text'
                        }`}
                      >
                        {item.cancelled_by_role}
                      </span>
                      <div className="text-[11.5px] text-lt-neutral mt-0.5">
                        {item.actor_name || item.actor_email || item.cancelled_by_user_id}
                      </div>
                    </td>
                    <td className="py-3 pr-3 font-semibold text-lt-neutral">
                      {formatRupiah(item.gross_amount)}
                    </td>
                    <td className="py-3 pr-3 font-extrabold text-lt-tertiary-text">
                      {formatRupiah(item.fee_charged)} ({pctVal}%)
                    </td>
                    <td className="py-3 pr-3 font-extrabold text-lt-primary">
                      {formatRupiah(item.refunded_amount)}
                    </td>
                    <td className="py-3 text-[11.5px] text-lt-neutral-muted">
                      <div>{item.reason || '-'}</div>
                      <div className="text-[10.5px] text-lt-neutral-subtle">
                        {item.created_at ? new Date(item.created_at).toLocaleString('id-ID') : ''}
                      </div>
                    </td>
                  </tr>
                  );
                })}
                {ledger.length === 0 && !isLoading && (
                  <tr>
                    <td colSpan={6}>
                      <StatePanel
                        compact
                        variant="empty"
                        title="Belum ada transaksi pembatalan pada Platform Fee Ledger."
                      />
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SECTION 4: 6-ROLE DISTRIBUTION & MVP HEALTH */}
      {section === 'overview' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-lt-surface-card rounded-xl p-6 border border-lt-border shadow-sm space-y-3">
            <h2 className="text-[16px] font-extrabold text-lt-neutral">
              Distribusi Akun Berdasarkan 6-Role RBAC
            </h2>
            <div className="space-y-2.5">
              {(overview?.users_by_role || []).map((row) => {
                const badge = ROLE_BADGE_MAP[row.role] || {
                  label: row.role,
                  cls: 'bg-lt-surface-canvas text-lt-neutral',
                };
                return (
                  <div
                    key={row.role}
                    className="p-3.5 rounded-xl bg-lt-surface-canvas border border-lt-border flex items-center justify-between"
                  >
                    <span className={`px-2.5 py-1 rounded-lg text-[11.5px] font-extrabold ${badge.cls}`}>
                      {badge.label}
                    </span>
                    <div className="text-[13px] font-extrabold text-lt-neutral">
                      {Number(row.active_count || 0)} aktif / {Number(row.total || 0)} total
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="bg-lt-surface-card rounded-xl p-6 border border-lt-border shadow-sm space-y-3">
            <h2 className="text-[16px] font-extrabold text-lt-neutral">
              Ringkasan 9 Modul Kepatuhan MVP Backend
            </h2>
            <div className="p-4 rounded-xl bg-lt-primary-tint border border-lt-primary-border text-lt-neutral text-[13px] font-bold">
              Skor Kepatuhan: {overview?.mvp_9_health?.compliance_score || '9/9 (100%)'}
            </div>
            <pre className="p-3.5 rounded-xl bg-lt-surface-canvas text-lt-neutral border border-lt-border text-[11.5px] overflow-x-auto max-h-72">
              {JSON.stringify(overview?.mvp_9_health || {}, null, 2)}
            </pre>
          </div>
        </div>
      )}

      {/* SECTION 5A: 9ROUTER/HERMES AI PROVIDER, KEY VAULT & MODEL DISCOVERY */}
      {section === 'ai' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Left: Provider & Encrypted Key Vault */}
          <div className="xl:col-span-5 space-y-5">
            <form
              onSubmit={handleSaveGeminiKey}
              className="bg-lt-surface-card rounded-xl p-6 border border-lt-border shadow-sm space-y-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-[16px] font-extrabold text-lt-neutral">
                    Provider &amp; Kunci API AI
                  </h2>
                  <p className="text-[12px] text-lt-neutral-muted mt-0.5">
                    Pilih provider lalu tempel API Key untuk memuat daftar model secara otomatis.
                  </p>
                </div>
                <span
                  className={`px-2.5 py-1 rounded-lg text-[10.5px] font-extrabold shrink-0 border ${
                    sysSettings?.ai_key_configured
                      ? 'bg-lt-primary-tint text-lt-primary border-lt-primary-border'
                      : 'bg-lt-surface-canvas text-lt-neutral-muted border-lt-border'
                  }`}
                >
                  {sysSettings?.ai_key_source === 'database'
                    ? 'Aktif · DB AES-256'
                    : sysSettings?.ai_key_source === 'env'
                      ? 'Aktif · Fallback .env'
                      : 'Belum Dikonfigurasi'}
                </span>
              </div>

              {/* Provider Selector */}
              <div>
                <div className="text-[11px] font-bold text-lt-neutral-muted uppercase tracking-wider mb-1.5">
                  Provider AI (Konsep 9router / Hermes)
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {(sysSettings?.ai_providers || DEFAULT_PROVIDER_LIST).map((p) => {
                    const active = aiProvider === p.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => {
                          setAiProvider(p.id);
                          setDiscoveredModels([]);
                          setDiscoveryMessage(null);
                          setAiTestResult(null);
                          if (p.default_model) setAiModel(p.default_model);
                        }}
                        className={`px-3 py-1.5 rounded-lg text-[11.5px] font-bold border transition-colors ${
                          active
                            ? 'bg-lt-primary text-white border-lt-primary'
                            : 'bg-lt-surface-canvas text-lt-neutral-muted border-lt-border hover:text-lt-neutral'
                        }`}
                      >
                        {p.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {aiProvider === 'custom' && (
                <div>
                  <label className="block text-[11.5px] font-bold text-lt-neutral mb-1">
                    Base URL (9router / Ollama / OpenAI-Compatible)
                  </label>
                  <input
                    type="url"
                    value={aiBaseUrl}
                    onChange={(e) => setAiBaseUrl(e.target.value)}
                    placeholder="http://localhost:20128/v1"
                    className="w-full h-10 px-3 rounded-xl border border-lt-border text-[12.5px] font-mono bg-lt-surface-card focus:border-lt-primary outline-none"
                  />
                </div>
              )}

              <div className="p-3.5 rounded-xl bg-lt-surface-canvas border border-lt-border space-y-1">
                <div className="text-[11px] font-bold text-lt-neutral-muted uppercase tracking-wider">
                  Key Tersimpan Saat Ini (Termasking)
                </div>
                <div className="font-mono text-[13px] font-bold text-lt-neutral">
                  {sysSettings?.ai_key_masked || 'Belum ada key — mode AI memakai engine deterministik lokal'}
                </div>
                {sysSettings?.ai_key_updated_at && (
                  <div className="text-[11px] text-lt-neutral-muted">
                    Diperbarui oleh {sysSettings.ai_key_updated_by || 'Super Admin'} ·{' '}
                    {new Date(sysSettings.ai_key_updated_at).toLocaleString('id-ID')}
                  </div>
                )}
              </div>

              <div>
                <label className="block text-[11.5px] font-bold text-lt-neutral mb-1">
                  Tempel API Key Baru
                </label>
                <div className="relative">
                  <input
                    type={showGeminiKeyInput ? 'text' : 'password'}
                    value={geminiApiKeyInput}
                    onChange={(e) => setGeminiApiKeyInput(e.target.value)}
                    placeholder={
                      aiProvider === 'gemini'
                        ? 'AIza... atau AQ...'
                        : 'sk-... / token provider'
                    }
                    autoComplete="off"
                    spellCheck={false}
                    className="w-full h-10 pl-3 pr-10 rounded-xl border border-lt-border text-[13px] font-mono bg-lt-surface-card focus:border-lt-primary outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowGeminiKeyInput((v) => !v)}
                    aria-label="Tampilkan atau sembunyikan input API Key"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-lt-neutral-subtle hover:text-lt-neutral"
                  >
                    <span className="material-symbols-outlined text-[18px]">
                      {showGeminiKeyInput ? 'visibility' : 'visibility_off'}
                    </span>
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="submit"
                  disabled={isSavingSettings || !geminiApiKeyInput.trim()}
                  className="flex-1 min-w-[130px] py-2.5 px-4 rounded-xl bg-lt-primary hover:bg-lt-primary-dark text-white font-extrabold text-[12.5px] transition-colors disabled:opacity-50"
                >
                  {isSavingSettings ? 'Menyimpan...' : 'Simpan API Key'}
                </button>
                <button
                  type="button"
                  onClick={() => void runDiscoverModels({ silent: false })}
                  disabled={isDiscoveringModels}
                  className="py-2.5 px-3.5 rounded-xl bg-lt-surface-canvas hover:bg-lt-primary-tint border border-lt-border hover:border-lt-primary text-lt-neutral font-bold text-[12.5px] transition-colors disabled:opacity-50"
                >
                  {isDiscoveringModels ? 'Memindai...' : 'Deteksi Model'}
                </button>
                <button
                  type="button"
                  onClick={() => void handleTestAiConnection()}
                  disabled={isTestingAi}
                  className="py-2.5 px-3.5 rounded-xl bg-lt-surface-canvas hover:bg-lt-primary-tint border border-lt-border hover:border-lt-primary text-lt-neutral font-bold text-[12.5px] transition-colors disabled:opacity-50"
                >
                  {isTestingAi ? 'Menguji...' : 'Uji Koneksi'}
                </button>
                {sysSettings?.ai_key_source === 'database' && (
                  <button
                    type="button"
                    onClick={() => void handleClearGeminiKey()}
                    disabled={isSavingSettings}
                    className="py-2.5 px-3 rounded-xl bg-lt-error-tint border border-lt-error-border text-lt-error font-bold text-[12px] transition-colors disabled:opacity-50"
                  >
                    Hapus Key DB
                  </button>
                )}
              </div>

              {aiTestResult && (
                <div
                  className={`p-3 rounded-xl border text-[12px] font-medium ${
                    aiTestResult.connected
                      ? 'bg-lt-primary-tint border-lt-primary-border text-lt-primary-dark'
                      : 'bg-lt-error-tint border-lt-error-border text-lt-error'
                  }`}
                >
                  <div>{aiTestResult.message}</div>
                  <div className="text-[11px] opacity-80 mt-0.5">
                    Model: {aiTestResult.model} · Latensi: {aiTestResult.latency_ms} ms
                  </div>
                </div>
              )}
            </form>

            <div className="bg-lt-surface-card rounded-xl p-5 border border-lt-border shadow-sm space-y-2.5">
              <div className="flex items-center gap-2 text-[13.5px] font-extrabold text-lt-neutral">
                <span className="material-symbols-outlined text-[18px] text-lt-primary">shield_lock</span>
                <span>Lapisan Keamanan Request &amp; Secret</span>
              </div>
              <ul className="space-y-1.5 text-[12px] text-lt-neutral-muted">
                <li>• Setiap request Web Portal wajib membawa header <code className="font-mono text-lt-neutral">X-API-Key</code> (diverifikasi <code className="font-mono text-lt-neutral">timingSafeEqual</code> 256-bit).</li>
                <li>• API Key AI dienkripsi <code className="font-mono text-lt-neutral">AES-256-CBC</code> sebelum disimpan &amp; dikirim via header otentikasi (bukan URL query).</li>
                <li>• Akses pengaturan dibatasi ketat hanya untuk <strong className="text-lt-neutral">Super Admin (Role 6)</strong>.</li>
              </ul>
            </div>
          </div>

          {/* Right: Live Model Picker ala 9router / Hermes */}
          <form
            onSubmit={handleSaveAiConfig}
            className="xl:col-span-7 bg-lt-surface-card rounded-xl p-6 border border-lt-border shadow-sm space-y-4"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-[16px] font-extrabold text-lt-neutral">
                  Daftar Model AI Tersedia
                </h2>
                <p className="text-[12px] text-lt-neutral-muted mt-0.5">
                  Model dideteksi langsung dari API Key Anda dan dapat dipilih seperti 9router / Hermes.
                </p>
              </div>
              <label className="inline-flex items-center gap-2 cursor-pointer px-3 py-1.5 rounded-lg bg-lt-surface-canvas border border-lt-border">
                <input
                  type="checkbox"
                  checked={aiRagEnabled}
                  onChange={(e) => setAiRagEnabled(e.target.checked)}
                  className="w-4 h-4 accent-lt-primary"
                />
                <span className="text-[12px] font-bold text-lt-neutral">
                  LLM {aiRagEnabled ? 'Aktif' : 'Nonaktif'}
                </span>
              </label>
            </div>

            {/* Active Selection & Search Bar */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-lt-neutral-muted uppercase tracking-wider mb-1">
                  Model Terpilih Saat Ini
                </label>
                <input
                  type="text"
                  value={aiModel}
                  onChange={(e) => setAiModel(e.target.value)}
                  placeholder="gemini-3.8-flash"
                  className="w-full h-9 px-3 rounded-xl border border-lt-border text-[12.5px] font-mono font-bold bg-lt-surface-canvas focus:bg-lt-surface-card focus:border-lt-primary outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-lt-neutral-muted uppercase tracking-wider mb-1">
                  Cari Model ({discoveredModels.length} terdeteksi)
                </label>
                <input
                  type="text"
                  value={modelSearchQuery}
                  onChange={(e) => setModelSearchQuery(e.target.value)}
                  placeholder="Cari flash, pro, claude, llama..."
                  className="w-full h-9 px-3 rounded-xl border border-lt-border text-[12.5px] bg-lt-surface-card focus:border-lt-primary outline-none"
                />
              </div>
            </div>

            {discoveryMessage && (
              <div className="px-3 py-2 rounded-xl bg-lt-surface-canvas border border-lt-border text-[11.5px] text-lt-neutral-muted flex items-center justify-between gap-2">
                <span>{discoveryMessage}</span>
                {isDiscoveringModels && (
                  <span className="text-lt-primary font-bold">Memuat...</span>
                )}
              </div>
            )}

            {/* Clickable Discovered Models Grid */}
            <div className="max-h-[340px] overflow-y-auto pr-1 space-y-2">
              {filteredDiscoveredModels.map((m) => {
                const selected = aiModel === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setAiModel(m.id)}
                    className={`w-full text-left p-3 rounded-xl border transition-colors flex items-center justify-between gap-3 ${
                      selected
                        ? 'bg-lt-primary-tint border-lt-primary'
                        : 'bg-lt-surface-canvas border-lt-border hover:border-lt-primary/50'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[13px] font-extrabold text-lt-neutral truncate">
                          {m.display_name}
                        </span>
                        {m.recommended && (
                          <span className="px-2 py-0.5 rounded text-[10px] font-extrabold bg-lt-primary text-white">
                            Rekomendasi
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] font-mono text-lt-neutral-muted truncate mt-0.5">
                        {m.id}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {m.input_token_limit ? (
                        <span className="px-2 py-0.5 rounded bg-lt-surface-card border border-lt-border text-[10.5px] font-bold text-lt-neutral-muted">
                          {m.input_token_limit >= 1_000_000
                            ? `${Math.round(m.input_token_limit / 1_000_000)}M ctx`
                            : `${Math.round(m.input_token_limit / 1000)}K ctx`}
                        </span>
                      ) : null}
                      {selected && (
                        <span className="material-symbols-outlined text-[18px] text-lt-primary">
                          check_circle
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}

              {filteredDiscoveredModels.length === 0 && (
                <div className="p-6 rounded-xl bg-lt-surface-canvas border border-lt-border text-center text-[12.5px] text-lt-neutral-muted">
                  {isDiscoveringModels
                    ? 'Sedang memindai daftar model dari API Key...'
                    : 'Tempel API Key di sebelah kiri atau klik "Deteksi Model" untuk menampilkan daftar model yang didukung akun Anda.'}
                </div>
              )}
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="submit"
                disabled={isSavingSettings || !aiModel.trim()}
                className="px-5 py-2.5 rounded-xl bg-lt-primary hover:bg-lt-primary-dark text-white font-extrabold text-[13px] shadow-sm transition-colors disabled:opacity-50"
              >
                {isSavingSettings ? 'Menyimpan...' : 'Simpan Konfigurasi AI'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* SECTION 5C: LIVE SERVER / HOST LAPTOP HARDWARE MONITORING */}
      {section === 'server' && (
        <div className="space-y-6">
          {/* Host Identity & Live Controls */}
          <div className="bg-lt-surface-card rounded-xl p-4 border border-lt-border shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[14px] font-extrabold text-lt-neutral">
                  {serverMetrics?.host.hostname || 'Host Server'}
                </span>
                <span className="px-2 py-0.5 rounded bg-lt-primary-tint text-lt-primary text-[10.5px] font-extrabold">
                  {serverMetrics?.host.platform === 'win32'
                    ? 'Windows Host'
                    : serverMetrics?.host.platform || '-'}
                </span>
                <span className="text-[11.5px] font-mono text-lt-neutral-muted">
                  Node {serverMetrics?.host.node_version || '-'}
                </span>
              </div>
              <div className="text-[12px] text-lt-neutral-muted truncate mt-0.5">
                {serverMetrics?.host.cpu_model || 'Memuat spesifikasi CPU...'}
              </div>
            </div>

            <label className="inline-flex items-center gap-2 cursor-pointer px-3 py-1.5 rounded-lg bg-lt-surface-canvas border border-lt-border shrink-0">
              <input
                type="checkbox"
                checked={autoRefreshServer}
                onChange={(e) => setAutoRefreshServer(e.target.checked)}
                className="w-4 h-4 accent-lt-primary"
              />
              <span className="text-[12px] font-bold text-lt-neutral">
                Auto-Refresh 5 dtk
              </span>
            </label>
          </div>

          {/* 4 Hardware Telemetry KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            {/* CPU */}
            <div className="bg-lt-surface-card rounded-xl p-5 border border-lt-border shadow-sm space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-lt-neutral-muted">
                  Penggunaan CPU
                </span>
                <span className="material-symbols-outlined text-[18px] text-lt-primary">memory</span>
              </div>
              <div className="text-[26px] font-extrabold text-lt-neutral leading-none">
                {serverMetrics ? `${serverMetrics.cpu.usage_percent}%` : '--'}
              </div>
              <div className="w-full h-2 rounded-full bg-lt-surface-canvas overflow-hidden border border-lt-border">
                <div
                  className={`h-full transition-all ${
                    (serverMetrics?.cpu.usage_percent || 0) >= 85 ? 'bg-lt-error' : 'bg-lt-primary'
                  }`}
                  style={{ width: `${Math.min(100, serverMetrics?.cpu.usage_percent || 0)}%` }}
                />
              </div>
              <div className="text-[11.5px] text-lt-neutral-muted">
                {serverMetrics?.cpu.cores || 0} core · {serverMetrics?.host.cpu_speed_mhz || 0} MHz
              </div>
            </div>

            {/* Temperature */}
            <div className="bg-lt-surface-card rounded-xl p-5 border border-lt-border shadow-sm space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-lt-neutral-muted">
                  Suhu Perangkat
                </span>
                <span
                  className={`px-2 py-0.5 rounded text-[10px] font-extrabold ${
                    serverMetrics?.thermal.status === 'critical'
                      ? 'bg-lt-error-tint text-lt-error'
                      : serverMetrics?.thermal.status === 'warm'
                        ? 'bg-lt-tertiary-tint text-lt-tertiary-text'
                        : 'bg-lt-primary-tint text-lt-primary'
                  }`}
                >
                  {serverMetrics?.thermal.status === 'critical'
                    ? 'Panas'
                    : serverMetrics?.thermal.status === 'warm'
                      ? 'Hangat'
                      : serverMetrics?.thermal.available
                        ? 'Normal'
                        : 'Terbatas'}
                </span>
              </div>
              <div className="text-[26px] font-extrabold text-lt-neutral leading-none">
                {serverMetrics?.thermal.available && serverMetrics.thermal.celsius !== null
                  ? `${serverMetrics.thermal.celsius}°C`
                  : 'N/A'}
              </div>
              <div className="text-[11.5px] text-lt-neutral-muted">
                {serverMetrics?.thermal.available
                  ? `Puncak ${serverMetrics.thermal.max_celsius}°C (${serverMetrics.thermal.zones[0]?.name || serverMetrics.thermal.source})`
                  : serverMetrics?.thermal.note || 'Memeriksa sensor termal...'}
              </div>
            </div>

            {/* RAM */}
            <div className="bg-lt-surface-card rounded-xl p-5 border border-lt-border shadow-sm space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-lt-neutral-muted">
                  Memori RAM
                </span>
                <span className="material-symbols-outlined text-[18px] text-lt-primary">developer_board</span>
              </div>
              <div className="text-[26px] font-extrabold text-lt-neutral leading-none">
                {serverMetrics ? `${serverMetrics.memory.usage_percent}%` : '--'}
              </div>
              <div className="w-full h-2 rounded-full bg-lt-surface-canvas overflow-hidden border border-lt-border">
                <div
                  className={`h-full transition-all ${
                    (serverMetrics?.memory.usage_percent || 0) >= 88 ? 'bg-lt-error' : 'bg-lt-primary'
                  }`}
                  style={{ width: `${Math.min(100, serverMetrics?.memory.usage_percent || 0)}%` }}
                />
              </div>
              <div className="text-[11.5px] text-lt-neutral-muted">
                {serverMetrics
                  ? `${serverMetrics.memory.used_gb} / ${serverMetrics.memory.total_gb} GB · Node ${serverMetrics.memory.node_rss_mb} MB`
                  : '-'}
              </div>
            </div>

            {/* Disk & Battery */}
            <div className="bg-lt-surface-card rounded-xl p-5 border border-lt-border shadow-sm space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-lt-neutral-muted">
                  Disk &amp; Daya Laptop
                </span>
                <span className="material-symbols-outlined text-[18px] text-lt-primary">hard_drive</span>
              </div>
              <div className="text-[26px] font-extrabold text-lt-neutral leading-none">
                {serverMetrics?.disks[0] ? `${serverMetrics.disks[0].usage_percent}%` : '--'}
              </div>
              <div className="text-[11.5px] text-lt-neutral-muted">
                {serverMetrics?.disks[0]
                  ? `${serverMetrics.disks[0].mount} ${serverMetrics.disks[0].used_gb} / ${serverMetrics.disks[0].total_gb} GB`
                  : 'Memuat partisi...'}
              </div>
              <div className="text-[11.5px] font-semibold text-lt-primary">
                {serverMetrics?.battery.present
                  ? `Baterai ${serverMetrics.battery.charge_percent}% · ${
                      serverMetrics.battery.charging ? 'Mengisi Daya' : 'Baterai'
                    }`
                  : 'Daya AC / Tanpa Baterai'}
              </div>
            </div>
          </div>

          {/* Trend Bars & Service Health */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
            <div className="xl:col-span-7 bg-lt-surface-card rounded-xl p-6 border border-lt-border shadow-sm space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-[15.5px] font-extrabold text-lt-neutral">
                    Grafik Beban CPU &amp; Suhu Real-Time
                  </h2>
                  <p className="text-[12px] text-lt-neutral-muted">
                    20 sampel terakhir (diperbarui tiap 5 detik saat halaman dibuka).
                  </p>
                </div>
                <span className="text-[11px] font-mono text-lt-neutral-muted">
                  {serverMetrics?.timestamp
                    ? new Date(serverMetrics.timestamp).toLocaleTimeString('id-ID')
                    : '-'}
                </span>
              </div>

              <div className="h-36 flex items-end gap-1.5 p-3 rounded-xl bg-lt-surface-canvas border border-lt-border">
                {(serverMetrics?.history || []).map((pt, idx) => (
                  <div
                    key={`${pt.timestamp}-${idx}`}
                    title={`CPU ${pt.cpu_percent}% · RAM ${pt.ram_percent}%${
                      pt.temp_c !== null ? ` · Suhu ${pt.temp_c}°C` : ''
                    }`}
                    className="flex-1 h-full flex flex-col justify-end items-center gap-1"
                  >
                    <div
                      className={`w-full rounded-t transition-all ${
                        pt.cpu_percent >= 85 ? 'bg-lt-error' : 'bg-lt-primary'
                      }`}
                      style={{ height: `${Math.max(8, Math.min(100, pt.cpu_percent))}%` }}
                    />
                  </div>
                ))}
                {(!serverMetrics?.history || serverMetrics.history.length === 0) && (
                  <div className="w-full text-center text-[12px] text-lt-neutral-muted self-center">
                    Menunggu sampel telemetri...
                  </div>
                )}
              </div>
            </div>

            <div className="xl:col-span-5 bg-lt-surface-card rounded-xl p-6 border border-lt-border shadow-sm space-y-3">
              <h2 className="text-[15.5px] font-extrabold text-lt-neutral">
                Kesehatan Layanan &amp; Uptime
              </h2>
              <div className="space-y-2.5 text-[12.5px]">
                <div className="p-3 rounded-xl bg-lt-surface-canvas border border-lt-border flex items-center justify-between">
                  <span className="font-bold text-lt-neutral">MySQL Database</span>
                  <span
                    className={`font-extrabold ${
                      serverMetrics?.services.mysql.status === 'connected'
                        ? 'text-lt-primary'
                        : 'text-lt-error'
                    }`}
                  >
                    {serverMetrics?.services.mysql.status === 'connected'
                      ? `Connected (${serverMetrics.services.mysql.latency_ms ?? 0} ms)`
                      : serverMetrics?.services.mysql.status || '-'}
                  </span>
                </div>
                <div className="p-3 rounded-xl bg-lt-surface-canvas border border-lt-border flex items-center justify-between">
                  <span className="font-bold text-lt-neutral">Redis Cache L2</span>
                  <span className="font-extrabold text-lt-neutral">
                    {serverMetrics?.services.redis.status || '-'}
                  </span>
                </div>
                <div className="p-3 rounded-xl bg-lt-surface-canvas border border-lt-border flex items-center justify-between">
                  <span className="font-bold text-lt-neutral">Uptime Laptop / OS</span>
                  <span className="font-mono font-bold text-lt-neutral">
                    {formatUptime(serverMetrics?.host.system_uptime_sec)}
                  </span>
                </div>
                <div className="p-3 rounded-xl bg-lt-surface-canvas border border-lt-border flex items-center justify-between">
                  <span className="font-bold text-lt-neutral">Uptime Proses Backend</span>
                  <span className="font-mono font-bold text-lt-neutral">
                    {formatUptime(serverMetrics?.host.process_uptime_sec)}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* SECTION 5B: SYSTEM FEATURE CONTROLS FOR ONE-BY-ONE REVIEW */}
      {section === 'settings' && (
        <form
          onSubmit={handleSaveFeatureSettings}
          className="bg-lt-surface-card rounded-xl p-6 border border-lt-border shadow-sm space-y-5 max-w-4xl"
        >
          <div>
            <h2 className="text-[16px] font-extrabold text-lt-neutral">
              Kontrol Fitur &amp; Kebijakan Portal Sistem
            </h2>
            <p className="text-[12px] text-lt-neutral-muted mt-0.5">
              Pengaturan di bawah langsung diterapkan di backend dan dapat Anda tinjau satu per satu.
            </p>
          </div>

          <div className="space-y-3">
            {/* Toggle 1: Public Registration */}
            <div className="p-4 rounded-xl bg-lt-surface-canvas border border-lt-border flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="text-[13.5px] font-extrabold text-lt-neutral">
                  1. Pendaftaran Mandiri Publik (Petani, Penjual, Pembeli)
                </div>
                <div className="text-[11.5px] text-lt-neutral-muted">
                  Mengizinkan pengguna baru mendaftar dari aplikasi. Akun Dinas, Penyuluh, &amp; Super Admin tetap selalu terkunci.
                </div>
              </div>
              <label className="inline-flex items-center gap-2 cursor-pointer shrink-0">
                <input
                  type="checkbox"
                  checked={publicRegistrationEnabled}
                  onChange={(e) => setPublicRegistrationEnabled(e.target.checked)}
                  className="w-4 h-4 accent-lt-primary"
                />
                <span className="text-[12px] font-bold text-lt-neutral">
                  {publicRegistrationEnabled ? 'Dibuka' : 'Ditutup'}
                </span>
              </label>
            </div>

            {/* Toggle 2: Retail Auto-Approve */}
            <div className="p-4 rounded-xl bg-lt-surface-canvas border border-lt-border flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="text-[13.5px] font-extrabold text-lt-neutral">
                  2. Aktivasi Instan Penjual Retail
                </div>
                <div className="text-[11.5px] text-lt-neutral-muted">
                  Bila aktif, toko Retail langsung APPROVED saat registrasi. Jika dimatikan, toko masuk antrean verifikasi Penyuluh (<code className="font-mono">PENDING_PPL</code>).
                </div>
              </div>
              <label className="inline-flex items-center gap-2 cursor-pointer shrink-0">
                <input
                  type="checkbox"
                  checked={retailAutoApproveEnabled}
                  onChange={(e) => setRetailAutoApproveEnabled(e.target.checked)}
                  className="w-4 h-4 accent-lt-primary"
                />
                <span className="text-[12px] font-bold text-lt-neutral">
                  {retailAutoApproveEnabled ? 'Instan' : 'Verifikasi PPL'}
                </span>
              </label>
            </div>

            {/* Control 3: Google OAuth Client ID */}
            <div className="p-4 rounded-xl bg-lt-surface-canvas border border-lt-border space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-[13.5px] font-extrabold text-lt-neutral">
                  3. Google OAuth Client ID (Login Gmail Web)
                </div>
                <span className="text-[10.5px] font-bold px-2 py-0.5 rounded bg-lt-surface-card border border-lt-border text-lt-neutral-muted">
                  Sumber: {sysSettings?.google_oauth_effective_source === 'database'
                    ? 'Database'
                    : sysSettings?.google_oauth_effective_source === 'env'
                      ? '.env'
                      : 'Kosong'}
                </span>
              </div>
              <input
                type="text"
                value={googleClientIdInput}
                onChange={(e) => setGoogleClientIdInput(e.target.value)}
                placeholder="xxxxx.apps.googleusercontent.com (kosongkan untuk memakai .env)"
                className="w-full h-10 px-3 rounded-xl border border-lt-border text-[12.5px] font-mono bg-lt-surface-card focus:border-lt-primary outline-none"
              />
            </div>

            {/* Control 4: Portal Announcement Banner */}
            <div className="p-4 rounded-xl bg-lt-surface-canvas border border-lt-border space-y-2.5">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className="text-[13.5px] font-extrabold text-lt-neutral">
                    4. Banner Pengumuman Operasional Portal
                  </div>
                  <div className="text-[11.5px] text-lt-neutral-muted">
                    Menampilkan pemberitahuan resmi di bagian atas Portal Web untuk Penyuluh, Dinas, dan Super Admin.
                  </div>
                </div>
                <label className="inline-flex items-center gap-2 cursor-pointer shrink-0">
                  <input
                    type="checkbox"
                    checked={portalAnnouncementActive}
                    onChange={(e) => setPortalAnnouncementActive(e.target.checked)}
                    className="w-4 h-4 accent-lt-primary"
                  />
                  <span className="text-[12px] font-bold text-lt-neutral">
                    {portalAnnouncementActive ? 'Tampil' : 'Sembunyi'}
                  </span>
                </label>
              </div>
              <textarea
                rows={2}
                maxLength={500}
                value={portalAnnouncementInput}
                onChange={(e) => setPortalAnnouncementInput(e.target.value)}
                placeholder="Contoh: Jadwal sinkronisasi sensor Sumenep pukul 22.00 WIB."
                className="w-full p-3 rounded-xl border border-lt-border text-[12.5px] bg-lt-surface-card focus:border-lt-primary outline-none resize-none"
              />
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={isSavingSettings}
              className="px-5 py-2.5 rounded-xl bg-lt-primary hover:bg-lt-primary-dark text-white font-extrabold text-[13px] shadow-sm transition-colors disabled:opacity-50"
            >
              {isSavingSettings ? 'Menyimpan...' : 'Simpan Pengaturan Fitur'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
};
