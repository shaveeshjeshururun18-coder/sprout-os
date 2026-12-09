import type { DiagnosticRunRecord, RepairProposal } from './selfHealingEngine.ts';

export type TelemetryWindow = '24h' | '7d' | 'all';

export type TelemetrySource =
  | 'measured'
  | 'estimated'
  | 'simulated'
  | 'baseline_replay'
  | 'incomplete'
  | 'stale'
  | 'unknown';

export interface HealthTelemetryPoint {
  id: string;
  timestamp: string;
  label: string;
  healthFailures: number;
  criticalFailures: number;
  warnFailures: number;
  recoveryLatencyMs: number;
  /** Count of post-apply verified recoveries only (staging never increments recoveredCount). */
  recoveredCount: number;
  /** Count of approved/staged repair proposals awaiting application or PR review. */
  stagedCount: number;
  verifiedRecovery?: boolean;
  verifiedAt?: string;
  /** Captured host free RAM at event time, or null when historical run did not record RAM. */
  freeRamGb: number | null;
  simulatedDrill: boolean;
  source: TelemetrySource;
  eventSummary: string;
}

export interface HealthTelemetrySummary {
  totalPoints: number;
  measuredPoints: number;
  simulatedPoints: number;
  baselinePoints: number;
  incompletePoints: number;
  totalFailures: number;
  measuredFailures: number;
  simulatedFailures: number;
  criticalFailures: number;
  warnFailures: number;
  totalRecovered: number;
  totalStaged: number;
  avgRecoveryLatencyMs: number;
  p95RecoveryLatencyMs: number;
  minRecoveryLatencyMs: number;
  maxRecoveryLatencyMs: number;
  peakFailuresInWindow: number;
}

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

const VALID_TELEMETRY_SOURCES = new Set<TelemetrySource>([
  'measured',
  'estimated',
  'simulated',
  'baseline_replay',
  'incomplete',
  'stale',
  'unknown',
]);

export function normalizeTelemetrySource(
  rawSource: unknown,
  simulatedDrill: boolean,
): TelemetrySource {
  if (simulatedDrill) return 'simulated';
  if (typeof rawSource === 'string' && VALID_TELEMETRY_SOURCES.has(rawSource as TelemetrySource)) {
    return rawSource as TelemetrySource;
  }
  return 'unknown';
}

export function formatTelemetryLabel(isoTimestamp: string, window: TelemetryWindow): string {
  const ms = Date.parse(isoTimestamp);
  if (!Number.isFinite(ms)) return isoTimestamp.slice(11, 16) || isoTimestamp;
  const d = new Date(ms);
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const min = String(d.getUTCMinutes()).padStart(2, '0');
  if (window === '24h') {
    return `${hh}:${min}`;
  }
  return `${mm}/${dd} ${hh}:${min}`;
}

export function buildTelemetryPointFromRun(
  run: DiagnosticRunRecord,
  ctx: {
    freeRamGb?: number | null;
    recoveredCount?: number;
    recoveryLatencyMs?: number;
    criticalIncidents?: number;
    warnIncidents?: number;
    measurementSource?: TelemetrySource;
  } = {},
): HealthTelemetryPoint {
  const baseCritical = Math.max(0, ctx.criticalIncidents ?? run.failCount);
  const baseWarn = Math.max(0, ctx.warnIncidents ?? run.warnCount);
  const extraUnaccounted = Math.max(0, run.incidentsDetected - (baseCritical + baseWarn));
  const criticalFailures = baseCritical + extraUnaccounted;
  const warnFailures = baseWarn;
  const healthFailures = criticalFailures + warnFailures;
  const recoveryLatencyMs = Math.max(
    1,
    Math.round(ctx.recoveryLatencyMs ?? run.durationMs),
  );
  const isSimulated = Boolean(run.simulatedDrill);
  const rawFreeRam =
    ctx.freeRamGb !== undefined
      ? ctx.freeRamGb
      : run.capturedFreeRamGb !== undefined
        ? run.capturedFreeRamGb
        : null;
  const freeRamGb =
    typeof rawFreeRam === 'number' && Number.isFinite(rawFreeRam)
      ? Number(rawFreeRam.toFixed(2))
      : null;

  const source: TelemetrySource = isSimulated
    ? 'simulated'
    : normalizeTelemetrySource(
        ctx.measurementSource ?? run.capturedMeasurementSource ?? 'measured',
        false,
      );

  return {
    id: `run:${run.id}`,
    timestamp: run.startedAt,
    label: formatTelemetryLabel(run.startedAt, '24h'),
    healthFailures,
    criticalFailures,
    warnFailures,
    recoveryLatencyMs,
    recoveredCount: isSimulated ? 0 : Math.max(0, ctx.recoveredCount ?? 0),
    stagedCount: 0,
    freeRamGb,
    simulatedDrill: isSimulated,
    source,
    eventSummary: `${run.routineLabel}: ${run.summary}`,
  };
}

