import { useState, type FormEvent } from 'react';
import {
  Check,
  Clock,
  Cloud,
  Copy,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Rocket,
  Terminal,
  Trash2,
} from 'lucide-react';
import { api, type OverviewResponse } from '../api';
import type { AutopilotState, AutopilotTickLog } from '../lib/autopilot';

interface AutopilotCardProps {
  data: OverviewResponse;
  busyAction: string | null;
  onRefreshOverview: () => Promise<void>;
}

const WIN_TASK_CMD =
  'powershell -ExecutionPolicy Bypass -File .\\scripts\\install-windows-autopilot.ps1 -IntervalMinutes 30';
const HEADLESS_CLI_CMD = 'npx tsx scripts/autopilot-cli.ts --mode=boom --ticks=5';

export function AutopilotCard({ data, busyAction, onRefreshOverview }: AutopilotCardProps) {
  const [localState, setLocalState] = useState<AutopilotState | null>(null);
  const autopilot = localState ?? data.autopilot ?? null;

  const [working, setWorking] = useState<'toggle' | 'boom' | 'tick' | 'query' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lastTick, setLastTick] = useState<AutopilotTickLog | null>(null);
  const [newQuery, setNewQuery] = useState('');
  const [showOfflineSetup, setShowOfflineSetup] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  if (!autopilot) return null;

  const isBusy = working !== null || busyAction !== null;
  const boomPct =
    autopilot.boomTotalJobs > 0
      ? Math.min(100, Math.round((autopilot.boomCompletedJobs / autopilot.boomTotalJobs) * 100))
      : 100;

  async function handleToggleEnabled() {
    if (!autopilot) return;
    setError(null);
    setWorking('toggle');
    try {
      const res = await api.updateAutopilotConfig({ enabled: !autopilot.enabled });
      setLocalState(res.autopilot);
      await onRefreshOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update autopilot state.');
    } finally {
      setWorking(null);
    }
  }

  async function handleStartBoom() {
    setError(null);
    setWorking('boom');
    try {
      const res = await api.startAutopilotBoom(true);
      setLocalState(res.autopilot);
      if (res.tick) setLastTick(res.tick);
      await onRefreshOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start Initial Boom.');
    } finally {
      setWorking(null);
    }
  }

  async function handleRunOneTick() {
    setError(null);
    setWorking('tick');
    try {
      const res = await api.runAutopilotTick(true);
      setLocalState(res.autopilot);
      setLastTick(res.tick);
      await onRefreshOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Autopilot tick failed.');
    } finally {
      setWorking(null);
    }
  }

  async function handleAddCustomQuery(e: FormEvent) {
    e.preventDefault();
    if (!newQuery.trim()) return;
    setError(null);
    setWorking('query');
    try {
      const res = await api.updateAutopilotConfig({ addCustomQuery: newQuery.trim() });
      setLocalState(res.autopilot);
      setNewQuery('');
      await onRefreshOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save search query.');
    } finally {
      setWorking(null);
    }
  }

  async function handleRemoveCustomQuery(q: string) {
    setError(null);
    setWorking('query');
    try {
      const res = await api.updateAutopilotConfig({ removeCustomQuery: q });
      setLocalState(res.autopilot);
      await onRefreshOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to remove search query.');
    } finally {
      setWorking(null);
    }
  }

  function copyCmd(key: string, text: string) {
    void navigator.clipboard?.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2000);
  }

  return (
    <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
            <Clock className="w-4 h-4 text-teal-700 shrink-0" />
            <span>Offline Background Autopilot (Initial Boom → Slow Unlimited Trickle)</span>
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            First runs an <strong>Initial Boom</strong> backfill across all pre-existing Catalogue repos, all tracked YouTube channels, Shorts, and Hidden-Gem packs—then switches to a gentle <strong>Slow Trickle</strong> rotating 960+ evolving hidden-gem searches + zero-quota ETag checks (works with browser closed or PC off via GitHub Actions / Windows Task Scheduler).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={isBusy}
            onClick={() => void handleToggleEnabled()}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
              autopilot.enabled
                ? 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
                : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50'
            }`}
          >
            {autopilot.enabled ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            <span>{autopilot.enabled ? 'Pause Background Loop' : 'Enable Background Loop'}</span>
          </button>

          <button
            type="button"
            disabled={isBusy}
            onClick={() => void handleRunOneTick()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${working === 'tick' ? 'animate-spin' : ''}`} />
            <span>{working === 'tick' ? 'Running Tick...' : 'Run 1 Tick Now'}</span>
          </button>

          <button
            type="button"
            disabled={isBusy}
            onClick={() => void handleStartBoom()}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
          >
            <Rocket className={`w-3.5 h-3.5 ${working === 'boom' ? 'animate-spin' : ''}`} />
            <span>{working === 'boom' ? 'Starting Initial Boom...' : 'Start Initial Boom'}</span>
          </button>
        </div>
      </div>

      {/* Live Phase & Metrics Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-xs">
        <div className="border border-slate-200 rounded-md p-2.5 bg-slate-50/50">
          <div className="text-[11px] text-slate-500">Current Phase</div>
          <div className="font-mono font-semibold text-teal-800 mt-0.5">
            {autopilot.phase === 'INITIAL_BOOM' ? 'INITIAL BOOM' : 'SLOW TRICKLE'}
          </div>
        </div>
        <div className="border border-slate-200 rounded-md p-2.5 bg-slate-50/50">
          <div className="text-[11px] text-slate-500">Background Loop</div>
          <div className={`font-mono font-semibold mt-0.5 ${autopilot.enabled ? 'text-emerald-800' : 'text-slate-700'}`}>
            {autopilot.enabled ? `Active (${autopilot.phase === 'INITIAL_BOOM' ? autopilot.boomIntervalMinutes : autopilot.tickIntervalMinutes}m)` : 'Standby'}
          </div>
        </div>
        <div className="border border-slate-200 rounded-md p-2.5 bg-slate-50/50">
          <div className="text-[11px] text-slate-500">Boom Queue</div>
          <div className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5">
            {autopilot.boomCompletedJobs}/{autopilot.boomTotalJobs} ({boomPct}%)
          </div>
        </div>
        <div className="border border-slate-200 rounded-md p-2.5 bg-slate-50/50">
          <div className="text-[11px] text-slate-500">Repos Captured</div>
          <div className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5">
            {autopilot.totals.reposSaved} · {autopilot.totals.etag304Hits} 304s
          </div>
        </div>
        <div className="border border-slate-200 rounded-md p-2.5 bg-slate-50/50">
          <div className="text-[11px] text-slate-500">Videos Archived</div>
          <div className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5">
            {autopilot.totals.videosArchived} · {autopilot.totals.ticksRun} ticks
          </div>
        </div>
        <div className="border border-slate-200 rounded-md p-2.5 bg-slate-50/50">
          <div className="text-[11px] text-slate-500">Unlimited Cursor</div>
          <div className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5">
            #{autopilot.dynamicQueryCursor + 1} · ≥{autopilot.minFreeRamGb} GB
          </div>
        </div>
      </div>

      {/* Initial Boom Progress Bar when in Boom Phase */}
      {autopilot.phase === 'INITIAL_BOOM' && autopilot.initialBoomQueue.length > 0 && (
        <div className="space-y-1.5 text-xs">
          <div className="flex items-center justify-between text-slate-600">
            <span>
              Next queued job: <span className="font-medium text-slate-900">{autopilot.initialBoomQueue[0].label}</span>
            </span>
            <span className="font-mono tabular-nums">{autopilot.initialBoomQueue.length} remaining</span>
          </div>
          <div className="w-full h-1.5 bg-slate-100 rounded overflow-hidden">
            <div className="h-full bg-teal-700 transition-all" style={{ width: `${Math.max(4, boomPct)}%` }} />
          </div>
        </div>
      )}

      {/* Unlimited Custom Problem Queries Queue */}
      <div className="border-t border-slate-100 pt-3 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-medium text-slate-800">
            Unlimited Search Rotation (960+ dynamic angle×domain queries + learned Catalogue topics + your custom searches)
          </span>
          <button
            type="button"
            onClick={() => setShowOfflineSetup((p) => !p)}
            className="font-medium text-teal-700 hover:text-teal-900 underline"
          >
            {showOfflineSetup ? 'Hide Offline / PC-Off Setup' : 'Run Offline (PC Off / Windows Task Scheduler)'}
          </button>
        </div>

        <form onSubmit={handleAddCustomQuery} className="flex flex-col sm:flex-row gap-2">
          <label htmlFor="autopilot-custom-query" className="sr-only">
            Add unlimited search topic to background autopilot queue
          </label>
          <input
            id="autopilot-custom-query"
            type="text"
            value={newQuery}
            onChange={(e) => setNewQuery(e.target.value)}
            placeholder='Add unlimited search angles: e.g. "run DeepSeek on 8GB laptop", "free voice AI agent", "zero RAM MCP"...'
            className="flex-1 h-9 px-3 text-xs border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
          />
          <button
            type="submit"
            disabled={isBusy || !newQuery.trim()}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 h-9 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add to Unlimited Queue</span>
          </button>
        </form>

        {autopilot.customHuntQueries.length > 0 && (
          <ul className="divide-y divide-slate-100 border border-slate-200 rounded-md text-xs">
            {autopilot.customHuntQueries.map((q) => (
              <li key={q} className="px-3 py-1.5 flex items-center justify-between gap-2">
                <span className="font-mono text-slate-800 truncate">{q}</span>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void handleRemoveCustomQuery(q)}
                  aria-label={`Remove query ${q}`}
                  className="text-slate-400 hover:text-rose-700 p-1 shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Offline Execution Guide (GitHub Actions Free Cloud Cron + Windows Task Scheduler Zero-RAM) */}
      {showOfflineSetup && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs border-t border-slate-100 pt-3">
          <div className="border border-slate-200 rounded-md p-3.5 bg-slate-50/50 space-y-2">
            <div className="font-semibold text-slate-900 flex items-center gap-1.5">
              <Cloud className="w-4 h-4 text-teal-700 shrink-0" />
              <span>1. True Offline Cloud Cron (GitHub Actions — 0 MB Local RAM)</span>
            </div>
            <p className="text-slate-600 leading-relaxed">
              Already created at <code className="font-mono text-slate-900">.github/workflows/sprout-autopilot.yml</code>. Push this repo to GitHub and enable Actions: it runs every 6 hours even while your laptop is shut down, committing updated repos, Shorts &amp; <code className="font-mono">TREE.md</code> automatically.
            </p>
            <div className="flex items-center justify-between gap-2 bg-white border border-slate-200 rounded px-2.5 py-1.5">
              <code className="font-mono text-[11px] text-slate-800 truncate">{HEADLESS_CLI_CMD}</code>
              <button
                type="button"
                onClick={() => copyCmd('cli', HEADLESS_CLI_CMD)}
                className="inline-flex items-center gap-1 text-teal-700 hover:text-teal-900 shrink-0"
              >
                {copiedKey === 'cli' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedKey === 'cli' ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
          </div>

          <div className="border border-slate-200 rounded-md p-3.5 bg-slate-50/50 space-y-2">
            <div className="font-semibold text-slate-900 flex items-center gap-1.5">
              <Terminal className="w-4 h-4 text-teal-700 shrink-0" />
              <span>2. Windows Task Scheduler (Zero-RAM Local Background)</span>
            </div>
            <p className="text-slate-600 leading-relaxed">
              Instead of running a permanent daemon on 8 GB RAM, Windows wakes up every 30 minutes headlessly (no browser needed), executes 1 gentle tick, saves everything, and exits back to <strong>0 MB RAM</strong>.
            </p>
            <div className="flex items-center justify-between gap-2 bg-white border border-slate-200 rounded px-2.5 py-1.5">
              <code className="font-mono text-[11px] text-slate-800 truncate">{WIN_TASK_CMD}</code>
              <button
                type="button"
                onClick={() => copyCmd('win', WIN_TASK_CMD)}
                className="inline-flex items-center gap-1 text-teal-700 hover:text-teal-900 shrink-0"
              >
                {copiedKey === 'win' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedKey === 'win' ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {error && (
        <div role="alert" className="p-3 bg-rose-50 border border-rose-200 rounded-md text-xs text-rose-800">
          {error}
        </div>
      )}

      {lastTick && (
        <div role="status" className="p-3 bg-emerald-50 border border-emerald-200 rounded-md text-xs text-emerald-950">
          <span className="font-semibold">{lastTick.phase}</span> · {lastTick.jobLabel} — {lastTick.summary}{' '}
          <span className="font-mono text-emerald-800">({(lastTick.durationMs / 1000).toFixed(1)}s)</span>
        </div>
      )}

      {/* Recent Background Tick History */}
      {autopilot.history.length > 0 && (
        <div className="border border-slate-200 rounded-md overflow-hidden">
          <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-900">
            Recent Autopilot Activity ({autopilot.history.length})
          </div>
          <ul className="divide-y divide-slate-200 text-xs">
            {autopilot.history.slice(0, 5).map((h) => (
              <li key={h.tickId} className="px-3.5 py-2 flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-x-2">
                    <span className="font-mono font-semibold text-teal-800">{h.phase}</span>
                    <span className="text-slate-300" aria-hidden="true">·</span>
                    <span className="font-medium text-slate-900">{h.jobLabel}</span>
                  </div>
                  <div className="text-slate-600">{h.summary}</div>
                </div>
                <span className="font-mono tabular-nums text-[11px] text-slate-500 shrink-0">
                  {h.finishedAt.slice(11, 19)} UTC · {(h.durationMs / 1000).toFixed(1)}s
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
