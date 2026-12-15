import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Compass,
  Cpu,
  Dna,
  ExternalLink,
  FlaskConical,
  GitCompare,
  GitMerge,
  Globe,
  Layers,
  RefreshCw,
  Search,
  Shield,
  ShieldAlert,
  ShieldCheck,
  X,
  Zap,
} from 'lucide-react';
import { api, type IntelligenceOverviewResponse } from '../api';
import type {
  GraphNodeKind,
  KnowledgeGraphEdge,
  KnowledgeGraphNode,
} from '../lib/knowledgeGraph';
import type { RepoIntelligenceReport } from '../lib/repoIntelligence';
import { AccelerationSuitePanel } from './AccelerationSuitePanel';
import { AutonomousGenesisPanel } from './AutonomousGenesisPanel';
import { EvolutionBlueprintTab } from './EvolutionBlueprintTab';
import { EvolutionHistoryPanel } from './EvolutionHistoryPanel';
import { FrontierShieldPanel } from './FrontierShieldPanel';
import { IntelligenceUpgradePanel } from './IntelligenceUpgradePanel';
import { OmniMeshPanel } from './OmniMeshPanel';
import { VeritasWorldPanel } from './VeritasWorldPanel';
import { MendelSwarmPanel } from './MendelSwarmPanel';
import { AegisCollectivePanel } from './AegisCollectivePanel';

interface IntelligenceCoreViewProps {
  onRefreshOverview: () => Promise<void>;
}

type SubTab =
  | 'upgrade'
  | 'acceleration'
  | 'frontier'
  | 'genesis'
  | 'mesh'
  | 'veritas'
  | 'mendel'
  | 'aegis'
  | 'evolution'
  | 'blueprint'
  | 'graph'
  | 'lab'
  | 'memory';

const NODE_KIND_COLORS: Record<GraphNodeKind, { fill: string; stroke: string; text: string; label: string }> = {
  repo: { fill: '#0F766E', stroke: '#115E59', text: 'text-teal-800', label: 'GitHub Repo' },
  pdf: { fill: '#BE123C', stroke: '#9F1239', text: 'text-rose-800', label: 'PDF / Paper' },
  doc: { fill: '#4338CA', stroke: '#3730A3', text: 'text-indigo-800', label: 'Official Doc' },
  video: { fill: '#B45309', stroke: '#92400E', text: 'text-amber-800', label: 'Video / Short' },
  branch: { fill: '#0F172A', stroke: '#334155', text: 'text-slate-900', label: 'Branch' },
  tech: { fill: '#0369A1', stroke: '#075985', text: 'text-sky-800', label: 'Technology' },
  creator: { fill: '#64748B', stroke: '#475569', text: 'text-slate-600', label: 'Creator / Org' },
};

const QUICK_LAB_REPOS = [
  'microsoft/markitdown',
  'pocketbase/pocketbase',
  'ggml-org/llama.cpp',
  'unclecode/crawl4ai',
];

