import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  GitBranch,
  Globe,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { api } from '../api';

type EcosystemIntelState = Awaited<ReturnType<typeof api.runEcosystemIntel>>;
type OfficialRegistryState = Awaited<ReturnType<typeof api.queryOfficialMcpRegistry>>;
type EvolutionLifecycleState = Awaited<ReturnType<typeof api.getEvolutionLifecycle>>;
type PrProposalState = Awaited<ReturnType<typeof api.createEvolutionPrProposal>>['proposal'];

export function EcosystemAndEvolutionTab() {
  // 1) OpenSSF Scorecard + deps.dev v3
  const [repoInput, setRepoInput] = useState('');
  const [pkgInput, setPkgInput] = useState('');
  const [pkgEco, setPkgEco] = useState<'npm' | 'pypi'>('npm');
  const [intelBusy, setIntelBusy] = useState(false);
  const [intel, setIntel] = useState<EcosystemIntelState | null>(null);

  // 2) Official MCP Registry v0.1
  const [regQuery, setRegQuery] = useState('');
  const [regBusy, setRegBusy] = useState(false);
  const [registry, setRegistry] = useState<OfficialRegistryState | null>(null);

  // 3) PR-Safe Evolution Lifecycle
  const [lifecycle, setLifecycle] = useState<EvolutionLifecycleState | null>(null);
  const [obsCapId, setObsCapId] = useState('mcp:github');
  const [obsLatency, setObsLatency] = useState('180');
  const [obsRam, setObsRam] = useState('82');
  const [obsOk, setObsOk] = useState(true);
  const [obsBusy, setObsBusy] = useState(false);

  const [prTitle, setPrTitle] = useState('Stage lower-RAM MCP replacement candidate');
  const [prFiles, setPrFiles] = useState('docs/discovery/catalogue.json');
  const [prBusy, setPrBusy] = useState(false);
  const [prProposal, setPrProposal] = useState<PrProposalState | null>(null);

  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function loadLifecycle() {
    try {
      const res = await api.getEvolutionLifecycle();
      setLifecycle(res);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load evolution lifecycle.');
    }
  }

  useEffect(() => {
    void loadLifecycle();
  }, []);

  async function handleRunEcosystemIntel(e?: React.FormEvent) {
    e?.preventDefault();
    setIntelBusy(true);
    setErrorMsg(null);
    try {
      const res = await api.runEcosystemIntel({
        repo: repoInput.trim() || undefined,
        packageName: pkgInput.trim() || undefined,
        ecosystem: pkgEco,
      });
      setIntel(res);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'deps.dev ecosystem query failed.');
    } finally {
      setIntelBusy(false);
    }
  }

  async function handleSearchRegistry(e?: React.FormEvent) {
    e?.preventDefault();
    setRegBusy(true);
    setErrorMsg(null);
    try {
      const res = await api.queryOfficialMcpRegistry(regQuery.trim(), 12);
      setRegistry(res);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Official MCP Registry query failed.');
    } finally {
      setRegBusy(false);
    }
  }

  async function handleRecordObservation(e: React.FormEvent) {
    e.preventDefault();
    if (!obsCapId.trim()) return;
    setObsBusy(true);
    setErrorMsg(null);
    try {
      const res = await api.recordEvolutionObservation({
        capabilityId: obsCapId.trim(),
        ok: obsOk,
        latencyMs: Number(obsLatency) || 0,
        ramMb: obsRam.trim() ? Number(obsRam) : undefined,
        errorCode: obsOk ? undefined : 'RUNTIME_ERROR',
      });
      setLifecycle(res);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to record runtime observation.');
    } finally {
      setObsBusy(false);
    }
  }

  async function handleCreatePrProposal(e: React.FormEvent) {
    e.preventDefault();
    if (!prTitle.trim()) return;
    setPrBusy(true);
    setErrorMsg(null);
    try {
      const files = prFiles
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const res = await api.createEvolutionPrProposal({
        slug: prTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 32) || 'upgrade',
        title: prTitle.trim(),
        rationale: 'Recommendation-first staged improvement gated by lint, tests, build, and human review.',
        targetFiles: files.length > 0 ? files : ['docs/discovery/catalogue.json'],
      });
      setPrProposal(res.proposal);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to build PR patch proposal.');
    } finally {
      setPrBusy(false);
    }
  }

  return (
    <div data-testid="ecosystem-evolution-panel" className="space-y-5">
      {errorMsg && (
        <div className="p-3 rounded-lg border border-rose-200 bg-rose-50 text-xs text-rose-800">
          {errorMsg}
        </div>
      )}

      {/* 1. Zero-Key OpenSSF Scorecard & Google deps.dev v3 Intelligence */}
      <section className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-200">
        <div className="p-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              OpenSSF Scorecard &amp; Google deps.dev v3 Intelligence (Zero API Key)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Queries live unauthenticated <code className="font-mono">api.deps.dev/v3</code> for OpenSSF security posture scores, verified SPDX licenses, GHSA advisories, SLSA provenance, and typosquat checks.
            </p>
          </div>
          <button
            type="button"
            data-testid="run-ecosystem-intel-btn"
            disabled={intelBusy}
            onClick={() => void handleRunEcosystemIntel()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>{intelBusy ? 'Querying deps.dev...' : 'Run Live Scorecard & Deps.dev'}</span>
          </button>
        </div>

        <form onSubmit={(e) => void handleRunEcosystemIntel(e)} className="p-4 flex flex-wrap items-center gap-2 bg-slate-50/50">
          <input
            type="text"
            aria-label="GitHub repo for OpenSSF Scorecard"
            value={repoInput}
            onChange={(e) => setRepoInput(e.target.value)}
            placeholder="Optional repo (e.g. modelcontextprotocol/servers)"
            className="px-2.5 py-1.5 text-xs rounded-md border border-slate-300 bg-white text-slate-900 flex-1 min-w-[200px]"
          />
          <input
            type="text"
            aria-label="Package name for deps.dev lookup"
            value={pkgInput}
            onChange={(e) => setPkgInput(e.target.value)}
            placeholder="Optional package (e.g. @playwright/mcp)"
            className="px-2.5 py-1.5 text-xs rounded-md border border-slate-300 bg-white text-slate-900 flex-1 min-w-[180px]"
          />
          <select
            aria-label="Package ecosystem"
            value={pkgEco}
            onChange={(e) => setPkgEco(e.target.value === 'pypi' ? 'pypi' : 'npm')}
            className="px-2.5 py-1.5 text-xs rounded-md border border-slate-300 bg-white text-slate-900"
          >
            <option value="npm">npm</option>
            <option value="pypi">PyPI</option>
          </select>
          <button
            type="submit"
            disabled={intelBusy}
            className="px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-50"
          >
            Inspect
          </button>
        </form>

        {intel ? (
          <div className="grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
            <div className="p-4 space-y-2">
              <div className="text-xs font-semibold text-slate-700 uppercase tracking-wide">
                OpenSSF Scorecards ({intel.scorecards.length})
              </div>
              <div className="divide-y divide-slate-100">
                {intel.scorecards.map((sc) => (
                  <div key={sc.repo} className="py-2.5 flex items-start justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <div className="font-mono font-semibold text-slate-900 truncate">{sc.repo}</div>
                      {sc.available ? (
                        <div className="text-slate-500 mt-0.5">
                          {sc.checks
                            .filter((c) => c.score >= 0)
                            .slice(0, 3)
                            .map((c) => `${c.name}: ${c.score}/10`)
                            .join(' · ')}
                        </div>
                      ) : (
                        <div className="text-slate-500 mt-0.5">{sc.error || 'No scorecard available'}</div>
                      )}
                    </div>
                    <div className="font-mono font-semibold shrink-0 tabular-nums">
                      {sc.available && sc.overallScore !== null ? (
                        <span
                          className={
                            sc.overallScore >= 7
                              ? 'text-emerald-700'
                              : sc.overallScore >= 5
                                ? 'text-amber-700'
                                : 'text-rose-700'
                          }
                        >
                          {sc.overallScore.toFixed(1)}/10
                        </span>
                      ) : (
                        <span className="text-slate-400">n/a</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="p-4 space-y-2">
              <div className="text-xs font-semibold text-slate-700 uppercase tracking-wide">
                Package Provenance, SPDX &amp; Typosquat Guard ({intel.packages.length})
              </div>
              <div className="divide-y divide-slate-100">
                {intel.packages.map((p) => (
                  <div key={`${p.ecosystem}:${p.packageName}`} className="py-2.5 space-y-1 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-semibold text-slate-900">
                        {p.packageName}
                        {p.version ? `@${p.version}` : ''}
                      </span>
                      <span className="font-mono text-slate-600">
                        {p.licenses.length > 0 ? p.licenses.join(', ') : p.available ? 'unknown license' : 'offline'}
                      </span>
                    </div>
                    <div className="text-slate-500 font-mono">
                      Advisories: {p.advisoryIds.length} · SLSA attestations: {p.slsaProvenanceCount}
                    </div>
                    {p.typosquatFindings.length > 0 && (
                      <div className="text-rose-700 font-medium flex items-center gap-1">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        <span>{p.typosquatFindings[0].reason}</span>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div className="p-4 text-xs text-slate-500">
            Click <strong>Run Live Scorecard &amp; Deps.dev</strong> to fetch live zero-key OpenSSF Scorecard ratings, SPDX licenses, and SLSA provenance for core MCP repositories and packages.
          </div>
        )}
      </section>

      {/* 2. Official MCP Registry Live Explorer */}
      <section className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-200">
        <div className="p-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Official MCP Registry Explorer (<code className="font-mono text-xs">registry.modelcontextprotocol.io/v0.1</code>)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Unauthenticated official registry feed ranked for 8 GB hosts (zero-RAM remote endpoints first) with inline dependency-confusion screening.
            </p>
          </div>
          <form onSubmit={(e) => void handleSearchRegistry(e)} className="flex items-center gap-2">
            <input
              type="text"
              aria-label="Search Official MCP Registry"
              value={regQuery}
              onChange={(e) => setRegQuery(e.target.value)}
              placeholder="Search (e.g. github, postgres, docs)..."
              className="px-2.5 py-1.5 text-xs rounded-md border border-slate-300 bg-white text-slate-900 w-56"
            />
            <button
              type="submit"
              data-testid="search-official-mcp-registry-btn"
              disabled={regBusy}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 disabled:opacity-50"
            >
              {regBusy ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
              <span>{regBusy ? 'Searching...' : 'Query Registry'}</span>
            </button>
          </form>
        </div>

        {registry ? (
          registry.error ? (
            <div className="p-4 text-xs text-amber-800 bg-amber-50">{registry.error}</div>
          ) : (
            <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto">
              {registry.servers.length === 0 ? (
                <div className="p-4 text-xs text-slate-500">No MCP servers matched that query.</div>
              ) : (
                registry.servers.map((srv) => (
                  <div key={`${srv.name}@${srv.version}`} className="p-3.5 flex flex-wrap items-start justify-between gap-3 text-xs">
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <Globe className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                        <span className="font-mono font-semibold text-slate-900">{srv.name}</span>
                        <span className="font-mono text-slate-500">v{srv.version}</span>
                      </div>
                      <div className="text-slate-600 line-clamp-2">{srv.description || srv.title}</div>
                      {srv.typosquatFindings.length > 0 && (
                        <div className="text-rose-700 font-medium">
                          Alert: {srv.typosquatFindings[0].reason}
                        </div>
                      )}
                    </div>
                    <div className="text-right font-mono shrink-0">
                      <div
                        className={
                          srv.hardwareFit === 'zero_ram_remote'
                            ? 'text-emerald-700 font-semibold'
                            : srv.hardwareFit === 'fit_local_stdio'
                              ? 'text-slate-700'
                              : 'text-amber-700'
                        }
                      >
                        {srv.estimatedRamMb} MB est. · {srv.hardwareFit}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {srv.remotes.length > 0
                          ? `${srv.remotes.length} remote endpoint(s)`
                          : `${srv.packages.length} package(s)`}
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          )
        ) : (
          <div className="p-4 text-xs text-slate-500">
            Click <strong>Query Registry</strong> to browse live servers directly from the Official MCP Registry with zero API keys.
          </div>
        )}
      </section>

      {/* 3. Track C: PR-Safe Evolution Lifecycle (Observe -> Diagnose -> Staged A/B -> PR Proposal) */}
      <section className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-200">
        <div className="p-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              PR-Safe Evolution Loop &amp; Staged A/B Replacement Lab
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Observes real runtime latency/RAM/failures, diagnoses regressions, builds recommendation-first A/B plans (retaining incumbents, never auto-deleting), and generates branch-isolated PR proposals.
            </p>
          </div>
          <div className="text-xs font-mono text-emerald-700 flex items-center gap-1">
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>Autonomous · Rollback-Protected · Branch-Isolated</span>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
          {/* Left 6 cols: Runtime Observation Logger & Diagnosed Weaknesses */}
          <div className="lg:col-span-6 p-4 space-y-4">
            <form onSubmit={(e) => void handleRecordObservation(e)} className="space-y-2.5">
              <div className="text-xs font-semibold text-slate-800">Record Runtime Telemetry Observation</div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  aria-label="Capability ID"
                  value={obsCapId}
                  onChange={(e) => setObsCapId(e.target.value)}
                  placeholder="Capability ID (e.g. mcp:github)"
                  className="px-2.5 py-1.5 text-xs rounded-md border border-slate-300 bg-white font-mono"
                />
                <select
                  aria-label="Observation outcome"
                  value={obsOk ? 'ok' : 'fail'}
                  onChange={(e) => setObsOk(e.target.value === 'ok')}
                  className="px-2.5 py-1.5 text-xs rounded-md border border-slate-300 bg-white"
                >
                  <option value="ok">Healthy call (ok)</option>
                  <option value="fail">Failed call (error)</option>
                </select>
                <input
                  type="number"
                  aria-label="Latency ms"
                  value={obsLatency}
                  onChange={(e) => setObsLatency(e.target.value)}
                  placeholder="Latency ms"
                  className="px-2.5 py-1.5 text-xs rounded-md border border-slate-300 bg-white font-mono"
                />
                <input
                  type="number"
                  aria-label="Measured RAM MB"
                  value={obsRam}
                  onChange={(e) => setObsRam(e.target.value)}
                  placeholder="RAM MB"
                  className="px-2.5 py-1.5 text-xs rounded-md border border-slate-300 bg-white font-mono"
                />
              </div>
              <button
                type="submit"
                disabled={obsBusy}
                className="px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 disabled:opacity-50"
              >
                {obsBusy ? 'Recording...' : 'Record Observation'}
              </button>
            </form>

            <div className="space-y-2">
              <div className="text-xs font-semibold text-slate-700">
                Diagnosed Weaknesses ({lifecycle?.weaknesses.length ?? 0}) · Total samples:{' '}
                {lifecycle?.observations.observations.length ?? 0}
              </div>
              {lifecycle && lifecycle.weaknesses.length > 0 ? (
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-md">
                  {lifecycle.weaknesses.map((w) => (
                    <div key={w.capabilityId} className="p-2.5 text-xs space-y-1">
                      <div className="flex items-center justify-between font-mono">
                        <span className="font-semibold text-slate-900">{w.capabilityId}</span>
                        <span className={w.severity === 'high' ? 'text-rose-700 font-semibold' : 'text-amber-700'}>
                          {w.failureRatePct}% fail · {w.peakRamMb} MB peak
                        </span>
                      </div>
                      <div className="text-slate-600">{w.reasons.join(' ')}</div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-xs text-slate-500">
                  No capability regressions diagnosed yet. Record &gt;= 2 observations with high latency, RAM &gt; 350 MB, or failures to trigger automatic weakness diagnosis.
                </div>
              )}
            </div>
          </div>

          {/* Right 6 cols: Staged A/B Plans & PR-Safe Patch Proposal Generator */}
          <div className="lg:col-span-6 p-4 space-y-4">
            <form onSubmit={(e) => void handleCreatePrProposal(e)} className="space-y-2.5">
              <div className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
                <GitBranch className="w-3.5 h-3.5 text-teal-700" />
                <span>Generate Branch-Isolated PR Proposal</span>
              </div>
              <input
                type="text"
                aria-label="PR Proposal Title"
                value={prTitle}
                onChange={(e) => setPrTitle(e.target.value)}
                placeholder="Proposal title"
                className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-300 bg-white"
              />
              <input
                type="text"
                aria-label="Target files comma separated"
                value={prFiles}
                onChange={(e) => setPrFiles(e.target.value)}
                placeholder="Target files (comma-separated)"
                className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-300 bg-white font-mono"
              />
              <button
                type="submit"
                data-testid="generate-pr-proposal-btn"
                disabled={prBusy}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-50"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>{prBusy ? 'Generating...' : 'Generate PR Proposal'}</span>
              </button>
            </form>

            {prProposal && (
              <div
                data-testid="pr-proposal-output"
                className="p-3 rounded-md border border-teal-200 bg-teal-50/40 text-xs space-y-1.5 font-mono"
              >
                <div className="font-semibold text-slate-900">Branch: {prProposal.branchName}</div>
                <div className="text-slate-700">Checks: {prProposal.requiredChecks.join(' · ')}</div>
                <div className="text-slate-600">
                  Security gates touched: {prProposal.modifiesSecurityGates ? 'YES (extra review required)' : 'No'} · Direct main push: {String(prProposal.directMainPushAllowed)}
                </div>
                <div className="text-slate-600">Rollback: {prProposal.rollbackPlan}</div>
              </div>
            )}

            {lifecycle && lifecycle.abPlans.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-xs font-semibold text-slate-700">
                  Staged A/B Replacement Plans ({lifecycle.abPlans.length})
                </div>
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-md max-h-40 overflow-y-auto">
                  {lifecycle.abPlans.slice(0, 3).map((plan) => (
                    <div key={`${plan.incumbentId}->${plan.challengerId}`} className="p-2.5 text-xs space-y-0.5">
                      <div className="font-mono font-semibold text-slate-900">
                        {plan.incumbentId} → {plan.challengerId}
                      </div>
                      <div className="text-slate-600">
                        RAM delta: {plan.ramDeltaMb} MB · Score delta: +{plan.scoreDelta} · Incumbent retained until verified
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