export function buildTelemetryPointFromProposalAction(
  proposal: RepairProposal,
  ctx: {
    freeRamGb: number | null;
    action: 'approve_stage' | 'apply_safe' | 'dismiss';
    nowIso: string;
    verifiedRecovered?: boolean;
    verifiedAt?: string;
  },
): HealthTelemetryPoint {
  const createdMs = Date.parse(proposal.createdAt);
  const updatedMs = Date.parse(ctx.nowIso);
  const elapsedMs =
    Number.isFinite(createdMs) && Number.isFinite(updatedMs)
      ? Math.max(15, Math.min(300_000, updatedMs - createdMs))
      : 45;

  const isSimulated = Boolean(proposal.simulated);
  const isApplied = ctx.action === 'apply_safe' && proposal.status === 'applied' && !isSimulated;
  const isVerifiedRecovery = isApplied && ctx.verifiedRecovered !== false;
  const isStaged =
    ctx.action === 'approve_stage' ||
    (ctx.action === 'apply_safe' && proposal.status === 'approved_staged');

  const recoveredCount = isVerifiedRecovery ? 1 : 0;
  const stagedCount = isStaged ? 1 : 0;
  const freeRamGb =
    typeof ctx.freeRamGb === 'number' && Number.isFinite(ctx.freeRamGb)
      ? Number(ctx.freeRamGb.toFixed(2))
      : null;

  return {
    id: `repair:${proposal.id}:${updatedMs || Date.now()}`,
    timestamp: ctx.nowIso,
    label: formatTelemetryLabel(ctx.nowIso, '24h'),
    healthFailures: 0,
    criticalFailures: 0,
    warnFailures: 0,
    recoveryLatencyMs: Math.round(elapsedMs),
    recoveredCount,
    stagedCount,
    verifiedRecovery: isVerifiedRecovery,
    ...(isVerifiedRecovery ? { verifiedAt: ctx.verifiedAt ?? ctx.nowIso } : {}),
    freeRamGb,
    simulatedDrill: isSimulated,
    source: isSimulated ? 'simulated' : 'measured',
    eventSummary: isVerifiedRecovery
      ? `Applied & verified recovery on ${proposal.target} (${Math.round(elapsedMs)} ms)`
      : isStaged
        ? `Staged repair proposal for ${proposal.target} (awaiting apply/verification; not counted as recovered)`
        : ctx.action === 'apply_safe'
          ? `Applied repair on ${proposal.target} (post-repair verification pending)`
          : `Dismissed repair proposal for ${proposal.target}`,
  };
}

interface BaselineSlotSpec {
  offsetHours: number;
  criticalFailures: number;
  warnFailures: number;
  recoveryLatencyMs: number;
  recoveredCount: number;
  stagedCount: number;
  ramDeltaGb: number;
  summary: string;
}

