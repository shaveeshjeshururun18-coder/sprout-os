import { useMemo, useState } from 'react';
import { Grid, Search, Sparkles } from 'lucide-react';
import type { MapElitesCell, MapElitesGridResult, RamTierNiche, SpeedTierNiche } from '../lib/omniMeshEngine';

interface MapElitesGridMatrixProps {
  grid: MapElitesGridResult;
  busy?: boolean;
  onRebuildGrid?: () => Promise<void> | void;
  onMutateNiche?: (nicheKey: string, simulateRegression?: boolean) => Promise<void> | void;
  compact?: boolean;
}

const RAM_COLUMNS: Array<{ id: RamTierNiche; label: string; sub: string }> = [
  { id: 'ultra_lite_<50mb', label: 'Ultra-Lite', sub: '< 50 MB RAM' },
  { id: 'laptop_<250mb', label: 'Laptop Safe', sub: '< 250 MB RAM' },
  { id: 'cloud_heavy', label: 'Cloud Heavy', sub: '>= 250 MB / Remote' },
];

const SPEED_TABS: Array<{ id: 'ALL' | SpeedTierNiche; label: string }> = [
  { id: 'ALL', label: 'All Speed Tiers' },
  { id: 'instant_<50ms', label: 'Instant (<50ms)' },
  { id: 'interactive_<500ms', label: 'Fast (<500ms)' },
  { id: 'async_deep_>500ms', label: 'Deep (>500ms)' },
];

function formatSpeedShort(speed: SpeedTierNiche): string {
  if (speed === 'instant_<50ms') return 'Instant <50ms';
  if (speed === 'interactive_<500ms') return 'Fast <500ms';
  return 'Deep >500ms';
}

function cellSurfaceClass(score: number, selected: boolean): string {
  const ring = selected ? 'ring-2 ring-teal-700 border-teal-700' : 'border-slate-200 hover:border-teal-500';
  if (score >= 92) return `bg-teal-50/90 ${ring}`;
  if (score >= 82) return `bg-emerald-50/60 ${ring}`;
  if (score >= 70) return `bg-slate-50 ${ring}`;
  return `bg-white ${ring}`;
}

