import React from 'react';
import { PageHeader } from './ui/PagePrimitives';

interface HeroBannerProps {
  totalQueue: number;
  onSync: () => void;
  onQuickReview: () => void;
  isSyncing: boolean;
}

export const HeroBanner: React.FC<HeroBannerProps> = ({
  totalQueue,
  onSync,
  onQuickReview,
  isSyncing,
}) => {
  return (
    <PageHeader
      eyebrow="Modul Penyuluh US-06 · BPP Kabupaten Sumenep"
      eyebrowPulse
      title="Validasi & Persetujuan Akun Petani"
      subtitle="Verifikasi identitas NIK Dukcapil, Kartu Tani Kementan, pemetaan geofencing GPS batas lahan komoditas, serta mutasi persetujuan petani langsung ke katalog LapakTani."
      actions={
        <>
          <button
            type="button"
            onClick={onSync}
            disabled={isSyncing}
            className="px-4 py-2.5 rounded-xl bg-lt-surface-card hover:bg-lt-surface-canvas text-lt-neutral border border-lt-border font-bold text-[13px] flex items-center gap-2 transition-all active:scale-95 disabled:opacity-50"
          >
            <span
              className={`material-symbols-outlined text-[18px] text-lt-primary ${
                isSyncing ? 'animate-spin' : ''
              }`}
            >
              sync
            </span>
            <span>{isSyncing ? 'Menyinkronkan...' : 'Sinkronisasi Simluhtan'}</span>
          </button>
          <button
            type="button"
            onClick={onQuickReview}
            className="px-4 py-2.5 rounded-xl bg-lt-primary hover:bg-lt-primary-dark text-white font-bold text-[13px] flex items-center gap-2 shadow-sm transition-all active:scale-95"
          >
            <span className="material-symbols-outlined text-[18px]">fact_check</span>
            <span>Tinjau Prioritas Cepat</span>
          </button>
        </>
      }
    >
      {/* 4 Stat Badges within Hero */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div className="bg-lt-surface-canvas rounded-xl p-3.5 border border-lt-border">
          <span className="text-lt-neutral-muted text-[11px] font-semibold block">Total Antrean</span>
          <div className="flex items-baseline gap-2 mt-1">
            <span className="text-2xl font-black text-lt-neutral">{totalQueue}</span>
            <span className="text-[11px] font-bold text-lt-tertiary-text">
              {totalQueue > 0 ? `${totalQueue} Butuh Cepat` : 'Antrean Bersih'}
            </span>
          </div>
        </div>
        <div className="bg-lt-surface-canvas rounded-xl p-3.5 border border-lt-border">
          <span className="text-lt-neutral-muted text-[11px] font-semibold block">Petani Aktif Binaan</span>
          <div className="flex items-baseline gap-2 mt-1">
            <span className="text-2xl font-black text-lt-neutral">1.342</span>
            <span className="text-[11px] font-bold text-lt-primary">14 Poktan</span>
          </div>
        </div>
        <div className="bg-lt-surface-canvas rounded-xl p-3.5 border border-lt-border">
          <span className="text-lt-neutral-muted text-[11px] font-semibold block">Lahan Terpetakan</span>
          <div className="flex items-baseline gap-2 mt-1">
            <span className="text-2xl font-black text-lt-neutral">542,8</span>
            <span className="text-[11px] font-bold text-lt-neutral-muted">Hektar (GPS)</span>
          </div>
        </div>
        <div className="bg-lt-surface-canvas rounded-xl p-3.5 border border-lt-border">
          <span className="text-lt-neutral-muted text-[11px] font-semibold block">Akurasi Dukcapil</span>
          <div className="flex items-baseline gap-2 mt-1">
            <span className="text-2xl font-black text-lt-neutral">98,4%</span>
            <span className="text-[11px] font-bold text-lt-secondary">Biometrik Match</span>
          </div>
        </div>
      </div>
    </PageHeader>
  );
};