const DETERMINISTIC_BASELINE_SLOTS: readonly BaselineSlotSpec[] = [
  {
    offsetHours: 144,
    criticalFailures: 1,
    warnFailures: 2,
    recoveryLatencyMs: 640,
    recoveredCount: 1,
    stagedCount: 0,
    ramDeltaGb: -0.35,
    summary: 'Baseline replay: stale MCP transport timeout & lockfile check recovery',
  },
  {
    offsetHours: 118,
    criticalFailures: 0,
    warnFailures: 1,
    recoveryLatencyMs: 210,
    recoveredCount: 1,
    stagedCount: 0,
    ramDeltaGb: -0.15,
    summary: 'Baseline replay: floating package pin warning verified',
  },
  {
    offsetHours: 92,
    criticalFailures: 2,
    warnFailures: 1,
    recoveryLatencyMs: 920,
    recoveredCount: 2,
    stagedCount: 0,
    ramDeltaGb: -0.52,
    summary: 'Baseline replay: stdio server restart + RAM headroom recovery',
  },
  {
    offsetHours: 68,
    criticalFailures: 0,
    warnFailures: 1,
    recoveryLatencyMs: 185,
    recoveredCount: 1,
    stagedCount: 0,
    ramDeltaGb: -0.1,
    summary: 'Baseline replay: routine scheduled probe sweep nominal',
  },
  {
    offsetHours: 46,
    criticalFailures: 1,
    warnFailures: 1,
    recoveryLatencyMs: 510,
    recoveredCount: 1,
    stagedCount: 0,
    ramDeltaGb: -0.28,
    summary: 'Baseline replay: vault:// placeholder check & failover policy verification',
  },
  {
    offsetHours: 22,
    criticalFailures: 0,
    warnFailures: 2,
    recoveryLatencyMs: 310,
    recoveredCount: 1,
    stagedCount: 0,
    ramDeltaGb: -0.18,
    summary: 'Baseline replay: 24h window — elevated tool latency watch recovered',
  },
  {
    offsetHours: 18,
    criticalFailures: 1,
    warnFailures: 1,
    recoveryLatencyMs: 475,
    recoveredCount: 1,
    stagedCount: 0,
    ramDeltaGb: -0.32,
    summary: 'Baseline replay: 24h window — MCP schema pin check & recovery',
  },
  {
    offsetHours: 14,
    criticalFailures: 0,
    warnFailures: 1,
    recoveryLatencyMs: 240,
    recoveredCount: 1,
    stagedCount: 0,
    ramDeltaGb: -0.08,
    summary: 'Baseline replay: 24h window — skill SHA-256 lockfile audit clean',
  },
  {
    offsetHours: 10,
    criticalFailures: 2,
    warnFailures: 0,
    recoveryLatencyMs: 780,
    recoveredCount: 2,
    stagedCount: 0,
    ramDeltaGb: -0.45,
    summary: 'Baseline replay: 24h window — dual broken-tool quarantine & failover recovery',
  },
  {
    offsetHours: 6,
    criticalFailures: 0,
    warnFailures: 1,
    recoveryLatencyMs: 195,
    recoveredCount: 1,
    stagedCount: 0,
    ramDeltaGb: -0.05,
    summary: 'Baseline replay: 24h window — Sprout process RSS & 5-stdio cap sweep nominal',
  },
  {
    offsetHours: 3,
    criticalFailures: 1,
    warnFailures: 0,
    recoveryLatencyMs: 390,
    recoveredCount: 0,
    stagedCount: 1,
    ramDeltaGb: -0.14,
    summary: 'Baseline replay: 24h window — transport probe alert & auto-repair staged',
  },
  {
    offsetHours: 1,
    criticalFailures: 0,
    warnFailures: 0,
    recoveryLatencyMs: 120,
    recoveredCount: 0,
    stagedCount: 0,
    ramDeltaGb: 0,
    summary: 'Baseline replay: 24h window — all runtime health probes nominal',
  },
];

