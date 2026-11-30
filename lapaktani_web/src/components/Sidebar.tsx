import React from 'react';
import type { AuthUser } from '../services/api';

export type PortalModuleTab =
  | 'dashboard'
  | 'peta-lahan'
  | 'data-sensor'
  | 'rag-decision'
  | 'toko-forum'
  | 'policy-brief'
  | 'validasi'
  | 'superadmin-authorities'
  | 'superadmin-stores'
  | 'superadmin-ledger'
  | 'superadmin-ai'
  | 'superadmin-settings'
  | 'superadmin-server'
  | 'superadmin-overview';

interface SidebarProps {
  pendingCount: number;
  activeTab: PortalModuleTab;
  onTabChange: (tab: PortalModuleTab) => void;
  currentUser?: AuthUser | null;
  onLogout?: () => void;
  isOpen: boolean;
  onClose?: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  pendingCount,
  activeTab,
  onTabChange,
  currentUser,
  onLogout,
  isOpen,
  onClose,
}) => {
  const isDinas =
    currentUser?.role?.toLowerCase() === 'dinas' || currentUser?.role_id === 5;
  const isSuperAdmin =
    currentUser?.role?.toLowerCase() === 'superadmin' || currentUser?.role_id === 6;

  type NavItem = { id: PortalModuleTab; label: string; icon: string };

  const superAdminGroups: { title: string; items: NavItem[] }[] = [
    {
      title: 'Tata Kelola',
      items: [
        { id: 'superadmin-authorities', label: 'Provisioning Otoritas', icon: 'verified_user' },
        { id: 'superadmin-stores', label: 'Pengawasan Toko', icon: 'storefront' },
        { id: 'superadmin-ledger', label: 'Fee Ledger 2%', icon: 'account_balance_wallet' },
      ],
    },
    {
      title: 'Sistem & AI',
      items: [
        { id: 'superadmin-ai', label: 'Konfigurasi AI & Key', icon: 'psychology' },
        { id: 'superadmin-settings', label: 'Kontrol Fitur Sistem', icon: 'tune' },
        { id: 'superadmin-server', label: 'Monitoring Server', icon: 'monitor_heart' },
        { id: 'superadmin-overview', label: 'Audit 6-Role & MVP', icon: 'monitoring' },
      ],
    },
    {
      title: 'Monitoring',
      items: [
        { id: 'dashboard', label: 'Ringkasan Lahan', icon: 'space_dashboard' },
        { id: 'peta-lahan', label: 'Peta Lahan', icon: 'map' },
        { id: 'data-sensor', label: 'Data Sensor', icon: 'sensors' },
      ],
    },
  ];

  const menuUtamaItems: NavItem[] = [
    { id: 'dashboard', label: 'Dashboard', icon: 'space_dashboard' },
    { id: 'peta-lahan', label: 'Peta Lahan', icon: 'map' },
    { id: 'data-sensor', label: 'Data Sensor', icon: 'sensors' },
    isDinas
      ? { id: 'policy-brief', label: 'AI Policy Brief', icon: 'policy' }
      : { id: 'rag-decision', label: 'AI Decision Support', icon: 'psychology' },
  ];

  const handleSelectTab = (tab: PortalModuleTab) => {
    onTabChange(tab);
    if (typeof window !== 'undefined' && window.innerWidth < 768) {
      onClose?.();
    }
  };

  const renderNavItem = (item: NavItem) => {
    const active = activeTab === item.id;
    return (
      <button
        key={item.id}
        type="button"
        onClick={() => handleSelectTab(item.id)}
        className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-[13px] transition-colors ${
          active
            ? 'bg-lt-primary-tint text-lt-primary font-semibold'
            : 'text-lt-neutral-muted hover:bg-lt-surface-canvas hover:text-lt-neutral font-medium'
        }`}
      >
        <span
          className={`material-symbols-outlined text-[19px] ${
            active ? 'text-lt-primary' : 'text-lt-neutral-subtle'
          }`}
        >
          {item.icon}
        </span>
        <span className="truncate">{item.label}</span>
      </button>
    );
  };

  return (
    <>
      {isOpen && (
        <div
          className="fixed inset-0 top-16 z-20 bg-black/25 md:hidden"
          onClick={onClose}
          aria-hidden="true"
        />
      )}

      <aside
        className={`fixed top-[76px] bottom-3 left-3 w-60 lg:w-64 rounded-2xl bg-lt-surface-card border border-lt-border shadow-sm z-30 flex flex-col justify-between text-lt-neutral transition-all duration-200 ease-out ${
          isOpen
            ? 'translate-x-0 opacity-100'
            : '-translate-x-[calc(100%+20px)] opacity-0 pointer-events-none'
        }`}
      >
        <div className="p-4 space-y-5 overflow-y-auto custom-scrollbar flex-1">
          {isSuperAdmin ? (
            superAdminGroups.map((group, idx) => (
              <div
                key={group.title}
                className={idx > 0 ? 'pt-4 border-t border-lt-border/60' : ''}
              >
                <span className="text-[10.5px] font-semibold tracking-wider text-lt-neutral-subtle uppercase px-3">
                  {group.title}
                </span>
                <nav className="mt-2 space-y-1">{group.items.map(renderNavItem)}</nav>
              </div>
            ))
          ) : (
            <div>
              <span className="text-[10.5px] font-semibold tracking-wider text-lt-neutral-subtle uppercase px-3">
                Menu Utama
              </span>
              <nav className="mt-2 space-y-1">{menuUtamaItems.map(renderNavItem)}</nav>
            </div>
          )}

          {/* MANAJEMEN & VALIDASI (Exclusive to Penyuluh BPP) */}
          {!isDinas && !isSuperAdmin && (
            <div>
              <span className="text-[10.5px] font-semibold tracking-wider text-lt-neutral-subtle uppercase px-3">
                Manajemen
              </span>
              <nav className="mt-2 space-y-1">
                <button
                  type="button"
                  onClick={() => handleSelectTab('validasi')}
                  className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-[13px] transition-colors ${
                    activeTab === 'validasi'
                      ? 'bg-lt-primary-tint text-lt-primary font-semibold'
                      : 'text-lt-neutral-muted hover:bg-lt-surface-canvas hover:text-lt-neutral font-medium'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <span
                      className={`material-symbols-outlined text-[19px] ${
                        activeTab === 'validasi' ? 'text-lt-primary' : 'text-lt-neutral-subtle'
                      }`}
                    >
                      verified_user
                    </span>
                    <span>Validasi Petani</span>
                  </div>
                  {pendingCount > 0 && (
                    <span
                      className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                        activeTab === 'validasi'
                          ? 'bg-lt-primary text-white'
                          : 'bg-lt-primary-tint text-lt-primary'
                      }`}
                    >
                      {pendingCount}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => handleSelectTab('toko-forum')}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-[13px] transition-colors ${
                    activeTab === 'toko-forum'
                      ? 'bg-lt-primary-tint text-lt-primary font-semibold'
                      : 'text-lt-neutral-muted hover:bg-lt-surface-canvas hover:text-lt-neutral font-medium'
                  }`}
                >
                  <span
                    className={`material-symbols-outlined text-[19px] ${
                      activeTab === 'toko-forum' ? 'text-lt-primary' : 'text-lt-neutral-subtle'
                    }`}
                  >
                    storefront
                  </span>
                  <span>Toko &amp; Forum</span>
                </button>
              </nav>
            </div>
          )}
        </div>

        {/* User Profile in Sidebar Footer */}
        <div className="p-3.5 border-t border-lt-border/80 bg-lt-surface-card rounded-b-2xl">
          <div className="flex items-center justify-between gap-2 px-1 py-1">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-lt-primary-tint text-lt-primary flex items-center justify-center font-bold text-[12px] flex-shrink-0">
                {currentUser?.full_name
                  ? currentUser.full_name
                      .split(' ')
                      .map((n) => n[0])
                      .slice(0, 2)
                      .join('')
                      .toUpperCase()
                  : isSuperAdmin
                    ? 'SA'
                    : isDinas
                      ? 'DN'
                      : 'PL'}
              </div>
              <div className="min-w-0">
                <p className="text-[12.5px] font-semibold text-lt-neutral truncate">
                  {currentUser?.full_name ||
                    (isSuperAdmin
                      ? 'Super Admin Pusat'
                      : isDinas
                        ? 'Dinas Pertanian'
                        : 'Penyuluh Sumenep')}
                </p>
                <span className="text-[11px] text-lt-neutral-muted truncate block">
                  {currentUser?.email ||
                    (isSuperAdmin
                      ? 'superadmin@lapaktani.id'
                      : isDinas
                        ? 'dinas@lapaktani.id'
                        : 'penyuluh@lapaktani.id')}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={onLogout}
              className="p-1.5 rounded-lg text-lt-neutral-muted hover:text-lt-error hover:bg-lt-error-tint transition-colors shrink-0"
              title="Keluar"
            >
              <span className="material-symbols-outlined text-[18px]">logout</span>
            </button>
          </div>
        </div>
      </aside>
    </>
  );
};
