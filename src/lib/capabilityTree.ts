import { assessCandidateApiKeyPolicy } from './apiKeyHygiene';
import { canonicalKey } from './discoveryStore';
import { lintSkillProgressiveDisclosure, scanInjectionAndSupplyChain } from './securityScanner';
import type {
  CapabilityEnv,
  CatalogueFile,
  McpServerConfig,
  ProjectEntry,
  TreeFile,
  TreeNode,
  Verdict,
  WorkspaceRuntimeState,
} from './types';

export const MAX_ACTIVE_STDIO_MCPS = 5;

export const MCP_PROFILES: Record<string, string[]> = {
  'zero-key': ['git', 'context7'],
  core: ['github', 'git', 'firecrawl', '21st'],
  'ui-21st': ['github', 'git', 'firecrawl', '21st', 'context7'],
  'web-research': ['github', 'git', 'firecrawl', '21st', 'web-search', 'api-anything'],
  'swarm-ruflo': ['github', 'git', 'firecrawl', '21st', 'ruflo', 'memory', 'sequential-thinking'],
};

export const SAFE_AUTO_TYPES = new Set(['skill', 'skill_md', 'cli_wrapper', 'remote_mcp', 'router_backend']);

export const SAFE_LICENSES = new Set([
  'mit',
  'apache-2.0',
  'bsd-3-clause',
  'bsd-2-clause',
  'isc',
  'unlicense',
  'local',
]);

export const VERDICT_ORDER: Verdict[] = [
  'ALREADY_LIVE',
  'REPLACE_CANDIDATE',
  'AUTO_GRAFT',
  'STAGE_ON_DEMAND',
  'SKIP_OVERLAP',
  'REJECT_HW_OR_RISK',
];

const BLOCKED_SKILL_EXTS = new Set(['.exe', '.dll', '.bat', '.cmd', '.ps1', '.vbs', '.msi']);
const SAFE_SLUG_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;

export function safeSlug(slug: string): string {
  const cleaned = slug
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (!cleaned || !SAFE_SLUG_RE.test(cleaned)) {
    throw new Error(`Invalid capability slug: ${JSON.stringify(slug)}`);
  }
  return cleaned;
}

export function validateSkillPayload(
  skillMd: string,
  extraFilenames: string[] = [],
): string[] {
  const errors: string[] = [];

  for (const filename of extraFilenames) {
    if (filename.includes('..') || filename.startsWith('/') || filename.startsWith('\\')) {
      errors.push(`Path escapes root: ${filename}`);
      continue;
    }
    const dotIdx = filename.lastIndexOf('.');
    const ext = dotIdx >= 0 ? filename.slice(dotIdx).toLowerCase() : '';
    if (BLOCKED_SKILL_EXTS.has(ext)) {
      errors.push(`Disallowed binary/script file: ${filename}`);
    }
  }

  if (!skillMd || !skillMd.trim()) {
    errors.push('Missing SKILL.md');
    return errors;
  }

  const fmMatch = skillMd.match(/^\s*---\r?\n([\s\S]*?)\r?\n---/);
  if (!fmMatch) {
    errors.push('SKILL.md missing valid YAML frontmatter block');
  } else {
    const block = fmMatch[1];
    if (!/^name\s*:\s*\S+/m.test(block)) {
      errors.push("SKILL.md frontmatter missing 'name'");
    }
    if (!/^description\s*:\s*\S+/m.test(block)) {
      errors.push("SKILL.md frontmatter missing 'description'");
    }
  }

  const securityFindings = scanInjectionAndSupplyChain(skillMd, 'SKILL.md');
  for (const finding of securityFindings) {
    if (finding.severity === 'block') {
      errors.push(finding.message);
    }
  }

  return errors;
}

export function isAlreadyLive(entry: ProjectEntry, env: CapabilityEnv): boolean {
  if (entry.status_live === true) return true;
  const pluginId = String(entry.plugin_id ?? '').trim().toLowerCase();
  const skillSlug = String(entry.skill_slug ?? '').trim().toLowerCase();
  const mcpName = String(entry.mcp_name ?? '').trim().toLowerCase();
  const port = entry.live_port;
  const pathHint = String(entry.local_path ?? '').trim();

  if (pluginId && env.installed_plugins.has(pluginId)) return true;
  if (skillSlug && env.installed_skills.has(skillSlug)) return true;
  if (mcpName && env.active_mcps.has(mcpName)) return true;
  if (
    typeof port === 'number' &&
    env.live_ports.has(port) &&
    entry.integration_type !== 'router_backend'
  ) {
    return true;
  }
  if (pathHint && entry.require_live_path && env.existing_paths?.has(pathHint.toLowerCase())) {
    return true;
  }
  return false;
}

