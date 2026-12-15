import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowLeftRight,
  Ban,
  Check,
  CheckCircle2,
  ExternalLink,
  FileCode2,
  GitBranch,
  Grid,
  KeyRound,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  XCircle,
} from 'lucide-react';
import {
  api,
  type BatchStressTestReport,
  type NodeStressTestResult,
  type OverviewResponse,
  type StressTestConfig,
} from '../api';
import type { ApiKeyPolicy } from '../lib/apiKeyHygiene';
import { VERDICT_ORDER } from '../lib/capabilityTree';
import type { RejectionReasonTag } from '../lib/governance';
import type { MapElitesGridResult } from '../lib/omniMeshEngine';
import type { TreeNode, Verdict } from '../lib/types';
import { BatchCapabilityTestSuite } from './BatchCapabilityTestSuite';
import { D3CapabilityTree } from './D3CapabilityTree';
import { LiveCapabilityTreeSvg } from './LiveCapabilityTreeSvg';
import { MapElitesGridMatrix } from './MapElitesGridMatrix';
import { BRANCH_LABELS, VERDICT_LABELS, VERDICT_TEXT_CLASS } from './verdictStyles';

interface CapabilityTreeViewProps {
  data: OverviewResponse;
  busyAction: string | null;
  onRunAutoGraft: (onlyId?: string) => Promise<void>;
  onApproveStaged: (canonicalId: string) => Promise<void>;
  onSwapCandidate: (canonicalId: string) => Promise<void>;
  onRollbackReceipt: (receiptId: string) => Promise<void>;
  onPruneUnneededKeys: () => Promise<void>;
  onRejectTaste: (body: {
    canonicalId: string;
    name: string;
    reasonTag: RejectionReasonTag;
    keywords?: string[];
  }) => Promise<void>;
}

const TASTE_TAGS: Array<{ value: RejectionReasonTag; label: string }> = [
  { value: 'wrapper-spam', label: 'Wrapper spam' },
  { value: 'paid-api-only', label: 'Paid API only' },
  { value: 'too-heavy', label: 'Too heavy for 8 GB RAM' },
  { value: 'off-domain', label: 'Off-domain' },
];

