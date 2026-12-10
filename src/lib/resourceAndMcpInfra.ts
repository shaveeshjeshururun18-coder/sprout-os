import { execFileSync } from 'node:child_process';
import type { MeasurementSource } from './efficiencyEngine.ts';
import type { DeclaredToolTier, ToolRiskTier } from './runtimePolicyEngine.ts';
import type { RevocationStore, SupplyChainReport } from './securityOpsEngine.ts';
import type { McpServerConfig, TreeFile, WorkspaceRuntimeState } from './types.ts';

// ── Live Per-Process CPU% + RAM Telemetry & Runtime Behavior Monitor (Falco + Prometheus inspired) ──

export interface LiveProcessTelemetry {
  pid: number;
  rssMb: number;
  cpuPct: number | null;
  cpuStatus?: 'measured' | 'unavailable';
  elapsed: string;
  command: string;
}

export interface MemoryTrendSample {
  timestampMs: number;
  hostRssMb: number;
  freeRamGb: number;
}

export interface RuntimeBehaviorAnomaly {
  id: string;
  severity: 'warn' | 'high' | 'critical';
  code: string;
  pid: number | null;
  processHint: string;
  detail: string;
}

const SUSPICIOUS_PROCESS_RULES: Array<{
  code: string;
  severity: 'high' | 'critical';
  re: RegExp;
  detail: string;
}> = [
  {
    code: 'suspicious_shell_pipe_process',
    severity: 'critical',
    re: /\b(?:curl|wget)\b[^|\n]*\|\s*(?:sh|bash|zsh|python3?|node)\b/i,
    detail: 'Live OS process matches remote download-and-execute shell pipe signature.',
  },
  {
    code: 'reverse_shell_netcat',
    severity: 'critical',
    re: /\b(?:nc|ncat|netcat)\b[^\n]*(?:-e\s+(?:\/bin\/)?(?:sh|bash)|-c\s+)|\/dev\/tcp\//i,
    detail: 'Live OS process matches reverse-shell or raw TCP socket command signature.',
  },
  {
    code: 'encoded_powershell_process',
    severity: 'high',
    re: /\bpowershell(?:\.exe)?\b[^\n]*(?:-enc(?:odedcommand)?\b|-e\s+[A-Za-z0-9+/=]{16,})/i,
    detail: 'Live OS process invokes encoded PowerShell command execution.',
  },
  {
    code: 'crypto_miner_binary',
    severity: 'critical',
    re: /\b(?:xmrig|ethminer|t-rex|nbminer|lolminer|stratum\+tcp)\b/i,
    detail: 'Live OS process matches unauthorized crypto-mining binary or stratum pool.',
  },
];

export interface LiveProcessTelemetryResult {
  status: 'measured' | 'incomplete';
  platform: NodeJS.Platform;
  processes: LiveProcessTelemetry[];
  reason?: string;
}

/**
 * Windows PowerShell CIM query joining Win32_Process with Win32_PerfFormattedData_PerfProc_Process
 * so CPU utilization is genuinely measured (normalized by logical core count) and missing counters
 * are emitted as $null rather than fabricated zeros.
 */
export const WINDOWS_PROCESS_TELEMETRY_PS_COMMAND =
  '$cpus = [Math]::Max(1, [Environment]::ProcessorCount); ' +
  '$perf = @{}; ' +
  'try { Get-CimInstance Win32_PerfFormattedData_PerfProc_Process | ForEach-Object { ' +
  'if ($null -ne $_.IDProcess -and $null -ne $_.PercentProcessorTime) { ' +
  '$perf[[int]$_.IDProcess] = [Math]::Round(([double]$_.PercentProcessorTime / $cpus), 1) ' +
  '} } } catch {}; ' +
  'Get-CimInstance Win32_Process | ForEach-Object { ' +
  '$p = [int]$_.ProcessId; ' +
  '[PSCustomObject]@{ ProcessId = $p; WorkingSetSize = $_.WorkingSetSize; Name = $_.Name; ' +
  'CommandLine = $_.CommandLine; CreationDate = $_.CreationDate; ' +
  'PercentProcessorTime = if ($perf.ContainsKey($p)) { $perf[$p] } else { $null } } ' +
  '} | ConvertTo-Json -Compress';