function findOverlappedLiveEntry(
  overlapTarget: string,
  catalogProjects?: Record<string, ProjectEntry>,
): { id: string; name: string; score: number; ramMb: number } {
  const keyLower = overlapTarget.trim().toLowerCase();
  if (catalogProjects) {
    for (const [cid, p] of Object.entries(catalogProjects)) {
      const candidates = [
        cid.toLowerCase(),
        (p.plugin_id || '').toLowerCase(),
        (p.skill_slug || '').toLowerCase(),
        (p.mcp_name || '').toLowerCase(),
        (p.name || '').toLowerCase(),
      ];
      if (candidates.includes(keyLower)) {
        return {
          id: cid,
          name: p.name || overlapTarget,
          score: Math.trunc(Number(p.total_score || 78)),
          ramMb: Math.trunc(Number(p.ram_footprint_mb || 0)),
        };
      }
    }
  }
  // Baseline known local MCP / plugin heuristics when not explicitly listed in catalogue.json
  const inferredRamMb =
    keyLower.includes('mcp') || ['github', 'git', 'firecrawl', 'context7', 'ruflo'].includes(keyLower)
      ? 90
      : 20;
  return {
    id: overlapTarget,
    name: overlapTarget,
    score: 78,
    ramMb: inferredRamMb,
  };
}

