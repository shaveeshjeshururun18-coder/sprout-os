import { execFileSync } from 'node:child_process';
import { encode as encodeBpeO200k } from 'gpt-tokenizer';
import {
  invokePythonFailoverPolicy,
  type BackendName,
  type HealthSnapshot,
} from './routerEngine.ts';
import type { TelemetryStore } from './governance.ts';
import type {
  McpServerConfig,
  TreeFile,
  WorkspaceRuntimeState,
} from './types.ts';

export type MeasurementSource = 'measured' | 'heuristic_estimated' | 'estimated' | 'incomplete';

export interface CacheStats {
  entries: number;
  maxEntries: number;
  hits: number;
  misses: number;
  hitRatePct: number;
  estimatedMsSaved: number;
  measuredTokensSaved: number;
  estimatedTokensSaved: number;
  lastTtlMs: number | null;
  lastTtlSource: 'server_spec' | 'default_fallback' | null;
}

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
  ttlMs: number;
  ttlSource: 'server_spec' | 'default_fallback';
  estimatedCostMs: number;
  measuredTokens: number;
  estimatedTokens: number;
}

export type TokenCountingMethod = 'bpe_o200k_base' | 'bpe_heuristic';

function countHeuristicTokens(src: string): number {
  const pieces = src.match(/[A-Za-z0-9_]+|[^\sA-Za-z0-9_]/g);
  if (!pieces) return 0;
  let total = 0;
  for (const token of pieces) {
    total += token.length <= 6 ? 1 : Math.ceil(token.length / 4);
  }
  return total;
}

/**
 * Counts real model-aware BPE tokens (`o200k_base` via `gpt-tokenizer`) from live JSON tool schemas
 * or on-disk SKILL.md files. Falls back honestly to heuristic counting only if encoding throws.
 */
export function countTokensWithMethod(text: string): {
  tokens: number;
  method: TokenCountingMethod;
  source: 'measured' | 'heuristic_estimated';
} {
  const src = String(text || '');
  if (!src.trim()) {
    return { tokens: 0, method: 'bpe_o200k_base', source: 'measured' };
  }
  try {
    return {
      tokens: encodeBpeO200k(src).length,
      method: 'bpe_o200k_base',
      source: 'measured',
    };
  } catch {
    return {
      tokens: countHeuristicTokens(src),
      method: 'bpe_heuristic',
      source: 'heuristic_estimated',
    };
  }
}

export function countSchemaTokens(text: string): number {
  return countTokensWithMethod(text).tokens;
}

/**
 * Extracts MCP 2026-07-28 spec-native list cache TTL (`ttlMs`) from a server RPC response.
 * Checks `result.ttlMs`, `result._meta.cache.ttlMs`, and `result._meta.ttlMs`.
 * Returns `cacheable: false` when server explicitly requests `ttlMs === 0`.
 */
export function extractSpecListTtlMs(
  rpcResponse: unknown,
  defaultFallbackMs = 30_000,
): { ttlMs: number; source: 'server_spec' | 'default_fallback'; cacheable: boolean } {
  const resObj =
    rpcResponse && typeof rpcResponse === 'object' && 'result' in rpcResponse
      ? ((rpcResponse as { result?: unknown }).result as Record<string, unknown> | undefined)
      : (rpcResponse as Record<string, unknown> | undefined);

  const meta =
    resObj && typeof resObj._meta === 'object' && resObj._meta !== null
      ? (resObj._meta as Record<string, unknown>)
      : undefined;
  const metaCache =
    meta && typeof meta.cache === 'object' && meta.cache !== null
      ? (meta.cache as Record<string, unknown>)
      : undefined;

  const rawCandidates = [resObj?.ttlMs, metaCache?.ttlMs, meta?.ttlMs];
  for (const raw of rawCandidates) {
    if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 0) {
      if (raw === 0) {
        return { ttlMs: 0, source: 'server_spec', cacheable: false };
      }
      return {
        ttlMs: Math.max(100, Math.min(3_600_000, Math.round(raw))),
        source: 'server_spec',
        cacheable: true,
      };
    }
  }

  return {
    ttlMs: Math.max(100, Math.round(defaultFallbackMs)),
    source: 'default_fallback',
    cacheable: true,
  };
}

/**
 * Deterministically sorts MCP list responses (`tools`, `resources`, `prompts`, `skills`)
 * so LLM prompt caches stay valid across repeated list calls.
 */
