import { createHash } from 'node:crypto';
import path from 'node:path';
import {
  evaluateLicenseGate,
  generateCycloneDxSbom,
  scoreCandidateAdmission,
  type CandidateAdmissionDecision,
  type LicenseGateResult,
} from './supplyChainGate.ts';

// ── 1. Master 32-Repository GitHub Integration Blueprint Registry (Blueprint §6 & §9) ──

export type BlueprintAdoptionPattern =
  | 'integrated_native'
  | 'cli_wrapper_on_demand'
  | 'eval_or_conformance_harness'
  | 'optional_adapter'
  | 'reference_architecture_only';

export type BlueprintIntegrationStatus =
  | 'implemented_native'
  | 'adapter_contract_ready'
  | 'reference_only'
  | 'deferred_until_justified';

export interface BlueprintRepositoryEntry {
  id: string; // '01' .. '32'
  repo: string;
  url: string;
  phase: 1 | 2 | 3;
  orderSequence: number; // 1..9 per §9
  value: string;
  extensionPoint: string;
  adoptionPattern: BlueprintAdoptionPattern;
  currentStatus: BlueprintIntegrationStatus;
  licenseNote: string;
  spdxCandidate: string;
  idleRamMb: number;
  exitGate: string;
}

export const INTEGRATION_BLUEPRINT_REGISTRY: readonly BlueprintRepositoryEntry[] = Object.freeze([
  {
    id: '01',
    repo: 'promptfoo/promptfoo',
    url: 'https://github.com/promptfoo/promptfoo',
    phase: 1,
    orderSequence: 2,
    value: 'Agent/tool evals, red-team, prompt-injection and regression suites',
    extensionPoint: 'src/lib/verificationLab.ts (runVerificationEvalSuite)',
    adoptionPattern: 'eval_or_conformance_harness',
    currentStatus: 'implemented_native',
    licenseNote: 'MIT (verify release/deps)',
    spdxCandidate: 'MIT',
    idleRamMb: 0,
    exitGate: 'Baseline eval fixtures, repeatable scoring, zero regression thresholds',
  },
  {
    id: '02',
    repo: 'open-telemetry/opentelemetry-js',
    url: 'https://github.com/open-telemetry/opentelemetry-js',
    phase: 1,
    orderSequence: 3,
    value: 'Traces, metrics and W3C context propagation for Node/TypeScript',
    extensionPoint: 'src/lib/verificationLab.ts (SproutOtelTracer) & server.ts',
    adoptionPattern: 'integrated_native',
    currentStatus: 'implemented_native',
    licenseNote: 'Apache-2.0 (verify)',
    spdxCandidate: 'Apache-2.0',
    idleRamMb: 0,
    exitGate: 'Request/MCP/model/autopilot trace IDs; redaction policy; low-overhead off switch',
  },
  {
    id: '03',
    repo: 'ossf/scorecard',
    url: 'https://github.com/ossf/scorecard',
    phase: 1,
    orderSequence: 1,
    value: 'Open-source repository security posture scoring',
    extensionPoint: 'src/lib/openEcosystemApis.ts & src/lib/supplyChainGate.ts',
    adoptionPattern: 'integrated_native',
    currentStatus: 'implemented_native',
    licenseNote: 'Apache-2.0 (verify)',
    spdxCandidate: 'Apache-2.0',
    idleRamMb: 0,
    exitGate: 'Score external candidate repos via deps.dev API and persist evidence + date',
  },
  {
    id: '04',
    repo: 'google/osv-scanner',
    url: 'https://github.com/google/osv-scanner',
    phase: 1,
    orderSequence: 1,
    value: 'Dependency vulnerability scanning via OSV API',
    extensionPoint: 'src/lib/securityOpsEngine.ts (runOsvSupplyChainScan)',
    adoptionPattern: 'integrated_native',
    currentStatus: 'implemented_native',
    licenseNote: 'Apache-2.0 (verify)',
    spdxCandidate: 'Apache-2.0',
    idleRamMb: 0,
    exitGate: 'Live OSV querybatch scan attached to intake and security refresh (distinct from offline fallback)',
  },
  {
    id: '05',
    repo: 'modelcontextprotocol/inspector',
    url: 'https://github.com/modelcontextprotocol/inspector',
    phase: 1,
    orderSequence: 4,
    value: 'MCP server/tool debugging and protocol inspection',
    extensionPoint: 'src/lib/verificationLab.ts (runMcpConformanceSuite)',
    adoptionPattern: 'eval_or_conformance_harness',
    currentStatus: 'implemented_native',
    licenseNote: 'MIT (verify)',
    spdxCandidate: 'MIT',
    idleRamMb: 0,
    exitGate: 'Developer-only diagnostic workflow; transport/schema/auth test matrix passes',
  },
  {
    id: '06',
    repo: 'modelcontextprotocol/typescript-sdk',
    url: 'https://github.com/modelcontextprotocol/typescript-sdk',
    phase: 1,
    orderSequence: 4,
    value: 'Official MCP TypeScript SDK conformance reference',
    extensionPoint: 'plugins/chikkom-mission-control/runtime/server.mjs & verificationLab.ts',
    adoptionPattern: 'eval_or_conformance_harness',
    currentStatus: 'adapter_contract_ready',
    licenseNote: 'MIT (verify)',
    spdxCandidate: 'MIT',
    idleRamMb: 0,
    exitGate: 'Protocol conformance verified against SDK without duplicating server stack',
  },
  {
    id: '07',
    repo: 'modelcontextprotocol/specification',
    url: 'https://github.com/modelcontextprotocol/specification',
    phase: 1,
    orderSequence: 4,
    value: 'Canonical MCP protocol specification & security best practices',
    extensionPoint: 'src/lib/verificationLab.ts & src/lib/mcpProbe.ts',
    adoptionPattern: 'reference_architecture_only',
    currentStatus: 'implemented_native',
    licenseNote: 'MIT/docs terms (verify)',
    spdxCandidate: 'MIT',
    idleRamMb: 0,
    exitGate: 'Version-aware schema/compatibility checks for MCP 2026-07-28 + stateless headers',
  },
  {
    id: '08',
    repo: 'stacklok/toolhive',
    url: 'https://github.com/stacklok/toolhive',
    phase: 2,
    orderSequence: 8,
    value: 'MCP server lifecycle, policy and isolation management reference',
    extensionPoint: 'src/lib/resourceAndMcpInfra.ts & src/lib/securityOpsEngine.ts',
    adoptionPattern: 'reference_architecture_only',
    currentStatus: 'reference_only',
    licenseNote: 'Apache-2.0 (verify)',
    spdxCandidate: 'Apache-2.0',
    idleRamMb: 0,
    exitGate: 'Threat-model-driven isolation proof and Windows/Linux compatibility evidence',
  },
  {
    id: '09',
    repo: 'docker/mcp-gateway',
    url: 'https://github.com/docker/mcp-gateway',
    phase: 2,
    orderSequence: 8,
    value: 'MCP gateway policy and optional Docker container isolation adapter',
    extensionPoint: 'src/lib/integrationFactory.ts (adapter registry)',
    adoptionPattern: 'optional_adapter',
    currentStatus: 'deferred_until_justified',
    licenseNote: 'Apache-2.0 (verify)',
    spdxCandidate: 'Apache-2.0',
    idleRamMb: 0,
    exitGate: 'Optional adapter only for users already running Docker; zero default host overhead',
  },
  {
    id: '10',
    repo: 'IBM/mcp-context-forge',
    url: 'https://github.com/IBM/mcp-context-forge',
    phase: 3,
    orderSequence: 8,
    value: 'Enterprise MCP gateway/registry/federation architecture reference',
    extensionPoint: 'docs/SPROUT_OS_AUDIT_AND_COMPETITOR_REPORT.md',
    adoptionPattern: 'reference_architecture_only',
    currentStatus: 'reference_only',
    licenseNote: 'Apache-2.0 (verify)',
    spdxCandidate: 'Apache-2.0',
    idleRamMb: 0,
    exitGate: 'Use architecture patterns only; do not deploy heavy enterprise stack locally',
  },
  {
    id: '11',
    repo: 'langchain-ai/langgraph',
    url: 'https://github.com/langchain-ai/langgraph',
    phase: 3,
    orderSequence: 6,
    value: 'Durable stateful agent workflow graphs',
    extensionPoint: 'src/lib/integrationFactory.ts (7-role specialist workflow)',
    adoptionPattern: 'optional_adapter',
    currentStatus: 'deferred_until_justified',
    licenseNote: 'MIT (verify)',
    spdxCandidate: 'MIT',
    idleRamMb: 0,
    exitGate: 'Retain current TypeScript state machine unless multi-step failure rate demonstrably improves',
  },
  {
    id: '12',
    repo: 'pydantic/pydantic-ai',
    url: 'https://github.com/pydantic/pydantic-ai',
    phase: 2,
    orderSequence: 6,
    value: 'Typed Python specialist worker for structured research/validation',
    extensionPoint: 'src/lib/integrationFactory.ts (specialist worker JSON contract)',
    adoptionPattern: 'cli_wrapper_on_demand',
    currentStatus: 'adapter_contract_ready',
    licenseNote: 'MIT (verify)',
    spdxCandidate: 'MIT',
    idleRamMb: 0,
    exitGate: 'Structured JSON-schema worker contract, bounded retries, zero idle RAM',
  },
  {
    id: '13',
    repo: 'mem0ai/mem0',
    url: 'https://github.com/mem0ai/mem0',
    phase: 3,
    orderSequence: 7,
    value: 'Structured agent memory layer',
    extensionPoint: 'src/lib/historicalVault.ts & knowledgeGraph.ts',
    adoptionPattern: 'optional_adapter',
    currentStatus: 'deferred_until_justified',
    licenseNote: 'Apache-2.0 (verify)',
    spdxCandidate: 'Apache-2.0',
    idleRamMb: 0,
    exitGate: 'Adopt only if retrieval benchmark beats SQLite FTS5 + knowledge vault within RAM budget',
  },
  {
    id: '14',
    repo: 'letta-ai/letta',
    url: 'https://github.com/letta-ai/letta',
    phase: 3,
    orderSequence: 7,
    value: 'Persistent agent state and memory architecture patterns',
    extensionPoint: 'src/lib/integrationFactory.ts (ExperimentMemoryStore)',
    adoptionPattern: 'reference_architecture_only',
    currentStatus: 'reference_only',
    licenseNote: 'Apache-2.0 (verify)',
    spdxCandidate: 'Apache-2.0',
    idleRamMb: 0,
    exitGate: 'Architecture study only; avoid duplicate memory stores',
  },
  {
    id: '15',
    repo: 'langfuse/langfuse',
    url: 'https://github.com/langfuse/langfuse',
    phase: 2,
    orderSequence: 7,
    value: 'Optional local/self-hosted LLM tracing and prompt versioning',
    extensionPoint: 'src/lib/verificationLab.ts (OTel exporter hook)',
    adoptionPattern: 'optional_adapter',
    currentStatus: 'deferred_until_justified',
    licenseNote: 'MIT core / check enterprise modules',
    spdxCandidate: 'MIT',
    idleRamMb: 0,
    exitGate: 'Pilot only if native OTel tracer lacks needed LLM-specific trace functions',
  },
  {
    id: '16',
    repo: 'BerriAI/litellm',
    url: 'https://github.com/BerriAI/litellm',
    phase: 2,
    orderSequence: 7,
    value: 'Unified LLM provider API proxy comparison',
    extensionPoint: 'gateway/router.py & src/lib/routerEngine.ts',
    adoptionPattern: 'optional_adapter',
    currentStatus: 'reference_only',
    licenseNote: 'MIT core / verify extras',
    spdxCandidate: 'MIT',
    idleRamMb: 0,
    exitGate: 'Keep deterministic local router.py; add adapter only if provider gaps remain',
  },
  {
    id: '17',
    repo: 'semgrep/semgrep',
    url: 'https://github.com/semgrep/semgrep',
    phase: 1,
    orderSequence: 1,
    value: 'Static analysis and custom security rules for candidate code',
    extensionPoint: 'src/lib/safeIntake.ts & .github/workflows/ci.yml',
    adoptionPattern: 'cli_wrapper_on_demand',
    currentStatus: 'adapter_contract_ready',
    licenseNote: 'LGPL-2.1 / commercial features; verify',
    spdxCandidate: 'LGPL-2.1',
    idleRamMb: 0,
    exitGate: 'Run selected rules in CI / isolated quarantine only; manual license check for commercial rules',
  },
  {
    id: '18',
    repo: 'aquasecurity/trivy',
    url: 'https://github.com/aquasecurity/trivy',
    phase: 2,
    orderSequence: 8,
    value: 'Vulnerability, misconfiguration and container image scanning',
    extensionPoint: 'src/lib/supplyChainGate.ts',
    adoptionPattern: 'cli_wrapper_on_demand',
    currentStatus: 'deferred_until_justified',
    licenseNote: 'Apache-2.0 (verify)',
    spdxCandidate: 'Apache-2.0',
    idleRamMb: 0,
    exitGate: 'Enable when container-based sandbox is activated',
  },
  {
    id: '19',
    repo: 'anchore/syft',
    url: 'https://github.com/anchore/syft',
    phase: 1,
    orderSequence: 1,
    value: 'CycloneDX/SPDX SBOM generation for releases and candidates',
    extensionPoint: 'src/lib/supplyChainGate.ts (generateCycloneDxSbom)',
    adoptionPattern: 'integrated_native',
    currentStatus: 'implemented_native',
    licenseNote: 'Apache-2.0 (verify)',
    spdxCandidate: 'Apache-2.0',
    idleRamMb: 0,
    exitGate: 'Machine-readable CycloneDX 1.5 SBOM generated for every candidate and workspace release',
  },
  {
    id: '20',
    repo: 'anchore/grype',
    url: 'https://github.com/anchore/grype',
    phase: 2,
    orderSequence: 1,
    value: 'Local SBOM vulnerability assessment paired with Syft',
    extensionPoint: 'src/lib/supplyChainGate.ts',
    adoptionPattern: 'cli_wrapper_on_demand',
    currentStatus: 'deferred_until_justified',
    licenseNote: 'Apache-2.0 (verify)',
    spdxCandidate: 'Apache-2.0',
    idleRamMb: 0,
    exitGate: 'Adopt only if local offline DB coverage beats live OSV-Scanner API',
  },
  {
    id: '21',
    repo: 'sigstore/cosign',
    url: 'https://github.com/sigstore/cosign',
    phase: 3,
    orderSequence: 8,
    value: 'Artifact signing and verification before host sync',
    extensionPoint: 'src/lib/hostSync.ts & .github/workflows/sprout-autopilot.yml',
    adoptionPattern: 'cli_wrapper_on_demand',
    currentStatus: 'adapter_contract_ready',
    licenseNote: 'Apache-2.0 (verify)',
    spdxCandidate: 'Apache-2.0',
    idleRamMb: 0,
    exitGate: 'Verify signed PR/release artifact digest before Windows host sync',
  },
  {
    id: '22',
    repo: 'gvisor/gvisor',
    url: 'https://github.com/gvisor/gvisor',
    phase: 3,
    orderSequence: 8,
    value: 'Sandboxed container runtime for untrusted integration tests',
    extensionPoint: 'src/lib/codeModeSandbox.ts (Linux CI runner option)',
    adoptionPattern: 'reference_architecture_only',
    currentStatus: 'deferred_until_justified',
    licenseNote: 'Apache-2.0 (verify)',
    spdxCandidate: 'Apache-2.0',
    idleRamMb: 0,
    exitGate: 'Linux cloud runner study only; verify Windows non-dependency',
  },
  {
    id: '23',
    repo: 'firecracker-microvm/firecracker',
    url: 'https://github.com/firecracker-microvm/firecracker',
    phase: 3,
    orderSequence: 8,
    value: 'MicroVM isolation for high-risk Linux cloud runners',
    extensionPoint: 'CI cloud runner isolation research',
    adoptionPattern: 'reference_architecture_only',
    currentStatus: 'deferred_until_justified',
    licenseNote: 'Apache-2.0 (verify)',
    spdxCandidate: 'Apache-2.0',
    idleRamMb: 0,
    exitGate: 'Research for high-risk Linux cloud runners; never a Windows desktop dependency',
  },
  {
    id: '24',
    repo: 'microsoft/markitdown',
    url: 'https://github.com/microsoft/markitdown',
    phase: 1,
    orderSequence: 5,
    value: 'On-demand CLI document-to-Markdown ingestion (PDF/DOCX/PPTX/XLSX/HTML)',
    extensionPoint: 'src/lib/integrationFactory.ts (buildMarkItDownCliPlan)',
    adoptionPattern: 'cli_wrapper_on_demand',
    currentStatus: 'adapter_contract_ready',
    licenseNote: 'MIT (verify)',
    spdxCandidate: 'MIT',
    idleRamMb: 0,
    exitGate: 'CLI wrapper uses allowlisted args, workspace path confinement, timeout, zero persistent server',
  },
  {
    id: '25',
    repo: 'tree-sitter/tree-sitter',
    url: 'https://github.com/tree-sitter/tree-sitter',
    phase: 2,
    orderSequence: 5,
    value: 'Incremental source parsing for code-aware repository map & symbols',
    extensionPoint: 'src/lib/selfInspection.ts (code-aware index upgrade)',
    adoptionPattern: 'optional_adapter',
    currentStatus: 'adapter_contract_ready',
    licenseNote: 'MIT (verify)',
    spdxCandidate: 'MIT',
    idleRamMb: 0,
    exitGate: 'Adopt when parser index benchmark beats regex/text import mapping',
  },
  {
    id: '26',
    repo: 'renovatebot/renovate',
    url: 'https://github.com/renovatebot/renovate',
    phase: 2,
    orderSequence: 9,
    value: 'Controlled dependency update PRs gated by CI & license checks',
    extensionPoint: '.github/workflows/ci.yml',
    adoptionPattern: 'reference_architecture_only',
    currentStatus: 'deferred_until_justified',
    licenseNote: 'AGPL-3.0 (check hosted/service implications)',
    spdxCandidate: 'AGPL-3.0',
    idleRamMb: 0,
    exitGate: 'Hold for AGPL-3.0 review; require CI, compatibility, and license gates on any PR',
  },
  {
    id: '27',
    repo: 'dagger/dagger',
    url: 'https://github.com/dagger/dagger',
    phase: 3,
    orderSequence: 9,
    value: 'Programmable portable CI pipelines',
    extensionPoint: '.github/workflows/',
    adoptionPattern: 'optional_adapter',
    currentStatus: 'deferred_until_justified',
    licenseNote: 'Apache-2.0 / enterprise add-ons verify',
    spdxCandidate: 'Apache-2.0',
    idleRamMb: 0,
    exitGate: 'Defer unless GitHub Actions workflows become duplicated or hard to test',
  },
  {
    id: '28',
    repo: 'temporalio/temporal',
    url: 'https://github.com/temporalio/temporal',
    phase: 3,
    orderSequence: 9,
    value: 'Durable workflow orchestration reference',
    extensionPoint: 'scripts/autopilot-cli.ts & src/lib/autopilot.ts',
    adoptionPattern: 'reference_architecture_only',
    currentStatus: 'deferred_until_justified',
    licenseNote: 'MIT SDK / server license terms verify',
    spdxCandidate: 'MIT',
    idleRamMb: 0,
    exitGate: 'Avoid server infra unless Autopilot needs exceed GitHub Actions + local persistence',
  },
  {
    id: '29',
    repo: 'open-policy-agent/opa',
    url: 'https://github.com/open-policy-agent/opa',
    phase: 3,
    orderSequence: 9,
    value: 'Externalized policy-as-code engine',
    extensionPoint: 'src/lib/runtimePolicyEngine.ts & src/lib/supplyChainGate.ts',
    adoptionPattern: 'optional_adapter',
    currentStatus: 'deferred_until_justified',
    licenseNote: 'Apache-2.0 (verify)',
    spdxCandidate: 'Apache-2.0',
    idleRamMb: 0,
    exitGate: 'Externalize only if native TypeScript policy engine becomes difficult to audit',
  },
  {
    id: '30',
    repo: 'gitleaks/gitleaks',
    url: 'https://github.com/gitleaks/gitleaks',
    phase: 1,
    orderSequence: 1,
    value: 'Pre-commit / CI secret scanning of repository & generated artifacts',
    extensionPoint: 'src/lib/supplyChainGate.ts (scanArtifactsForSecrets)',
    adoptionPattern: 'integrated_native',
    currentStatus: 'implemented_native',
    licenseNote: 'MIT (verify)',
    spdxCandidate: 'MIT',
    idleRamMb: 0,
    exitGate: 'Zero raw keys in source, logs, prompts, artifacts, traces, tests, or generated PRs',
  },
  {
    id: '31',
    repo: 'qdrant/qdrant',
    url: 'https://github.com/qdrant/qdrant',
    phase: 3,
    orderSequence: 9,
    value: 'Optional future semantic retrieval backend',
    extensionPoint: 'src/lib/historicalVault.ts',
    adoptionPattern: 'optional_adapter',
    currentStatus: 'deferred_until_justified',
    licenseNote: 'Apache-2.0 (verify)',
    spdxCandidate: 'Apache-2.0',
    idleRamMb: 0,
    exitGate: 'Benchmark against SQLite FTS5 first; do not add background memory service without proof',
  },
  {
    id: '32',
    repo: 'duckdb/duckdb',
    url: 'https://github.com/duckdb/duckdb',
    phase: 3,
    orderSequence: 9,
    value: 'Embedded offline analytical database for large experiment datasets',
    extensionPoint: 'src/lib/healthTelemetrySeries.ts & experiment memory analytics',
    adoptionPattern: 'optional_adapter',
    currentStatus: 'deferred_until_justified',
    licenseNote: 'MIT (verify)',
    spdxCandidate: 'MIT',
    idleRamMb: 0,
    exitGate: 'Add only if SQLite/JSON offline analytics becomes a measured bottleneck',
  },
]);