export function parseWindowsLiveProcessTelemetry(rawJson: string): LiveProcessTelemetry[] {
  const trimmed = String(rawJson || '').trim();
  if (!trimmed) return [];
  const parsed = JSON.parse(trimmed) as unknown;
  const list = Array.isArray(parsed) ? parsed : [parsed];
  const rows: LiveProcessTelemetry[] = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const pid = Number(rec.ProcessId);
    const wsBytes = Number(rec.WorkingSetSize);
    const command = String(rec.CommandLine || rec.Name || '').trim();
    const rawCpu = rec.PercentProcessorTime;
    const hasCpu =
      rawCpu !== null &&
      rawCpu !== undefined &&
      rawCpu !== '' &&
      Number.isFinite(Number(rawCpu)) &&
      Number(rawCpu) >= 0;
    const cpuPct = hasCpu ? Number(Number(rawCpu).toFixed(1)) : null;

    if (Number.isFinite(pid) && Number.isFinite(wsBytes) && command) {
      rows.push({
        pid,
        rssMb: Number((wsBytes / (1024 * 1024)).toFixed(1)),
        cpuPct,
        cpuStatus: hasCpu ? 'measured' : 'unavailable',
        elapsed: String(rec.CreationDate || 'win-cim'),
        command,
      });
    }
  }
  rows.sort((a, b) => b.rssMb - a.rssMb || (b.cpuPct ?? -1) - (a.cpuPct ?? -1));
  return rows;
}

export function sampleLiveProcessTelemetryWithStatus(opts?: {
  platform?: NodeJS.Platform;
  execFn?: (file: string, args: string[], options: { encoding: 'utf8'; timeout: number; maxBuffer?: number }) => string;
}): LiveProcessTelemetryResult {
  const platform = opts?.platform ?? process.platform;
  const runExec =
    opts?.execFn ??
    ((file: string, args: string[], options: { encoding: 'utf8'; timeout: number; maxBuffer?: number }) =>
      execFileSync(file, args, options));

  if (platform === 'win32') {
    try {
      const out = runExec(
        'powershell.exe',
        ['-NoProfile', '-Command', WINDOWS_PROCESS_TELEMETRY_PS_COMMAND],
        { encoding: 'utf8', timeout: 4000, maxBuffer: 4 * 1024 * 1024 },
      );
      const rows = parseWindowsLiveProcessTelemetry(out);
      return {
        status: rows.length > 0 ? 'measured' : 'incomplete',
        platform,
        processes: rows,
        ...(rows.length === 0 ? { reason: 'Windows CIM returned no live processes.' } : {}),
      };
    } catch (err) {
      return {
        status: 'incomplete',
        platform,
        processes: [],
        reason: err instanceof Error ? err.message : 'Windows CIM query unavailable.',
      };
    }
  }
  try {
    const out = runExec('ps', ['-eo', 'pid=,rss=,pcpu=,etime=,args='], {
      encoding: 'utf8',
      timeout: 2000,
    });
    const rows: LiveProcessTelemetry[] = [];
    for (const line of out.split(/\r?\n/)) {
      const m = line.trim().match(/^(\d+)\s+(\d+)\s+([0-9.]+)\s+(\S+)\s+(.+)$/);
      if (!m) continue;
      const pid = Number(m[1]);
      const rssKb = Number(m[2]);
      const cpuPct = Number(m[3]);
      if (Number.isFinite(pid) && Number.isFinite(rssKb) && Number.isFinite(cpuPct)) {
        rows.push({
          pid,
          rssMb: Number((rssKb / 1024).toFixed(1)),
          cpuPct: Number(cpuPct.toFixed(1)),
          cpuStatus: 'measured',
          elapsed: m[4],
          command: m[5],
        });
      }
    }
    rows.sort((a, b) => b.rssMb - a.rssMb || (b.cpuPct ?? -1) - (a.cpuPct ?? -1));
    return {
      status: rows.length > 0 ? 'measured' : 'incomplete',
      platform,
      processes: rows,
      ...(rows.length === 0 ? { reason: 'POSIX ps returned no live processes.' } : {}),
    };
  } catch (err) {
    return {
      status: 'incomplete',
      platform,
      processes: [],
      reason: err instanceof Error ? err.message : 'Process telemetry unavailable.',
    };
  }
}