export function normalizeDeterministicListOrder<T>(rpcResponse: T): T {
  if (!rpcResponse || typeof rpcResponse !== 'object') return rpcResponse;
  const root = rpcResponse as Record<string, unknown>;
  if (!root.result || typeof root.result !== 'object') return rpcResponse;

  const result = { ...(root.result as Record<string, unknown>) };

  if (Array.isArray(result.tools)) {
    result.tools = [...result.tools].sort((a, b) =>
      String((a as { name?: string })?.name || '').localeCompare(
        String((b as { name?: string })?.name || ''),
      ),
    );
  }
  if (Array.isArray(result.resources)) {
    result.resources = [...result.resources].sort((a, b) =>
      String((a as { uri?: string; name?: string })?.uri || (a as { name?: string })?.name || '').localeCompare(
        String((b as { uri?: string; name?: string })?.uri || (b as { name?: string })?.name || ''),
      ),
    );
  }
  if (Array.isArray(result.prompts)) {
    result.prompts = [...result.prompts].sort((a, b) =>
      String((a as { name?: string })?.name || '').localeCompare(
        String((b as { name?: string })?.name || ''),
      ),
    );
  }
  if (Array.isArray(result.skills)) {
    result.skills = [...result.skills].sort((a, b) =>
      String((a as { slug?: string; name?: string })?.slug || (a as { name?: string })?.name || '').localeCompare(
        String((b as { slug?: string; name?: string })?.slug || (b as { name?: string })?.name || ''),
      ),
    );
  }

  return {
    ...root,
    result,
  } as T;
}

/**
 * Bounded LRU + spec-native TTL cache inspired by Bifrost & mcpproxy-go progressive tool-catalog caching.
 */
export class AdaptiveResponseCache<T = unknown> {
  private readonly store = new Map<string, CacheEntry<T>>();
  private readonly maxEntries: number;
  private hits = 0;
  private misses = 0;
  private estimatedMsSaved = 0;
  private measuredTokensSaved = 0;
  private estimatedTokensSaved = 0;
  private lastTtlMs: number | null = null;
  private lastTtlSource: 'server_spec' | 'default_fallback' | null = null;

  constructor(maxEntries = 128) {
    this.maxEntries = Math.max(8, maxEntries);
  }

  get(key: string, nowMs = Date.now()): T | undefined {
    const hit = this.getWithMeta(key, nowMs);
    return hit ? hit.value : undefined;
  }

  getWithMeta(
    key: string,
    nowMs = Date.now(),
  ): { value: T; ttlMs: number; ttlSource: 'server_spec' | 'default_fallback'; remainingMs: number } | undefined {
    const hit = this.store.get(key);
    if (!hit) {
      this.misses += 1;
      return undefined;
    }
    if (hit.expiresAt <= nowMs) {
      this.store.delete(key);
      this.misses += 1;
      return undefined;
    }
    // Refresh LRU position
    this.store.delete(key);
    this.store.set(key, hit);
    this.hits += 1;
    this.estimatedMsSaved += hit.estimatedCostMs;
    this.measuredTokensSaved += hit.measuredTokens;
    this.estimatedTokensSaved += hit.estimatedTokens;
    return {
      value: hit.value,
      ttlMs: hit.ttlMs,
      ttlSource: hit.ttlSource,
      remainingMs: Math.max(0, hit.expiresAt - nowMs),
    };
  }

  set(
    key: string,
    value: T,
    ttlMs: number,
    meta: {
      estimatedCostMs?: number;
      estimatedTokens?: number;
      measuredTokens?: number;
      ttlSource?: 'server_spec' | 'default_fallback';
    } = {},
    nowMs = Date.now(),
  ): void {
    if (ttlMs <= 0) {
      this.store.delete(key);
      this.lastTtlMs = 0;
      this.lastTtlSource = meta.ttlSource ?? 'server_spec';
      return;
    }
    if (this.store.has(key)) {
      this.store.delete(key);
    } else if (this.store.size >= this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey !== undefined) {
        this.store.delete(oldestKey);
      }
    }
    const effectiveTtl = Math.max(100, Math.round(ttlMs));
    const ttlSource = meta.ttlSource ?? 'default_fallback';
    this.lastTtlMs = effectiveTtl;
    this.lastTtlSource = ttlSource;