export interface IntegrationRegistryAudit {
  healthy: boolean;
  entryCount: number;
  duplicateIds: string[];
  duplicateRepositories: string[];
  duplicateUrls: string[];
  invalidRepositoryUrls: string[];
  sharedExtensionPoints: Array<{ extensionPoint: string; repoIds: string[] }>;
  warnings: string[];
  issues: string[];
}

/** Resolve only an explicit registry ID or canonical owner/repository slug. */
export function findBlueprintRepositoryEntry(repoIdOrSlug: string): BlueprintRepositoryEntry | null {
  const needle = String(repoIdOrSlug || '').trim().toLowerCase();
  if (!needle) return null;
  return (
    INTEGRATION_BLUEPRINT_REGISTRY.find(
      (entry) => entry.id.toLowerCase() === needle || entry.repo.toLowerCase() === needle,
    ) ?? null
  );
}

/**
 * Audit registry identity/provenance invariants before any factory or specialist action.
 * Shared extension points are reported as review warnings, not automatic failures.
 */
export function auditIntegrationBlueprintRegistry(
  entries: readonly BlueprintRepositoryEntry[] = INTEGRATION_BLUEPRINT_REGISTRY,
): IntegrationRegistryAudit {
  const issues: string[] = [];
  const ids = new Map<string, number>();
  const repos = new Map<string, number>();
  const urls = new Map<string, number>();
  const extensionOwners = new Map<string, string[]>();
  const invalidRepositoryUrls: string[] = [];

  for (const entry of entries) {
    const id = String(entry.id || '').trim().toLowerCase();
    const repo = String(entry.repo || '').trim().toLowerCase();
    ids.set(id, (ids.get(id) ?? 0) + 1);
    repos.set(repo, (repos.get(repo) ?? 0) + 1);

    if (!/^\d{2}$/.test(id)) {
      issues.push(`Invalid registry ID '${entry.id}'.`);
    }
    if ((ids.get(id) ?? 0) > 1) {
      issues.push(`Duplicate registry ID '${entry.id}'.`);
    }
    if (!/^[a-z0-9_.-]+\/[a-z0-9_.-]+$/.test(repo)) {
      issues.push(`Invalid repository slug '${entry.repo}'.`);
    }
    if ((repos.get(repo) ?? 0) > 1) {
      issues.push(`Duplicate repository slug '${entry.repo}'.`);
    }

    let parsed: URL | null = null;
    try {
      parsed = new URL(String(entry.url || '').trim());
    } catch {
      parsed = null;
    }
    const urlParts = parsed?.pathname.split('/').filter(Boolean) ?? [];
    const canonicalRepo = urlParts.length === 2 ? urlParts.join('/').toLowerCase() : '';
    if (
      !parsed ||
      parsed.protocol !== 'https:' ||
      parsed.hostname.toLowerCase() !== 'github.com' ||
      Boolean(parsed.username) ||
      Boolean(parsed.password) ||
      Boolean(parsed.search) ||
      Boolean(parsed.hash) ||
      canonicalRepo !== repo ||
      !repo.includes('/')
    ) {
      invalidRepositoryUrls.push(entry.id);
      issues.push(`Repository URL does not canonically match '${entry.repo}'.`);
    }

    const canonicalUrl = parsed
      ? parsed.href.replace(/\/+$/, '').toLowerCase()
      : String(entry.url || '').trim().toLowerCase();
    urls.set(canonicalUrl, (urls.get(canonicalUrl) ?? 0) + 1);
    if ((urls.get(canonicalUrl) ?? 0) > 1) {
      issues.push(`Duplicate repository URL '${entry.url}'.`);
    }

    const extPoint = String(entry.extensionPoint || '').trim();
    if (!extPoint) {
      issues.push(`Missing extension point for '${entry.repo}'.`);
    } else {
      const owners = extensionOwners.get(extPoint) ?? [];
      owners.push(entry.id);
      extensionOwners.set(extPoint, owners);
    }
  }

  const duplicateIds = [...ids.entries()]
    .filter(([, count]) => count > 1)
    .map(([id]) => id)
    .sort();
  const duplicateRepositories = [...repos.entries()]
    .filter(([, count]) => count > 1)
    .map(([repo]) => repo)
    .sort();
  const duplicateUrls = [...urls.entries()]
    .filter(([, count]) => count > 1)
    .map(([url]) => url)
    .sort();
  const sharedExtensionPoints = [...extensionOwners.entries()]
    .filter(([, repoIds]) => repoIds.length > 1)
    .map(([extensionPoint, repoIds]) => ({ extensionPoint, repoIds: [...repoIds].sort() }))
    .sort((a, b) => a.extensionPoint.localeCompare(b.extensionPoint));
  const warnings = sharedExtensionPoints.map(
    (item) =>
      `Shared extension point '${item.extensionPoint}' is referenced by registry IDs ${item.repoIds.join(', ')}; verify adapters do not duplicate responsibilities.`,
  );

  return {
    healthy: issues.length === 0,
    entryCount: entries.length,
    duplicateIds,
    duplicateRepositories,
    duplicateUrls,
    invalidRepositoryUrls: Array.from(new Set(invalidRepositoryUrls)).sort(),
    sharedExtensionPoints,
    warnings,
    issues,
  };
}