export function judgeCandidate(
  entry: ProjectEntry,
  env: CapabilityEnv,
  catalogProjects?: Record<string, ProjectEntry>,
): TreeNode {
  const cid = String(entry.canonical_id || canonicalKey(entry.url || entry.name || 'unknown'));
  const name = String(entry.name || cid);
  const branch = String(entry.branch || 'general');
  const itype = String(entry.integration_type || 'unknown').toLowerCase();
  const ramMb = Math.trunc(Number(entry.ram_footprint_mb || 0));
  const ramMinGb = Number(entry.ram_min_gb || 0);
  const score = Math.trunc(Number(entry.total_score || 0));
  const lic = String(entry.license || 'unknown').trim().toLowerCase();

  const apiKeyAssessment = assessCandidateApiKeyPolicy(entry);

  const build = (
    verdict: Verdict,
    reason: string,
    hint = '',
    extra: Partial<TreeNode> = {},
  ): TreeNode => ({
    canonical_id: cid,
    name,
    url: entry.url || '',
    branch,
    integration_type: itype,
    ram_footprint_mb: ramMb,
    total_score: score,
    license: entry.license || 'unknown',
    verdict,
    verdict_reason: reason,
    action_hint: hint,
    graft: entry.graft ?? null,
    api_key_policy: apiKeyAssessment.policy,
    api_key_reason: apiKeyAssessment.reason,
    api_key_env: apiKeyAssessment.keyEnvHint,
    zero_key_alternative: apiKeyAssessment.zeroKeyAlternative,
    ...extra,
  });

  if (isAlreadyLive(entry, env)) {
    return build(
      'ALREADY_LIVE',
      'Already active in local plugins, skills, MCPs, or loopback ports.',
      'Active',
    );
  }

  if (entry.saas_only === true) {
    return build(
      'REJECT_HW_OR_RISK',
      'Commercial/hosted SaaS without usable local repo.',
      'Skip SaaS',
    );
  }

  if (entry.risk_flag === true) {
    return build(
      'REJECT_HW_OR_RISK',
      String(entry.risk_reason || 'Security or credential hygiene risk.'),
      'Quarantine',
    );
  }

  if (entry.graft?.skill_md) {
    const skillErrors = validateSkillPayload(entry.graft.skill_md);
    if (skillErrors.length > 0) {
      return build(
        'REJECT_HW_OR_RISK',
        `Security scan blocked skill graft: ${skillErrors[0]}`,
        'Quarantine',
      );
    }
  }

  if (entry.notes) {
    const noteFindings = scanInjectionAndSupplyChain(entry.notes, 'Candidate notes');
    if (noteFindings.some((f) => f.severity === 'block')) {
      return build(
        'REJECT_HW_OR_RISK',
        noteFindings[0].message,
        'Quarantine',
      );
    }
  }

  if (itype === 'local_model' && (ramMinGb > Math.max(env.total_ram_gb - 2.0, 4.5) || ramMb > 5500)) {
    const reqGb = ramMinGb || Number((ramMb / 1024).toFixed(1));
    return build(
      'REJECT_HW_OR_RISK',
      `Requires ~${reqGb} GB RAM; exceeds safe headroom on ${env.total_ram_gb} GB host.`,
      'Route to cloud swarm instead',
    );
  }

  if (ramMinGb > env.total_ram_gb) {
    return build(
      'REJECT_HW_OR_RISK',
      `Requires ${ramMinGb} GB RAM > ${env.total_ram_gb} GB host.`,
      'Incompatible',
    );
  }

  if (itype === 'desktop_app') {
    return build(
      'REJECT_HW_OR_RISK',
      'Heavy standalone desktop runtime competes with IDE RAM.',
      'Run in cloud box if needed',
    );
  }

  const zeroOrLowRamReady =
    SAFE_AUTO_TYPES.has(itype) &&
    ramMb <= 50 &&
    score >= 80 &&
    (SAFE_LICENSES.has(lic) ||
      itype === 'remote_mcp' ||
      itype === 'router_backend' ||
      itype === 'cli_wrapper');

  const overlapTarget =
    String(entry.overlaps_plugin ?? '').trim() || String(entry.overlaps_tool ?? '').trim();

  if (overlapTarget) {
    const existing = findOverlappedLiveEntry(overlapTarget, catalogProjects);
    const replacesScore = entry.replaces_score ?? existing.score;
    const replacesRamMb = entry.replaces_ram_mb ?? existing.ramMb;
    const scoreUpgrade = score >= replacesScore + 10;
    const ramUpgrade = ramMb === 0 && replacesRamMb > 0 && score >= replacesScore - 2;

    if (zeroOrLowRamReady && (scoreUpgrade || ramUpgrade || entry.replaces_id)) {
      const reason = ramUpgrade && !scoreUpgrade
        ? `Zero-RAM (${ramMb} MB vs ${replacesRamMb} MB) parity replacement for '${existing.name}'.`
        : `Scores ${score} vs ${replacesScore} (+${score - replacesScore} pts) replacing '${existing.name}'.`;
      return build('REPLACE_CANDIDATE', reason, 'Swap & backup receipt', {
        replaces_id: entry.replaces_id ?? existing.id,
        replaces_name: entry.replaces_name ?? existing.name,
        replaces_score: replacesScore,
        replaces_ram_mb: replacesRamMb,
      });
    }

    const overlapPluginLower = String(entry.overlaps_plugin ?? '').trim().toLowerCase();
    if (overlapPluginLower && env.installed_plugins.has(overlapPluginLower)) {
      return build(
        'SKIP_OVERLAP',
        `Conflicts with active plugin '${overlapPluginLower}'.`,
        'Skip duplicate UI/runtime',
      );
    }

    return build(
      'SKIP_OVERLAP',
      `Redundant with existing tool '${entry.overlaps_tool || overlapTarget}'.`,
      'Reuse existing stack',
    );
  }

  const securityFlagWarn = (entry.security_flags ?? []).find((f) =>
    /bundled_executable_scripts|legacy_oauth_dcr_or_unverified_iss/i.test(f),
  );
  const skillLintWarn = entry.graft?.skill_md
    ? lintSkillProgressiveDisclosure(entry.graft.skill_md, entry.graft.extra_files ?? [])
    : null;

  if (zeroOrLowRamReady && (securityFlagWarn || skillLintWarn?.shouldDowngradeToStaged)) {
    const reasonText =
      securityFlagWarn ||
      skillLintWarn?.warnings[0] ||
      'Requires STAGE_ON_DEMAND review due to bundled scripts or token budget.';
    return build('STAGE_ON_DEMAND', reasonText, `Review & approve: ${cid}`);
  }

  if (itype === 'stdio_mcp') {
    return build(
      'STAGE_ON_DEMAND',
      `Stdio MCP quarantined (~${ramMb} MB RAM) — never auto-run from GitHub/YouTube; requires offline static scan, secret-free sandbox, and human diff approval.`,
      `Quarantine & review diff: ${cid}`,
    );
  }

  if (apiKeyAssessment.policy === 'unnecessary_key') {
    return build(
      'STAGE_ON_DEMAND',
      `Unnecessary API key detected: ${apiKeyAssessment.reason}${
        apiKeyAssessment.zeroKeyAlternative ? ` Alternative: ${apiKeyAssessment.zeroKeyAlternative}` : ''
      }`,
      'Prefer zero-key alternative',
    );
  }

  if (zeroOrLowRamReady && entry.quarantine_verified === true && entry.human_approved_diff === true) {
    return build(
      'AUTO_GRAFT',
      'Quarantine static scan passed and human diff approved (zero/low RAM, permissive license).',
      'Apply approved diff',
    );
  }

  if (zeroOrLowRamReady) {
    return build(
      'STAGE_ON_DEMAND',
      'Auto-graft disabled — quarantined for offline never-execute scan and human diff review before installation.',
      `Inspect diff & approve: ${cid}`,
    );
  }

  return build(
    'STAGE_ON_DEMAND',
    `Usable (${itype}, ~${ramMb} MB RAM) — quarantined & staged to protect ${env.total_ram_gb} GB RAM until human diff approval.`,
    `Approve on demand: ${cid}`,
  );
}