export function sampleLiveProcessTelemetry(): LiveProcessTelemetry[] {
  return sampleLiveProcessTelemetryWithStatus().processes;
}

export class ResourceHistoryRing {
  private readonly samples: MemoryTrendSample[] = [];
  private readonly maxSamples: number;

  constructor(maxSamples = 30) {
    this.maxSamples = Math.max(5, maxSamples);
  }

  record(hostRssMb: number, freeRamGb: number, nowMs = Date.now()): void {
    const last = this.samples[this.samples.length - 1];
    // Deduplicate burst samples within 5 seconds
    if (last && nowMs - last.timestampMs < 5_000) return;
    this.samples.push({ timestampMs: nowMs, hostRssMb, freeRamGb });
    if (this.samples.length > this.maxSamples) {
      this.samples.shift();
    }
  }

  list(): MemoryTrendSample[] {
    return [...this.samples];
  }
}

export function detectRuntimeBehaviorAnomalies(
  processes: LiveProcessTelemetry[],
  history: MemoryTrendSample[],
  freeRamGb: number,
): RuntimeBehaviorAnomaly[] {
  const anomalies: RuntimeBehaviorAnomaly[] = [];

  for (const proc of processes) {
    for (const rule of SUSPICIOUS_PROCESS_RULES) {
      if (rule.re.test(proc.command)) {
        anomalies.push({
          id: `${rule.code}-${proc.pid}`,
          severity: rule.severity,
          code: rule.code,
          pid: proc.pid,
          processHint: proc.command.slice(0, 110),
          detail: rule.detail,
        });
      }
    }
    if (proc.rssMb >= 1024) {
      anomalies.push({
        id: `high-rss-${proc.pid}`,
        severity: 'warn',
        code: 'process_high_ram',
        pid: proc.pid,
        processHint: proc.command.slice(0, 110),
        detail: `Single process consuming ${proc.rssMb} MB RSS on an 8 GB budget host.`,
      });
    }
  }

  if (freeRamGb < 2.0) {
    anomalies.push({
      id: 'ram-below-floor',
      severity: 'high',
      code: 'ram_contention_below_2gb',
      pid: null,
      processHint: 'Host Memory',
      detail: `Free RAM (${freeRamGb.toFixed(2)} GB) is below the 2.0 GB safety floor; local Ollama models are gated off.`,
    });
  }

  // Memory leak slope detector: flag if host RSS climbed > 80 MB monotonically over >= 4 samples
  if (history.length >= 4) {
    const recent = history.slice(-5);
    let monotonic = true;
    for (let i = 1; i < recent.length; i += 1) {
      if (recent[i].hostRssMb <= recent[i - 1].hostRssMb) {
        monotonic = false;
        break;
      }
    }
    const deltaMb = Number((recent[recent.length - 1].hostRssMb - recent[0].hostRssMb).toFixed(1));
    if (monotonic && deltaMb >= 80) {
      anomalies.push({
        id: 'host-rss-leak-slope',
        severity: 'warn',
        code: 'memory_leak_trend',
        pid: process.pid,
        processHint: 'Sprout-OS Host Process',
        detail: `Host process RSS grew monotonically by +${deltaMb} MB across the last ${recent.length} samples.`,
      });
    }
  }

  return anomalies;
}

// ── Pre-Launch RAM Prediction & Resource Intelligence (8 GB Laptop Engine) ──

export interface ServerLaunchPrediction {
  server: string;
  transport: 'stdio' | 'remote';
  estimatedRamMb: number;
  ramSource: MeasurementSource;
  projectedFreeRamGb: number;
  projectedStdioCount: number;
  verdict: 'safe' | 'warn_tight' | 'block_cap_or_ram';
  reason: string;
}