// ── 2. Safe On-Demand CLI Wrapper Contract (MarkItDown Example — Order 5 / AT-19) ──

export interface SafeCliWrapperPlan {
  tool: 'markitdown';
  command: 'markitdown';
  args: string[];
  resolvedInputPath: string;
  timeoutMs: number;
  maxOutputBytes: number;
  inheritAmbientSecrets: false;
  persistentServer: false;
  idleRamMb: 0;
  sandboxNotes: string[];
}

const MARKITDOWN_ALLOWED_EXTS = new Set(['.pdf', '.docx', '.pptx', '.xlsx', '.html', '.htm', '.txt', '.md']);

export function buildMarkItDownCliPlan(input: {
  workspaceRoot: string;
  relativeInputPath: string;
  timeoutMs?: number;
  maxOutputBytes?: number;
}): SafeCliWrapperPlan {
  const base = path.resolve(input.workspaceRoot);
  const rel = String(input.relativeInputPath || '').trim();
  if (!rel || rel.includes('\0') || rel.startsWith('-')) {
    throw new Error('Invalid input path for MarkItDown CLI wrapper.');
  }
  const resolved = path.resolve(base, rel);
  if (!resolved.startsWith(base + path.sep)) {
    throw new Error(`Path traversal blocked: '${rel}' escapes workspace root.`);
  }
  const ext = path.extname(resolved).toLowerCase();
  if (!MARKITDOWN_ALLOWED_EXTS.has(ext)) {
    throw new Error(`Unsupported file extension '${ext || '(none)'}' for MarkItDown allowlist.`);
  }

  return {
    tool: 'markitdown',
    command: 'markitdown',
    args: [resolved], // Strictly allowlisted positional arg; never shell: true!
    resolvedInputPath: resolved,
    timeoutMs: Math.max(1000, Math.min(30_000, input.timeoutMs ?? 15_000)),
    maxOutputBytes: Math.max(4096, Math.min(2_000_000, input.maxOutputBytes ?? 512_000)),
    inheritAmbientSecrets: false,
    persistentServer: false,
    idleRamMb: 0,
    sandboxNotes: [
      'Spawned on-demand without shell interpolation (shell: false).',
      'Input path strictly confined inside workspace root.',
      'Environment scrubbed of ambient API keys and GitHub tokens.',
    ],
  };
}

