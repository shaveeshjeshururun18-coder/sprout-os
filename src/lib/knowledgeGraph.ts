import type { CatalogueFile, TreeFile, TreeNode } from './types';
import type { KnowledgeVaultStore } from './historicalVault';
import type { YoutubeChannelsStore } from './youtubeChannels';

export type GraphNodeKind =
  | 'repo'
  | 'pdf'
  | 'doc'
  | 'video'
  | 'creator'
  | 'branch'
  | 'tech';

export type GraphEdgeRelation =
  | 'belongs_to_branch'
  | 'authored_by'
  | 'implements'
  | 'uses_tech'
  | 'supersedes'
  | 'covers_repo';

export type GenomeRole =
  | 'Core Pillar'
  | 'Zero-RAM Multiplier'
  | 'Evolution Upgrade'
  | 'Staged Specialist'
  | 'Watchlist Frontier'
  | 'Redundant / Blocked';

export interface KnowledgeGraphNode {
  id: string;
  kind: GraphNodeKind;
  label: string;
  url?: string;
  branch?: string;
  score?: number;
  ramMb?: number;
  license?: string;
  era?: string;
  verdict?: string;
  degree: number;
}

export interface KnowledgeGraphEdge {
  id: string;
  source: string;
  target: string;
  relation: GraphEdgeRelation;
  weight: number;
  note?: string;
}

export interface CapabilityGenomeEntry {
  canonicalId: string;
  name: string;
  url: string;
  branch: string;
  verdict: string;
  score: number;
  ramMb: number;
  license: string;
  role: GenomeRole;
  ramEfficiency: number;       // 0-100
  commercialSafety: number;    // 0-100
  systemImpact: number;        // 0-100
  connectedAssets: number;     // linked PDFs, docs, videos, shared tech
}

export interface GlobalKnowledgeGraph {
  generatedAt: string;
  stats: {
    totalNodes: number;
    totalEdges: number;
    byKind: Record<GraphNodeKind, number>;
    supersedesCount: number;
    crossLinkedAssets: number;
  };
  nodes: KnowledgeGraphNode[];
  edges: KnowledgeGraphEdge[];
  genome: CapabilityGenomeEntry[];
}

const KNOWN_TECH_KEYWORDS = [
  'mcp',
  'rag',
  'llm',
  'agent',
  'gguf',
  'ollama',
  'sqlite',
  'playwright',
  'pdf',
  'scraping',
  'workflow',
  'youtube',
  'lora',
  'quantization',
  'reasoning',
  'browser',
  'voice',
  'vector',
  'docker',
  'python',
  'typescript',
  'rust',
] as const;

function extractTechTags(text: string): string[] {
  const lower = text.toLowerCase();
  const hits: string[] = [];
  for (const kw of KNOWN_TECH_KEYWORDS) {
    if (lower.includes(kw)) hits.push(kw);
  }
  return hits.slice(0, 5);
}

function scoreCommercialSafety(license: string): number {
  const l = (license || '').toLowerCase();
  if (/\b(mit|apache|bsd|isc|unlicense|0bsd|cc0|public domain)\b/.test(l)) return 100;
  if (/\b(mpl|cc-by|lgpl)\b/.test(l)) return 80;
  if (/\b(gpl|agpl|fair-code|sustainable|bsl)\b/.test(l)) return 55;
  return 35;
}

function classifyGenomeRole(node: TreeNode): GenomeRole {
  if (node.verdict === 'ALREADY_LIVE') {
    return node.ram_footprint_mb === 0 ? 'Zero-RAM Multiplier' : 'Core Pillar';
  }
  if (node.verdict === 'REPLACE_CANDIDATE' || node.verdict === 'AUTO_GRAFT') {
    return 'Evolution Upgrade';
  }
  if (node.verdict === 'STAGE_ON_DEMAND') {
    return 'Staged Specialist';
  }
  if (node.verdict === 'SKIP_OVERLAP' || node.verdict === 'REJECT_HW_OR_RISK') {
    return 'Redundant / Blocked';
  }
  return 'Watchlist Frontier';
}

