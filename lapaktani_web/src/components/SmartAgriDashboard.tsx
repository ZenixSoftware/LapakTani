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
  onRefresh: _onRefresh,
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

  const phStateLabel =
    avgPh >= 6.0 && avgPh <= 7.5
      ? 'Optimal'
      : avgPh < 6.0
        ? 'Asam'
        : 'Basa';

  const fertilityCounts = plots.reduce(
    (acc, plot) => {
      const st = getPlotFertilityStatus(plot);
      acc[st] += 1;
      return acc;
    },
    { optimal: 0, sedang: 0, kritis: 0 }
  );

  const criticalPlots = plots.filter(isPlotCritical);
  const criticalCount = Number(stats?.total_titik_kritis ?? criticalPlots.length);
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
        title="Ringkasan Lahan"
        subtitle="Pemantauan kondisi tanah, komoditas, dan titik prioritas Kabupaten Sumenep."
      />

      {/* 4 KPI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <KpiCard
          label="Total Lahan"
          icon="location_on"
          onClick={() => onNavigateTab('peta-lahan')}
          value={totalPlots}
          sub={<span>Terpetakan di Sumenep</span>}
        />

        <KpiCard
          label="Rata-Rata pH"
          icon="science"
          onClick={() => onNavigateTab('data-sensor')}
          value={avgPh.toFixed(2)}
          sub={
            <span>
              Skor {avgFertility.toFixed(0)}/100 ·{' '}
              <span className={avgPh < 6.0 ? 'text-lt-error font-semibold' : 'text-lt-primary font-semibold'}>
                {phStateLabel}
              </span>
            </span>
          }
        />

        <KpiCard
          label="Nitrogen &amp; Lengas"
          icon="water_drop"
          onClick={() => onNavigateTab('data-sensor')}
          value={
            <>
              {avgNitrogen.toFixed(1)}{' '}
              <span className="text-[13px] font-medium text-lt-neutral-muted">mg/kg</span>
            </>
          }
          sub={
            <span>
              Lengas {avgMoisture.toFixed(1)}% · {stats?.total_pompa_air ?? 0} pompa
            </span>
          }
        />

        <KpiCard
          label="Lahan Kritis"
          icon="warning"
          tone={criticalCount > 0 ? 'error' : 'primary'}
          onClick={() =>
            onNavigateTab(!isDinas && pendingFarmerCount > 0 ? 'validasi' : 'peta-lahan')
          }
          value={
            <span className={criticalCount > 0 ? 'text-lt-error' : 'text-lt-neutral'}>
              {criticalCount}
            </span>
          }
          sub={
            <span>
              {isDinas
                ? 'Perlu perhatian prioritas'
                : `${pendingFarmerCount} antrean verifikasi petani`}
            </span>
          }
        />
      </div>

      {/* Row 2: Commodity Distribution + Soil Fertility Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <SurfaceCard
          className="lg:col-span-7"
          bodyClassName="flex flex-col justify-between h-full"
          title="Distribusi Komoditas"
          headerRight={
            <button
              type="button"
              onClick={() => onNavigateTab('peta-lahan')}
              className="text-[12px] font-semibold text-lt-primary hover:underline flex items-center gap-1"
            >
              Buka Peta
              <span className="material-symbols-outlined text-[15px]">arrow_forward</span>
            </button>
          }
        >
          <div>
            {isLoading && commodityRows.length === 0 ? (
              <StatePanel compact variant="loading" title="Memuat data komoditas..." />
            ) : commodityRows.length === 0 ? (
              <StatePanel compact variant="empty" title="Belum ada data distribusi komoditas." />
            ) : (
              <div className="space-y-3.5">
                {commodityRows.map((row) => {
                  const pct = Math.round(((Number(row.jumlah_titik) || 0) / maxCommodityCount) * 100);
                  return (
                    <div key={row.komoditas} className="space-y-1.5">
                      <div className="flex items-center justify-between text-[13px]">
                        <span className="font-semibold text-lt-neutral capitalize">
                          {row.komoditas}
                        </span>
                        <span className="text-[12px] font-mono text-lt-neutral-muted">
                          {row.jumlah_titik} titik · pH {Number(row.avg_ph || 0).toFixed(2)}
                        </span>
                      </div>
                      <div className="h-1.5 rounded-full bg-lt-surface-canvas overflow-hidden">
                        <div
                          className="h-full rounded-full bg-lt-primary"
                          style={{ width: `${Math.max(6, pct)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="pt-4 mt-5 border-t border-lt-border/70 flex items-center justify-between text-[12px] text-lt-neutral-muted">
            <span>
              Suhu rata-rata <strong className="text-lt-neutral font-mono">{avgTemp.toFixed(1)}°C</strong>
            </span>
            <span>
              EC <strong className="text-lt-neutral font-mono">{avgEc.toFixed(0)} µS/cm</strong>
            </span>
          </div>
        </SurfaceCard>

        {/* Fertility Status Breakdown */}
        <SurfaceCard
          className="lg:col-span-5"
          bodyClassName="flex flex-col justify-between h-full"
          title="Status Kesuburan"
        >
          <div className="space-y-4">
            {[
              {
                label: 'Optimal',
                hint: 'Subur ≥ 60 & pH ideal',
                count: fertilityCounts.optimal,
                barCls: 'bg-lt-primary',
                labelCls: 'text-lt-neutral',
              },
              {
                label: 'Sedang',
                hint: 'Perlu pemupukan terarah',
                count: fertilityCounts.sedang,
                barCls: 'bg-lt-neutral-subtle/60',
                labelCls: 'text-lt-neutral',
              },
              {
                label: 'Kritis',
                hint: 'pH ekstrem atau kering < 15%',
                count: fertilityCounts.kritis,
                barCls: 'bg-lt-error',
                labelCls: 'text-lt-error',
              },
            ].map((tier) => {
              const share =
                plots.length > 0 ? Math.round((tier.count / plots.length) * 100) : 0;
              return (
                <div key={tier.label} className="space-y-1.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <div>
                      <span className={`text-[13px] font-semibold ${tier.labelCls}`}>
                        {tier.label}
                      </span>
                      <span className="text-[11.5px] text-lt-neutral-muted ml-2">
                        {tier.hint}
                      </span>
                    </div>
                    <span className="text-[12px] font-semibold font-mono text-lt-neutral">
                      {tier.count} ({share}%)
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-lt-surface-canvas overflow-hidden">
                    <div
                      className={`h-full rounded-full ${tier.barCls}`}
                      style={{ width: `${share}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          <div className="pt-4 mt-5 border-t border-lt-border/70 flex items-center justify-between text-[12px]">
            <button
              type="button"
              onClick={() => onNavigateTab('data-sensor')}
              className="font-semibold text-lt-neutral-muted hover:text-lt-primary transition-colors"
            >
              Lihat Data Sensor →
            </button>
            {!isDinas && (
              <button
                type="button"
                onClick={() => onNavigateTab('validasi')}
                className="font-semibold text-lt-primary hover:underline"
              >
                Validasi ({pendingFarmerCount})
              </button>
            )}
          </div>
        </SurfaceCard>
      </div>

      {/* Row 3: Agronomic Notes + Priority Plots */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <SurfaceCard
          className="lg:col-span-6"
          bodyClassName="space-y-4"
          title="Rekomendasi Agronomi"
          headerRight={
            <button
              type="button"
              onClick={() => onNavigateTab(isDinas ? 'policy-brief' : 'rag-decision')}
              className="text-[12px] font-semibold text-lt-primary hover:underline"
            >
              {isDinas ? 'Policy Brief →' : 'AI Decision →'}
            </button>
          }
        >
          <div className="inline-flex p-1 rounded-lg bg-lt-surface-canvas border border-lt-border gap-1">
            <button
              type="button"
              onClick={() => setAiNoteTab('rekom')}
              className={`py-1.5 px-3 rounded-md text-[12px] font-semibold transition-all ${
                aiNoteTab === 'rekom'
                  ? 'bg-lt-surface-card text-lt-neutral shadow-sm'
                  : 'text-lt-neutral-muted hover:text-lt-neutral'
              }`}
            >
              Pemupukan
            </button>
            <button
              type="button"
              onClick={() => setAiNoteTab('lapangan')}
              className={`py-1.5 px-3 rounded-md text-[12px] font-semibold transition-all ${
                aiNoteTab === 'lapangan'
                  ? 'bg-lt-surface-card text-lt-neutral shadow-sm'
                  : 'text-lt-neutral-muted hover:text-lt-neutral'
              }`}
            >
              Sensor &amp; Air
            </button>
          </div>

          {aiNoteTab === 'rekom' ? (
            <div className="space-y-2.5">
              <div className="p-3.5 rounded-lg bg-lt-surface-canvas/70 border border-lt-border/80">
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="font-semibold text-[13px] text-lt-neutral">
                    {avgPh < 6.0
                      ? 'Pengapuran Dolomit & Penyeimbangan pH'
                      : 'Pemupukan Berimbang NPK Generatif'}
                  </span>
                  <span className="text-[11px] font-semibold text-lt-primary">Prioritas</span>
                </div>
                <p className="text-[12.5px] text-lt-neutral-muted leading-relaxed">
                  Dari {totalPlots} lahan (rata-rata pH {avgPh.toFixed(2)}, N{' '}
                  {avgNitrogen.toFixed(1)} mg/kg), fokuskan suplementasi NPK terukur pada blok dengan fertilitas rendah.
                </p>
              </div>
              <div className="p-3.5 rounded-lg bg-lt-surface-canvas/70 border border-lt-border/80">
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="font-semibold text-[13px] text-lt-neutral">
                    Konservasi Lengas &amp; Irigasi Hortikultura
                  </span>
                  <span className="text-[11px] font-medium text-lt-neutral-muted">Air</span>
                </div>
                <p className="text-[12.5px] text-lt-neutral-muted leading-relaxed">
                  Lengas rata-rata {avgMoisture.toFixed(1)}% pada suhu {avgTemp.toFixed(1)}°C; jadwalkan pompa pagi/sore untuk sentra cabai dan tembakau.
                </p>
              </div>
            </div>
          ) : (
            <div className="space-y-2.5">
              <div className="p-3.5 rounded-lg bg-lt-surface-canvas/70 border border-lt-border/80">
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="font-semibold text-[13px] text-lt-neutral">
                    Konduktivitas Listrik (EC)
                  </span>
                  <span className="text-[11px] font-mono font-semibold text-lt-neutral-muted">
                    {avgEc.toFixed(0)} µS/cm
                  </span>
                </div>
                <p className="text-[12.5px] text-lt-neutral-muted leading-relaxed">
                  Salinitas rata-rata berada di ambang aman untuk serapan akar komoditas utama Sumenep.
                </p>
              </div>
              <div className="p-3.5 rounded-lg bg-lt-surface-canvas/70 border border-lt-border/80">
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="font-semibold text-[13px] text-lt-neutral">
                    Infrastruktur Pompa &amp; Listrik
                  </span>
                  <span className="text-[11px] font-mono font-semibold text-lt-neutral-muted">
                    {stats?.total_pompa_air ?? 0} pompa
                  </span>
                </div>
                <p className="text-[12.5px] text-lt-neutral-muted leading-relaxed">
                  {stats?.total_irigasi ?? 0} titik terhubung irigasi dan{' '}
                  {plots.filter((p) => p.listrik?.toLowerCase() === 'ya').length} titik memiliki akses listrik pompa bor.
                </p>
              </div>
            </div>
          )}
        </SurfaceCard>

        <SurfaceCard
          className="lg:col-span-6"
          bodyClassName="space-y-4"
          title="Plot Prioritas"
          headerRight={
            <button
              type="button"
              onClick={() => onNavigateTab('peta-lahan')}
              className="text-[12px] font-semibold text-lt-primary hover:underline"
            >
              Peta Lahan →
            </button>
          }
        >
          <div className="inline-flex p-1 rounded-lg bg-lt-surface-canvas border border-lt-border gap-1">
            <button
              type="button"
              onClick={() => setPoktanTab('binaan')}
              className={`py-1.5 px-3 rounded-md text-[12px] font-semibold transition-all ${
                poktanTab === 'binaan'
                  ? 'bg-lt-surface-card text-lt-neutral shadow-sm'
                  : 'text-lt-neutral-muted hover:text-lt-neutral'
              }`}
            >
              Poktan ({poktanPlots.length})
            </button>
            <button
              type="button"
              onClick={() => setPoktanTab('kritis')}
              className={`py-1.5 px-3 rounded-md text-[12px] font-semibold transition-all ${
                poktanTab === 'kritis'
                  ? 'bg-lt-surface-card text-lt-neutral shadow-sm'
                  : 'text-lt-neutral-muted hover:text-lt-neutral'
              }`}
            >
              Kritis ({criticalPlots.length})
            </button>
          </div>

          <div className="divide-y divide-lt-border/70 max-h-60 overflow-y-auto custom-scrollbar pr-1">
            {(poktanTab === 'kritis' ? criticalPlots : poktanPlots).slice(0, 6).map((plot) => {
              const critical = isPlotCritical(plot);
              return (
                <button
                  key={plot.id}
                  type="button"
                  onClick={() => onInspectPlot(plot)}
                  className="w-full text-left py-2.5 px-2 hover:bg-lt-surface-canvas rounded-lg transition-colors flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-[13px] text-lt-neutral truncate">
                        Desa {plot.nama_desa}
                      </span>
                      <span className="text-[11.5px] text-lt-neutral-muted capitalize">
                        · {plot.komoditas}
                      </span>
                      {critical && (
                        <span className="text-[11px] font-semibold text-lt-error">
                          · Kritis
                        </span>
                      )}
                    </div>
                    <p className="text-[11.5px] text-lt-neutral-muted truncate mt-0.5">
                      {plot.kelompok_tani} · pH {plot.ph} · Lengas {plot.moisture}%
                    </p>
                  </div>
                  <span className="material-symbols-outlined text-lt-neutral-subtle text-[18px] shrink-0">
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
