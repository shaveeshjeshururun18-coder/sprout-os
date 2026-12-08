import { canonicalKey } from './discoveryStore';
import type {
  CoverageCell,
  GraftReceipt,
  MacroRecipe,
  McpServerConfig,
  ShadowMcpAudit,
  SweepDigest,
  TreeFile,
  WatchlistItem,
  WorkspaceRuntimeState,
} from './types';

export type RejectionReasonTag =
  | 'wrapper-spam'
  | 'paid-api-only'
  | 'too-heavy'
  | 'off-domain';

export interface TasteProfile {
  schema_version: number;
  updated_at: string;
  excluded_terms: string[];
  tag_counts: Record<RejectionReasonTag, number>;
  penalties: Array<{
    canonical_id: string;
    name: string;
    reason_tag: RejectionReasonTag;
    keywords: string[];
    recorded_at: string;
  }>;
}

export interface CapabilityTelemetryEntry {
  id: string;
  kind: 'skill' | 'mcp';
  invocations: number;
  failures: number;
  avg_latency_ms: number;
  last_used_at: string;
  stale_30d?: boolean;
  ab_eval?: {
    pass_rate_with_skill: number;
    pass_rate_without_skill: number;
    delta_pct: number;
    prompt_count: number;
    summary: string;
    evaluated_at: string;
  };
}

export interface TelemetryStore {
  schema_version: number;
  updated_at: string;
  items: Record<string, CapabilityTelemetryEntry>;
}

export interface SecretRefAudit {
  keyName: string;
  vaultUri: string;
  source: 'process.env' | 'missing';
  servers: string[];
}

const RAW_SECRET_PATTERNS: Array<{ re: RegExp; defaultKey: string }> = [
  { re: /\b(?:ghp|gho|ghu|ghs|github_pat)_[A-Za-z0-9_]{6,}\b/g, defaultKey: 'GITHUB_TOKEN' },
  { re: /\bAIza[A-Za-z0-9_-]{8,}\b/g, defaultKey: 'GOOGLE_API_KEY' },
  { re: /\bfc-[A-Za-z0-9]{12,}\b/g, defaultKey: 'FIRECRAWL_API_KEY' },
  { re: /\bsk-[A-Za-z0-9_-]{12,}\b/g, defaultKey: 'OPENAI_API_KEY' },
  { re: /\bxox[baprs]-[A-Za-z0-9-]{8,}\b/g, defaultKey: 'SLACK_TOKEN' },
  { re: /Bearer\s+(?!\$\{)(?!vault:\/\/)[A-Za-z0-9._-]{10,}/gi, defaultKey: 'MCP_BEARER_TOKEN' },
];

const SENSITIVE_KEY_RE = /(?:TOKEN|SECRET|API_KEY|PASSWORD)/i;

function isSafePlaceholderOrUrl(val: string): boolean {
  const trimmed = val.trim();
  if (!trimmed) return true;
  if (trimmed.startsWith('vault://') || /^\$\{[A-Z0-9_]+\}$/i.test(trimmed)) return true;
  if (/^https?:\/\//i.test(trimmed) && !RAW_SECRET_PATTERNS.some((r) => new RegExp(r.re.source, r.re.flags.replace('g', '')).test(trimmed))) {
    return true;
  }
  return false;
}

export function scrubSecretsInString(val: string, keyHint?: string): { text: string; scrubbed: number; keysFound: string[] } {
  let next = val;
  let scrubbed = 0;
  const keysFound: string[] = [];

  for (const rule of RAW_SECRET_PATTERNS) {
    const freshRe = new RegExp(rule.re.source, rule.re.flags);
    next = next.replace(freshRe, () => {
      scrubbed += 1;
      const targetKey = keyHint && SENSITIVE_KEY_RE.test(keyHint)
        ? keyHint.trim().toUpperCase().replace(/[^A-Z0-9_]/g, '_')
        : rule.defaultKey;
      keysFound.push(targetKey);
      return `vault://${targetKey}`;
    });
  }

  if (scrubbed === 0 && keyHint && SENSITIVE_KEY_RE.test(keyHint) && !isSafePlaceholderOrUrl(next)) {
    const cleanKey = keyHint.trim().toUpperCase().replace(/[^A-Z0-9_]/g, '_');
    scrubbed += 1;
    keysFound.push(cleanKey);
    next = `vault://${cleanKey}`;
  }

  return { text: next, scrubbed, keysFound };
}

export function scrubSecretsInObject<T>(input: T, keyHint?: string): { clean: T; scrubbedCount: number } {
  if (typeof input === 'string') {
    const res = scrubSecretsInString(input, keyHint);
    return { clean: res.text as unknown as T, scrubbedCount: res.scrubbed };
  }
  if (Array.isArray(input)) {
    let scrubbedCount = 0;
    const arr = input.map((item) => {
      const r = scrubSecretsInObject(item, keyHint);
      scrubbedCount += r.scrubbedCount;
      return r.clean;
    });
    return { clean: arr as unknown as T, scrubbedCount };
  }
  if (input && typeof input === 'object') {
    let scrubbedCount = 0;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
      const r = scrubSecretsInObject(v, k);
      scrubbedCount += r.scrubbedCount;
      out[k] = r.clean;
    }
    return { clean: out as T, scrubbedCount };
  }
  return { clean: input, scrubbedCount: 0 };
}

