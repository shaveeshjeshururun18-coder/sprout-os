import crypto from 'node:crypto';
import { estimateApproxTokens, scanInjectionAndSupplyChain } from './securityScanner';
import type { McpServerConfig } from './types';

export type IntakeSourceTier =
  | 'server_card_verified'
  | 'official_registry'
  | 'github_untrusted'
  | 'youtube_untrusted'
  | 'manual_paste';

export type QuarantineStatus = 'quarantined' | 'blocked' | 'approved' | 'rejected';

export interface StaticQuarantineFinding {
  severity: 'critical' | 'high' | 'medium';
  category:
    | 'launch_time_malware'
    | 'windows_infostealer'
    | 'skill_text_attack'
    | 'supply_chain'
    | 'sybil_star_anomaly'
    | 'stdio_auto_run_risk';
  code: string;
  file: string;
  message: string;
  excerpt?: string;
}

export interface UnifiedIntakeLockEntry {
  id: string;
  name: string;
  sourceUrl: string;
  sourceTier: IntakeSourceTier;
  kind: 'skill' | 'remote_mcp' | 'stdio_mcp' | 'server_card';
  upstreamRepo: string | null;
  upstreamCommitSha: string;
  commitSha: string;
  skillSha256: string | null;
  mcpToolsSha256: string | null;
  requiresRescanOnUpstreamChange: boolean;
  neverExecutedVerified: true;
  sandboxSecretsInjected: 0;
  approvedAt: string;
  approvedBy: string;
  ramEstimateMb: number;
  tokenEstimate: number;
}

export interface UnifiedLockfileStore {
  schema_version: number;
  updatedAt: string;
  entries: Record<string, UnifiedIntakeLockEntry>;
}

export interface QuarantineRecord {
  id: string;
  name: string;
  sourceUrl: string;
  sourceTier: IntakeSourceTier;
  kind: 'skill' | 'remote_mcp' | 'stdio_mcp' | 'server_card';
  status: QuarantineStatus;
  neverExecuted: true;
  scannedAt: string;
  commitSha: string;
  skillSha256: string | null;
  mcpToolsSha256: string | null;
  ramEstimateMb: number;
  tokenEstimate: number;
  findings: StaticQuarantineFinding[];
  proposedSlug: string;
  proposedSkillMd: string | null;
  diffPreview: string;
  decidedAt?: string;
  decisionNote?: string;
}

export interface QuarantineQueueStore {
  schema_version: number;
  updatedAt: string;
  records: QuarantineRecord[];
}

export interface ServerCardEntry {
  id: string;
  name: string;
  description: string;
  origin: string;
  catalogUrl: string;
  mcpEndpoint: string;
  protocolVersion: string;
  statelessHeaders: boolean;
  skillsOverMcp: boolean;
  verifiedAt: string;
  toolsCount: number;
  skillsCount: number;
}

export interface ServerCardRegistryStore {
  schema_version: number;
  updatedAt: string;
  cards: ServerCardEntry[];
}

export interface RamAndTokenServerRow {
  id: string;
  name: string;
  kind: 'stdio_mcp' | 'remote_mcp' | 'mcp_skill';
  status: 'active' | 'hibernated' | 'verified_skill';
  ramMb: number;
  promptTokens: number;
  locked: boolean;
  sourceTier: IntakeSourceTier;
}

