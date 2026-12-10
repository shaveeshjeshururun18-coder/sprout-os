import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  History,
  Lock,
  RefreshCw,
  Rocket,
  Search,
  ShieldCheck,
  Zap,
} from 'lucide-react';
import { api, type EvolutionHistoryResponse } from '../api';
import {
  filterEvolutionHistory,
  type AutonomyTier,
  type EvolutionHistoryCategory,
} from '../lib/evolutionHistory';

interface EvolutionHistoryPanelProps {
  onRefreshOverview: () => Promise<void>;
}

const CATEGORY_TABS: Array<{ id: EvolutionHistoryCategory | 'all'; label: string }> = [
  { id: 'all', label: 'All Events' },
  { id: 'discovery_sweep', label: 'Discovery & Mega Mode' },
  { id: 'historical_era', label: 'Historical Eras' },
  { id: 'upgrade_proposal', label: 'Upgrade Proposals' },
  { id: 'graft_rollback', label: 'Grafts & Rollbacks' },
  { id: 'experiment_memory', label: 'Experiments' },
];

const CATEGORY_LABELS: Record<EvolutionHistoryCategory, string> = {
  discovery_sweep: 'DISCOVERY SWEEP',
  historical_era: 'HISTORICAL ERA',
  upgrade_proposal: 'UPGRADE PROPOSAL',
  graft_rollback: 'GRAFT / ROLLBACK',
  experiment_memory: 'EXPERIMENT MEMORY',
  governance_milestone: 'GOVERNANCE',
};

const AUTONOMY_META: Record<AutonomyTier, { label: string; textClass: string }> = {
  autonomous_safe: { label: 'Autonomous Safe', textClass: 'text-teal-800' },
  human_approval_required: { label: 'Human Approval Required', textClass: 'text-amber-800' },
  human_approved: { label: 'Human Approved', textClass: 'text-emerald-800' },
  rolled_back: { label: 'Rolled Back / Dismissed', textClass: 'text-slate-600' },
};