    // Strictly separate real model-measured tokens from heuristic estimates (never alias)
    const measuredTokens =
      typeof meta.measuredTokens === 'number' && Number.isFinite(meta.measuredTokens)
        ? Math.max(0, Math.round(meta.measuredTokens))
        : 0;
    const estimatedTokens =
      typeof meta.estimatedTokens === 'number' && Number.isFinite(meta.estimatedTokens)
        ? Math.max(0, Math.round(meta.estimatedTokens))
        : 0;

    this.store.set(key, {
      value,
      expiresAt: nowMs + effectiveTtl,
      ttlMs: effectiveTtl,
      ttlSource,
      estimatedCostMs: Math.max(1, Math.round(meta.estimatedCostMs ?? 14)),
      measuredTokens,
      estimatedTokens,
    });
  }

  invalidate(prefix?: string): number {
    if (!prefix) {
      const count = this.store.size;
      this.store.clear();
      return count;
    }
    let removed = 0;
    for (const k of [...this.store.keys()]) {
      if (k.startsWith(prefix)) {
        this.store.delete(k);
        removed += 1;
      }
    }
    return removed;
  }

  stats(nowMs = Date.now()): CacheStats {
    for (const [k, v] of this.store.entries()) {
      if (v.expiresAt <= nowMs) this.store.delete(k);
    }
    const total = this.hits + this.misses;
    return {
      entries: this.store.size,
      maxEntries: this.maxEntries,
      hits: this.hits,
      misses: this.misses,
      hitRatePct: total === 0 ? 0 : Math.round((this.hits / total) * 100),
      estimatedMsSaved: this.estimatedMsSaved,
      measuredTokensSaved: this.measuredTokensSaved,
      estimatedTokensSaved: this.estimatedTokensSaved,
      lastTtlMs: this.lastTtlMs,
      lastTtlSource: this.lastTtlSource,
    };
  }
}

export interface AdaptiveBackendRank {
  backend: BackendName;
  score: number;
  eligible: boolean;
  reason: string;
  latencyMs: number;
}

/**
 * Delegates adaptive backend ranking to the single Python source of truth
 * (`gateway/failover_policy.py`) so Python and TypeScript never diverge.
 */
export function rankBackendsAdaptively(
  order: BackendName[],
  backends: Partial<Record<BackendName, HealthSnapshot>>,
  freeRamGb: number,
): AdaptiveBackendRank[] {
  return invokePythonFailoverPolicy<AdaptiveBackendRank[]>({
    op: 'rank_backends_adaptively',
    order,
    backends,
    freeRamGb,
  });
}

export interface SrtSandboxCommand {
  server: string;
  originalCommand: string;
  srtCommand: string;
  ramEstimateMb: number;
  usesVaultEnv: boolean;
  windowsPrerequisite: string;
}

export const SRT_PINNED_PACKAGE = '@anthropic-ai/sandbox-runtime@0.0.83';
export const SRT_WINDOWS_PREREQUISITE =
  `Windows support is alpha — run once in an elevated Administrator PowerShell: npx --yes ${SRT_PINNED_PACKAGE} windows-install`;

/**
 * Generates anthropic-experimental/sandbox-runtime (srt) confined launch commands
 * for every active stdio MCP server, including the Windows alpha elevated setup prerequisite.
 */
export function buildSrtConfinedCommands(
  mcpServers: Record<string, McpServerConfig>,
): SrtSandboxCommand[] {
  const out: SrtSandboxCommand[] = [];
  for (const [server, cfg] of Object.entries(mcpServers)) {
    if (cfg.type !== 'stdio' || !cfg.command) continue;
    const args = (cfg.args ?? []).join(' ');
    const originalCommand = `${cfg.command}${args ? ` ${args}` : ''}`.trim();
    const srtCommand = `npx --yes ${SRT_PINNED_PACKAGE} -- ${originalCommand}`;
    const usesVaultEnv = Boolean(
      cfg.env && Object.values(cfg.env).some((v) => String(v).startsWith('vault://')),
    );
    out.push({
      server,
      originalCommand,
      srtCommand,
      ramEstimateMb: cfg.ramEstimateMb || 0,
      usesVaultEnv,
      windowsPrerequisite: SRT_WINDOWS_PREREQUISITE,
    });
  }
  return out;
}

export interface RunningProcessSample {
  pid: number;
  rssMb: number;
  command: string;
}