export function predictServerLaunchImpact(params: {
  server: string;
  config: McpServerConfig;
  freeRamGb: number;
  activeStdioCount: number;
  stdioCap?: number;
}): ServerLaunchPrediction {
  const cap = params.stdioCap ?? 5;
  const isStdio = params.config.type === 'stdio';
  const estimatedRamMb = isStdio ? params.config.ramEstimateMb || 120 : 0;
  const projectedFreeRamGb = Number(
    Math.max(0, params.freeRamGb - estimatedRamMb / 1024).toFixed(2),
  );
  const projectedStdioCount = params.activeStdioCount + (isStdio ? 1 : 0);

  if (isStdio && projectedStdioCount > cap) {
    return {
      server: params.server,
      transport: params.config.type,
      estimatedRamMb,
      ramSource: 'estimated',
      projectedFreeRamGb,
      projectedStdioCount,
      verdict: 'block_cap_or_ram',
      reason: `Would exceed the ${cap}-server stdio cap (${projectedStdioCount}/${cap}). Hibernate an active server first.`,
    };
  }
  if (projectedFreeRamGb < 2.0) {
    return {
      server: params.server,
      transport: params.config.type,
      estimatedRamMb,
      ramSource: isStdio ? 'estimated' : 'measured',
      projectedFreeRamGb,
      projectedStdioCount,
      verdict: 'block_cap_or_ram',
      reason: `Projected free RAM (${projectedFreeRamGb} GB) would drop below the 2.0 GB safety floor.`,
    };
  }
  if (projectedFreeRamGb < 2.5) {
    return {
      server: params.server,
      transport: params.config.type,
      estimatedRamMb,
      ramSource: isStdio ? 'estimated' : 'measured',
      projectedFreeRamGb,
      projectedStdioCount,
      verdict: 'warn_tight',
      reason: `Launchable, but leaves tight RAM margin (${projectedFreeRamGb} GB free).`,
    };
  }
  return {
    server: params.server,
    transport: params.config.type,
    estimatedRamMb,
    ramSource: isStdio ? 'estimated' : 'measured',
    projectedFreeRamGb,
    projectedStdioCount,
    verdict: 'safe',
    reason: isStdio
      ? `Safe to launch (${projectedFreeRamGb} GB free projected, ${projectedStdioCount}/${cap} stdio).`
      : 'Remote HTTPS MCP adds 0 MB local stdio RAM.',
  };
}

export interface ResourceIntelligenceReport {
  sampledAt: string;
  /** Resident Set Size of the Sprout-OS Node control-plane process only (not host-wide total). */
  sproutProcessRssMb: number;
  sproutProcessRssSource: 'measured';
  /** @deprecated Backward-compatible alias for sproutProcessRssMb. */
  hostProcessRssMb: number;
  /** @deprecated Backward-compatible alias for sproutProcessRssSource. */
  hostProcessRssSource: 'measured';
  /** Aggregate RSS of live sampled OS processes, or null when sampler is incomplete. */
  sampledProcessesRssMb: number | null;
  processSamplingCoverage: string;
  processSamplerReason?: string;
  osMemorySource: 'measured';
  freeRamGb: number;
  totalRamGb: number;
  ramPressureLevel: 'nominal' | 'elevated' | 'critical';
  adaptiveConcurrencyLimit: number;
  recommendedModelTier: {
    tier: 'cloud_free_only' | 'local_small_1_5b_3b' | 'local_7b_q4_eligible';
    label: string;
    reason: string;
    status: 'estimated_not_benchmarked';
    confidence: 'low' | 'medium';
    assumptions: string[];
  };
  topProcesses: LiveProcessTelemetry[];
  processTelemetrySource: MeasurementSource | 'incomplete';
  history: MemoryTrendSample[];
  anomalies: RuntimeBehaviorAnomaly[];
  launchPredictions: ServerLaunchPrediction[];
}

