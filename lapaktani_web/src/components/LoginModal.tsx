import React, { useEffect, useRef, useState } from 'react';
import {
  GOOGLE_CLIENT_ID,
  getRecentLogins,
  loginPenyuluh,
  loginWithGoogleToken,
  removeRecentLogin,
  type AuthUser,
  type RecentLoginAccount,
} from '../services/api';

interface LoginModalProps {
  isOpen: boolean;
  onClose?: () => void;
  onSuccess: (user: AuthUser) => void;
  googleClientIdOverride?: string;
}

interface GoogleAccountsIdApi {
  initialize: (config: {
    client_id: string;
    callback: (response: { credential?: string }) => void;
    login_hint?: string;
    auto_select?: boolean;
  }) => void;
  renderButton: (
    parent: HTMLElement,
    options: Record<string, string | number>
  ) => void;
  prompt: () => void;
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        id?: GoogleAccountsIdApi;
      };
    };
  }
}

// Demo quick-login buttons ship only in `vite dev` or when VITE_ENABLE_DEMO_LOGIN=true.
// In production builds the credentials below are dead code and stripped from the bundle.
const SHOW_DEMO_ACCOUNTS =
  import.meta.env.DEV || import.meta.env.VITE_ENABLE_DEMO_LOGIN === 'true';

const DEMO_ACCOUNTS: ReadonlyArray<{ key: string; label: string; email: string; password: string }> = SHOW_DEMO_ACCOUNTS ? [
  {
    key: 'penyuluh',
    label: 'Penyuluh',
    email: 'penyuluh@lapaktani.id',
    password: 'penyuluh123',
  },
  {
    key: 'dinas',
    label: 'Dinas',
    email: 'dinas@lapaktani.id',
    password: 'dinas123',
  },
  {
    key: 'superadmin',
    label: 'Super Admin',
    email: 'superadmin@lapaktani.id',
    password: 'superadmin123',
  },
] : [];

const ROLE_LABELS: Record<string, string> = {
  penyuluh: 'Penyuluh BPP',
  dinas: 'Dinas Pertanian',
  superadmin: 'Super Admin',
  admin: 'Penjual / Poktan',
  petani: 'Petani',
  pembeli: 'Pembeli',
};

const SHOWCASE_SLIDES = [
  {
    title: 'Seluruh data lahan & koordinasi tani dalam satu tempat.',
    caption: 'Monitoring sensor tanah 8-in-1, validasi petani, dan rekomendasi AI Sumenep.',
  },
  {
    title: 'Keputusan agronomi berbasis data nyata lapangan.',
    caption: 'Terintegrasi langsung antara Penyuluh BPP, Dinas Pertanian, dan kelompok tani.',
  },
  {
    title: 'Komunikasi real-time lintas peran tanpa jeda.',
    caption: 'Direct Message instan dan forum desa terpadu langsung dari portal web.',
  },
];