export interface RunningProcessSampleResult {
  status: 'measured' | 'incomplete';
  platform: NodeJS.Platform;
  processes: RunningProcessSample[];
  reason?: string;
}

/**
 * Parses JSON output from Windows `Get-CimInstance Win32_Process` into RunningProcessSample rows.
 */
export function parseWindowsCimProcesses(rawJson: string): RunningProcessSample[] {
  const trimmed = String(rawJson || '').trim();
  if (!trimmed) return [];
  const parsed = JSON.parse(trimmed) as unknown;
  const list = Array.isArray(parsed) ? parsed : [parsed];
  const rows: RunningProcessSample[] = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const pid = Number(rec.ProcessId);
    const wsBytes = Number(rec.WorkingSetSize);
    const command = String(rec.CommandLine || rec.Name || '').trim();
    if (Number.isFinite(pid) && Number.isFinite(wsBytes) && command) {
      rows.push({
        pid,
        rssMb: Number((wsBytes / (1024 * 1024)).toFixed(1)),
        command,
      });
    }
  }
  return rows;
}

/**
 * Samples live OS process RSS/WorkingSet in MB using `Get-CimInstance Win32_Process` on Windows
 * or `ps` on POSIX hosts (safe execFileSync, no shell). Reports `status: 'incomplete'` on failure
 * instead of silently treating missing measurements as zero.
 */
export function sampleRunningOsProcessesWithStatus(): RunningProcessSampleResult {
  if (process.platform === 'win32') {
    try {
      const out = execFileSync(
        'powershell.exe',
        [
          '-NoProfile',
          '-Command',
          'Get-CimInstance Win32_Process | Select-Object ProcessId,WorkingSetSize,Name,CommandLine | ConvertTo-Json -Compress',
        ],
        { encoding: 'utf8', timeout: 3000, maxBuffer: 4 * 1024 * 1024 },
      );
      const rows = parseWindowsCimProcesses(out);
      return {
        status: rows.length > 0 ? 'measured' : 'incomplete',
        platform: process.platform,
        processes: rows,
        ...(rows.length === 0 ? { reason: 'Windows CIM returned no process rows.' } : {}),
      };
    } catch (err) {
      return {
        status: 'incomplete',
        platform: process.platform,
        processes: [],
        reason: err instanceof Error ? err.message : 'Windows CIM process query unavailable.',
      };
    }
  }
  try {
    const out = execFileSync('ps', ['-eo', 'pid=,rss=,args='], {
      encoding: 'utf8',
      timeout: 2000,
    });
    const rows: RunningProcessSample[] = [];
    for (const line of out.split(/\r?\n/)) {
      const m = line.trim().match(/^(\d+)\s+(\d+)\s+(.+)$/);
      if (!m) continue;
      const pid = Number(m[1]);
      const rssKb = Number(m[2]);
      const command = m[3];
      if (Number.isFinite(pid) && Number.isFinite(rssKb)) {
        rows.push({
          pid,
          rssMb: Number((rssKb / 1024).toFixed(1)),
          command,
        });
      }
    }
    return {
      status: rows.length > 0 ? 'measured' : 'incomplete',
      platform: process.platform,
      processes: rows,
      ...(rows.length === 0 ? { reason: 'POSIX ps returned no rows.' } : {}),
    };
  } catch (err) {
    return {
      status: 'incomplete',
      platform: process.platform,
      processes: [],
      reason: err instanceof Error ? err.message : 'OS process sampling unavailable.',
    };
  }
}

export function sampleRunningOsProcesses(): RunningProcessSample[] {
  return sampleRunningOsProcessesWithStatus().processes;
}

export interface ServerMeasurementRow {
  server: string;
  transport: 'stdio' | 'remote';
  ramMb: number;
  ramSource: MeasurementSource;
  pid: number | null;
  schemaTokens: number;
  schemaTokenSource: MeasurementSource;
}

export interface RealMeasurementSummary {
  hostProcessRssMb: number;
  hostProcessRssSource: 'measured';
  processTelemetryStatus: 'measured' | 'incomplete';
  tokenCountingMethod: TokenCountingMethod;
  activeMcpRamMb: number;
  activeMcpRamSource: MeasurementSource | 'mixed';
  measuredStdioProcessesCount: number;
  reclaimedRamMb: number;
  reclaimedRamSource: 'estimated';
  liveMcpSchemaTokens: number;
  liveMcpSchemaTokensSource: MeasurementSource;
  skillFrontmatterTokens: number;
  skillDeferredBodyTokens: number;
  skillTokensSource: MeasurementSource;
  disabledMcpTokensEstimated: number;
  serverRows: ServerMeasurementRow[];
}

