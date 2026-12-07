export const DAILY_SYNC_INTERVAL_HOURS = 24;
export const DAILY_SYNC_INTERVAL_MS = DAILY_SYNC_INTERVAL_HOURS * 60 * 60 * 1000;

export interface DailySyncStatus {
  intervalHours: number;
  lastSyncedAt: string | null;
  nextSyncAt: string;
  lastTrigger: 'scheduled' | 'manual' | 'startup' | null;
  lastStatus: 'ok' | 'error' | 'idle';
  lastSummary: string | null;
  inFlight: boolean;
}

export function computeNextSyncAt(
  lastSyncedAt: string | null,
  intervalHours = DAILY_SYNC_INTERVAL_HOURS,
  nowMs = Date.now(),
): string {
  const intervalMs = Math.max(1, intervalHours) * 60 * 60 * 1000;
  const baseMs = lastSyncedAt && Number.isFinite(Date.parse(lastSyncedAt))
    ? Date.parse(lastSyncedAt)
    : nowMs;
  const targetMs = baseMs + intervalMs;
  return new Date(targetMs).toISOString().replace(/\.\d{3}Z$/, 'Z');
}

export function buildDefaultDailySyncStatus(
  fallbackLastSyncedAt: string | null = null,
  nowMs = Date.now(),
): DailySyncStatus {
  const validFallback =
    fallbackLastSyncedAt && Number.isFinite(Date.parse(fallbackLastSyncedAt))
      ? new Date(Date.parse(fallbackLastSyncedAt)).toISOString().replace(/\.\d{3}Z$/, 'Z')
      : null;

  return {
    intervalHours: DAILY_SYNC_INTERVAL_HOURS,
    lastSyncedAt: validFallback,
    nextSyncAt: computeNextSyncAt(validFallback, DAILY_SYNC_INTERVAL_HOURS, nowMs),
    lastTrigger: null,
    lastStatus: 'idle',
    lastSummary: null,
    inFlight: false,
  };
}

export function isDailySyncDue(status: DailySyncStatus, nowMs = Date.now()): boolean {
  if (status.inFlight) return false;
  if (!status.lastSyncedAt) return true;
  const lastMs = Date.parse(status.lastSyncedAt);
  if (!Number.isFinite(lastMs)) return true;
  const intervalMs = Math.max(1, status.intervalHours) * 60 * 60 * 1000;
  return nowMs - lastMs >= intervalMs;
}

export function recordDailySyncOutcome(
  prev: DailySyncStatus,
  outcome: {
    ok: boolean;
    trigger: 'scheduled' | 'manual' | 'startup';
    summary: string;
    nowMs?: number;
  },
): DailySyncStatus {
  const nowMs = outcome.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString().replace(/\.\d{3}Z$/, 'Z');
  const nextLastSynced = outcome.ok ? nowIso : prev.lastSyncedAt;

  return {
    ...prev,
    lastSyncedAt: nextLastSynced,
    nextSyncAt: outcome.ok
      ? computeNextSyncAt(nowIso, prev.intervalHours, nowMs)
      : new Date(nowMs + 60 * 60 * 1000).toISOString().replace(/\.\d{3}Z$/, 'Z'),
    lastTrigger: outcome.trigger,
    lastStatus: outcome.ok ? 'ok' : 'error',
    lastSummary: outcome.summary,
    inFlight: false,
  };
}

export function formatLastSyncedLabel(iso: string | null | undefined, nowMs = Date.now()): string {
  if (!iso) return 'Not synced yet';
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return 'Not synced yet';
  const diffSec = Math.max(0, Math.floor((nowMs - parsed) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const d = new Date(parsed);
  return d.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}