export function computeResourceIntelligence(params: {
  freeRamGb: number;
  totalRamGb: number;
  hostRssMb?: number;
  sproutProcessRssMb?: number;
  processes: LiveProcessTelemetry[];
  processSamplerStatus?: 'measured' | 'incomplete';
  processSamplerReason?: string;
  history: MemoryTrendSample[];
  activeMcpServers: Record<string, McpServerConfig>;
  disabledMcpServers: Record<string, McpServerConfig>;
}): ResourceIntelligenceReport {
  const free = params.freeRamGb;
  const sproutRssMb = params.sproutProcessRssMb ?? params.hostRssMb ?? 0;
  const ramPressureLevel: 'nominal' | 'elevated' | 'critical' =
    free < 2.0 ? 'critical' : free < 2.8 ? 'elevated' : 'nominal';

  const adaptiveConcurrencyLimit = free < 2.0 ? 1 : free < 3.0 ? 2 : free < 4.5 ? 3 : 4;

  const baseAssumptions = [
    'Estimated from free RAM only (not benchmarked on this host)',
    'Assumes ~4K context window & Q4_K_M quantization KV-cache overhead',
    'GPU/VRAM availability and concurrent OS memory spikes are unmeasured',
  ];

  const recommendedModelTier =
    free < 2.0
      ? {
          tier: 'cloud_free_only' as const,
          label: 'Estimated: Remote Free Cloud Only (Not Benchmarked Locally)',
          reason: `Estimated constraint: free RAM (${free.toFixed(2)} GB) is below 2.0 GB — local Ollama models are gated off to reduce OOM risk.`,
          status: 'estimated_not_benchmarked' as const,
          confidence: 'medium' as const,
          assumptions: baseAssumptions,
        }
      : free < 3.2
        ? {
            tier: 'local_small_1_5b_3b' as const,
            label: 'Estimated Range: 1.5B–3B Q4 (Not Benchmarked on This Host)',
            reason: `Estimated fit range: ${free.toFixed(2)} GB free RAM may fit a 1.5B–3B Q4 model at 4K context; actual suitability depends on KV cache, runtime overhead, VRAM, and concurrent apps.`,
            status: 'estimated_not_benchmarked' as const,
            confidence: 'low' as const,
            assumptions: baseAssumptions,
          }
        : {
            tier: 'local_7b_q4_eligible' as const,
            label: 'Estimated Range: Up to 7B Q4 Candidate (Not Benchmarked on This Host)',
            reason: `Estimated fit range: ${free.toFixed(2)} GB free RAM is projected for 3B–7B Q4 trials at 4K context; run a measured launch test before relying on local inference.`,
            status: 'estimated_not_benchmarked' as const,
            confidence: 'low' as const,
            assumptions: baseAssumptions,
          };

  const activeStdioCount = Object.values(params.activeMcpServers).filter(
    (s) => s.type === 'stdio',
  ).length;

  const launchPredictions = Object.entries(params.disabledMcpServers)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([server, config]) =>
      predictServerLaunchImpact({
        server,
        config,
        freeRamGb: free,
        activeStdioCount,
        stdioCap: 5,
      }),
    );

  const anomalies = detectRuntimeBehaviorAnomalies(params.processes, params.history, free);
  const samplerMeasured =
    params.processes.length > 0 && params.processSamplerStatus !== 'incomplete';
  const sampledProcessesRssMb = samplerMeasured
    ? Number(params.processes.reduce((sum, p) => sum + p.rssMb, 0).toFixed(1))
    : null;
  const processSamplingCoverage = samplerMeasured
    ? `${params.processes.length} live process(es) sampled`
    : params.processSamplerReason || 'Incomplete: OS process sampler returned no process rows';

  return {
    sampledAt: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
    sproutProcessRssMb: sproutRssMb,
    sproutProcessRssSource: 'measured',
    hostProcessRssMb: sproutRssMb,
    hostProcessRssSource: 'measured',
    sampledProcessesRssMb,
    processSamplingCoverage,
    ...(params.processSamplerReason ? { processSamplerReason: params.processSamplerReason } : {}),
    osMemorySource: 'measured',
    freeRamGb: free,
    totalRamGb: params.totalRamGb,
    ramPressureLevel,
    adaptiveConcurrencyLimit,
    recommendedModelTier,
    topProcesses: params.processes.slice(0, 10),
    processTelemetrySource: samplerMeasured ? 'measured' : 'incomplete',
    history: params.history,
    anomalies,
    launchPredictions,
  };
}

// ── Next-Gen MCP Infrastructure: Per-Tool Rate Limiting, Request Deduplication & Server Health ──