export function CapabilityTreeView({
  data,
  busyAction,
  onRunAutoGraft,
  onApproveStaged,
  onSwapCandidate,
  onRollbackReceipt,
  onPruneUnneededKeys,
  onRejectTaste,
}: CapabilityTreeViewProps) {
  const [subView, setSubView] = useState<'d3' | 'map-elites' | 'visual' | 'nodes' | 'stress' | 'receipts' | 'markdown'>('d3');
  const [verdictFilter, setVerdictFilter] = useState<'ALL' | Verdict>('ALL');
  const [branchFilter, setBranchFilter] = useState<string>('ALL');
  const [keyFilter, setKeyFilter] = useState<'ALL' | ApiKeyPolicy>('ALL');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(
    data.tree.nodes[0]?.canonical_id ?? null,
  );
  const [tasteTag, setTasteTag] = useState<RejectionReasonTag>('wrapper-spam');
  const [stressReport, setStressReport] = useState<BatchStressTestReport | null>(null);
  const [stressRunning, setStressRunning] = useState(false);
  const [retestingNodeId, setRetestingNodeId] = useState<string | null>(null);
  const [stressError, setStressError] = useState<string | null>(null);
  const [mapElitesGrid, setMapElitesGrid] = useState<MapElitesGridResult | null>(null);
  const [mapElitesBusy, setMapElitesBusy] = useState(false);
  const [mapElitesNotice, setMapElitesNotice] = useState<string | null>(null);
  const [mapElitesError, setMapElitesError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    api
      .getLatestBatchStressTest()
      .then((res) => {
        if (active && res.report) {
          setStressReport(res.report);
        }
      })
      .catch(() => {
        // Ignore initial latest-report read error if no run exists yet.
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (subView !== 'map-elites' || mapElitesGrid) return;
    let active = true;
    setMapElitesBusy(true);
    setMapElitesError(null);
    api
      .getOmniMeshOverview()
      .then((res) => {
        if (active) setMapElitesGrid(res.state.mapElitesGrid);
      })
      .catch((err) => {
        if (active) setMapElitesError(err instanceof Error ? err.message : 'Failed to load MAP-Elites QD grid');
      })
      .finally(() => {
        if (active) setMapElitesBusy(false);
      });
    return () => {
      active = false;
    };
  }, [subView, mapElitesGrid]);

  const handleRebuildMapElites = async () => {
    setMapElitesBusy(true);
    setMapElitesError(null);
    setMapElitesNotice(null);
    try {
      const res = await api.buildOmniMeshMapElites();
      setMapElitesGrid(res.grid);
      setMapElitesNotice(
        `Rebuilt 3D MAP-Elites QD grid: ${res.grid.populatedNiches}/${res.grid.totalPossibleNiches} niches · QD-Score ${res.grid.qdScore.toFixed(1)}.`,
      );
    } catch (err) {
      setMapElitesError(err instanceof Error ? err.message : 'Failed to rebuild MAP-Elites grid');
    } finally {
      setMapElitesBusy(false);
    }
  };

  const handleMutateMapElitesNiche = async (nicheKey: string, simulateRegression = false) => {
    setMapElitesBusy(true);
    setMapElitesError(null);
    setMapElitesNotice(null);
    try {
      const res = await api.mutateOmniMeshDgm({ parentNicheKey: nicheKey, simulateRegression });
      setMapElitesGrid(res.overview.state.mapElitesGrid);
      setMapElitesNotice(
        res.event.verdict === 'DGM_ELITE_PROMOTED'
          ? `Promoted DGM mutant ${res.event.mutationName} into ${nicheKey} (${res.event.parentScore} → ${res.event.mutatedScore}).`
          : `DGM safeguard rejected mutant for ${nicheKey}: ${res.event.reason}`,
      );
    } catch (err) {
      setMapElitesError(err instanceof Error ? err.message : 'DGM mutation step failed');
    } finally {
      setMapElitesBusy(false);
    }
  };

  const activeNodes = useMemo(
    () => data.tree.nodes.filter((n) => n.verdict === 'ALREADY_LIVE'),
    [data.tree.nodes],
  );

  const stressByNodeId = useMemo(() => {
    const map = new Map<string, NodeStressTestResult>();
    if (stressReport) {
      for (const row of stressReport.results) {
        map.set(row.canonicalId, row);
      }
    }
    return map;
  }, [stressReport]);

  const handleRunStressSuite = async (config: Partial<StressTestConfig> = {}) => {
    setStressRunning(true);
    setStressError(null);
    try {
      const res = await api.runBatchCapabilityStressTest(config);
      setStressReport(res.report);
    } catch (err) {
      setStressError(err instanceof Error ? err.message : 'Batch stress test failed');
    } finally {
      setStressRunning(false);
    }
  };

  const handleRetestSingleNode = async (
    canonicalId: string,
    config: Partial<StressTestConfig> = {},
  ) => {
    setRetestingNodeId(canonicalId);
    setStressError(null);
    try {
      const res = await api.runBatchCapabilityStressTest({
        ...config,
        nodeIds: [canonicalId],
        mergeIntoLatest: Boolean(stressReport),
      });
      setStressReport(res.report);
    } catch (err) {
      setStressError(err instanceof Error ? err.message : `Re-test failed for ${canonicalId}`);
    } finally {
      setRetestingNodeId(null);
    }
  };

  const branches = useMemo(() => {
    const set = new Set(data.tree.nodes.map((n) => n.branch));
    return [...set].sort();
  }, [data.tree.nodes]);

  const filteredNodes = useMemo(() => {
    const q = query.trim().toLowerCase();
    return data.tree.nodes.filter((n) => {
      if (verdictFilter !== 'ALL' && n.verdict !== verdictFilter) return false;
      if (branchFilter !== 'ALL' && n.branch !== branchFilter) return false;
      if (keyFilter !== 'ALL' && (n.api_key_policy ?? 'zero_key') !== keyFilter) return false;
      if (
        q &&
        !n.name.toLowerCase().includes(q) &&
        !n.canonical_id.toLowerCase().includes(q) &&
        !n.verdict_reason.toLowerCase().includes(q) &&
        !n.integration_type.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [data.tree.nodes, verdictFilter, branchFilter, keyFilter, query]);

  const selectedNode: TreeNode | null =
    filteredNodes.find((n) => n.canonical_id === selectedId) ??
    filteredNodes[0] ??
    null;

  const catalogueEntry = selectedNode
    ? data.catalogue.projects[selectedNode.canonical_id]
    : null;

  const replacedNode = useMemo(() => {
    if (!selectedNode?.replaces_id) return null;
    const target = selectedNode.replaces_id.toLowerCase();
    return (
      data.tree.nodes.find(
        (n) =>
          n.canonical_id.toLowerCase() === target ||
          n.name.toLowerCase() === target,
      ) ?? null
    );
  }, [selectedNode, data.tree.nodes]);

  return (
    <div className="space-y-5">
      {/* Sub-view selector and actions */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg" role="tablist" aria-label="Capability tree views">
          <button
            type="button"
            role="tab"
            aria-selected={subView === 'd3'}
            onClick={() => setSubView('d3')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              subView === 'd3' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <GitBranch className="w-3.5 h-3.5 text-teal-700" />
            <span>D3 Interactive Tree</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subView === 'map-elites'}
            onClick={() => setSubView('map-elites')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              subView === 'map-elites' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Grid className="w-3.5 h-3.5 text-teal-700" />
            <span>MAP-Elites QD Grid</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subView === 'visual'}
            onClick={() => setSubView('visual')}
            className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              subView === 'visual' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Organic Canopy
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subView === 'nodes'}
            onClick={() => setSubView('nodes')}
            className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              subView === 'nodes' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Table View ({data.tree.nodes.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subView === 'stress'}
            onClick={() => setSubView('stress')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              subView === 'stress' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Activity className="w-3.5 h-3.5 text-teal-700" aria-hidden="true" />
            <span>Stress Test Suite ({activeNodes.length})</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subView === 'receipts'}
            onClick={() => setSubView('receipts')}
            className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              subView === 'receipts' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Graft Receipts ({data.receipts.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subView === 'markdown'}
            onClick={() => setSubView('markdown')}
            className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              subView === 'markdown' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            TREE.md Output
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {subView !== 'stress' && (
            <button
              type="button"
              disabled={stressRunning || activeNodes.length === 0}
              onClick={() => {
                setSubView('stress');
                void handleRunStressSuite({
                  profile: stressReport?.config.profile ?? 'standard',
                  concurrency: stressReport?.config.concurrency ?? 8,
                  iterations: stressReport?.config.iterations ?? 3,
                  branch: 'ALL',
                  includeNetworkProbes: false,
                });
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 disabled:opacity-45 transition-colors whitespace-nowrap shrink-0"
            >
              <Activity className="w-3.5 h-3.5 text-teal-700" aria-hidden="true" />
              <span>{stressRunning ? 'Stress Testing...' : `Stress-Test Active (${activeNodes.length})`}</span>
            </button>
          )}

          <button
            type="button"
            disabled={busyAction !== null || data.tree.counts.AUTO_GRAFT === 0}
            onClick={() => onRunAutoGraft()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-45 transition-colors whitespace-nowrap shrink-0"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Run Guarded Auto-Graft ({data.tree.counts.AUTO_GRAFT})</span>
          </button>
        </div>
      </div>

      {(subView === 'd3' || subView === 'visual' || subView === 'nodes') && (
        <>
          {/* Filter bar */}
          <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => setVerdictFilter('ALL')}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  verdictFilter === 'ALL' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                All ({data.tree.nodes.length})
              </button>
              {VERDICT_ORDER.map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setVerdictFilter(v)}
                  className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    verdictFilter === v ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {VERDICT_LABELS[v]} ({data.tree.counts[v] ?? 0})
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <label className="sr-only" htmlFor="branch-filter">
                Filter by branch
              </label>
              <select
                id="branch-filter"
                value={branchFilter}
                onChange={(e) => setBranchFilter(e.target.value)}
                className="h-9 px-3 text-xs border border-slate-300 rounded-md bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-600"
              >
                <option value="ALL">All branches</option>
                {branches.map((b) => (
                  <option key={b} value={b}>
                    {BRANCH_LABELS[b] || b}
                  </option>
                ))}
              </select>

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <label className="sr-only" htmlFor="tree-search">
                  Search capabilities
                </label>
                <input
                  id="tree-search"
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search name, type, reason..."
                  className="h-9 pl-8 pr-3 w-56 text-xs border border-slate-300 rounded-md bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>
            </div>
          </div>

          {/* Visual SVG Tree or Table + Inspector Split */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-8">
              {subView === 'd3' ? (
                <D3CapabilityTree
                  tree={data.tree}
                  nodes={filteredNodes}
                  selectedId={selectedNode?.canonical_id ?? null}
                  onSelectNode={(id) => setSelectedId(id)}
                  focusedBranch={branchFilter}
                  keyFilter={keyFilter}
                  onChangeKeyFilter={setKeyFilter}
                  activeUnnecessaryCount={data.apiKeyAudit?.activeUnnecessaryServers.length ?? 0}
                  onPruneUnneededKeys={() => void onPruneUnneededKeys()}
                  busyAction={busyAction}
                />
              ) : subView === 'visual' ? (
                <LiveCapabilityTreeSvg
                  tree={data.tree}
                  nodes={filteredNodes}
                  selectedId={selectedNode?.canonical_id ?? null}
                  onSelectNode={(id) => setSelectedId(id)}
                  focusedBranch={branchFilter}
                  onChangeFocusedBranch={setBranchFilter}
                  keyFilter={keyFilter}
                  onChangeKeyFilter={setKeyFilter}
                  activeUnnecessaryCount={data.apiKeyAudit?.activeUnnecessaryServers.length ?? 0}
                  onPruneUnneededKeys={() => void onPruneUnneededKeys()}
                  busyAction={busyAction}
                />
              ) : (
                <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
                  {filteredNodes.length === 0 ? (
                    <div className="p-10 text-center space-y-2">
                      <p className="text-sm font-medium text-slate-800">
                        No capabilities match the current filter.
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setVerdictFilter('ALL');
                          setBranchFilter('ALL');
                          setKeyFilter('ALL');
                          setQuery('');
                        }}
                        className="text-xs font-medium text-teal-700 hover:underline"
                      >
                        Clear filters
                      </button>
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-500">
                            <th className="py-2.5 px-4 font-medium">Capability</th>
                            <th className="py-2.5 px-3 font-medium">Branch</th>
                            <th className="py-2.5 px-3 font-medium">API Key</th>
                            <th className="py-2.5 px-3 font-medium">Verdict</th>
                            <th className="py-2.5 px-3 font-medium">Stress</th>
                            <th className="py-2.5 px-3 font-medium text-right">RAM</th>
                            <th className="py-2.5 px-4 font-medium text-right">Score</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {filteredNodes.map((node, rowIdx) => {
                            const isSelected = selectedNode?.canonical_id === node.canonical_id;
                            const keyPolicy = node.api_key_policy ?? 'zero_key';
                            const nodeStress = stressByNodeId.get(node.canonical_id);
                            return (
                              <tr
                                key={node.canonical_id}
                                style={{ animationDelay: `${Math.min(rowIdx * 18, 180)}ms` }}
                                className={`sprout-row-enter transition-colors duration-150 ${
                                  isSelected ? 'bg-teal-50/60' : 'hover:bg-slate-50/80'
                                }`}
                              >
                                <td className="py-2.5 px-4">
                                  <button
                                    type="button"
                                    onClick={() => setSelectedId(node.canonical_id)}
                                    className="text-left w-full focus:outline-none focus-visible:underline"
                                  >
                                    <div className="font-medium text-slate-900">{node.name}</div>
                                    <div className="text-slate-500 font-mono">
                                      {node.integration_type} · {node.license}
                                      {node.replaces_id ? ` · replaces ${node.replaces_id}` : ''}
                                    </div>
                                  </button>
                                </td>
                                <td className="py-2.5 px-3 text-slate-600 whitespace-nowrap">
                                  {BRANCH_LABELS[node.branch] || node.branch}
                                </td>
                                <td className="py-2.5 px-3 whitespace-nowrap font-medium">
                                  <span
                                    className={
                                      keyPolicy === 'unnecessary_key'
                                        ? 'text-rose-700'
                                        : keyPolicy === 'necessary_key'
                                          ? 'text-teal-700'
                                          : 'text-emerald-700'
                                    }
                                  >
                                    {keyPolicy === 'unnecessary_key'
                                      ? 'Unneeded'
                                      : keyPolicy === 'necessary_key'
                                        ? 'Necessary'
                                        : 'Zero Key'}
                                  </span>
                                </td>
                                <td className="py-2.5 px-3 whitespace-nowrap">
                                  <span className={`font-semibold ${VERDICT_TEXT_CLASS[node.verdict]}`}>
                                    {VERDICT_LABELS[node.verdict]}
                                  </span>
                                </td>
                                <td className="py-2.5 px-3 whitespace-nowrap font-mono tabular-nums">
                                  {nodeStress ? (
                                    <span
                                      className={`inline-flex items-center gap-1 font-medium ${
                                        nodeStress.status === 'fail'
                                          ? 'text-rose-700'
                                          : nodeStress.status === 'warn'
                                            ? 'text-amber-700'
                                            : 'text-emerald-700'
                                      }`}
                                    >
                                      {nodeStress.status === 'fail' ? (
                                        <XCircle className="w-3 h-3 shrink-0" aria-hidden="true" />
                                      ) : nodeStress.status === 'warn' ? (
                                        <AlertTriangle className="w-3 h-3 shrink-0" aria-hidden="true" />
                                      ) : (
                                        <CheckCircle2 className="w-3 h-3 shrink-0" aria-hidden="true" />
                                      )}
                                      <span>
                                        {nodeStress.status === 'fail'
                                          ? 'Fail'
                                          : nodeStress.status === 'warn'
                                            ? 'Warn'
                                            : 'Pass'}{' '}
                                        · {nodeStress.p95Ms}ms
                                      </span>
                                    </span>
                                  ) : (
                                    <span className="text-slate-400">—</span>
                                  )}
                                </td>
                                <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                                  {node.ram_footprint_mb} MB
                                </td>
                                <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                                  {node.total_score}/100
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Right Inspector */}
            <aside
              aria-label="Capability inspector"
              className="lg:col-span-4 bg-white border border-slate-200 rounded-lg p-5 space-y-4 lg:sticky lg:top-20"
            >
              {selectedNode ? (
                <div key={selectedNode.canonical_id} className="sprout-inspector-enter space-y-4">
                  <div className="space-y-1">
                    <div className={`text-xs font-semibold ${VERDICT_TEXT_CLASS[selectedNode.verdict]}`}>
                      {VERDICT_LABELS[selectedNode.verdict]} · {selectedNode.verdict}
                    </div>
                    <h3 className="text-base font-bold text-slate-900 break-words">
                      {selectedNode.name}
                    </h3>
                    <div className="text-xs font-mono text-slate-500 break-all">
                      {selectedNode.canonical_id}
                    </div>
                  </div>

                  <p className="text-xs text-slate-700 leading-relaxed border-t border-slate-100 pt-3">
                    {selectedNode.verdict_reason}
                  </p>

                  {/* API Key Necessity Assessment */}
                  <div
                    className={`p-3 rounded-md border text-xs space-y-1 ${
                      selectedNode.api_key_policy === 'unnecessary_key'
                        ? 'bg-rose-50/70 border-rose-200 text-rose-900'
                        : selectedNode.api_key_policy === 'necessary_key'
                          ? 'bg-teal-50/60 border-teal-200 text-teal-950'
                          : 'bg-emerald-50/60 border-emerald-200 text-emerald-950'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 font-semibold">
                      <span className="inline-flex items-center gap-1.5">
                        <KeyRound className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          API Key:{' '}
                          {selectedNode.api_key_policy === 'unnecessary_key'
                            ? 'Unneeded / Replaceable'
                            : selectedNode.api_key_policy === 'necessary_key'
                              ? 'Necessary (vault://)'
                              : 'Zero Key Needed'}
                        </span>
                      </span>
                      {selectedNode.api_key_env && (
                        <span className="font-mono text-[11px] opacity-85">
                          vault://{selectedNode.api_key_env}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] leading-relaxed opacity-90">
                      {selectedNode.api_key_reason || 'No external API key required.'}
                    </p>
                    {selectedNode.zero_key_alternative && (
                      <p className="text-[11px] font-medium pt-0.5">
                        Zero-key alternative: {selectedNode.zero_key_alternative}
                      </p>
                    )}
                  </div>

                  {/* Latest Stress Test summary for active nodes */}
                  {selectedNode.verdict === 'ALREADY_LIVE' && (() => {
                    const nodeStress = stressByNodeId.get(selectedNode.canonical_id);
                    const isRetesting = retestingNodeId === selectedNode.canonical_id;
                    return (
                      <div className="p-3 rounded-md border border-slate-200 bg-slate-50/70 text-xs space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-slate-800 inline-flex items-center gap-1.5">
                            <Activity className="w-3.5 h-3.5 text-teal-700 shrink-0" aria-hidden="true" />
                            <span>Stress Test Status</span>
                          </span>
                          {nodeStress ? (
                            <span
                              className={`inline-flex items-center gap-1 font-semibold ${
                                nodeStress.status === 'fail'
                                  ? 'text-rose-700'
                                  : nodeStress.status === 'warn'
                                    ? 'text-amber-700'
                                    : 'text-emerald-700'
                              }`}
                            >
                              {nodeStress.status === 'fail' ? (
                                <XCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                              ) : nodeStress.status === 'warn' ? (
                                <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                              ) : (
                                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                              )}
                              <span>
                                {nodeStress.status === 'fail'
                                  ? 'Failed'
                                  : nodeStress.status === 'warn'
                                    ? 'Warning'
                                    : 'Passed'}
                              </span>
                            </span>
                          ) : (
                            <span className="text-slate-500">Not run yet</span>
                          )}
                        </div>
                        {nodeStress && (
                          <div className="flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-slate-600">
                            <span>
                              {nodeStress.checksPassed}/{nodeStress.checks.length} checks passed
                            </span>
                            <span>
                              avg {nodeStress.avgMs}ms · p95 {nodeStress.p95Ms}ms
                            </span>
                          </div>
                        )}
                        <div className="flex items-center gap-2 pt-0.5">
                          <button
                            type="button"
                            disabled={stressRunning || isRetesting}
                            onClick={() =>
                              void handleRetestSingleNode(selectedNode.canonical_id, {
                                profile: stressReport?.config.profile ?? 'standard',
                                concurrency: stressReport?.config.concurrency ?? 8,
                                iterations: stressReport?.config.iterations ?? 3,
                              })
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-45"
                          >
                            <RefreshCw
                              className={`w-3 h-3 ${isRetesting ? 'animate-spin' : ''}`}
                              aria-hidden="true"
                            />
                            <span>{isRetesting ? 'Testing...' : 'Re-test node'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setSubView('stress')}
                            className="text-[11px] font-medium text-teal-700 hover:underline"
                          >
                            Open Stress Suite
                          </button>
                        </div>
                      </div>
                    );
                  })()}

                  {/* Upgrade-Swap side-by-side comparison */}
                  {selectedNode.verdict === 'REPLACE_CANDIDATE' && (
                    <div className="p-3 bg-teal-50/70 border border-teal-200 rounded-md space-y-2 text-xs">
                      <div className="font-semibold text-teal-900 flex items-center gap-1.5">
                        <ArrowLeftRight className="w-3.5 h-3.5" />
                        <span>Upgrade-Swap Comparison</span>
                      </div>
                      <div className="grid grid-cols-2 gap-2 font-mono text-[11px]">
                        <div className="p-2 bg-white border border-slate-200 rounded">
                          <div className="text-slate-500 font-sans">Replaces</div>
                          <div className="font-semibold text-slate-900 truncate">
                            {selectedNode.replaces_id || 'Existing tool'}
                          </div>
                          {replacedNode && (
                            <div className="text-slate-600 mt-0.5 tabular-nums">
                              {replacedNode.total_score}/100 · {replacedNode.ram_footprint_mb} MB
                            </div>
                          )}
                        </div>
                        <div className="p-2 bg-white border border-teal-300 rounded">
                          <div className="text-teal-700 font-sans">Candidate</div>
                          <div className="font-semibold text-slate-900 truncate">
                            {selectedNode.name}
                          </div>
                          <div className="text-teal-800 mt-0.5 tabular-nums">
                            {selectedNode.total_score}/100 · {selectedNode.ram_footprint_mb} MB
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                  <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 text-xs border-t border-slate-100 pt-3">
                    <div>
                      <dt className="text-slate-500">Rubric Score</dt>
                      <dd className="font-mono tabular-nums font-semibold text-slate-900">
                        {selectedNode.total_score} / 100
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">Idle RAM Footprint</dt>
                      <dd className="font-mono tabular-nums font-semibold text-slate-900">
                        {selectedNode.ram_footprint_mb} MB
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">Branch</dt>
                      <dd className="text-slate-800">
                        {BRANCH_LABELS[selectedNode.branch] || selectedNode.branch}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">License</dt>
                      <dd className="font-mono text-slate-800">{selectedNode.license}</dd>
                    </div>
                    {catalogueEntry?.openssf_score !== undefined && (
                      <div>
                        <dt className="text-slate-500">OpenSSF Scorecard</dt>
                        <dd className="font-mono tabular-nums text-slate-900">
                          {catalogueEntry.openssf_score.toFixed(1)} / 10
                        </dd>
                      </div>
                    )}
                    {catalogueEntry?.pinned_commit_sha && (
                      <div>
                        <dt className="text-slate-500">Pinned Commit</dt>
                        <dd className="font-mono text-slate-800">
                          {catalogueEntry.pinned_commit_sha.slice(0, 10)}
                        </dd>
                      </div>
                    )}
                    {catalogueEntry?.age_label && (
                      <div>
                        <dt className="text-slate-500">Freshness</dt>
                        <dd className="text-slate-800">{catalogueEntry.age_label}</dd>
                      </div>
                    )}
                    {catalogueEntry?.action && (
                      <div>
                        <dt className="text-slate-500">Action Label</dt>
                        <dd className="text-slate-800">{catalogueEntry.action}</dd>
                      </div>
                    )}
                  </dl>

                  {catalogueEntry?.notes && (
                    <div className="border-t border-slate-100 pt-3 space-y-1">
                      <div className="text-xs font-medium text-slate-500">Engineering Notes</div>
                      <p className="text-xs text-slate-700">{catalogueEntry.notes}</p>
                    </div>
                  )}

                  {selectedNode.url.startsWith('http') && (
                    <a
                      href={selectedNode.url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-700 hover:underline break-all"
                    >
                      <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                      <span>{selectedNode.url}</span>
                    </a>
                  )}

                  <div className="pt-3 border-t border-slate-100 flex flex-wrap gap-2">
                    {selectedNode.verdict === 'AUTO_GRAFT' && (
                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() => onRunAutoGraft(selectedNode.canonical_id)}
                        className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-50 transition-colors"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>Auto-Graft Capability</span>
                      </button>
                    )}

                    {selectedNode.verdict === 'REPLACE_CANDIDATE' && (
                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() => onSwapCandidate(selectedNode.canonical_id)}
                        className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-teal-800 text-white hover:bg-teal-900 disabled:opacity-50 transition-colors"
                      >
                        <ArrowLeftRight className="w-3.5 h-3.5" />
                        <span>Swap &amp; Backup Receipt</span>
                      </button>
                    )}

                    {selectedNode.verdict === 'STAGE_ON_DEMAND' && (
                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() => onApproveStaged(selectedNode.canonical_id)}
                        className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-50 transition-colors"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>Activate &amp; Promote to Live</span>
                      </button>
                    )}
                  </div>

                  {/* Negative-Feedback Taste Tuning */}
                  <div className="pt-3 border-t border-slate-100 space-y-2">
                    <div className="text-xs font-medium text-slate-700">
                      Negative-Feedback Taste Tuning
                    </div>
                    <div className="flex items-center gap-2">
                      <label htmlFor="taste-tag-select" className="sr-only">
                        Rejection reason tag
                      </label>
                      <select
                        id="taste-tag-select"
                        value={tasteTag}
                        onChange={(e) => setTasteTag(e.target.value as RejectionReasonTag)}
                        className="flex-1 h-8 px-2 text-xs border border-slate-300 rounded-md bg-white"
                      >
                        {TASTE_TAGS.map((t) => (
                          <option key={t.value} value={t.value}>
                            {t.label}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() =>
                          void onRejectTaste({
                            canonicalId: selectedNode.canonical_id,
                            name: selectedNode.name,
                            reasonTag: tasteTag,
                            keywords: selectedNode.name
                              .toLowerCase()
                              .split(/[^a-z0-9]+/)
                              .filter((w) => w.length >= 4)
                              .slice(0, 3),
                          })
                        }
                        className="inline-flex items-center gap-1 px-2.5 h-8 text-xs font-medium rounded-md border border-rose-200 bg-white text-rose-700 hover:bg-rose-50 disabled:opacity-50 whitespace-nowrap shrink-0"
                      >
                        <Ban className="w-3.5 h-3.5" />
                        <span>Reject</span>
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <p className="text-xs text-slate-500">Select a capability node to inspect details.</p>
              )}
            </aside>
          </div>
        </>
      )}

      {subView === 'map-elites' && (
        <div className="space-y-3">
          {mapElitesError && (
            <div role="alert" className="px-3 py-2 rounded-md border border-rose-200 bg-rose-50 text-xs text-rose-800">
              {mapElitesError}
            </div>
          )}
          {mapElitesNotice && (
            <div role="status" className="px-3 py-2 rounded-md border border-teal-200 bg-teal-50 text-xs text-teal-900">
              {mapElitesNotice}
            </div>
          )}
          {mapElitesGrid ? (
            <MapElitesGridMatrix
              grid={mapElitesGrid}
              busy={mapElitesBusy}
              onRebuildGrid={handleRebuildMapElites}
              onMutateNiche={handleMutateMapElitesNiche}
            />
          ) : (
            <div className="bg-white border border-slate-200 rounded-lg p-8 text-center text-xs text-slate-500">
              Loading 3D MAP-Elites Quality-Diversity niche grid (Problem Domain × RAM Footprint × Speed)...
            </div>
          )}
        </div>
      )}

      {subView === 'stress' && (
        <BatchCapabilityTestSuite
          activeNodes={activeNodes}
          report={stressReport}
          running={stressRunning}
          retestingNodeId={retestingNodeId}
          error={stressError}
          onDismissError={() => setStressError(null)}
          onRunSuite={handleRunStressSuite}
          onRetestNode={handleRetestSingleNode}
          onJumpToNode={(id) => {
            setSelectedId(id);
            setSubView('d3');
          }}
        />
      )}

      {subView === 'receipts' && (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          {data.receipts.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              No graft receipts recorded yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-500">
                    <th className="py-2.5 px-4 font-medium">Receipt ID</th>
                    <th className="py-2.5 px-3 font-medium">Canonical Capability</th>
                    <th className="py-2.5 px-3 font-medium">Action, Pin &amp; Checks</th>
                    <th className="py-2.5 px-3 font-medium">Status</th>
                    <th className="py-2.5 px-4 font-medium text-right">Rollback</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.receipts.map((rec) => (
                    <tr key={rec.receipt_id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 font-mono text-slate-800 whitespace-nowrap">
                        {rec.receipt_id}
                      </td>
                      <td className="py-3 px-3 font-mono text-slate-700">{rec.canonical_id}</td>
                      <td className="py-3 px-3 text-slate-600">
                        <div>{rec.action}</div>
                        <div className="text-slate-400 font-mono">
                          {(rec.checks_passed || []).join(' · ')}
                        </div>
                        {(rec.pinned_commit_sha || rec.tools_sha256) && (
                          <div className="text-[11px] font-mono text-teal-800 mt-0.5">
                            {rec.pinned_commit_sha ? `commit:${rec.pinned_commit_sha.slice(0, 10)}` : ''}
                            {rec.pinned_commit_sha && rec.tools_sha256 ? ' · ' : ''}
                            {rec.tools_sha256 ? `tools-sha256:${rec.tools_sha256.slice(0, 12)}` : ''}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <span
                          className={`font-semibold ${
                            rec.status === 'rolled_back' || rec.status === 'drift_locked'
                              ? 'text-amber-700'
                              : 'text-emerald-700'
                          }`}
                        >
                          {rec.status}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          disabled={busyAction !== null || rec.status === 'rolled_back'}
                          onClick={() => onRollbackReceipt(rec.receipt_id)}
                          aria-label={`Rollback receipt ${rec.receipt_id}`}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-300 text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>Rollback</span>
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {subView === 'markdown' && (
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-600">
            <FileCode2 className="w-4 h-4 text-slate-400" />
            <span className="font-mono">docs/discovery/TREE.md</span>
          </div>
          <pre className="p-4 bg-slate-50 border border-slate-200 rounded-md text-xs font-mono text-slate-800 overflow-x-auto whitespace-pre-wrap leading-relaxed">
            {data.treeMd}
          </pre>
        </div>
      )}
    </div>
  );
}
