import React, { useState } from 'react';
import type { LandPlotRecord, MonitoringSummaryResponse } from '../services/api';
import { getPlotFertilityStatus, isPlotCritical } from '../utils/monitoringHelpers';
import type { PortalModuleTab } from './Sidebar';
import { KpiCard, PageHeader, StatePanel, SurfaceCard } from './ui/PagePrimitives';

interface SmartAgriDashboardProps {
  plots: LandPlotRecord[];
  summary: MonitoringSummaryResponse | null;
  pendingFarmerCount: number;
  userRole?: string | null;
  isLoading: boolean;
  onRefresh: () => void;
  onNavigateTab: (tab: PortalModuleTab) => void;
  onInspectPlot: (plot: LandPlotRecord) => void;
}

export const SmartAgriDashboard: React.FC<SmartAgriDashboardProps> = ({
  plots,
  summary,
  pendingFarmerCount,
  userRole,
  isLoading,
  onRefresh,
  onNavigateTab,
  onInspectPlot,
}) => {
  const isDinas = String(userRole || '').toLowerCase() === 'dinas';
  const [aiNoteTab, setAiNoteTab] = useState<'rekom' | 'lapangan'>('rekom');
  const [poktanTab, setPoktanTab] = useState<'binaan' | 'kritis'>('binaan');

  const stats = summary?.ringkasan_umum;
  const totalPlots = Number(stats?.total_titik ?? plots.length);
  const avgPh = Number(stats?.avg_ph ?? 0);
  const avgNitrogen = Number(stats?.avg_nitrogen ?? 0);
  const avgMoisture = Number(stats?.avg_moisture ?? 0);
  const avgFertility = Number(stats?.avg_fertility ?? 0);
  const avgTemp = Number(stats?.avg_temp ?? 0);
  const avgEc = Number(stats?.avg_conductivity ?? 0);

  const phStatus =
    avgPh >= 6.0 && avgPh <= 7.5
      ? { label: 'Netral · Optimal', cls: 'bg-lt-primary-tint text-lt-primary border-lt-primary-border' }
      : avgPh < 6.0
        ? { label: 'Asam · Butuh Dolomit', cls: 'bg-lt-error-tint text-lt-error border-lt-error-border' }
        : { label: 'Alkali · Basa', cls: 'bg-lt-tertiary-tint text-lt-tertiary-text border-lt-tertiary-border' };

  const fertilityCounts = plots.reduce(
    (acc, plot) => {
      const st = getPlotFertilityStatus(plot);
      acc[st] += 1;
      return acc;
    },
    { optimal: 0, sedang: 0, kritis: 0 }
  );

  const criticalPlots = plots.filter(isPlotCritical);
  const poktanPlots = plots.filter(
    (p) =>
      p.kelompok_tani &&
      !['tidak', 'mandiri', '-', ''].includes(p.kelompok_tani.toLowerCase().trim())
  );

  const commodityRows =
    summary?.distribusi_komoditas && summary.distribusi_komoditas.length > 0
      ? summary.distribusi_komoditas
      : Object.entries(
          plots.reduce<Record<string, { count: number; fertSum: number; phSum: number }>>(
            (acc, p) => {
              const key = (p.komoditas || 'lainnya').toLowerCase();
              if (!acc[key]) acc[key] = { count: 0, fertSum: 0, phSum: 0 };
              acc[key].count += 1;
              acc[key].fertSum += Number(p.fertility) || 0;
              acc[key].phSum += Number(p.ph) || 0;
              return acc;
            },
            {}
          )
        ).map(([komoditas, val]) => ({
          komoditas,
          jumlah_titik: val.count,
          avg_fertility: (val.fertSum / val.count).toFixed(1),
          avg_ph: (val.phSum / val.count).toFixed(2),
        }));

  const maxCommodityCount = Math.max(1, ...commodityRows.map((c) => Number(c.jumlah_titik) || 0));

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Kabupaten Sumenep · Sensor 8-in-1 & Precision Farming"
        eyebrowPulse
        title="Dashboard Ringkasan Lahan Presisi"
        subtitle="Agregasi real-time parameter hara NPK, pH, EC, infrastruktur irigasi Poktan, AI Policy Brief, serta antrean validasi petani LapakTani."
        actions={
          <>
            <button
              type="button"
              onClick={() => onNavigateTab(isDinas ? 'policy-brief' : 'rag-decision')}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-lt-tertiary hover:bg-lt-tertiary-tint text-lt-neutral border border-lt-tertiary-border font-extrabold text-[13px] shadow-sm transition-all"
            >
              <span className="material-symbols-outlined text-[18px]">psychology</span>
              {isDinas ? 'AI Policy Brief & Eskalasi' : 'AI Decision Support (RAG)'}
            </button>
            <button
              type="button"
              onClick={onRefresh}
              disabled={isLoading}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-lt-primary hover:bg-lt-primary-dark text-white font-bold text-[13px] transition-all disabled:opacity-50"
            >
              <span
                className={`material-symbols-outlined text-[18px] ${
                  isLoading ? 'animate-spin' : ''
                }`}
              >
                refresh
              </span>
              Refresh Data
            </button>
          </>
        }
      />

      {/* 4 KPI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <KpiCard
          label="Total Titik Lahan"
          icon="location_on"
          tone="primary"
          onClick={() => onNavigateTab('peta-lahan')}
          value={totalPlots}
          sub={
            <div className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-lt-primary-tint text-lt-primary border border-lt-primary-border">
              <span className="material-symbols-outlined text-[13px]">check_circle</span>
              Terpetakan Sumenep · Buka Peta
            </div>
          }
        />

        <KpiCard
          label="Rata-Rata pH & Fertilitas"
          icon="science"
          tone="tertiary"
          onClick={() => onNavigateTab('data-sensor')}
          value={
            <>
              {avgPh.toFixed(2)}{' '}
              <span className="text-[14px] font-bold text-lt-primary">
                · Skor {avgFertility.toFixed(0)}/100
              </span>
            </>
          }
          sub={
            <div
              className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${phStatus.cls}`}
            >
              {phStatus.label}
            </div>
          }
        />

        <KpiCard
          label="Nitrogen (N) & Kelembaban"
          icon="water_drop"
          tone="secondary"
          onClick={() => onNavigateTab('data-sensor')}
          value={
            <>
              {avgNitrogen.toFixed(1)}{' '}
              <span className="text-[13px] font-semibold text-lt-neutral-muted">mg/kg</span>
              <span className="text-[14px] font-bold text-lt-secondary-dark ml-2">
                · {avgMoisture.toFixed(1)}%
              </span>
            </>
          }
          sub={
            <div className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-lt-secondary-tint text-lt-secondary-dark border border-lt-secondary-border">
              {stats?.total_pompa_air ?? 0} Pompa · {stats?.total_irigasi ?? 0} Irigasi Aktif
            </div>
          }
        />

        <KpiCard
          label={isDinas ? 'Zona Kritis Prioritas' : 'Titik Kritis & Antrean KTP'}
          icon="warning"
          tone="error"
          onClick={() =>
            onNavigateTab(!isDinas && pendingFarmerCount > 0 ? 'validasi' : 'peta-lahan')
          }
          value={
            <span className="text-lt-error">
              {stats?.total_titik_kritis ?? criticalPlots.length}{' '}
              <span className="text-[14px] font-bold text-lt-neutral-muted">Lahan Kritis</span>
            </span>
          }
          sub={
            <div className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-lt-tertiary-tint text-lt-tertiary-text border border-lt-tertiary-border">
              {isDinas
                ? 'Lihat Peta Geospasial GIS'
                : `${pendingFarmerCount} Petani Menunggu Verifikasi`}
            </div>
          }
        />
      </div>

      {/* Row 2: Commodity Distribution + Soil Fertility Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <SurfaceCard
          className="lg:col-span-7"
          bodyClassName="flex flex-col justify-between h-full"
          title="Distribusi Komoditas & Rata-Rata Kesuburan Sumenep"
          subtitle="Proporsi komoditas pertanian strategis beserta indeks pH dan kesuburan hara"
          headerRight={
            <button
              type="button"
              onClick={() => onNavigateTab('peta-lahan')}
              className="text-[12px] font-bold text-lt-primary hover:underline flex items-center gap-1"
            >
              Lihat di Peta GIS
              <span className="material-symbols-outlined text-[16px]">arrow_forward</span>
            </button>
          }
        >
          <div>
            {commodityRows.length === 0 ? (
              <StatePanel
                compact
                variant="empty"
                title="Belum ada data distribusi komoditas yang termuat."
              />
            ) : (
              <div className="space-y-4">
                {commodityRows.map((row) => {
                  const pct = Math.round(((Number(row.jumlah_titik) || 0) / maxCommodityCount) * 100);
                  const totalShare =
                    totalPlots > 0 ? Math.round(((Number(row.jumlah_titik) || 0) / totalPlots) * 100) : 0;
                  return (
                    <div key={row.komoditas} className="space-y-1.5">
                      <div className="flex items-center justify-between text-[13px]">
                        <div className="flex items-center gap-2">
                          <span className="font-extrabold text-lt-neutral capitalize">
                            {row.komoditas}
                          </span>
                          <span className="px-2 py-0.5 rounded bg-lt-primary-tint text-lt-primary text-[11px] font-bold">
                            {row.jumlah_titik} titik ({totalShare}%)
                          </span>
                        </div>
                        <span className="text-[12px] font-mono font-bold text-lt-neutral-muted">
                          pH {Number(row.avg_ph || 0).toFixed(2)} · Subur{' '}
                          {Number(row.avg_fertility || 0).toFixed(0)}
                        </span>
                      </div>
                      <div className="h-3 rounded-full bg-lt-surface-canvas border border-lt-border overflow-hidden">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-lt-primary to-lt-primary"
                          style={{ width: `${Math.max(8, pct)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="pt-4 mt-5 border-t border-lt-border flex flex-wrap items-center justify-between gap-2 text-[12px] text-lt-neutral-muted">
            <span>
              Suhu Tanah Rata-Rata:{' '}
              <strong className="text-lt-neutral font-mono">{avgTemp.toFixed(1)}°C</strong> · Konduktivitas
              Listrik: <strong className="text-lt-neutral font-mono">{avgEc.toFixed(0)} µS/cm</strong>
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-lt-primary-tint text-lt-primary font-bold">
              {totalPlots} Sampel Teruji 8-in-1
            </span>
          </div>
        </SurfaceCard>

        {/* Fertility Status Breakdown + Quick Access */}
        <SurfaceCard
          className="lg:col-span-5"
          bodyClassName="flex flex-col justify-between space-y-5 h-full"
          title="Status Kesuburan Tanah"
          subtitle="Klasifikasi kesehatan lahan berdasarkan ambang pH, lengas & fertilitas"
          headerRight={
            <span className="px-2.5 py-1 rounded-full bg-lt-surface-card border border-lt-border text-[11px] font-bold text-lt-neutral-muted">
              3 Tier
            </span>
          }
        >
          <div>
            <div className="space-y-3">
              {[
                {
                  label: 'Optimal (Subur ≥ 60 & pH Ideal)',
                  count: fertilityCounts.optimal,
                  barCls: 'bg-lt-primary',
                  pillCls: 'bg-lt-primary-tint text-lt-primary border-lt-primary-border',
                },
                {
                  label: 'Sedang (Perlu Pemupukan Terarah)',
                  count: fertilityCounts.sedang,
                  barCls: 'bg-lt-tertiary',
                  pillCls: 'bg-lt-tertiary-tint text-lt-tertiary-text border-lt-tertiary-border',
                },
                {
                  label: 'Kritis (pH Ekstrem / Kering < 15%)',
                  count: fertilityCounts.kritis,
                  barCls: 'bg-lt-error',
                  pillCls: 'bg-lt-error-tint text-lt-error border-lt-error-border',
                },
              ].map((tier) => {
                const share =
                  plots.length > 0 ? Math.round((tier.count / plots.length) * 100) : 0;
                return (
                  <div
                    key={tier.label}
                    className="p-3 rounded-xl bg-lt-surface-canvas border border-lt-border"
                  >
                    <div className="flex items-center justify-between gap-2 text-[12.5px]">
                      <span className="font-bold text-lt-neutral">{tier.label}</span>
                      <span
                        className={`px-2 py-0.5 rounded-md border text-[11px] font-extrabold font-mono ${tier.pillCls}`}
                      >
                        {tier.count} ({share}%)
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-lt-surface-card border border-lt-border mt-2 overflow-hidden">
                      <div
                        className={`h-full rounded-full ${tier.barCls}`}
                        style={{ width: `${share}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5 pt-2 border-t border-lt-border">
            <button
              type="button"
              onClick={() => onNavigateTab('data-sensor')}
              className="py-2.5 px-3 rounded-xl bg-lt-primary-tint hover:bg-lt-primary-tint text-lt-primary font-bold text-[12px] flex items-center justify-center gap-1.5 transition-colors"
            >
              <span className="material-symbols-outlined text-[17px]">sensors</span>
              Tabel Data 8-in-1
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab(isDinas ? 'policy-brief' : 'validasi')}
              className="py-2.5 px-3 rounded-xl bg-lt-primary hover:bg-lt-primary-dark text-white font-bold text-[12px] flex items-center justify-center gap-1.5 transition-colors"
            >
              <span className="material-symbols-outlined text-[17px]">
                {isDinas ? 'policy' : 'verified_user'}
              </span>
              {isDinas ? 'Policy Brief' : `Validasi (${pendingFarmerCount})`}
            </button>
          </div>
        </SurfaceCard>
      </div>

      {/* Row 3: Agronomic Notes + Critical & Poktan List */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <SurfaceCard
          className="lg:col-span-6"
          bodyClassName="space-y-4"
          title="Catatan & Rekomendasi Agronomi"
          subtitle="Sintesis kondisi hara tanah Sumenep dan prioritas intervensi PPL"
          headerRight={
            <button
              type="button"
              onClick={() => onNavigateTab(isDinas ? 'policy-brief' : 'rag-decision')}
              className="px-3 py-1.5 rounded-xl bg-lt-primary text-white text-[12px] font-bold hover:bg-lt-primary-dark"
            >
              {isDinas ? 'Buka Policy Brief' : 'Buka Decision RAG'}
            </button>
          }
        >

          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-lt-surface-canvas border border-lt-border">
            <button
              type="button"
              onClick={() => setAiNoteTab('rekom')}
              className={`py-2 px-3 rounded-lg text-[12px] font-bold transition-all ${
                aiNoteTab === 'rekom'
                  ? 'bg-lt-primary text-white shadow-sm'
                  : 'text-lt-neutral-muted hover:text-lt-neutral'
              }`}
            >
              Rekomendasi Pemupukan
            </button>
            <button
              type="button"
              onClick={() => setAiNoteTab('lapangan')}
              className={`py-2 px-3 rounded-lg text-[12px] font-bold transition-all ${
                aiNoteTab === 'lapangan'
                  ? 'bg-lt-primary text-white shadow-sm'
                  : 'text-lt-neutral-muted hover:text-lt-neutral'
              }`}
            >
              Catatan Sensor &amp; Air
            </button>
          </div>

          {aiNoteTab === 'rekom' ? (
            <div className="space-y-3">
              <div className="p-4 rounded-xl bg-lt-surface-canvas border border-lt-border">
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="font-extrabold text-[13.5px] text-lt-neutral">
                    {avgPh < 6.0
                      ? 'Pengapuran Dolomit & Penyeimbangan pH Masam'
                      : 'Pemupukan Berimbang NPK Fase Generatif'}
                  </span>
                  <span className="px-2 py-0.5 rounded bg-lt-primary-tint text-lt-primary text-[10.5px] font-bold">
                    Prioritas Tinggi
                  </span>
                </div>
                <p className="text-[12.5px] text-lt-neutral-muted leading-relaxed">
                  Dari {totalPlots} titik lahan di Sumenep (rata-rata pH {avgPh.toFixed(2)}, Nitrogen{' '}
                  {avgNitrogen.toFixed(1)} mg/kg), prioritaskan suplementasi NPK terukur dan bahan organik pada blok dengan fertilitas rendah.
                </p>
              </div>
              <div className="p-4 rounded-xl bg-lt-surface-canvas border border-lt-border">
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="font-extrabold text-[13.5px] text-lt-neutral">
                    Konservasi Lengas &amp; Mulsa Sentra Hortikultura
                  </span>
                  <span className="px-2 py-0.5 rounded bg-lt-tertiary-tint text-lt-tertiary-text text-[10.5px] font-bold">
                    Efisiensi Air
                  </span>
                </div>
                <p className="text-[12.5px] text-lt-neutral-muted leading-relaxed">
                  Dengan kelembaban rata-rata {avgMoisture.toFixed(1)}% dan suhu tanah {avgTemp.toFixed(1)}°C, jadwalkan pompa air pagi/sore pada sentra cabai dan tembakau.
                </p>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="p-4 rounded-xl bg-lt-surface-canvas border border-lt-border">
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="font-extrabold text-[13.5px] text-lt-neutral">
                    Konduktivitas Listrik (EC) &amp; Salinitas
                  </span>
                  <span className="px-2 py-0.5 rounded bg-lt-primary-tint text-lt-primary text-[10.5px] font-bold">
                    EC {avgEc.toFixed(0)} µS/cm
                  </span>
                </div>
                <p className="text-[12.5px] text-lt-neutral-muted leading-relaxed">
                  Pantauan salinitas rata-rata berada pada ambang aman untuk serapan akar komoditas Padi, Jagung, Cabai, dan Tembakau Madura.
                </p>
              </div>
              <div className="p-4 rounded-xl bg-lt-surface-canvas border border-lt-border">
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="font-extrabold text-[13.5px] text-lt-neutral">
                    Kesiapan Infrastruktur Pompa &amp; Listrik
                  </span>
                  <span className="px-2 py-0.5 rounded bg-lt-secondary-tint text-lt-secondary-dark text-[10.5px] font-bold">
                    {stats?.total_pompa_air ?? 0} Pompa
                  </span>
                </div>
                <p className="text-[12.5px] text-lt-neutral-muted leading-relaxed">
                  Sebanyak {stats?.total_irigasi ?? 0} titik terhubung saluran irigasi dan{' '}
                  {plots.filter((p) => p.listrik?.toLowerCase() === 'ya').length} titik memiliki akses listrik untuk pompa bor.
                </p>
              </div>
            </div>
          )}
        </SurfaceCard>

        <SurfaceCard
          className="lg:col-span-6"
          bodyClassName="space-y-4"
          title="Kelembagaan Poktan & Titik Prioritas"
          subtitle="Klik salah satu plot untuk membuka inspektor 8-in-1 & menulis arahan PPL"
          headerRight={
            <button
              type="button"
              onClick={() => onNavigateTab('peta-lahan')}
              className="px-3 py-1.5 rounded-xl bg-lt-primary-tint text-lt-primary text-[12px] font-bold hover:bg-lt-primary-tint"
            >
              Peta Lahan
            </button>
          }
        >

          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-lt-surface-canvas border border-lt-border">
            <button
              type="button"
              onClick={() => setPoktanTab('binaan')}
              className={`py-2 px-3 rounded-lg text-[12px] font-bold transition-all ${
                poktanTab === 'binaan'
                  ? 'bg-lt-primary text-white shadow-sm'
                  : 'text-lt-neutral-muted hover:text-lt-neutral'
              }`}
            >
              Plot Poktan ({poktanPlots.length})
            </button>
            <button
              type="button"
              onClick={() => setPoktanTab('kritis')}
              className={`py-2 px-3 rounded-lg text-[12px] font-bold transition-all ${
                poktanTab === 'kritis'
                  ? 'bg-lt-error text-white shadow-sm'
                  : 'text-lt-neutral-muted hover:text-lt-neutral'
              }`}
            >
              Titik Kritis ({criticalPlots.length})
            </button>
          </div>

          <div className="space-y-2.5 max-h-60 overflow-y-auto custom-scrollbar pr-1">
            {(poktanTab === 'kritis' ? criticalPlots : poktanPlots).slice(0, 6).map((plot) => {
              const critical = isPlotCritical(plot);
              return (
                <button
                  key={plot.id}
                  type="button"
                  onClick={() => onInspectPlot(plot)}
                  className="w-full text-left p-3.5 rounded-xl bg-lt-surface-canvas hover:bg-lt-primary-tint/70 border border-lt-border hover:border-lt-primary transition-all flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-extrabold text-[13px] text-lt-neutral truncate">
                        Desa {plot.nama_desa}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-lt-primary-tint text-lt-primary text-[10.5px] font-bold capitalize">
                        {plot.komoditas}
                      </span>
                      {critical && (
                        <span className="px-2 py-0.5 rounded bg-lt-error-tint text-lt-error text-[10.5px] font-bold">
                          Kritis
                        </span>
                      )}
                    </div>
                    <p className="text-[11.5px] text-lt-neutral-muted truncate mt-0.5">
                      {plot.kelompok_tani} · pH {plot.ph} · Lembab {plot.moisture}% · NPK{' '}
                      {plot.nitrogen}/{plot.phosphorus}/{plot.potassium}
                    </p>
                  </div>
                  <span className="material-symbols-outlined text-lt-neutral-subtle text-[20px]">
                    chevron_right
                  </span>
                </button>
              );
            })}
            {(poktanTab === 'kritis' ? criticalPlots : poktanPlots).length === 0 && (
              <StatePanel
                compact
                variant="empty"
                title="Tidak ada plot pada kategori ini."
              />
            )}
          </div>
        </SurfaceCard>
      </div>
    </div>
  );
};