export function EvolutionHistoryPanel({ onRefreshOverview }: EvolutionHistoryPanelProps) {
  const [data, setData] = useState<EvolutionHistoryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const [categoryFilter, setCategoryFilter] = useState<EvolutionHistoryCategory | 'all'>('all');
  const [tierFilter, setTierFilter] = useState<AutonomyTier | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const [focusNote, setFocusNote] = useState('');
  const [queueingSweep, setQueueingSweep] = useState(false);
  const [updatingHandsFree, setUpdatingHandsFree] = useState(false);
  const [runningHandsFree, setRunningHandsFree] = useState(false);

  const loadHistory = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getEvolutionHistory();
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load evolution history.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  async function handleQueueMegaSweep(e?: FormEvent) {
    if (e) e.preventDefault();
    setQueueingSweep(true);
    setError(null);
    setStatusMsg(null);
    try {
      const res = await api.queueMegaOmniSweep(focusNote.trim() || undefined);
      setData(res.history);
      setFocusNote('');
      setStatusMsg(res.message);
      await onRefreshOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to queue Mega Omni-Sweep.');
    } finally {
      setQueueingSweep(false);
    }
  }

  async function handleUpdateHandsFree(patch: { enabled?: boolean; maxRamDeltaMb?: number }) {
    setUpdatingHandsFree(true);
    setError(null);
    setStatusMsg(null);
    try {
      const res = await api.updateSafeHandsFreeConfig(patch);
      setData(res.history);
      setStatusMsg(res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update Safe Hands-Free Mode.');
    } finally {
      setUpdatingHandsFree(false);
    }
  }

  async function handleRunHandsFreeAutoApply() {
    setRunningHandsFree(true);
    setError(null);
    setStatusMsg(null);
    try {
      const res = await api.runSafeHandsFreeAutoApply();
      setData(res.history);
      setStatusMsg(res.message);
      await onRefreshOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to run Safe Hands-Free auto-apply.');
    } finally {
      setRunningHandsFree(false);
    }
  }

  const filteredEvents = useMemo(() => {
    if (!data) return [];
    return filterEvolutionHistory(data.events, {
      category: categoryFilter,
      autonomyTier: tierFilter,
      query: searchQuery,
    });
  }, [data, categoryFilter, tierFilter, searchQuery]);

  if (loading && !data) {
    return (
      <section className="bg-white border border-slate-200 rounded-lg p-5 text-xs text-slate-500">
        Loading Evolution History Timeline &amp; Autonomy Governance...
      </section>
    );
  }

  if (!data) {
    return (
      <section className="bg-white border border-rose-200 rounded-lg p-5 text-xs text-rose-800 space-y-2">
        <div>{error || 'Evolution history unavailable.'}</div>
        <button
          type="button"
          onClick={() => void loadHistory()}
          className="px-3 py-1.5 rounded-md border border-slate-300 bg-white text-slate-800"
        >
          Retry
        </button>
      </section>
    );
  }

  return (
    <div className="space-y-5">
      {error && (
        <div role="alert" className="p-3 bg-rose-50 border border-rose-200 rounded-md text-xs text-rose-800">
          {error}
        </div>
      )}
      {statusMsg && (
        <div role="status" className="p-3 bg-emerald-50 border border-emerald-200 rounded-md text-xs text-emerald-950 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-700" />
          <span>{statusMsg}</span>
        </div>
      )}

      {/* 1. Self-Upgrade & Safe Hands-Free Governance Matrix */}
      <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-teal-700 shrink-0" />
              <span>Autonomous Self-Upgrade &amp; Safe Hands-Free Policy</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Safe Hands-Free Mode auto-applies verified permissive-license upgrades within your RAM cap and automatically rolls back if post-apply health fails. Secrets, security policy, live Windows host sync, and PR merges remain hard-locked to human approval.
            </p>
          </div>
          <div className="text-xs font-mono tabular-nums text-slate-600 shrink-0">
            <span className={data.safeHandsFree.enabled ? 'text-teal-800 font-semibold' : 'text-slate-600'}>
              Safe Hands-Free: {data.safeHandsFree.enabled ? `ON (≤${data.safeHandsFree.maxRamDeltaMb} MB)` : 'PAUSED'}
            </span>
            <span className="text-slate-300 mx-1.5" aria-hidden="true">·</span>
            <span>Auto-Rollback: ARMED</span>
            <span className="text-slate-300 mx-1.5" aria-hidden="true">·</span>
            <span>Hard Locks: ENFORCED</span>
          </div>
        </div>

        {/* Safe Hands-Free Mode Control Bar */}
        <div className="border border-slate-200 rounded-md bg-slate-50/70 p-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0 flex-1">
              <button
                type="button"
                role="switch"
                aria-checked={data.safeHandsFree.enabled}
                aria-label="Toggle Safe Hands-Free Mode"
                disabled={updatingHandsFree}
                onClick={() => void handleUpdateHandsFree({ enabled: !data.safeHandsFree.enabled })}
                className={`relative inline-flex h-5 w-9 shrink-0 mt-0.5 cursor-pointer rounded-full border-2 border-transparent transition-colors focus:outline-none focus:ring-2 focus:ring-teal-600 focus:ring-offset-1 disabled:opacity-50 ${
                  data.safeHandsFree.enabled ? 'bg-teal-700' : 'bg-slate-300'
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                    data.safeHandsFree.enabled ? 'translate-x-4' : 'translate-x-0'
                  }`}
                />
              </button>
              <div className="min-w-0">
                <div className="text-xs font-semibold text-slate-900">
                  Safe Hands-Free Mode (Recommended)
                </div>
                <p className="text-[11px] text-slate-600 mt-0.5">
                  Zero-click auto-apply for MIT/Apache-2.0 skills, free MCPs, and benchmark-passed swaps within your RAM cap, backed by automatic post-apply health verification and instant rollback.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <label htmlFor="safe-hands-free-ram-cap" className="sr-only">
                Safe Hands-Free RAM cap
              </label>
              <select
                id="safe-hands-free-ram-cap"
                aria-label="Safe Hands-Free RAM cap"
                disabled={updatingHandsFree}
                value={data.safeHandsFree.maxRamDeltaMb}
                onChange={(e) => void handleUpdateHandsFree({ maxRamDeltaMb: Number(e.target.value) })}
                className="h-8 px-2.5 text-xs border border-slate-300 rounded-md bg-white text-slate-800 disabled:opacity-50"
              >
                <option value={0}>0 MB (Zero-RAM Only)</option>
                <option value={96}>≤ 96 MB (Lightweight Tools)</option>
                <option value={128}>≤ 128 MB (Max Safe Cap)</option>
              </select>

              <button
                type="button"
                disabled={!data.safeHandsFree.enabled || runningHandsFree || updatingHandsFree}
                onClick={() => void handleRunHandsFreeAutoApply()}
                className="inline-flex items-center gap-1.5 px-3.5 h-8 text-xs font-medium rounded-md bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap"
              >
                <Zap className={`w-3.5 h-3.5 ${runningHandsFree ? 'animate-pulse' : ''}`} />
                <span>{runningHandsFree ? 'Running Auto-Apply...' : 'Run Safe Auto-Apply'}</span>
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/80 text-[11px]">
            <div className="font-mono tabular-nums text-slate-700 flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span className="text-teal-800 font-semibold">
                Eligible now: {data.safeHandsFreePreview.eligibleCount}
              </span>
              <span className="text-slate-300" aria-hidden="true">·</span>
              <span className="text-amber-800">
                Held for human: {data.safeHandsFreePreview.heldCount}
              </span>
              <span className="text-slate-300" aria-hidden="true">·</span>
              <span>Auto-applied: {data.safeHandsFree.totals.autoAppliedCount}</span>
              <span className="text-slate-300" aria-hidden="true">·</span>
              <span>Auto-rolled back: {data.safeHandsFree.totals.autoRolledBackCount}</span>
            </div>
            <div className="text-slate-500 flex items-center gap-1">
              <Lock className="w-3 h-3 text-amber-700 shrink-0" />
              <span>
                Hard-locked (Always Human): vault:// secrets · security policy · live host sync · PR merges · high-risk repos
              </span>
            </div>
          </div>
        </div>

        <div className="overflow-x-auto border border-slate-200 rounded-md">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="px-3 py-2 font-semibold">Lifecycle Stage</th>
                <th className="px-3 py-2 font-semibold">What Runs</th>
                <th className="px-3 py-2 font-semibold">Control Boundary</th>
                <th className="px-3 py-2 font-semibold">Safety Guardrail</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {data.governanceRules.map((rule) => (
                <tr key={rule.id} className="align-top hover:bg-slate-50/50">
                  <td className="px-3 py-2.5 font-medium text-slate-900 whitespace-nowrap">
                    {rule.stage}
                  </td>
                  <td className="px-3 py-2.5 text-slate-700">{rule.action}</td>
                  <td className="px-3 py-2.5 whitespace-nowrap">
                    {rule.mode === 'autonomous_safe' ? (
                      <span className="font-mono text-[11px] font-semibold uppercase text-teal-800">
                        Autonomous Safe
                      </span>
                    ) : rule.mode === 'safe_hands_free' ? (
                      <span className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold uppercase text-emerald-800">
                        <Zap className="w-3 h-3 shrink-0" />
                        <span>Safe Hands-Free (Auto-Apply)</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold uppercase text-amber-800">
                        <Lock className="w-3 h-3 shrink-0" />
                        <span>Human Approval Required</span>
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2.5 text-slate-600">{rule.guardrail}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* 2. Mega Mode Omni-Sweep (Obsidian MCP + Free APIs + Free MCPs + Free Agents Everywhere) */}
      <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <Rocket className="w-4 h-4 text-teal-700 shrink-0" />
              <span>Mega Mode Omni-Sweep — Obsidian MCP, Free APIs, Free MCPs &amp; Free Agents</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Searches across {data.megaCoverage.channels.join(' · ')} covering all eras ({data.megaCoverage.historicalEras.join(' → ')}) with zero paid API keys.
            </p>
          </div>
          <div className="font-mono tabular-nums text-xs text-slate-600 shrink-0">
            {data.megaCoverage.totalSearchPacks} search packs · {data.megaCoverage.totalZeroKeyAddons} zero-key addons · {data.megaCoverage.totalHistoricalPacks} era packs
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          {data.megaCoverage.targets.map((target) => (
            <div key={target.id} className="border border-slate-200 rounded-md p-3 space-y-1.5">
              <div className="font-semibold text-slate-900">{target.label}</div>
              <div className="text-[11px] text-slate-600">
                {target.channels.join(' · ')}
              </div>
              <div className="font-mono tabular-nums text-[11px] text-teal-800 pt-1 border-t border-slate-100">
                {target.packIds.length} pack{target.packIds.length === 1 ? '' : 's'} · {target.addonIds.length} curated addon{target.addonIds.length === 1 ? '' : 's'}
              </div>
            </div>
          ))}
        </div>

        <form onSubmit={(e) => void handleQueueMegaSweep(e)} className="flex flex-col sm:flex-row gap-2">
          <label htmlFor="mega-sweep-focus" className="sr-only">
            Optional focus note for Mega Omni-Sweep
          </label>
          <input
            id="mega-sweep-focus"
            type="text"
            value={focusNote}
            onChange={(e) => setFocusNote(e.target.value)}
            placeholder="Optional focus note (e.g., Obsidian MCP vault sync, free Groq/OpenRouter tiers, coding agents)..."
            className="flex-1 h-9 px-3 text-xs border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
          />
          <button
            type="submit"
            disabled={queueingSweep}
            className="inline-flex items-center justify-center gap-1.5 px-4 h-9 text-xs font-medium rounded-md bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Rocket className={`w-3.5 h-3.5 ${queueingSweep ? 'animate-spin' : ''}`} />
            <span>{queueingSweep ? 'Queueing Omni-Sweep...' : 'Queue Mega Omni-Sweep'}</span>
          </button>
        </form>
      </section>

      {/* 3. Unified Chronological Evolution History Timeline */}
      <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <History className="w-4 h-4 text-teal-700 shrink-0" />
              <span>Evolution History Timeline</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Chronological audit trail of historical era harvests, Mega Mode sweeps, upgrade proposals, human approvals, experiments, and rollback receipts.
            </p>
          </div>
          <div className="flex items-center gap-3 text-xs font-mono tabular-nums text-slate-600">
            <span>{data.totals.totalEvents} events</span>
            <span className="text-slate-300" aria-hidden="true">·</span>
            <span className="text-teal-800">{data.totals.autonomousCount} autonomous</span>
            <span className="text-slate-300" aria-hidden="true">·</span>
            <span className="text-amber-800">{data.totals.awaitingHumanApprovalCount} awaiting approval</span>
            <button
              type="button"
              onClick={() => void loadHistory()}
              disabled={loading}
              aria-label="Refresh evolution history"
              className="p-1 text-slate-500 hover:text-slate-900"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {/* Filters */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
          <div className="flex flex-wrap items-center gap-1 text-xs" role="group" aria-label="Filter evolution history by category">
            {CATEGORY_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setCategoryFilter(tab.id)}
                className={`px-2.5 py-1 rounded-md transition-colors whitespace-nowrap ${
                  categoryFilter === tab.id
                    ? 'bg-slate-900 text-white font-medium'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter evolution history by control boundary"
              value={tierFilter}
              onChange={(e) => setTierFilter(e.target.value as AutonomyTier | 'all')}
              className="h-8 px-2.5 text-xs border border-slate-300 rounded-md bg-white text-slate-800"
            >
              <option value="all">All Control Boundaries</option>
              <option value="autonomous_safe">Autonomous Safe</option>
              <option value="human_approval_required">Human Approval Required</option>
              <option value="human_approved">Human Approved</option>
              <option value="rolled_back">Rolled Back / Dismissed</option>
            </select>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5 pointer-events-none" />
              <input
                type="search"
                aria-label="Search evolution history"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter timeline..."
                className="h-8 w-44 pl-8 pr-2.5 text-xs border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>
          </div>
        </div>

        {/* Event Stream */}
        {filteredEvents.length === 0 ? (
          <div className="p-4 border border-slate-200 rounded-md text-xs text-slate-500">
            No evolution history events match the current filter.
          </div>
        ) : (
          <ol className="divide-y divide-slate-200 border border-slate-200 rounded-md text-xs">
            {filteredEvents.slice(0, 30).map((ev) => {
              const tierMeta = AUTONOMY_META[ev.autonomyTier];
              const formattedDate = ev.timestamp.replace('T', ' ').replace('Z', ' UTC');
              return (
                <li key={ev.id} className="p-3.5 space-y-1.5 hover:bg-slate-50/40">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
                      <span className="font-mono text-[11px] font-semibold text-slate-700">
                        {CATEGORY_LABELS[ev.category]}
                      </span>
                      <span className="text-slate-300" aria-hidden="true">·</span>
                      <span className={`font-mono text-[11px] font-semibold ${tierMeta.textClass}`}>
                        {tierMeta.label}
                      </span>
                      <span className="text-slate-300" aria-hidden="true">·</span>
                      <span className="text-[11px] text-slate-500">{ev.source}</span>
                    </div>
                    <time className="font-mono tabular-nums text-[11px] text-slate-500 shrink-0">
                      {formattedDate}
                    </time>
                  </div>

                  <div className="font-semibold text-slate-900">
                    {ev.targetUrl ? (
                      <a
                        href={ev.targetUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="hover:text-teal-800 inline-flex items-center gap-1"
                      >
                        <span>{ev.title}</span>
                        <ExternalLink className="w-3 h-3 text-slate-400 shrink-0" />
                      </a>
                    ) : (
                      ev.title
                    )}
                  </div>

                  <p className="text-slate-600 leading-relaxed">{ev.summary}</p>

                  {ev.metrics.length > 0 && (
                    <div className="font-mono tabular-nums text-[11px] text-slate-500 pt-0.5">
                      {ev.metrics.join(' · ')}
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
        )}
      </section>
    </div>
  );
}