// ── 3. Integration Factory Proposal Bundle (Blueprint Part D) ──

export interface IntegrationFactoryBundle {
  bundleId: string;
  repoId: string;
  repo: string;
  worktreeBranch: string;
  extensionPoint: string;
  featureFlag: {
    name: string;
    defaultEnabled: false;
    noOpWhenDisabled: true;
  };
  adoptionPattern: BlueprintAdoptionPattern;
  licenseGate: LicenseGateResult;
  sbomSummary: {
    bomFormat: 'CycloneDX';
    specVersion: '1.5';
    componentCount: number;
    manifestSha256: string;
  };
  rollbackManifest: {
    reversibilitySteps: string[];
    preservesExistingContracts: true;
    requiresHumanApproval: true;
  };
  createdAt: string;
}

export function buildIntegrationFactoryBundle(
  repoIdOrSlug: string,
  opts: { rootDir?: string; nowIso?: string } = {},
): IntegrationFactoryBundle {
  const nowIso = opts.nowIso ?? new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const registryAudit = auditIntegrationBlueprintRegistry();
  if (!registryAudit.healthy) {
    throw new Error(`Integration blueprint registry integrity check failed: ${registryAudit.issues.join(' ')}`);
  }
  const entry = findBlueprintRepositoryEntry(repoIdOrSlug);
  if (!entry) {
    throw new Error(`Unknown integration blueprint candidate '${String(repoIdOrSlug)}'.`);
  }

  const licenseGate = evaluateLicenseGate(entry.spdxCandidate);
  const sbom = generateCycloneDxSbom({
    rootDir: opts.rootDir,
    candidateName: entry.repo,
    nowIso,
  });

  const safeSlug = entry.repo.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  const flagName = `SPROUT_ENABLE_${safeSlug.replace(/-/g, '_').toUpperCase()}`;
  const stamp = nowIso.replace(/[^0-9]/g, '').slice(0, 12);
  const bundleDigest = createHash('sha256')
    .update(`${entry.id}|${entry.repo}|${sbom.manifestSha256}`)
    .digest('hex')
    .slice(0, 10);

  return {
    bundleId: `factory:${entry.id}:${bundleDigest}`,
    repoId: entry.id,
    repo: entry.repo,
    worktreeBranch: `integration/${safeSlug}-${stamp}`,
    extensionPoint: entry.extensionPoint,
    featureFlag: {
      name: flagName,
      defaultEnabled: false,
      noOpWhenDisabled: true,
    },
    adoptionPattern: entry.adoptionPattern,
    licenseGate,
    sbomSummary: {
      bomFormat: sbom.bomFormat,
      specVersion: sbom.specVersion,
      componentCount: sbom.components.length,
      manifestSha256: sbom.manifestSha256,
    },
    rollbackManifest: {
      reversibilitySteps: [
        `Disable feature flag ${flagName}=false (immediate no-op fallback).`,
        `Revert isolated branch integration/${safeSlug}-${stamp} or delete adapter wrapper.`,
        'Re-run npm run lint && npm test && npm run build to confirm baseline health.',
      ],
      preservesExistingContracts: true,
      requiresHumanApproval: true,
    },
    createdAt: nowIso,
  };
}