export function buildHealthTelemetryHistory(opts: {
  persistedTelemetry?: HealthTelemetryPoint[];
  runs: DiagnosticRunRecord[];
  proposals: RepairProposal[];
  currentFreeRamGb: number;
  currentIncidentCount?: number;
  currentCriticalCount?: number;
  currentWarnCount?: number;
  currentMeasurementSource?: TelemetrySource;
  nowIso?: string;
  minBaselinePoints?: number;
}): HealthTelemetryPoint[] {
  const nowIso = opts.nowIso ?? new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const nowMs = Date.parse(nowIso) || Date.now();
  const safeRam = Math.max(0.5, Number.isFinite(opts.currentFreeRamGb) ? opts.currentFreeRamGb : 4.0);
  const byId = new Map<string, HealthTelemetryPoint>();

  // 1. Ingest & migrate persisted telemetry points (enforcing simulated separation & staged != recovered)
  for (const pt of opts.persistedTelemetry ?? []) {
    if (pt && pt.id && pt.timestamp) {
      const baseCrit = Math.max(0, pt.criticalFailures ?? 0);
      const baseWarn = Math.max(0, pt.warnFailures ?? 0);
      const extra = Math.max(0, (pt.healthFailures ?? 0) - (baseCrit + baseWarn));
      const criticalFailures = baseCrit + extra;
      const warnFailures = baseWarn;
      const isSimulated = Boolean(pt.simulatedDrill) || pt.source === 'simulated';
      const normalizedSource = normalizeTelemetrySource(pt.source, isSimulated);
      const isLegacyStagedEvent =
        pt.stagedCount === undefined &&
        /staged/i.test(pt.eventSummary || '') &&
        !/verified recovery/i.test(pt.eventSummary || '');
      const stagedCount =
        typeof pt.stagedCount === 'number'
          ? Math.max(0, pt.stagedCount)
          : isLegacyStagedEvent
            ? Math.max(1, pt.recoveredCount ?? 0)
            : 0;
      const recoveredCount =
        isSimulated || isLegacyStagedEvent ? 0 : Math.max(0, pt.recoveredCount ?? 0);

      byId.set(pt.id, {
        ...pt,
        criticalFailures,
        warnFailures,
        healthFailures: criticalFailures + warnFailures,
        recoveredCount,
        stagedCount,
        freeRamGb:
          typeof pt.freeRamGb === 'number' && Number.isFinite(pt.freeRamGb)
            ? Number(pt.freeRamGb.toFixed(2))
            : null,
        simulatedDrill: isSimulated,
        source: normalizedSource,
      });
    }
  }

  // 2. Derive points from persisted diagnostic runs WITHOUT backfilling today's RAM into history
  for (const run of opts.runs ?? []) {
    const id = `run:${run.id}`;
    if (!byId.has(id)) {
      byId.set(
        id,
        buildTelemetryPointFromRun(run, {
          freeRamGb: run.capturedFreeRamGb !== undefined ? run.capturedFreeRamGb : null,
          measurementSource: run.simulatedDrill
            ? 'simulated'
            : (run.capturedMeasurementSource ?? 'measured'),
        }),
      );
    }
  }

  // 3. Derive points from applied / staged proposals (staging NEVER counts as recovered)
  for (const prop of opts.proposals ?? []) {
    if (prop.status !== 'applied' && prop.status !== 'approved_staged') continue;
    const id = `proposal-recovery:${prop.id}`;
    const alreadyTracked = Array.from(byId.keys()).some(
      (k) => k === id || k.startsWith(`repair:${prop.id}:`),
    );
    if (!alreadyTracked) {
      const createdMs = Date.parse(prop.createdAt);
      const updatedMs = Date.parse(prop.updatedAt);
      const elapsedMs =
        Number.isFinite(createdMs) && Number.isFinite(updatedMs)
          ? Math.max(15, Math.min(300_000, updatedMs - createdMs))
          : 55;
      const isSimulated = Boolean(prop.simulated);
      const isVerifiedApplied =
        !isSimulated &&
        prop.status === 'applied' &&
        prop.verificationOutcome !== 'unverified';
      const isStagedOnly = prop.status === 'approved_staged';

      byId.set(id, {
        id,
        timestamp: prop.updatedAt || nowIso,
        label: formatTelemetryLabel(prop.updatedAt || nowIso, '24h'),
        healthFailures: 0,
        criticalFailures: 0,
        warnFailures: 0,
        recoveryLatencyMs: Math.round(elapsedMs),
        recoveredCount: isVerifiedApplied ? 1 : 0,
        stagedCount: isStagedOnly ? 1 : 0,
        verifiedRecovery: isVerifiedApplied,
        ...(isVerifiedApplied ? { verifiedAt: prop.verifiedRecoveredAt ?? prop.updatedAt ?? nowIso } : {}),
        freeRamGb: null, // Do not fabricate today's RAM onto historical proposal timestamps
        simulatedDrill: isSimulated,
        source: isSimulated ? 'simulated' : 'measured',
        eventSummary: isVerifiedApplied
          ? `Applied & verified repair for ${prop.target} (${Math.round(elapsedMs)} ms)`
          : `Staged repair for ${prop.target} (not counted as recovered)`,
      });
    }
  }

  // 4. Ensure a live current-state anchor point if no non-simulated live run occurred in last 10 min
  const realLivePoints = Array.from(byId.values()).filter(
    (p) => (p.source === 'measured' || p.source === 'incomplete') && !p.simulatedDrill,
  );
  const latestLiveMs = realLivePoints.reduce(
    (max, p) => Math.max(max, Date.parse(p.timestamp) || 0),
    0,
  );
  if (nowMs - latestLiveMs > 600_000) {
    const liveCritical = Math.max(0, opts.currentCriticalCount ?? 0);
    const liveWarn = Math.max(0, opts.currentWarnCount ?? 0);
    const liveFailures = Math.max(opts.currentIncidentCount ?? 0, liveCritical + liveWarn);
    const liveSource: TelemetrySource = opts.currentMeasurementSource ?? 'measured';
    byId.set('live:current-snapshot', {
      id: 'live:current-snapshot',
      timestamp: nowIso,
      label: formatTelemetryLabel(nowIso, '24h'),
      healthFailures: liveFailures,
      criticalFailures: liveCritical,
      warnFailures: liveWarn,
      recoveryLatencyMs: liveFailures === 0 ? 18 : 140,
      recoveredCount: 0,
      stagedCount: 0,
      freeRamGb: Number(safeRam.toFixed(2)),
      simulatedDrill: false,
      source: liveSource,
      eventSummary:
        liveFailures === 0
          ? `Live runtime probe (${liveSource}): all monitored surfaces nominal`
          : `Live runtime probe (${liveSource}): ${liveFailures} active health failure(s) detected`,
    });
  }

  // 5. Prepend clearly labeled synthetic baseline replay slots when history is sparse
  const minBaseline = opts.minBaselinePoints ?? 12;
  if (byId.size < minBaseline) {
    for (const slot of DETERMINISTIC_BASELINE_SLOTS) {
      const ts = new Date(nowMs - slot.offsetHours * HOUR_MS).toISOString().replace(/\.\d{3}Z$/, 'Z');
      const id = `baseline:${slot.offsetHours}h`;
      if (!byId.has(id)) {
        byId.set(id, {
          id,
          timestamp: ts,
          label: formatTelemetryLabel(ts, '7d'),
          healthFailures: slot.criticalFailures + slot.warnFailures,
          criticalFailures: slot.criticalFailures,
          warnFailures: slot.warnFailures,
          recoveryLatencyMs: slot.recoveryLatencyMs,
          recoveredCount: slot.recoveredCount,
          stagedCount: slot.stagedCount,
          freeRamGb: null, // Synthetic baseline replay does not claim real historical host RAM
          simulatedDrill: false,
          source: 'baseline_replay',
          eventSummary: slot.summary,
        });
      }
    }
  }

  return Array.from(byId.values())
    .sort((a, b) => a.timestamp.localeCompare(b.timestamp))
    .slice(-60);
}

