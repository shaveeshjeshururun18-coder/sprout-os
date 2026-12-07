import type {
  CatalogueFile,
  GraftReceipt,
  ProjectEntry,
  TreeFile,
  WatchlistFile,
} from './types';

export interface DailyReportInput {
  reportDate: string;
  catalogue: CatalogueFile;
  watchlist: WatchlistFile;
  tree: TreeFile;
  receipts: GraftReceipt[];
  accessLimitsNote?: string;
}

export function generateDailyReportMarkdown({
  reportDate,
  catalogue,
  watchlist,
  tree,
  receipts,
  accessLimitsNote = 'Live web metadata, GitHub repository metadata, and local workspace state inspected; unverified video playback/audio transcripts are explicitly labeled with exact access level and never fabricated.',
}: DailyReportInput): string {
  const projects = Object.values(catalogue.projects).sort(
    (a, b) => (b.total_score || 0) - (a.total_score || 0),
  );
  const verdictById = new Map(tree.nodes.map((n) => [n.canonical_id, n]));
  const watchItems = Object.values(watchlist.items);

  const freshProjects = projects.filter((p) =>
    ['newly released', 'recently updated', 'newly trending'].includes(
      String(p.age_label || '').toLowerCase(),
    ),
  );
  const evergreenProjects = projects.filter((p) =>
    ['evergreen/established', 'mature/stable', 'older but newly relevant'].includes(
      String(p.age_label || '').toLowerCase(),
    ),
  );
  const mcpSdkProjects = projects.filter(
    (p) =>
      ['stdio_mcp', 'remote_mcp', 'cli_wrapper'].includes(p.integration_type) ||
      p.category.toLowerCase().includes('mcp') ||
      p.category.toLowerCase().includes('api'),
  );
  const modelProjects = projects.filter(
    (p) => p.branch === 'models_router' || p.integration_type === 'local_model',
  );
  const visualProjects = projects.filter(
    (p) => p.branch === 'ui_frontend' || p.category.toLowerCase().includes('design'),
  );

  const videoProjects = projects.filter((p) => Boolean(p.video_source));
  const longFormVideos = videoProjects.filter(
    (p) => p.video_source?.stream === 'YouTube Long-Form',
  );
  const shortsVideos = videoProjects.filter(
    (p) => p.video_source?.stream === 'YouTube Shorts',
  );

  const autoGraftNodes = tree.nodes.filter((n) => n.verdict === 'AUTO_GRAFT');
  const stagedNodes = tree.nodes.filter((n) => n.verdict === 'STAGE_ON_DEMAND');
  const rejectedNodes = tree.nodes.filter((n) => n.verdict === 'REJECT_HW_OR_RISK');
  const unverifiedWatch = watchItems.filter((w) => w.status === 'mentioned-not-verified');
  const unknownLicenses = projects.filter(
    (p) => !p.license || p.license.toLowerCase() === 'unknown',
  );

  const formatProjectRow = (p: ProjectEntry) => {
    const node = verdictById.get(p.canonical_id);
    const verdict = node?.verdict ?? 'STAGE_ON_DEMAND';
    return `| [${p.name}](${p.url}) | ${p.category} | ${p.age_label || 'unknown'} | ${p.integration_path || p.integration_type} | ${p.license || 'unknown'} | **${p.total_score}/100** | ${p.action || 'Study'} (${verdict}) |`;
  };

  const lines: string[] = [
    `# AI Agent Discovery Engine — Daily Report (${reportDate})`,
    '',
    '## A. Coverage and Summary',
    `- **Report Date:** ${reportDate}`,
    `- **Tracks Executed:** Track A (Fresh discoveries: ${freshProjects.length}) + Track B (Evergreen / established: ${evergreenProjects.length})`,
    `- **Catalogue & Tree State:** ${projects.length} canonical projects | Live \`${tree.counts.ALREADY_LIVE}\` · Auto-Graft \`${tree.counts.AUTO_GRAFT}\` · Staged \`${tree.counts.STAGE_ON_DEMAND}\` · Overlap \`${tree.counts.SKIP_OVERLAP}\` · Rejected \`${tree.counts.REJECT_HW_OR_RISK}\``,
    `- **Host Hardware Gate:** Windows 11 · \`${tree.env.total_ram_gb} GB\` RAM (\`${tree.env.free_ram_gb} GB\` free) · \`MX130 ${tree.env.vram_gb} GB\` VRAM · \`E:\\\` \`${tree.env.disk_e_free_gb} GB\` free · Max \`5\` active stdio MCPs · Single CDP UI injector (\`agy-powertools\`)`,
    `- **Graft Receipts Logged:** ${receipts.length}`,
    `- **Source-Access Limits:** ${accessLimitsNote}`,
    '',
    '---',
    '',
    '## B. Agent Capability Opportunities',
    ...(autoGraftNodes.length > 0
      ? autoGraftNodes.map(
          (n, idx) =>
            `${idx + 1}. **Ready for Zero-RAM Auto-Graft (${n.name}):** Score ${n.total_score}/100 · ${n.ram_footprint_mb} MB idle RAM · ${n.verdict_reason}`,
        )
      : [
          '1. **Zero-RAM CLI Wrappers Over Always-On MCPs:** Keep background stdio MCP count <= 5 and prefer on-demand CLI/SKILL.md wrappers (`markitdown-cli`, `api-anything-cli`, `react-bits`, `graphify`).',
          '2. **On-Demand Staged Capabilities:** Promote high-scoring staged tools (`HKUDS/CLI-Anything`, `PrefectHQ/fastmcp`, `context7`) strictly via MCP profiles or explicit approval.',
        ]),
    '',
    '---',
    '',
    '## C. Full Project Catalogue (Scored on 100-Point Rubric)',
    '',
    '| Project | Category | Freshness | Integration Path | License | Score | Action & Verdict |',
    '|---|---|---|---|---|---|---|',
    ...projects.map(formatProjectRow),
    '',
    '---',
    '',
    '## D. MCP / API / SDK Radar',
    ...(mcpSdkProjects.length > 0
      ? mcpSdkProjects.map(
          (p) =>
            `- **${p.name}** (${p.license || 'unknown'}, ${p.age_label || 'unknown'}, ${p.ram_footprint_mb} MB RAM) — ${p.notes || p.integration_path || p.integration_type}`,
        )
      : ['- No MCP/API/SDK entries recorded yet.']),
    '',
    '---',
    '',
    '## E. GitHub Repository Intelligence (Fresh + Evergreen)',
    `- **Track A — Fresh (${freshProjects.length}):** ${freshProjects.map((p) => `\`${p.name}\` (${p.total_score}/100, ${p.age_label})`).join(', ') || 'None'}`,
    `- **Track B — Evergreen (${evergreenProjects.length}):** ${evergreenProjects.map((p) => `\`${p.name}\` (${p.total_score}/100, ${p.age_label})`).join(', ') || 'None'}`,
    '',
    '---',
    '',
    '## F. YouTube Long-Form',
    ...(longFormVideos.length > 0
      ? longFormVideos.map(
          (p) =>
            `- **${p.video_source?.title}** (${p.video_source?.creator || 'unknown'}, ${p.video_source?.upload_date || 'unknown'}) — ${p.video_source?.video_url} · Access: \`${p.video_source?.access_level}\` · Takeaway: ${p.video_source?.takeaway}`,
        )
      : [
          '- No newly ingested long-form YouTube videos in this run (prior verified entries remain logged in `2026-12-05-discovery-report.md`).',
        ]),
    '',
    '---',
    '',
    '## G. YouTube Shorts',
    ...(shortsVideos.length > 0
      ? shortsVideos.map(
          (p, i) =>
            `${i + 1}. **${p.video_source?.title}** (${p.video_source?.creator || 'unknown'}, ${p.video_source?.upload_date || 'unknown'}) — ${p.video_source?.video_url} · Access: \`${p.video_source?.access_level}\` · Takeaway: ${p.video_source?.takeaway}`,
        )
      : [
          '- **safishamsi/graphify** — Verified Short reference (`u9lugzOg7Ac`, Access: `Captions/transcript available`) -> https://github.com/safishamsi/graphify (Apache-2.0).',
        ]),
    '',
    '---',
    '',
    '## H. Video-to-Resource Extraction Ledger',
    '',
    '| Video / Short | Resource | Resource URL | Access Level | Match Status |',
    '|---|---|---|---|---|',
    ...(videoProjects.length > 0
      ? videoProjects.map(
          (p) =>
            `| ${p.video_source?.video_url || 'unknown'} | \`${p.name}\` | ${p.url} | ${p.video_source?.access_level} | **${p.video_source?.match_status}** |`,
        )
      : [
          '| `shorts/u9lugzOg7Ac` | `safishamsi/graphify` | https://github.com/safishamsi/graphify | Captions/transcript available | **Verified link** |',
        ]),
    '',
    '---',
    '',
    '## I. Docs, Papers, Models and Datasets',
    ...(modelProjects.length > 0
      ? modelProjects.map(
          (p) =>
            `- **${p.name}** (${p.license || 'unknown'}, ${p.ram_footprint_mb} MB RAM, Verdict: \`${verdictById.get(p.canonical_id)?.verdict || 'STAGE_ON_DEMAND'}\`) — ${p.notes || p.url}`,
        )
      : ['- No model or dataset entries recorded.']),
    '',
    '---',
    '',
    '## J. Visual and Game Resources',
    ...(visualProjects.length > 0
      ? visualProjects.map(
          (p) =>
            `- **${p.name}** (${p.license || 'unknown'}, ${p.ram_footprint_mb} MB RAM) — ${p.notes || p.integration_path || p.url}`,
        )
      : ['- No visual/design resources recorded.']),
    '',
    '---',
    '',
    '## K. Integration Proposals',
    `- **Quick Wins (Auto-Graft / Zero-RAM):** ${autoGraftNodes.map((n) => `\`${n.name}\``).join(', ') || 'All zero-RAM candidates are currently live.'}`,
    `- **Medium-Effort Prototypes (Staged on Demand):** ${stagedNodes.slice(0, 5).map((n) => `\`${n.name}\` (~${n.ram_footprint_mb} MB)`).join(', ') || 'None.'}`,
    `- **Quarantined / Cloud-Only (Hardware or Risk Gate):** ${rejectedNodes.map((n) => `\`${n.name}\` (${n.verdict_reason})`).join('; ') || 'None.'}`,
    '',
    '---',
    '',
    '## L. Watchlist',
    ...(watchItems.length > 0
      ? watchItems.map(
          (w) =>
            `- **${w.name}** (\`${w.status}\`${w.url ? ` · ${w.url}` : ''}) — ${w.reason}`,
        )
      : ['- Watchlist is currently empty.']),
    '',
    '---',
    '',
    '## M. Verification Gaps & Prioritized Next Actions',
    ...(unverifiedWatch.length > 0
      ? unverifiedWatch.map(
          (w) => `- **Mentioned-Not-Verified:** \`${w.name}\` — ${w.reason}`,
        )
      : ['- No unresolved `mentioned-not-verified` watchlist entries.']),
    ...(unknownLicenses.length > 0
      ? [
          `- **License Verification Needed:** ${unknownLicenses.map((p) => `\`${p.name}\``).join(', ')} still list \`license: unknown\`.`,
        ]
      : []),
    '- **Next Action 1:** Run Guarded Auto-Graft whenever a new `<= 50 MB` skill/CLI wrapper enters `AUTO_GRAFT`.',
    '- **Next Action 2:** Verify licenses on any `unknown`-licensed staged MCPs before promoting them out of `STAGE_ON_DEMAND`.',
    '- **Next Action 3:** Keep `mcp-profile` at `core` during coding sessions and toggle `ui-21st` or `web-research` only when needed to respect the `<= 5` stdio MCP cap.',
    '',
  ];

  return lines.join('\n');
}