const TIER_RATE_LIMITS_PER_MIN: Record<ToolRiskTier, number> = {
  READ_ONLY: 60,
  WORKSPACE_WRITE: 20,
  NETWORK_EGRESS: 15,
  DESTRUCTIVE: 5,
  UNKNOWN: 10,
};

export interface RateLimitCheckResult {
  allowed: boolean;
  toolName: string;
  tier: ToolRiskTier;
  limitPerMinute: number;
  remaining: number;
  retryAfterMs: number;
}

export class McpToolRateLimiter {
  private readonly windows = new Map<string, number[]>();
  private totalThrottled = 0;

  check(
    toolName: string,
    tier: ToolRiskTier,
    nowMs = Date.now(),
    overrideLimit?: number,
  ): RateLimitCheckResult {
    const key = toolName.trim().toLowerCase() || 'unknown';
    const limit = Math.max(1, overrideLimit ?? TIER_RATE_LIMITS_PER_MIN[tier] ?? 10);
    const cutoff = nowMs - 60_000;
    const prev = (this.windows.get(key) ?? []).filter((ts) => ts > cutoff);

    if (prev.length >= limit) {
      this.windows.set(key, prev);
      this.totalThrottled += 1;
      const oldest = prev[0] ?? nowMs;
      return {
        allowed: false,
        toolName: key,
        tier,
        limitPerMinute: limit,
        remaining: 0,
        retryAfterMs: Math.max(1000, oldest + 60_000 - nowMs),
      };
    }

    prev.push(nowMs);
    this.windows.set(key, prev);
    return {
      allowed: true,
      toolName: key,
      tier,
      limitPerMinute: limit,
      remaining: Math.max(0, limit - prev.length),
      retryAfterMs: 0,
    };
  }

  stats(nowMs = Date.now()): {
    activeTrackedTools: number;
    totalThrottled: number;
    tierLimits: Readonly<Record<DeclaredToolTier | 'UNKNOWN', number>>;
  } {
    const cutoff = nowMs - 60_000;
    let activeTrackedTools = 0;
    for (const [k, list] of this.windows.entries()) {
      const fresh = list.filter((ts) => ts > cutoff);
      if (fresh.length === 0) {
        this.windows.delete(k);
      } else {
        this.windows.set(k, fresh);
        activeTrackedTools += 1;
      }
    }
    return {
      activeTrackedTools,
      totalThrottled: this.totalThrottled,
      tierLimits: TIER_RATE_LIMITS_PER_MIN,
    };
  }
}

export class McpRequestDeduplicator<T = unknown> {
  private readonly recent = new Map<string, { value: T; expiresAt: number }>();
  private dedupedHits = 0;
  private readonly windowMs: number;

  constructor(windowMs = 750) {
    this.windowMs = Math.max(100, windowMs);
  }

  get(key: string, nowMs = Date.now()): T | undefined {
    const hit = this.recent.get(key);
    if (!hit) return undefined;
    if (hit.expiresAt <= nowMs) {
      this.recent.delete(key);
      return undefined;
    }
    this.dedupedHits += 1;
    return hit.value;
  }

  set(key: string, value: T, nowMs = Date.now()): void {
    this.recent.set(key, { value, expiresAt: nowMs + this.windowMs });
    if (this.recent.size > 64) {
      const firstKey = this.recent.keys().next().value;
      if (firstKey !== undefined) this.recent.delete(firstKey);
    }
  }

  stats(): { windowMs: number; dedupedHits: number; activeKeys: number } {
    return {
      windowMs: this.windowMs,
      dedupedHits: this.dedupedHits,
      activeKeys: this.recent.size,
    };
  }
}

export interface McpServerHealthRow {
  server: string;
  transport: 'stdio' | 'remote';
  healthScore: number;
  status: 'healthy' | 'degraded' | 'revoked';
  usesVault: boolean;
  driftLocked: boolean;
  note: string;
}

