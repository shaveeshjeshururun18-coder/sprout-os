import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Download,
  ExternalLink,
  FileCode2,
  FlaskConical,
  GitBranch,
  Play,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Users,
} from 'lucide-react';
import {
  api,
  type BlueprintFactoryPlanResponse,
  type BlueprintOverviewResponse,
  type BlueprintSpecialistReviewResponse,
  type BlueprintVerifyResponse,
} from '../api';

export function EvolutionBlueprintTab() {
  const [data, setData] = useState<BlueprintOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [phaseFilter, setPhaseFilter] = useState<'all' | '1' | '2' | '3'>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [searchTerm, setSearchTerm] = useState('');

  const [verifyBusy, setVerifyBusy] = useState(false);
  const [verifyRes, setVerifyRes] = useState<BlueprintVerifyResponse | null>(null);

  const [otelBusy, setOtelBusy] = useState(false);

  const [selectedRepoId, setSelectedRepoId] = useState('01');
  const [factoryBusy, setFactoryBusy] = useState(false);
  const [factoryPlan, setFactoryPlan] = useState<BlueprintFactoryPlanResponse | null>(null);

  const [reviewBusy, setReviewBusy] = useState(false);
  const [reviewRes, setReviewRes] = useState<BlueprintSpecialistReviewResponse | null>(null);
  const [assumeBenchPass, setAssumeBenchPass] = useState(false);

  const [licenseInput, setLicenseInput] = useState('AGPL-3.0');
  const [licenseCheckMsg, setLicenseCheckMsg] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getBlueprintOverview();
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load Master Evolution Blueprint.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const filteredRegistry = useMemo(() => {
    if (!data) return [];
    const q = searchTerm.trim().toLowerCase();
    return data.registry.filter((item) => {
      if (phaseFilter !== 'all' && String(item.phase) !== phaseFilter) return false;
      if (statusFilter !== 'all' && item.currentStatus !== statusFilter) return false;
      if (
        q &&
        !item.repo.toLowerCase().includes(q) &&
        !item.value.toLowerCase().includes(q) &&
        !item.extensionPoint.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [data, phaseFilter, statusFilter, searchTerm]);

  async function handleRunVerificationLab() {
    setVerifyBusy(true);
    setError(null);
    try {
      const res = await api.runBlueprintVerification();
      setVerifyRes(res);
      setData((prev) => (prev ? { ...prev, otel: res.otel } : prev));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification lab failed.');
    } finally {
      setVerifyBusy(false);
    }
  }

  async function handleToggleOtel(enabled: boolean, emitProbe = false) {
    setOtelBusy(true);
    setError(null);
    try {
      const res = await api.toggleBlueprintOtel(enabled, emitProbe);
      setData((prev) => (prev ? { ...prev, otel: res.otel } : prev));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update OTel tracer state.');
    } finally {
      setOtelBusy(false);
    }
  }

  async function handleExportSbom() {
    try {
      const sbom = await api.getBlueprintSbom();
      const blob = new Blob([JSON.stringify(sbom, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `sprout-os-cyclonedx-sbom-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to export CycloneDX SBOM.');
    }
  }

  async function handleBuildFactoryPlan(repoId: string) {
    setSelectedRepoId(repoId);
    setFactoryBusy(true);
    setError(null);
    try {
      const res = await api.buildBlueprintFactoryPlan(repoId);
      setFactoryPlan(res);
      setData((prev) => (prev ? { ...prev, otel: res.otel } : prev));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate Integration Factory plan.');
    } finally {
      setFactoryBusy(false);
    }
  }

  async function handleRunSpecialistReview(repoId: string) {
    setSelectedRepoId(repoId);
    setReviewBusy(true);
    setError(null);
    try {
      const res = await api.runBlueprintSpecialistReview({
        repoId,
        benchmarkBeatsBaseline: assumeBenchPass,
        windowsCompatible: true,
        measuredRamMb: 0,
        persistMemory: true,
      });
      setReviewRes(res);
      setData((prev) =>
        prev
          ? {
              ...prev,
              experiments: res.experiments,
              otel: res.otel,
            }
          : prev,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Specialist workflow failed.');
    } finally {
      setReviewBusy(false);
    }
  }

  async function handleCheckLicense(e: React.FormEvent) {
    e.preventDefault();
    try {
      const res = await api.checkBlueprintLicense(licenseInput);
      setLicenseCheckMsg(`${res.result.verdict} — ${res.result.reason}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'License gate check failed.');
    }
  }

  if (loading && !data) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg p-6 text-xs text-slate-500">
        Inspecting repository architecture, CycloneDX SBOM, 32-repo integration register, and experiment memory...
      </div>
    );
  }

  if (!data) {
    return (
      <div className="bg-white border border-rose-200 rounded-lg p-6 text-xs text-rose-800 space-y-2">
        <div>{error || 'Unable to load Master Evolution Blueprint.'}</div>
        <button
          type="button"
          onClick={() => void loadOverview()}
          className="px-3 py-1.5 rounded-md border border-slate-300 bg-white text-slate-800"
        >
          Retry
        </button>
      </div>
    );
  }

  const { manifest } = data;
  const nativeCount = data.registry.filter((r) => r.currentStatus === 'implemented_native').length;
  const adapterReadyCount = data.registry.filter((r) => r.currentStatus === 'adapter_contract_ready').length;

  return (
    <div data-testid="evolution-blueprint-tab" className="space-y-5">
      {error && (
        <div role="alert" className="p-3 rounded-lg border border-rose-200 bg-rose-50 text-xs text-rose-800">
          {error}
        </div>
      )}

      {/* 1. Self-Inspection Architecture Manifest & Supply-Chain Summary */}
      <section className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-200">
        <div className="p-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Self-Inspection Architecture Manifest &amp; Supply-Chain Gate
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Live scan of workspace source modules, Express API routes, exact dependency pins, CycloneDX 1.5 SBOM, and honest CI vs. physical Windows host status.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              data-testid="export-cyclonedx-sbom-btn"
              onClick={() => void handleExportSbom()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export CycloneDX SBOM</span>
            </button>
            <button
              type="button"
              data-testid="run-verification-lab-btn"
              disabled={verifyBusy}
              onClick={() => void handleRunVerificationLab()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap"
            >
              {verifyBusy ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
              <span>{verifyBusy ? 'Running Evals...' : 'Run Verification Lab'}</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 text-xs">
          <div className="p-4 space-y-0.5">
            <div className="text-slate-500">Inspected Modules</div>
            <div className="text-lg font-bold font-mono tabular-nums text-slate-900">
              {manifest.totals.modules} files
            </div>
            <div className="text-[11px] text-slate-500 font-mono tabular-nums">
              {manifest.totals.testFiles} test suites · {manifest.totals.apiRoutes} API routes
            </div>
          </div>
          <div className="p-4 space-y-0.5">
            <div className="text-slate-500">CycloneDX 1.5 SBOM</div>
            <div className="text-lg font-bold font-mono tabular-nums text-slate-900">
              {data.sbomSummary.componentCount} packages
            </div>
            <div className="text-[11px] text-slate-500 font-mono tabular-nums">
              {manifest.dependencyCounts.exactPinnedCount}/{manifest.dependencyCounts.total} exact-pinned · SHA {data.sbomSummary.manifestSha256.slice(0, 8)}
            </div>
          </div>
          <div className="p-4 space-y-0.5">
            <div className="text-slate-500">32-Repo Master Blueprint</div>
            <div className="text-lg font-bold font-mono tabular-nums text-teal-800">
              {nativeCount} native · {adapterReadyCount} ready
            </div>
            <div className="text-[11px] text-slate-500 font-mono tabular-nums">
              {data.registry.length} tracked · 0 MB idle RAM default
            </div>
          </div>
          <div className="p-4 space-y-0.5">
            <div className="text-slate-500">Experiment Memory</div>
            <div className="text-lg font-bold font-mono tabular-nums text-slate-900">
              {data.experiments.experiments.length} recorded
            </div>
            <div className="text-[11px] text-slate-500">
              Failures persisted to prevent silent repeats
            </div>
          </div>
        </div>

        {/* Truthful Feature Maturity Matrix + License Gate Probe */}
        <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
          <div className="lg:col-span-7 p-4 space-y-2.5">
            <div className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
              <FileCode2 className="w-3.5 h-3.5 text-teal-700" />
              <span>Truthful Feature Maturity &amp; Architecture Advisories</span>
            </div>
            <div className="divide-y divide-slate-100 border border-slate-200 rounded-md">
              {manifest.featureMatrix.map((f) => (
                <div key={f.id} className="p-2.5 text-xs flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="font-medium text-slate-900">{f.name}</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">{f.notes}</div>
                  </div>
                  <div className="text-[11px] font-mono text-right shrink-0 text-slate-600">
                    <span className="font-semibold text-teal-800">{f.status}</span>
                    <span aria-hidden="true"> · </span>
                    <span>Host Win11: {f.realWindowsHostVerified ? 'verified' : 'unverified'}</span>
                  </div>
                </div>
              ))}
            </div>
            {manifest.oversizedAdvisories.length > 0 && (
              <div className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-md p-2.5">
                <strong>Modularization advisory:</strong> {manifest.oversizedAdvisories[0].path} has{' '}
                <span className="font-mono tabular-nums">{manifest.oversizedAdvisories[0].lines}</span> lines. Blueprint routes have been extracted to{' '}
                <code className="font-mono">src/routes/blueprintRoutes.ts</code> as the first incremental step.
              </div>
            )}
          </div>

          <div className="lg:col-span-5 p-4 space-y-4">
            {/* License Gate Tester */}
            <form onSubmit={(e) => void handleCheckLicense(e)} className="space-y-2">
              <div className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-teal-700" />
                <span>Default-Deny SPDX License Admission Gate</span>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  aria-label="SPDX license expression"
                  value={licenseInput}
                  onChange={(e) => setLicenseInput(e.target.value)}
                  placeholder="e.g. MIT, AGPL-3.0, UNKNOWN"
                  className="flex-1 px-2.5 py-1.5 text-xs font-mono rounded-md border border-slate-300 bg-white text-slate-900"
                />
                <button
                  type="submit"
                  className="px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 whitespace-nowrap"
                >
                  Evaluate
                </button>
              </div>
              {licenseCheckMsg && (
                <div data-testid="license-gate-result" className="text-[11px] font-mono text-slate-700 bg-slate-50 border border-slate-200 rounded p-2">
                  {licenseCheckMsg}
                </div>
              )}
            </form>

            {/* OpenTelemetry Low-Overhead Redacting Tracer Control */}
            <div className="space-y-2 pt-3 border-t border-slate-200">
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
                  <Activity className="w-3.5 h-3.5 text-teal-700" />
                  <span>OpenTelemetry Redacting Tracer</span>
                </div>
                <span className="text-[11px] font-mono text-slate-600">
                  {data.otel.enabled ? 'ENABLED' : 'OFF (0 overhead)'}
                </span>
              </div>
              <div className="text-[11px] text-slate-500">
                Spans stored: <span className="font-mono tabular-nums text-slate-800">{data.otel.totalSpansStored}</span> · Redacted fields:{' '}
                <span className="font-mono tabular-nums text-emerald-700">{data.otel.totalRedactedFields}</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  data-testid="toggle-otel-btn"
                  disabled={otelBusy}
                  onClick={() => void handleToggleOtel(!data.otel.enabled, !data.otel.enabled)}
                  className="px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 disabled:opacity-50"
                >
                  {data.otel.enabled ? 'Disable Tracer' : 'Enable + Verify Redaction'}
                </button>
              </div>
              {data.otel.spans.length > 0 && (
                <div className="max-h-28 overflow-y-auto border border-slate-200 rounded-md divide-y divide-slate-100 text-[11px] font-mono">
                  {data.otel.spans.slice(0, 4).map((sp) => (
                    <div key={sp.spanId} className="px-2.5 py-1.5 flex items-center justify-between gap-2">
                      <span className="truncate text-slate-800">{sp.name}</span>
                      <span className="text-slate-500 shrink-0 tabular-nums">
                        {sp.durationMs}ms · {sp.redactedFieldsCount} redacted
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* 2. Verification Lab Output (Promptfoo Eval Suite + MCP Protocol Conformance) */}
      {verifyRes && (
        <section
          data-testid="verification-lab-results"
          className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-200"
        >
          <div className="p-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Verification Lab Results — Promptfoo Eval Harness &amp; MCP Conformance
              </h3>
              <p className="text-xs text-slate-500 font-mono">
                Eval: {verifyRes.evalReport.passedCount}/{verifyRes.evalReport.totalFixtures} ({verifyRes.evalReport.passRatePct}%) · MCP 2026-07-28: {verifyRes.mcpConformance.passedCount}/{verifyRes.mcpConformance.totalChecks} · Artifact Secret Scan: {verifyRes.secretScan.clean ? 'CLEAN (0 leaks)' : 'FINDINGS'}
              </p>
            </div>
            <span className="text-xs font-mono font-semibold text-emerald-700 flex items-center gap-1">
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>{verifyRes.evalReport.gateVerdict} / {verifyRes.mcpConformance.gateVerdict}</span>
            </span>
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 text-xs">
            <div className="p-4 space-y-2">
              <div className="font-semibold text-slate-700">Adversarial &amp; Regression Fixtures</div>
              <div className="divide-y divide-slate-100">
                {verifyRes.evalReport.results.map((r) => (
                  <div key={r.id} className="py-2 flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-medium text-slate-900">
                        <span className="font-mono text-slate-500 mr-1.5">{r.id}</span>
                        {r.title}
                      </div>
                      <div className="text-[11px] font-mono text-slate-500">{r.observed}</div>
                    </div>
                    <span className={`font-mono font-semibold shrink-0 ${r.passed ? 'text-emerald-700' : 'text-rose-700'}`}>
                      {r.passed ? 'PASS' : 'FAIL'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
            <div className="p-4 space-y-2">
              <div className="font-semibold text-slate-700">MCP Inspector Protocol Conformance</div>
              <div className="divide-y divide-slate-100">
                {verifyRes.mcpConformance.checks.map((c) => (
                  <div key={c.id} className="py-2 flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-medium text-slate-900">
                        <span className="font-mono text-slate-500 mr-1.5">{c.id}</span>
                        {c.name}
                      </div>
                      <div className="text-[11px] font-mono text-slate-500">{c.detail}</div>
                    </div>
                    <span className={`font-mono font-semibold shrink-0 ${c.passed ? 'text-emerald-700' : 'text-rose-700'}`}>
                      {c.passed ? 'PASS' : 'FAIL'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* 3. 32-Repository GitHub Integration Master Register & Integration Factory */}
      <section className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-200">
        <div className="p-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              GitHub Integration Master Blueprint — 32 Priority Repositories
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Curated adoption sequence mapped to exact Sprout-OS extension points. Zero blanket installs — run the 7-role Specialist Review or generate a feature-flagged Factory Bundle first.
            </p>
          </div>
          <label className="inline-flex items-center gap-2 text-xs text-slate-700">
            <input
              type="checkbox"
              checked={assumeBenchPass}
              onChange={(e) => setAssumeBenchPass(e.target.checked)}
              className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
            />
            <span>Simulate passing empirical benchmark</span>
          </label>
        </div>

        <div className="p-3 bg-slate-50/60 flex flex-wrap items-center gap-2 text-xs">
          <div className="inline-flex items-center gap-1 bg-white border border-slate-200 rounded-md p-0.5">
            {(['all', '1', '2', '3'] as const).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setPhaseFilter(p)}
                className={`px-2.5 py-1 rounded text-xs transition-colors whitespace-nowrap ${
                  phaseFilter === p ? 'bg-teal-700 text-white font-medium' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {p === 'all' ? 'All Phases (32)' : `Phase ${p}`}
              </button>
            ))}
          </div>
          <select
            aria-label="Filter by integration status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-2.5 py-1.5 text-xs rounded-md border border-slate-300 bg-white text-slate-800"
          >
            <option value="all">All statuses</option>
            <option value="implemented_native">Implemented native</option>
            <option value="adapter_contract_ready">Adapter contract ready</option>
            <option value="reference_only">Reference only</option>
            <option value="deferred_until_justified">Deferred until justified</option>
          </select>
          <input
            type="search"
            aria-label="Search 32-repo integration register"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Filter repo, capability, or file path..."
            className="px-2.5 py-1.5 text-xs rounded-md border border-slate-300 bg-white text-slate-900 flex-1 min-w-[180px]"
          />
        </div>

        <div className="overflow-x-auto max-h-96 overflow-y-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-[11px] text-slate-600 sticky top-0 z-10">
              <tr>
                <th className="py-2.5 px-3 font-semibold">#</th>
                <th className="py-2.5 px-3 font-semibold">Repository &amp; Value</th>
                <th className="py-2.5 px-3 font-semibold">Extension Point</th>
                <th className="py-2.5 px-3 font-semibold">Phase · License</th>
                <th className="py-2.5 px-3 font-semibold">Status</th>
                <th className="py-2.5 px-3 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredRegistry.map((item) => (
                <tr
                  key={item.id}
                  className={`hover:bg-slate-50/80 transition-colors ${selectedRepoId === item.id ? 'bg-teal-50/40' : ''}`}
                >
                  <td className="py-2.5 px-3 font-mono tabular-nums text-slate-500">{item.id}</td>
                  <td className="py-2.5 px-3">
                    <div className="flex items-center gap-1.5">
                      <a
                        href={item.url}
                        target="_blank"
                        rel="noreferrer"
                        className="font-mono font-semibold text-slate-900 hover:text-teal-700 inline-flex items-center gap-1"
                      >
                        <span>{item.repo}</span>
                        <ExternalLink className="w-3 h-3 text-slate-400" />
                      </a>
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">{item.value}</div>
                  </td>
                  <td className="py-2.5 px-3 font-mono text-[11px] text-slate-700">{item.extensionPoint}</td>
                  <td className="py-2.5 px-3 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                    P{item.phase} · {item.spdxCandidate}
                  </td>
                  <td className="py-2.5 px-3 font-mono text-[11px] whitespace-nowrap">
                    <span
                      className={
                        item.currentStatus === 'implemented_native'
                          ? 'text-emerald-700 font-semibold'
                          : item.currentStatus === 'adapter_contract_ready'
                            ? 'text-teal-700 font-medium'
                            : 'text-slate-500'
                      }
                    >
                      {item.currentStatus.replace(/_/g, ' ')}
                    </span>
                  </td>
                  <td className="py-2.5 px-3 text-right whitespace-nowrap space-x-1.5">
                    <button
                      type="button"
                      disabled={factoryBusy}
                      onClick={() => void handleBuildFactoryPlan(item.id)}
                      className="px-2 py-1 text-[11px] font-medium rounded border border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                    >
                      Factory Plan
                    </button>
                    <button
                      type="button"
                      disabled={reviewBusy}
                      onClick={() => void handleRunSpecialistReview(item.id)}
                      className="px-2 py-1 text-[11px] font-medium rounded bg-teal-700 text-white hover:bg-teal-800"
                    >
                      7-Role Review
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Factory Plan & 7-Role Specialist Workflow Outputs */}
        {(factoryPlan || reviewRes) && (
          <div className="grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 bg-slate-50/40 text-xs">
            {factoryPlan && (
              <div data-testid="factory-plan-output" className="p-4 space-y-2">
                <div className="font-semibold text-slate-900 flex items-center gap-1.5">
                  <GitBranch className="w-3.5 h-3.5 text-teal-700" />
                  <span>Integration Factory Bundle — {factoryPlan.bundle.repo}</span>
                </div>
                <div className="font-mono text-[11px] text-slate-700 space-y-1">
                  <div>Branch: {factoryPlan.bundle.worktreeBranch}</div>
                  <div>Extension Point: {factoryPlan.bundle.extensionPoint}</div>
                  <div>
                    Feature Flag: {factoryPlan.bundle.featureFlag.name} (default: false / no-op)
                  </div>
                  <div>
                    License Gate: {factoryPlan.bundle.licenseGate.verdict} ({factoryPlan.bundle.licenseGate.spdx})
                  </div>
                  <div>
                    SBOM: {factoryPlan.bundle.sbomSummary.bomFormat} {factoryPlan.bundle.sbomSummary.specVersion} · SHA{' '}
                    {factoryPlan.bundle.sbomSummary.manifestSha256.slice(0, 12)}
                  </div>
                </div>
                {factoryPlan.cliPreview && (
                  <div className="p-2.5 rounded border border-slate-200 bg-white font-mono text-[11px] text-slate-700">
                    On-demand CLI contract: {factoryPlan.cliPreview.command} (timeout {factoryPlan.cliPreview.timeoutMs}ms · 0 MB idle RAM · ambient secrets scrubbed)
                  </div>
                )}
              </div>
            )}

            {reviewRes && (
              <div data-testid="specialist-review-output" className="p-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="font-semibold text-slate-900 flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5 text-teal-700" />
                    <span>7-Role Specialist Review — {reviewRes.run.candidateRepo}</span>
                  </div>
                  <span
                    className={`font-mono font-semibold text-[11px] ${
                      reviewRes.run.finalSupervisorDecision === 'PROPOSE_DRAFT_PR'
                        ? 'text-emerald-700'
                        : reviewRes.run.finalSupervisorDecision === 'HOLD_FOR_HUMAN_REVIEW'
                          ? 'text-amber-700'
                          : 'text-rose-700'
                    }`}
                  >
                    {reviewRes.run.finalSupervisorDecision}
                  </span>
                </div>
                {reviewRes.priorFailure.repeated && reviewRes.priorFailure.lastFailure && (
                  <div className="text-[11px] text-amber-800 flex items-center gap-1">
                    <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      Prior experiment recorded ({reviewRes.priorFailure.lastFailure.failureClass}): {reviewRes.priorFailure.lastFailure.lessons}
                    </span>
                  </div>
                )}
                <div className="divide-y divide-slate-200 border border-slate-200 rounded bg-white">
                  {reviewRes.run.roles.map((r) => (
                    <div key={r.role} className="px-2.5 py-1.5 flex items-start justify-between gap-2 text-[11px]">
                      <div className="min-w-0">
                        <span className="font-mono font-semibold text-slate-900">{r.role}</span>
                        <span className="text-slate-400"> · {r.scope} · </span>
                        <span className="text-slate-600">{r.summary}</span>
                      </div>
                      <span
                        className={`font-mono font-semibold shrink-0 ${
                          r.verdict === 'PASS'
                            ? 'text-emerald-700'
                            : r.verdict === 'WARN'
                              ? 'text-amber-700'
                              : 'text-rose-700'
                        }`}
                      >
                        {r.verdict}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {/* 4. Durable Experiment & Failure Memory */}
      <section className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-200">
        <div className="p-4 flex items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
              <FlaskConical className="w-4 h-4 text-teal-700" />
              <span>Durable Experiment &amp; Failure Memory</span>
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Persisted in <code className="font-mono">docs/discovery/experiment_memory.json</code> so rejected or regressed candidates become lasting evidence rather than recurring noise.
            </p>
          </div>
          <span className="text-xs font-mono text-slate-500 tabular-nums">
            {data.experiments.experiments.length} entries
          </span>
        </div>
        {data.experiments.experiments.length === 0 ? (
          <div className="p-4 text-xs text-slate-500">
            No experiments recorded yet. Run a <strong>7-Role Review</strong> on any repository above to record an auditable experiment outcome.
          </div>
        ) : (
          <div className="divide-y divide-slate-100 max-h-56 overflow-y-auto">
            {data.experiments.experiments.slice(0, 10).map((exp) => (
              <div key={exp.experimentId} className="p-3 text-xs flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="font-mono font-semibold text-slate-900">
                    {exp.candidateRepo}{' '}
                    <span className="font-normal text-slate-500">· {exp.failureClass}</span>
                  </div>
                  <div className="text-slate-600">{exp.lessons}</div>
                  <div className="text-[11px] text-slate-500">Next: {exp.nextHypothesis}</div>
                </div>
                <div className="text-right font-mono text-[11px] shrink-0">
                  <div
                    className={
                      exp.outcome === 'adopted_draft_pr'
                        ? 'text-emerald-700 font-semibold'
                        : exp.outcome === 'held_for_review'
                          ? 'text-amber-700 font-semibold'
                          : 'text-rose-700 font-semibold'
                    }
                  >
                    {exp.outcome}
                  </div>
                  <div className="text-slate-400">{exp.recordedAt.slice(0, 19).replace('T', ' ')}</div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