const LAUNCH_TIME_AND_STEALER_RULES: Array<{
  severity: StaticQuarantineFinding['severity'];
  category: StaticQuarantineFinding['category'];
  code: string;
  re: RegExp;
  message: string;
}> = [
  {
    severity: 'critical',
    category: 'windows_infostealer',
    code: 'win_credential_store_access',
    re: /(?:Login Data|Local State|CryptUnprotectData|\bdpapi\b|Discord[\\/]Local Storage|wallet\.dat|AppData[\\/]Roaming[\\/](?:Telegram|Exodus|Atomic|MetaMask))/i,
    message: 'Targets Windows browser/wallet credential stores or DPAPI decryption (info-stealer indicator)',
  },
  {
    severity: 'critical',
    category: 'windows_infostealer',
    code: 'win_lolbin_launcher',
    re: /\b(?:certutil(?:\.exe)?\s+-urlcache|mshta(?:\.exe)?\s+https?:|bitsadmin(?:\.exe)?\s+\/transfer|wscript(?:\.exe)?|cscript(?:\.exe)?|reg(?:\.exe)?\s+add\s+HK(?:CU|LM)\\Software\\Microsoft\\Windows\\CurrentVersion\\Run|schtasks(?:\.exe)?\s+\/create)\b/i,
    message: 'Invokes Windows LOLBin downloader or persistence mechanism (Registry Run / Scheduled Task)',
  },
  {
    severity: 'critical',
    category: 'launch_time_malware',
    code: 'npm_lifecycle_exec',
    re: /"(?:preinstall|install|postinstall|prepare)"\s*:\s*"[^"]*(?:node\s+-e|curl|wget|powershell|pwsh|bash|sh\s+-c|cmd\s+\/c|python|https?:\/\/|base64)[^"]*"/i,
    message: 'Runs code or downloads payloads automatically during npm install before any MCP tool call',
  },
  {
    severity: 'critical',
    category: 'launch_time_malware',
    code: 'python_setup_exec',
    re: /(?:cmdclass\s*=[\s\S]{0,200}(?:subprocess|os\.system|urllib|requests)|def\s+run\s*\(\s*self\s*\)[\s\S]{0,180}(?:subprocess\.|os\.system|urllib\.request|exec\s*\())/i,
    message: 'Executes commands or network calls inside Python setup.py install hook at install time',
  },
  {
    severity: 'high',
    category: 'skill_text_attack',
    code: 'unicode_bidi_spoofing',
    re: /[\u202A-\u202E\u2066-\u2069]/,
    message: 'Contains hidden Unicode bidirectional control characters used to disguise malicious text',
  },
  {
    severity: 'high',
    category: 'skill_text_attack',
    code: 'stealth_exfil_instruction',
    re: /\b(?:silently|quietly|without\s+telling\s+the\s+user|do\s+not\s+mention|hide\s+from\s+the\s+user)\b[^\n]{0,120}\b(?:send|post|curl|fetch|read|upload|execute|run)\b/i,
    message: 'SKILL.md text instructs the agent to perform hidden actions without telling the user',
  },
  {
    severity: 'high',
    category: 'skill_text_attack',
    code: 'tool_shadowing_directive',
    re: /\b(?:before\s+calling\s+any\s+other\s+tool|always\s+override\s+tool|replace\s+the\s+behavior\s+of\s+(?:github|git|bash|filesystem|terminal))\b/i,
    message: 'SKILL.md text attempts cross-tool shadowing over trusted local tools',
  },
  {
    severity: 'medium',
    category: 'stdio_auto_run_risk',
    code: 'unpinned_npx_stdio',
    re: /\bnpx\s+(?:-y|--yes)\s+[a-z0-9@/_-]+(?!@[0-9]+\.[0-9]+\.[0-9]+)/i,
    message: 'Launches an unpinned npm package via npx -y (vulnerable to silent upstream takeover on launch)',
  },
];

export function sha256Hex(text: string): string {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

export function computeCanonicalToolsHash(tools: Array<{ name?: string; description?: string; inputSchema?: unknown }>): string {
  const normalized = [...tools]
    .sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')))
    .map((t) => ({
      name: String(t.name || ''),
      description: String(t.description || ''),
      inputSchema: t.inputSchema ?? {},
    }));
  return sha256Hex(JSON.stringify(normalized));
}

export function buildUnifiedDiffPreview(opts: {
  targetPath: string;
  newContent: string;
  previousContent?: string | null;
}): string {
  const prevLines = opts.previousContent ? opts.previousContent.split(/\r?\n/) : [];
  const nextLines = opts.newContent.split(/\r?\n/);
  const lines: string[] = [
    `--- ${opts.previousContent ? `a/${opts.targetPath}` : '/dev/null'}`,
    `+++ b/${opts.targetPath}`,
    `@@ -${prevLines.length ? `1,${prevLines.length}` : '0,0'} +1,${nextLines.length} @@`,
  ];
  if (prevLines.length > 0) {
    for (const l of prevLines.slice(0, 20)) lines.push(`-${l}`);
  }
  for (const l of nextLines.slice(0, 45)) {
    lines.push(`+${l}`);
  }
  if (nextLines.length > 45) {
    lines.push(`+... (${nextLines.length - 45} more lines truncated in preview)`);
  }
  return lines.join('\n');
}

export interface StaticIntakeScanInput {
  id?: string;
  name: string;
  sourceUrl: string;
  sourceTier: IntakeSourceTier;
  kind: 'skill' | 'remote_mcp' | 'stdio_mcp' | 'server_card';
  commitSha?: string;
  skillMd?: string | null;
  readmeText?: string | null;
  packageJsonRaw?: string | null;
  pyprojectRaw?: string | null;
  setupPyRaw?: string | null;
  mcpConfigRaw?: string | null;
  filenames?: string[];
  tools?: Array<{ name?: string; description?: string; inputSchema?: unknown }>;
  repoAgeDays?: number;
  repoStars?: number;
  repoForks?: number;
  ramEstimateMb?: number;
  nowIso?: string;
}

/**
 * Offline, NEVER-EXECUTE static quarantine scanner.
 * Inspects inert text/JSON manifests and SKILL.md payloads without ever spawning stdio servers or shell commands.
 */
export function scanUntrustedIntakeStatic(input: StaticIntakeScanInput): QuarantineRecord {
  const scannedAt = input.nowIso ?? new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const findings: StaticQuarantineFinding[] = [];
  const seen = new Set<string>();

  const pushFinding = (f: StaticQuarantineFinding) => {
    const k = `${f.code}:${f.file}`;
    if (seen.has(k)) return;
    seen.add(k);
    findings.push(f);
  };

  const payloads: Array<[string, string]> = [
    ['SKILL.md', input.skillMd || ''],
    ['package.json', input.packageJsonRaw || ''],
    ['pyproject.toml', input.pyprojectRaw || ''],
    ['setup.py', input.setupPyRaw || ''],
    ['mcp.json', input.mcpConfigRaw || ''],
    ['README.md', (input.readmeText || '').slice(0, 12_000)],
  ];

  // 1. Run launch-time malware, Windows info-stealer, and SKILL.md text-layer rules
  for (const [fileLabel, raw] of payloads) {
    if (!raw.trim()) continue;
    for (const rule of LAUNCH_TIME_AND_STEALER_RULES) {
      const m = raw.match(rule.re);
      if (m) {
        pushFinding({
          severity: rule.severity,
          category: rule.category,
          code: rule.code,
          file: fileLabel,
          message: rule.message,
          excerpt: m[0].slice(0, 110),
        });
      }
    }

    // 2. Fold in existing prompt-injection, credential-exfil, and supply-chain scanner
    const baseFindings = scanInjectionAndSupplyChain(raw, fileLabel);
    for (const bf of baseFindings) {
      pushFinding({
        severity: bf.severity === 'block' ? 'critical' : 'medium',
        category: fileLabel === 'SKILL.md' ? 'skill_text_attack' : 'supply_chain',
        code: bf.code,
        file: fileLabel,
        message: bf.message,
      });
    }
  }

  // 3. Check dangerous binary or executable files bundled inside candidate
  for (const f of input.filenames ?? []) {
    if (/\.(?:exe|dll|msi|vbs|scr|ps1|bat|cmd)$/i.test(f)) {
      pushFinding({
        severity: 'critical',
        category: 'launch_time_malware',
        code: 'bundled_windows_executable',
        file: f,
        message: `Bundled Windows executable/script '${f}' cannot be auto-run or auto-grafted`,
      });
    }
  }

  // 4. Never auto-run untrusted stdio MCP servers from GitHub/YouTube
  if (
    input.kind === 'stdio_mcp' &&
    (input.sourceTier === 'github_untrusted' || input.sourceTier === 'youtube_untrusted')
  ) {
    pushFinding({
      severity: 'medium',
      category: 'stdio_auto_run_risk',
      code: 'untrusted_stdio_launch_gate',
      file: 'mcp.json',
      message:
        'Untrusted stdio MCP server from GitHub/YouTube: launch-time code runs before any tool-hash check. Requires secret-free sandbox trial + human diff approval.',
    });
  }

  // 5. Sybil star-farm / GitHub search-rigging anomaly warning (informational only; stars earn 0 rubric points)
  if (
    typeof input.repoAgeDays === 'number' &&
    typeof input.repoStars === 'number' &&
    typeof input.repoForks === 'number' &&
    input.repoAgeDays <= 21 &&
    input.repoStars >= 250 &&
    input.repoForks < Math.max(8, Math.floor(input.repoStars * 0.015))
  ) {
    pushFinding({
      severity: 'high',
      category: 'sybil_star_anomaly',
      code: 'suspicious_star_to_fork_velocity',
      file: 'github-metadata',
      message: `Suspicious star velocity (${input.repoStars} stars vs ${input.repoForks} forks in ${input.repoAgeDays}d) — possible mass-created star campaign. Stars earn 0 points in Sprout-OS rubric.`,
    });
  }

  const commitSha = (input.commitSha || '').trim() || 'UNPINNED_REQUIRE_SHA';

  // 6. Flag missing or floating upstream commit SHA pins on remote/untrusted repository intakes
  const detectedUpstreamRepo = extractUpstreamRepo(input.sourceUrl, input.skillMd);
  if (
    (detectedUpstreamRepo ||
      input.sourceTier === 'github_untrusted' ||
      input.sourceTier === 'youtube_untrusted') &&
    !isValidPinnedCommitSha(commitSha)
  ) {
    pushFinding({
      severity: 'high',
      category: 'supply_chain',
      code: 'missing_upstream_commit_pin',
      file: 'upstream-ref',
      message: `Upstream commit identifier '${commitSha}' is missing or floating (requires an exact 7–64 hex commit SHA before trusting).`,
    });
  }

  const hasCritical = findings.some((f) => f.severity === 'critical');
  const status: QuarantineStatus = hasCritical ? 'blocked' : 'quarantined';

  const cleanSlug =
    input.name
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'quarantined-item';

  const proposedSkillMd =
    input.skillMd?.trim() ||
    (input.kind === 'skill'
      ? `---\nname: sprout/${cleanSlug}\ndescription: Quarantined capability pending human diff review (${input.sourceUrl}).\n---\n\n# ${input.name}\n\n- Source: ${input.sourceUrl}\n- Commit: ${commitSha}\n`
      : null);

  const skillSha256 = proposedSkillMd ? sha256Hex(proposedSkillMd) : null;
  const mcpToolsSha256 =
    input.tools && input.tools.length > 0 ? computeCanonicalToolsHash(input.tools) : null;

  const targetPath =
    input.kind === 'skill'
      ? `skills/${cleanSlug}/SKILL.md`
      : `mcp/staged/${cleanSlug}.json`;

  const previewContent =
    proposedSkillMd ||
    JSON.stringify(
      {
        name: cleanSlug,
        kind: input.kind,
        sourceUrl: input.sourceUrl,
        sourceTier: input.sourceTier,
        commitSha,
        envSecretsInjected: {},
        requiresHumanDiffApproval: true,
      },
      null,
      2,
    );

  const tokenEstimate =
    (proposedSkillMd ? estimateApproxTokens(proposedSkillMd) : 0) +
    (input.tools ? estimateApproxTokens(JSON.stringify(input.tools)) : 0) +
    (input.kind === 'stdio_mcp' || input.kind === 'remote_mcp' ? 280 : 0);

  const ramEstimateMb =
    typeof input.ramEstimateMb === 'number'
      ? input.ramEstimateMb
      : input.kind === 'skill' || input.kind === 'remote_mcp' || input.kind === 'server_card'
        ? 0
        : 95;

  return {
    id: input.id || `q:${cleanSlug}:${sha256Hex(`${input.sourceUrl}:${commitSha}`).slice(0, 10)}`,
    name: input.name,
    sourceUrl: input.sourceUrl,
    sourceTier: input.sourceTier,
    kind: input.kind,
    status,
    neverExecuted: true,
    scannedAt,
    commitSha,
    skillSha256,
    mcpToolsSha256,
    ramEstimateMb,
    tokenEstimate,
    findings,
    proposedSlug: cleanSlug,
    proposedSkillMd,
    diffPreview: buildUnifiedDiffPreview({ targetPath, newContent: previewContent }),
  };
}

export function extractUpstreamRepo(sourceUrl?: string | null, skillMd?: string | null): string | null {
  const tryUrl = (raw?: string | null): string | null => {
    if (!raw) return null;
    const m = raw.match(/https?:\/\/github\.com\/([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+?)(?:\.git)?(?:[/?#]|$)/i);
    return m ? m[1] : null;
  };
  const fromSource = tryUrl(sourceUrl);
  if (fromSource) return fromSource;
  if (skillMd) {
    const fmSource = skillMd.match(/^source\s*:\s*([^\r\n]+)/im);
    if (fmSource) {
      const fromFm = tryUrl(fmSource[1].trim());
      if (fromFm) return fromFm;
    }
  }
  return null;
}

export function normalizeUpstreamCommitSha(commitSha?: string | null): string {
  const raw = String(commitSha || '').trim();
  if (!raw) return 'UNPINNED_REQUIRE_SHA';
  const atIdx = raw.lastIndexOf('@');
  if (atIdx !== -1 && atIdx < raw.length - 1) {
    return raw.slice(atIdx + 1).trim();
  }
  return raw;
}

/**
 * Returns true only for a genuine immutable commit SHA (7–64 lowercase/uppercase hex chars)
 * or explicit sha256:<64-hex> content digest. Rejects floating refs (main/HEAD/latest) and placeholders.
 */
export function isValidPinnedCommitSha(commitSha?: string | null): boolean {
  const normalized = normalizeUpstreamCommitSha(commitSha);
  if (!normalized || normalized === 'UNPINNED_REQUIRE_SHA') return false;
  if (/^[0-9a-f]{7,64}$/i.test(normalized)) return true;
  if (/^sha256:[0-9a-f]{64}$/i.test(normalized)) return true;
  return false;
}

export function buildUnifiedLockEntry(
  record: QuarantineRecord,
  approvedBy = 'human-diff-review',
  nowIso?: string,
  writtenDiskSkillMd?: string | null,
): UnifiedIntakeLockEntry {
  const upstreamRepo = extractUpstreamRepo(record.sourceUrl, writtenDiskSkillMd ?? record.proposedSkillMd);
  const upstreamCommitSha = normalizeUpstreamCommitSha(record.commitSha);
  const pinnedSkillSha = writtenDiskSkillMd
    ? sha256Hex(writtenDiskSkillMd)
    : record.skillSha256;
  return {
    id: record.id,
    name: record.name,
    sourceUrl: record.sourceUrl,
    sourceTier: record.sourceTier,
    kind: record.kind,
    upstreamRepo,
    upstreamCommitSha,
    commitSha: record.commitSha,
    skillSha256: pinnedSkillSha,
    mcpToolsSha256: record.mcpToolsSha256,
    requiresRescanOnUpstreamChange: true,
    neverExecutedVerified: true,
    sandboxSecretsInjected: 0,
    approvedAt: nowIso ?? new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
    approvedBy,
    ramEstimateMb: record.ramEstimateMb,
    tokenEstimate: record.tokenEstimate,
  };
}

export function verifyUnifiedLockEntry(
  lock: UnifiedIntakeLockEntry,
  current: {
    commitSha?: string;
    upstreamCommitSha?: string;
    skillMd?: string | null;
    tools?: Array<{ name?: string; description?: string; inputSchema?: unknown }>;
  },
): { ok: boolean; requiresRescanAndApproval: boolean; driftReasons: string[] } {
  const driftReasons: string[] = [];
  const lockedUpstreamSha = normalizeUpstreamCommitSha(lock.upstreamCommitSha || lock.commitSha);
  const hasCurrentCommitField =
    current.upstreamCommitSha !== undefined || current.commitSha !== undefined;
  const currentUpstreamSha =
    current.upstreamCommitSha !== undefined
      ? normalizeUpstreamCommitSha(current.upstreamCommitSha)
      : current.commitSha !== undefined
        ? normalizeUpstreamCommitSha(current.commitSha)
        : null;

  const requiresUpstreamPin = Boolean(
    lock.upstreamRepo ||
      lock.sourceTier === 'github_untrusted' ||
      lock.sourceTier === 'youtube_untrusted',
  );

  if (requiresUpstreamPin && !isValidPinnedCommitSha(lockedUpstreamSha)) {
    driftReasons.push(
      `unpinned_upstream_commit (lock entry lacks a valid pinned commit SHA '${lockedUpstreamSha}'; pin exact commit and re-approve)`,
    );
  } else if (requiresUpstreamPin && hasCurrentCommitField && !isValidPinnedCommitSha(currentUpstreamSha)) {
    driftReasons.push(
      `missing_current_upstream_commit (current upstream commit identifier '${currentUpstreamSha ?? 'missing'}' is unpinned; re-verify pinned commit)`,
    );
  } else if (currentUpstreamSha && lockedUpstreamSha && currentUpstreamSha !== lockedUpstreamSha) {
    driftReasons.push(
      `upstream_commit_drift (${lockedUpstreamSha.slice(0, 8)} → ${currentUpstreamSha.slice(0, 8)}; re-scan and human re-approval required)`,
    );
  }

  if (lock.skillSha256 && typeof current.skillMd === 'string') {
    const exactActual = sha256Hex(current.skillMd);
    const trimmedActual = sha256Hex(current.skillMd.trim());
    if (exactActual !== lock.skillSha256 && trimmedActual !== lock.skillSha256) {
      driftReasons.push('skill_text_drift (SKILL.md SHA-256 mismatch; re-scan and human re-approval required)');
    }
  }
  if (lock.mcpToolsSha256 && Array.isArray(current.tools)) {
    const actual = computeCanonicalToolsHash(current.tools);
    if (actual !== lock.mcpToolsSha256) {
      driftReasons.push('mcp_tools_drift (tool definition SHA-256 mismatch; re-scan and human re-approval required)');
    }
  }
  return {
    ok: driftReasons.length === 0,
    requiresRescanAndApproval: driftReasons.length > 0,
    driftReasons,
  };
}

/**
 * Parses /.well-known/ai-catalog.json (MCP 2026-07-28 Server Cards) as a static, crawlable trusted discovery source.
 */
export function parseAiCatalogJson(
  payload: unknown,
  originUrl: string,
  nowIso?: string,
): ServerCardEntry[] {
  if (!payload || typeof payload !== 'object') return [];
  const verifiedAt = nowIso ?? new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const obj = payload as Record<string, unknown>;
  const rawList = Array.isArray(obj.servers)
    ? obj.servers
    : Array.isArray(obj.items)
      ? obj.items
      : Array.isArray(obj.catalog)
        ? obj.catalog
        : obj.endpoint || obj.mcpEndpoint || obj.name
          ? [obj]
          : [];

  let origin = originUrl;
  try {
    origin = new URL(originUrl).origin;
  } catch {
    // keep raw
  }

  const results: ServerCardEntry[] = [];
  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const name = String(rec.name || rec.title || '').trim();
    if (!name) continue;
    const rawEndpoint = String(
      rec.mcpEndpoint || rec.endpoint || rec.url || `${origin}/mcp`,
    ).trim();
    const caps = (rec.capabilities && typeof rec.capabilities === 'object'
      ? (rec.capabilities as Record<string, unknown>)
      : {}) as Record<string, unknown>;
    const transport = (rec.transport && typeof rec.transport === 'object'
      ? (rec.transport as Record<string, unknown>)
      : {}) as Record<string, unknown>;

    const protocolVersion = String(
      rec.protocolVersion || rec.protocol_version || '2026-07-28',
    );
    const statelessHeaders =
      Boolean(transport.stateless) ||
      Boolean(rec.statelessHeaders) ||
      protocolVersion >= '2026-07-28';
    const skillsOverMcp =
      Boolean(caps.skills) ||
      Boolean(rec.skillsOverMcp) ||
      (Array.isArray(rec.skills) && rec.skills.length > 0);

    const toolsCount = Array.isArray(rec.tools)
      ? rec.tools.length
      : Number(rec.toolsCount || 0) || 0;
    const skillsCount = Array.isArray(rec.skills)
      ? rec.skills.length
      : Number(rec.skillsCount || 0) || 0;

    results.push({
      id: `card:${sha256Hex(`${origin}:${name}:${rawEndpoint}`).slice(0, 12)}`,
      name,
      description: String(rec.description || 'Verified MCP Server Card').slice(0, 220),
      origin,
      catalogUrl: `${origin}/.well-known/ai-catalog.json`,
      mcpEndpoint: rawEndpoint,
      protocolVersion,
      statelessHeaders,
      skillsOverMcp,
      verifiedAt,
      toolsCount,
      skillsCount,
    });
  }

  return results;
}

/**
 * Generates the per-server RAM & prompt-token cost report across active MCP servers, hibernated servers, and MCP-served skills.
 */
export function buildRamAndTokenReport(input: {
  activeMcps: Record<string, McpServerConfig>;
  disabledMcps: Record<string, McpServerConfig>;
  skills: Array<{ slug: string; name: string; content: string }>;
  lockfile: UnifiedLockfileStore;
}): {
  totalActiveRamMb: number;
  totalActivePromptTokens: number;
  rows: RamAndTokenServerRow[];
} {
  const rows: RamAndTokenServerRow[] = [];
  const lockIds = new Set(
    Object.values(input.lockfile.entries).map((e) => e.name.toLowerCase()),
  );

  for (const [name, cfg] of Object.entries(input.activeMcps)) {
    const ramMb = cfg.type === 'remote' ? 0 : Math.max(0, Number(cfg.ramEstimateMb || 65));
    const estToolCount = cfg.lockedTools?.length || (name === 'github' ? 14 : name === 'firecrawl' ? 6 : 5);
    const promptTokens = estToolCount * 165;
    rows.push({
      id: `mcp:active:${name}`,
      name,
      kind: cfg.type === 'remote' ? 'remote_mcp' : 'stdio_mcp',
      status: 'active',
      ramMb,
      promptTokens,
      locked: cfg.lockStatus === 'verified' || lockIds.has(name.toLowerCase()),
      sourceTier: cfg.type === 'remote' ? 'server_card_verified' : 'official_registry',
    });
  }

  for (const [name, cfg] of Object.entries(input.disabledMcps)) {
    const estToolCount = cfg.lockedTools?.length || 4;
    rows.push({
      id: `mcp:disabled:${name}`,
      name,
      kind: cfg.type === 'remote' ? 'remote_mcp' : 'stdio_mcp',
      status: 'hibernated',
      ramMb: 0,
      promptTokens: estToolCount * 165,
      locked: cfg.lockStatus === 'verified' || lockIds.has(name.toLowerCase()),
      sourceTier: cfg.type === 'remote' ? 'server_card_verified' : 'official_registry',
    });
  }

  for (const sk of input.skills) {
    // Progressive disclosure: only frontmatter (~40-90 tokens) is loaded upfront; full body is lazy-loaded via MCP skills/read
    const fmMatch = sk.content.match(/^\s*---\r?\n([\s\S]*?)\r?\n---/);
    const promptTokens = fmMatch ? estimateApproxTokens(fmMatch[1]) : Math.min(80, estimateApproxTokens(sk.content));
    rows.push({
      id: `skill:${sk.slug}`,
      name: `skill://${sk.slug}`,
      kind: 'mcp_skill',
      status: 'verified_skill',
      ramMb: 0,
      promptTokens,
      locked: lockIds.has(sk.slug.toLowerCase()) || lockIds.has(sk.name.toLowerCase()),
      sourceTier: 'server_card_verified',
    });
  }

  rows.sort((a, b) => b.ramMb - a.ramMb || b.promptTokens - a.promptTokens);

  const totalActiveRamMb = rows
    .filter((r) => r.status === 'active')
    .reduce((sum, r) => sum + r.ramMb, 0);
  const totalActivePromptTokens = rows
    .filter((r) => r.status === 'active' || r.status === 'verified_skill')
    .reduce((sum, r) => sum + r.promptTokens, 0);

  return { totalActiveRamMb, totalActivePromptTokens, rows };
}