export function measureServersAndSchemas(params: {
  mcpServers: Record<string, McpServerConfig>;
  disabledMcpServers: Record<string, McpServerConfig>;
  skillsOnDisk?: Array<{ slug: string; content: string }>;
  liveToolsListJson?: string;
  runningProcesses?: RunningProcessSample[];
  processTelemetryStatus?: 'measured' | 'incomplete';
  hostRssBytes?: number;
}): RealMeasurementSummary {
  const hostRssBytes = params.hostRssBytes ?? process.memoryUsage().rss;
  const hostProcessRssMb = Number((hostRssBytes / (1024 * 1024)).toFixed(1));
  const procs = params.runningProcesses ?? [];
  const processTelemetryStatus: 'measured' | 'incomplete' =
    params.processTelemetryStatus ?? (procs.length > 0 ? 'measured' : 'incomplete');

  const serverRows: ServerMeasurementRow[] = [];
  let measuredStdioProcessesCount = 0;
  let hasMeasuredActive = false;
  let hasEstimatedActive = false;

  for (const [server, cfg] of Object.entries(params.mcpServers)) {
    if (cfg.type === 'remote') {
      hasMeasuredActive = true;
      const estTokens = (cfg.lockedTools?.length || 4) * 165;
      serverRows.push({
        server,
        transport: 'remote',
        ramMb: 0,
        ramSource: 'measured',
        pid: null,
        schemaTokens: estTokens,
        schemaTokenSource: 'estimated',
      });
      continue;
    }

    // Match running stdio process by package/arg signature
    const signatures = (cfg.args ?? [])
      .map((a) => String(a).trim())
      .filter((a) => a.length >= 4 && !a.startsWith('-'));
    const match = procs.find((p) =>
      signatures.some((sig) => p.command.toLowerCase().includes(sig.toLowerCase())),
    );

    if (match) {
      measuredStdioProcessesCount += 1;
      hasMeasuredActive = true;
      serverRows.push({
        server,
        transport: 'stdio',
        ramMb: match.rssMb,
        ramSource: 'measured',
        pid: match.pid,
        schemaTokens: (cfg.lockedTools?.length || (server === 'github' ? 14 : 6)) * 165,
        schemaTokenSource: 'estimated',
      });
    } else {
      hasEstimatedActive = true;
      serverRows.push({
        server,
        transport: 'stdio',
        ramMb: cfg.ramEstimateMb || 0,
        ramSource: 'estimated',
        pid: null,
        schemaTokens: (cfg.lockedTools?.length || (server === 'github' ? 14 : 6)) * 165,
        schemaTokenSource: 'estimated',
      });
    }
  }

  // Real model-aware o200k_base BPE token count from live Chikkom Mission Control tools/list JSON
  const liveSchemaCount = params.liveToolsListJson
    ? countTokensWithMethod(params.liveToolsListJson)
    : null;
  const liveMcpSchemaTokens = liveSchemaCount ? liveSchemaCount.tokens : 0;
  const liveMcpSchemaTokensSource: MeasurementSource = liveSchemaCount
    ? liveSchemaCount.source
    : 'estimated';
  let observedTokenMethod: TokenCountingMethod = liveSchemaCount?.method ?? 'bpe_o200k_base';

  if (params.liveToolsListJson) {
    serverRows.unshift({
      server: 'chikkom-mission-control',
      transport: 'stdio',
      ramMb: hostProcessRssMb,
      ramSource: 'measured',
      pid: process.pid,
      schemaTokens: liveMcpSchemaTokens,
      schemaTokenSource: liveMcpSchemaTokensSource,
    });
  }

  // Real model-aware o200k_base BPE skill token count from on-disk SKILL.md files (frontmatter vs deferred body)
  let skillFrontmatterTokens = 0;
  let skillDeferredBodyTokens = 0;
  let skillTokensSource: MeasurementSource = 'estimated';

  if (params.skillsOnDisk && params.skillsOnDisk.length > 0) {
    skillTokensSource = 'measured';
    for (const sk of params.skillsOnDisk) {
      const fmMatch = sk.content.match(/^\s*---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
      if (fmMatch) {
        const fmRes = countTokensWithMethod(fmMatch[1]);
        const bodyRes = countTokensWithMethod(fmMatch[2]);
        skillFrontmatterTokens += fmRes.tokens;
        skillDeferredBodyTokens += bodyRes.tokens;
        if (fmRes.source !== 'measured' || bodyRes.source !== 'measured') {
          skillTokensSource = 'heuristic_estimated';
          observedTokenMethod = 'bpe_heuristic';
        }
      } else {
        const allRes = countTokensWithMethod(sk.content);
        const front = Math.min(60, allRes.tokens);
        skillFrontmatterTokens += front;
        skillDeferredBodyTokens += Math.max(0, allRes.tokens - front);
        if (allRes.source !== 'measured') {
          skillTokensSource = 'heuristic_estimated';
          observedTokenMethod = 'bpe_heuristic';
        }
      }
    }
  }

  const activeMcpRamMb = Number(
    serverRows
      .filter((r) => r.server !== 'chikkom-mission-control')
      .reduce((sum, r) => sum + r.ramMb, 0)
      .toFixed(1),
  );
  const reclaimedRamMb = Object.values(params.disabledMcpServers).reduce(
    (sum, c) => sum + (c.ramEstimateMb || 0),
    0,
  );
  const disabledMcpTokensEstimated = Object.keys(params.disabledMcpServers).length * 680;

  const activeMcpRamSource: MeasurementSource | 'mixed' =
    hasMeasuredActive && hasEstimatedActive
      ? 'mixed'
      : hasMeasuredActive
        ? 'measured'
        : processTelemetryStatus === 'incomplete'
          ? 'incomplete'
          : 'estimated';

  return {
    hostProcessRssMb,
    hostProcessRssSource: 'measured',
    processTelemetryStatus,
    tokenCountingMethod: observedTokenMethod,
    activeMcpRamMb,
    activeMcpRamSource,
    measuredStdioProcessesCount,
    reclaimedRamMb,
    reclaimedRamSource: 'estimated',
    liveMcpSchemaTokens,
    liveMcpSchemaTokensSource,
    skillFrontmatterTokens,
    skillDeferredBodyTokens,
    skillTokensSource,
    disabledMcpTokensEstimated,
    serverRows,
  };
}

export interface SkillPruningCandidate {
  slug: string;
  invocations: number;
  lastUsedAt: string;
  daysSinceLastUse: number;
  suggestedDemote: boolean;
  frontmatterTokens: number;
  bodyTokens: number;
  tokenSource: MeasurementSource;
}

export interface SkillPruningReport {
  inactiveDaysThreshold: number;
  evaluatedAt: string;
  totalActiveSkills: number;
  suggestedDemoteCount: number;
  reclaimableFrontmatterTokens: number;
  autoDeleteEnabled: false;
  candidates: SkillPruningCandidate[];
}

/**
 * Usage-based skill pruning analyzer:
 * Inspects last-used timestamps from telemetry.json (falling back to disk mtime) and suggests
 * demoting skills unused for >= N days (default 30). NEVER auto-deletes files.
 */
export function computeSkillPruningSuggestions(params: {
  graftedSkills: string[];
  telemetry: TelemetryStore;
  skillDiskMeta?: Record<string, { mtimeIso: string; frontmatterTokens: number; bodyTokens: number }>;
  inactiveDays?: number;
  nowMs?: number;
}): SkillPruningReport {
  const inactiveDays = Math.max(1, Math.min(365, Math.round(params.inactiveDays ?? 30)));
  const nowMs = params.nowMs ?? Date.now();
  const candidates: SkillPruningCandidate[] = [];

  for (const slug of params.graftedSkills) {
    const key = `skill:${slug}`;
    const entry = params.telemetry.items?.[key];
    const disk = params.skillDiskMeta?.[slug];
    const lastUsedAt =
      entry?.last_used_at ||
      disk?.mtimeIso ||
      new Date(nowMs).toISOString().slice(0, 10);
    const parsedMs = Date.parse(lastUsedAt);
    const daysSinceLastUse = Number.isFinite(parsedMs)
      ? Math.max(0, Math.floor((nowMs - parsedMs) / 86_400_000))
      : 0;

    const invocations = entry?.invocations ?? 0;
    const suggestedDemote = daysSinceLastUse >= inactiveDays;
    const frontmatterTokens = disk ? disk.frontmatterTokens : 45;
    const bodyTokens = disk ? disk.bodyTokens : 320;

    candidates.push({
      slug,
      invocations,
      lastUsedAt,
      daysSinceLastUse,
      suggestedDemote,
      frontmatterTokens,
      bodyTokens,
      tokenSource: disk ? 'measured' : 'estimated',
    });
  }

  candidates.sort(
    (a, b) =>
      Number(b.suggestedDemote) - Number(a.suggestedDemote) ||
      b.daysSinceLastUse - a.daysSinceLastUse ||
      a.slug.localeCompare(b.slug),
  );

  const suggested = candidates.filter((c) => c.suggestedDemote);
  return {
    inactiveDaysThreshold: inactiveDays,
    evaluatedAt: new Date(nowMs).toISOString().replace(/\.\d{3}Z$/, 'Z'),
    totalActiveSkills: candidates.length,
    suggestedDemoteCount: suggested.length,
    reclaimableFrontmatterTokens: suggested.reduce((s, c) => s + c.frontmatterTokens, 0),
    autoDeleteEnabled: false,
    candidates,
  };
}

export interface EfficiencyRecommendation {
  id: string;
  title: string;
  sourceRepo: string;
  savingsLabel: string;
  status: 'active' | 'opportunity';
  detail: string;
}

export interface EfficiencyReport {
  efficiencyScore: number;
  activeStdioCount: number;
  stdioCap: number;
  activeRamMb: number;
  reclaimedRamMb: number;
  zeroRamSkillsCount: number;
  remoteMcpCount: number;
  deferredPromptTokensSaved: number;
  deferredPromptTokensSource: MeasurementSource;
  lockedSkillsCount: number;
  cacheStats: CacheStats;
  measurements: RealMeasurementSummary;
  srtCommands: SrtSandboxCommand[];
  adaptiveRoutingOrder: AdaptiveBackendRank[];
  poweredByEngines: EfficiencyRecommendation[];
}

export function computeEfficiencyReport(params: {
  runtimeState: WorkspaceRuntimeState;
  tree: TreeFile;
  lockedCount: number;
  secretsClean: boolean;
  cacheStats: CacheStats;
  routerOrder: BackendName[];
  routerBackends: Partial<Record<BackendName, HealthSnapshot>>;
  freeRamGb: number;
  skillsOnDisk?: Array<{ slug: string; content: string }>;
  liveToolsListJson?: string;
  runningProcesses?: RunningProcessSample[];
  hostRssBytes?: number;
}): EfficiencyReport {
  const {
    runtimeState,
    tree,
    lockedCount,
    secretsClean,
    cacheStats,
    routerOrder,
    routerBackends,
    freeRamGb,
  } = params;

  const activeEntries = Object.entries(runtimeState.mcpServers);
  const disabledEntries = Object.entries(runtimeState.mcpServersDisabled);

  const activeStdioCount = activeEntries.filter(([, c]) => c.type === 'stdio').length;
  const remoteMcpCount = activeEntries.filter(([, c]) => c.type === 'remote').length;
  const zeroRamSkillsCount = runtimeState.graftedSkills.length;

  const measurements = measureServersAndSchemas({
    mcpServers: runtimeState.mcpServers,
    disabledMcpServers: runtimeState.mcpServersDisabled,
    skillsOnDisk: params.skillsOnDisk,
    liveToolsListJson: params.liveToolsListJson,
    runningProcesses: params.runningProcesses,
    hostRssBytes: params.hostRssBytes,
  });

  const activeRamMb = measurements.activeMcpRamMb;
  const reclaimedRamMb = measurements.reclaimedRamMb;

  // Use measured deferred skill body tokens when skillsOnDisk is supplied; fallback to estimate otherwise
  const deferredPromptTokensSaved =
    measurements.skillTokensSource === 'measured'
      ? measurements.skillDeferredBodyTokens
      : zeroRamSkillsCount * 420 + disabledEntries.length * 680;
  const deferredPromptTokensSource: MeasurementSource = measurements.skillTokensSource;

  const stdioScore = activeStdioCount <= 5 ? 25 : Math.max(0, 25 - (activeStdioCount - 5) * 8);
  const zeroRamRatio =
    zeroRamSkillsCount + activeStdioCount === 0
      ? 1
      : zeroRamSkillsCount / (zeroRamSkillsCount + activeStdioCount);
  const zeroRamScore = Math.round(zeroRamRatio * 25);
  const lockCoverageScore = Math.min(20, Math.round((lockedCount / Math.max(1, 10)) * 20));
  const secretScore = secretsClean ? 15 : 0;
  const remoteAndCacheScore = Math.min(
    15,
    remoteMcpCount * 3 + (cacheStats.hits > 0 ? Math.min(6, Math.round(cacheStats.hitRatePct / 15)) : 4),
  );
  const efficiencyScore = Math.min(
    100,
    stdioScore + zeroRamScore + lockCoverageScore + secretScore + remoteAndCacheScore,
  );

  const srtCommands = buildSrtConfinedCommands(runtimeState.mcpServers);
  const adaptiveRoutingOrder = rankBackendsAdaptively(routerOrder, routerBackends, freeRamGb);

  const liveCount = tree.counts?.ALREADY_LIVE ?? 0;

  const poweredByEngines: EfficiencyRecommendation[] = [
    {
      id: 'bifrost-adaptive-router',
      title: 'Adaptive Failover & Spec-Native List Cache',
      sourceRepo: 'maximhq/bifrost + smart-mcp-proxy/mcpproxy-go + MCP 2026-07-28',
      savingsLabel: `${cacheStats.hitRatePct}% hit · ${cacheStats.lastTtlMs ? `${Math.round(cacheStats.lastTtlMs / 1000)}s ${cacheStats.lastTtlSource === 'server_spec' ? 'spec TTL' : 'default'}` : 'deterministic order'}`,
      status: 'active',
      detail: `Single Python failover policy ranks ${routerOrder.length} free/local backends; MCP list cache honors server ttlMs and keeps tool order deterministic.`,
    },
    {
      id: 'prismor-hol-firewall',
      title: 'Default-Deny Tool Permissions & HITL Guard',
      sourceRepo: 'prismorsec/prismor + hashgraph-online/hol-guard',
      savingsLabel: 'default-deny unknown tools',
      status: 'active',
      detail: 'Declared tool-tier registry pauses undeclared/unknown tools for exact-call human approval and blocks obfuscated shell pipes, Unicode smuggling, and poisoned tool outputs.',
    },
    {
      id: 'toolprint-cisco-verifier',
      title: 'SHA-256 + Upstream Commit Lockfile Verifier',
      sourceRepo: 'jestatsio/toolprint + cisco-ai-defense/skill-scanner',
      savingsLabel: `${lockedCount} upstream-pinned · ${zeroRamSkillsCount} skills`,
      status: 'active',
      detail: 'Verifies exact on-disk SKILL.md SHA-256 and pinned upstream GitHub commit SHA; flags drift and requires re-scan + human re-approval.',
    },
    {
      id: 'srt-stdio-confinement',
      title: 'Stdio MCP OS Sandbox Confinement (srt)',
      sourceRepo: 'anthropic-experimental/sandbox-runtime',
      savingsLabel: `${srtCommands.length} stdio cmds · Win alpha prereq`,
      status: 'active',
      detail: `Wraps active stdio servers in pinned ${SRT_PINNED_PACKAGE} with Windows elevated windows-install prerequisite and doctor preflight.`,
    },
    {
      id: 'cli-anything-zero-ram',
      title: 'Measured RAM/Token Telemetry & Usage Pruning',
      sourceRepo: 'hkuds/cli-anything + upstash/context7 + safishamsi/graphify',
      savingsLabel: `${measurements.hostProcessRssMb} MB host RSS (measured) · ${(deferredPromptTokensSaved / 1000).toFixed(1)}k deferred (${deferredPromptTokensSource})`,
      status: 'active',
      detail: `${liveCount} Live capabilities with ${zeroRamSkillsCount} zero-RAM skills, ${remoteMcpCount} remote HTTPS MCPs, and usage-based skill demotion suggestions.`,
    },
  ];

  return {
    efficiencyScore,
    activeStdioCount,
    stdioCap: 5,
    activeRamMb,
    reclaimedRamMb,
    zeroRamSkillsCount,
    remoteMcpCount,
    deferredPromptTokensSaved,
    deferredPromptTokensSource,
    lockedSkillsCount: lockedCount,
    cacheStats,
    measurements,
    srtCommands,
    adaptiveRoutingOrder,
    poweredByEngines,
  };
}
