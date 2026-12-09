import { useEffect, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Copy,
  FlaskConical,
  HeartPulse,
  Play,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Wrench,
  XCircle,
} from 'lucide-react';
import {
  api,
  type DiagnosticRoutineId,
  type RepairProposalItem,
  type SelfHealingSnapshotResponse,
} from '../api';
import { HealthTelemetryChart } from './HealthTelemetryChart';

interface SelfHealingTabProps {
  onStateMutated?: () => void;
}

type IncidentSeverityFilter = 'all' | 'critical_high' | 'warn';
type ProposalFilter = 'active' | 'all';

const TARGETED_ROUTINES: Array<{ id: DiagnosticRoutineId; label: string; scope: string }> = [
  { id: 'mcp_config_probe', label: 'MCP Config & Transport', scope: 'Stdio cap, URLs, vault://, drift' },
  { id: 'skill_lockfile_probe', label: 'Skill & Lockfile Integrity', scope: 'SHA-256 hashes & package pins' },
  { id: 'runtime_health_probe', label: 'Runtime & Observations', scope: 'RAM floor, RSS anomalies, errors' },
  { id: 'failover_router_probe', label: 'Failover Policy Check', scope: 'Canonical Python authority' },
];

export function SelfHealingTab({ onStateMutated }: SelfHealingTabProps) {
  const [snapshot, setSnapshot] = useState<SelfHealingSnapshotResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [runningRoutine, setRunningRoutine] = useState<DiagnosticRoutineId | 'drill' | null>(null);
  const [proposingId, setProposingId] = useState<string | null>(null);
  const [actingProposalId, setActingProposalId] = useState<string | null>(null);
  const [severityFilter, setSeverityFilter] = useState<IncidentSeverityFilter>('all');
  const [proposalFilter, setProposalFilter] = useState<ProposalFilter>('active');
  const [drillActive, setDrillActive] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function loadStatus() {
    setError(null);
    try {
      const data = await api.getSelfHealingStatus();
      setSnapshot(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load Self-Healing monitor.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadStatus();
  }, []);

  async function handleRunDiagnostic(routine: DiagnosticRoutineId, includeSimulatedDrill = false) {
    setRunningRoutine(includeSimulatedDrill ? 'drill' : routine);
    setError(null);
    setNotice(null);
    try {
      const res = await api.runSelfHealingDiagnostic({
        routine,
        includeSimulatedDrill,
        autoPropose: includeSimulatedDrill,
      });
      setSnapshot(res);
      setDrillActive(includeSimulatedDrill);
      setNotice(
        includeSimulatedDrill
          ? 'Fault drill completed. Synthetic broken-tool findings and reviewable auto-repair diffs are ready below (live files untouched).'
          : `Diagnostic completed: ${res.lastChecks.filter((c) => c.status === 'pass').length} pass, ${res.incidents.length} active incident(s).`,
      );
      onStateMutated?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Diagnostic routine failed.');
    } finally {
      setRunningRoutine(null);
    }
  }

  async function handleProposeRepair(incidentId?: string) {
    setProposingId(incidentId ?? '__all__');
    setError(null);
    setNotice(null);
    try {
      const res = await api.proposeSelfHealingRepair({
        incidentId,
        includeSimulatedDrill: drillActive || Boolean(incidentId?.startsWith('drill:')),
      });
      setSnapshot(res.snapshot);
      setNotice(
        `Generated ${res.created.length} approval-gated auto-repaired configuration proposal(s).`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate repair proposal.');
    } finally {
      setProposingId(null);
    }
  }

  async function handleProposalAction(
    proposal: RepairProposalItem,
    action: 'approve_stage' | 'apply_safe' | 'dismiss',
  ) {
    setActingProposalId(proposal.id);
    setError(null);
    setNotice(null);
    try {
      const res = await api.actOnRepairProposal(proposal.id, action);
      setSnapshot(res.snapshot);
      setNotice(res.proposal.statusNote || `Proposal updated to ${res.proposal.status}.`);
      onStateMutated?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update repair proposal.');
    } finally {
      setActingProposalId(null);
    }
  }

  function handleCopyPatch(id: string, text: string) {
    void navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedId(id);
    window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1600);
  }

  if (loading && !snapshot) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg p-6 text-xs text-slate-500">
        Loading Self-Healing runtime monitor and diagnostic state...
      </div>
    );
  }

  if (!snapshot) {
    return (
      <div className="bg-white border border-rose-200 rounded-lg p-6 text-xs text-rose-800 space-y-2">
        <div>{error || 'Unable to load Self-Healing diagnostics.'}</div>
        <button
          type="button"
          onClick={() => void loadStatus()}
          className="px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
        >
          Retry
        </button>
      </div>
    );
  }

  const filteredIncidents = snapshot.incidents.filter((inc) => {
    if (severityFilter === 'all') return true;
    if (severityFilter === 'critical_high') {
      return inc.severity === 'critical' || inc.severity === 'high';
    }
    return inc.severity === 'warn';
  });

  const visibleProposals = snapshot.proposals.filter((p) => {
    if (proposalFilter === 'all') return true;
    return p.status !== 'dismissed';
  });

  const activeProposalCount = snapshot.proposals.filter(
    (p) => p.status === 'proposed' || p.status === 'approved_staged',
  ).length;
  const passChecksCount = snapshot.lastChecks.filter((c) => c.status === 'pass').length;
  const failChecksCount = snapshot.lastChecks.filter((c) => c.status === 'fail').length;
  const warnChecksCount = snapshot.lastChecks.filter((c) => c.status === 'warn').length;

  const statusTone =
    snapshot.overallStatus === 'critical'
      ? 'text-rose-700'
      : snapshot.overallStatus === 'degraded'
        ? 'text-amber-700'
        : 'text-emerald-700';

  const statusLabel =
    snapshot.overallStatus === 'critical'
      ? 'Critical Attention Required'
      : snapshot.overallStatus === 'degraded'
        ? 'Degraded — Repair Proposals Available'
        : 'Nominal — All Monitored Checks Healthy';

  return (
    <div data-testid="self-healing-panel" className="space-y-5">
      {/* 1. Self-Healing Monitor Header, Summary Metrics & Targeted Routine Triggers */}
      <section className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-200">
        <div className="p-5 flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <HeartPulse className="w-4 h-4 text-teal-700 shrink-0" />
              <h2 className="text-sm font-semibold text-slate-900">
                Self-Healing Runtime Monitor &amp; Auto-Repair
              </h2>
              <span className="text-slate-300" aria-hidden="true">·</span>
              <span
                data-testid="self-healing-overall-status"
                className={`text-xs font-medium ${statusTone}`}
              >
                {statusLabel}
              </span>
            </div>
            <p className="text-xs text-slate-500 max-w-3xl">
              Monitors MCP transport configs, vault:// secret hygiene, 5-server stdio cap, SKILL.md lockfiles, host RAM, and tool error telemetry. Generates digest-bound, approval-gated configuration patches without silently overwriting files.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="run-full-diagnostic-btn"
              disabled={runningRoutine !== null}
              onClick={() => void handleRunDiagnostic('full_sweep', false)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Play className="w-3.5 h-3.5" />
              <span>
                {runningRoutine === 'full_sweep' ? 'Running Sweep...' : 'Run Full Diagnostic'}
              </span>
            </button>
            <button
              type="button"
              data-testid="run-fault-drill-btn"
              disabled={runningRoutine !== null}
              onClick={() => void handleRunDiagnostic('full_sweep', true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <FlaskConical className="w-3.5 h-3.5" />
              <span>{runningRoutine === 'drill' ? 'Running Drill...' : 'Fault Drill'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setDrillActive(false);
                void loadStatus();
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {/* 4 Flat Tabular Metrics */}
        <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
          <div className="p-4 space-y-1">
            <div className="text-xs text-slate-500">
              Active Incidents ·{' '}
              <span
                className={`font-mono ${
                  snapshot.incidents.some((i) => i.simulated) ? 'text-amber-700' : 'text-emerald-700'
                }`}
              >
                {snapshot.incidents.some((i) => i.simulated) ? 'includes simulated' : 'measured'}
              </span>
            </div>
            <div
              data-testid="self-healing-incident-count"
              className={`text-2xl font-semibold font-mono tabular-nums ${
                snapshot.incidents.some((i) => i.severity === 'critical')
                  ? 'text-rose-700'
                  : snapshot.incidents.length > 0
                    ? 'text-amber-700'
                    : 'text-slate-900'
              }`}
            >
              {snapshot.incidents.length}
            </div>
            <div className="text-xs text-slate-500 font-mono tabular-nums">
              {snapshot.incidents.filter((i) => i.severity === 'critical').length} critical ·{' '}
              {snapshot.incidents.filter((i) => i.severity === 'high').length} high ·{' '}
              {snapshot.incidents.filter((i) => i.severity === 'warn').length} warn
            </div>
          </div>

          <div className="p-4 space-y-1">
            <div className="text-xs text-slate-500">
              Diagnostic Probes ·{' '}
              <span
                data-testid="self-healing-measurement-source"
                className={`font-mono ${
                  snapshot.monitoredSurfaces.measurementSource === 'measured'
                    ? 'text-emerald-700'
                    : 'text-amber-700'
                }`}
              >
                {snapshot.monitoredSurfaces.measurementSource}
              </span>
            </div>
            <div className="text-2xl font-semibold font-mono tabular-nums text-slate-900">
              {passChecksCount}/{snapshot.lastChecks.length} pass
            </div>
            <div className="text-xs text-slate-500 font-mono tabular-nums">
              {warnChecksCount} warn · {failChecksCount} fail · {snapshot.recentRuns.length} logged runs
            </div>
          </div>

          <div className="p-4 space-y-1">
            <div className="text-xs text-slate-500">
              Auto-Repair Proposals · <span className="font-mono text-slate-600">approval-gated</span>
            </div>
            <div
              data-testid="self-healing-proposal-count"
              className="text-2xl font-semibold font-mono tabular-nums text-slate-900"
            >
              {activeProposalCount} ready
            </div>
            <div className="text-xs text-slate-500 font-mono tabular-nums">
              {snapshot.proposals.filter((p) => p.status === 'applied').length} applied ·{' '}
              {snapshot.proposals.filter((p) => p.status === 'approved_staged').length} staged
            </div>
          </div>

          <div className="p-4 space-y-1">
            <div className="text-xs text-slate-500">
              Monitored Runtime ·{' '}
              <span
                className={`font-mono ${
                  snapshot.monitoredSurfaces.processSamplerSource === 'measured'
                    ? 'text-emerald-700'
                    : 'text-amber-700'
                }`}
              >
                {snapshot.monitoredSurfaces.processSamplerSource}
              </span>
            </div>
            <div className="text-2xl font-semibold font-mono tabular-nums text-slate-900">
              {snapshot.monitoredSurfaces.activeStdioCount}/{snapshot.monitoredSurfaces.stdioCapMax} stdio
            </div>
            <div className="text-xs text-slate-500 font-mono tabular-nums">
              {snapshot.monitoredSurfaces.freeRamGb.toFixed(2)} GB free · Sprout RSS{' '}
              {snapshot.monitoredSurfaces.sproutProcessRssMb ?? snapshot.monitoredSurfaces.hostRssMb} MB
            </div>
          </div>
        </div>

        {/* Targeted Diagnostic Routines */}
        <div className="p-4 bg-slate-50/50 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-medium text-slate-700">
              Targeted Diagnostic Routines
            </div>
            <div className="text-xs text-slate-500 font-mono tabular-nums">
              Last evaluated: {snapshot.generatedAt}
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            {TARGETED_ROUTINES.map((rt) => {
              const busy = runningRoutine === rt.id;
              return (
                <button
                  key={rt.id}
                  type="button"
                  data-testid={`diag-routine-${rt.id}`}
                  disabled={runningRoutine !== null}
                  onClick={() => void handleRunDiagnostic(rt.id, false)}
                  className="text-left p-3 rounded-md border border-slate-200 bg-white hover:border-teal-600 transition-colors disabled:opacity-50 space-y-0.5"
                >
                  <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-900">
                    <span className="truncate">{busy ? 'Probing...' : rt.label}</span>
                    <Activity className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                  </div>
                  <div className="text-[11px] text-slate-500 truncate">{rt.scope}</div>
                </button>
              );
            })}
          </div>

          {/* Live Probe Check Strip */}
          {snapshot.lastChecks.length > 0 && (
            <div className="pt-2 border-t border-slate-200 grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-2">
              {snapshot.lastChecks.map((chk) => (
                <div
                  key={chk.id}
                  className="flex items-start justify-between gap-3 text-xs py-1"
                >
                  <div className="flex items-start gap-2 min-w-0">
                    {chk.status === 'pass' ? (
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-700 mt-0.5 shrink-0" />
                    ) : chk.status === 'fail' ? (
                      <XCircle className="w-3.5 h-3.5 text-rose-700 mt-0.5 shrink-0" />
                    ) : (
                      <ShieldAlert className="w-3.5 h-3.5 text-amber-700 mt-0.5 shrink-0" />
                    )}
                    <div className="min-w-0">
                      <div className="text-slate-900 font-medium">{chk.name}</div>
                      <div className="text-[11px] text-slate-500">{chk.detail}</div>
                    </div>
                  </div>
                  <div className="text-right font-mono tabular-nums text-[11px] shrink-0">
                    <span
                      className={`font-semibold ${
                        chk.status === 'pass'
                          ? 'text-emerald-700'
                          : chk.status === 'fail'
                            ? 'text-rose-700'
                            : 'text-amber-700'
                      }`}
                    >
                      {chk.status}
                    </span>
                    <span className="text-slate-400"> · {chk.durationMs}ms</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {notice && (
        <div
          data-testid="self-healing-notice"
          className="px-4 py-2.5 rounded-lg border border-teal-200 bg-teal-50/70 text-xs text-teal-900 flex items-center justify-between gap-2"
        >
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-teal-700 hover:text-teal-900 font-medium whitespace-nowrap shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {error && (
        <div className="px-4 py-2.5 rounded-lg border border-rose-200 bg-rose-50 text-xs text-rose-800">
          {error}
        </div>
      )}

      {/* Historical Runtime Health Failures & Recovery Latency Chart (Recharts) */}
      <HealthTelemetryChart
        points={snapshot.telemetryHistory ?? []}
        testId="self-healing-telemetry-chart"
      />

      {/* 2. Main 2-Column Workspace: Detected Failures (Left 6) & Auto-Repaired Config Proposals (Right 6) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left 6 cols: Detected Broken Tools & Health Failures */}
        <section className="lg:col-span-6 bg-white border border-slate-200 rounded-lg divide-y divide-slate-200">
          <div className="p-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Detected Failures &amp; Health Drift ({filteredIncidents.length})
              </h3>
              <p className="text-xs text-slate-500">
                Live findings across MCP transports, secrets, lockfiles, RAM floor, and tool reliability.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md">
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'critical_high', label: 'Critical/High' },
                    { id: 'warn', label: 'Warnings' },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setSeverityFilter(f.id)}
                    className={`px-2 py-1 text-[11px] font-medium rounded whitespace-nowrap shrink-0 ${
                      severityFilter === f.id
                        ? 'bg-white text-slate-900'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
              {snapshot.incidents.length > 0 && (
                <button
                  type="button"
                  data-testid="propose-all-repairs-btn"
                  disabled={proposingId !== null}
                  onClick={() => void handleProposeRepair()}
                  className="px-2.5 py-1.5 text-xs font-medium rounded-md border border-teal-700 text-teal-800 bg-white hover:bg-teal-50 disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  {proposingId === '__all__' ? 'Generating...' : 'Propose All'}
                </button>
              )}
            </div>
          </div>

          <div data-testid="self-healing-incidents-list" className="divide-y divide-slate-100">
            {filteredIncidents.length === 0 ? (
              <div className="p-6 space-y-3 text-xs text-slate-600">
                <div className="flex items-center gap-2 text-emerald-700 font-medium">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>No broken tools or runtime health failures detected for this filter.</span>
                </div>
                <p className="text-slate-500">
                  Run a targeted diagnostic sweep anytime, or run the non-destructive Fault Drill to preview broken-tool detection and auto-repaired JSON diffs.
                </p>
                <button
                  type="button"
                  onClick={() => void handleRunDiagnostic('full_sweep', true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                >
                  <FlaskConical className="w-3.5 h-3.5" />
                  <span>Run Safe Fault Drill</span>
                </button>
              </div>
            ) : (
              filteredIncidents.map((inc) => (
                <div key={inc.id} className="p-4 space-y-2 hover:bg-slate-50/60">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-0.5 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono">
                        <span
                          className={`font-semibold uppercase ${
                            inc.severity === 'critical'
                              ? 'text-rose-700'
                              : inc.severity === 'high'
                                ? 'text-amber-700'
                                : 'text-slate-700'
                          }`}
                        >
                          {inc.severity}
                        </span>
                        <span className="text-slate-300">·</span>
                        <span className="text-slate-600">{inc.category}</span>
                        <span className="text-slate-300">·</span>
                        <span className="text-slate-900 font-medium">{inc.target}</span>
                        <span className="text-slate-300">·</span>
                        <span
                          className={
                            inc.evidenceSource === 'simulated'
                              ? 'text-amber-700 font-semibold'
                              : inc.evidenceSource === 'measured'
                                ? 'text-emerald-700'
                                : 'text-slate-600'
                          }
                        >
                          {inc.evidenceSource}
                        </span>
                        {inc.simulated && inc.evidenceSource !== 'simulated' && (
                          <>
                            <span className="text-slate-300">·</span>
                            <span className="text-amber-700 font-semibold">simulated drill</span>
                          </>
                        )}
                      </div>
                      <div className="text-xs font-semibold text-slate-900">{inc.title}</div>
                      <div className="text-xs text-slate-600">{inc.detail}</div>
                    </div>

                    <button
                      type="button"
                      data-testid={`propose-repair-${inc.id}`}
                      disabled={proposingId !== null}
                      onClick={() => void handleProposeRepair(inc.id)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-800 hover:border-teal-600 hover:text-teal-900 disabled:opacity-50 whitespace-nowrap shrink-0"
                    >
                      <Wrench className="w-3.5 h-3.5" />
                      <span>
                        {proposingId === inc.id ? 'Proposing...' : 'Propose Repair'}
                      </span>
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>

        {/* Right 6 cols: Auto-Repaired Configuration Proposals */}
        <section className="lg:col-span-6 bg-white border border-slate-200 rounded-lg divide-y divide-slate-200">
          <div className="p-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Auto-Repaired Configuration Proposals ({visibleProposals.length})
              </h3>
              <p className="text-xs text-slate-500">
                Review exact before/after diffs before approving. Every proposal preserves 5-stdio cap and vault:// hygiene.
              </p>
            </div>
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md">
              {(
                [
                  { id: 'active', label: 'Active' },
                  { id: 'all', label: 'All History' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setProposalFilter(f.id)}
                  className={`px-2 py-1 text-[11px] font-medium rounded whitespace-nowrap shrink-0 ${
                    proposalFilter === f.id
                      ? 'bg-white text-slate-900'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          <div
            data-testid="self-healing-proposals-list"
            className="divide-y divide-slate-200 max-h-[680px] overflow-y-auto"
          >
            {visibleProposals.length === 0 ? (
              <div className="p-6 text-xs text-slate-500">
                No auto-repair configuration proposals queued. Select <strong>Propose Repair</strong> on any detected incident to generate a digest-bound config diff.
              </div>
            ) : (
              visibleProposals.map((prop) => {
                const isActing = actingProposalId === prop.id;
                const statusClass =
                  prop.status === 'applied'
                    ? 'text-emerald-700'
                    : prop.status === 'approved_staged'
                      ? 'text-teal-700'
                      : prop.status === 'dismissed'
                        ? 'text-slate-400'
                        : 'text-amber-700';

                return (
                  <div
                    key={prop.id}
                    data-testid={`repair-proposal-${prop.id}`}
                    className="p-4 space-y-3"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
                        <div className="text-slate-600">
                          <span className={`font-semibold uppercase ${statusClass}`}>
                            {prop.status.replace('_', ' ')}
                          </span>
                          <span className="text-slate-300"> · </span>
                          <span className="text-slate-900">{prop.targetFile}</span>
                          <span className="text-slate-300"> · </span>
                          <span>digest {prop.proposalDigest.slice(0, 12)}</span>
                          {prop.simulated && (
                            <>
                              <span className="text-slate-300"> · </span>
                              <span className="text-amber-700">drill-only</span>
                            </>
                          )}
                        </div>
                        <span className="text-slate-500">{prop.riskTier}</span>
                      </div>
                      <div className="text-xs font-semibold text-slate-900">{prop.title}</div>
                      <div className="text-xs text-slate-600">{prop.summary}</div>
                      <div className="text-[11px] text-slate-500">
                        Guardrails verified: 5-server stdio cap · vault:// placeholders · backup before apply · human approval required
                      </div>
                    </div>

                    {/* Before / Auto-Repaired Config Diff */}
                    <div className="grid grid-cols-1 xl:grid-cols-2 gap-2.5">
                      <div className="space-y-1 min-w-0">
                        <div className="text-[11px] font-medium text-slate-500">Current Config</div>
                        <pre className="p-2.5 rounded-md border border-slate-200 bg-slate-50 text-[11px] font-mono text-slate-700 overflow-x-auto max-h-44">
                          {prop.beforeSnippet}
                        </pre>
                      </div>
                      <div className="space-y-1 min-w-0">
                        <div className="text-[11px] font-medium text-teal-800">
                          Proposed Auto-Repaired Config
                        </div>
                        <pre className="p-2.5 rounded-md border border-teal-200 bg-teal-50/40 text-[11px] font-mono text-slate-900 overflow-x-auto max-h-44">
                          {prop.afterSnippet}
                        </pre>
                      </div>
                    </div>

                    <div className="text-[11px] text-slate-500 space-y-0.5">
                      <div>
                        <span className="font-medium text-slate-700">Rollback:</span> {prop.rollbackPlan}
                      </div>
                      {prop.statusNote && (
                        <div className="text-teal-800 font-medium">{prop.statusNote}</div>
                      )}
                    </div>

                    {/* Actions */}
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {prop.status === 'proposed' && prop.safeDirectApply && !prop.simulated && (
                        <button
                          type="button"
                          data-testid={`apply-proposal-${prop.id}`}
                          disabled={isActing}
                          onClick={() => void handleProposalAction(prop, 'apply_safe')}
                          className="px-3 py-1.5 text-xs font-medium rounded-md bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap shrink-0"
                        >
                          {isActing ? 'Applying...' : 'Apply Safe Repair'}
                        </button>
                      )}
                      {prop.status === 'proposed' && (
                        <button
                          type="button"
                          data-testid={`stage-proposal-${prop.id}`}
                          disabled={isActing}
                          onClick={() => void handleProposalAction(prop, 'approve_stage')}
                          className={`px-3 py-1.5 text-xs font-medium rounded-md disabled:opacity-50 whitespace-nowrap shrink-0 ${
                            prop.safeDirectApply && !prop.simulated
                              ? 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                              : 'bg-teal-700 text-white hover:bg-teal-800'
                          }`}
                        >
                          {isActing ? 'Staging...' : 'Approve & Stage'}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleCopyPatch(prop.id, prop.afterSnippet)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                      >
                        <Copy className="w-3 h-3" />
                        <span>{copiedId === prop.id ? 'Copied' : 'Copy Patch'}</span>
                      </button>
                      {prop.status !== 'dismissed' && prop.status !== 'applied' && (
                        <button
                          type="button"
                          disabled={isActing}
                          onClick={() => void handleProposalAction(prop, 'dismiss')}
                          className="px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 text-slate-500 hover:text-slate-800 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
                        >
                          Dismiss
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>
      </div>

      {/* 3. Recent Diagnostic Runs Audit Table */}
      <section className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-200">
        <div className="p-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Diagnostic Routine Run History ({snapshot.recentRuns.length})
            </h3>
            <p className="text-xs text-slate-500">
              Persisted record of diagnostic sweeps and fault drills triggered from Security Ops.
            </p>
          </div>
          <div className="text-xs text-slate-500 font-mono">
            Auto-overwrite: disabled · Approval gate: enforced
          </div>
        </div>

        {snapshot.recentRuns.length === 0 ? (
          <div className="p-5 text-xs text-slate-500">
            No manual diagnostic runs logged yet. Trigger <strong>Run Full Diagnostic</strong> or a targeted routine above to record an auditable snapshot.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] text-slate-500">
                  <th className="py-2.5 px-4 font-medium">Timestamp</th>
                  <th className="py-2.5 px-4 font-medium">Routine</th>
                  <th className="py-2.5 px-4 font-medium text-right">Duration</th>
                  <th className="py-2.5 px-4 font-medium text-right">Checks (P/W/F)</th>
                  <th className="py-2.5 px-4 font-medium text-right">Incidents</th>
                  <th className="py-2.5 px-4 font-medium">Summary</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {snapshot.recentRuns.slice(0, 10).map((run) => (
                  <tr key={run.id} className="hover:bg-slate-50/60">
                    <td className="py-2.5 px-4 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                      {run.startedAt}
                    </td>
                    <td className="py-2.5 px-4 font-medium text-slate-900 whitespace-nowrap">
                      {run.routineLabel}
                      {run.simulatedDrill && (
                        <span className="text-amber-700 font-mono text-[11px]"> · drill</span>
                      )}
                    </td>
                    <td className="py-2.5 px-4 font-mono tabular-nums text-slate-600 text-right whitespace-nowrap">
                      {run.durationMs} ms
                    </td>
                    <td className="py-2.5 px-4 font-mono tabular-nums text-right whitespace-nowrap">
                      <span className="text-emerald-700">{run.passCount}</span>
                      <span className="text-slate-400">/</span>
                      <span className="text-amber-700">{run.warnCount}</span>
                      <span className="text-slate-400">/</span>
                      <span className={run.failCount > 0 ? 'text-rose-700 font-semibold' : 'text-slate-600'}>
                        {run.failCount}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 font-mono tabular-nums text-right text-slate-900 whitespace-nowrap">
                      {run.incidentsDetected}
                    </td>
                    <td className="py-2.5 px-4 text-slate-600">{run.summary}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
