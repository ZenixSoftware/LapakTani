import { useState, useEffect, useCallback, useMemo } from 'react';
import { Header } from './components/Header';
import { Sidebar, type PortalModuleTab } from './components/Sidebar';
import { HeroBanner } from './components/HeroBanner';
import { QueueTable } from './components/QueueTable';
import { AuditDesk } from './components/AuditDesk';
import { LoginModal } from './components/LoginModal';
import { SmartAgriDashboard } from './components/SmartAgriDashboard';
import { SumenepLandMonitoring } from './components/SumenepLandMonitoring';
import { SensorDataTable } from './components/SensorDataTable';
import { AiPolicyBrief } from './components/AiPolicyBrief';
import { AiDecisionSupport } from './components/AiDecisionSupport';
import { PenyuluhStoreAndForumHub } from './components/PenyuluhStoreAndForumHub';
import { PlotInspectorModal } from './components/PlotInspectorModal';
import { WebDirectMessageDrawer } from './components/WebDirectMessageDrawer';
import {
  SuperAdminGovernanceHub,
  type SuperAdminSection,
} from './components/SuperAdminGovernanceHub';
import { SplashScreen } from './components/SplashScreen';
import {
  fetchPendingFarmers,
  fetchMonitoringLahan,
  fetchMonitoringSummary,
  fetchPublicSystemConfig,
  verifyFarmer,
  getAuthToken,
  getStoredUser,
  removeAuthToken,
  type PendingFarmer,
  type AuthUser,
  type LandPlotRecord,
  type MonitoringSummaryResponse,
  type PublicSystemConfig,
} from './services/api';

function isUserDinas(user: AuthUser | null): boolean {
  if (!user) return false;
  return user.role?.toLowerCase() === 'dinas' || user.role_id === 5;
}

function isUserSuperAdmin(user: AuthUser | null): boolean {
  if (!user) return false;
  return user.role?.toLowerCase() === 'superadmin' || user.role_id === 6;
}

const SUPERADMIN_TAB_TO_SECTION: Partial<Record<PortalModuleTab, SuperAdminSection>> = {
  'superadmin-authorities': 'authorities',
  'superadmin-stores': 'stores',
  'superadmin-ledger': 'ledger',
  'superadmin-ai': 'ai',
  'superadmin-settings': 'settings',
  'superadmin-server': 'server',
  'superadmin-overview': 'overview',
};

