import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Database,
  ExternalLink,
  GitBranch,
  Lock,
  Network,
  RefreshCw,
  Scale,
  Search,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import {
  api,
  type IntelligenceUpgradeAuditVerifyResponse,
  type IntelligenceUpgradeOverviewResponse,
} from '../api';
import type {
  AdaptiveResourceDecisionResult,
  EvidenceRepositoryScoreResult,
  ResearchPipelineResult,
  ResearchSourceStatus,
  ResearchSourceType,
  TypedGraphRelation,
} from '../lib/intelligenceUpgrade';

type UpgradeSection = 'overview' | 'vault' | 'graph' | 'hw_security' | 'evolution';

const VAULT_STATUSES: ReadonlyArray<ResearchSourceStatus | 'ALL'> = [
  'ALL',
  'APPROVED',
  'ANALYZED',
  'NEEDS_REVIEW',
  'QUARANTINED',
  'REJECTED',
  'DISCOVERED',
  'FETCHED',
  'ARCHIVED',
];

const GRAPH_RELATIONS: ReadonlyArray<TypedGraphRelation | 'ALL'> = [
  'ALL',
  'IMPLEMENTS',
  'DEPENDS_ON',
  'REPLACES',
  'CONFLICTS_WITH',
  'REQUIRES',
  'VERIFIED_BY',
  'DISCOVERED_FROM',
];

function statusTone(status: ResearchSourceStatus): string {
  switch (status) {
    case 'APPROVED':
      return 'text-emerald-800';
    case 'QUARANTINED':
    case 'REJECTED':
      return 'text-rose-800';
    case 'NEEDS_REVIEW':
      return 'text-amber-800';
    default:
      return 'text-slate-700';
  }
}

function decisionTone(decision: AdaptiveResourceDecisionResult['decision']): string {
  switch (decision) {
    case 'RUN':
      return 'text-emerald-800';
    case 'THROTTLE':
    case 'DEFER':
      return 'text-amber-800';
    case 'HIBERNATE':
      return 'text-sky-800';
    case 'REJECT':
      return 'text-rose-800';
  }
}

