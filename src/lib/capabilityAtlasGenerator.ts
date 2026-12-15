/**
 * Sprout-OS 8.0 — Zero-Dependency Static Capability Atlas Generator ($0 GitHub Pages)
 *
 * Compiles live MAP-Elites champions, in-toto / SLSA v1 provenance envelopes,
 * Graphiti bi-temporal knowledge edges, and federated .well-known discovery cards
 * (mcp-server-card.json + agent.json) into a self-contained static site with SHA-256 manifest.
 */
import { createHash } from 'node:crypto';
import {
  buildSproutA2aAgentCard,
  type A2aAgentCardDocument,
  type AegisCollectiveState,
} from './aegisCollectiveEngine.ts';
import type { MapElitesCell } from './omniMeshEngine.ts';

export interface FederatedMcpCardLike {
  schema_version: string;
  name: string;
  description: string;
  endpoint: string;
  wellKnownPath: string;
  transport: string;
  security?: Record<string, unknown>;
  metaTools?: string[];
  eliteCount?: number;
  updatedAt?: string;
}

export interface CapabilityAtlasInput {
  baseUrl: string;
  generatedAt?: string;
  treeNodeCount: number;
  mapElites: MapElitesCell[];
  aegisState: AegisCollectiveState;
  mcpCard: FederatedMcpCardLike;
}

export interface CapabilityAtlasArtifactFile {
  relativePath: string;
  content: string;
  bytes: number;
  sha256: string;
}

export interface CapabilityAtlasBundle {
  generatedAt: string;
  baseUrl: string;
  stats: {
    treeNodeCount: number;
    mapElitesCount: number;
    slsaEnvelopesCount: number;
    temporalActiveCount: number;
    temporalSupersededCount: number;
    wasiComponentsCount: number;
  };
  files: CapabilityAtlasArtifactFile[];
  manifest: {
    schema_version: 1;
    generatedAt: string;
    baseUrl: string;
    zeroExternalCdn: true;
    zeroHumanApprovalGate: true;
    stats: CapabilityAtlasBundle['stats'];
    files: Array<{ path: string; bytes: number; sha256: string }>;
  };
}

export function escapeAtlasHtml(raw: unknown): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function normalizeBaseUrl(raw: string): string {
  const trimmed = String(raw || '').trim().replace(/\/+$/, '');
  if (/^https?:\/\/[a-zA-Z0-9._:/-]+$/.test(trimmed)) {
    return trimmed;
  }
  return 'https://shaveeshjeshururun18-coder.github.io/sprout-os';
}