export function evaluateCatalogueInMemory(
  catalogue: CatalogueFile,
  env: CapabilityEnv,
  timestampIso = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
): TreeFile {
  const counts: Record<Verdict, number> = {
    ALREADY_LIVE: 0,
    REPLACE_CANDIDATE: 0,
    AUTO_GRAFT: 0,
    STAGE_ON_DEMAND: 0,
    SKIP_OVERLAP: 0,
    REJECT_HW_OR_RISK: 0,
  };

  const nodes: TreeNode[] = Object.entries(catalogue.projects).map(([cid, rawEntry]) => {
    const entry: ProjectEntry = {
      ...rawEntry,
      canonical_id: rawEntry.canonical_id || cid,
    };
    const judged = judgeCandidate(entry, env, catalogue.projects);
    counts[judged.verdict] = (counts[judged.verdict] || 0) + 1;
    return judged;
  });

  nodes.sort((a, b) => {
    const vDiff = VERDICT_ORDER.indexOf(a.verdict) - VERDICT_ORDER.indexOf(b.verdict);
    if (vDiff !== 0) return vDiff;
    const sDiff = (b.total_score || 0) - (a.total_score || 0);
    if (sDiff !== 0) return sDiff;
    return a.name.toLowerCase().localeCompare(b.name.toLowerCase());
  });

  return {
    schema_version: 1,
    updated_at: timestampIso,
    env: {
      total_ram_gb: env.total_ram_gb,
      free_ram_gb: env.free_ram_gb,
      vram_gb: env.vram_gb,
      disk_e_free_gb: env.disk_e_free_gb,
      active_mcps_count: env.active_mcps.size,
      installed_plugins_count: env.installed_plugins.size,
      installed_skills_count: env.installed_skills.size,
    },
    counts,
    nodes,
  };
}

export function renderTreeMd(tree: TreeFile): string {
  const { env, counts } = tree;
  const lines: string[] = [
    '# Antigravity + Mega Agent — Self-Growing Capability Tree',
    '',
    `- **Updated:** \`${tree.updated_at}\``,
    `- **Host Budget:** \`${env.total_ram_gb} GB\` RAM (\`${env.free_ram_gb} GB\` free) | \`MX130 ${env.vram_gb} GB\` VRAM | \`E:\` \`${env.disk_e_free_gb} GB\` free`,
    `- **Counts:** Live \`${counts.ALREADY_LIVE}\` | Swap \`${counts.REPLACE_CANDIDATE ?? 0}\` | Auto-Graft \`${counts.AUTO_GRAFT}\` | Staged \`${counts.STAGE_ON_DEMAND}\` | Overlap \`${counts.SKIP_OVERLAP}\` | Rejected \`${counts.REJECT_HW_OR_RISK}\``,
    '',
  ];

  const grouped: Record<Verdict, TreeNode[]> = {
    ALREADY_LIVE: [],
    REPLACE_CANDIDATE: [],
    AUTO_GRAFT: [],
    STAGE_ON_DEMAND: [],
    SKIP_OVERLAP: [],
    REJECT_HW_OR_RISK: [],
  };

  for (const node of tree.nodes) {
    grouped[node.verdict]?.push(node);
  }

  const titles: Record<Verdict, string> = {
    ALREADY_LIVE: '## ALREADY_LIVE (Running Today)',
    REPLACE_CANDIDATE: '## REPLACE_CANDIDATE (Upgrade-Swap Eligible)',
    AUTO_GRAFT: '## AUTO_GRAFT (Zero-Bloat Auto-Integration Ready)',
    STAGE_ON_DEMAND: '## STAGE_ON_DEMAND (Usable — Toggle On Demand)',
    SKIP_OVERLAP: '## SKIP_OVERLAP (Covered by Existing Tooling)',
    REJECT_HW_OR_RISK: '## REJECT_HW_OR_RISK (Exceeds Hardware / Security Gate)',
  };

  for (const verdict of VERDICT_ORDER) {
    lines.push(titles[verdict]);
    const items = grouped[verdict];
    if (!items.length) {
      lines.push('- *(none)*');
    } else {
      for (const item of items) {
        lines.push(
          `- **${item.name}** (\`${item.branch}\` · \`${item.integration_type}\` · \`${item.ram_footprint_mb} MB\`) — ${item.verdict_reason}`,
        );
      }
    }
    lines.push('');
  }

  return `${lines.join('\n').trimEnd()}\n`;
}

