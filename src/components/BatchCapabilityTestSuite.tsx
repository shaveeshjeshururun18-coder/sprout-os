import { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Download,
  ExternalLink,
  Loader2,
  Play,
  RefreshCw,
  Search,
  XCircle,
} from 'lucide-react';
import type {
  BatchStressTestReport,
  NodeStressTestResult,
  StressCheckStatus,
  StressTestConfig,
  StressTestProfile,
} from '../lib/batchCapabilityStressTest';
import type { TreeNode } from '../lib/types';
import { BRANCH_LABELS } from './verdictStyles';

interface BatchCapabilityTestSuiteProps {
  activeNodes: TreeNode[];
  report: BatchStressTestReport | null;
  running: boolean;
  retestingNodeId: string | null;
  error: string | null;
  onDismissError: () => void;
  onRunSuite: (config: Partial<StressTestConfig>) => Promise<void>;
  onRetestNode: (canonicalId: string, config: Partial<StressTestConfig>) => Promise<void>;
  onJumpToNode: (canonicalId: string) => void;
}

const PROFILE_META: Array<{
  id: StressTestProfile;
  label: string;
  defaultConcurrency: number;
  defaultIterations: number;
  hint: string;
}> = [
  {
    id: 'standard',
    label: 'Standard',
    defaultConcurrency: 8,
    defaultIterations: 3,
    hint: '8 parallel workers, 3 passes per node across trust, skill, MCP, RAM, and API key gates.',
  },
  {
    id: 'burst',
    label: 'Burst Stress',
    defaultConcurrency: 12,
    defaultIterations: 5,
    hint: '12 parallel workers, 5 passes per node to surface latency tail spikes under load.',
  },
  {
    id: 'security_strict',
    label: 'Security Strict',
    defaultConcurrency: 8,
    defaultIterations: 3,
    hint: 'Escalates unpinned upstream refs, missing SKILL.md files, and unnecessary keys to failures.',
  },
];

type SortOption = 'status' | 'p95_desc' | 'ram_desc' | 'name_asc';