export function generateCapabilityAtlasBundle(input: CapabilityAtlasInput): CapabilityAtlasBundle {
  const generatedAt = input.generatedAt ?? new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const baseUrl = normalizeBaseUrl(input.baseUrl);

  const agentCard: A2aAgentCardDocument = buildSproutA2aAgentCard(baseUrl);
  const publicMcpCard: FederatedMcpCardLike = {
    ...input.mcpCard,
    schema_version: input.mcpCard.schema_version || '2026-07-28',
    name: input.mcpCard.name || 'sprout-os-omni-mesh',
    description:
      input.mcpCard.description ||
      'Universal Meta-Intelligence Mesh & Verified Capability Registry (8 GB RAM safe)',
    endpoint: `${baseUrl}/mcp`,
    wellKnownPath: '/.well-known/mcp-server-card.json',
    transport: input.mcpCard.transport || 'stdio+streamable-http',
    eliteCount: input.mapElites.length || input.mcpCard.eliteCount || 0,
    updatedAt: generatedAt,
  };

  const activeTemporal = input.aegisState.temporalEdges.filter((e) => e.invalidatedAt === null);
  const supersededTemporal = input.aegisState.temporalEdges.filter((e) => e.invalidatedAt !== null);

  const stats = {
    treeNodeCount: Math.max(0, Math.round(input.treeNodeCount)),
    mapElitesCount: input.mapElites.length,
    slsaEnvelopesCount: input.aegisState.provenanceEnvelopes.length,
    temporalActiveCount: activeTemporal.length,
    temporalSupersededCount: supersededTemporal.length,
    wasiComponentsCount: input.aegisState.wasiComponents.length,
  };

  const topElites = [...input.mapElites]
    .sort((a, b) => b.fitnessScore - a.fitnessScore || a.nicheKey.localeCompare(b.nicheKey))
    .slice(0, 18);

  const eliteRowsHtml =
    topElites.length === 0
      ? '<tr><td colspan="5" class="muted">No MAP-Elites cells populated yet.</td></tr>'
      : topElites
          .map(
            (cell) => `<tr>
            <td class="mono">${escapeAtlasHtml(cell.domain)}</td>
            <td class="strong">${escapeAtlasHtml(cell.championName)}</td>
            <td class="mono">${escapeAtlasHtml(cell.ramTier)} (${cell.ramMb !== null ? `${escapeAtlasHtml(cell.ramMb)} MB` : 'unprofiled'})</td>
            <td class="mono">${escapeAtlasHtml(cell.speedTier)}</td>
            <td class="mono right">${escapeAtlasHtml(cell.fitnessScore)}/100</td>
          </tr>`,
          )
          .join('\n');

  const slsaRowsHtml =
    input.aegisState.provenanceEnvelopes.length === 0
      ? '<tr><td colspan="5" class="muted">No SLSA provenance envelopes recorded yet.</td></tr>'
      : input.aegisState.provenanceEnvelopes
          .slice(0, 12)
          .map((env) => {
            const meta = env.predicate.runDetails.metadata;
            const subj = env.subject[0];
            return `<tr>
            <td class="mono teal">${escapeAtlasHtml(env.envelopeId)}</td>
            <td class="mono strong">${escapeAtlasHtml(subj?.name ?? 'unknown')}</td>
            <td class="mono">${escapeAtlasHtml(env.predicate.runDetails.builder.slsaLevel)} · ${escapeAtlasHtml(meta.sproutVerificationTier)}</td>
            <td class="mono right">${escapeAtlasHtml(meta.testsPassed)}/${escapeAtlasHtml(meta.testsTotal)} · ${escapeAtlasHtml(meta.maxRamMbMeasured)} MB</td>
            <td class="mono muted">${escapeAtlasHtml(env.envelopeDigestSha256.slice(0, 16))}…</td>
          </tr>`;
          })
          .join('\n');

  const temporalRowsHtml = input.aegisState.temporalEdges
    .slice(0, 14)
    .map((edge) => {
      const statusLabel = edge.invalidatedAt ? 'SUPERSEDED' : 'CURRENT_TRUTH';
      const statusClass = edge.invalidatedAt ? 'amber' : 'emerald';
      return `<tr>
        <td class="mono ${statusClass}">${statusLabel}</td>
        <td class="mono">${escapeAtlasHtml(edge.subject)} · ${escapeAtlasHtml(edge.predicate)}</td>
        <td>${escapeAtlasHtml(edge.objectValue)}</td>
        <td class="mono muted">${escapeAtlasHtml(edge.eventTime)}</td>
        <td class="mono muted">${escapeAtlasHtml(edge.invalidatedAt ?? '—')}</td>
      </tr>`;
    })
    .join('\n');

  const generations = [
    ['Core 1.0 / 2.0', 'Capability Tree, Knowledge Graph, 7-Factor Evidence Scorer, CycloneDX 1.5 SBOM, SHA-256 Audit Chain'],
    ['Acceleration 5x', 'Lazy Meta-Tools, >4 KB SQLite FTS5 + BM25 Redaction, OpenAlex/arXiv Enricher, --network=none RAM Profiler'],
    ['Frontier Shield 3.0', 'Tool-Poisoning & SHA-256 Rug-Pull Pinning, Slopsquat Blocker, Missing-Diagonal Memory, Byte-Locked KV Prefix'],
    ['Genesis 4.0', 'CDSE 4-Part Differentiated Skill Evolution, SkillFoundry Gap Synthesis, Contextual Bandit Routing, Metabolic Pruning'],
    ['Omni Mesh 5.0', 'GH Archive Firehose + Starsift Bot Filter + SWHID Dedup, Inside-Video Compiler, 3D MAP-Elites + DGM, Federated MCP Card'],
    ['Veritas 6.0', 'WorldEvolver Foresight, Neurosymbolic PDDL/MCTS, Faithful Anti-Reward-Hacking Tiers, Native Wasm Micro-Isolates'],
    ['Mendel 7.0', 'Cross-Lineage Mendel Hybridization + Bradley-Terry Top-2 Judge, ActiveSaddler Failure-Bandit, Cross-CLI Blackboard'],
    ['Aegis 8.0', 'Graphiti Bi-Temporal Memory (<3 MB), <1 ms in-toto/SLSA v1 Gate, A2A /.well-known/agent.json, PRM Compute Router, WASI WIT'],
  ];

  const genCardsHtml = generations
    .map(
      ([title, desc]) =>
        `<div class="gen-item"><div class="gen-title">${escapeAtlasHtml(title)}</div><div class="gen-desc">${escapeAtlasHtml(desc)}</div></div>`,
    )
    .join('\n');

  const indexHtml = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Sprout-OS 8.0 — Public Capability Atlas</title>
  <meta name="description" content="Zero-cost static Sprout-OS 8.0 Capability Atlas publishing 3D MAP-Elites champions, in-toto/SLSA v1 skill provenance, Graphiti bi-temporal knowledge memory, and federated .well-known MCP & A2A cards." />
  <style>
    :root { --bg:#f8fafc; --card:#ffffff; --border:#e2e8f0; --ink:#0f172a; --muted:#475569; --teal:#0f766e; --emerald:#065f46; --amber:#92400e; }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: var(--bg); color: var(--ink); line-height: 1.5; }
    .wrap { max-width: 1180px; margin: 0 auto; padding: 28px 20px 56px; }
    header { background: var(--card); border: 1px solid var(--border); border-radius: 10px; padding: 22px 24px; margin-bottom: 18px; }
    h1 { margin: 0 0 6px; font-size: 22px; font-weight: 700; letter-spacing: -0.01em; }
    h2 { margin: 0 0 10px; font-size: 15px; font-weight: 600; }
    p { margin: 0; font-size: 13px; color: var(--muted); }
    .meta-row { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 14px; font-size: 12px; }
    .link-btn { display: inline-block; padding: 7px 12px; border-radius: 6px; border: 1px solid #cbd5e1; background: #fff; color: var(--ink); text-decoration: none; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; }
    .link-btn.primary { background: var(--teal); border-color: var(--teal); color: #fff; }
    .kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 12px; margin-bottom: 18px; }
    .kpi { background: var(--card); border: 1px solid var(--border); border-radius: 8px; padding: 14px 16px; }
    .kpi-label { font-size: 12px; color: var(--muted); }
    .kpi-val { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 20px; font-weight: 700; margin-top: 4px; font-variant-numeric: tabular-nums; }
    section { background: var(--card); border: 1px solid var(--border); border-radius: 10px; padding: 18px 20px; margin-bottom: 18px; }
    .gen-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 10px; margin-top: 10px; }
    .gen-item { border: 1px solid var(--border); border-radius: 6px; padding: 10px 12px; background: #f8fafc; }
    .gen-title { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; font-weight: 700; color: var(--teal); }
    .gen-desc { font-size: 12px; color: var(--muted); margin-top: 4px; }
    .table-wrap { overflow-x: auto; border: 1px solid var(--border); border-radius: 6px; margin-top: 10px; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; text-align: left; }
    th { background: #f8fafc; color: var(--muted); font-weight: 600; padding: 8px 10px; border-bottom: 1px solid var(--border); white-space: nowrap; }
    td { padding: 8px 10px; border-bottom: 1px solid var(--border); vertical-align: top; }
    tr:last-child td { border-bottom: none; }
    .mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-variant-numeric: tabular-nums; }
    .strong { font-weight: 600; }
    .muted { color: var(--muted); }
    .teal { color: var(--teal); font-weight: 600; }
    .emerald { color: var(--emerald); font-weight: 600; }
    .amber { color: var(--amber); font-weight: 600; }
    .right { text-align: right; white-space: nowrap; }
    footer { font-size: 12px; color: var(--muted); text-align: center; margin-top: 24px; }
  </style>
</head>
<body>
  <div class="wrap">
    <header>
      <h1>Sprout-OS 8.0 — Public Capability Atlas (Aegis &amp; Temporal Collective)</h1>
      <p>Static $0 GitHub Pages publication of Sprout-OS&rsquo;s 8-generation capability mesh, 3D MAP-Elites niche champions, signed in-toto / SLSA v1 skill provenance envelopes, Graphiti bi-temporal knowledge graph, and open MCP / A2A discovery cards. Zero external CDNs · Zero manual approval gates · 8 GB RAM / 2 GB MX130 safe.</p>
      <div class="meta-row">
        <a class="link-btn primary" href=".well-known/agent.json">/.well-known/agent.json (A2A v0.2.6)</a>
        <a class="link-btn" href=".well-known/mcp-server-card.json">/.well-known/mcp-server-card.json (MCP 2026-07-28)</a>
        <a class="link-btn" href="atlas-manifest.json">atlas-manifest.json (SHA-256)</a>
      </div>
    </header>

    <div class="kpis">
      <div class="kpi"><div class="kpi-label">Capability Tree Nodes</div><div class="kpi-val">${escapeAtlasHtml(stats.treeNodeCount)}</div></div>
      <div class="kpi"><div class="kpi-label">3D MAP-Elites Champions</div><div class="kpi-val">${escapeAtlasHtml(stats.mapElitesCount)}</div></div>
      <div class="kpi"><div class="kpi-label">in-toto / SLSA v1 Envelopes</div><div class="kpi-val">${escapeAtlasHtml(stats.slsaEnvelopesCount)}</div></div>
      <div class="kpi"><div class="kpi-label">Bi-Temporal Graph Edges</div><div class="kpi-val">${escapeAtlasHtml(stats.temporalActiveCount)} current · ${escapeAtlasHtml(stats.temporalSupersededCount)} aged</div></div>
    </div>

    <section>
      <h2>8-Generation Autonomous Stack</h2>
      <p>Compiled from Core 1.0/2.0 through Aegis 8.0 with zero added npm dependencies and 0 MB extra idle laptop RAM.</p>
      <div class="gen-grid">${genCardsHtml}</div>
    </section>

    <section>
      <h2>3D MAP-Elites Quality-Diversity Niche Champions (Domain × RAM × Speed)</h2>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Domain</th><th>Champion</th><th>RAM Niche</th><th>Speed Tier</th><th class="right">Fitness</th></tr></thead>
          <tbody>${eliteRowsHtml}</tbody>
        </table>
      </div>
    </section>

    <section>
      <h2>Cryptographic in-toto / SLSA v1 Skill Provenance Envelopes</h2>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Envelope ID</th><th>Subject Skill</th><th>SLSA &amp; Tier</th><th class="right">Gate &amp; RAM</th><th>Canonical Digest</th></tr></thead>
          <tbody>${slsaRowsHtml}</tbody>
        </table>
      </div>
    </section>

    <section>
      <h2>Graphiti Bi-Temporal Knowledge Graph (Current Truth &amp; Non-Destructive History)</h2>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Status</th><th>Subject · Predicate</th><th>Fact Value</th><th>Valid From</th><th>Invalidated At</th></tr></thead>
          <tbody>${temporalRowsHtml}</tbody>
        </table>
      </div>
    </section>

    <footer>
      Published autonomously by Sprout-OS 8.0 · Generated ${escapeAtlasHtml(generatedAt)} · Origin ${escapeAtlasHtml(baseUrl)}
    </footer>
  </div>
</body>
</html>
`;

  const agentCardJson = JSON.stringify(agentCard, null, 2) + '\n';
  const mcpCardJson = JSON.stringify(publicMcpCard, null, 2) + '\n';

  const coreFiles: CapabilityAtlasArtifactFile[] = [
    {
      relativePath: 'index.html',
      content: indexHtml,
      bytes: Buffer.byteLength(indexHtml, 'utf8'),
      sha256: sha256Hex(indexHtml),
    },
    {
      relativePath: '.well-known/agent.json',
      content: agentCardJson,
      bytes: Buffer.byteLength(agentCardJson, 'utf8'),
      sha256: sha256Hex(agentCardJson),
    },
    {
      relativePath: '.well-known/mcp-server-card.json',
      content: mcpCardJson,
      bytes: Buffer.byteLength(mcpCardJson, 'utf8'),
      sha256: sha256Hex(mcpCardJson),
    },
  ];

  const manifest = {
    schema_version: 1 as const,
    generatedAt,
    baseUrl,
    zeroExternalCdn: true as const,
    zeroHumanApprovalGate: true as const,
    stats,
    files: coreFiles.map((f) => ({
      path: f.relativePath,
      bytes: f.bytes,
      sha256: f.sha256,
    })),
  };

  const manifestJson = JSON.stringify(manifest, null, 2) + '\n';
  const allFiles: CapabilityAtlasArtifactFile[] = [
    ...coreFiles,
    {
      relativePath: 'atlas-manifest.json',
      content: manifestJson,
      bytes: Buffer.byteLength(manifestJson, 'utf8'),
      sha256: sha256Hex(manifestJson),
    },
  ];

  return {
    generatedAt,
    baseUrl,
    stats,
    files: allFiles,
    manifest,
  };
}