export interface McpProfileSwitchResult {
  profile: string;
  nextActive: Record<string, McpServerConfig>;
  nextDisabled: Record<string, McpServerConfig>;
  stdioCount: number;
  activeNames: string[];
  missingFromConfig: string[];
}

export function computeMcpProfileSwitch(
  profileName: string,
  active: Record<string, McpServerConfig>,
  disabled: Record<string, McpServerConfig>,
): McpProfileSwitchResult {
  if (!(profileName in MCP_PROFILES)) {
    throw new Error(
      `Unknown MCP profile ${JSON.stringify(profileName)}; expected one of ${Object.keys(MCP_PROFILES).sort().join(', ')}`,
    );
  }

  const desired = new Set(MCP_PROFILES[profileName]);
  const pool: Record<string, McpServerConfig> = { ...disabled, ...active };

  const nextActive: Record<string, McpServerConfig> = {};
  const nextDisabled: Record<string, McpServerConfig> = {};

  for (const [name, cfg] of Object.entries(pool)) {
    if (desired.has(name)) {
      nextActive[name] = cfg;
    } else {
      nextDisabled[name] = cfg;
    }
  }

  const stdioActive = Object.entries(nextActive).filter(([, cfg]) => cfg.type === 'stdio');
  if (stdioActive.length > MAX_ACTIVE_STDIO_MCPS) {
    throw new Error(
      `Profile '${profileName}' activates ${stdioActive.length} stdio servers > cap ${MAX_ACTIVE_STDIO_MCPS}`,
    );
  }

  const missingFromConfig = [...desired].filter((name) => !(name in pool)).sort();

  return {
    profile: profileName,
    nextActive,
    nextDisabled,
    stdioCount: stdioActive.length,
    activeNames: Object.keys(nextActive).sort(),
    missingFromConfig,
  };
}

export function hibernateIdleStdioMcps(
  state: WorkspaceRuntimeState,
  nowMs = Date.now(),
  maxIdleMinutes = 15,
  targetName?: string,
): {
  nextState: WorkspaceRuntimeState;
  hibernated: string[];
  freedRamMb: number;
} {
  const thresholdMs = Math.max(1, maxIdleMinutes) * 60_000;
  const nowIso = new Date(nowMs).toISOString().replace(/\.\d{3}Z$/, 'Z');
  const nextActive: Record<string, McpServerConfig> = {};
  const nextDisabled: Record<string, McpServerConfig> = { ...state.mcpServersDisabled };
  const hibernated: string[] = [];
  let freedRamMb = 0;

  for (const [name, cfg] of Object.entries(state.mcpServers)) {
    const isTarget = Boolean(targetName && name === targetName);
    const lastUsedMs = cfg.lastUsedAt ? Date.parse(cfg.lastUsedAt) : Number.NaN;
    const isIdleExpired = Number.isFinite(lastUsedMs) && nowMs - lastUsedMs >= thresholdMs;

    if (cfg.type === 'stdio' && (isTarget || isIdleExpired)) {
      nextDisabled[name] = {
        ...cfg,
        hibernatedAt: nowIso,
      };
      hibernated.push(name);
      freedRamMb += cfg.ramEstimateMb || 0;
    } else {
      nextActive[name] = cfg;
    }
  }

  return {
    hibernated,
    freedRamMb,
    nextState: {
      ...state,
      mcpServers: nextActive,
      mcpServersDisabled: nextDisabled,
    },
  };
}