export function buildGlobalKnowledgeGraph(input: {
  catalogue: CatalogueFile;
  tree: TreeFile;
  vault: KnowledgeVaultStore;
  youtube: YoutubeChannelsStore;
  nowIso?: string;
}): GlobalKnowledgeGraph {
  const generatedAt = input.nowIso ?? new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const nodeMap = new Map<string, KnowledgeGraphNode>();
  const edgeMap = new Map<string, KnowledgeGraphEdge>();

  const ensureNode = (node: Omit<KnowledgeGraphNode, 'degree'>) => {
    const existing = nodeMap.get(node.id);
    if (!existing) {
      nodeMap.set(node.id, { ...node, degree: 0 });
    } else {
      nodeMap.set(node.id, {
        ...existing,
        url: existing.url || node.url,
        score: Math.max(existing.score ?? 0, node.score ?? 0) || existing.score,
        verdict: existing.verdict || node.verdict,
      });
    }
  };

  const addEdge = (source: string, target: string, relation: GraphEdgeRelation, weight = 1, note?: string) => {
    if (!source || !target || source === target) return;
    const id = `${source}|${relation}|${target}`;
    if (edgeMap.has(id)) return;
    edgeMap.set(id, { id, source, target, relation, weight, note });
  };

  const treeByCanon = new Map<string, TreeNode>();
  for (const tn of input.tree.nodes) {
    treeByCanon.set(tn.canonical_id.toLowerCase(), tn);
  }

  // 1. Add all Catalogue repos + Branches + Authors + Tech tags
  const reposByBranch = new Map<string, TreeNode[]>();
  for (const proj of Object.values(input.catalogue.projects)) {
    const canon = proj.canonical_id.toLowerCase();
    const tn = treeByCanon.get(canon);
    const repoNodeId = `repo:${canon}`;
    const branchId = `branch:${(proj.branch || 'general').toLowerCase()}`;

    ensureNode({
      id: repoNodeId,
      kind: 'repo',
      label: proj.name,
      url: proj.url,
      branch: proj.branch,
      score: tn?.total_score ?? proj.total_score,
      ramMb: proj.ram_footprint_mb,
      license: proj.license,
      verdict: tn?.verdict,
    });
    ensureNode({
      id: branchId,
      kind: 'branch',
      label: proj.branch || 'general',
    });
    addEdge(repoNodeId, branchId, 'belongs_to_branch', 2);

    const ghMatch = proj.url.match(/github\.com\/([^/]+)\//i);
    if (ghMatch?.[1]) {
      const creatorId = `creator:${ghMatch[1].toLowerCase()}`;
      ensureNode({
        id: creatorId,
        kind: 'creator',
        label: ghMatch[1],
        url: `https://github.com/${ghMatch[1]}`,
      });
      addEdge(repoNodeId, creatorId, 'authored_by', 1);
    }

    for (const tech of extractTechTags(`${proj.name} ${proj.branch} ${proj.notes || ''}`)) {
      const techId = `tech:${tech}`;
      ensureNode({ id: techId, kind: 'tech', label: tech });
      addEdge(repoNodeId, techId, 'uses_tech', 1);
    }

    if (tn) {
      const list = reposByBranch.get(tn.branch) ?? [];
      list.push(tn);
      reposByBranch.set(tn.branch, list);
    }
  }

  // 2. Add Vault PDFs, Docs, and Evergreen Videos + link `implements` edges to GitHub repos
  let crossLinkedAssets = 0;
  for (const item of input.vault.items) {
    if (item.format === 'github' || item.format === 'awesome_list') continue;
    const kind: GraphNodeKind =
      item.format === 'pdf'
        ? 'pdf'
        : item.format === 'doc'
          ? 'doc'
          : 'video';
    const assetNodeId = `${kind}:${item.canonicalUrl.toLowerCase()}`;
    ensureNode({
      id: assetNodeId,
      kind,
      label: (item.title || '').trim().slice(0, 90) || item.canonicalUrl.slice(0, 60),
      url: item.pdfUrl || item.url,
      score: item.usabilityScore,
      license: item.license,
      era: item.era,
    });

    if (item.authorOrOrg) {
      const creatorKey = item.authorOrOrg.split(',')[0].trim().toLowerCase().slice(0, 40);
      if (creatorKey) {
        const creatorId = `creator:${creatorKey}`;
        ensureNode({ id: creatorId, kind: 'creator', label: item.authorOrOrg.split(',')[0].trim() });
        addEdge(assetNodeId, creatorId, 'authored_by', 1);
      }
    }

    for (const tech of extractTechTags(`${item.title} ${item.summary} ${item.tags.join(' ')}`)) {
      const techId = `tech:${tech}`;
      ensureNode({ id: techId, kind: 'tech', label: tech });
      addEdge(assetNodeId, techId, 'uses_tech', 1);
    }

    for (const r of item.linkedGithubRepos) {
      const repoCanon = `github.com/${r.owner.toLowerCase()}/${r.repo.toLowerCase()}`;
      const repoNodeId = `repo:${repoCanon}`;
      ensureNode({
        id: repoNodeId,
        kind: 'repo',
        label: `${r.owner}/${r.repo}`,
        url: r.url,
      });
      addEdge(
        assetNodeId,
        repoNodeId,
        kind === 'video' ? 'covers_repo' : 'implements',
        3,
        `${item.title.slice(0, 48)} → ${r.owner}/${r.repo}`,
      );
      crossLinkedAssets += 1;
    }
  }

  // 3. Link archived YouTube videos & Shorts directly to extracted repos and creator channels
  for (const vid of input.youtube.recentVideos) {
    const vidNodeId = `video:${vid.videoId}`;
    ensureNode({
      id: vidNodeId,
      kind: 'video',
      label: (vid.title || '').trim().slice(0, 90) || `YouTube (${vid.videoId})`,
      url: vid.videoUrl,
      score: vid.qualityScore,
    });
    if (vid.channelName) {
      const creatorId = `creator:${vid.channelName.toLowerCase()}`;
      ensureNode({ id: creatorId, kind: 'creator', label: vid.channelName });
      addEdge(vidNodeId, creatorId, 'authored_by', 1);
    }
    for (const r of vid.extractedRepos) {
      const repoNodeId = `repo:github.com/${r.owner.toLowerCase()}/${r.repo.toLowerCase()}`;
      ensureNode({ id: repoNodeId, kind: 'repo', label: `${r.owner}/${r.repo}`, url: r.url });
      addEdge(vidNodeId, repoNodeId, 'covers_repo', 3);
      crossLinkedAssets += 1;
    }
  }

  // 4. Technology Evolution edges (`supersedes`): stronger / lighter candidate over older/heavier tool in same branch
  let supersedesCount = 0;
  for (const [branch, members] of reposByBranch.entries()) {
    const sorted = [...members]
      .filter((m) => m.verdict !== 'REJECT_HW_OR_RISK')
      .sort((a, b) => b.total_score - a.total_score);
    if (sorted.length < 2) continue;
    const leader = sorted[0];
    for (const trailing of sorted.slice(1, 4)) {
      const scoreDelta = leader.total_score - trailing.total_score;
      const ramSavings = trailing.ram_footprint_mb - leader.ram_footprint_mb;
      if (scoreDelta >= 6 || (scoreDelta >= 0 && ramSavings >= 80)) {
        addEdge(
          `repo:${leader.canonical_id.toLowerCase()}`,
          `repo:${trailing.canonical_id.toLowerCase()}`,
          'supersedes',
          3,
          `+${scoreDelta} pts${ramSavings > 0 ? `, -${ramSavings} MB RAM` : ''} in ${branch}`,
        );
        supersedesCount += 1;
      }
    }
  }

  // Compute node degrees
  for (const edge of edgeMap.values()) {
    const src = nodeMap.get(edge.source);
    const tgt = nodeMap.get(edge.target);
    if (src) src.degree += 1;
    if (tgt) tgt.degree += 1;
  }

  // 5. Compute Capability Genome vector for every evaluated TreeNode
  const genome: CapabilityGenomeEntry[] = input.tree.nodes
    .map((tn) => {
      const repoId = `repo:${tn.canonical_id.toLowerCase()}`;
      const connectedAssets = nodeMap.get(repoId)?.degree ?? 0;
      const ramEfficiency =
        tn.ram_footprint_mb === 0
          ? 100
          : tn.ram_footprint_mb <= 60
            ? 88
            : tn.ram_footprint_mb <= 140
              ? 72
              : tn.ram_footprint_mb <= 400
                ? 48
                : 20;
      const commercialSafety = scoreCommercialSafety(tn.license);
      const role = classifyGenomeRole(tn);
      const systemImpact = Math.min(
        100,
        Math.round(tn.total_score * 0.55 + ramEfficiency * 0.25 + Math.min(20, connectedAssets * 3)),
      );
      return {
        canonicalId: tn.canonical_id,
        name: tn.name,
        url: tn.url,
        branch: tn.branch,
        verdict: tn.verdict,
        score: tn.total_score,
        ramMb: tn.ram_footprint_mb,
        license: tn.license,
        role,
        ramEfficiency,
        commercialSafety,
        systemImpact,
        connectedAssets,
      };
    })
    .sort((a, b) => b.systemImpact - a.systemImpact);

  const byKind: Record<GraphNodeKind, number> = {
    repo: 0,
    pdf: 0,
    doc: 0,
    video: 0,
    creator: 0,
    branch: 0,
    tech: 0,
  };
  for (const n of nodeMap.values()) {
    byKind[n.kind] += 1;
  }

  const nodes = [...nodeMap.values()].sort((a, b) => b.degree - a.degree);
  const edges = [...edgeMap.values()];

  return {
    generatedAt,
    stats: {
      totalNodes: nodes.length,
      totalEdges: edges.length,
      byKind,
      supersedesCount,
      crossLinkedAssets,
    },
    nodes,
    edges,
    genome,
  };
}

export function queryKnowledgeGraph(
  graph: GlobalKnowledgeGraph,
  opts: { query?: string; kind?: GraphNodeKind | 'all'; limit?: number } = {},
): {
  nodes: KnowledgeGraphNode[];
  edges: KnowledgeGraphEdge[];
} {
  const q = (opts.query || '').trim().toLowerCase();
  const kind = opts.kind || 'all';
  const limit = Math.max(5, Math.min(80, opts.limit ?? 36));

  const matched = graph.nodes.filter((n) => {
    if (kind !== 'all' && n.kind !== kind) return false;
    if (!q) return true;
    return `${n.label} ${n.branch || ''} ${n.license || ''} ${n.id}`.toLowerCase().includes(q);
  });

  const selected = matched.slice(0, limit);
  const selectedIds = new Set(selected.map((n) => n.id));

  // Pull direct 1-hop neighbors if query narrowed down to few nodes so graph stays rich & connected
  if (q && selected.length <= 12) {
    for (const edge of graph.edges) {
      if (selected.length >= limit) break;
      if (selectedIds.has(edge.source) && !selectedIds.has(edge.target)) {
        const neighbor = graph.nodes.find((n) => n.id === edge.target);
        if (neighbor) {
          selected.push(neighbor);
          selectedIds.add(neighbor.id);
        }
      } else if (selectedIds.has(edge.target) && !selectedIds.has(edge.source)) {
        const neighbor = graph.nodes.find((n) => n.id === edge.source);
        if (neighbor) {
          selected.push(neighbor);
          selectedIds.add(neighbor.id);
        }
      }
    }
  }

  const edges = graph.edges.filter((e) => selectedIds.has(e.source) && selectedIds.has(e.target));
  return { nodes: selected, edges };
}