export function App() {
  const [activeTab, setActiveTab] = useState<PortalModuleTab>(() =>
    isUserSuperAdmin(getStoredUser()) ? 'superadmin-authorities' : 'dashboard'
  );
  const [farmers, setFarmers] = useState<PendingFarmer[]>([]);
  const [selectedFarmerId, setSelectedFarmerId] = useState<string>('');
  const [plots, setPlots] = useState<LandPlotRecord[]>([]);
  const [summary, setSummary] = useState<MonitoringSummaryResponse | null>(null);
  const [inspectedPlot, setInspectedPlot] = useState<LandPlotRecord | null>(null);

  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isLoadingMonitoring, setIsLoadingMonitoring] = useState<boolean>(true);
  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [toast, setToast] = useState<{
    message: string;
    type: 'success' | 'error' | 'info';
  } | null>(null);
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(() => getStoredUser());
  const [isLoginModalOpen, setIsLoginModalOpen] = useState<boolean>(() => !getAuthToken());
  const [isDmDrawerOpen, setIsDmDrawerOpen] = useState<boolean>(false);
  const [dmUnreadCount, setDmUnreadCount] = useState<number>(0);
  const [isSidebarOpen, setIsSidebarOpen] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 768 : true
  );
  const [showSplash, setShowSplash] = useState<boolean>(true);
  const [publicConfig, setPublicConfig] = useState<PublicSystemConfig | null>(null);
  const [noticeDismissed, setNoticeDismissed] = useState<boolean>(false);

  const loadPublicConfig = useCallback(async () => {
    try {
      const cfg = await fetchPublicSystemConfig();
      setPublicConfig(cfg);
      setNoticeDismissed(false);
    } catch {
      // Optional banner & client ID override fall back cleanly
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => setShowSplash(false), 750);
    return () => window.clearTimeout(timer);
  }, []);

  const isDinas = isUserDinas(currentUser);
  const isSuperAdmin = isUserSuperAdmin(currentUser);

  const mobileTabs = useMemo<{ id: PortalModuleTab; label: string }[]>(() => {
    if (isSuperAdmin) {
      return [
        { id: 'superadmin-authorities', label: 'Otoritas' },
        { id: 'superadmin-stores', label: 'Toko' },
        { id: 'superadmin-ledger', label: 'Ledger' },
        { id: 'superadmin-ai', label: 'AI & Key' },
        { id: 'superadmin-settings', label: 'Sistem' },
        { id: 'superadmin-server', label: 'Server' },
        { id: 'superadmin-overview', label: 'Audit MVP' },
        { id: 'dashboard', label: 'Lahan' },
        { id: 'peta-lahan', label: 'Peta' },
        { id: 'data-sensor', label: 'Sensor' },
      ];
    }
    if (isDinas) {
      return [
        { id: 'dashboard', label: 'Dashboard' },
        { id: 'peta-lahan', label: 'Peta GIS' },
        { id: 'data-sensor', label: 'Sensor' },
        { id: 'policy-brief', label: 'Policy Brief' },
      ];
    }
    return [
      { id: 'dashboard', label: 'Dashboard' },
      { id: 'peta-lahan', label: 'Peta GIS' },
      { id: 'data-sensor', label: 'Sensor' },
      { id: 'rag-decision', label: 'AI Decision' },
      { id: 'validasi', label: 'Validasi' },
      { id: 'toko-forum', label: 'Toko & Forum' },
    ];
  }, [isDinas, isSuperAdmin]);

  const showToast = useCallback(
    (message: string, type: 'success' | 'error' | 'info' = 'success') => {
      setToast({ message, type });
      window.setTimeout(() => {
        setToast(null);
      }, 4500);
    },
    []
  );

  // Enforce strict role separation on active tab
  useEffect(() => {
    if (isSuperAdmin) {
      if (
        activeTab === 'validasi' ||
        activeTab === 'rag-decision' ||
        activeTab === 'toko-forum' ||
        activeTab === 'policy-brief'
      ) {
        setActiveTab('superadmin-authorities');
      }
      return;
    }
    if (activeTab in SUPERADMIN_TAB_TO_SECTION) {
      setActiveTab('dashboard');
      return;
    }
    if (isDinas && (activeTab === 'validasi' || activeTab === 'rag-decision' || activeTab === 'toko-forum')) {
      setActiveTab('dashboard');
    } else if (!isDinas && activeTab === 'policy-brief') {
      setActiveTab('dashboard');
    }
  }, [isDinas, isSuperAdmin, activeTab]);

  const loadMonitoringData = useCallback(
    async (quiet = false) => {
      if (!quiet) setIsLoadingMonitoring(true);
      try {
        const [lahanRows, summaryData] = await Promise.all([
          fetchMonitoringLahan('all'),
          fetchMonitoringSummary(),
        ]);
        setPlots(lahanRows);
        setSummary(summaryData);
      } catch (err) {
        console.error('[WEB] Error fetching Sumenep monitoring data:', err);
        if (!quiet) {
          showToast(
            err instanceof Error ? err.message : 'Gagal memuat data monitoring Sumenep.',
            'error'
          );
        }
      } finally {
        if (!quiet) setIsLoadingMonitoring(false);
      }
    },
    [showToast]
  );

  const loadData = useCallback(
    async (quiet = false) => {
      const user = getStoredUser();
      if (isUserDinas(user) || isUserSuperAdmin(user)) {
        setFarmers([]);
        setIsLoading(false);
        return;
      }
      if (!quiet) setIsLoading(true);
      try {
        const data = await fetchPendingFarmers();
        setFarmers(data);
        if (data.length > 0) {
          setSelectedFarmerId((prevId) => {
            const exists = data.some((f) => f.id === prevId || f.user_id === prevId);
            return exists ? prevId : data[0].id || data[0].user_id;
          });
        } else {
          setSelectedFarmerId('');
        }
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'Gagal memuat antrean petani.';
        console.error('[WEB] Error fetching pending farmers:', err);
        if (message.includes('401')) {
          setIsLoginModalOpen(true);
          showToast('Sesi autentikasi belum tersedia atau kedaluwarsa. Silakan masuk.', 'error');
        } else {
          showToast(message, 'error');
        }
      } finally {
        if (!quiet) setIsLoading(false);
      }
    },
    [showToast]
  );

  useEffect(() => {
    void loadPublicConfig();
    void loadMonitoringData();
    if (getAuthToken()) {
      void loadData();
    } else {
      setIsLoading(false);
      setIsLoginModalOpen(true);
    }
  }, [loadData, loadMonitoringData, loadPublicConfig]);

  const handleLoginSuccess = (user: AuthUser) => {
    setCurrentUser(user);
    setIsLoginModalOpen(false);
    const dinasRole = isUserDinas(user);
    const superAdminRole = isUserSuperAdmin(user);
    setActiveTab(superAdminRole ? 'superadmin-authorities' : 'dashboard');
    showToast(
      `Berhasil masuk sebagai ${
        user.full_name ||
        (superAdminRole
          ? 'Super Admin Pusat'
          : dinasRole
            ? 'Dinas Pertanian'
            : 'Penyuluh Pertanian')
      }.`,
      'success'
    );
    if (!dinasRole && !superAdminRole) {
      void loadData();
    } else {
      setFarmers([]);
      setIsLoading(false);
    }
    void loadMonitoringData(true);
  };

  const handleLogout = () => {
    removeAuthToken();
    setCurrentUser(null);
    setFarmers([]);
    setSelectedFarmerId('');
    setActiveTab('dashboard');
    setIsLoginModalOpen(true);
    showToast('Sesi keluar berhasil.', 'info');
  };

  const handleVerify = async (id: string, status: 'verified' | 'rejected', notes: string) => {
    setIsProcessing(true);
    try {
      const res = await verifyFarmer(id, status, notes);
      const actionText = status === 'verified' ? 'disetujui' : 'ditolak';
      showToast(res.message || `Akun petani berhasil ${actionText}.`, 'success');
      await loadData(true);
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'Terjadi kesalahan saat memproses permohonan.';
      console.error('[WEB] Verification failed:', err);
      if (message.includes('401')) {
        setIsLoginModalOpen(true);
      }
      showToast(message, 'error');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleSyncAll = async () => {
    setIsSyncing(true);
    try {
      await Promise.all([
        loadMonitoringData(true),
        getAuthToken() && !isDinas && !isSuperAdmin ? loadData(true) : Promise.resolve(),
      ]);
      showToast('Sinkronisasi Portal Sumenep berhasil diperbarui.', 'info');
    } finally {
      setIsSyncing(false);
    }
  };

  const handleQuickReview = () => {
    if (farmers.length > 0) {
      const firstPending = farmers[0];
      setSelectedFarmerId(firstPending.id || firstPending.user_id);
      showToast(`Membuka audit prioritas: ${firstPending.name || firstPending.full_name}`, 'info');
    }
  };

  const handlePlotUpdated = (updated: LandPlotRecord) => {
    setPlots((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
    setInspectedPlot((prev) => (prev && prev.id === updated.id ? updated : prev));
    void loadMonitoringData(true);
  };

  const selectedFarmer =
    farmers.find((f) => f.id === selectedFarmerId || f.user_id === selectedFarmerId) ||
    (farmers.length > 0 ? farmers[0] : null);

  const displayedFarmers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return farmers;
    return farmers.filter(
      (f) =>
        (f.name || f.full_name || '').toLowerCase().includes(q) ||
        (f.nik || f.nik_number || '').includes(q) ||
        (f.poktan || '').toLowerCase().includes(q) ||
        (f.village || '').toLowerCase().includes(q)
    );
  }, [farmers, searchQuery]);

  const displayedPlots = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return plots;
    return plots.filter((p) =>
      [p.nama_desa, p.kecamatan, p.kelompok_tani, p.komoditas, p.varietas]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q))
    );
  }, [plots, searchQuery]);

  return (
    <div className="text-lt-neutral antialiased bg-lt-surface-canvas min-h-screen flex flex-col">
      <SplashScreen visible={showSplash} />

      {/* Toast Notification */}
      {toast && (
        <div
          className={`fixed bottom-5 right-5 z-[60] px-4 py-3 rounded-xl shadow-md border text-[13px] font-semibold flex items-center gap-2.5 transition-all ${
            toast.type === 'success'
              ? 'bg-lt-primary text-white border-lt-primary-dark'
              : toast.type === 'error'
                ? 'bg-lt-error text-white border-lt-error'
                : 'bg-lt-secondary text-white border-lt-secondary-dark'
          }`}
        >
          <span className="material-symbols-outlined text-[18px]">
            {toast.type === 'success' ? 'check_circle' : toast.type === 'error' ? 'error' : 'info'}
          </span>
          <span>{toast.message}</span>
        </div>
      )}

      {/* TOP APP BAR */}
      <Header
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        onSync={handleSyncAll}
        isSyncing={isSyncing}
        currentUser={currentUser}
        onOpenLogin={() => setIsLoginModalOpen(true)}
        onOpenDm={() => setIsDmDrawerOpen(true)}
        dmUnreadCount={dmUnreadCount}
        isSidebarOpen={isSidebarOpen}
        onToggleSidebar={() => setIsSidebarOpen((prev) => !prev)}
      />

      <div className="flex pt-16 min-h-screen">
        {/* LEFT SIDEBAR */}
        <Sidebar
          pendingCount={farmers.length}
          activeTab={activeTab}
          onTabChange={setActiveTab}
          currentUser={currentUser}
          onLogout={handleLogout}
          isOpen={isSidebarOpen}
          onClose={() => setIsSidebarOpen(false)}
        />

        {/* MAIN WORKSPACE */}
        <main
          className={`flex-1 transition-all duration-200 ease-out p-5 lg:p-8 overflow-x-hidden ${
            isSidebarOpen ? 'md:pl-[268px] lg:pl-[284px]' : 'md:pl-5 lg:pl-8'
          }`}
        >
          <div className="max-w-[1440px] mx-auto space-y-6">
            {/* Admin Operational Announcement Banner */}
            {publicConfig?.portal_announcement_active &&
              publicConfig.portal_announcement.trim() &&
              !noticeDismissed && (
                <div className="px-4 py-2.5 rounded-xl bg-lt-primary-tint border border-lt-primary-border text-lt-neutral text-[12.5px] flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="material-symbols-outlined text-[18px] text-lt-primary shrink-0">
                      campaign
                    </span>
                    <span className="font-medium truncate">
                      {publicConfig.portal_announcement}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setNoticeDismissed(true)}
                    aria-label="Tutup pengumuman"
                    className="p-1 rounded-lg text-lt-neutral-muted hover:text-lt-neutral shrink-0"
                  >
                    <span className="material-symbols-outlined text-[16px]">close</span>
                  </button>
                </div>
              )}

            {/* Compact Mobile View Switcher */}
            <div className="flex md:hidden gap-1.5 overflow-x-auto pb-1">
              {mobileTabs.map((tab) => {
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`shrink-0 py-2 px-3 rounded-xl text-[12px] font-bold transition-all ${
                      active
                        ? 'bg-lt-primary text-white shadow-sm'
                        : 'bg-lt-surface-card text-lt-neutral border border-lt-border'
                    }`}
                  >
                    {tab.label}
                    {tab.id === 'validasi' ? ` (${farmers.length})` : ''}
                  </button>
                );
              })}
            </div>

            {isSuperAdmin && SUPERADMIN_TAB_TO_SECTION[activeTab] && (
              <SuperAdminGovernanceHub
                section={SUPERADMIN_TAB_TO_SECTION[activeTab]!}
                currentUser={currentUser}
                onShowToast={showToast}
                onSettingsUpdated={() => void loadPublicConfig()}
              />
            )}

            {activeTab === 'dashboard' && (
              <SmartAgriDashboard
                plots={displayedPlots}
                summary={summary}
                pendingFarmerCount={farmers.length}
                userRole={currentUser?.role}
                isLoading={isLoadingMonitoring}
                onRefresh={() => void loadMonitoringData(false)}
                onNavigateTab={setActiveTab}
                onInspectPlot={setInspectedPlot}
              />
            )}

            {activeTab === 'peta-lahan' && (
              <SumenepLandMonitoring
                plots={displayedPlots}
                isLoading={isLoadingMonitoring}
                onRefresh={() => void loadMonitoringData(false)}
                onInspectPlot={setInspectedPlot}
              />
            )}

            {activeTab === 'data-sensor' && (
              <SensorDataTable
                plots={displayedPlots}
                isLoading={isLoadingMonitoring}
                onRefresh={() => void loadMonitoringData(false)}
                onInspectPlot={setInspectedPlot}
              />
            )}

            {activeTab === 'rag-decision' && !isDinas && !isSuperAdmin && (
              <AiDecisionSupport
                plots={displayedPlots}
                onRefresh={() => void loadMonitoringData(false)}
                onInspectPlot={setInspectedPlot}
                onShowToast={showToast}
              />
            )}

            {activeTab === 'toko-forum' && !isDinas && !isSuperAdmin && (
              <PenyuluhStoreAndForumHub onShowToast={showToast} />
            )}

            {activeTab === 'policy-brief' && isDinas && !isSuperAdmin && (
              <AiPolicyBrief
                plots={displayedPlots}
                summary={summary}
                onRefresh={() => void loadMonitoringData(false)}
                onInspectPlot={setInspectedPlot}
                onShowToast={showToast}
              />
            )}

            {activeTab === 'validasi' && !isDinas && !isSuperAdmin && (
              <>
                <HeroBanner
                  totalQueue={farmers.length}
                  onSync={handleSyncAll}
                  onQuickReview={handleQuickReview}
                  isSyncing={isSyncing}
                />

                <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
                  <QueueTable
                    farmers={displayedFarmers}
                    selectedFarmerId={selectedFarmerId}
                    onSelectFarmer={(farmer) =>
                      setSelectedFarmerId(farmer.id || farmer.user_id)
                    }
                    isLoading={isLoading}
                    onRefresh={() => void loadData(false)}
                  />

                  <AuditDesk
                    farmer={selectedFarmer}
                    onVerify={handleVerify}
                    isProcessing={isProcessing}
                  />
                </div>
              </>
            )}
          </div>
        </main>
      </div>

      {/* Click-to-Inspect 8-in-1 Drawer Modal */}
      <PlotInspectorModal
        plot={inspectedPlot}
        readOnly={isDinas || isSuperAdmin}
        onClose={() => setInspectedPlot(null)}
        onPlotUpdated={handlePlotUpdated}
        onShowToast={showToast}
      />

      {/* Web Direct Messaging (6 Roles) Slide-Over Drawer */}
      <WebDirectMessageDrawer
        isOpen={isDmDrawerOpen}
        onClose={() => setIsDmDrawerOpen(false)}
        currentUser={currentUser}
        onShowToast={showToast}
        onUnreadCountChange={setDmUnreadCount}
      />

      {/* Web Authentication Modal (Penyuluh BPP / Dinas Pertanian / Super Admin) */}
      <LoginModal
        isOpen={isLoginModalOpen}
        onClose={getAuthToken() ? () => setIsLoginModalOpen(false) : undefined}
        onSuccess={handleLoginSuccess}
        googleClientIdOverride={publicConfig?.google_oauth_client_id}
      />
    </div>
  );
}

export default App;
