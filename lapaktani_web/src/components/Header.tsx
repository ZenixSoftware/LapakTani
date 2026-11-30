import React from 'react';
import type { AuthUser } from '../services/api';

interface HeaderProps {
  searchQuery: string;
  onSearchChange: (query: string) => void;
  onSync: () => void;
  isSyncing: boolean;
  currentUser?: AuthUser | null;
  onOpenLogin?: () => void;
  onOpenDm?: () => void;
  dmUnreadCount?: number;
  isSidebarOpen: boolean;
  onToggleSidebar: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  searchQuery,
  onSearchChange,
  onSync,
  isSyncing,
  currentUser,
  onOpenLogin,
  onOpenDm,
  dmUnreadCount = 0,
  isSidebarOpen,
  onToggleSidebar,
}) => {
  const isDinas =
    currentUser?.role?.toLowerCase() === 'dinas' || currentUser?.role_id === 5;
  const isSuperAdmin =
    currentUser?.role?.toLowerCase() === 'superadmin' || currentUser?.role_id === 6;

  return (
    <header className="fixed top-0 left-0 right-0 h-16 bg-lt-surface-card z-40 border-b border-lt-border shadow-[0_1px_2px_rgba(61,50,40,0.04)] flex items-center justify-between px-4 lg:px-6">
      <div className="flex items-center gap-3 flex-shrink-0">
        <button
          type="button"
          onClick={onToggleSidebar}
          aria-label="Buka atau tutup menu navigasi"
          aria-expanded={isSidebarOpen}
          title={isSidebarOpen ? 'Tutup menu navigasi' : 'Buka menu navigasi'}
          className="flex items-center gap-2.5 px-2.5 py-1.5 -ml-2 rounded-xl hover:bg-lt-surface-canvas active:scale-[0.99] transition-all"
        >
          <div className="w-8 h-8 rounded-lg bg-lt-primary flex items-center justify-center text-white">
            <span className="material-symbols-outlined text-[19px]">eco</span>
          </div>
          <div className="flex items-baseline gap-1.5">
            <span className="font-extrabold text-[15px] tracking-tight text-lt-neutral">
              LAPAKTANI
            </span>
            <span className="hidden sm:inline text-[12px] font-medium text-lt-neutral-muted">
              · {isSuperAdmin ? 'Super Admin' : isDinas ? 'Dinas' : 'Penyuluh'}
            </span>
          </div>
          <span className="material-symbols-outlined text-[18px] text-lt-neutral-muted ml-0.5">
            {isSidebarOpen ? 'menu_open' : 'menu'}
          </span>
        </button>

        <div className="hidden md:block h-6 w-px bg-lt-border" />
      </div>

      {/* Global Search Bar */}
      <div className="hidden md:flex items-center flex-1 max-w-lg mx-4">
        <div className="relative w-full">
          <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-lt-neutral-subtle text-[18px]">
            search
          </span>
          <input
            className="w-full h-9 pl-9 pr-4 rounded-lg bg-lt-surface-canvas border border-lt-border text-[13px] text-lt-neutral placeholder-lt-neutral-subtle focus:bg-lt-surface-card focus:border-lt-primary focus:ring-2 focus:ring-lt-primary/15 transition-all outline-none"
            placeholder="Cari desa, poktan, komoditas, atau NIK..."
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
          />
        </div>
      </div>

      {/* Header Actions */}
      <div className="flex items-center gap-2">
        {currentUser && onOpenDm && (
          <button
            type="button"
            onClick={onOpenDm}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-lt-surface-card hover:bg-lt-surface-canvas text-lt-neutral border border-lt-border hover:border-lt-primary font-semibold text-[12.5px] transition-colors"
          >
            <span className="material-symbols-outlined text-[17px] text-lt-primary">forum</span>
            <span>Pesan</span>
            {dmUnreadCount > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-lt-error text-white text-[10px] font-bold leading-none">
                {dmUnreadCount > 99 ? '99+' : dmUnreadCount}
              </span>
            )}
          </button>
        )}

        <button
          type="button"
          onClick={onSync}
          disabled={isSyncing}
          title="Sinkronkan data"
          className="hidden sm:inline-flex items-center justify-center w-9 h-9 rounded-lg bg-lt-surface-card hover:bg-lt-surface-canvas text-lt-neutral-muted hover:text-lt-primary border border-lt-border hover:border-lt-primary transition-colors disabled:opacity-50"
        >
          <span
            className={`material-symbols-outlined text-[18px] ${
              isSyncing ? 'animate-spin text-lt-primary' : ''
            }`}
          >
            sync
          </span>
        </button>

        {!currentUser ? (
          <button
            type="button"
            onClick={onOpenLogin}
            className="flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-lt-primary hover:bg-lt-primary-dark text-white font-semibold text-[12.5px] transition-colors"
          >
            <span className="material-symbols-outlined text-[16px]">login</span>
            <span>Masuk</span>
          </button>
        ) : (
          <div className="md:hidden w-8 h-8 rounded-lg bg-lt-primary-tint text-lt-primary border border-lt-primary-border flex items-center justify-center font-bold text-[12px]">
            {currentUser.full_name
              ? currentUser.full_name
                  .split(' ')
                  .map((n) => n[0])
                  .slice(0, 2)
                  .join('')
                  .toUpperCase()
              : 'LT'}
          </div>
        )}
      </div>
    </header>
  );
};