// ── 4. Bounded 7-Role Specialist Multi-Agent Workflow (Blueprint Part E) ──

export type SpecialistRoleName =
  | 'researcher'
  | 'architect'
  | 'implementer'
  | 'security_reviewer'
  | 'test_engineer'
  | 'evaluator'
  | 'supervisor';

export interface SpecialistRoleOutput {
  role: SpecialistRoleName;
  scope: 'read_only' | 'isolated_branch_only' | 'decision_gate_only';
  tokenBudget: number;
  timeoutSec: number;
  selfGrantPermissionsAllowed: false;
  verdict: 'PASS' | 'WARN' | 'BLOCK';
  summary: string;
  artifacts: string[];
}

export interface SpecialistWorkflowRun {
  runId: string;
  candidateRepo: string;
  executedAt: string;
  totalTokenBudget: number;
  admissionDecision: CandidateAdmissionDecision;
  finalSupervisorDecision: 'PROPOSE_DRAFT_PR' | 'HOLD_FOR_HUMAN_REVIEW' | 'NO_OP_REJECTED';
  noOpDisciplineApplied: boolean;
  requiresHumanApproval: true;
  roles: SpecialistRoleOutput[];
}

export function runBoundedSpecialistReview(input: {
  repoIdOrSlug: string;
  benchmarkBeatsBaseline?: boolean;
  windowsCompatible?: boolean | 'unknown';
  measuredRamMb?: number | null;
  criticalVulnerabilities?: number;
  nowIso?: string;
}): SpecialistWorkflowRun {
  const executedAt = input.nowIso ?? new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const registryAudit = auditIntegrationBlueprintRegistry();
  if (!registryAudit.healthy) {
    throw new Error(`Integration blueprint registry integrity check failed: ${registryAudit.issues.join(' ')}`);
  }
  const entry = findBlueprintRepositoryEntry(input.repoIdOrSlug);
  if (!entry) {
    throw new Error(`Unknown integration blueprint candidate '${String(input.repoIdOrSlug)}'.`);
  }

  const admission = scoreCandidateAdmission(
    {
      canonical_id: `blueprint:${entry.id}:${entry.repo}`,
      kind: entry.adoptionPattern === 'cli_wrapper_on_demand' ? 'cli' : 'adapter',
      name: entry.repo,
      origin_url: entry.url,
      release_tag: `blueprint-phase-${entry.phase}`,
      license_spdx: entry.spdxCandidate,
      estimated_ram_mb: entry.idleRamMb,
      measured_ram_mb: input.measuredRamMb ?? null,
      critical_vulnerabilities: input.criticalVulnerabilities ?? 0,
      windows_compatible: input.windowsCompatible ?? 'unknown',
      benchmark_passed: input.benchmarkBeatsBaseline ?? false,
      dimensions: {
        capabilityFit: entry.phase === 1 ? 90 : entry.phase === 2 ? 78 : 65,
        securityAndProvenance: (input.criticalVulnerabilities ?? 0) > 0 ? 20 : 85,
        compatibility: input.windowsCompatible === true ? 90 : input.windowsCompatible === false ? 30 : 65,
        resourceEfficiency: entry.idleRamMb === 0 ? 95 : 70,
        maintenanceAndEcosystem: 82,
        licenseAndLegal: entry.spdxCandidate === 'MIT' || entry.spdxCandidate === 'Apache-2.0' ? 95 : 45,
        reversibility: 92,
        evidenceQuality: input.benchmarkBeatsBaseline ? 90 : 60,
      },
    },
    executedAt,
  );

  const securityBlocked = admission.hardRejectTriggers.length > 0;
  const securityHold = admission.holdTriggers.length > 0;
  const evalBeatsBaseline = Boolean(input.benchmarkBeatsBaseline);

  const roles: SpecialistRoleOutput[] = [
    {
      role: 'researcher',
      scope: 'read_only',
      tokenBudget: 4000,
      timeoutSec: 30,
      selfGrantPermissionsAllowed: false,
      verdict: 'PASS',
      summary: `Collected source URL (${entry.url}), Phase ${entry.phase} priority, and SPDX candidate '${entry.spdxCandidate}'.`,
      artifacts: ['provenance_record', 'release_metadata'],
    },
    {
      role: 'architect',
      scope: 'read_only',
      tokenBudget: 3500,
      timeoutSec: 25,
      selfGrantPermissionsAllowed: false,
      verdict: entry.idleRamMb === 0 ? 'PASS' : 'WARN',
      summary: `Mapped to extension point ${entry.extensionPoint} using ${entry.adoptionPattern} (${entry.idleRamMb} MB idle RAM).`,
      artifacts: ['extension_point_map', 'feature_flag_spec'],
    },
    {
      role: 'implementer',
      scope: 'isolated_branch_only',
      tokenBudget: 6000,
      timeoutSec: 60,
      selfGrantPermissionsAllowed: false,
      verdict: securityBlocked ? 'BLOCK' : 'PASS',
      summary: securityBlocked
        ? 'Blocked before branch creation due to hard-reject security/license trigger.'
        : 'Prepared disposable worktree adapter contract with disabled-by-default feature flag.',
      artifacts: securityBlocked ? [] : ['worktree_adapter_plan'],
    },
    {
      role: 'security_reviewer',
      scope: 'read_only',
      tokenBudget: 4000,
      timeoutSec: 30,
      selfGrantPermissionsAllowed: false,
      verdict: securityBlocked ? 'BLOCK' : securityHold ? 'WARN' : 'PASS',
      summary: securityBlocked
        ? `HARD REJECT: ${admission.hardRejectTriggers.join(' ')}`
        : securityHold
          ? `HOLD FOR REVIEW: ${admission.holdTriggers.join(' ')}`
          : `License gate (${admission.licenseGate.verdict}) and supply-chain checks passed with zero raw secrets.`,
      artifacts: ['cyclonedx_sbom', 'license_gate_report'],
    },
    {
      role: 'test_engineer',
      scope: 'isolated_branch_only',
      tokenBudget: 4000,
      timeoutSec: 45,
      selfGrantPermissionsAllowed: false,
      verdict: input.windowsCompatible === false ? 'BLOCK' : 'PASS',
      summary:
        input.windowsCompatible === false
          ? 'Blocked: Windows 11 compatibility fixture failed.'
          : 'Prepared unit, rollback, and conformance verification plan.',
      artifacts: ['acceptance_test_plan', 'rollback_drill_spec'],
    },
    {
      role: 'evaluator',
      scope: 'read_only',
      tokenBudget: 3000,
      timeoutSec: 30,
      selfGrantPermissionsAllowed: false,
      verdict: evalBeatsBaseline ? 'PASS' : 'WARN',
      summary: evalBeatsBaseline
        ? 'Measured baseline-vs-candidate benchmark met improvement threshold within RAM budget.'
        : 'No measured improvement over baseline recorded yet — no-op discipline blocks production config change.',
      artifacts: ['baseline_vs_candidate_summary'],
    },
    {
      role: 'supervisor',
      scope: 'decision_gate_only',
      tokenBudget: 2000,
      timeoutSec: 15,
      selfGrantPermissionsAllowed: false,
      verdict: securityBlocked || !evalBeatsBaseline ? 'BLOCK' : securityHold ? 'WARN' : 'PASS',
      summary: securityBlocked
        ? 'NO_OP_REJECTED: hard security/license gate failed; recorded failure lesson.'
        : securityHold
          ? 'HOLD_FOR_HUMAN_REVIEW: copyleft/provenance/privilege trigger requires human sign-off.'
          : !evalBeatsBaseline
            ? 'NO_OP_REJECTED: candidate has not proven measured gain over baseline (AT-26 no-op discipline).'
            : 'PROPOSE_DRAFT_PR: all gates passed; ready for human-reviewed draft PR.',
      artifacts: ['supervisor_decision_receipt'],
    },
  ];

  const finalSupervisorDecision: SpecialistWorkflowRun['finalSupervisorDecision'] =
    securityBlocked || input.windowsCompatible === false || !evalBeatsBaseline
      ? 'NO_OP_REJECTED'
      : securityHold
        ? 'HOLD_FOR_HUMAN_REVIEW'
        : 'PROPOSE_DRAFT_PR';

  const runDigest = createHash('sha256')
    .update(`${entry.repo}|${executedAt}|${finalSupervisorDecision}`)
    .digest('hex')
    .slice(0, 10);

  return {
    runId: `spec:${entry.id}:${runDigest}`,
    candidateRepo: entry.repo,
    executedAt,
    totalTokenBudget: roles.reduce((sum, r) => sum + r.tokenBudget, 0),
    admissionDecision: admission.decision,
    finalSupervisorDecision,
    noOpDisciplineApplied: finalSupervisorDecision === 'NO_OP_REJECTED',
    requiresHumanApproval: true,
    roles,
  };
}

