import { useEffect, useState } from 'react';
import {
  Activity,
  Ban,
  CheckCircle2,
  Copy,
  Cpu,
  Download,
  Globe,
  HeartPulse,
  Lock,
  Package,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Stethoscope,
} from 'lucide-react';
import {
  api,
  type RevocationTargetType,
  type SecOpsOverviewResponse,
  type SecretLeakScanResult,
} from '../api';
import { EcosystemAndEvolutionTab } from './EcosystemAndEvolutionTab';
import { HealthTelemetryChart } from './HealthTelemetryChart';
import { SelfHealingTab } from './SelfHealingTab';

type SecOpsTab =
  | 'timeline'
  | 'self_healing'
  | 'supply_chain'
  | 'sandbox_mcp'
  | 'resources'
  | 'doctor'
  | 'ecosystem_evolution';
type EventFilter = 'all' | 'critical' | 'revocations' | 'approvals';

export function SecurityOpsView() {
  const [data, setData] = useState<SecOpsOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [scanningOsv, setScanningOsv] = useState(false);
  const [activeTab, setActiveTab] = useState<SecOpsTab>('timeline');
  const [eventFilter, setEventFilter] = useState<EventFilter>('all');
  const [error, setError] = useState<string | null>(null);

  // Trust Revocation form state
  const [revokeType, setRevokeType] = useState<RevocationTargetType>('tool');
  const [revokeTarget, setRevokeTarget] = useState('');
  const [revokeReason, setRevokeReason] = useState('');
  const [revokeBusy, setRevokeBusy] = useState(false);

  // Secret Leak Prevention tester state
  const [secretInput, setSecretInput] = useState('');
  const [secretScanResult, setSecretScanResult] = useState<SecretLeakScanResult | null>(null);
  const [secretBusy, setSecretBusy] = useState(false);

  const [copiedId, setCopiedId] = useState<string | null>(null);

  async function loadOverview() {
    setError(null);
    try {
      const res = await api.getSecOpsOverview();
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load Security Operations data.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadOverview();
  }, []);

  const [exportingBundle, setExportingBundle] = useState(false);

  async function handleExportAuditBundle() {
    setExportingBundle(true);
    setError(null);
    try {
      const bundle = await api.getAuditBundle();
      const json = JSON.stringify(bundle, null, 2);
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `sprout-os-audit-bundle-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to export audit bundle.');
    } finally {
      setExportingBundle(false);
    }
  }

  async function handleRunOsvScan() {
    setScanningOsv(true);
    setError(null);
    try {
      const res = await api.runOsvSupplyChainScan();
      setData(res);
      setActiveTab('supply_chain');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'OSV vulnerability scan failed.');
    } finally {
      setScanningOsv(false);
    }
  }

  async function handleRevokeSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!revokeTarget.trim()) return;
    setRevokeBusy(true);
    setError(null);
    try {
      const res = await api.revokeTrustTarget({
        targetType: revokeType,
        targetId: revokeTarget.trim(),
        reason: revokeReason.trim() || 'Revoked via Security Operations console',
      });
      setData(res.overview);
      setRevokeTarget('');
      setRevokeReason('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to revoke target.');
    } finally {
      setRevokeBusy(false);
    }
  }

  async function handleRestoreRevocation(id: string) {
    setRevokeBusy(true);
    setError(null);
    try {
      const res = await api.restoreTrustTarget(id);
      setData(res.overview);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to restore target.');
    } finally {
      setRevokeBusy(false);
    }
  }

  async function handleScanSecrets(overridePayload?: string) {
    const payload = overridePayload ?? secretInput;
    if (!payload.trim()) return;
    setSecretBusy(true);
    setError(null);
    try {
      const res = await api.scanSecretLeaks(payload, 'secops_console_probe');
      setSecretScanResult(res.result);
      setData((prev) => (prev ? { ...prev, securityEvents: res.securityEvents } : prev));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Secret leak scan failed.');
    } finally {
      setSecretBusy(false);
    }
  }

  function handleCopy(id: string, text: string) {
    void navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedId(id);
    window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1600);
  }

  if (loading && !data) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg p-6 text-sm text-slate-500">
        Loading Security Operations, Supply Chain Guardian, and Resource Intelligence...
      </div>
    );
  }

  if (!data) {
    return (
      <div className="bg-white border border-rose-200 rounded-lg p-6 text-sm text-rose-800 space-y-2">
        <div>{error || 'Unable to load Security Operations data.'}</div>
        <button
          type="button"
          onClick={() => void loadOverview()}
          className="px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
        >
          Retry
        </button>
      </div>
    );
  }

  const activeRevocations = data.revocations.entries.filter((e) => e.active);
  const filteredEvents = data.securityEvents.events.filter((ev) => {
    if (eventFilter === 'all') return true;
    if (eventFilter === 'critical') {
      return ev.category === 'firewall_block' || ev.category === 'secret_leak_blocked' || ev.severity === 'critical';
    }
    if (eventFilter === 'revocations') {
      return ev.category === 'trust_revoked' || ev.category === 'trust_restored';
    }
    return ev.category === 'hitl_required' || ev.category === 'hitl_decision';
  });

  return (
    <div data-testid="secops-view" className="space-y-5">
      {/* Header & Top Metrics */}
      <section className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-200">
        <div className="p-5 flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <h1 className="text-lg font-semibold text-slate-900">
              Security Operations &amp; Infrastructure Intelligence
            </h1>
            <p className="text-xs text-slate-500 max-w-3xl">
              Supply Chain Guardian (OSV.dev zero-key scanning), Trust Revocation Engine, Secret Leak Prevention, Per-Server Sandbox Profiles, Live CPU/RAM Resource Intelligence, and Architecture Doctor.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="run-osv-scan-btn"
              disabled={scanningOsv}
              onClick={() => void handleRunOsvScan()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Package className="w-3.5 h-3.5" />
              <span>{scanningOsv ? 'Scanning OSV...' : 'Run Live OSV Scan'}</span>
            </button>
            <button
              type="button"
              data-testid="export-audit-bundle-btn"
              disabled={exportingBundle}
              onClick={() => void handleExportAuditBundle()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{exportingBundle ? 'Exporting...' : 'Export Audit Bundle'}</span>
            </button>
            <button
              type="button"
              onClick={() => void loadOverview()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {/* 4 Flat Single-Elevation Metrics (Zero Pills) */}
        <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
          <div className="p-4 space-y-1">
            <div className="text-xs text-slate-500">
              Architecture Doctor · <span className="font-mono text-emerald-700">measured</span>
            </div>
            <div
              data-testid="doctor-score-value"
              className="text-2xl font-semibold font-mono tabular-nums text-slate-900"
            >
              {data.architectureDoctor.score}%
            </div>
            <div className="text-xs text-slate-500 font-mono tabular-nums">
              {data.architectureDoctor.passCount} pass · {data.architectureDoctor.warnCount} warn ·{' '}
              {data.architectureDoctor.failCount} fail
            </div>
          </div>

          <div className="p-4 space-y-1">
            <div className="text-xs text-slate-500">
              Supply Chain · <span className="font-mono text-slate-600">{data.supplyChain.osvMode}</span>
            </div>
            <div className="text-2xl font-semibold font-mono tabular-nums text-slate-900">
              {data.supplyChain.summary.vulnerablePackages} advisories
            </div>
            <div className="text-xs text-slate-500 font-mono tabular-nums">
              {data.supplyChain.summary.exactPinnedPackages}/{data.supplyChain.summary.totalPackages} pinned ·{' '}
              {data.supplyChain.summary.upstreamPinnedSkillsCount} skills pinned
            </div>
          </div>

          <div className="p-4 space-y-1">
            <div className="text-xs text-slate-500">
              Trust Revocations &amp; Events · <span className="font-mono text-emerald-700">live</span>
            </div>
            <div
              data-testid="active-revocations-count"
              className="text-2xl font-semibold font-mono tabular-nums text-slate-900"
            >
              {activeRevocations.length} revoked
            </div>
            <div className="text-xs text-slate-500 font-mono tabular-nums">
              {data.securityEvents.events.length} timeline events · {data.mcpInfra.declaredToolsCount} declared tools
            </div>
          </div>

          <div className="p-4 space-y-1">
            <div className="text-xs text-slate-500">
              Host RAM &amp; Concurrency · <span className="font-mono text-emerald-700">measured</span>
            </div>
            <div className="text-2xl font-semibold font-mono tabular-nums text-slate-900">
              {data.resourceIntelligence.freeRamGb.toFixed(2)} GB free
            </div>
            <div className="text-xs text-slate-500 font-mono tabular-nums">
              Sprout RSS {data.resourceIntelligence.sproutProcessRssMb ?? data.resourceIntelligence.hostProcessRssMb} MB · Max concurrency{' '}
              {data.resourceIntelligence.adaptiveConcurrencyLimit}
            </div>
          </div>
        </div>

        {/* Segmented Sub-View Navigation */}
        <div className="px-5 py-3 flex flex-wrap items-center gap-1.5 bg-slate-50/60">
          {(
            [
              { id: 'timeline', label: `Timeline & Revocation (${data.securityEvents.events.length})`, icon: ShieldAlert },
              {
                id: 'self_healing',
                label: `Self-Healing (${data.architectureDoctor.failCount + data.architectureDoctor.warnCount + data.resourceIntelligence.anomalies.length})`,
                icon: HeartPulse,
              },
              { id: 'supply_chain', label: `Supply Chain (${data.supplyChain.summary.totalPackages})`, icon: Package },
              { id: 'sandbox_mcp', label: `Sandbox & MCP Infra (${data.sandboxProfiles.length})`, icon: Lock },
              { id: 'resources', label: `Resources (${data.resourceIntelligence.anomalies.length} alerts)`, icon: Cpu },
              { id: 'doctor', label: `Architecture Doctor (${data.architectureDoctor.passCount}/${data.architectureDoctor.checks.length})`, icon: Stethoscope },
              { id: 'ecosystem_evolution', label: 'Ecosystem APIs & Evolution', icon: Globe },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                data-testid={`secops-tab-${tab.id}`}
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'border-teal-600 bg-white text-teal-900'
                    : 'border-transparent text-slate-600 hover:bg-white hover:text-slate-900'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </section>

      {error && (
        <div className="p-3 rounded-lg border border-rose-200 bg-rose-50 text-xs text-rose-800">
          {error}
        </div>
      )}

      {/* TAB 1: Security Event Timeline, Trust Revocation Engine & Secret Leak Prevention */}
      {activeTab === 'timeline' && (
        <div className="space-y-5">
          <HealthTelemetryChart
            points={data.healthTelemetryHistory ?? []}
            testId="secops-telemetry-chart"
            onOpenSelfHealing={() => setActiveTab('self_healing')}
          />

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left 7 cols: Security Event Timeline */}
          <section className="lg:col-span-7 bg-white border border-slate-200 rounded-lg divide-y divide-slate-200">
            <div className="p-4 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Security Event Timeline</h2>
                <p className="text-xs text-slate-500">
                  Append-only sanitized audit trail of firewall blocks, policy verdicts, secret leaks, and revocations.
                </p>
              </div>
              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md">
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'critical', label: 'Blocks & Leaks' },
                    { id: 'revocations', label: 'Revocations' },
                    { id: 'approvals', label: 'Policy Gates' },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setEventFilter(f.id)}
                    className={`px-2.5 py-1 text-xs font-medium rounded whitespace-nowrap shrink-0 ${
                      eventFilter === f.id
                        ? 'bg-white text-slate-900'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            <div data-testid="security-event-timeline" className="divide-y divide-slate-100 max-h-[540px] overflow-y-auto">
              {filteredEvents.length === 0 ? (
                <div className="p-6 text-xs text-slate-500">
                  No security events recorded for this filter yet. Trigger a revocation, secret scan, or MCP firewall check to observe live audit logging.
                </div>
              ) : (
                filteredEvents.slice(0, 40).map((ev) => (
                  <div key={ev.id} className="p-3.5 space-y-1 hover:bg-slate-50/70">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="font-mono text-slate-700">
                        <span
                          className={`font-semibold ${
                            ev.severity === 'critical'
                              ? 'text-rose-700'
                              : ev.severity === 'high' || ev.severity === 'warn'
                                ? 'text-amber-700'
                                : 'text-teal-700'
                          }`}
                        >
                          {ev.severity}
                        </span>
                        <span className="text-slate-400"> · </span>
                        <span className="text-slate-900 font-medium">{ev.category}</span>
                        <span className="text-slate-400"> · </span>
                        <span>{ev.target}</span>
                      </div>
                      <span className="font-mono tabular-nums text-[11px] text-slate-500">
                        {ev.timestamp}
                      </span>
                    </div>
                    <div className="text-xs text-slate-700">{ev.summary}</div>
                  </div>
                ))
              )}
            </div>
          </section>

          {/* Right 5 cols: Trust Revocation Engine + Secret Leak Prevention */}
          <div className="lg:col-span-5 space-y-5">
            <section className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-200">
              <div className="p-4">
                <h2 className="text-sm font-semibold text-slate-900">Trust Revocation Engine</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Immediately block any compromised skill, tool, or MCP server at runtime without deleting files.
                </p>
              </div>
              <form onSubmit={(e) => void handleRevokeSubmit(e)} className="p-4 space-y-3">
                <div className="grid grid-cols-3 gap-2">
                  <select
                    aria-label="Target type"
                    value={revokeType}
                    onChange={(e) => setRevokeType(e.target.value as RevocationTargetType)}
                    className="px-2.5 py-2 text-xs border border-slate-300 rounded-md bg-white text-slate-900"
                  >
                    <option value="tool">Tool</option>
                    <option value="skill">Skill</option>
                    <option value="mcp_server">MCP Server</option>
                  </select>
                  <input
                    type="text"
                    data-testid="revoke-target-input"
                    placeholder="e.g. search_tools or graphify"
                    value={revokeTarget}
                    onChange={(e) => setRevokeTarget(e.target.value)}
                    className="col-span-2 px-2.5 py-2 text-xs font-mono border border-slate-300 rounded-md bg-white text-slate-900"
                  />
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    data-testid="revoke-reason-input"
                    placeholder="Revocation reason (CVE, drift, suspicious behavior)"
                    value={revokeReason}
                    onChange={(e) => setRevokeReason(e.target.value)}
                    className="flex-1 px-2.5 py-2 text-xs border border-slate-300 rounded-md bg-white text-slate-900"
                  />
                  <button
                    type="submit"
                    data-testid="revoke-submit-btn"
                    disabled={revokeBusy || !revokeTarget.trim()}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md bg-rose-700 text-white hover:bg-rose-800 disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    <Ban className="w-3.5 h-3.5" />
                    <span>Revoke</span>
                  </button>
                </div>
              </form>

              <div className="divide-y divide-slate-100 max-h-56 overflow-y-auto">
                {data.revocations.entries.length === 0 ? (
                  <div className="p-4 text-xs text-slate-500">
                    Zero active revocations. All pinned skills and declared tools remain trusted.
                  </div>
                ) : (
                  data.revocations.entries.map((entry) => (
                    <div key={entry.id} className="p-3.5 flex items-start justify-between gap-3 text-xs">
                      <div className="space-y-0.5 min-w-0">
                        <div className="font-mono font-medium text-slate-900">
                          {entry.targetType}:{entry.targetId}{' '}
                          <span className={entry.active ? 'text-rose-700' : 'text-emerald-700'}>
                            ({entry.active ? 'revoked' : 'restored'})
                          </span>
                        </div>
                        <div className="text-slate-600">{entry.reason}</div>
                      </div>
                      {entry.active && (
                        <button
                          type="button"
                          disabled={revokeBusy}
                          onClick={() => void handleRestoreRevocation(entry.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>Restore</span>
                        </button>
                      )}
                    </div>
                  ))
                )}
              </div>
            </section>

            {/* Secret Leak Prevention Tester */}
            <section className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-200">
              <div className="p-4 flex items-start justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">Secret Leak Prevention</h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Runs inline on MCP arguments &amp; outputs. Raw secrets are blocked and never persisted.
                  </p>
                </div>
                <button
                  type="button"
                  data-testid="test-secret-leak-btn"
                  disabled={secretBusy}
                  onClick={() => {
                    const synthetic = 'GITHUB_TOKEN=ghp_1234567890abcdefghijklmnopQRSTUV';
                    setSecretInput(synthetic);
                    void handleScanSecrets(synthetic);
                  }}
                  className="px-2.5 py-1 text-xs font-medium rounded border border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100 whitespace-nowrap shrink-0"
                >
                  Test Synthetic PAT
                </button>
              </div>
              <div className="p-4 space-y-2.5">
                <textarea
                  rows={2}
                  value={secretInput}
                  onChange={(e) => setSecretInput(e.target.value)}
                  placeholder="Paste text or tool arguments to scan for leaked tokens, AWS keys, or PEM keys..."
                  className="w-full px-2.5 py-2 text-xs font-mono border border-slate-300 rounded-md bg-white text-slate-900"
                />
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-500">
                    Allows <span className="font-mono">vault://</span> placeholders; blocks raw keys.
                  </span>
                  <button
                    type="button"
                    disabled={secretBusy || !secretInput.trim()}
                    onClick={() => void handleScanSecrets()}
                    className="px-3 py-1.5 text-xs font-medium rounded-md bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    {secretBusy ? 'Scanning...' : 'Scan Payload'}
                  </button>
                </div>
                {secretScanResult && (
                  <div
                    data-testid="secret-scan-result"
                    className={`p-3 rounded-md border text-xs space-y-1 ${
                      secretScanResult.blocked
                        ? 'border-rose-200 bg-rose-50 text-rose-900'
                        : 'border-emerald-200 bg-emerald-50 text-emerald-900'
                    }`}
                  >
                    <div className="font-semibold">
                      {secretScanResult.blocked
                        ? `Blocked: ${secretScanResult.findings.length} secret leak(s) detected`
                        : 'Clean: zero raw secret patterns detected'}
                    </div>
                    {secretScanResult.findings.map((f, idx) => (
                      <div key={`${f.code}-${idx}`} className="font-mono text-[11px]">
                        {f.label} ({f.code}) · preview: {f.redactedPreview}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </section>
          </div>
          </div>
        </div>
      )}

      {/* TAB 2: Supply Chain Guardian & Dependency Risk Graph */}
      {activeTab === 'supply_chain' && (
        <section className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-200">
          <div className="p-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Supply Chain Guardian &amp; Dependency Risk Graph
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">{data.supplyChain.osvNote}</p>
            </div>
            <div className="text-xs font-mono text-slate-600 tabular-nums">
              {data.supplyChain.edges.length} graph edges · {data.supplyChain.summary.lockedSkillsCount} locked skills
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="py-2.5 px-4 font-medium">Package</th>
                  <th className="py-2.5 px-4 font-medium">Spec / Resolved</th>
                  <th className="py-2.5 px-4 font-medium">Pinning</th>
                  <th className="py-2.5 px-4 font-medium">License</th>
                  <th className="py-2.5 px-4 font-medium">OSV Advisories</th>
                  <th className="py-2.5 px-4 font-medium">Risk</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.supplyChain.packages.map((pkg) => (
                  <tr key={`${pkg.section}:${pkg.name}`} className="hover:bg-slate-50/70">
                    <td className="py-2 px-4 font-mono font-medium text-slate-900">
                      {pkg.name}
                      <span className="text-slate-400 font-normal"> · {pkg.section === 'devDependencies' ? 'dev' : 'runtime'}</span>
                    </td>
                    <td className="py-2 px-4 font-mono tabular-nums text-slate-700">
                      {pkg.specVersion} → {pkg.resolvedVersion}
                    </td>
                    <td className="py-2 px-4 font-mono">
                      <span className={pkg.exactPinned ? 'text-emerald-700' : 'text-amber-700'}>
                        {pkg.exactPinned ? 'exact pinned' : 'range (^)'}
                      </span>
                    </td>
                    <td className="py-2 px-4 font-mono text-slate-700">
                      {pkg.license}{' '}
                      <span
                        className={
                          pkg.licenseStatus === 'compatible'
                            ? 'text-emerald-700'
                            : pkg.licenseStatus === 'copyleft_review'
                              ? 'text-amber-700'
                              : 'text-slate-500'
                        }
                      >
                        ({pkg.licenseStatus})
                      </span>
                    </td>
                    <td className="py-2 px-4 font-mono tabular-nums">
                      {pkg.vulnerabilities.length === 0 ? (
                        <span className="text-emerald-700">0 advisories</span>
                      ) : (
                        <span className="text-rose-700 font-semibold">
                          {pkg.vulnerabilities.map((v) => v.id).join(', ')}
                        </span>
                      )}
                    </td>
                    <td className="py-2 px-4 font-mono font-medium">
                      <span
                        className={
                          pkg.riskLevel === 'high'
                            ? 'text-rose-700'
                            : pkg.riskLevel === 'medium'
                              ? 'text-amber-700'
                              : 'text-emerald-700'
                        }
                      >
                        {pkg.riskLevel}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* TAB 3: Per-Server Sandbox Profiles & Next-Gen MCP Infrastructure */}
      {activeTab === 'sandbox_mcp' && (
        <div className="space-y-5">
          <section className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-200">
            <div className="p-4 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Next-Gen MCP Infrastructure (Rate Limiter, Deduplicator &amp; Server Health)
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Per-tool sliding-window rate limits, 750ms read-only request deduplication, spec-native TTL cache, and server health scoring.
                </p>
              </div>
              <div className="text-xs font-mono tabular-nums text-slate-600">
                Throttled: {data.mcpInfra.rateLimiter.totalThrottled} · Deduped hits:{' '}
                {data.mcpInfra.deduplicator.dedupedHits} · Cache hit {data.mcpInfra.cacheStats.hitRatePct}%
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="py-2 px-4 font-medium">Server</th>
                    <th className="py-2 px-4 font-medium">Transport</th>
                    <th className="py-2 px-4 font-medium">Health Score</th>
                    <th className="py-2 px-4 font-medium">Status</th>
                    <th className="py-2 px-4 font-medium">Credentials</th>
                    <th className="py-2 px-4 font-medium">Assessment</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.mcpInfra.serverHealth.map((srv) => (
                    <tr key={srv.server} className="hover:bg-slate-50/70">
                      <td className="py-2 px-4 font-mono font-medium text-slate-900">{srv.server}</td>
                      <td className="py-2 px-4 font-mono text-slate-600">{srv.transport}</td>
                      <td className="py-2 px-4 font-mono tabular-nums font-semibold text-slate-900">
                        {srv.healthScore} / 100
                      </td>
                      <td className="py-2 px-4 font-mono">
                        <span
                          className={
                            srv.status === 'healthy'
                              ? 'text-emerald-700'
                              : srv.status === 'revoked'
                                ? 'text-rose-700 font-semibold'
                                : 'text-amber-700'
                          }
                        >
                          {srv.status}
                        </span>
                      </td>
                      <td className="py-2 px-4 font-mono text-slate-600">
                        {srv.usesVault ? 'vault:// broker' : 'zero-key'}
                      </td>
                      <td className="py-2 px-4 text-slate-600">{srv.note}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-200">
            <div className="p-4">
              <h2 className="text-sm font-semibold text-slate-900">
                Per-Server Least-Privilege Sandbox Profiles (OPA / srt)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Each active server receives explicit filesystem, network domain, and env allowlists plus permanent credential path denials.
              </p>
            </div>
            <div className="divide-y divide-slate-200">
              {data.sandboxProfiles.map((prof) => (
                <div key={prof.server} className="p-4 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs font-mono">
                      <span className="font-semibold text-slate-900">{prof.server}</span>
                      <span className="text-slate-400"> · </span>
                      <span className="text-teal-700">{prof.profileTier}</span>
                      <span className="text-slate-400"> · </span>
                      <span className="text-slate-600">{prof.transport}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleCopy(`prof-${prof.server}`, prof.profileJson)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                    >
                      <Copy className="w-3 h-3" />
                      <span>{copiedId === `prof-${prof.server}` ? 'Copied JSON' : 'Copy Policy JSON'}</span>
                    </button>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                    <div>
                      <div className="text-slate-500">FS Read / Write Allow</div>
                      <div className="font-mono text-slate-800 mt-0.5">
                        R: {prof.fsReadAllow.join(', ') || 'none'} · W: {prof.fsWriteAllow.join(', ') || 'none'}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500">Network Egress Allowlist</div>
                      <div className="font-mono text-slate-800 mt-0.5">
                        {prof.networkAllowDomains.join(', ') || 'deny-all (offline)'}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500">Env Allowlist (vault:// only)</div>
                      <div className="font-mono text-slate-800 mt-0.5">
                        {prof.allowedEnvKeys.join(', ') || 'none required'}
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {/* TAB 4: Resource Intelligence & Runtime Behavior Monitor */}
      {activeTab === 'resources' && (
        <div className="space-y-5">
          {/* Memory-Aware Model Selection & Behavior Anomalies */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <section className="lg:col-span-6 bg-white border border-slate-200 rounded-lg p-4 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-slate-900">
                  Memory-Aware Model &amp; Concurrency Policy
                </h2>
                <span className="text-xs font-mono text-amber-700">
                  estimated · not benchmarked
                </span>
              </div>
              <div className="text-sm font-medium text-teal-800">
                {data.resourceIntelligence.recommendedModelTier.label}
              </div>
              <p className="text-xs text-slate-600">
                {data.resourceIntelligence.recommendedModelTier.reason}
              </p>
              <div className="pt-2 border-t border-slate-100 text-xs font-mono tabular-nums text-slate-700 flex flex-wrap gap-4">
                <span>Pressure: {data.resourceIntelligence.ramPressureLevel}</span>
                <span>Adaptive Concurrency: {data.resourceIntelligence.adaptiveConcurrencyLimit}</span>
                <span>
                  Sprout Process RSS: {data.resourceIntelligence.sproutProcessRssMb ?? data.resourceIntelligence.hostProcessRssMb} MB
                </span>
                <span>
                  Sampler: {data.resourceIntelligence.processTelemetrySource}
                </span>
              </div>
            </section>

            <section className="lg:col-span-6 bg-white border border-slate-200 rounded-lg p-4 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
                  <Activity className="w-4 h-4 text-teal-700" />
                  <span>Runtime Behavior Monitor</span>
                </h2>
                <span className="text-xs font-mono text-slate-500">
                  {data.resourceIntelligence.anomalies.length} active alert(s)
                </span>
              </div>
              {data.resourceIntelligence.anomalies.length === 0 ? (
                <div className="text-xs text-emerald-700 flex items-center gap-1.5 pt-1">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>No suspicious processes, reverse shells, or monotonic memory-leak slopes detected.</span>
                </div>
              ) : (
                <div className="space-y-2 max-h-36 overflow-y-auto">
                  {data.resourceIntelligence.anomalies.map((an) => (
                    <div key={an.id} className="text-xs border border-amber-200 bg-amber-50 rounded p-2 text-amber-950">
                      <div className="font-mono font-semibold">
                        {an.severity} · {an.code} {an.pid ? `(PID ${an.pid})` : ''}
                      </div>
                      <div>{an.detail}</div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>

          {/* Pre-Launch RAM Predictor for Disabled MCP Servers */}
          <section className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-200">
            <div className="p-4">
              <h2 className="text-sm font-semibold text-slate-900">
                Pre-Launch RAM Predictor (Disabled / Staged MCP Servers)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Simulates projected free RAM and the 5-server stdio cap before starting any disabled server.
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="py-2 px-4 font-medium">Staged Server</th>
                    <th className="py-2 px-4 font-medium">RAM Impact</th>
                    <th className="py-2 px-4 font-medium">Projected Free RAM</th>
                    <th className="py-2 px-4 font-medium">Projected Stdio</th>
                    <th className="py-2 px-4 font-medium">Verdict</th>
                    <th className="py-2 px-4 font-medium">Reason</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.resourceIntelligence.launchPredictions.map((pred) => (
                    <tr key={pred.server} className="hover:bg-slate-50/70">
                      <td className="py-2 px-4 font-mono font-medium text-slate-900">{pred.server}</td>
                      <td className="py-2 px-4 font-mono tabular-nums text-slate-700">
                        +{pred.estimatedRamMb} MB ({pred.ramSource})
                      </td>
                      <td className="py-2 px-4 font-mono tabular-nums text-slate-900">
                        {pred.projectedFreeRamGb.toFixed(2)} GB
                      </td>
                      <td className="py-2 px-4 font-mono tabular-nums text-slate-700">
                        {pred.projectedStdioCount} / 5
                      </td>
                      <td className="py-2 px-4 font-mono font-semibold">
                        <span
                          className={
                            pred.verdict === 'safe'
                              ? 'text-emerald-700'
                              : pred.verdict === 'warn_tight'
                                ? 'text-amber-700'
                                : 'text-rose-700'
                          }
                        >
                          {pred.verdict}
                        </span>
                      </td>
                      <td className="py-2 px-4 text-slate-600">{pred.reason}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Live Measured OS Processes */}
          <section className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-200">
            <div className="p-4 flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Live Per-Process CPU &amp; RAM Telemetry
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Top running processes sampled via OS <span className="font-mono">ps</span> ({data.resourceIntelligence.processTelemetrySource}).
                </p>
              </div>
              <span className="text-xs font-mono text-slate-500">
                {data.resourceIntelligence.topProcesses.length} sampled
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="py-2 px-4 font-medium">PID</th>
                    <th className="py-2 px-4 font-medium">RSS (MB)</th>
                    <th className="py-2 px-4 font-medium">CPU %</th>
                    <th className="py-2 px-4 font-medium">Elapsed</th>
                    <th className="py-2 px-4 font-medium">Command</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.resourceIntelligence.topProcesses.map((proc) => (
                    <tr key={proc.pid} className="hover:bg-slate-50/70">
                      <td className="py-2 px-4 font-mono tabular-nums text-slate-700">{proc.pid}</td>
                      <td className="py-2 px-4 font-mono tabular-nums font-medium text-slate-900">
                        {proc.rssMb} MB
                      </td>
                      <td className="py-2 px-4 font-mono tabular-nums text-slate-700">
                        {proc.cpuPct !== null && proc.cpuPct !== undefined ? (
                          `${proc.cpuPct}%`
                        ) : (
                          <span className="text-slate-400">Unavailable</span>
                        )}
                      </td>
                      <td className="py-2 px-4 font-mono tabular-nums text-slate-500">{proc.elapsed}</td>
                      <td className="py-2 px-4 font-mono text-[11px] text-slate-600 truncate max-w-md">
                        {proc.command}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* TAB 5: Architecture Doctor */}
      {activeTab === 'doctor' && (
        <section
          data-testid="architecture-doctor-panel"
          className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-200"
        >
          <div className="p-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Architecture Doctor — Workspace Structural Diagnostics
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Audits stdio cap, secret broker hygiene, single failover truth, lockfile integrity, revocation alignment, overlaps, supply chain, and 8 GB RAM safety.
              </p>
            </div>
            <div className="text-xs font-mono tabular-nums text-slate-700">
              Score: <strong className="text-teal-700">{data.architectureDoctor.score}%</strong> ·{' '}
              {data.architectureDoctor.checkedAt}
            </div>
          </div>

          <div className="divide-y divide-slate-100">
            {data.architectureDoctor.checks.map((chk) => (
              <div key={chk.id} className="p-4 flex flex-wrap items-start justify-between gap-4 text-xs">
                <div className="space-y-1 min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    {chk.status === 'pass' ? (
                      <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0" />
                    ) : (
                      <ShieldAlert
                        className={`w-4 h-4 shrink-0 ${
                          chk.status === 'fail' ? 'text-rose-700' : 'text-amber-700'
                        }`}
                      />
                    )}
                    <span className="font-semibold text-slate-900">{chk.title}</span>
                    <span
                      className={`font-mono uppercase text-[11px] font-semibold ${
                        chk.status === 'pass'
                          ? 'text-emerald-700'
                          : chk.status === 'fail'
                            ? 'text-rose-700'
                            : 'text-amber-700'
                      }`}
                    >
                      {chk.status}
                    </span>
                  </div>
                  <div className="text-slate-700">{chk.detail}</div>
                  {chk.status !== 'pass' && (
                    <div className="text-slate-500">Remediation: {chk.remediation}</div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* TAB 6: Zero-Key Ecosystem APIs (Official MCP Registry + deps.dev OpenSSF Scorecard) & PR-Safe Evolution Lab */}
      {activeTab === 'ecosystem_evolution' && <EcosystemAndEvolutionTab />}

      {/* TAB 7: Self-Healing Runtime Monitor, Diagnostic Routines & Auto-Repaired Config Proposals */}
      {activeTab === 'self_healing' && (
        <SelfHealingTab onStateMutated={() => void loadOverview()} />
      )}
    </div>
  );
}