export function computeMcpServerHealthScores(
  mcpServers: Record<string, McpServerConfig>,
  revocations: RevocationStore,
): McpServerHealthRow[] {
  return Object.entries(mcpServers)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([server, cfg]) => {
      const revoked = revocations.entries.some(
        (e) =>
          e.active &&
          e.targetType === 'mcp_server' &&
          e.targetId.toLowerCase() === server.toLowerCase(),
      );
      const usesVault = Boolean(
        cfg.env && Object.values(cfg.env).some((v) => String(v).startsWith('vault://')),
      );
      const driftLocked = cfg.lockStatus === 'drift_locked';
      if (revoked) {
        return {
          server,
          transport: cfg.type,
          healthScore: 0,
          status: 'revoked',
          usesVault,
          driftLocked,
          note: 'Revoked via Trust Revocation Engine.',
        };
      }
      let score = 100;
      const notes: string[] = [];
      if (driftLocked) {
        score -= 50;
        notes.push('Tool hash drift locked.');
      }
      if (cfg.type === 'stdio' && (cfg.ramEstimateMb || 0) > 200) {
        score -= 15;
        notes.push(`High RAM footprint (${cfg.ramEstimateMb} MB est.).`);
      }
      if (cfg.env && Object.values(cfg.env).some((v) => !String(v).startsWith('vault://'))) {
        score -= 40;
        notes.push('Non-vault env value detected.');
      }
      return {
        server,
        transport: cfg.type,
        healthScore: Math.max(0, score),
        status: score >= 80 ? 'healthy' : 'degraded',
        usesVault,
        driftLocked,
        note: notes.length > 0 ? notes.join(' ') : 'Nominal (least-privilege & secret-clean).',
      };
    });
}

// ── Architecture Doctor (Automated Workspace Structural Diagnostics) ──

export interface ArchitectureDoctorCheck {
  id: string;
  title: string;
  status: 'pass' | 'warn' | 'fail';
  detail: string;
  remediation: string;
}

export interface ArchitectureDoctorReport {
  checkedAt: string;
  score: number;
  passCount: number;
  warnCount: number;
  failCount: number;
  checks: ArchitectureDoctorCheck[];
}