function StatusLabel({ status }: { status: StressCheckStatus }) {
  if (status === 'fail') {
    return (
      <span className="inline-flex items-center gap-1.5 font-semibold text-rose-700 whitespace-nowrap">
        <XCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>Failed</span>
      </span>
    );
  }
  if (status === 'warn') {
    return (
      <span className="inline-flex items-center gap-1.5 font-semibold text-amber-700 whitespace-nowrap">
        <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>Warning</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700 whitespace-nowrap">
      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span>Passed</span>
    </span>
  );
}

export function BatchCapabilityTestSuite({
  activeNodes,
  report,
  running,
  retestingNodeId,
  error,
  onDismissError,
  onRunSuite,
  onRetestNode,
  onJumpToNode,
}: BatchCapabilityTestSuiteProps) {
  const [profile, setProfile] = useState<StressTestProfile>(report?.config.profile ?? 'standard');
  const [concurrency, setConcurrency] = useState<number>(report?.config.concurrency ?? 8);
  const [iterations, setIterations] = useState<number>(report?.config.iterations ?? 3);
  const [branch, setBranch] = useState<string>(report?.config.branch ?? 'ALL');
  const [includeNetworkProbes, setIncludeNetworkProbes] = useState<boolean>(
    report?.config.includeNetworkProbes ?? false,
  );

  const [statusFilter, setStatusFilter] = useState<'all' | StressCheckStatus>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<SortOption>('status');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const activeBranches = useMemo(() => {
    const counts = new Map<string, number>();
    for (const node of activeNodes) {
      counts.set(node.branch, (counts.get(node.branch) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [activeNodes]);

  const scopedActiveCount = useMemo(() => {
    if (branch === 'ALL') return activeNodes.length;
    return activeNodes.filter((n) => n.branch === branch).length;
  }, [activeNodes, branch]);

  const handleSelectProfile = (nextProfile: StressTestProfile) => {
    setProfile(nextProfile);
    const meta = PROFILE_META.find((p) => p.id === nextProfile);
    if (meta) {
      setConcurrency(meta.defaultConcurrency);
      setIterations(meta.defaultIterations);
    }
  };

  const currentConfig: Partial<StressTestConfig> = {
    profile,
    concurrency,
    iterations,
    branch,
    includeNetworkProbes,
  };

  const filteredResults = useMemo(() => {
    if (!report) return [];
    const q = searchQuery.trim().toLowerCase();
    const list = report.results.filter((row) => {
      if (statusFilter !== 'all' && row.status !== statusFilter) return false;
      if (
        q &&
        !row.name.toLowerCase().includes(q) &&
        !row.canonicalId.toLowerCase().includes(q) &&
        !row.branch.toLowerCase().includes(q) &&
        !row.integrationType.toLowerCase().includes(q) &&
        !row.checks.some((c) => c.detail.toLowerCase().includes(q))
      ) {
        return false;
      }
      return true;
    });

    const rank: Record<StressCheckStatus, number> = { fail: 0, warn: 1, pass: 2 };
    return [...list].sort((a, b) => {
      if (sortBy === 'p95_desc') return b.p95Ms - a.p95Ms;
      if (sortBy === 'ram_desc') return b.ramFootprintMb - a.ramFootprintMb;
      if (sortBy === 'name_asc') return a.name.localeCompare(b.name);
      const rDiff = rank[a.status] - rank[b.status];
      if (rDiff !== 0) return rDiff;
      return b.p95Ms - a.p95Ms;
    });
  }, [report, statusFilter, searchQuery, sortBy]);

  const handleExportJson = () => {
    if (!report) return;
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sprout-batch-stress-${report.runId}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const selectedProfileMeta = PROFILE_META.find((p) => p.id === profile) ?? PROFILE_META[0];

  return (
    <section
      aria-label="Batch capability stress-test suite"
      className="space-y-5"
      data-testid="batch-stress-suite"
    >
      {/* Configuration & Execution Header */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1 max-w-2xl">
            <h2 className="text-base font-semibold text-slate-900">
              Batch Capability Stress-Test Suite
            </h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              Concurrently stress-test all active capability nodes across trust revocation, skill
              payload integrity, lockfile commit pins, MCP secret hygiene, and host RAM headroom.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {report && (
              <button
                type="button"
                onClick={handleExportJson}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Export JSON</span>
              </button>
            )}
            <button
              type="button"
              disabled={running || scopedActiveCount === 0}
              onClick={() => void onRunSuite(currentConfig)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-45 transition-colors whitespace-nowrap shrink-0"
            >
              {running ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  <span>Stress-Testing {scopedActiveCount} Active...</span>
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Run Stress Test ({scopedActiveCount} active)</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Suite Controls Row */}
        <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <div
              className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg"
              role="group"
              aria-label="Stress-test profile"
            >
              {PROFILE_META.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={profile === item.id}
                  onClick={() => handleSelectProfile(item.id)}
                  className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    profile === item.id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2 text-xs text-slate-600">
              <label htmlFor="stress-concurrency" className="font-medium text-slate-700 whitespace-nowrap">
                Workers
              </label>
              <select
                id="stress-concurrency"
                value={concurrency}
                onChange={(e) => setConcurrency(Number(e.target.value))}
                className="h-8 px-2 text-xs font-mono tabular-nums border border-slate-300 rounded-md bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-600"
              >
                {[2, 4, 8, 12, 16].map((n) => (
                  <option key={n} value={n}>
                    {n} parallel
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-2 text-xs text-slate-600">
              <label htmlFor="stress-iterations" className="font-medium text-slate-700 whitespace-nowrap">
                Passes
              </label>
              <select
                id="stress-iterations"
                value={iterations}
                onChange={(e) => setIterations(Number(e.target.value))}
                className="h-8 px-2 text-xs font-mono tabular-nums border border-slate-300 rounded-md bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-600"
              >
                {[1, 2, 3, 5].map((n) => (
                  <option key={n} value={n}>
                    {n}x per node
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-2 text-xs text-slate-600">
              <label htmlFor="stress-branch" className="font-medium text-slate-700 whitespace-nowrap">
                Scope
              </label>
              <select
                id="stress-branch"
                value={branch}
                onChange={(e) => setBranch(e.target.value)}
                className="h-8 px-2.5 text-xs border border-slate-300 rounded-md bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-600"
              >
                <option value="ALL">All active branches ({activeNodes.length})</option>
                {activeBranches.map(([b, count]) => (
                  <option key={b} value={b}>
                    {BRANCH_LABELS[b] || b} ({count})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={includeNetworkProbes}
              onChange={(e) => setIncludeNetworkProbes(e.target.checked)}
              className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
            />
            <span>Live HTTPS MCP probes</span>
          </label>
        </div>

        <p className="text-[11px] text-slate-500">{selectedProfileMeta.hint}</p>
      </div>

      {/* Inline Error Banner */}
      {error && (
        <div
          role="alert"
          className="bg-rose-50 border border-rose-200 rounded-lg px-4 py-3 flex items-center justify-between gap-3 text-xs text-rose-900"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={onDismissError}
            className="text-rose-700 font-medium hover:underline shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Running Progress Indicator */}
      {running && (
        <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-3">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-slate-800 inline-flex items-center gap-2">
              <Loader2 className="w-4 h-4 text-teal-700 animate-spin" aria-hidden="true" />
              <span>
                Executing simultaneous stress-test sweep across {scopedActiveCount} active nodes (
                {concurrency} workers · {iterations}x passes)...
              </span>
            </span>
            <span className="font-mono tabular-nums text-slate-500">
              {scopedActiveCount * iterations} total passes
            </span>
          </div>
          <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
            <div className="h-full w-2/3 bg-teal-600 rounded-full animate-pulse" />
          </div>
        </div>
      )}

      {/* Ready / Empty State */}
      {!running && !report && (
        <div className="bg-white border border-slate-200 rounded-lg p-10 text-center space-y-3">
          <Activity className="w-7 h-7 text-teal-700 mx-auto" aria-hidden="true" />
          <div className="space-y-1">
            <h3 className="text-sm font-semibold text-slate-900">
              {activeNodes.length > 0
                ? `Ready to stress-test ${activeNodes.length} active capabilities`
                : 'No active capabilities found'}
            </h3>
            <p className="text-xs text-slate-500 max-w-lg mx-auto">
              {activeNodes.length > 0
                ? 'Launch a parallel sweep to benchmark latency, verify SKILL.md injection safety, check lockfile pins, audit MCP vault hygiene, and measure simultaneous RAM load.'
                : 'Approve or graft at least one capability into Active status before running the batch suite.'}
            </p>
          </div>
          {activeNodes.length > 0 && (
            <button
              type="button"
              onClick={() => void onRunSuite(currentConfig)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-teal-700 text-white hover:bg-teal-800 transition-colors"
            >
              <Play className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Start Simultaneous Stress Test</span>
            </button>
          )}
        </div>
      )}

      {/* Results Dashboard */}
      {!running && report && (
        <>
          {/* 4-Column Hairline-Divided Summary Strip */}
          <div
            className="bg-white border border-slate-200 rounded-lg grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200"
            data-testid="stress-summary-strip"
          >
            <div className="p-4 space-y-1">
              <div className="text-xs text-slate-500">Active Nodes Passed</div>
              <div className="text-xl font-bold font-mono tabular-nums text-slate-900">
                {report.summary.passedNodes} / {report.summary.testedNodes}
              </div>
              <div className="text-xs text-slate-600 font-mono tabular-nums">
                {report.summary.passRatePct}% pass rate · {report.summary.totalChecksExecuted} checks
              </div>
            </div>

            <div className="p-4 space-y-1">
              <div className="text-xs text-slate-500">Warnings &amp; Failures</div>
              <div className="text-xl font-bold font-mono tabular-nums flex items-baseline gap-2">
                <span className={report.summary.failedNodes > 0 ? 'text-rose-700' : 'text-slate-900'}>
                  {report.summary.failedNodes} fail
                </span>
                <span className="text-slate-300 text-sm font-normal">·</span>
                <span className={report.summary.warnedNodes > 0 ? 'text-amber-700' : 'text-slate-600'}>
                  {report.summary.warnedNodes} warn
                </span>
              </div>
              <div className="text-xs text-slate-500">
                Profile: {report.config.profile.replace('_', ' ')} · {report.config.iterations}x passes
              </div>
            </div>

            <div className="p-4 space-y-1">
              <div className="text-xs text-slate-500">Concurrent Latency (p50 / p95)</div>
              <div className="text-xl font-bold font-mono tabular-nums text-slate-900">
                {report.summary.p50LatencyMs} / {report.summary.p95LatencyMs} ms
              </div>
              <div className="text-xs text-slate-600 font-mono tabular-nums">
                {report.summary.wallDurationMs} ms wall · {report.summary.throughputNodesPerSec} nodes/s
              </div>
            </div>

            <div className="p-4 space-y-1">
              <div className="text-xs text-slate-500">Simultaneous RAM Load</div>
              <div
                className={`text-xl font-bold font-mono tabular-nums ${
                  report.summary.ramBudgetStatus === 'fail'
                    ? 'text-rose-700'
                    : report.summary.ramBudgetStatus === 'warn'
                      ? 'text-amber-700'
                      : 'text-slate-900'
                }`}
              >
                {report.summary.simultaneousRamMb} MB
              </div>
              <div className="text-xs font-mono tabular-nums text-slate-600">
                <span
                  className={
                    report.summary.ramBudgetStatus === 'fail'
                      ? 'font-medium text-rose-700'
                      : report.summary.ramBudgetStatus === 'warn'
                        ? 'font-medium text-amber-700'
                        : 'text-emerald-700'
                  }
                >
                  {report.summary.ramBudgetStatus === 'fail'
                    ? `Over ${report.summary.hostTotalRamGb} GB host`
                    : report.summary.ramBudgetStatus === 'warn'
                      ? `Near ${report.summary.hostTotalRamGb} GB host`
                      : `Within ${report.summary.hostTotalRamGb} GB host`}
                </span>
                {' · '}Peak {report.summary.peakConcurrencyObserved} workers
              </div>
            </div>
          </div>

          {/* Filter Bar & High-Density Results Table */}
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg" role="group" aria-label="Filter stress results by status">
                {(
                  [
                    { key: 'all', label: `All (${report.results.length})` },
                    { key: 'fail', label: `Failed (${report.summary.failedNodes})` },
                    { key: 'warn', label: `Warnings (${report.summary.warnedNodes})` },
                    { key: 'pass', label: `Passed (${report.summary.passedNodes})` },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    aria-pressed={statusFilter === tab.key}
                    onClick={() => setStatusFilter(tab.key)}
                    className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      statusFilter === tab.key
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <label htmlFor="stress-sort" className="sr-only">
                  Sort results
                </label>
                <select
                  id="stress-sort"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as SortOption)}
                  className="h-8 px-2.5 text-xs border border-slate-300 rounded-md bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-600"
                >
                  <option value="status">Sort: Status</option>
                  <option value="p95_desc">Sort: Slowest p95</option>
                  <option value="ram_desc">Sort: Highest RAM</option>
                  <option value="name_asc">Sort: Name A–Z</option>
                </select>

                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
                  <label htmlFor="stress-search" className="sr-only">
                    Filter tested capabilities
                  </label>
                  <input
                    id="stress-search"
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Filter node or diagnostic..."
                    className="h-8 pl-8 pr-3 w-56 text-xs border border-slate-300 rounded-md bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>
              </div>
            </div>

            {filteredResults.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500 space-y-2">
                <p>No tested capability nodes match this filter.</p>
                <button
                  type="button"
                  onClick={() => {
                    setStatusFilter('all');
                    setSearchQuery('');
                  }}
                  className="text-teal-700 font-medium hover:underline"
                >
                  Reset result filters
                </button>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-500">
                      <th className="py-2.5 px-4 font-medium">Capability</th>
                      <th className="py-2.5 px-3 font-medium">Status</th>
                      <th className="py-2.5 px-3 font-medium text-right">Checks</th>
                      <th className="py-2.5 px-3 font-medium text-right">Avg / p95</th>
                      <th className="py-2.5 px-3 font-medium text-right">RAM</th>
                      <th className="py-2.5 px-4 font-medium text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredResults.map((row: NodeStressTestResult) => {
                      const isExpanded = expandedId === row.canonicalId;
                      const isRetesting = retestingNodeId === row.canonicalId;
                      const totalChecks = row.checks.length;
                      return (
                        <FragmentRow
                          key={row.canonicalId}
                          row={row}
                          totalChecks={totalChecks}
                          isExpanded={isExpanded}
                          isRetesting={isRetesting}
                          disableActions={running || retestingNodeId !== null}
                          onToggleExpand={() =>
                            setExpandedId(isExpanded ? null : row.canonicalId)
                          }
                          onRetest={() => void onRetestNode(row.canonicalId, currentConfig)}
                          onJumpToNode={() => onJumpToNode(row.canonicalId)}
                        />
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            <div className="px-4 py-2.5 border-t border-slate-100 bg-slate-50/60 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 font-mono tabular-nums">
              <span>
                Run {report.runId} · Completed {new Date(report.completedAt).toLocaleString()}
              </span>
              <span>
                Showing {filteredResults.length} of {report.results.length} active nodes
              </span>
            </div>
          </div>
        </>
      )}
    </section>
  );
}

interface FragmentRowProps {
  row: NodeStressTestResult;
  totalChecks: number;
  isExpanded: boolean;
  isRetesting: boolean;
  disableActions: boolean;
  onToggleExpand: () => void;
  onRetest: () => void;
  onJumpToNode: () => void;
}

function FragmentRow({
  row,
  totalChecks,
  isExpanded,
  isRetesting,
  disableActions,
  onToggleExpand,
  onRetest,
  onJumpToNode,
}: FragmentRowProps) {
  return (
    <>
      <tr className={`transition-colors duration-150 ${isExpanded ? 'bg-slate-50/90' : 'hover:bg-slate-50/70'}`}>
        <td className="py-2.5 px-4">
          <button
            type="button"
            aria-expanded={isExpanded}
            aria-label={`Inspect checks for ${row.name}`}
            onClick={onToggleExpand}
            className="text-left w-full flex items-start gap-2 focus:outline-none focus-visible:underline"
          >
            {isExpanded ? (
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 mt-0.5 shrink-0" aria-hidden="true" />
            ) : (
              <ChevronRight className="w-3.5 h-3.5 text-slate-400 mt-0.5 shrink-0" aria-hidden="true" />
            )}
            <div className="min-w-0">
              <div className="font-medium text-slate-900 truncate max-w-xs">{row.name}</div>
              <div className="text-[11px] text-slate-500 font-mono">
                {BRANCH_LABELS[row.branch] || row.branch} · {row.integrationType}
              </div>
            </div>
          </button>
        </td>
        <td className="py-2.5 px-3 whitespace-nowrap">
          <StatusLabel status={row.status} />
        </td>
        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
          {row.checksPassed}/{totalChecks}
          {row.checksWarned > 0 ? ` · ${row.checksWarned}w` : ''}
          {row.checksFailed > 0 ? ` · ${row.checksFailed}f` : ''}
        </td>
        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
          {row.avgMs} / {row.p95Ms} ms
        </td>
        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
          {row.ramFootprintMb} MB
        </td>
        <td className="py-2.5 px-4 text-right whitespace-nowrap">
          <div className="inline-flex items-center gap-1.5">
            <button
              type="button"
              disabled={disableActions}
              onClick={onRetest}
              aria-label={`Re-test ${row.name}`}
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-45 transition-colors"
            >
              <RefreshCw
                className={`w-3 h-3 ${isRetesting ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>{isRetesting ? 'Testing...' : 'Re-test'}</span>
            </button>
            <button
              type="button"
              onClick={onJumpToNode}
              aria-label={`Open ${row.name} in capability tree`}
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-slate-200 bg-white text-teal-700 hover:bg-teal-50 transition-colors"
            >
              <ExternalLink className="w-3 h-3" aria-hidden="true" />
              <span>Tree</span>
            </button>
          </div>
        </td>
      </tr>

      {isExpanded && (
        <tr className="bg-slate-50/70">
          <td colSpan={6} className="px-6 py-3.5 border-t border-slate-100">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 font-mono">
                <span>{row.canonicalId}</span>
                <span className="tabular-nums">
                  {row.iterationsRun} passes · min {row.minMs} ms · max {row.maxMs} ms
                </span>
              </div>
              <div className="divide-y divide-slate-200/80 border-t border-slate-200/80">
                {row.checks.map((check) => (
                  <div
                    key={check.id}
                    className="py-2 flex flex-wrap items-center justify-between gap-3 text-xs"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <StatusLabel status={check.status} />
                      <span className="font-medium text-slate-800">{check.label}</span>
                      <span className="text-slate-600 break-words">{check.detail}</span>
                    </div>
                    <span className="font-mono tabular-nums text-[11px] text-slate-500 shrink-0">
                      {check.durationMs} ms
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </td>
        </tr>
      )}
    </>
  );
}