// ── 5. Durable Experiment & Failure Memory (Blueprint §1, Phase 6 & AT-26) ──

export type ExperimentFailureClass =
  | 'none'
  | 'security_or_license_gate'
  | 'windows_incompatibility'
  | 'ram_budget_exceeded'
  | 'no_baseline_improvement'
  | 'regression_or_flaky';

export interface ExperimentMemoryRecord {
  experimentId: string;
  candidateRepo: string;
  hypothesis: string;
  outcome: 'adopted_draft_pr' | 'held_for_review' | 'rejected_noop' | 'failed';
  failureClass: ExperimentFailureClass;
  environment: string;
  measuredRamDeltaMb: number | null;
  measuredLatencyDeltaMs: number | null;
  lessons: string;
  nextHypothesis: string;
  recordedAt: string;
}

export interface ExperimentMemoryStore {
  schema_version: 1;
  updatedAt: string;
  experiments: ExperimentMemoryRecord[];
}

export function buildEmptyExperimentMemory(nowIso?: string): ExperimentMemoryStore {
  return {
    schema_version: 1,
    updatedAt: nowIso ?? new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
    experiments: [],
  };
}

export function recordExperimentOutcome(
  store: ExperimentMemoryStore,
  input: Omit<ExperimentMemoryRecord, 'experimentId' | 'recordedAt'> & { recordedAt?: string },
  maxEntries = 100,
): ExperimentMemoryStore {
  const ts = input.recordedAt ?? new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const digest = createHash('sha256')
    .update(`${input.candidateRepo}|${input.hypothesis}|${ts}`)
    .digest('hex')
    .slice(0, 10);

  const record: ExperimentMemoryRecord = {
    experimentId: `exp:${digest}`,
    candidateRepo: input.candidateRepo.trim(),
    hypothesis: input.hypothesis.trim(),
    outcome: input.outcome,
    failureClass: input.failureClass,
    environment: input.environment.trim() || 'node22-local-8gb',
    measuredRamDeltaMb: input.measuredRamDeltaMb,
    measuredLatencyDeltaMs: input.measuredLatencyDeltaMs,
    lessons: input.lessons.trim(),
    nextHypothesis: input.nextHypothesis.trim(),
    recordedAt: ts,
  };

  return {
    schema_version: 1,
    updatedAt: ts,
    experiments: [record, ...store.experiments].slice(0, maxEntries),
  };
}

/**
 * Prevents silently repeating a previously failed upgrade unless environment/hypothesis changed.
 */
export function hasPriorFailedExperiment(
  store: ExperimentMemoryStore,
  candidateRepo: string,
): { repeated: boolean; lastFailure: ExperimentMemoryRecord | null } {
  const needle = candidateRepo.trim().toLowerCase();
  const match = store.experiments.find(
    (e) =>
      e.candidateRepo.toLowerCase() === needle &&
      (e.outcome === 'failed' || e.outcome === 'rejected_noop'),
  );
  return {
    repeated: Boolean(match),
    lastFailure: match ?? null,
  };
}