export function IntelligenceCoreView({ onRefreshOverview }: IntelligenceCoreViewProps) {
  const [subTab, setSubTab] = useState<SubTab>('upgrade');
  const [intel, setIntel] = useState<IntelligenceOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  // Proposals state
  const [decidingId, setDecidingId] = useState<string | null>(null);

  // Knowledge Graph state
  const [graphQuery, setGraphQuery] = useState('');
  const [graphKind, setGraphKind] = useState<GraphNodeKind | 'all'>('all');
  const [graphNodes, setGraphNodes] = useState<KnowledgeGraphNode[]>([]);
  const [graphEdges, setGraphEdges] = useState<KnowledgeGraphEdge[]>([]);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [queryingGraph, setQueryingGraph] = useState(false);

  // Repo Intelligence & Compatibility Lab state
  const [labInput, setLabInput] = useState('microsoft/markitdown');
  const [labRunning, setLabRunning] = useState(false);
  const [labReport, setLabReport] = useState<RepoIntelligenceReport | null>(null);

  const loadIntelligence = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getIntelligenceOverview();
      setIntel(res);
      setGraphNodes(res.graph.sample.nodes);
      setGraphEdges(res.graph.sample.edges);
      if (res.graph.sample.nodes.length > 0) {
        setSelectedNodeId((prev) => prev ?? res.graph.sample.nodes[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load Sprout-OS 2.0 Intelligence.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadIntelligence();
  }, [loadIntelligence]);

  async function handleQueryGraph(e?: FormEvent, nextKind?: GraphNodeKind | 'all') {
    if (e) e.preventDefault();
    const kindToUse = nextKind ?? graphKind;
    setQueryingGraph(true);
    setError(null);
    try {
      const res = await api.queryKnowledgeGraph({
        query: graphQuery,
        kind: kindToUse,
        limit: 40,
      });
      setGraphNodes(res.nodes);
      setGraphEdges(res.edges);
      setSelectedNodeId(res.nodes[0]?.id ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Knowledge graph query failed.');
    } finally {
      setQueryingGraph(false);
    }
  }

  async function handleRunRepoLab(targetRepo?: string) {
    const repoStr = (targetRepo ?? labInput).trim();
    if (!repoStr) return;
    if (targetRepo) setLabInput(targetRepo);
    setLabRunning(true);
    setError(null);
    setStatusMsg(null);
    try {
      const res = await api.analyzeRepoLab(repoStr);
      setLabReport(res.report);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Repository analysis failed.');
    } finally {
      setLabRunning(false);
    }
  }

  async function handleDecideProposal(
    proposalId: string,
    action: 'approve' | 'dismiss',
    targetCanonicalId?: string,
  ) {
    setDecidingId(proposalId);
    setError(null);
    setStatusMsg(null);
    try {
      const res = await api.decideUpgradeProposal(proposalId, action, targetCanonicalId);
      setIntel(res.intelligence);
      setStatusMsg(
        action === 'approve'
          ? `Applied upgrade proposal (${proposalId}) with immutable rollback receipt.`
          : `Dismissed proposal (${proposalId}).`,
      );
      await onRefreshOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to record proposal decision.');
    } finally {
      setDecidingId(null);
    }
  }

  // Deterministic elliptical SVG layout for the Global Knowledge Graph (zero heavy force libraries!)
  const layout = useMemo(() => {
    const cx = 380;
    const cy = 220;
    const positions = new Map<string, { x: number; y: number; r: number }>();
    const inner = graphNodes.filter((n) => n.kind === 'branch' || n.kind === 'tech').slice(0, 12);
    const outer = graphNodes.filter((n) => !inner.includes(n)).slice(0, 24);

    inner.forEach((node, idx) => {
      const angle = (idx / Math.max(1, inner.length)) * Math.PI * 2 - Math.PI / 2;
      const rx = inner.length <= 1 ? 0 : 122;
      const ry = inner.length <= 1 ? 0 : 86;
      positions.set(node.id, {
        x: cx + Math.cos(angle) * rx,
        y: cy + Math.sin(angle) * ry,
        r: Math.min(13, 7 + Math.floor(node.degree / 4)),
      });
    });

    outer.forEach((node, idx) => {
      const angle = (idx / Math.max(1, outer.length)) * Math.PI * 2 - Math.PI / 2;
      const rx = idx % 2 === 0 ? 280 : 225;
      const ry = idx % 2 === 0 ? 176 : 146;
      positions.set(node.id, {
        x: cx + Math.cos(angle) * rx,
        y: cy + Math.sin(angle) * ry,
        r: Math.min(10, 5 + Math.floor(node.degree / 3)),
      });
    });

    return {
      cx,
      cy,
      positions,
      renderedNodes: [...inner, ...outer],
    };
  }, [graphNodes]);

  const selectedNode = useMemo(
    () => graphNodes.find((n) => n.id === selectedNodeId) ?? null,
    [graphNodes, selectedNodeId],
  );

  const selectedNeighbors = useMemo(() => {
    if (!selectedNode) return [];
    const byId = new Map(graphNodes.map((n) => [n.id, n]));
    return graphEdges
      .filter((e) => e.source === selectedNode.id || e.target === selectedNode.id)
      .map((edge) => {
        const otherId = edge.source === selectedNode.id ? edge.target : edge.source;
        return { edge, neighbor: byId.get(otherId) ?? null };
      })
      .filter((x) => x.neighbor !== null);
  }, [selectedNode, graphNodes, graphEdges]);

  if (loading && !intel) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg p-8 text-center text-xs text-slate-500">
        Building Sprout-OS 2.0 Global Knowledge Graph, Capability Genome &amp; Evolution Engine...
      </div>
    );
  }

  if (!intel) {
    return (
      <div className="bg-white border border-rose-200 rounded-lg p-6 text-xs text-rose-800 space-y-2">
        <div>{error || 'Unable to load Intelligence 2.0.'}</div>
        <button
          type="button"
          onClick={() => void loadIntelligence()}
          className="px-3 py-1.5 rounded-md border border-slate-300 bg-white text-slate-800"
        >
          Retry
        </button>
      </div>
    );
  }

  const pendingProposals = intel.proposals.filter((p) => p.status === 'pending');

  return (
    <div className="space-y-5">
      {/* Top KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-slate-500">Global Knowledge Graph</div>
          <div className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-1">
            {intel.graph.stats.totalNodes} nodes
          </div>
          <div className="text-[11px] text-slate-500 font-mono mt-0.5">
            {intel.graph.stats.totalEdges} edges · {intel.graph.stats.crossLinkedAssets} cross-links
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-slate-500">Technology Evolutions</div>
          <div className="text-xl font-bold font-mono tabular-nums text-teal-800 mt-1">
            {intel.evolutions.length} shifts
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            {intel.graph.stats.supersedesCount} supersedes links tracked
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-slate-500">Autonomous Proposals</div>
          <div className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-1">
            {pendingProposals.length} pending
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            Policy-verified with rollback receipts
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-slate-500">Discovery Memory</div>
          <div className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-1">
            {intel.discoveryMemory.entries.length} learned
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            ROI-ranked queries &amp; source yields
          </div>
        </div>
      </div>

      {/* Sub-tab bar + Refresh */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap items-center gap-1 bg-white border border-slate-200 rounded-lg p-1 text-xs">
          {(
            [
              { id: 'upgrade', label: 'Upgrade Spec', icon: ShieldCheck },
              { id: 'acceleration', label: 'Acceleration (5x)', icon: Zap },
              { id: 'frontier', label: 'Frontier Shield (3.0)', icon: ShieldAlert },
              { id: 'genesis', label: 'Genesis (4.0)', icon: Dna },
              { id: 'mesh', label: 'Omni Mesh (5.0)', icon: Globe },
              { id: 'veritas', label: 'Veritas (6.0)', icon: Compass },
              { id: 'mendel', label: 'Mendel (7.0)', icon: GitMerge },
              { id: 'aegis', label: 'Aegis (8.0)', icon: Shield },
              { id: 'evolution', label: 'Evolution & Proposals', icon: GitCompare },
              { id: 'blueprint', label: 'Blueprint & Lab', icon: ShieldCheck },
              { id: 'graph', label: 'Knowledge Graph', icon: Layers },
              { id: 'lab', label: 'Repo Lab', icon: FlaskConical },
              { id: 'memory', label: 'Memory & Audit', icon: Cpu },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md transition-colors whitespace-nowrap ${
                  subTab === t.id
                    ? 'bg-teal-700 text-white font-medium'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          disabled={loading}
          onClick={() => void loadIntelligence()}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-800 hover:bg-slate-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Recompute Intelligence</span>
        </button>
      </div>

      {error && (
        <div role="alert" className="p-3 bg-rose-50 border border-rose-200 rounded-md text-xs text-rose-800">
          {error}
        </div>
      )}
      {statusMsg && (
        <div role="status" className="p-3 bg-emerald-50 border border-emerald-200 rounded-md text-xs text-emerald-950">
          {statusMsg}
        </div>
      )}

      {/* TAB 1: EVOLUTION, AUTONOMOUS PROPOSALS, HISTORY & CAPABILITY GENOME */}
      {subTab === 'evolution' && (
        <div className="space-y-5">
          {/* Self-Upgrade Governance, Mega Mode Omni-Sweep & Chronological Evolution History */}
          <EvolutionHistoryPanel onRefreshOverview={onRefreshOverview} />

          {/* Autonomous Upgrade Proposals */}
          <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Autonomous Upgrade Proposals
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Prepared automatically from Capability Tree scores, RAM deltas, blind-spot coverage gaps, and commercial license safety. Verified by automated policy guards with immutable rollback receipts.
                </p>
              </div>
              <span className="font-mono text-xs text-slate-600">
                {pendingProposals.length} pending / {intel.proposals.length} total
              </span>
            </div>

            {intel.proposals.length === 0 ? (
              <div className="p-4 border border-slate-200 rounded-md text-xs text-slate-500">
                No pending upgrade proposals right now — all active branches are optimal.
              </div>
            ) : (
              <ul className="divide-y divide-slate-200 border border-slate-200 rounded-md text-xs">
                {intel.proposals.map((prop) => (
                  <li key={prop.id} className="p-3.5 flex flex-col md:flex-row md:items-start justify-between gap-3">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="font-mono text-[11px] font-semibold uppercase text-teal-800">
                          {prop.type.replace(/_/g, ' ')}
                        </span>
                        <span className="text-slate-300" aria-hidden="true">·</span>
                        <a
                          href={prop.targetUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-semibold text-slate-900 hover:text-teal-800 inline-flex items-center gap-1"
                        >
                          <span>{prop.title}</span>
                          <ExternalLink className="w-3 h-3 text-slate-400" />
                        </a>
                      </div>
                      <ul className="list-disc pl-4 text-slate-600 space-y-0.5">
                        {prop.evidence.map((ev, i) => (
                          <li key={i}>{ev}</li>
                        ))}
                      </ul>
                      <div className="text-[11px] text-slate-500">
                        <strong>Rollback:</strong> {prop.rollbackPlan}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {prop.status === 'pending' ? (
                        <>
                          <button
                            type="button"
                            disabled={decidingId === prop.id}
                            onClick={() => void handleDecideProposal(prop.id, 'approve', prop.targetCanonicalId)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>Apply Upgrade</span>
                          </button>
                          <button
                            type="button"
                            disabled={decidingId === prop.id}
                            onClick={() => void handleDecideProposal(prop.id, 'dismiss')}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
                          >
                            <X className="w-3.5 h-3.5" />
                            <span>Dismiss</span>
                          </button>
                        </>
                      ) : (
                        <span className="font-mono text-[11px] font-semibold uppercase text-slate-600">
                          {prop.status}
                        </span>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Technology Evolution Tracker */}
          <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Technology Evolution Tracker</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Detects when a higher-scoring or lower-RAM challenger emerges to replace an active incumbent inside a capability branch.
              </p>
            </div>
            {intel.evolutions.length === 0 ? (
              <div className="p-4 border border-slate-200 rounded-md text-xs text-slate-500">
                No superseding technology shifts detected across currently live branches.
              </div>
            ) : (
              <ul className="divide-y divide-slate-200 border border-slate-200 rounded-md text-xs">
                {intel.evolutions.map((evo) => (
                  <li key={evo.id} className="p-3.5 flex flex-wrap items-center justify-between gap-2">
                    <div className="space-y-0.5 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5 font-medium text-slate-900">
                        <span className="font-mono text-[11px] text-slate-500">[{evo.branch}]</span>
                        <span>{evo.incumbentName}</span>
                        <ArrowRight className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                        <a
                          href={evo.challengerUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-teal-800 hover:underline"
                        >
                          {evo.challengerName}
                        </a>
                      </div>
                      <p className="text-slate-600">{evo.rationale}</p>
                    </div>
                    <div className="font-mono tabular-nums text-[11px] text-slate-700 shrink-0">
                      {evo.scoreDelta >= 0 ? `+${evo.scoreDelta}` : evo.scoreDelta} pts ·{' '}
                      {evo.ramDeltaMb <= 0 ? `${evo.ramDeltaMb}` : `+${evo.ramDeltaMb}`} MB RAM
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Capability Genome Matrix */}
          <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Capability Genome (Top System Contributors)</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Maps every capability’s system role, RAM efficiency, commercial license safety, and graph connectivity across the platform.
              </p>
            </div>
            <div className="overflow-x-auto border border-slate-200 rounded-md">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Capability</th>
                    <th className="px-3 py-2 font-semibold">Branch</th>
                    <th className="px-3 py-2 font-semibold">Genome Role</th>
                    <th className="px-3 py-2 font-semibold text-right">Impact</th>
                    <th className="px-3 py-2 font-semibold text-right">RAM Eff.</th>
                    <th className="px-3 py-2 font-semibold text-right">License Safe</th>
                    <th className="px-3 py-2 font-semibold text-right">Graph Links</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {intel.graph.genome.slice(0, 15).map((g) => (
                    <tr key={g.canonicalId} className="hover:bg-slate-50/60">
                      <td className="px-3 py-2 font-medium text-slate-900">
                        <a href={g.url} target="_blank" rel="noopener noreferrer" className="hover:text-teal-800 hover:underline">
                          {g.name}
                        </a>
                      </td>
                      <td className="px-3 py-2 font-mono text-slate-600">{g.branch}</td>
                      <td className="px-3 py-2 text-teal-800 font-medium">{g.role}</td>
                      <td className="px-3 py-2 font-mono tabular-nums text-right font-semibold text-slate-900">{g.systemImpact}</td>
                      <td className="px-3 py-2 font-mono tabular-nums text-right text-slate-700">{g.ramEfficiency}% ({g.ramMb} MB)</td>
                      <td className="px-3 py-2 font-mono tabular-nums text-right text-slate-700">{g.commercialSafety}%</td>
                      <td className="px-3 py-2 font-mono tabular-nums text-right text-slate-700">{g.connectedAssets}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* TAB 2: GLOBAL KNOWLEDGE GRAPH */}
      {subTab === 'graph' && (
        <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Global Knowledge Graph ({intel.graph.stats.totalNodes} Nodes · {intel.graph.stats.totalEdges} Edges)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Connects GitHub repos, arXiv PDFs, official docs, YouTube videos/Shorts, authors, technologies, and superseding evolution links. Click any node to inspect its neighborhood.
              </p>
            </div>
            <form onSubmit={(e) => void handleQueryGraph(e)} className="flex flex-wrap items-center gap-2">
              <input
                type="search"
                aria-label="Search knowledge graph nodes"
                value={graphQuery}
                onChange={(e) => setGraphQuery(e.target.value)}
                placeholder="Search e.g. mcp, rag, pdf, airllm..."
                className="h-8 w-56 px-2.5 text-xs border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
              <select
                aria-label="Filter graph node kind"
                value={graphKind}
                onChange={(e) => {
                  const k = e.target.value as GraphNodeKind | 'all';
                  setGraphKind(k);
                  void handleQueryGraph(undefined, k);
                }}
                className="h-8 px-2.5 text-xs border border-slate-300 rounded-md bg-white text-slate-800"
              >
                <option value="all">All Node Types</option>
                <option value="repo">GitHub Repos ({intel.graph.stats.byKind.repo})</option>
                <option value="pdf">PDFs &amp; Papers ({intel.graph.stats.byKind.pdf})</option>
                <option value="doc">Official Docs ({intel.graph.stats.byKind.doc})</option>
                <option value="video">YouTube Videos ({intel.graph.stats.byKind.video})</option>
                <option value="branch">Branches ({intel.graph.stats.byKind.branch})</option>
                <option value="tech">Technologies ({intel.graph.stats.byKind.tech})</option>
                <option value="creator">Creators ({intel.graph.stats.byKind.creator})</option>
              </select>
              <button
                type="submit"
                disabled={queryingGraph}
                className="inline-flex items-center gap-1 px-3 h-8 text-xs font-medium rounded-md bg-teal-700 text-white hover:bg-teal-800"
              >
                <Search className="w-3.5 h-3.5" />
                <span>Query</span>
              </button>
            </form>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {/* Interactive SVG Network Map */}
            <div className="lg:col-span-2 border border-slate-200 rounded-md bg-slate-50/50 p-2">
              <svg
                viewBox="0 0 760 440"
                className="w-full h-[380px] select-none"
                role="img"
                aria-label="Interactive Sprout-OS Global Knowledge Graph"
              >
                {/* Edges */}
                {graphEdges.map((edge) => {
                  const p1 = layout.positions.get(edge.source);
                  const p2 = layout.positions.get(edge.target);
                  if (!p1 || !p2) return null;
                  const isHighlighted =
                    selectedNodeId === edge.source || selectedNodeId === edge.target;
                  const stroke =
                    edge.relation === 'supersedes'
                      ? '#BE123C'
                      : edge.relation === 'implements' || edge.relation === 'covers_repo'
                        ? '#0F766E'
                        : '#CBD5E1';
                  return (
                    <line
                      key={edge.id}
                      x1={p1.x}
                      y1={p1.y}
                      x2={p2.x}
                      y2={p2.y}
                      stroke={stroke}
                      strokeWidth={isHighlighted ? 2 : 1}
                      strokeOpacity={isHighlighted ? 0.9 : 0.45}
                    />
                  );
                })}

                {/* Nodes */}
                {layout.renderedNodes.map((node) => {
                  const pos = layout.positions.get(node.id);
                  if (!pos) return null;
                  const style = NODE_KIND_COLORS[node.kind];
                  const isSelected = node.id === selectedNodeId;
                  return (
                    <g
                      key={node.id}
                      onClick={() => setSelectedNodeId(node.id)}
                      className="cursor-pointer"
                    >
                      <circle
                        cx={pos.x}
                        cy={pos.y}
                        r={isSelected ? pos.r + 3 : pos.r}
                        fill={style.fill}
                        stroke={isSelected ? '#0F172A' : '#FFFFFF'}
                        strokeWidth={isSelected ? 2.5 : 1.5}
                      />
                      <text
                        x={pos.x}
                        y={pos.y + pos.r + 11}
                        textAnchor="middle"
                        fontSize="9"
                        fill={isSelected ? '#0F172A' : '#475569'}
                        fontWeight={isSelected ? 700 : 500}
                      >
                        {node.label.length > 18 ? `${node.label.slice(0, 17)}…` : node.label}
                      </text>
                    </g>
                  );
                })}
              </svg>
              {/* Legend */}
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-2 pt-1 text-[11px] text-slate-600 border-t border-slate-200">
                {(Object.keys(NODE_KIND_COLORS) as GraphNodeKind[]).map((k) => (
                  <span key={k} className="inline-flex items-center gap-1">
                    <span
                      className="inline-block w-2.5 h-2.5 rounded-full"
                      style={{ backgroundColor: NODE_KIND_COLORS[k].fill }}
                    />
                    <span>{NODE_KIND_COLORS[k].label}</span>
                  </span>
                ))}
              </div>
            </div>

            {/* Node Neighborhood Inspector */}
            <div className="border border-slate-200 rounded-md p-3.5 space-y-3 text-xs">
              <div className="font-semibold text-slate-900 border-b border-slate-100 pb-2">
                Node Neighborhood Inspector
              </div>
              {selectedNode ? (
                <div className="space-y-3">
                  <div>
                    <div className={`font-mono text-[11px] font-semibold uppercase ${NODE_KIND_COLORS[selectedNode.kind].text}`}>
                      {NODE_KIND_COLORS[selectedNode.kind].label}
                    </div>
                    <div className="text-sm font-semibold text-slate-900 mt-0.5 break-words">
                      {selectedNode.url ? (
                        <a
                          href={selectedNode.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="hover:text-teal-800 inline-flex items-center gap-1"
                        >
                          <span>{selectedNode.label}</span>
                          <ExternalLink className="w-3.5 h-3.5 shrink-0 text-slate-400" />
                        </a>
                      ) : (
                        selectedNode.label
                      )}
                    </div>
                    <div className="font-mono text-[11px] text-slate-500 mt-1">
                      Degree: {selectedNode.degree}
                      {selectedNode.score !== undefined ? ` · Score ${selectedNode.score}` : ''}
                      {selectedNode.ramMb !== undefined ? ` · ${selectedNode.ramMb} MB` : ''}
                      {selectedNode.license ? ` · ${selectedNode.license}` : ''}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="font-semibold text-slate-800">
                      Connected Relationships ({selectedNeighbors.length})
                    </div>
                    {selectedNeighbors.length === 0 ? (
                      <p className="text-slate-500">No visible edges in current filtered slice.</p>
                    ) : (
                      <ul className="divide-y divide-slate-100 max-h-64 overflow-y-auto border border-slate-200 rounded">
                        {selectedNeighbors.slice(0, 15).map(({ edge, neighbor }) => (
                          <li key={edge.id} className="px-2.5 py-1.5 flex items-center justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => neighbor && setSelectedNodeId(neighbor.id)}
                              className="text-left min-w-0 flex-1 hover:text-teal-800"
                            >
                              <div className="font-mono text-[10px] text-slate-500">{edge.relation}</div>
                              <div className="font-medium text-slate-900 truncate">{neighbor?.label}</div>
                            </button>
                            <span className="font-mono text-[10px] text-slate-500 shrink-0">
                              {neighbor?.kind}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              ) : (
                <p className="text-slate-500">Click any node in the graph to inspect its relationships.</p>
              )}
            </div>
          </div>
        </section>
      )}

      {/* TAB 3: DEEP REPOSITORY INTELLIGENCE & COMPATIBILITY LABORATORY */}
      {subTab === 'lab' && (
        <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <FlaskConical className="w-4 h-4 text-teal-700 shrink-0" />
              <span>Deep Repository Intelligence &amp; Compatibility Laboratory</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Reads actual repository file trees, <code className="font-mono">package.json</code> / <code className="font-mono">pyproject.toml</code> / <code className="font-mono">requirements.txt</code>, and <code className="font-mono">README.md</code> via SQLite-cached GitHub API to verify architecture, heavy ML traps, commercial safety, and 7.88 GB RAM / 2 GB MX130 compatibility.
            </p>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleRunRepoLab();
            }}
            className="flex flex-col sm:flex-row gap-2"
          >
            <label htmlFor="repo-lab-input" className="sr-only">
              GitHub repository to analyze deeply
            </label>
            <input
              id="repo-lab-input"
              type="text"
              value={labInput}
              onChange={(e) => setLabInput(e.target.value)}
              placeholder="owner/repo or https://github.com/owner/repo"
              className="flex-1 h-9 px-3 text-xs font-mono border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
            <button
              type="submit"
              disabled={labRunning || !labInput.trim()}
              className="inline-flex items-center justify-center gap-1.5 px-4 h-9 text-xs font-medium rounded-md bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <FlaskConical className={`w-3.5 h-3.5 ${labRunning ? 'animate-spin' : ''}`} />
              <span>{labRunning ? 'Analyzing Repo Tree...' : 'Run Deep Lab Audit'}</span>
            </button>
          </form>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-slate-500">Quick-test pillars:</span>
            {QUICK_LAB_REPOS.map((slug) => (
              <button
                key={slug}
                type="button"
                disabled={labRunning}
                onClick={() => void handleRunRepoLab(slug)}
                className="font-mono text-[11px] px-2.5 py-1 rounded border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
              >
                {slug}
              </button>
            ))}
          </div>

          {labReport && (
            <div className="border border-slate-200 rounded-lg p-4 space-y-4 bg-slate-50/40 text-xs">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <a
                    href={labReport.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-sm font-bold text-slate-900 hover:text-teal-800 inline-flex items-center gap-1"
                  >
                    <span>{labReport.fullName}</span>
                    <ExternalLink className="w-3.5 h-3.5 text-slate-400" />
                  </a>
                  <div className="font-mono text-[11px] text-slate-600 mt-0.5">
                    {labReport.archetype} · {labReport.stars.toLocaleString()}★ · {labReport.license} · Pushed {labReport.lastPushedAt} ({labReport.daysSincePush}d ago)
                  </div>
                </div>
                <div
                  className={`px-3 py-1.5 rounded-md font-mono font-semibold text-xs border ${
                    labReport.hostEnvelope.verdict === 'COMPATIBLE'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : labReport.hostEnvelope.verdict === 'CONDITIONAL'
                        ? 'bg-amber-50 border-amber-200 text-amber-900'
                        : 'bg-rose-50 border-rose-200 text-rose-900'
                  }`}
                >
                  {labReport.hostEnvelope.verdict} · Overall {labReport.scores.overall}/100
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="bg-white border border-slate-200 rounded p-2.5">
                  <div className="text-[11px] text-slate-500">Architecture</div>
                  <div className="font-mono font-semibold text-slate-900 mt-0.5">{labReport.scores.architecture}/100</div>
                </div>
                <div className="bg-white border border-slate-200 rounded p-2.5">
                  <div className="text-[11px] text-slate-500">Maintenance</div>
                  <div className="font-mono font-semibold text-slate-900 mt-0.5">{labReport.scores.maintenance}/100</div>
                </div>
                <div className="bg-white border border-slate-200 rounded p-2.5">
                  <div className="text-[11px] text-slate-500">Safety</div>
                  <div className="font-mono font-semibold text-slate-900 mt-0.5">{labReport.scores.safety}/100</div>
                </div>
                <div className="bg-white border border-slate-200 rounded p-2.5">
                  <div className="text-[11px] text-slate-500">Host Footprint</div>
                  <div className="font-mono font-semibold text-slate-900 mt-0.5">
                    ~{labReport.estimatedRamMb} MB · {labReport.estimatedVramGb.toFixed(1)} GB VRAM
                  </div>
                </div>
              </div>

              <div className="p-3 bg-white border border-slate-200 rounded space-y-1.5">
                <div className="font-semibold text-slate-900">Compatibility Laboratory Verdict</div>
                <p className="text-slate-700">{labReport.hostEnvelope.summary}</p>
                <div className="font-mono text-[11px] text-slate-600 pt-1">
                  <strong>Safe Verification Command:</strong> <code>{labReport.safeVerifyCommand}</code>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="bg-white border border-slate-200 rounded p-3 space-y-1">
                  <div className="font-semibold text-slate-900">Architecture Highlights</div>
                  <ul className="list-disc pl-4 text-slate-600 space-y-0.5">
                    {labReport.highlights.map((h, i) => (
                      <li key={i}>{h}</li>
                    ))}
                  </ul>
                </div>
                <div className="bg-white border border-slate-200 rounded p-3 space-y-1">
                  <div className="font-semibold text-slate-900">Dependencies &amp; Risk Audit</div>
                  {labReport.heavyDependencies.length === 0 && labReport.riskFlags.length === 0 ? (
                    <div className="text-emerald-800 flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      <span>Zero heavy GPU/ML traps or security flags detected ({labReport.dependencyCount} parsed deps).</span>
                    </div>
                  ) : (
                    <ul className="space-y-1">
                      {labReport.heavyDependencies.map((d, i) => (
                        <li key={`h-${i}`} className="text-amber-900 flex items-center gap-1.5">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          <span>Heavy dependency: {d}</span>
                        </li>
                      ))}
                      {labReport.riskFlags.map((r, i) => (
                        <li key={`r-${i}`} className="text-rose-800 flex items-center gap-1.5">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          <span>{r}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </div>
          )}
        </section>
      )}

      {/* TAB 4: DISCOVERY MEMORY & SYSTEM SELF-AUDIT */}
      {subTab === 'memory' && (
        <div className="space-y-5">
          <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Discovery Memory (Learned Search ROI)</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Tracks every discovery query, pack, and channel run to learn which sources produce real high-signal GitHub repos, PDFs, and tutorials.
              </p>
            </div>
            {intel.discoveryMemory.entries.length === 0 ? (
              <div className="p-4 border border-slate-200 rounded-md text-xs text-slate-500">
                No discovery memory runs recorded yet — run any Autopilot tick, Historical Vault harvest, or Daily Sync to start learning.
              </div>
            ) : (
              <div className="overflow-x-auto border border-slate-200 rounded-md">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <tr>
                      <th className="px-3 py-2 font-semibold">Search / Source</th>
                      <th className="px-3 py-2 font-semibold">Channel</th>
                      <th className="px-3 py-2 font-semibold text-right">Runs</th>
                      <th className="px-3 py-2 font-semibold text-right">Repos</th>
                      <th className="px-3 py-2 font-semibold text-right">PDFs/Docs</th>
                      <th className="px-3 py-2 font-semibold text-right">Videos</th>
                      <th className="px-3 py-2 font-semibold text-right">Learned ROI</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {intel.discoveryMemory.entries.slice(0, 15).map((entry) => (
                      <tr key={entry.key}>
                        <td className="px-3 py-2 font-medium text-slate-900">{entry.query}</td>
                        <td className="px-3 py-2 font-mono text-slate-600">{entry.source}</td>
                        <td className="px-3 py-2 font-mono tabular-nums text-right">{entry.runs}</td>
                        <td className="px-3 py-2 font-mono tabular-nums text-right">{entry.reposCaptured}</td>
                        <td className="px-3 py-2 font-mono tabular-nums text-right">{entry.pdfsOrDocsCaptured}</td>
                        <td className="px-3 py-2 font-mono tabular-nums text-right">{entry.videosCaptured}</td>
                        <td className="px-3 py-2 font-mono tabular-nums text-right font-semibold text-teal-800">
                          {entry.efficiencyScore}/100
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-teal-700 shrink-0" />
                <span>Live Sprout-OS 2.0 Codebase Self-Audit</span>
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Real-time verification of every 2.0 architecture pillar backed by live files, caches, and runtime state (zero UI mockups).
              </p>
            </div>
            <ul className="divide-y divide-slate-200 border border-slate-200 rounded-md text-xs">
              {intel.systemAudit.map((row) => (
                <li key={row.pillar} className="p-3.5 flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-0.5 min-w-0 flex-1">
                    <div className="font-semibold text-slate-900">{row.pillar}</div>
                    <div className="text-slate-600">{row.evidence}</div>
                  </div>
                  <span className="font-mono text-[11px] font-semibold uppercase text-emerald-800 shrink-0">
                    {row.status}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        </div>
      )}

      {/* TAB 5: MASTER EVOLUTION BLUEPRINT, 32-REPO REGISTER & VERIFICATION LAB */}
      {subTab === 'blueprint' && <EvolutionBlueprintTab />}

      {/* TAB 6: WORLD-CLASS INTELLIGENCE UPGRADE (SPEC §§4–15) */}
      {subTab === 'upgrade' && <IntelligenceUpgradePanel />}

      {/* TAB 7: 5-STEP EFFICIENCY & AUTONOMY ACCELERATION SUITE */}
      {subTab === 'acceleration' && <AccelerationSuitePanel />}

      {/* TAB 8: INTELLIGENCE 3.0 FRONTIER SHIELD, MEMORY & TOKEN FOLDER */}
      {subTab === 'frontier' && <FrontierShieldPanel />}

      {/* TAB 9: INTELLIGENCE 4.0 AUTONOMOUS GENESIS (SELF-EVOLVING OS) */}
      {subTab === 'genesis' && <AutonomousGenesisPanel />}

      {/* TAB 10: SPROUT-OS 5.0 UNIVERSAL META-INTELLIGENCE MESH */}
      {subTab === 'mesh' && <OmniMeshPanel />}

      {/* TAB 11: SPROUT-OS 6.0 VERITAS & WORLD-MODEL ENGINE */}
      {subTab === 'veritas' && <VeritasWorldPanel />}

      {/* TAB 12: SPROUT-OS 7.0 MENDEL & SWARM CONTINUUM */}
      {subTab === 'mendel' && <MendelSwarmPanel />}

      {/* TAB 13: SPROUT-OS 8.0 AEGIS & TEMPORAL COLLECTIVE */}
      {subTab === 'aegis' && <AegisCollectivePanel />}
    </div>
  );
}