function formatRelativeLoginTime(iso: string): string {
  const ms = Date.now() - new Date(iso).getTime();
  if (Number.isNaN(ms) || ms < 60_000) return 'Baru saja';
  const mins = Math.floor(ms / 60_000);
  if (mins < 60) return `${mins} mnt lalu`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} jam lalu`;
  const days = Math.floor(hours / 24);
  return `${days} hr lalu`;
}

export const LoginModal: React.FC<LoginModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
  googleClientIdOverride,
}) => {
  const effectiveGoogleClientId = (googleClientIdOverride || GOOGLE_CLIENT_ID).trim();
  const [email, setEmail] = useState('penyuluh@lapaktani.id');
  const [password, setPassword] = useState('penyuluh123');
  const [showPassword, setShowPassword] = useState(false);
  const [showRecoveryHint, setShowRecoveryHint] = useState(false);
  const [recentLogins, setRecentLogins] = useState<RecentLoginAccount[]>(() =>
    getRecentLogins()
  );
  const [slideIndex, setSlideIndex] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);

  const passwordInputRef = useRef<HTMLInputElement | null>(null);
  const googleHiddenBtnRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      setRecentLogins(getRecentLogins());
      setErrorMessage(null);
      setInfoMessage(null);
    }
  }, [isOpen]);

  const handleGoogleCredential = async (credential?: string) => {
    if (!credential) {
      setErrorMessage('Kredensial Google tidak diterima. Silakan coba lagi.');
      setIsGoogleLoading(false);
      return;
    }
    setIsGoogleLoading(true);
    setErrorMessage(null);
    setInfoMessage(null);
    try {
      const res = await loginWithGoogleToken(credential);
      setRecentLogins(getRecentLogins());
      onSuccess(res.user);
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Gagal masuk dengan akun Google.'
      );
    } finally {
      setIsGoogleLoading(false);
    }
  };

  useEffect(() => {
    if (!isOpen || !effectiveGoogleClientId) return;
    const gId = window.google?.accounts?.id;
    if (!gId || !googleHiddenBtnRef.current) return;

    gId.initialize({
      client_id: effectiveGoogleClientId,
      callback: (resp) => {
        void handleGoogleCredential(resp.credential);
      },
    });
    gId.renderButton(googleHiddenBtnRef.current, {
      theme: 'outline',
      size: 'large',
      width: 240,
    });
  }, [isOpen, effectiveGoogleClientId]);

  if (!isOpen) return null;

  const triggerGoogleFlow = (loginHint?: string) => {
    setErrorMessage(null);
    setInfoMessage(null);

    if (!effectiveGoogleClientId) {
      setInfoMessage(
        'Login Google belum aktif di environment ini. Isi Google OAuth Client ID di Pengaturan Super Admin atau .env untuk mengaktifkan Google Sign-In.'
      );
      return;
    }

    const gId = window.google?.accounts?.id;
    if (!gId) {
      setErrorMessage('Layanan Google Sign-In sedang dimuat atau terblokir browser.');
      return;
    }

    setIsGoogleLoading(true);
    gId.initialize({
      client_id: effectiveGoogleClientId,
      login_hint: loginHint,
      callback: (resp) => {
        void handleGoogleCredential(resp.credential);
      },
    });
    gId.prompt();
    const hiddenBtn = googleHiddenBtnRef.current?.querySelector('div[role="button"]');
    if (hiddenBtn instanceof HTMLElement) {
      hiddenBtn.click();
    }
    window.setTimeout(() => setIsGoogleLoading(false), 4000);
  };

  const handleSelectRecent = (acc: RecentLoginAccount) => {
    setErrorMessage(null);
    setInfoMessage(null);
    if (acc.provider === 'google') {
      setEmail(acc.email);
      triggerGoogleFlow(acc.email);
      return;
    }
    setEmail(acc.email);
    setPassword('');
    window.setTimeout(() => passwordInputRef.current?.focus(), 50);
  };

  const handleRemoveRecent = (e: React.MouseEvent, targetEmail: string) => {
    e.stopPropagation();
    setRecentLogins(removeRecentLogin(targetEmail));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setErrorMessage(null);
    setInfoMessage(null);

    try {
      const res = await loginPenyuluh(email.trim(), password);
      setRecentLogins(getRecentLogins());
      onSuccess(res.user);
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Gagal masuk. Periksa email dan kata sandi.'
      );
    } finally {
      setIsLoading(false);
    }
  };

  const activeSlide = SHOWCASE_SLIDES[slideIndex];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-lt-surface-canvas/95 backdrop-blur-sm overflow-y-auto">
      <div className="w-full max-w-[900px] rounded-3xl bg-lt-surface-card border border-lt-border shadow-lg p-3 grid grid-cols-1 md:grid-cols-12 gap-3 my-auto">
        {/* Left Auth Form */}
        <div className="md:col-span-6 flex flex-col justify-between px-5 py-6 sm:px-8 sm:py-7 relative">
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup form login"
              className="absolute top-3 right-3 p-1.5 rounded-lg text-lt-neutral-muted hover:text-lt-neutral hover:bg-lt-surface-canvas transition-colors"
            >
              <span className="material-symbols-outlined text-[19px]">close</span>
            </button>
          )}

          <div className="max-w-[330px] w-full mx-auto space-y-5 my-auto">
            {/* Brand + Title */}
            <div className="text-center space-y-1.5">
              <div className="w-10 h-10 rounded-xl bg-lt-primary text-white mx-auto flex items-center justify-center mb-2">
                <span className="material-symbols-outlined text-[22px]">eco</span>
              </div>
              <h2 className="text-[22px] font-extrabold tracking-tight text-lt-neutral">
                Selamat Datang!
              </h2>
              <p className="text-[12.5px] text-lt-neutral-muted">
                Masuk ke Portal Web LapakTani Sumenep
              </p>
            </div>

            {/* Device Recent Login History */}
            {recentLogins.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[11px] font-semibold text-lt-neutral-muted">
                  Terakhir masuk di perangkat ini
                </div>
                <div className="space-y-1.5">
                  {recentLogins.map((acc) => (
                    <div
                      key={acc.email}
                      onClick={() => handleSelectRecent(acc)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') handleSelectRecent(acc);
                      }}
                      className="w-full px-3 py-2 rounded-xl bg-lt-surface-canvas hover:bg-lt-primary-tint/50 border border-lt-border hover:border-lt-primary flex items-center justify-between gap-2.5 cursor-pointer transition-colors"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        {acc.picture ? (
                          <img
                            src={acc.picture}
                            alt={acc.full_name}
                            className="w-8 h-8 rounded-full object-cover flex-shrink-0 border border-lt-border"
                          />
                        ) : (
                          <div className="w-8 h-8 rounded-full bg-lt-primary-tint text-lt-primary font-bold text-[11px] flex items-center justify-center flex-shrink-0">
                            {(acc.full_name || acc.email)[0]?.toUpperCase() || 'U'}
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="text-[12px] font-bold text-lt-neutral truncate">
                            {acc.full_name}
                          </div>
                          <div className="text-[10.5px] text-lt-neutral-muted truncate">
                            {acc.email} · {formatRelativeLoginTime(acc.last_login_at)}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 flex-shrink-0">
                        <span className="px-2 py-0.5 rounded-md bg-lt-surface-card border border-lt-border text-[10px] font-semibold text-lt-neutral-muted">
                          {acc.provider === 'google'
                            ? 'Gmail'
                            : ROLE_LABELS[acc.role] || acc.role}
                        </span>
                        <button
                          type="button"
                          onClick={(e) => handleRemoveRecent(e, acc.email)}
                          title="Hapus dari riwayat perangkat"
                          className="p-0.5 rounded text-lt-neutral-subtle hover:text-lt-error"
                        >
                          <span className="material-symbols-outlined text-[14px]">close</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {errorMessage && (
              <div className="px-3 py-2.5 rounded-xl bg-lt-error-tint border border-lt-error-border text-lt-error text-[12px] font-medium flex items-start gap-2">
                <span className="material-symbols-outlined text-[16px] shrink-0 mt-0.5">
                  error
                </span>
                <span>{errorMessage}</span>
              </div>
            )}

            {infoMessage && (
              <div className="px-3 py-2.5 rounded-xl bg-lt-primary-tint border border-lt-primary-border text-lt-primary-dark text-[11.5px] font-medium">
                {infoMessage}
              </div>
            )}

            {/* Main Email/Password Form */}
            <form onSubmit={handleSubmit} className="space-y-3">
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Email"
                className="w-full h-11 px-4 rounded-xl bg-lt-surface-canvas border border-lt-border text-[13px] text-lt-neutral placeholder-lt-neutral-subtle focus:bg-lt-surface-card focus:border-lt-primary focus:ring-2 focus:ring-lt-primary/15 outline-none transition-all"
              />

              <div className="relative">
                <input
                  ref={passwordInputRef}
                  type={showPassword ? 'text' : 'password'}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Kata Sandi"
                  className="w-full h-11 pl-4 pr-11 rounded-xl bg-lt-surface-canvas border border-lt-border text-[13px] text-lt-neutral placeholder-lt-neutral-subtle focus:bg-lt-surface-card focus:border-lt-primary focus:ring-2 focus:ring-lt-primary/15 outline-none transition-all"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label="Tampilkan atau sembunyikan kata sandi"
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-lt-neutral-subtle hover:text-lt-neutral"
                >
                  <span className="material-symbols-outlined text-[18px]">
                    {showPassword ? 'visibility' : 'visibility_off'}
                  </span>
                </button>
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => setShowRecoveryHint((v) => !v)}
                  className="text-[11.5px] font-medium text-lt-neutral-muted hover:text-lt-primary transition-colors"
                >
                  Lupa Kata Sandi?
                </button>
              </div>

              {showRecoveryHint && (
                <div className="px-3 py-2 rounded-lg bg-lt-surface-canvas border border-lt-border text-[11px] text-lt-neutral-muted">
                  Reset kata sandi akun Penyuluh atau Dinas dilakukan oleh Super Admin Sistem LapakTani.
                </div>
              )}

              <button
                type="submit"
                disabled={isLoading}
                className="w-full h-11 rounded-xl bg-lt-primary hover:bg-lt-primary-dark text-white font-bold text-[13.5px] shadow-sm transition-colors flex items-center justify-center gap-2 disabled:opacity-60"
              >
                {isLoading ? (
                  <>
                    <span className="material-symbols-outlined animate-spin text-[18px]">
                      progress_activity
                    </span>
                    <span>Memverifikasi...</span>
                  </>
                ) : (
                  <span>Masuk</span>
                )}
              </button>
            </form>

            {/* Divider */}
            <div className="flex items-center gap-3">
              <div className="flex-1 h-px bg-lt-border" />
              <span className="text-[11px] text-lt-neutral-muted font-medium">
                Atau lanjutkan dengan
              </span>
              <div className="flex-1 h-px bg-lt-border" />
            </div>

            {/* Google / Gmail Sign-In */}
            <div className="space-y-2">
              <button
                type="button"
                onClick={() => triggerGoogleFlow()}
                disabled={isGoogleLoading}
                className="w-full h-11 rounded-xl bg-lt-surface-card hover:bg-lt-surface-canvas border border-lt-border hover:border-lt-primary text-lt-neutral font-semibold text-[13px] transition-colors flex items-center justify-center gap-2.5 disabled:opacity-60"
              >
                <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 24c3.3 0 6.08-1.09 8.1-2.96l-3.88-3.05c-1.08.73-2.46 1.16-4.22 1.16-3.24 0-5.99-2.19-6.97-5.14H1.02v3.14C3.03 21.14 7.19 24 12 24Z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.03 14.01c-.25-.73-.39-1.51-.39-2.31s.14-1.58.39-2.31V6.25H1.02A11.98 11.98 0 0 0 0 11.7c0 1.93.46 3.76 1.02 5.45l4.01-3.14Z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 4.75c1.79 0 3.4.62 4.66 1.83l3.5-3.5C18.07 1.19 15.3 0 12 0 7.19 0 3.03 2.86 1.02 6.25l4.01 3.14C6.01 6.94 8.76 4.75 12 4.75Z"
                  />
                </svg>
                <span>
                  {isGoogleLoading ? 'Menghubungkan Gmail...' : 'Masuk dengan Gmail'}
                </span>
              </button>
              <div ref={googleHiddenBtnRef} className="hidden" aria-hidden="true" />
            </div>

            {/* Compact Demo Switcher */}
            {DEMO_ACCOUNTS.length > 0 && (
            <div className="pt-1 flex items-center justify-center gap-1.5 flex-wrap text-[11px]">
              <span className="text-lt-neutral-subtle">Demo:</span>
              {DEMO_ACCOUNTS.map((acc) => {
                const active = email.trim().toLowerCase() === acc.email;
                return (
                  <button
                    key={acc.key}
                    type="button"
                    onClick={() => {
                      setEmail(acc.email);
                      setPassword(acc.password);
                      setErrorMessage(null);
                    }}
                    className={`px-2 py-0.5 rounded-md border transition-colors ${
                      active
                        ? 'bg-lt-primary-tint border-lt-primary text-lt-primary font-semibold'
                        : 'bg-lt-surface-canvas border-lt-border text-lt-neutral-muted hover:text-lt-neutral'
                    }`}
                  >
                    {acc.label}
                  </button>
                );
              })}
            </div>
            )}
          </div>
        </div>

        {/* Right Agrarian Visual Showcase */}
        <div
          className="md:col-span-6 hidden md:flex rounded-2xl overflow-hidden relative min-h-[500px] flex-col justify-end p-7 text-white"
          style={{
            background:
              'linear-gradient(155deg, var(--lt-tertiary-tint) 0%, var(--lt-primary-tint) 38%, var(--lt-primary) 72%, var(--lt-primary-dark) 100%)',
          }}
        >
          {/* Minimalist Terraced Hills & Rising Sun Illustration */}
          <svg
            className="absolute inset-0 w-full h-full pointer-events-none"
            viewBox="0 0 460 520"
            preserveAspectRatio="xMidYMid slice"
            aria-hidden="true"
          >
            <circle cx="135" cy="140" r="46" fill="var(--lt-surface-card)" fillOpacity="0.88" />
            <circle cx="135" cy="140" r="70" fill="var(--lt-surface-card)" fillOpacity="0.22" />
            <path
              d="M0 320 Q130 245 270 295 T460 275 L460 520 L0 520 Z"
              fill="var(--lt-primary)"
              fillOpacity="0.45"
            />
            <path
              d="M0 375 Q170 315 310 360 T460 335 L460 520 L0 520 Z"
              fill="var(--lt-primary-dark)"
              fillOpacity="0.72"
            />
            <path
              d="M0 430 Q120 390 265 425 T460 410 L460 520 L0 520 Z"
              fill="var(--lt-neutral)"
              fillOpacity="0.35"
            />
          </svg>

          <div className="relative z-10 space-y-4">
            <div className="space-y-1.5">
              <h3 className="text-[20px] font-bold leading-snug text-white drop-shadow-sm">
                {activeSlide.title}
              </h3>
              <p className="text-[12.5px] text-white/85 leading-relaxed">
                {activeSlide.caption}
              </p>
            </div>

            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                aria-label="Slide sebelumnya"
                onClick={() =>
                  setSlideIndex((i) => (i - 1 + SHOWCASE_SLIDES.length) % SHOWCASE_SLIDES.length)
                }
                className="w-8 h-8 rounded-full border border-white/55 text-white hover:bg-white/15 flex items-center justify-center transition-colors"
              >
                <span className="material-symbols-outlined text-[17px]">arrow_back</span>
              </button>
              <button
                type="button"
                aria-label="Slide berikutnya"
                onClick={() => setSlideIndex((i) => (i + 1) % SHOWCASE_SLIDES.length)}
                className="w-8 h-8 rounded-full border border-white/55 text-white hover:bg-white/15 flex items-center justify-center transition-colors"
              >
                <span className="material-symbols-outlined text-[17px]">arrow_forward</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