export function MapElitesGridMatrix({
  grid,
  busy = false,
  onRebuildGrid,
  onMutateNiche,
  compact = false,
}: MapElitesGridMatrixProps) {
  const [speedSlice, setSpeedSlice] = useState<'ALL' | SpeedTierNiche>('ALL');
  const [domainQuery, setDomainQuery] = useState('');
  const [selectedNicheKey, setSelectedNicheKey] = useState<string | null>(grid.elites[0]?.nicheKey ?? null);

  const filteredElites = useMemo(() => {
    const q = domainQuery.trim().toLowerCase();
    return grid.elites.filter((cell) => {
      if (speedSlice !== 'ALL' && cell.speedTier !== speedSlice) return false;
      if (
        q &&
        !cell.domain.toLowerCase().includes(q) &&
        !cell.championName.toLowerCase().includes(q) &&
        !cell.nicheKey.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [grid.elites, speedSlice, domainQuery]);

  const visibleDomains = useMemo(() => {
    const set = new Set<string>();
    for (const c of filteredElites) set.add(c.domain);
    return Array.from(set).sort();
  }, [filteredElites]);

  // Map domain -> ramTier -> best cell(s) under active speed slice
  const matrixLookup = useMemo(() => {
    const map = new Map<string, MapElitesCell[]>();
    for (const cell of filteredElites) {
      const k = `${cell.domain}::${cell.ramTier}`;
      const list = map.get(k) ?? [];
      list.push(cell);
      list.sort((a, b) => b.fitnessScore - a.fitnessScore);
      map.set(k, list);
    }
    return map;
  }, [filteredElites]);

  const selectedCell: MapElitesCell | null =
    filteredElites.find((c) => c.nicheKey === selectedNicheKey) ??
    grid.elites.find((c) => c.nicheKey === selectedNicheKey) ??
    filteredElites[0] ??
    null;

  return (
    <div className="space-y-4 text-xs">
      {/* Header + 3D Axes Summary */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-[240px] flex-1">
          <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
            <Grid className="w-4 h-4 text-teal-700 shrink-0" />
            <span>MAP-Elites 3D Quality-Diversity Grid (Domain × RAM Footprint × Speed)</span>
          </h3>
          <p className="text-xs text-slate-600 mt-0.5">
            Preserves one elite champion per <span className="font-mono">Problem Domain × RAM Tier × Speed Tier</span>{' '}
            niche so &lt;50 MB instant local tools coexist cleanly alongside heavy cloud agents.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {onRebuildGrid && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void onRebuildGrid()}
              className="px-3 py-1.5 font-medium rounded-md border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
            >
              Build MAP-Elites Grid
            </button>
          )}
          {onMutateNiche && selectedCell && (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={() => void onMutateNiche(selectedCell.nicheKey, false)}
                className="inline-flex items-center gap-1 px-3 py-1.5 font-medium rounded-md bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Run DGM Mutation Step</span>
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void onMutateNiche(selectedCell.nicheKey, true)}
                className="px-2.5 py-1.5 font-medium rounded-md border border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100 disabled:opacity-50 whitespace-nowrap"
              >
                Test Regression Discard
              </button>
            </>
          )}
        </div>
      </div>

      {/* QD Metrics Strip (Unboxed Tabular Typography) */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-y border-slate-200 py-2.5 font-mono tabular-nums text-[11px] text-slate-700">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span>
            QD-Score: <strong className="text-teal-800">{grid.qdScore.toLocaleString()}</strong>
          </span>
          <span className="text-slate-300" aria-hidden="true">·</span>
          <span>
            Coverage: <strong className="text-slate-900">{grid.populatedNiches}/{grid.totalPossibleNiches}</strong> ({grid.coveragePct}%)
          </span>
          <span className="text-slate-300" aria-hidden="true">·</span>
          <span>
            RAM: {grid.ultraLiteChampions} &lt;50MB · {grid.laptopChampions} &lt;250MB · {grid.cloudChampions} Cloud
          </span>
          <span className="text-slate-300" aria-hidden="true">·</span>
          <span>
            Speed: {grid.instantChampions} Instant · {grid.interactiveChampions} Fast · {grid.deepAsyncChampions} Deep
          </span>
        </div>
      </div>

      {/* Z-Axis (Speed) Slice Tabs + Domain Search */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Slice MAP-Elites grid by speed tier"
          className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg"
        >
          {SPEED_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={speedSlice === tab.id}
              onClick={() => setSpeedSlice(tab.id)}
              className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                speedSlice === tab.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <label htmlFor="map-elites-domain-filter" className="sr-only">
            Filter domains or champions
          </label>
          <input
            id="map-elites-domain-filter"
            type="search"
            value={domainQuery}
            onChange={(e) => setDomainQuery(e.target.value)}
            placeholder="Filter domain or champion..."
            className="h-8 pl-8 pr-3 w-52 text-xs border border-slate-300 rounded-md bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600"
          />
        </div>
      </div>

      {/* 2D Matrix Heatmap Slice + Niche Inspector */}
      <div className={`grid grid-cols-1 ${compact ? 'xl:grid-cols-12' : 'lg:grid-cols-12'} gap-4`}>
        <div className={`${compact ? 'xl:col-span-9' : 'lg:col-span-9'} overflow-x-auto border border-slate-200 rounded-md`}>
          <table className="w-full table-fixed text-left border-collapse">
            <thead className="bg-slate-50 border-b border-slate-200 text-[11px] text-slate-600">
              <tr>
                <th className="px-2.5 py-2 font-semibold w-[16%]">Problem Domain</th>
                {RAM_COLUMNS.map((col) => (
                  <th key={col.id} className="px-2.5 py-2 font-semibold w-[28%]">
                    <div className="truncate">{col.label}</div>
                    <div className="font-mono font-normal text-[10px] text-slate-500 truncate">{col.sub}</div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {visibleDomains.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-4 py-6 text-center text-slate-500">
                    No MAP-Elites niches match the current speed slice or filter.
                  </td>
                </tr>
              ) : (
                visibleDomains.slice(0, compact ? 8 : 20).map((domain) => (
                  <tr key={domain} className="align-top">
                    <td className="px-2.5 py-2.5 font-mono font-semibold text-[11px] text-slate-800 bg-slate-50/40 break-words">
                      {domain.replace(/_/g, ' ')}
                    </td>
                    {RAM_COLUMNS.map((col) => {
                      const matches = matrixLookup.get(`${domain}::${col.id}`) ?? [];
                      const top = matches[0];
                      if (!top) {
                        return (
                          <td key={col.id} className="px-2 py-2 text-[11px] text-slate-400 font-mono">
                            — open niche —
                          </td>
                        );
                      }
                      const isSel = selectedCell?.nicheKey === top.nicheKey;
                      return (
                        <td key={col.id} className="px-1.5 py-1.5">
                          <button
                            type="button"
                            onClick={() => setSelectedNicheKey(top.nicheKey)}
                            className={`w-full text-left p-2 rounded border transition-colors ${cellSurfaceClass(
                              top.fitnessScore,
                              isSel,
                            )}`}
                          >
                            <div className="flex items-center justify-between gap-1 font-mono text-[11px] min-w-0">
                              <span className="font-semibold text-slate-900 truncate min-w-0">{top.championName}</span>
                              <span className="text-teal-800 font-semibold tabular-nums shrink-0">
                                {top.fitnessScore}
                              </span>
                            </div>
                            <div className="font-mono text-[10px] text-slate-500 mt-0.5 truncate">
                              {top.ramMb !== null ? `${top.ramMb} MB` : 'RAM unprofiled'} · {formatSpeedShort(top.speedTier)} · G{top.generation}
                              {matches.length > 1 ? ` (+${matches.length - 1})` : ''}
                            </div>
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Selected Niche Inspector (Champion + Challengers) */}
        <div className={`${compact ? 'xl:col-span-3' : 'lg:col-span-3'} border border-slate-200 rounded-md p-3.5 bg-slate-50/40 space-y-3 min-w-0`}>
          {selectedCell ? (
            <>
              <div className="space-y-1 border-b border-slate-200 pb-2.5">
                <div className="font-mono text-[10px] text-teal-800 break-all">{selectedCell.nicheKey}</div>
                <div className="text-sm font-semibold text-slate-900">{selectedCell.championName}</div>
                <div className="font-mono tabular-nums text-[11px] text-slate-600">
                  Fitness {selectedCell.fitnessScore}/100 ·{' '}
                  {selectedCell.ramMb !== null ? `${selectedCell.ramMb} MB RAM` : 'RAM unprofiled'} ·{' '}
                  {formatSpeedShort(selectedCell.speedTier)} · Gen {selectedCell.generation}
                </div>
                <div className="font-mono text-[10px] text-slate-500">
                  Verdict: {selectedCell.championVerdict} · {selectedCell.challengersEvaluated} evaluated
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="text-[11px] font-semibold text-slate-800">
                  Niche Runner-Up Challengers ({selectedCell.challengers?.length ?? 0})
                </div>
                {!selectedCell.challengers || selectedCell.challengers.length === 0 ? (
                  <div className="text-[11px] text-slate-500">
                    Sole verified champion in this 3D niche so far.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-200 border border-slate-200 rounded bg-white">
                    {selectedCell.challengers.map((ch, idx) => (
                      <div key={`${ch.id}-${idx}`} className="px-2.5 py-1.5 flex items-center justify-between gap-2 font-mono text-[11px]">
                        <span className="text-slate-800 truncate">{ch.name}</span>
                        <span className="text-slate-500 tabular-nums shrink-0">
                          {ch.fitnessScore}/100 · {ch.ramMb !== null ? `${ch.ramMb}MB` : 'unprofiled'}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="text-xs text-slate-500 py-6 text-center">
              Select an occupied niche cell to inspect its Champion Elite and Challengers.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