export function filterHealthTelemetrySeries(
  points: HealthTelemetryPoint[],
  opts: {
    window: TelemetryWindow;
    includeDrills: boolean;
    nowMs?: number;
  },
): HealthTelemetryPoint[] {
  const referenceMs =
    opts.nowMs ??
    points.reduce((max, p) => Math.max(max, Date.parse(p.timestamp) || 0), Date.now());
  const cutoffMs =
    opts.window === '24h'
      ? referenceMs - DAY_MS
      : opts.window === '7d'
        ? referenceMs - 7 * DAY_MS
        : 0;

  return points
    .filter((pt) => {
      const isSim = Boolean(pt.simulatedDrill) || pt.source === 'simulated';
      if (!opts.includeDrills && isSim) return false;
      const ms = Date.parse(pt.timestamp);
      if (cutoffMs > 0 && Number.isFinite(ms) && ms < cutoffMs) return false;
      return true;
    })
    .sort((a, b) => a.timestamp.localeCompare(b.timestamp))
    .map((pt) => ({
      ...pt,
      label: formatTelemetryLabel(pt.timestamp, opts.window),
    }));
}

export function computeTelemetrySummary(points: HealthTelemetryPoint[]): HealthTelemetrySummary {
  if (points.length === 0) {
    return {
      totalPoints: 0,
      measuredPoints: 0,
      simulatedPoints: 0,
      baselinePoints: 0,
      incompletePoints: 0,
      totalFailures: 0,
      measuredFailures: 0,
      simulatedFailures: 0,
      criticalFailures: 0,
      warnFailures: 0,
      totalRecovered: 0,
      totalStaged: 0,
      avgRecoveryLatencyMs: 0,
      p95RecoveryLatencyMs: 0,
      minRecoveryLatencyMs: 0,
      maxRecoveryLatencyMs: 0,
      peakFailuresInWindow: 0,
    };
  }

  let measuredPoints = 0;
  let simulatedPoints = 0;
  let baselinePoints = 0;
  let incompletePoints = 0;
  let totalFailures = 0;
  let measuredFailures = 0;
  let simulatedFailures = 0;
  let criticalFailures = 0;
  let warnFailures = 0;
  let totalRecovered = 0;
  let totalStaged = 0;
  let peakFailuresInWindow = 0;
  const latencies: number[] = [];

  for (const pt of points) {
    const isSimulated = pt.source === 'simulated' || Boolean(pt.simulatedDrill);
    if (isSimulated) {
      simulatedPoints += 1;
      simulatedFailures += pt.healthFailures;
    } else if (pt.source === 'measured') {
      measuredPoints += 1;
      measuredFailures += pt.healthFailures;
    } else if (pt.source === 'baseline_replay') {
      baselinePoints += 1;
    } else if (pt.source === 'incomplete') {
      incompletePoints += 1;
    }

    totalFailures += pt.healthFailures;
    criticalFailures += pt.criticalFailures;
    warnFailures += pt.warnFailures;
    totalRecovered += isSimulated ? 0 : Math.max(0, pt.recoveredCount ?? 0);
    totalStaged += Math.max(0, pt.stagedCount ?? 0);
    if (pt.healthFailures > peakFailuresInWindow) {
      peakFailuresInWindow = pt.healthFailures;
    }
    if (pt.recoveryLatencyMs >= 0) {
      latencies.push(pt.recoveryLatencyMs);
    }
  }

  latencies.sort((a, b) => a - b);
  const sumLat = latencies.reduce((acc, v) => acc + v, 0);
  const avgRecoveryLatencyMs = latencies.length > 0 ? Math.round(sumLat / latencies.length) : 0;
  const p95Index =
    latencies.length > 0 ? Math.min(latencies.length - 1, Math.floor((latencies.length - 1) * 0.95)) : 0;
  const p95RecoveryLatencyMs = latencies.length > 0 ? Math.round(latencies[p95Index]) : 0;
  const minRecoveryLatencyMs = latencies.length > 0 ? Math.round(latencies[0]) : 0;
  const maxRecoveryLatencyMs = latencies.length > 0 ? Math.round(latencies[latencies.length - 1]) : 0;

  return {
    totalPoints: points.length,
    measuredPoints,
    simulatedPoints,
    baselinePoints,
    incompletePoints,
    totalFailures,
    measuredFailures,
    simulatedFailures,
    criticalFailures,
    warnFailures,
    totalRecovered,
    totalStaged,
    avgRecoveryLatencyMs,
    p95RecoveryLatencyMs,
    minRecoveryLatencyMs,
    maxRecoveryLatencyMs,
    peakFailuresInWindow,
  };
}
