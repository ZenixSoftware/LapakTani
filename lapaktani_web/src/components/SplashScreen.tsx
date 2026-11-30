import React, { useEffect, useState } from 'react';

interface SplashScreenProps {
  visible: boolean;
}

export const SplashScreen: React.FC<SplashScreenProps> = ({ visible }) => {
  const [rendered, setRendered] = useState(true);

  useEffect(() => {
    if (!visible) {
      const timer = window.setTimeout(() => setRendered(false), 320);
      return () => window.clearTimeout(timer);
    }
    setRendered(true);
    return undefined;
  }, [visible]);

  if (!rendered) return null;

  return (
    <div
      className={`fixed inset-0 z-[100] flex flex-col items-center justify-center bg-lt-surface-canvas transition-opacity duration-300 ${
        visible ? 'opacity-100' : 'opacity-0 pointer-events-none'
      }`}
    >
      <div className="lt-fade-up flex flex-col items-center text-center space-y-4">
        <div className="w-14 h-14 rounded-2xl bg-lt-primary text-white shadow-sm flex items-center justify-center">
          <span className="material-symbols-outlined text-[30px]">eco</span>
        </div>
        <div className="space-y-1">
          <div className="font-extrabold text-xl tracking-tight text-lt-neutral">
            LAPAKTANI
          </div>
          <p className="text-[12px] font-medium text-lt-neutral-muted">
            Portal Pertanian Presisi · Sumenep
          </p>
        </div>
        <div className="w-36 h-1 rounded-full bg-lt-border overflow-hidden">
          <div className="h-full w-1/2 rounded-full bg-lt-primary lt-splash-bar" />
        </div>
      </div>
    </div>
  );
};