export function runArchitectureDoctor(params: {
  runtimeState: WorkspaceRuntimeState;
  tree: TreeFile;
  secretsClean: boolean;
  pythonFailoverPolicyExists: boolean;
  lockfileDriftedCount: number;
  flaggedSkillsCount: number;
  revocations: RevocationStore;
  supplyChain: SupplyChainReport;
  freeRamGb: number;
}): ArchitectureDoctorReport {
  const checks: ArchitectureDoctorCheck[] = [];

  // 1. Stdio server cap
  const activeStdio = Object.values(params.runtimeState.mcpServers).filter(
    (s) => s.type === 'stdio',
  ).length;
  checks.push({
    id: 'stdio_cap',
    title: '5-Server Stdio Process Cap',
    status: activeStdio <= 5 ? 'pass' : 'fail',
    detail: `${activeStdio}/5 active stdio MCP servers.`,
    remediation: activeStdio <= 5 ? 'No action needed.' : 'Hibernate idle stdio servers to <= 5.',
  });

  // 2. Secret hygiene
  checks.push({
    id: 'secret_hygiene',
    title: 'Zero Raw Secrets (vault:// Broker)',
    status: params.secretsClean ? 'pass' : 'fail',
    detail: params.secretsClean
      ? 'Exported mcp_config.json and receipts contain zero raw secrets.'
      : 'Raw secret material detected in workspace config or receipts.',
    remediation: params.secretsClean
      ? 'No action needed.'
      : 'Run Mask Secrets immediately and rotate exposed credentials.',
  });

  // 3. Single failover source of truth
  checks.push({
    id: 'single_failover_truth',
    title: 'Single-Source Failover Policy (Python)',
    status: params.pythonFailoverPolicyExists ? 'pass' : 'fail',
    detail: params.pythonFailoverPolicyExists
      ? 'gateway/failover_policy.py is the sole ranking/cooldown authority for Python & TypeScript.'
      : 'gateway/failover_policy.py is missing; failover logic could diverge.',
    remediation: params.pythonFailoverPolicyExists
      ? 'No action needed.'
      : 'Restore gateway/failover_policy.py and verify unit tests.',
  });

  // 4. Lockfile & skill integrity
  const lockOk = params.lockfileDriftedCount === 0 && params.flaggedSkillsCount === 0;
  checks.push({
    id: 'lockfile_integrity',
    title: 'Lockfile SHA-256 & Upstream Pin Integrity',
    status: lockOk ? 'pass' : 'fail',
    detail: `${params.lockfileDriftedCount} drifted · ${params.flaggedSkillsCount} flagged skills on disk.`,
    remediation: lockOk
      ? 'No action needed.'
      : 'Re-scan drifted/flagged skills and require fresh human diff approval.',
  });

  // 5. Trust revocation enforcement
  const activeRevokedInstalled = params.revocations.entries.filter((e) => {
    if (!e.active) return false;
    if (e.targetType === 'skill') {
      return params.runtimeState.graftedSkills.some(
        (s) => s.toLowerCase() === e.targetId.toLowerCase(),
      );
    }
    if (e.targetType === 'mcp_server') {
      return Object.keys(params.runtimeState.mcpServers).some(
        (s) => s.toLowerCase() === e.targetId.toLowerCase(),
      );
    }
    return false;
  });
  checks.push({
    id: 'revocation_alignment',
    title: 'Trust Revocation Alignment',
    status: activeRevokedInstalled.length === 0 ? 'pass' : 'warn',
    detail:
      activeRevokedInstalled.length === 0
        ? 'No actively revoked skills or MCP servers remain in active runtime lists.'
        : `${activeRevokedInstalled.length} revoked target(s) still listed in active state (blocked at runtime).`,
    remediation:
      activeRevokedInstalled.length === 0
        ? 'No action needed.'
        : 'Demote revoked skills or disable revoked MCP servers to clean up state.',
  });

  // 6. Duplicate capability overlap
  const overlapCount = params.tree.counts?.SKIP_OVERLAP ?? 0;
  checks.push({
    id: 'duplicate_capabilities',
    title: 'Duplicate Capability Overlap Hygiene',
    status: overlapCount <= 10 ? 'pass' : 'warn',
    detail: `${overlapCount} overlapping capabilities automatically quarantined as SKIP_OVERLAP.`,
    remediation:
      overlapCount <= 10
        ? 'No action needed.'
        : 'Review Capability Tree overlaps and prune redundant staged entries.',
  });

  // 7. Supply-chain pinning & vulnerabilities
  const scVuln = params.supplyChain.summary.vulnerablePackages;
  const scFloat = params.supplyChain.summary.floatingRangePackages;
  checks.push({
    id: 'supply_chain_pinning',
    title: 'Dependency Supply-Chain & Pinning Audit',
    status: scVuln > 0 ? 'fail' : scFloat > 0 ? 'warn' : 'pass',
    detail: `${params.supplyChain.summary.exactPinnedPackages}/${params.supplyChain.summary.totalPackages} exact-pinned · ${scVuln} OSV advisories · ${params.supplyChain.summary.copyleftOrUnknownLicenses} license reviews.`,
    remediation:
      scVuln > 0
        ? 'Upgrade vulnerable packages immediately and re-run OSV scan.'
        : scFloat > 0
          ? 'Consider pinning remaining caret (^) ranges to exact versions in package.json.'
          : 'No action needed.',
  });

  // 8. 8 GB RAM headroom
  checks.push({
    id: 'ram_headroom',
    title: '8 GB Host RAM Safety Floor (>= 2.0 GB)',
    status: params.freeRamGb >= 2.0 ? 'pass' : 'warn',
    detail: `${params.freeRamGb.toFixed(2)} GB free RAM available (Ollama gate floor: 2.00 GB).`,
    remediation:
      params.freeRamGb >= 2.0
        ? 'No action needed.'
        : 'Hibernate idle MCP servers or keep local LLM inference off until RAM >= 2.0 GB.',
  });

  const passCount = checks.filter((c) => c.status === 'pass').length;
  const warnCount = checks.filter((c) => c.status === 'warn').length;
  const failCount = checks.filter((c) => c.status === 'fail').length;
  const score = Math.round(((passCount * 1 + warnCount * 0.6) / checks.length) * 100);

  return {
    checkedAt: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
    score,
    passCount,
    warnCount,
    failCount,
    checks,
  };
}