export function IntelligenceUpgradePanel() {
  const [section, setSection] = useState<UpgradeSection>('overview');
  const [data, setData] = useState<IntelligenceUpgradeOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Vault Intake Form
  const [intakeUrl, setIntakeUrl] = useState('');
  const [intakeTitle, setIntakeTitle] = useState('');
  const [intakeType, setIntakeType] = useState<ResearchSourceType>('github');
  const [intakeVersion, setIntakeVersion] = useState('');
  const [intakeLicense, setIntakeLicense] = useState('MIT');
  const [intakeRamMb, setIntakeRamMb] = useState('25');
  const [intakeCapabilities, setIntakeCapabilities] = useState('');
  const [intakeTech, setIntakeTech] = useState('');
  const [intakeContent, setIntakeContent] = useState('');
  const [intakeDocker, setIntakeDocker] = useState(false);
  const [intakeGpu, setIntakeGpu] = useState(false);
  const [ingesting, setIngesting] = useState(false);
  const [lastPipelineResult, setLastPipelineResult] = useState<ResearchPipelineResult | null>(null);

  // Vault Filters
  const [vaultQuery, setVaultQuery] = useState('');
  const [vaultStatusFilter, setVaultStatusFilter] = useState<ResearchSourceStatus | 'ALL'>('ALL');

  // Evidence Scorer Interactive State
  const [scorerName, setScorerName] = useState('candidate/mcp-policy-guard');
  const [scorerLicense, setScorerLicense] = useState('Apache-2.0');
  const [scorerSecurityModel, setScorerSecurityModel] = useState<'yes' | 'no' | 'unknown'>('yes');
  const [scorerHasTests, setScorerHasTests] = useState<'yes' | 'no' | 'unknown'>('yes');
  const [scorerCommitPin, setScorerCommitPin] = useState<'yes' | 'no' | 'unknown'>('yes');
  const [scorerRamMb, setScorerRamMb] = useState('35');
  const [scorerDaysAgo, setScorerDaysAgo] = useState('14');
  const [scorerCapsCount, setScorerCapsCount] = useState('3');
  const [scorerDocker, setScorerDocker] = useState(false);
  const [scorerGpu, setScorerGpu] = useState(false);
  const [scoring, setScoring] = useState(false);
  const [scoreResult, setScoreResult] = useState<EvidenceRepositoryScoreResult | null>(null);

  // Graph Filter
  const [edgeRelationFilter, setEdgeRelationFilter] = useState<TypedGraphRelation | 'ALL'>('ALL');

  // Hardware Decision Evaluator
  const [hwWorkloadName, setHwWorkloadName] = useState('mcp-server-sqlite');
  const [hwWorkloadKind, setHwWorkloadKind] = useState<
    'stdio_mcp' | 'remote_mcp' | 'local_model' | 'background_research' | 'skill'
  >('stdio_mcp');
  const [hwRamMb, setHwRamMb] = useState('120');
  const [hwIdleMins, setHwIdleMins] = useState('0');
  const [hwRequiresGpu, setHwRequiresGpu] = useState(false);
  const [hwEvaluating, setHwEvaluating] = useState(false);
  const [hwEvalResult, setHwEvalResult] = useState<AdaptiveResourceDecisionResult | null>(null);

  // Audit Verification
  const [verifyingAudit, setVerifyingAudit] = useState(false);
  const [auditProbe, setAuditProbe] = useState<IntelligenceUpgradeAuditVerifyResponse | null>(null);

  // Evolution Proposal Action
  const [actingProposalId, setActingProposalId] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getIntelligenceUpgradeOverview();
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load Intelligence Upgrade telemetry.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  async function handleIngestSubmit(e: FormEvent) {
    e.preventDefault();
    if (!intakeUrl.trim()) return;
    setIngesting(true);
    setError(null);
    setNotice(null);
    try {
      const parsedRam = intakeRamMb.trim() === '' ? null : Number(intakeRamMb);
      const res = await api.ingestResearchSource({
        url: intakeUrl.trim(),
        sourceType: intakeType,
        title: intakeTitle.trim() || undefined,
        versionOrCommit: intakeVersion.trim() || undefined,
        license: intakeLicense.trim() || undefined,
        rawContent: intakeContent.trim() || undefined,
        extractedCapabilities: intakeCapabilities
          .split(/[,;\n]+/)
          .map((s) => s.trim())
          .filter(Boolean),
        architectureAndTech: intakeTech
          .split(/[,;\n]+/)
          .map((s) => s.trim())
          .filter(Boolean),
        estimatedRamMb: parsedRam !== null && Number.isFinite(parsedRam) ? parsedRam : null,
        requiresDocker: intakeDocker,
        requiresGpu: intakeGpu,
      });
      setLastPipelineResult(res.result);
      setData(res.overview);
      if (res.result.action === 'rejected_invalid') {
        setError(res.result.stages.find((s) => s.status === 'flagged')?.detail ?? 'Invalid URL rejected.');
      } else {
        setNotice(
          `Pipeline completed (${res.result.action}): ${res.result.record?.title ?? intakeUrl} -> ${res.result.record?.status ?? 'stored'}${
            res.result.record && res.result.record.secretsRedactedCount > 0
              ? ` · ${res.result.record.secretsRedactedCount} secret(s) redacted before persistence`
              : ''
          }.`,
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Safe intake pipeline failed.');
    } finally {
      setIngesting(false);
    }
  }

  async function handleRunEvidenceScorer(e: FormEvent) {
    e.preventDefault();
    setScoring(true);
    setError(null);
    try {
      const triBool = (v: 'yes' | 'no' | 'unknown'): boolean | null =>
        v === 'yes' ? true : v === 'no' ? false : null;
      const res = await api.scoreRepoEvidence({
        name: scorerName.trim() || 'Unnamed Candidate',
        license: scorerLicense.trim() || null,
        hasSecurityModel: triBool(scorerSecurityModel),
        blockingFindingsCount: 0,
        warningFindingsCount: 0,
        capabilitiesCount: scorerCapsCount.trim() === '' ? null : Number(scorerCapsCount),
        hasTests: triBool(scorerHasTests),
        hasCommitPin: triBool(scorerCommitPin),
        estimatedRamMb: scorerRamMb.trim() === '' ? null : Number(scorerRamMb),
        requiresDocker: scorerDocker,
        requiresGpu: scorerGpu,
        daysSinceLastUpdate: scorerDaysAgo.trim() === '' ? null : Number(scorerDaysAgo),
        hasClearIntegrationPath: scorerLicense.trim() ? true : null,
      });
      setScoreResult(res.score);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Evidence repository scoring failed.');
    } finally {
      setScoring(false);
    }
  }

  async function handleEvaluateHardware(e: FormEvent) {
    e.preventDefault();
    setHwEvaluating(true);
    setError(null);
    try {
      const res = await api.evaluateHardwareDecision({
        workloadName: hwWorkloadName.trim() || 'Custom Workload',
        workloadKind: hwWorkloadKind,
        estimatedRamMb: hwRamMb.trim() === '' ? null : Number(hwRamMb),
        idleMinutes: hwIdleMins.trim() === '' ? undefined : Number(hwIdleMins),
        requiresGpu: hwRequiresGpu,
      });
      setHwEvalResult(res.decision);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Hardware decision evaluation failed.');
    } finally {
      setHwEvaluating(false);
    }
  }

  async function handleVerifyAudit(simulateTamperDrill: boolean) {
    setVerifyingAudit(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.verifyTamperEvidentAudit(simulateTamperDrill);
      setAuditProbe(res);
      setNotice(
        simulateTamperDrill
          ? `Live chain valid (${res.verification.totalRecords} records); in-memory tamper drill correctly detected corruption at index ${res.drillResult?.brokenAtIndex ?? 0}.`
          : `Verified SHA-256 hash chain across ${res.verification.totalRecords} persisted audit record(s).`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Audit chain verification failed.');
    } finally {
      setVerifyingAudit(false);
    }
  }

  async function handleProposalAction(
    proposalId: string,
    action: 'verify_rollback' | 'approve' | 'reject' | 'merge',
  ) {
    setActingProposalId(proposalId);
    setError(null);
    setNotice(null);
    try {
      const res = await api.actOnControlledProposal(proposalId, action);
      setData(res.overview);
      if (res.ok) {
        setNotice(res.reason);
      } else {
        setError(res.reason);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Controlled evolution action failed.');
    } finally {
      setActingProposalId(null);
    }
  }

  const filteredVaultRecords = useMemo(() => {
    if (!data) return [];
    const q = vaultQuery.trim().toLowerCase();
    return data.vault.records.filter((r) => {
      if (vaultStatusFilter !== 'ALL' && r.status !== vaultStatusFilter) return false;
      if (!q) return true;
      return (
        r.title.toLowerCase().includes(q) ||
        r.normalizedUrl.toLowerCase().includes(q) ||
        (r.repositoryIdentifier ?? '').toLowerCase().includes(q) ||
        r.extractedCapabilities.some((c) => c.toLowerCase().includes(q)) ||
        r.contentSha256.toLowerCase().includes(q)
      );
    });
  }, [data, vaultQuery, vaultStatusFilter]);

  const filteredGraphEdges = useMemo(() => {
    if (!data) return [];
    return data.knowledgeGraph.edges.filter(
      (e) => edgeRelationFilter === 'ALL' || e.relation === edgeRelationFilter,
    );
  }, [data, edgeRelationFilter]);

  if (loading && !data) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg p-6 text-xs text-slate-600">
        Loading Sprout-OS World-Class Intelligence Upgrade telemetry...
      </div>
    );
  }

  if (!data) {
    return (
      <div className="bg-white border border-rose-200 rounded-lg p-5 text-xs text-rose-800 space-y-2">
        <div>{error || 'Unable to load Intelligence Upgrade overview.'}</div>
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

  const dodMetCount = data.definitionOfDone.filter((d) => d.met).length;

  return (
    <div className="space-y-5">
      {/* Top 4-Column Hairline KPI Summary */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-slate-500">Research Vault</div>
          <div className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-1">
            {data.vault.records.length} sources
          </div>
          <div className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
            {data.statusCounts.APPROVED ?? 0} approved · {data.statusCounts.QUARANTINED ?? 0} quarantined
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-slate-500">Typed Knowledge Graph</div>
          <div className="text-xl font-bold font-mono tabular-nums text-teal-800 mt-1">
            {data.knowledgeGraph.edges.length} links
          </div>
          <div className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
            {data.knowledgeGraph.nodes.length} entities · {data.knowledgeGraph.counts.upgradeOpportunities} upgrades
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-slate-500">Audit Hash Chain</div>
          <div
            className={`text-xl font-bold font-mono tabular-nums mt-1 ${
              data.auditVerification.valid ? 'text-emerald-800' : 'text-rose-800'
            }`}
          >
            {data.auditVerification.valid ? 'VERIFIED' : 'TAMPERED'}
          </div>
          <div className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
            {data.auditVerification.totalRecords} SHA-256 chained records
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-slate-500">Definition of Done (§15)</div>
          <div className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-1">
            {dodMetCount}/{data.definitionOfDone.length} met
          </div>
          <div className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
            Stdio {data.hardwareTelemetry.activeStdioMcpCount}/{data.hardwareTelemetry.maxStdioMcpCeiling} · {data.platformSummary.currentPlatform}
          </div>
        </div>
      </div>

      {/* Section Navigation + Refresh */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Intelligence Upgrade Sections"
          className="inline-flex flex-wrap items-center gap-1 bg-white border border-slate-200 rounded-lg p-1 text-xs"
        >
          {(
            [
              { id: 'overview', label: 'Overview & Matrix', icon: Scale },
              { id: 'vault', label: 'Research Vault & Intake', icon: Database },
              { id: 'graph', label: 'Evidence Scorer & Graph', icon: Network },
              { id: 'hw_security', label: 'Hardware & Security', icon: Cpu },
              { id: 'evolution', label: '13-Stage Evolution', icon: GitBranch },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = section === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSection(tab.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-slate-900 text-white font-medium'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          disabled={loading}
          onClick={() => void loadOverview()}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-800 hover:bg-slate-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh Live Telemetry</span>
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="p-3 bg-rose-50 border border-rose-200 rounded-md text-xs text-rose-900 flex items-start gap-2"
        >
          <ShieldAlert className="w-4 h-4 text-rose-700 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {notice && (
        <div
          role="status"
          className="p-3 bg-emerald-50 border border-emerald-200 rounded-md text-xs text-emerald-950 flex items-start gap-2"
        >
          <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
          <span>{notice}</span>
        </div>
      )}

      {/* SECTION 1: OVERVIEW, DEFINITION OF DONE, COMPETITIVE MATRIX & REFERENCE LIBRARY */}
      {section === 'overview' && (
        <div className="space-y-5">
          {/* 12-Item Definition of Done */}
          <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Definition of Done Verification (§15)
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Every criterion is computed from persisted files, live host metrics, and verified SHA-256 chains — zero simulated live telemetry.
                </p>
              </div>
              <span className="font-mono tabular-nums text-xs font-semibold text-slate-800">
                {dodMetCount}/{data.definitionOfDone.length} satisfied
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs">
              {data.definitionOfDone.map((item) => (
                <div
                  key={item.id}
                  className="border border-slate-200 rounded-md p-3 flex items-start gap-2.5"
                >
                  {item.met ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="font-medium text-slate-900">{item.criterion}</div>
                    <div className="text-[11px] text-slate-600 mt-0.5">{item.evidence}</div>
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Competitive Research Matrix (§4 + Appendix B) */}
          <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Competitive Research Matrix (§4 · {data.competitiveMatrix.length} Targets)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Research targets studied for architecture patterns — never blindly imported. Includes Appendix B link checks and local-first/8 GB RAM adoption cautions.
              </p>
            </div>

            <div className="overflow-x-auto border border-slate-200 rounded-md">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Project &amp; Stack</th>
                    <th className="px-3 py-2 font-semibold">Study Focus</th>
                    <th className="px-3 py-2 font-semibold">Sprout-OS Opportunity</th>
                    <th className="px-3 py-2 font-semibold">Complexity</th>
                    <th className="px-3 py-2 font-semibold">Caution &amp; Link Check</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {data.competitiveMatrix.map((row) => (
                    <tr key={row.id} className="align-top hover:bg-slate-50/50">
                      <td className="px-3 py-2.5">
                        <a
                          href={row.repoUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-semibold text-slate-900 hover:text-teal-800 inline-flex items-center gap-1"
                        >
                          <span>{row.project}</span>
                          <ExternalLink className="w-3 h-3 text-slate-400 shrink-0" />
                        </a>
                        <div className="font-mono text-[11px] text-slate-500 mt-0.5">
                          {row.technologyStack} · {row.license}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-slate-700">
                        {row.coreFeatures.join(' · ')}
                      </td>
                      <td className="px-3 py-2.5 text-slate-800">{row.sproutOsOpportunity}</td>
                      <td className="px-3 py-2.5 font-mono text-slate-700 whitespace-nowrap">
                        {row.integrationComplexity}
                      </td>
                      <td className="px-3 py-2.5 space-y-1">
                        {row.adoptionCaution ? (
                          <div className="text-amber-900 flex items-start gap-1.5">
                            <AlertTriangle className="w-3.5 h-3.5 text-amber-700 shrink-0 mt-0.5" />
                            <span>{row.adoptionCaution}</span>
                          </div>
                        ) : (
                          <div className="text-emerald-800">Local-first compatible</div>
                        )}
                        <div className="text-[11px] text-slate-500">{row.linkCheckNote}</div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Appendix A Reference Library */}
          <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Reference Library (Appendix A)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Curated security architecture talks, MCP build guides, and OWASP verification references.
              </p>
            </div>
            <ul className="divide-y divide-slate-200 border border-slate-200 rounded-md text-xs">
              {data.referenceLibrary.map((ref) => (
                <li
                  key={ref.id}
                  className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2">
                      <span className="font-mono uppercase text-[10px] text-slate-500">
                        {ref.kind}
                      </span>
                      <span className="text-slate-300" aria-hidden="true">·</span>
                      <a
                        href={ref.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-semibold text-slate-900 hover:text-teal-800 inline-flex items-center gap-1"
                      >
                        <span>{ref.title}</span>
                        <ExternalLink className="w-3 h-3 text-slate-400" />
                      </a>
                      <span className="text-slate-300" aria-hidden="true">·</span>
                      <span className="text-slate-600">{ref.source}</span>
                    </div>
                    <div className="text-[11px] text-slate-600 mt-0.5">{ref.learn}</div>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        </div>
      )}

      {/* SECTION 2: RESEARCH VAULT & 10-STAGE SAFE INTAKE PIPELINE */}
      {section === 'vault' && (
        <div className="space-y-5">
          {/* Interactive 10-Stage Pipeline Intake Form */}
          <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                10-Stage Research Pipeline &amp; Safe Intake (§5.1 &amp; §6)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                All candidates pass never-execute static quarantine (<code className="font-mono">safeIntake.ts</code>), automatic secret redaction, SHA-256 deduplication, source-change detection, and persistent vault storage.
              </p>
            </div>

            <form onSubmit={(e) => void handleIngestSubmit(e)} className="space-y-3 text-xs">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="md:col-span-2">
                  <label htmlFor="vault-intake-url" className="block font-medium text-slate-700 mb-1">
                    Source URL (GitHub, YouTube, Docs, PDF/Paper)
                  </label>
                  <input
                    id="vault-intake-url"
                    type="url"
                    required
                    value={intakeUrl}
                    onChange={(e) => setIntakeUrl(e.target.value)}
                    placeholder="https://github.com/owner/repo"
                    className="w-full h-9 px-3 font-mono text-xs border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>
                <div>
                  <label htmlFor="vault-intake-type" className="block font-medium text-slate-700 mb-1">
                    Source Type
                  </label>
                  <select
                    id="vault-intake-type"
                    value={intakeType}
                    onChange={(e) => setIntakeType(e.target.value as ResearchSourceType)}
                    className="w-full h-9 px-2.5 text-xs border border-slate-300 rounded-md bg-white text-slate-800"
                  >
                    <option value="github">GitHub Repository</option>
                    <option value="youtube">YouTube Talk / Tutorial</option>
                    <option value="documentation">Official Documentation</option>
                    <option value="research">Research Paper / PDF</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div>
                  <label htmlFor="vault-intake-title" className="block font-medium text-slate-700 mb-1">
                    Title
                  </label>
                  <input
                    id="vault-intake-title"
                    type="text"
                    value={intakeTitle}
                    onChange={(e) => setIntakeTitle(e.target.value)}
                    placeholder="e.g. MCP Guard CLI"
                    className="w-full h-8 px-2.5 border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label htmlFor="vault-intake-version" className="block font-medium text-slate-700 mb-1">
                    Version / Commit Pin
                  </label>
                  <input
                    id="vault-intake-version"
                    type="text"
                    value={intakeVersion}
                    onChange={(e) => setIntakeVersion(e.target.value)}
                    placeholder="v1.2.0 or commit SHA"
                    className="w-full h-8 px-2.5 font-mono border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label htmlFor="vault-intake-license" className="block font-medium text-slate-700 mb-1">
                    License
                  </label>
                  <input
                    id="vault-intake-license"
                    type="text"
                    value={intakeLicense}
                    onChange={(e) => setIntakeLicense(e.target.value)}
                    placeholder="MIT / Apache-2.0"
                    className="w-full h-8 px-2.5 font-mono border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label htmlFor="vault-intake-ram" className="block font-medium text-slate-700 mb-1">
                    Est. RAM (MB)
                  </label>
                  <input
                    id="vault-intake-ram"
                    type="number"
                    min="0"
                    value={intakeRamMb}
                    onChange={(e) => setIntakeRamMb(e.target.value)}
                    className="w-full h-8 px-2.5 font-mono tabular-nums border border-slate-300 rounded-md"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="vault-intake-caps" className="block font-medium text-slate-700 mb-1">
                    Extracted Capabilities (comma-separated)
                  </label>
                  <input
                    id="vault-intake-caps"
                    type="text"
                    value={intakeCapabilities}
                    onChange={(e) => setIntakeCapabilities(e.target.value)}
                    placeholder="Contract verification, Drift detection"
                    className="w-full h-8 px-2.5 border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label htmlFor="vault-intake-tech" className="block font-medium text-slate-700 mb-1">
                    Architecture &amp; Stack (comma-separated)
                  </label>
                  <input
                    id="vault-intake-tech"
                    type="text"
                    value={intakeTech}
                    onChange={(e) => setIntakeTech(e.target.value)}
                    placeholder="TypeScript, Local CLI"
                    className="w-full h-8 px-2.5 border border-slate-300 rounded-md"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="vault-intake-notes" className="block font-medium text-slate-700 mb-1">
                  Summary / Static Inspection Text (any raw credentials are automatically redacted before storage)
                </label>
                <textarea
                  id="vault-intake-notes"
                  rows={2}
                  value={intakeContent}
                  onChange={(e) => setIntakeContent(e.target.value)}
                  placeholder="Describe architecture, security tests, or findings..."
                  className="w-full p-2.5 border border-slate-300 rounded-md text-xs"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-4 text-slate-700">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={intakeDocker}
                      onChange={(e) => setIntakeDocker(e.target.checked)}
                    />
                    <span>Requires Docker / Podman</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={intakeGpu}
                      onChange={(e) => setIntakeGpu(e.target.checked)}
                    />
                    <span>Requires GPU / CUDA</span>
                  </label>
                </div>

                <button
                  type="submit"
                  disabled={ingesting || !intakeUrl.trim()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-50"
                >
                  <Database className="w-3.5 h-3.5" />
                  <span>{ingesting ? 'Running 10-Stage Pipeline...' : 'Run 10-Stage Safe Intake'}</span>
                </button>
              </div>
            </form>

            {/* Live 10-Stage Trace */}
            {lastPipelineResult && (
              <div className="border border-slate-200 rounded-md p-3.5 bg-slate-50/50 space-y-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 font-semibold text-slate-900">
                  <span>
                    Last 10-Stage Pipeline Trace · Action:{' '}
                    <span className="font-mono text-teal-800">{lastPipelineResult.action}</span>
                  </span>
                  {lastPipelineResult.record && (
                    <span className="font-mono text-[11px] text-slate-600">
                      SHA-256 {lastPipelineResult.record.contentSha256.slice(0, 16)} · Redacted{' '}
                      {lastPipelineResult.record.secretsRedactedCount}
                    </span>
                  )}
                </div>
                <ol className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
                  {lastPipelineResult.stages.map((st) => (
                    <li
                      key={st.stage}
                      className="bg-white border border-slate-200 rounded p-2 space-y-0.5"
                    >
                      <div className="flex items-center justify-between gap-1 font-mono text-[11px]">
                        <span className="font-semibold text-slate-900">{st.stage}</span>
                        <span
                          className={
                            st.status === 'flagged'
                              ? 'text-amber-800'
                              : st.status === 'skipped'
                                ? 'text-slate-500'
                                : 'text-emerald-800'
                          }
                        >
                          {st.status}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-600">{st.detail}</div>
                    </li>
                  ))}
                </ol>
              </div>
            )}
          </section>

          {/* Persistent Vault Browser */}
          <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Permanent Research Vault ({filteredVaultRecords.length} of {data.vault.records.length})
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Persisted in <code className="font-mono">docs/discovery/research_vault.json</code>. Rejected and archived items are retained with full provenance and version history.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="search"
                    aria-label="Search Research Vault"
                    value={vaultQuery}
                    onChange={(e) => setVaultQuery(e.target.value)}
                    placeholder="Filter title, URL, SHA-256..."
                    className="h-8 pl-8 pr-2.5 w-52 text-xs border border-slate-300 rounded-md"
                  />
                </div>
                <select
                  aria-label="Filter by status"
                  value={vaultStatusFilter}
                  onChange={(e) => setVaultStatusFilter(e.target.value as ResearchSourceStatus | 'ALL')}
                  className="h-8 px-2.5 text-xs border border-slate-300 rounded-md bg-white text-slate-800"
                >
                  {VAULT_STATUSES.map((st) => (
                    <option key={st} value={st}>
                      {st === 'ALL' ? `All Statuses (${data.vault.records.length})` : `${st} (${data.statusCounts[st] ?? 0})`}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="overflow-x-auto border border-slate-200 rounded-md">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Source &amp; Provenance</th>
                    <th className="px-3 py-2 font-semibold">Status</th>
                    <th className="px-3 py-2 font-semibold text-right">Score / Conf.</th>
                    <th className="px-3 py-2 font-semibold">SHA-256 &amp; History</th>
                    <th className="px-3 py-2 font-semibold">Hardware &amp; Findings</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {filteredVaultRecords.map((rec) => (
                    <tr key={rec.sourceId} className="align-top hover:bg-slate-50/50">
                      <td className="px-3 py-2.5">
                        <a
                          href={rec.originalUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-semibold text-slate-900 hover:text-teal-800 inline-flex items-center gap-1"
                        >
                          <span>{rec.title}</span>
                          <ExternalLink className="w-3 h-3 text-slate-400 shrink-0" />
                        </a>
                        <div className="font-mono text-[11px] text-slate-500 mt-0.5">
                          {rec.sourceType} · {rec.license ?? 'Unverified license'} ·{' '}
                          {rec.discoveryReferences.length} ref(s)
                        </div>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className={`font-mono text-[11px] font-semibold ${statusTone(rec.status)}`}>
                          {rec.status}
                        </div>
                        <div className="text-[11px] text-slate-500 max-w-xs mt-0.5">
                          {rec.decisionReason}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 font-mono tabular-nums text-right whitespace-nowrap">
                        <div className="font-semibold text-slate-900">
                          {rec.evidenceScore !== null ? `${rec.evidenceScore}/100` : 'N/A'}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          Conf. {rec.evidenceConfidence !== null ? `${rec.evidenceConfidence}%` : 'N/A'}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 font-mono text-[11px] text-slate-700 whitespace-nowrap">
                        <div>{rec.contentSha256.slice(0, 14)}…</div>
                        <div className="text-slate-500">
                          {rec.versionOrCommit ?? 'unpinned'} · {rec.previousDigests.length} prior
                          {rec.changeDetected ? ' · CHANGED' : ''}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-[11px] text-slate-600">
                        <div>{rec.hardwareRequirements.summary}</div>
                        {rec.secretsRedactedCount > 0 && (
                          <div className="text-amber-800 font-medium mt-0.5">
                            {rec.secretsRedactedCount} secret(s) redacted at intake
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                  {filteredVaultRecords.length === 0 && (
                    <tr>
                      <td colSpan={5} className="px-3 py-6 text-center text-slate-500">
                        No Research Vault sources match the current search and status filters.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* SECTION 3: EVIDENCE REPOSITORY SCORER (§8) & TYPED CAPABILITY KNOWLEDGE GRAPH (§7) */}
      {section === 'graph' && (
        <div className="space-y-5">
          {/* Interactive §8 7-Factor Evidence Scorer */}
          <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Evidence-Based Repository Scorer (§8 · Never-Execute Static Rubric)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Weighted 100-point rubric (Security 25 · Functionality 20 · Reliability 15 · Hardware 15 · Maintenance 10 · Integration 10 · License 5). Reports evidence confidence separately and never treats missing information as a perfect score.
              </p>
            </div>

            <form onSubmit={(e) => void handleRunEvidenceScorer(e)} className="space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div>
                  <label htmlFor="scorer-name" className="block font-medium text-slate-700 mb-1">
                    Repository Name
                  </label>
                  <input
                    id="scorer-name"
                    type="text"
                    value={scorerName}
                    onChange={(e) => setScorerName(e.target.value)}
                    className="w-full h-8 px-2.5 font-mono border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label htmlFor="scorer-license" className="block font-medium text-slate-700 mb-1">
                    License (blank = unknown)
                  </label>
                  <input
                    id="scorer-license"
                    type="text"
                    value={scorerLicense}
                    onChange={(e) => setScorerLicense(e.target.value)}
                    placeholder="MIT / Apache-2.0 / GPL-3.0"
                    className="w-full h-8 px-2.5 font-mono border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label htmlFor="scorer-ram" className="block font-medium text-slate-700 mb-1">
                    Est. RAM MB (blank = unknown)
                  </label>
                  <input
                    id="scorer-ram"
                    type="number"
                    min="0"
                    value={scorerRamMb}
                    onChange={(e) => setScorerRamMb(e.target.value)}
                    className="w-full h-8 px-2.5 font-mono tabular-nums border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label htmlFor="scorer-days" className="block font-medium text-slate-700 mb-1">
                    Days Since Update (blank = unknown)
                  </label>
                  <input
                    id="scorer-days"
                    type="number"
                    min="0"
                    value={scorerDaysAgo}
                    onChange={(e) => setScorerDaysAgo(e.target.value)}
                    className="w-full h-8 px-2.5 font-mono tabular-nums border border-slate-300 rounded-md"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label htmlFor="scorer-sec" className="block font-medium text-slate-700 mb-1">
                    Security Model Verified
                  </label>
                  <select
                    id="scorer-sec"
                    value={scorerSecurityModel}
                    onChange={(e) => setScorerSecurityModel(e.target.value as 'yes' | 'no' | 'unknown')}
                    className="w-full h-8 px-2 border border-slate-300 rounded-md bg-white"
                  >
                    <option value="yes">Verified</option>
                    <option value="no">Missing / Weak</option>
                    <option value="unknown">Unknown</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="scorer-tests" className="block font-medium text-slate-700 mb-1">
                    Test Suite Evidence
                  </label>
                  <select
                    id="scorer-tests"
                    value={scorerHasTests}
                    onChange={(e) => setScorerHasTests(e.target.value as 'yes' | 'no' | 'unknown')}
                    className="w-full h-8 px-2 border border-slate-300 rounded-md bg-white"
                  >
                    <option value="yes">Verified</option>
                    <option value="no">None</option>
                    <option value="unknown">Unknown</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="scorer-pin" className="block font-medium text-slate-700 mb-1">
                    Commit / Tag Pin
                  </label>
                  <select
                    id="scorer-pin"
                    value={scorerCommitPin}
                    onChange={(e) => setScorerCommitPin(e.target.value as 'yes' | 'no' | 'unknown')}
                    className="w-full h-8 px-2 border border-slate-300 rounded-md bg-white"
                  >
                    <option value="yes">Pinned</option>
                    <option value="no">Floating</option>
                    <option value="unknown">Unknown</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="scorer-caps" className="block font-medium text-slate-700 mb-1">
                    Verified Capabilities
                  </label>
                  <input
                    id="scorer-caps"
                    type="number"
                    min="0"
                    value={scorerCapsCount}
                    onChange={(e) => setScorerCapsCount(e.target.value)}
                    className="w-full h-8 px-2.5 font-mono tabular-nums border border-slate-300 rounded-md"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-4 text-slate-700">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={scorerDocker}
                      onChange={(e) => setScorerDocker(e.target.checked)}
                    />
                    <span>Requires Docker</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={scorerGpu}
                      onChange={(e) => setScorerGpu(e.target.checked)}
                    />
                    <span>Requires GPU</span>
                  </label>
                </div>

                <button
                  type="submit"
                  disabled={scoring}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-50"
                >
                  <Scale className="w-3.5 h-3.5" />
                  <span>{scoring ? 'Scoring...' : 'Compute Evidence Score'}</span>
                </button>
              </div>
            </form>

            {scoreResult && (
              <div className="border border-slate-200 rounded-md p-4 bg-slate-50/50 space-y-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-semibold text-slate-900">
                      Weighted Score:{' '}
                      <span className="font-mono tabular-nums text-teal-800">
                        {scoreResult.totalScore}/100
                      </span>{' '}
                      · Evidence Confidence:{' '}
                      <span className="font-mono tabular-nums text-slate-900">
                        {scoreResult.evidenceConfidence}% ({scoreResult.confidenceTier})
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      Weights are initial proposals, not validated measurements. Evaluated statically without executing untrusted code.
                    </div>
                  </div>
                </div>

                <div className="overflow-x-auto bg-white border border-slate-200 rounded">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                      <tr>
                        <th className="px-3 py-1.5 font-semibold">Factor</th>
                        <th className="px-3 py-1.5 font-semibold text-right">Awarded / Max</th>
                        <th className="px-3 py-1.5 font-semibold">Evidence</th>
                        <th className="px-3 py-1.5 font-semibold">Rationale</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {scoreResult.factors.map((b) => (
                        <tr key={b.factor}>
                          <td className="px-3 py-1.5 font-medium text-slate-900">{b.factor}</td>
                          <td className="px-3 py-1.5 font-mono tabular-nums text-right">
                            {b.score}/{b.weight}
                          </td>
                          <td className="px-3 py-1.5 font-mono text-[11px] text-slate-600">
                            {b.evidencePresent ? 'verified' : 'missing'}
                          </td>
                          <td className="px-3 py-1.5 text-slate-600">{b.note}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {scoreResult.missingEvidence.length > 0 && (
                  <div className="text-amber-900 text-[11px]">
                    <strong>Missing evidence (never scored as perfect):</strong>{' '}
                    {scoreResult.missingEvidence.join(', ')}
                  </div>
                )}
              </div>
            )}
          </section>

          {/* Typed Capability Knowledge Graph (§7) */}
          <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Typed Capability Knowledge Graph (§7)
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Connects Research Vault sources to Capability Tree nodes, active MCP servers, security policies, and 8 GB hardware constraints via typed relations.
                </p>
              </div>
              <select
                aria-label="Filter graph relationship type"
                value={edgeRelationFilter}
                onChange={(e) => setEdgeRelationFilter(e.target.value as TypedGraphRelation | 'ALL')}
                className="h-8 px-2.5 text-xs font-mono border border-slate-300 rounded-md bg-white text-slate-800"
              >
                {GRAPH_RELATIONS.map((rel) => (
                  <option key={rel} value={rel}>
                    {rel === 'ALL' ? `All Relations (${data.knowledgeGraph.edges.length})` : rel}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5 text-xs">
              <div className="border border-slate-200 rounded p-3">
                <div className="text-slate-500">Duplicates Controlled</div>
                <div className="font-mono tabular-nums text-base font-bold text-slate-900 mt-0.5">
                  {data.knowledgeGraph.counts.duplicatesDetected}
                </div>
              </div>
              <div className="border border-slate-200 rounded p-3">
                <div className="text-slate-500">Dependency Conflicts</div>
                <div className="font-mono tabular-nums text-base font-bold text-rose-800 mt-0.5">
                  {data.knowledgeGraph.counts.conflictsDetected}
                </div>
              </div>
              <div className="border border-slate-200 rounded p-3">
                <div className="text-slate-500">Hardware Incompatible</div>
                <div className="font-mono tabular-nums text-base font-bold text-amber-800 mt-0.5">
                  {data.knowledgeGraph.counts.hardwareIncompatible}
                </div>
              </div>
              <div className="border border-slate-200 rounded p-3">
                <div className="text-slate-500">Upgrade Opportunities</div>
                <div className="font-mono tabular-nums text-base font-bold text-teal-800 mt-0.5">
                  {data.knowledgeGraph.counts.upgradeOpportunities}
                </div>
              </div>
            </div>

            <div className="overflow-x-auto border border-slate-200 rounded-md max-h-80 overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 sticky top-0">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Source Entity</th>
                    <th className="px-3 py-2 font-semibold">Typed Relation</th>
                    <th className="px-3 py-2 font-semibold">Target Entity</th>
                    <th className="px-3 py-2 font-semibold">Evidence</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {filteredGraphEdges.slice(0, 60).map((edge) => (
                    <tr key={edge.id} className="hover:bg-slate-50/50">
                      <td className="px-3 py-2 font-mono text-[11px] text-slate-800">{edge.source}</td>
                      <td className="px-3 py-2 font-mono text-[11px] font-semibold text-teal-800 whitespace-nowrap">
                        {edge.relation}
                      </td>
                      <td className="px-3 py-2 font-mono text-[11px] text-slate-800">{edge.target}</td>
                      <td className="px-3 py-2 text-slate-600">{edge.note}</td>
                    </tr>
                  ))}
                  {filteredGraphEdges.length === 0 && (
                    <tr>
                      <td colSpan={4} className="px-3 py-5 text-center text-slate-500">
                        No typed edges for this relationship filter.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* SECTION 4: ADAPTIVE HARDWARE INTELLIGENCE (§10) & SECURITY INTELLIGENCE CENTRE (§9) */}
      {section === 'hw_security' && (
        <div className="space-y-5">
          {/* Live Adaptive Hardware Telemetry & Interactive Decision Engine */}
          <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Adaptive Hardware Intelligence (§10 · Honest Live Telemetry)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Every decision carries an explicit reason (<code className="font-mono">RUN | THROTTLE | DEFER | HIBERNATE | REJECT</code>). Unavailable metrics remain <code className="font-mono">Unavailable</code> — never fabricated as zero.
              </p>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-xs">
              <div className="border border-slate-200 rounded p-2.5">
                <div className="text-slate-500">Available / Total RAM</div>
                <div className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5">
                  {data.hardwareTelemetry.availableRamGb !== null
                    ? `${data.hardwareTelemetry.availableRamGb} / ${data.hardwareTelemetry.totalRamGb ?? '?'} GB`
                    : 'Unavailable'}
                </div>
              </div>
              <div className="border border-slate-200 rounded p-2.5">
                <div className="text-slate-500">Control-Plane RSS</div>
                <div className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5">
                  {data.hardwareTelemetry.processRssMb !== null
                    ? `${data.hardwareTelemetry.processRssMb} MB`
                    : 'Unavailable'}
                </div>
              </div>
              <div className="border border-slate-200 rounded p-2.5">
                <div className="text-slate-500">Active Stdio MCPs</div>
                <div className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5">
                  {data.hardwareTelemetry.activeStdioMcpCount}/{data.hardwareTelemetry.maxStdioMcpCeiling} ceiling
                </div>
              </div>
              <div className="border border-slate-200 rounded p-2.5">
                <div className="text-slate-500">CPU Utilization</div>
                <div className="font-mono tabular-nums font-semibold text-slate-700 mt-0.5">
                  {data.hardwareTelemetry.cpuUtilizationPct !== null
                    ? `${data.hardwareTelemetry.cpuUtilizationPct}%`
                    : 'Unavailable'}
                </div>
              </div>
              <div className="border border-slate-200 rounded p-2.5">
                <div className="text-slate-500">GPU / VRAM</div>
                <div className="font-mono tabular-nums font-semibold text-slate-700 mt-0.5">
                  {data.hardwareTelemetry.gpuAvailable === null
                    ? 'Unavailable'
                    : data.hardwareTelemetry.gpuAvailable
                      ? `${data.hardwareTelemetry.gpuVramGb ?? '?'} GB`
                      : 'None'}
                </div>
              </div>
              <div className="border border-slate-200 rounded p-2.5">
                <div className="text-slate-500">Disk Free</div>
                <div className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5">
                  {data.hardwareTelemetry.diskFreeGb !== null
                    ? `${data.hardwareTelemetry.diskFreeGb} GB`
                    : 'Unavailable'}
                </div>
              </div>
            </div>

            {/* Live Decisions Table */}
            <div className="overflow-x-auto border border-slate-200 rounded-md">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Workload Profile</th>
                    <th className="px-3 py-2 font-semibold">Decision</th>
                    <th className="px-3 py-2 font-semibold text-right">Batch Cap</th>
                    <th className="px-3 py-2 font-semibold">Reason</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {data.hardwareDecisions.map((d) => (
                    <tr key={d.workloadName}>
                      <td className="px-3 py-2 font-medium text-slate-900">{d.workloadName}</td>
                      <td className={`px-3 py-2 font-mono font-semibold ${decisionTone(d.decision)}`}>
                        {d.decision}
                      </td>
                      <td className="px-3 py-2 font-mono tabular-nums text-right text-slate-700">
                        {d.recommendedBatchSize}
                      </td>
                      <td className="px-3 py-2 text-slate-600">{d.reason}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Interactive Decision Evaluator */}
            <form
              onSubmit={(e) => void handleEvaluateHardware(e)}
              className="border border-slate-200 rounded-md p-3.5 bg-slate-50/40 space-y-3 text-xs"
            >
              <div className="font-semibold text-slate-900">
                Test Adaptive Hardware Decision Against Live Host Telemetry
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 items-end">
                <div>
                  <label htmlFor="hw-name" className="block text-slate-600 mb-1">Workload</label>
                  <input
                    id="hw-name"
                    type="text"
                    value={hwWorkloadName}
                    onChange={(e) => setHwWorkloadName(e.target.value)}
                    className="w-full h-8 px-2.5 border border-slate-300 rounded bg-white"
                  />
                </div>
                <div>
                  <label htmlFor="hw-kind" className="block text-slate-600 mb-1">Kind</label>
                  <select
                    id="hw-kind"
                    value={hwWorkloadKind}
                    onChange={(e) =>
                      setHwWorkloadKind(
                        e.target.value as
                          | 'stdio_mcp'
                          | 'remote_mcp'
                          | 'local_model'
                          | 'background_research'
                          | 'skill',
                      )
                    }
                    className="w-full h-8 px-2 border border-slate-300 rounded bg-white"
                  >
                    <option value="stdio_mcp">stdio_mcp</option>
                    <option value="remote_mcp">remote_mcp</option>
                    <option value="background_research">background_research</option>
                    <option value="local_model">local_model</option>
                    <option value="skill">skill</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="hw-ram" className="block text-slate-600 mb-1">RAM (MB)</label>
                  <input
                    id="hw-ram"
                    type="number"
                    min="0"
                    value={hwRamMb}
                    onChange={(e) => setHwRamMb(e.target.value)}
                    className="w-full h-8 px-2.5 font-mono tabular-nums border border-slate-300 rounded bg-white"
                  />
                </div>
                <div>
                  <label htmlFor="hw-idle" className="block text-slate-600 mb-1">Idle Mins</label>
                  <input
                    id="hw-idle"
                    type="number"
                    min="0"
                    value={hwIdleMins}
                    onChange={(e) => setHwIdleMins(e.target.value)}
                    className="w-full h-8 px-2.5 font-mono tabular-nums border border-slate-300 rounded bg-white"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <label className="inline-flex items-center gap-1 text-slate-700 cursor-pointer whitespace-nowrap">
                    <input
                      type="checkbox"
                      checked={hwRequiresGpu}
                      onChange={(e) => setHwRequiresGpu(e.target.checked)}
                    />
                    <span>GPU</span>
                  </label>
                  <button
                    type="submit"
                    disabled={hwEvaluating}
                    className="flex-1 h-8 px-3 rounded bg-slate-900 text-white font-medium hover:bg-slate-800 disabled:opacity-50"
                  >
                    {hwEvaluating ? '...' : 'Evaluate'}
                  </button>
                </div>
              </div>

              {hwEvalResult && (
                <div className="bg-white border border-slate-200 rounded p-3 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-slate-900">{hwEvalResult.workloadName}</span>
                    <span className="text-slate-300" aria-hidden="true">·</span>
                    <span className={`font-mono font-bold ${decisionTone(hwEvalResult.decision)}`}>
                      {hwEvalResult.decision}
                    </span>
                    <span className="text-slate-300" aria-hidden="true">·</span>
                    <span className="font-mono text-[11px] text-slate-600">
                      Pause bg research: {hwEvalResult.pauseBackgroundResearch ? 'Yes' : 'No'} · Batch cap{' '}
                      {hwEvalResult.recommendedBatchSize}
                    </span>
                  </div>
                  <div className="text-slate-700">{hwEvalResult.reason}</div>
                  {hwEvalResult.telemetryHonestyNotes.length > 0 && (
                    <div className="text-[11px] text-slate-500">
                      {hwEvalResult.telemetryHonestyNotes.join(' ')}
                    </div>
                  )}
                </div>
              )}
            </form>
          </section>

          {/* Security Intelligence Centre: Tamper-Evident Audit Chain & Windows Readiness */}
          <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900 flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-teal-700 shrink-0" />
                  <span>Security Intelligence Centre &amp; Tamper-Evident Audit Chain (§9)</span>
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Append-only SHA-256 hash-chained ledger (<code className="font-mono">docs/discovery/tamper_evident_audit.json</code>) plus honest Windows target verification matrix.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={verifyingAudit}
                  onClick={() => void handleVerifyAudit(false)}
                  className="px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-800 hover:bg-slate-50"
                >
                  Verify Hash Chain
                </button>
                <button
                  type="button"
                  disabled={verifyingAudit}
                  onClick={() => void handleVerifyAudit(true)}
                  className="px-3 py-1.5 text-xs font-medium rounded-md bg-teal-700 text-white hover:bg-teal-800"
                >
                  Run Tamper Drill
                </button>
              </div>
            </div>

            {auditProbe && (
              <div className="border border-slate-200 rounded-md p-3.5 bg-slate-50/50 space-y-1.5 text-xs">
                <div className="font-semibold text-slate-900">
                  Live Chain Verification:{' '}
                  <span className={auditProbe.verification.valid ? 'text-emerald-800' : 'text-rose-800'}>
                    {auditProbe.verification.valid ? 'VALID' : 'BROKEN'}
                  </span>{' '}
                  ({auditProbe.verification.totalRecords} records checked)
                </div>
                {auditProbe.drillResult && (
                  <div className="text-slate-700">
                    <strong>In-Memory Tamper Drill:</strong>{' '}
                    {!auditProbe.drillResult.valid
                      ? `PASS — Detected forged entry at index ${auditProbe.drillResult.brokenAtIndex} (${auditProbe.drillResult.reason}). Disk ledger untouched.`
                      : 'Drill unexpectedly passed.'}
                  </div>
                )}
                <div className="text-slate-600">
                  <strong>Parameter Path-Containment Probe (../../etc/passwd):</strong>{' '}
                  <span className="font-mono text-emerald-800">
                    {auditProbe.policyProbe.decision.toUpperCase()}
                  </span>{' '}
                  — {auditProbe.policyProbe.reason}
                </div>
              </div>
            )}

            {/* Safe-Intake Building Blocks Readiness Matrix */}
            <div className="overflow-x-auto border border-slate-200 rounded-md">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Safe-Intake Component (§9)</th>
                    <th className="px-3 py-2 font-semibold">Role</th>
                    <th className="px-3 py-2 font-semibold">Windows Target</th>
                    <th className="px-3 py-2 font-semibold">Honest Readiness Note</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {data.safeIntakeReadiness.map((item) => (
                    <tr key={item.component}>
                      <td className="px-3 py-2 font-mono font-medium text-slate-900">
                        {item.component}
                      </td>
                      <td className="px-3 py-2 text-slate-700">{item.role}</td>
                      <td className="px-3 py-2 font-mono text-[11px] text-amber-800 whitespace-nowrap">
                        {item.windowsVerified ? 'Verified' : 'Pending real Windows host'}
                      </td>
                      <td className="px-3 py-2 text-slate-600">{item.note}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Hash-Chained Audit Records */}
            <div className="overflow-x-auto border border-slate-200 rounded-md max-h-72 overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 sticky top-0">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Timestamp</th>
                    <th className="px-3 py-2 font-semibold">Action &amp; Target</th>
                    <th className="px-3 py-2 font-semibold">Outcome</th>
                    <th className="px-3 py-2 font-semibold">Chain Digest (SHA-256)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {[...data.auditStore.records].reverse().slice(0, 30).map((rec) => (
                    <tr key={rec.id}>
                      <td className="px-3 py-2 font-mono tabular-nums text-[11px] text-slate-500 whitespace-nowrap">
                        {rec.timestamp}
                      </td>
                      <td className="px-3 py-2">
                        <div className="font-mono text-[11px] font-semibold text-slate-900">
                          {rec.action} · <span className="font-normal text-slate-600">{rec.target}</span>
                        </div>
                        <div className="text-[11px] text-slate-600 mt-0.5">{rec.detail}</div>
                      </td>
                      <td
                        className={`px-3 py-2 font-mono text-[11px] font-semibold uppercase whitespace-nowrap ${
                          rec.outcome === 'blocked' || rec.outcome === 'denied' || rec.outcome === 'quarantined'
                            ? 'text-rose-800'
                            : 'text-emerald-800'
                        }`}
                      >
                        {rec.outcome}
                      </td>
                      <td className="px-3 py-2 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                        {rec.entryHash.slice(0, 14)}…
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* SECTION 5: 13-STAGE CONTROLLED SELF-EVOLUTION (§11) */}
      {section === 'evolution' && (
        <div className="space-y-5">
          {/* 13-Stage Lifecycle Reference & Hard Stop Banner */}
          <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  13-Stage Controlled Self-Evolution Lifecycle (§11)
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Every proposal must supply all 9 required review fields, stay on an isolated <code className="font-mono">sprout-evo/*</code> branch, verify rollback integrity, and pass explicit human approval before merge.
                </p>
              </div>
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-800">
                <Lock className="w-3.5 h-3.5 shrink-0" />
                <span>Hard Stop: No Autonomous Production Merge</span>
              </div>
            </div>

            <ol className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-1.5 text-[11px] font-mono">
              {data.evolutionStages.map((stage, idx) => (
                <li
                  key={stage}
                  className={`px-2 py-1.5 rounded border ${
                    idx === 11
                      ? 'border-amber-300 bg-amber-50 text-amber-950 font-semibold'
                      : idx === 12
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-950 font-semibold'
                        : 'border-slate-200 bg-slate-50 text-slate-700'
                  }`}
                >
                  {stage}
                </li>
              ))}
            </ol>
          </section>

          {/* 9-Field Reviewable Proposals */}
          <div className="space-y-4">
            {data.evolutionStore.proposals.map((prop) => {
              const busy = actingProposalId === prop.id;
              return (
                <article
                  key={prop.id}
                  className="bg-white border border-slate-200 rounded-lg p-5 space-y-4 text-xs"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-x-2">
                        <span className="font-mono text-[11px] text-slate-500">{prop.id}</span>
                        <span className="text-slate-300" aria-hidden="true">·</span>
                        <span className="font-mono text-[11px] text-teal-800">{prop.branchName}</span>
                        <span className="text-slate-300" aria-hidden="true">·</span>
                        <span className="font-mono text-[11px] font-semibold uppercase text-slate-800">
                          {prop.status.replace(/_/g, ' ')}
                        </span>
                      </div>
                      <h3 className="text-sm font-semibold text-slate-900">{prop.title}</h3>
                      <div className="font-mono text-[11px] text-slate-600">
                        Current Stage: {prop.currentStage} ({prop.currentStageIndex + 1}/13) · Rollback{' '}
                        {prop.rollbackVerified ? 'Verified' : 'Unverified'} · Human Approval{' '}
                        {prop.humanApproved ? `Granted (${prop.approvedBy ?? 'operator'})` : 'Required'}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {!prop.rollbackVerified && prop.status !== 'merged' && prop.status !== 'rejected' && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleProposalAction(prop.id, 'verify_rollback')}
                          className="px-3 py-1.5 rounded-md border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 disabled:opacity-50"
                        >
                          Verify Rollback
                        </button>
                      )}
                      {!prop.humanApproved && prop.status !== 'merged' && prop.status !== 'rejected' && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleProposalAction(prop.id, 'approve')}
                          className="px-3 py-1.5 rounded-md bg-teal-700 text-white font-medium hover:bg-teal-800 disabled:opacity-50"
                        >
                          Approve (Human Gate)
                        </button>
                      )}
                      {prop.status !== 'merged' && prop.status !== 'rejected' && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleProposalAction(prop.id, 'merge')}
                          className="px-3 py-1.5 rounded-md bg-slate-900 text-white font-medium hover:bg-slate-800 disabled:opacity-50"
                        >
                          Attempt Merge
                        </button>
                      )}
                      {prop.status !== 'merged' && prop.status !== 'rejected' && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleProposalAction(prop.id, 'reject')}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-rose-300 bg-white text-rose-800 hover:bg-rose-50 disabled:opacity-50"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          <span>Reject</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* All 9 Required Proposal Fields (§11) */}
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    <div className="border border-slate-200 rounded p-3">
                      <div className="font-semibold text-slate-900">1. Problem Statement</div>
                      <p className="text-slate-600 mt-1">{prop.problemStatement}</p>
                    </div>
                    <div className="border border-slate-200 rounded p-3">
                      <div className="font-semibold text-slate-900">2. Evidence</div>
                      <ul className="list-disc pl-4 text-slate-600 mt-1 space-y-0.5">
                        {prop.evidence.map((ev, i) => (
                          <li key={i}>{ev}</li>
                        ))}
                      </ul>
                    </div>
                    <div className="border border-slate-200 rounded p-3">
                      <div className="font-semibold text-slate-900">3. Proposed Change</div>
                      <p className="text-slate-600 mt-1">{prop.proposedChange}</p>
                    </div>

                    <div className="border border-slate-200 rounded p-3">
                      <div className="font-semibold text-slate-900">4. Files Affected</div>
                      <ul className="font-mono text-[11px] text-slate-600 mt-1 space-y-0.5">
                        {prop.filesAffected.map((f) => (
                          <li key={f}>{f}</li>
                        ))}
                      </ul>
                    </div>
                    <div className="border border-slate-200 rounded p-3">
                      <div className="font-semibold text-slate-900">5. Expected Benefit</div>
                      <p className="text-slate-600 mt-1">{prop.expectedBenefit}</p>
                    </div>
                    <div className="border border-slate-200 rounded p-3">
                      <div className="font-semibold text-slate-900">6. Resource Impact</div>
                      <p className="text-slate-600 mt-1">{prop.resourceImpact}</p>
                    </div>

                    <div className="border border-slate-200 rounded p-3">
                      <div className="font-semibold text-slate-900">7. Security Impact</div>
                      <p className="text-slate-600 mt-1">{prop.securityImpact}</p>
                    </div>
                    <div className="border border-slate-200 rounded p-3">
                      <div className="font-semibold text-slate-900">8. Test Results</div>
                      <p
                        className={`mt-1 font-medium ${
                          prop.testResults.passed ? 'text-emerald-800' : 'text-rose-800'
                        }`}
                      >
                        {prop.testResults.passed ? 'PASS' : 'FAIL'} — {prop.testResults.summary}
                      </p>
                    </div>
                    <div className="border border-slate-200 rounded p-3">
                      <div className="font-semibold text-slate-900">9. Rollback Procedure</div>
                      <p className="font-mono text-[11px] text-slate-600 mt-1">
                        {prop.rollbackProcedure}
                      </p>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