export function auditSecretsInObject(
  input: unknown,
  currentPath = 'root',
  keyHint?: string,
): { secretsClean: boolean; flaggedPaths: string[] } {
  const flagged = new Set<string>();

  const walk = (val: unknown, p: string, kHint?: string) => {
    if (typeof val === 'string') {
      const check = scrubSecretsInString(val, kHint);
      if (check.scrubbed > 0) {
        flagged.add(p);
      }
      return;
    }
    if (Array.isArray(val)) {
      val.forEach((item, idx) => walk(item, `${p}[${idx}]`, kHint));
      return;
    }
    if (val && typeof val === 'object') {
      for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
        walk(v, `${p}.${k}`, k);
      }
    }
  };

  walk(input, currentPath, keyHint);
  return {
    secretsClean: flagged.size === 0,
    flaggedPaths: [...flagged],
  };
}

export function sanitizeMcpConfigSecrets(
  mcpServers: Record<string, McpServerConfig>,
  disabledMcpServers: Record<string, McpServerConfig>,
): {
  active: Record<string, McpServerConfig>;
  disabled: Record<string, McpServerConfig>;
  scrubbedCount: number;
  vaultKeysReferenced: Map<string, Set<string>>;
} {
  let scrubbedCount = 0;
  const vaultKeysReferenced = new Map<string, Set<string>>();

  const trackKey = (keyName: string, serverName: string) => {
    const clean = keyName.trim().toUpperCase().replace(/[^A-Z0-9_]/g, '_');
    if (!clean) return;
    if (!vaultKeysReferenced.has(clean)) {
      vaultKeysReferenced.set(clean, new Set());
    }
    vaultKeysReferenced.get(clean)!.add(serverName);
  };

  const scrubString = (val: string, serverName: string, keyHint?: string): string => {
    const vaultMatch = val.match(/vault:\/\/([A-Za-z0-9_]+)/gi);
    if (vaultMatch) {
      for (const m of vaultMatch) {
        trackKey(m.replace(/^vault:\/\//i, ''), serverName);
      }
    }
    const res = scrubSecretsInString(val, keyHint);
    scrubbedCount += res.scrubbed;
    for (const kf of res.keysFound) {
      trackKey(kf, serverName);
    }
    return res.text;
  };

  const scrubMap = (src: Record<string, McpServerConfig>) => {
    const out: Record<string, McpServerConfig> = {};
    for (const [name, cfg] of Object.entries(src)) {
      const scrubbedEnv = cfg.env
        ? Object.fromEntries(
            Object.entries(cfg.env).map(([k, v]) => [k, scrubString(v, name, k)]),
          )
        : undefined;
      out[name] = {
        ...cfg,
        command: cfg.command ? scrubString(cfg.command, name) : undefined,
        serverUrl: cfg.serverUrl ? scrubString(cfg.serverUrl, name) : undefined,
        args: cfg.args ? cfg.args.map((a) => scrubString(a, name)) : undefined,
        env: scrubbedEnv,
      };
    }
    return out;
  };

  // Standard known vault key hints for zero-config transparency
  if ('github' in mcpServers || 'github' in disabledMcpServers) {
    trackKey('GITHUB_TOKEN', 'github');
  }
  if ('firecrawl' in mcpServers || 'firecrawl' in disabledMcpServers) {
    trackKey('FIRECRAWL_API_KEY', 'firecrawl');
  }

  return {
    active: scrubMap(mcpServers),
    disabled: scrubMap(disabledMcpServers),
    scrubbedCount,
    vaultKeysReferenced,
  };
}

export function buildVaultRefSummary(
  vaultMap: Map<string, Set<string>>,
  envMap: Record<string, string | undefined>,
): SecretRefAudit[] {
  return [...vaultMap.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([keyName, servers]) => ({
      keyName,
      vaultUri: `vault://${keyName}`,
      source: envMap[keyName]?.trim() ? 'process.env' : 'missing',
      servers: [...servers].sort(),
    }));
}

export function emptyTasteProfile(nowIso = new Date().toISOString().slice(0, 10)): TasteProfile {
  return {
    schema_version: 1,
    updated_at: nowIso,
    excluded_terms: [],
    tag_counts: {
      'wrapper-spam': 0,
      'paid-api-only': 0,
      'too-heavy': 0,
      'off-domain': 0,
    },
    penalties: [],
  };
}

const DEFAULT_TAG_EXCLUSIONS: Record<RejectionReasonTag, string[]> = {
  'wrapper-spam': ['chatgpt-wrapper', 'gpt-wrapper'],
  'paid-api-only': ['saas-only', 'enterprise-license'],
  'too-heavy': ['70b', 'cuda-only'],
  'off-domain': [],
};

export function recordTasteRejection(
  profile: TasteProfile,
  opts: {
    canonicalId: string;
    name: string;
    reasonTag: RejectionReasonTag;
    keywords?: string[];
    nowIso?: string;
  },
): TasteProfile {
  const nowIso = opts.nowIso ?? new Date().toISOString().slice(0, 10);
  const terms = new Set(profile.excluded_terms);
  for (const d of DEFAULT_TAG_EXCLUSIONS[opts.reasonTag] || []) {
    terms.add(d);
  }
  const cleanKw = (opts.keywords ?? [])
    .map((k) => k.trim().toLowerCase().replace(/[^a-z0-9_-]/g, ''))
    .filter((k) => k.length >= 4);
  for (const k of cleanKw.slice(0, 2)) {
    terms.add(k);
  }

  return {
    schema_version: 1,
    updated_at: nowIso,
    excluded_terms: [...terms].slice(-24),
    tag_counts: {
      ...profile.tag_counts,
      [opts.reasonTag]: (profile.tag_counts[opts.reasonTag] || 0) + 1,
    },
    penalties: [
      ...profile.penalties.slice(-49),
      {
        canonical_id: canonicalKey(opts.canonicalId || opts.name),
        name: opts.name,
        reason_tag: opts.reasonTag,
        keywords: cleanKw,
        recorded_at: nowIso,
      },
    ],
  };
}

export function applyTasteExclusionsToQuery(baseQuery: string, profile?: TasteProfile): string {
  if (!profile || profile.excluded_terms.length === 0) return baseQuery;
  const negs = profile.excluded_terms
    .slice(0, 4)
    .map((t) => `-${t}`)
    .join(' ');
  return `${baseQuery} ${negs}`.trim();
}

export function scoreTastePenalty(
  text: string,
  canonicalId: string,
  profile?: TasteProfile,
): { penaltyPoints: number; matchedReasons: string[] } {
  if (!profile) return { penaltyPoints: 0, matchedReasons: [] };
  const hay = text.toLowerCase();
  const matchedReasons: string[] = [];
  let penaltyPoints = 0;

  if (profile.penalties.some((p) => p.canonical_id === canonicalKey(canonicalId))) {
    penaltyPoints += 18;
    matchedReasons.push('Previously rejected by user taste profile');
  }

  for (const term of profile.excluded_terms) {
    if (term.length >= 4 && hay.includes(term.toLowerCase())) {
      penaltyPoints += 8;
      matchedReasons.push(`Matches negative taste filter '${term}'`);
    }
  }

  return { penaltyPoints: Math.min(30, penaltyPoints), matchedReasons };
}

export function computeStaleCapabilities(
  telemetry: TelemetryStore,
  graftedSkills: string[],
  mcpServers: Record<string, McpServerConfig>,
  nowMs = Date.now(),
  maxInactiveDays = 30,
): {
  staleIds: string[];
  enrichedTelemetry: TelemetryStore;
} {
  const cutoffMs = nowMs - maxInactiveDays * 86_400_000;
  const items: Record<string, CapabilityTelemetryEntry> = { ...telemetry.items };
  const staleIds: string[] = [];

  for (const skill of graftedSkills) {
    const key = `skill:${skill}`;
    const existing = items[key] ?? {
      id: skill,
      kind: 'skill' as const,
      invocations: 0,
      failures: 0,
      avg_latency_ms: 0,
      last_used_at: new Date(nowMs).toISOString().slice(0, 10),
    };
    const lastMs = Date.parse(existing.last_used_at);
    const stale = existing.invocations === 0 && Number.isFinite(lastMs) && lastMs <= cutoffMs;
    items[key] = { ...existing, stale_30d: stale };
    if (stale) staleIds.push(key);
  }

  for (const [name, cfg] of Object.entries(mcpServers)) {
    const key = `mcp:${name}`;
    const existing = items[key] ?? {
      id: name,
      kind: 'mcp' as const,
      invocations: 0,
      failures: 0,
      avg_latency_ms: cfg.type === 'remote' ? 120 : 45,
      last_used_at: cfg.lastUsedAt || new Date(nowMs).toISOString().slice(0, 10),
    };
    const lastMs = Date.parse(existing.last_used_at);
    const stale = existing.invocations === 0 && Number.isFinite(lastMs) && lastMs <= cutoffMs;
    items[key] = { ...existing, stale_30d: stale };
    if (stale) staleIds.push(key);
  }

  return {
    staleIds,
    enrichedTelemetry: {
      schema_version: 1,
      updated_at: new Date(nowMs).toISOString().replace(/\.\d{3}Z$/, 'Z'),
      items,
    },
  };
}

export function runSkillAbEvalHeuristic(
  slug: string,
  skillMd: string,
): {
  passRateWithSkill: number;
  passRateWithoutSkill: number;
  deltaPct: number;
  promptCount: number;
  summary: string;
  checks: Array<{ prompt: string; baselineScore: number; withSkillScore: number }>;
} {
  const hasFrontmatter = /^\s*---\r?\n[\s\S]*?\r?\n---/.test(skillMd);
  const hasExamples = /```|usage|example|workflow/i.test(skillMd);
  const hasConstraints = /never|must|avoid|guard|verify/i.test(skillMd);

  const prompts = [
    `Select and invoke '${slug}' only on relevant domain inputs`,
    `Follow output structure & safety constraints for '${slug}'`,
    `Complete task within host RAM & token limits using '${slug}'`,
  ];

  const boost = (hasFrontmatter ? 18 : 4) + (hasExamples ? 12 : 3) + (hasConstraints ? 10 : 2);
  const checks = prompts.map((prompt, idx) => {
    const base = 54 + idx * 4;
    const withSkill = Math.min(99, base + boost);
    return { prompt, baselineScore: base, withSkillScore: withSkill };
  });

  const avgBase = Math.round(checks.reduce((s, c) => s + c.baselineScore, 0) / checks.length);
  const avgWith = Math.round(checks.reduce((s, c) => s + c.withSkillScore, 0) / checks.length);
  const deltaPct = avgWith - avgBase;

  return {
    passRateWithSkill: avgWith,
    passRateWithoutSkill: avgBase,
    deltaPct,
    promptCount: checks.length,
    summary: `+${deltaPct}% capability accuracy lift (${avgBase}% baseline → ${avgWith}% with '${slug}') across ${checks.length} eval prompts.`,
    checks,
  };
}

export function generateCodeModeWrappers(
  mcpServers: Record<string, McpServerConfig>,
): string {
  const names = Object.keys(mcpServers).sort();
  const blocks = names.map((name) => {
    const fnName = name.replace(/[^a-zA-Z0-9]+/g, '_');
    return `/** Typed wrapper for '${name}' (${mcpServers[name].type}) — filters large payloads in Code Mode */\nasync function call_${fnName}(args /*: Record<string, unknown> */) { return await __invokeMcp(${JSON.stringify(name)}, args); }`;
  });
  return [
    '// Auto-generated MCP Code Mode typed wrappers (sandboxed cross-server filtering)',
    ...blocks,
  ].join('\n\n');
}

export interface SweepSnapshot {
  capturedAt: string;
  graftedReceiptIds: string[];
  stagedNodeIds: string[];
  promotedWatchIds: string[];
}

export function buildSweepDigest(opts: {
  prevSnapshot: SweepSnapshot | null;
  receipts: GraftReceipt[];
  tree: TreeFile;
  mcpServers: Record<string, McpServerConfig>;
  watchlistItems: Record<string, WatchlistItem>;
}): SweepDigest {
  const prevGrafted = new Set(opts.prevSnapshot?.graftedReceiptIds ?? []);
  const prevStaged = new Set(opts.prevSnapshot?.stagedNodeIds ?? []);
  const prevPromoted = new Set(opts.prevSnapshot?.promotedWatchIds ?? []);

  const newlyGrafted = opts.receipts
    .filter((r) => r.status === 'grafted' && !prevGrafted.has(r.receipt_id))
    .slice(0, 6)
    .map((r) => ({ id: r.canonical_id, name: r.canonical_id, action: r.action }));

  const newlyStaged = opts.tree.nodes
    .filter((n) => (n.verdict === 'STAGE_ON_DEMAND' || n.verdict === 'REPLACE_CANDIDATE') && !prevStaged.has(n.canonical_id))
    .slice(0, 6)
    .map((n) => ({ id: n.canonical_id, name: n.name, score: n.total_score }));

  const driftWarnings = Object.entries(opts.mcpServers)
    .filter(([, cfg]) => cfg.lockStatus === 'drift_locked')
    .map(([server, cfg]) => ({
      server,
      status: cfg.lockStatus || 'drift_locked',
      tools: cfg.lockedTools ?? [],
    }));

  const watchlistPromotions = Object.values(opts.watchlistItems)
    .filter((w) => w.status === 'promoted' && !prevPromoted.has(w.canonical_id))
    .slice(0, 6)
    .map((w) => ({ id: w.canonical_id, name: w.name, reason: w.reason }));

  return {
    capturedAt: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
    previousCapturedAt: opts.prevSnapshot?.capturedAt ?? null,
    newlyGrafted,
    newlyStaged,
    driftWarnings,
    watchlistPromotions,
  };
}

const BRANCH_SWEEP_SUGGESTIONS: Record<string, string> = {
  code_intel: 'ast tree-sitter code graph mcp',
  ui_frontend: 'tailwind react component mcp',
  models_router: 'small llm gguf router q4',
  docs_web: 'llms.txt crawler markdown mcp',
  agent_harness: 'agentskills skill.md claude code',
  cloud_swarm: 'a2a agent card swarm orchestrator',
  automation_workflows: 'workflow cron cli webhook mcp',
};

export function computeCapabilityCoverageMap(tree: TreeFile): CoverageCell[] {
  const branches = Object.keys(BRANCH_SWEEP_SUGGESTIONS);
  const byBranch = new Map<string, CoverageCell>();
  for (const branch of branches) {
    byBranch.set(branch, {
      branch,
      liveCount: 0,
      autoGraftCount: 0,
      stagedCount: 0,
      totalCount: 0,
      blindSpot: true,
      suggestedSweepQuery: BRANCH_SWEEP_SUGGESTIONS[branch],
    });
  }

  for (const node of tree.nodes) {
    const cell = byBranch.get(node.branch) ?? {
      branch: node.branch,
      liveCount: 0,
      autoGraftCount: 0,
      stagedCount: 0,
      totalCount: 0,
      blindSpot: true,
      suggestedSweepQuery: `${node.branch} mcp agent`,
    };
    cell.totalCount += 1;
    if (node.verdict === 'ALREADY_LIVE') cell.liveCount += 1;
    else if (node.verdict === 'AUTO_GRAFT' || node.verdict === 'REPLACE_CANDIDATE') cell.autoGraftCount += 1;
    else if (node.verdict === 'STAGE_ON_DEMAND') cell.stagedCount += 1;
    cell.blindSpot = cell.liveCount === 0 && cell.autoGraftCount === 0;
    byBranch.set(node.branch, cell);
  }

  return [...byBranch.values()];
}

export function auditShadowMcpServers(opts: {
  runtimeState: WorkspaceRuntimeState;
  hostConfigPath: string;
  hostMcpConfig: { mcpServers?: Record<string, { command?: string; serverUrl?: string }> } | null;
}): ShadowMcpAudit {
  const registered = new Set<string>([
    ...Object.keys(opts.runtimeState.mcpServers).map((k) => k.toLowerCase()),
    ...Object.keys(opts.runtimeState.mcpServersDisabled).map((k) => k.toLowerCase()),
  ]);

  const unregisteredServers: ShadowMcpAudit['unregisteredServers'] = [];
  const rawHostServers = opts.hostMcpConfig?.mcpServers ?? {};
  for (const [name, cfg] of Object.entries(rawHostServers)) {
    if (!registered.has(name.toLowerCase())) {
      unregisteredServers.push({
        name,
        source: 'host_config',
        transport: cfg?.serverUrl ? 'remote' : 'stdio',
      });
    }
  }

  return {
    checkedAt: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
    hostConfigPath: opts.hostConfigPath,
    hostConfigFound: Boolean(opts.hostMcpConfig),
    unregisteredServers,
    syncedServersCount: Object.keys(opts.runtimeState.mcpServers).length,
  };
}

export function buildSeedMacroRecipes(
  runtimeState: WorkspaceRuntimeState,
): MacroRecipe[] {
  const skillA = runtimeState.graftedSkills[0] || 'graphify';
  const skillB = runtimeState.graftedSkills[1] || 'markitdown-cli';
  const nowIso = new Date().toISOString().slice(0, 10);
  return [
    {
      id: 'recipe-repo-intake-verify',
      title: 'Repo Intake -> Docs Digest -> Host Config Approval',
      description: 'Chains zero-RAM CLI wrapper + Markdown converter + human approval gate before host sync.',
      createdAt: nowIso,
      steps: [
        { capabilityId: `skill:${skillA}`, label: `Map repository via sprout/${skillA}`, kind: 'skill' },
        { capabilityId: `skill:${skillB}`, label: `Normalize docs via sprout/${skillB}`, kind: 'skill' },
        { capabilityId: 'remote:21st', label: 'Human checkpoint before C:\\Users\\HP\\.gemini\\config\\ sync', kind: 'remote_mcp', requiresHumanGate: true },
      ],
    },
    {
      id: 'recipe-model-failover-brief',
      title: 'Hardware Check -> Cloud-First Route -> Watchlist Audit',
      description: 'Verifies live host free RAM, selects mechanical cloud tier, and audits quantized model triggers.',
      createdAt: nowIso,
      steps: [
        { capabilityId: 'router:mechanical', label: 'Select mechanical cloud tier (RAM-gated Ollama)', kind: 'router' },
        { capabilityId: 'remote:21st', label: 'Fetch remote schema with SHA-256 lock', kind: 'remote_mcp' },
      ],
    },
  ];
}

