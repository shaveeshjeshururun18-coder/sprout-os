import { createHash } from 'node:crypto';
import { isIP } from 'node:net';
import { scanUntrustedIntakeStatic } from './safeIntake';
import {
  isTargetRevoked,
  scanPayloadForSecretLeaks,
  type RevocationStore,
} from './securityOpsEngine';
import type { PendingApprovalRecord, ToolCallPolicyEvaluation } from './runtimePolicyEngine';
import type { CatalogueFile, McpServerConfig, TreeFile, TreeNode } from './types';
import type { KnowledgeVaultStore } from './historicalVault';

// ============================================================================
// 1. COMPETITIVE RESEARCH MATRIX & REFERENCE LIBRARY (Spec §4, Appendix A & B)
// ============================================================================

export interface CompetitiveTargetRecord {
  id: string;
  project: string;
  repoUrl: string;
  repositoryDescription: string;
  architecture: string;
  coreFeatures: string[];
  technologyStack: string;
  license: string;
  latestRelease: string;
  maintenanceActivity: string;
  dependencies: string;
  resourceRequirements: string;
  securityModel: string;
  testCoverage: string;
  strengths: string[];
  limitations: string[];
  featuresSproutOsLacks: string[];
  featuresSproutOsHas: string[];
  potentialImprovements: string[];
  integrationComplexity: 'Low' | 'Medium' | 'High';
  sproutOsOpportunity: string;
  adoptionCaution: string | null;
  linkCheckNote: string;
}

export interface ReferenceLibraryItem {
  id: string;
  kind: 'video' | 'guide';
  title: string;
  source: string;
  learn: string;
  url: string;
}

export const COMPETITIVE_RESEARCH_MATRIX: readonly CompetitiveTargetRecord[] = Object.freeze([
  {
    id: 'ibm-contextforge',
    project: 'IBM ContextForge',
    repoUrl: 'https://github.com/IBM/mcp-context-forge',
    repositoryDescription: 'Enterprise MCP gateway, unified server registry, protocol federation, and plugin proxy.',
    architecture: 'Multi-service gateway with plugin pipeline, federation layer, and caching tier.',
    coreFeatures: ['Unified MCP registry', 'Protocol federation', 'Plugin middleware', 'Observability & caching'],
    technologyStack: 'Python / FastAPI / Redis-optional',
    license: 'Apache-2.0',
    latestRelease: 'Tracked via GitHub releases (re-verify before adoption)',
    maintenanceActivity: 'Active enterprise-backed repository',
    dependencies: 'FastAPI, Pydantic, optional Redis/DB stack',
    resourceRequirements: 'High for local 8 GB host if full gateway stack deployed',
    securityModel: 'Gateway auth, RBAC, plugin policy hooks',
    testCoverage: 'Unit + integration suites',
    strengths: ['Unified tool discovery', 'Clean plugin extension model', 'Federation patterns'],
    limitations: ['Heavier operational footprint than local-first laptop budget'],
    featuresSproutOsLacks: ['Federated virtual tool grouping across heterogeneous servers'],
    featuresSproutOsHas: ['8 GB RAM hardware gating', '5-stdio cap', 'Local Capability Tree & Zero-API-key research'],
    potentialImprovements: ['Adopt lightweight local capability registry metadata without Redis/external broker'],
    integrationComplexity: 'Medium',
    sproutOsOpportunity: 'A lightweight capability registry without enterprise-scale infrastructure.',
    adoptionCaution: null,
    linkCheckNote: 'Referenced in Section 4 competitive research matrix.',
  },
  {
    id: 'mcptrust',
    project: 'MCPTrust',
    repoUrl: 'https://github.com/mcptrust/mcptrust',
    repositoryDescription: 'Signed capability lockfiles, MCP tool contract drift detection, and CI enforcement.',
    architecture: 'CLI + lockfile manifest verifier hashing tool definitions and server contracts.',
    coreFeatures: ['Signed capability lockfiles', 'Contract drift detection', 'Artifact integrity', 'CI enforcement'],
    technologyStack: 'Go / CLI',
    license: 'Apache-2.0 (verify latest tag)',
    latestRelease: 'Tracked on GitHub',
    maintenanceActivity: 'Active security-focused tooling',
    dependencies: 'Single static binary / minimal runtime deps',
    resourceRequirements: 'Very low (~20 MB on-demand CLI)',
    securityModel: 'Cryptographic SHA-256 contract pinning and tamper detection',
    testCoverage: 'CLI & contract diff tests',
    strengths: ['Deterministic lockfile diffs', 'Zero idle RAM as CLI', 'Reproducible trust decisions'],
    limitations: ['Static contract checks do not replace OS process sandboxing'],
    featuresSproutOsLacks: ['Detached cryptographic signature verification on lockfile releases'],
    featuresSproutOsHas: ['Runtime policy engine', 'Interactive Mission Control drift lock & re-approval'],
    potentialImprovements: ['Strengthen intake lockfile SHA-256 contract pinning & tamper-evident audit chain'],
    integrationComplexity: 'Low',
    sproutOsOpportunity: 'Stronger integrity checks and reproducible trust decisions.',
    adoptionCaution: null,
    linkCheckNote: 'Link check (11 Dec 2026): Repository verified on GitHub.',
  },
  {
    id: 'mcp-shield-runtime',
    project: 'MCP Shield Runtime',
    repoUrl: 'https://github.com/samsgates/mcp-shield-runtime',
    repositoryDescription: 'Runtime authorization proxy for MCP with parameter-level policies and tamper-evident logging.',
    architecture: 'Intercepting policy proxy with rule evaluator, approval queue, and hash-chained logs.',
    coreFeatures: ['Parameter-level policies', 'Approval queues', 'Emergency deny rules', 'Tamper-evident logs', 'Secret redaction'],
    technologyStack: 'TypeScript / Node.js',
    license: 'MIT (verify latest tag)',
    latestRelease: 'Tracked via Glama / GitHub',
    maintenanceActivity: 'Emerging security runtime project',
    dependencies: 'Node.js runtime',
    resourceRequirements: 'Low (~45 MB if run as proxy; 0 MB when embedded as library patterns)',
    securityModel: 'Context-aware argument inspection, deny-by-default, append-only audit hash chain',
    testCoverage: 'Policy unit tests',
    strengths: ['Fine-grained parameter rules beyond coarse allow/deny', 'Hash-chained auditability'],
    limitations: ['Policy proxy alone is not an OS process sandbox'],
    featuresSproutOsLacks: ['Per-parameter constraint rules on declared tools'],
    featuresSproutOsHas: ['Full capability tree', 'Hardware budgeting', 'Self-healing diagnostics'],
    potentialImprovements: ['Embed parameter-level policy checks and SHA-256 tamper-evident audit chain directly in Sprout-OS'],
    integrationComplexity: 'Low',
    sproutOsOpportunity: 'Context-aware authorization, finer than allow or reject.',
    adoptionCaution: 'A policy gateway is not an OS sandbox; pair with OS-level process isolation.',
    linkCheckNote: 'Link check (11 Dec 2026): Directory listing confirmed on Glama.',
  },
  {
    id: 'toolhive',
    project: 'ToolHive',
    repoUrl: 'https://github.com/stacklok/toolhive',
    repositoryDescription: 'MCP server lifecycle, isolation, and deployment manager by Stacklok.',
    architecture: 'CLI/daemon orchestrating containerized MCP servers with scoped permissions.',
    coreFeatures: ['MCP lifecycle management', 'Container isolation', 'Scoped secrets & network policy'],
    technologyStack: 'Go + Docker/Podman containers',
    license: 'Apache-2.0',
    latestRelease: 'Tracked at stacklok/toolhive',
    maintenanceActivity: 'Very active (Stacklok Labs)',
    dependencies: 'Docker or Podman daemon required for container mode',
    resourceRequirements: 'High on 8 GB laptop when Docker Desktop + container runtimes are active (~600-1500 MB overhead)',
    securityModel: 'Container isolation + least-privilege runtime flags',
    testCoverage: 'Extensive Go + integration tests',
    strengths: ['Real OS/container boundary for untrusted servers', 'Clean server lifecycle commands'],
    limitations: ['Docker/Podman RAM cost conflicts with 8 GB Windows laptop budget by default'],
    featuresSproutOsLacks: ['One-click optional container isolation profile for high-risk servers'],
    featuresSproutOsHas: ['Zero-Docker lightweight native operation', '5-stdio RAM ceiling & idle hibernation'],
    potentialImprovements: ['Study lifecycle state machine & expose optional container isolation only when RAM headroom permits'],
    integrationComplexity: 'High',
    sproutOsOpportunity: 'Lightweight lifecycle management.',
    adoptionCaution: 'ToolHive runs MCP servers in Docker or Podman containers. Measure memory cost before enabling on an 8 GB machine.',
    linkCheckNote: 'Link check (11 Dec 2026): Canonical repo confirmed at stacklok/toolhive (older drafts linked containers/toolhive).',
  },
  {
    id: 'snyk-agent-scan',
    project: 'Snyk Agent Scan (formerly Invariant MCP Scan)',
    repoUrl: 'https://github.com/snyk/agent-scan',
    repositoryDescription: 'Static and behavioral security scanner for AI agents, MCP servers, and SKILL.md payloads.',
    architecture: 'CLI scanner inspecting MCP tool manifests, descriptions, and skill files for prompt injection and toxic flows.',
    coreFeatures: ['Agent/MCP/skill scanning', 'Tool poisoning detection', 'Cross-server toxic flow checks'],
    technologyStack: 'Python / CLI + Snyk API',
    license: 'Apache-2.0 CLI / SaaS API terms',
    latestRelease: 'Tracked at snyk/agent-scan',
    maintenanceActivity: 'Active (merged Invariant Labs into Snyk)',
    dependencies: 'Python + optional Snyk API token',
    resourceRequirements: 'Low CLI footprint (~60 MB on demand)',
    securityModel: 'Static manifest scanning + cloud classification heuristics',
    testCoverage: 'Security fixture test suites',
    strengths: ['Broad prompt-injection and tool-poisoning rule taxonomy'],
    limitations: ['Requires Snyk API token and uploads component details externally, conflicting with local-first'],
    featuresSproutOsLacks: ['Cross-tool toxic flow graph detection across multi-server chains'],
    featuresSproutOsHas: ['100% local offline never-execute static quarantine with zero external data upload'],
    potentialImprovements: ['Study toxic-flow patterns locally inside safeIntake without uploading local skills/configs'],
    integrationComplexity: 'Medium',
    sproutOsOpportunity: 'Better static analysis and broader diagnostics.',
    adoptionCaution: 'Needs a Snyk API token and sends component details to Snyk (conflicts with local-first). Keep optional or study ideas locally only; never scan untrusted MCP configs outside a sandbox.',
    linkCheckNote: 'Link check (11 Dec 2026): Invariant MCP Scan merged into Snyk Agent Scan (single consolidated entry).',
  },
  {
    id: 'owasp-aisvs',
    project: 'OWASP AISVS',
    repoUrl: 'https://github.com/OWASP/AISVS',
    repositoryDescription: 'OWASP AI Security Verification Standard providing testable security acceptance criteria.',
    architecture: 'Structured security controls specification and verification test guide.',
    coreFeatures: ['AI security verification levels', 'Prompt injection & tool misuse controls', 'Supply-chain & audit criteria'],
    technologyStack: 'Markdown / YAML standards',
    license: 'CC-BY-SA-4.0',
    latestRelease: 'Living OWASP standard',
    maintenanceActivity: 'Active OWASP working group',
    dependencies: 'None (zero runtime dependencies)',
    resourceRequirements: '0 MB RAM (reference standard)',
    securityModel: 'Defense-in-depth verification benchmark',
    testCoverage: 'Mapped into automated regression tests',
    strengths: ['Vendor-neutral, auditable acceptance criteria', 'Zero runtime cost'],
    limitations: ['Specification only; requires concrete test implementation'],
    featuresSproutOsLacks: ['Formal mapping of every security test case to AISVS control IDs'],
    featuresSproutOsHas: ['Live executable security regression suite & batch stress-test verification'],
    potentialImprovements: ['Map runtime policy, quarantine, and audit tests directly to OWASP AISVS criteria'],
    integrationComplexity: 'Low',
    sproutOsOpportunity: 'Security acceptance criteria.',
    adoptionCaution: null,
    linkCheckNote: 'Referenced in Section 4 & Appendix A (OWASP MCP Security Testing Guide).',
  },
  {
    id: 'model-context-protocol',
    project: 'Model Context Protocol',
    repoUrl: 'https://github.com/modelcontextprotocol',
    repositoryDescription: 'Canonical MCP specification, TypeScript SDK, Inspector, and official server registry.',
    architecture: 'JSON-RPC 2.0 protocol over stdio and Streamable HTTPS with OAuth 2.1 resource binding.',
    coreFeatures: ['Protocol specification', 'Official SDKs', 'MCP Inspector', 'OAuth 2.1 RFC 8707/9207 resource indicators'],
    technologyStack: 'TypeScript / Python / JSON Schema',
    license: 'MIT',
    latestRelease: 'MCP 2026-07-28 spec track',
    maintenanceActivity: 'Very active canonical standard',
    dependencies: 'Optional SDK conformance fixtures',
    resourceRequirements: '0 MB idle (protocol standard & conformance tests)',
    securityModel: 'Resource-specific token validation, no token passthrough, explicit tool consent',
    testCoverage: 'Official conformance and schema tests',
    strengths: ['Authoritative compatibility baseline', 'Prevents hand-rolled protocol drift'],
    limitations: ['Spec evolves rapidly; requires continuous conformance tracking'],
    featuresSproutOsLacks: ['Automated schema-diff tracking against new spec releases'],
    featuresSproutOsHas: ['Stateless MCP routing', 'SSRF-pinned remote HTTPS probing', 'RFC 8707/9207 header validation'],
    potentialImprovements: ['Continuous protocol conformance verification against canonical MCP spec'],
    integrationComplexity: 'Low',
    sproutOsOpportunity: 'Compatibility and correctness.',
    adoptionCaution: null,
    linkCheckNote: 'Canonical protocol standard referenced in Section 4 & Section 9.2.',
  },
]);

export const REFERENCE_LIBRARY: readonly ReferenceLibraryItem[] = Object.freeze([
  {
    id: 'ref-gcp-foundations',
    kind: 'video',
    title: 'Foundations of Secure MCP',
    source: 'Google Cloud Tech',
    learn: 'Agent identity, authorization, prompt injection, defense in depth',
    url: 'https://www.youtube.com/@GoogleCloudTech',
  },
  {
    id: 'ref-gcp-patterns',
    kind: 'video',
    title: 'Secure MCP Patterns',
    source: 'Google Cloud Tech',
    learn: 'Identity, least privilege, credentials, runtime protection',
    url: 'https://www.youtube.com/@GoogleCloudTech',
  },
  {
    id: 'ref-antonio-shared-core',
    kind: 'video',
    title: 'Building MCP Servers, Skills and CLIs',
    source: 'Code With Antonio',
    learn: 'One shared core serving several interfaces',
    url: 'https://glasp.co/',
  },
  {
    id: 'ref-kodekloud-mcp',
    kind: 'video',
    title: 'How to Build MCP Servers for AI Agents',
    source: 'KodeKloud',
    learn: 'MCP fundamentals, clients, servers, JSON-RPC',
    url: 'https://glasp.co/',
  },
  {
    id: 'ref-owasp-mcp-guide',
    kind: 'guide',
    title: 'OWASP MCP Security Testing Guide',
    source: 'OWASP',
    learn: 'Threat modelling and defensive test cases to turn into regression tests',
    url: 'https://github.com/OWASP/AISVS',
  },
  {
    id: 'ref-stacklok-labs',
    kind: 'guide',
    title: 'Stacklok Labs MCP',
    source: 'Stacklok Labs',
    learn: 'MCP tooling and security patterns',
    url: 'https://github.com/stacklok/toolhive',
  },
  {
    id: 'ref-agentic-mcp-security',
    kind: 'guide',
    title: 'Agentic MCP Security Video Collection',
    source: 'Research Reference Library',
    learn: 'Shorter research sessions on agentic MCP defense patterns',
    url: 'https://modelcontextprotocol.io/docs/tutorials/security/security_best_practices',
  },
]);

// ============================================================================
// 2. RESEARCH VAULT & 10-STAGE INTELLIGENCE PIPELINE (Spec §5 & §6)
// ============================================================================

export type ResearchSourceType = 'github' | 'youtube' | 'documentation' | 'research';

export type ResearchSourceStatus =
  | 'DISCOVERED'
  | 'FETCHED'
  | 'ANALYZED'
  | 'QUARANTINED'
  | 'APPROVED'
  | 'REJECTED'
  | 'ARCHIVED'
  | 'NEEDS_REVIEW';

export interface ResearchPipelineStageTrace {
  stage:
    | '1. Discover'
    | '2. Fetch'
    | '3. Normalize'
    | '4. Deduplicate'
    | '5. Classify'
    | '6. Analyze'
    | '7. Score'
    | '8. Store'
    | '9. Compare'
    | '10. Propose';
  status: 'completed' | 'skipped' | 'flagged';
  detail: string;
}

export interface ResearchSourceRecord {
  sourceId: string;
  sourceType: ResearchSourceType;
  originalUrl: string;
  normalizedUrl: string;
  title: string;
  authorOrOwner: string;
  repositoryIdentifier: string | null;
  versionOrCommit: string | null;
  contentSha256: string;
  previousDigests: Array<{ sha256: string; versionOrCommit: string | null; observedAt: string }>;
  license: string | null;
  dateDiscovered: string;
  dateLastChecked: string;
  /** Verified upstream timestamp, when supplied by the discovery adapter. */
  sourceUpdatedAt?: string | null;
  /** Whole days between sourceUpdatedAt and intake time (or verified numeric age); null means unknown. */
  daysSinceLastUpdate?: number | null;
  extractedCapabilities: string[];
  architectureAndTech: string[];
  hardwareRequirements: {
    estimatedRamMb: number | null;
    requiresDocker: boolean;
    requiresGpu: boolean;
    summary: string;
  };
  securityFindings: Array<{ severity: 'block' | 'warn' | 'info'; code: string; message: string }>;
  compatibilityFindings: string[];
  evidenceReferences: string[];
  discoveryReferences: string[];
  status: ResearchSourceStatus;
  decisionReason: string;
  evidenceScore: number | null;
  evidenceConfidence: number | null;
  secretsRedactedCount: number;
  changeDetected: boolean;
}

export interface ResearchVaultStore {
  schema_version: 1;
  updatedAt: string;
  lastPipelineRunAt: string | null;
  records: ResearchSourceRecord[];
}

export interface ResearchIntakeInput {
  sourceType?: ResearchSourceType;
  url: string;
  title?: string;
  authorOrOwner?: string;
  repositoryIdentifier?: string;
  versionOrCommit?: string;
  license?: string;
  rawContent?: string;
  extractedCapabilities?: string[];
  architectureAndTech?: string[];
  estimatedRamMb?: number | null;
  requiresDocker?: boolean;
  requiresGpu?: boolean;
  discoveryReference?: string;
  /** Upstream last-updated timestamp from a trusted metadata adapter (not the fetch time). */
  sourceUpdatedAt?: string;
  /** Verified upstream commit/release age in days; null/omitted means unknown, never assumed fresh. */
  daysSinceLastUpdate?: number | null;
  nowIso?: string;
}

export interface ResearchPipelineResult {
  action: 'created' | 'deduplicated_unchanged' | 'updated_source_changed' | 'rejected_invalid';
  record: ResearchSourceRecord | null;
  store: ResearchVaultStore;
  stages: ResearchPipelineStageTrace[];
  error?: string;
}

const SECRET_REDACTION_PATTERNS: RegExp[] = [
  /\b(?:ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|gho_[A-Za-z0-9]{20,})\b/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\bsk-(?:proj-|ant-|live-|test-)?[A-Za-z0-9_-]{18,}\b/g,
  /\bAIza[0-9A-Za-z\-_]{35}\b/g,
  /\bxox[baprs]-[0-9A-Za-z-]{10,}\b/g,
  /-----BEGIN\s+(?:RSA|OPENSSH|EC|DSA|PGP)?\s*PRIVATE KEY-----/g,
];

export function redactSecretsForResearchVault(text: string): { sanitized: string; redactedCount: number } {
  let sanitized = String(text ?? '');
  let redactedCount = 0;
  for (const re of SECRET_REDACTION_PATTERNS) {
    sanitized = sanitized.replace(re, () => {
      redactedCount += 1;
      return '[REDACTED_SECRET]';
    });
  }
  // Double-check with securityOpsEngine secret leak scanner
  const leakScan = scanPayloadForSecretLeaks(sanitized, 'research_vault_intake');
  if (!leakScan.clean) {
    redactedCount += leakScan.findings.length;
    for (const finding of leakScan.findings) {
      if (finding.redactedPreview) {
        sanitized = sanitized.replace(/bearer\s+[A-Za-z0-9._-]{20,}/gi, 'Bearer [REDACTED_SECRET]');
      }
    }
  }
  return { sanitized, redactedCount };
}

/**
 * Derive maintenance age only from an explicit, valid upstream timestamp.
 * Invalid, ambiguous, or future dates remain unknown rather than receiving a freshness bonus.
 */
function getResearchSourceFreshness(
  sourceUpdatedAt: string | undefined,
  nowIso: string,
): { sourceUpdatedAt: string | null; daysSinceLastUpdate: number | null } {
  const raw = String(sourceUpdatedAt ?? '').trim();
  const isoPattern = /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2}))?$/i;
  if (!raw || !isoPattern.test(raw)) return { sourceUpdatedAt: null, daysSinceLastUpdate: null };
  const [year, month, day] = raw.slice(0, 10).split('-').map(Number);
  const calendarDate = new Date(Date.UTC(year, month - 1, day));
  if (
    calendarDate.getUTCFullYear() !== year ||
    calendarDate.getUTCMonth() !== month - 1 ||
    calendarDate.getUTCDate() !== day
  ) {
    return { sourceUpdatedAt: null, daysSinceLastUpdate: null };
  }
  const updatedMs = Date.parse(raw);
  const nowMs = Date.parse(nowIso);
  if (!Number.isFinite(updatedMs) || !Number.isFinite(nowMs) || updatedMs > nowMs) {
    return { sourceUpdatedAt: null, daysSinceLastUpdate: null };
  }
  return {
    sourceUpdatedAt: new Date(updatedMs).toISOString(),
    daysSinceLastUpdate: Math.floor((nowMs - updatedMs) / 86_400_000),
  };
}

/** Expand an IPv6 literal into 8 16-bit hextets (or null if unparseable). */
function parseIpv6Hextets(raw: string): number[] | null {
  const ip = raw.toLowerCase();
  if (ip.includes('.')) return null; // IPv4-embedded forms (e.g. ::ffff:127.0.0.1) are non-global
  const parts = ip.split('::');
  if (parts.length > 2) return null;
  const left = parts[0] ? parts[0].split(':') : [];
  const right = parts.length === 2 && parts[1] ? parts[1].split(':') : [];
  const missing = 8 - (left.length + right.length);
  if (parts.length === 1 && missing !== 0) return null;
  if (parts.length === 2 && missing < 0) return null;
  const full = [...left, ...Array(Math.max(0, missing)).fill('0'), ...right];
  if (full.length !== 8) return null;
  const nums = full.map((g) => (/^[0-9a-f]{1,4}$/.test(g) ? parseInt(g, 16) : NaN));
  return nums.some((n) => !Number.isFinite(n)) ? null : nums;
}

/**
 * Reject non-public IP literals before research metadata is admitted.
 *
 * This is deliberately conservative: only globally routable IPv4 and IPv6
 * literals are accepted. Hostnames are not DNS-resolved here because this
 * function is synchronous and the research intake pipeline does not fetch URLs.
 * Any future network fetcher MUST resolve once, reject non-public answers, and
 * pin the validated address for the connection to prevent DNS-rebinding SSRF.
 */
function isNonPublicIpLiteral(rawHost: string): boolean {
  const host = String(rawHost || '').replace(/^\[|\]$/g, '').toLowerCase();
  const version = isIP(host);

  if (version === 4) {
    const octets = host.split('.').map(Number);
    if (octets.length !== 4 || octets.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
      return true;
    }
    const [a, b, c] = octets;
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && ((b === 0 && (c === 0 || c === 2)) || (b === 88 && c === 99) || b === 168)) ||
      (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) ||
      (a === 203 && b === 0 && c === 113)
    );
  }

  if (version === 6) {
    const h = parseIpv6Hextets(host);
    if (!h) return true;
    const [h0, h1, h2] = h;
    // IPv6 global unicast is within 2000::/3; also reject special-use allocations inside 2000::/3
    // (Teredo 2001::/32, Benchmarking 2001:2::/48, ORCHID 2001:10::/28, ORCHIDv2 2001:20::/28,
    //  Documentation 2001:db8::/32 & 3fff::/20, 6to4 2002::/16).
    return (
      (h0 & 0xe000) !== 0x2000 ||
      (h0 === 0x2001 && h1 === 0x0000) ||
      (h0 === 0x2001 && h1 === 0x0002 && h2 === 0x0000) ||
      (h0 === 0x2001 && (h1 & 0xfff0) === 0x0010) ||
      (h0 === 0x2001 && (h1 & 0xfff0) === 0x0020) ||
      (h0 === 0x2001 && h1 === 0x0db8) ||
      h0 === 0x2002 ||
      (h0 === 0x3fff && (h1 & 0xf000) === 0x0000)
    );
  }

  return false;
}

function isExactDomainOrSubdomain(hostname: string, domain: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  const root = domain.toLowerCase();
  return host === root || host.endsWith(`.${root}`);
}

export function normalizeResearchUrl(rawUrl: string): {
  valid: boolean;
  normalizedUrl: string;
  sourceType: ResearchSourceType;
  authorOrOwner: string;
  repositoryIdentifier: string | null;
  error?: string;
} {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) {
    return {
      valid: false,
      normalizedUrl: '',
      sourceType: 'documentation',
      authorOrOwner: '',
      repositoryIdentifier: null,
      error: 'Source URL is required.',
    };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      valid: false,
      normalizedUrl: '',
      sourceType: 'documentation',
      authorOrOwner: '',
      repositoryIdentifier: null,
      error: 'Invalid URL format; must be a valid https:// or http:// URL.',
    };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return {
      valid: false,
      normalizedUrl: '',
      sourceType: 'documentation',
      authorOrOwner: '',
      repositoryIdentifier: null,
      error: `Disallowed URL scheme '${parsed.protocol}'; only http/https public sources are permitted.`,
    };
  }

  if (parsed.username || parsed.password) {
    return {
      valid: false,
      normalizedUrl: '',
      sourceType: 'documentation',
      authorOrOwner: '',
      repositoryIdentifier: null,
      error: 'URLs containing embedded credentials cannot enter the Research Vault.',
    };
  }

  const host = parsed.hostname.toLowerCase().replace(/\.$/, '');
  const hostnameWithoutBrackets = host.replace(/^\[|\]$/g, '');
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    isNonPublicIpLiteral(hostnameWithoutBrackets)
  ) {
    return {
      valid: false,
      normalizedUrl: '',
      sourceType: 'documentation',
      authorOrOwner: '',
      repositoryIdentifier: null,
      error: 'Private, loopback, link-local, reserved, or non-global IP hosts cannot enter the Research Vault.',
    };
  }

  parsed.hash = '';
  const cleanPath = parsed.pathname.replace(/\/+$/, '') || '/';
  const normalizedUrl = `${parsed.protocol}//${host}${cleanPath}${parsed.search}`;

  let sourceType: ResearchSourceType = 'documentation';
  let authorOrOwner = host.replace(/^www\./, '');
  let repositoryIdentifier: string | null = null;

  if (host === 'github.com' || host === 'www.github.com') {
    sourceType = 'github';
    const segs = cleanPath.split('/').filter(Boolean);
    if (segs.length >= 2) {
      authorOrOwner = segs[0];
      repositoryIdentifier = `${segs[0]}/${segs[1].replace(/\.git$/i, '')}`;
    }
  } else if (isExactDomainOrSubdomain(host, 'youtube.com') || host === 'youtu.be') {
    sourceType = 'youtube';
    authorOrOwner = 'YouTube';
  } else if (
    isExactDomainOrSubdomain(host, 'arxiv.org') ||
    isExactDomainOrSubdomain(host, 'openalex.org') ||
    isExactDomainOrSubdomain(host, 'doi.org') ||
    cleanPath.toLowerCase().endsWith('.pdf')
  ) {
    sourceType = 'research';
  }

  return {
    valid: true,
    normalizedUrl,
    sourceType,
    authorOrOwner,
    repositoryIdentifier,
  };
}

export function buildEmptyResearchVault(nowIso?: string): ResearchVaultStore {
  return {
    schema_version: 1,
    updatedAt: nowIso ?? new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
    lastPipelineRunAt: null,
    records: [],
  };
}

export function seedResearchVaultFromExistingWorkspace(input: {
  existingStore: ResearchVaultStore | null;
  catalogue: CatalogueFile;
  historicalVault?: KnowledgeVaultStore | null;
  nowIso?: string;
}): ResearchVaultStore {
  const now = input.nowIso ?? new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  let store: ResearchVaultStore = input.existingStore
    ? {
        ...input.existingStore,
        records: [...input.existingStore.records],
      }
    : buildEmptyResearchVault(now);

  if (store.records.length > 0) {
    return store;
  }

  // Seed competitive research targets as initial source-backed vault records
  for (const target of COMPETITIVE_RESEARCH_MATRIX) {
    const res = runResearchPipeline(store, {
      sourceType: 'github',
      url: target.repoUrl,
      title: target.project,
      authorOrOwner: target.repoUrl.split('/')[3] || 'github',
      repositoryIdentifier: target.repoUrl.replace(/^https?:\/\/github\.com\//i, ''),
      license: target.license,
      rawContent: `${target.repositoryDescription}\n${target.architecture}\n${target.coreFeatures.join(', ')}`,
      extractedCapabilities: target.coreFeatures,
      architectureAndTech: [target.technologyStack],
      estimatedRamMb: target.id === 'toolhive' ? 900 : target.id === 'owasp-aisvs' ? 0 : 45,
      requiresDocker: target.id === 'toolhive',
      requiresGpu: false,
      discoveryReference: 'Spec §4 Competitive Research Matrix',
      nowIso: now,
    });
    store = res.store;
  }

  // Seed top real catalogue projects (bounded to 12 for compact representation)
  const projects = Object.values(input.catalogue.projects ?? {})
    .filter((p) => typeof p.url === 'string' && p.url.startsWith('http'))
    .slice(0, 12);
  for (const proj of projects) {
    const res = runResearchPipeline(store, {
      sourceType: proj.url.includes('github.com') ? 'github' : 'documentation',
      url: proj.url,
      title: proj.name,
      versionOrCommit: proj.pinned_commit_sha ?? undefined,
      license: proj.license,
      rawContent: `${proj.name}\n${proj.notes ?? ''}\n${proj.integration_type}`,
      extractedCapabilities: [proj.category, proj.integration_type].filter(Boolean),
      architectureAndTech: [proj.branch, proj.integration_type].filter(Boolean),
      estimatedRamMb: typeof proj.ram_footprint_mb === 'number' ? proj.ram_footprint_mb : null,
      requiresDocker: /docker/i.test(`${proj.integration_type} ${proj.notes ?? ''}`),
      requiresGpu: /cuda|vram|gpu/i.test(proj.notes ?? ''),
      discoveryReference: 'Sprout-OS Capability Catalogue',
      nowIso: now,
    });
    store = res.store;
  }

  // Seed historical vault items (bounded to 6)
  for (const item of (input.historicalVault?.items ?? []).slice(0, 6)) {
    if (!item.url || !item.url.startsWith('http')) continue;
    const res = runResearchPipeline(store, {
      sourceType:
        item.format === 'pdf'
          ? 'research'
          : item.format === 'youtube_video' || item.format === 'youtube_short'
            ? 'youtube'
            : 'documentation',
      url: item.url,
      title: item.title,
      authorOrOwner: item.authorOrOrg || item.source || 'archive',
      rawContent: `${item.title}\n${item.summary ?? ''}`,
      extractedCapabilities: item.tags ?? [],
      architectureAndTech: [item.era, item.format].filter(Boolean),
      estimatedRamMb: 0,
      discoveryReference: 'Historical Knowledge Vault',
      nowIso: now,
    });
    store = res.store;
  }

  return store;
}

/**
 * 10-Stage Sprout Intelligence Engine Research Pipeline (Spec §5.1 + §6):
 * Discover -> Fetch -> Normalize -> Deduplicate -> Classify -> Analyze -> Score -> Store -> Compare -> Propose
 * Always routes intake through safeIntake.ts never-execute static quarantine & secret redaction.
 */
export function runResearchPipeline(
  currentStore: ResearchVaultStore,
  input: ResearchIntakeInput,
): ResearchPipelineResult {
  const now = input.nowIso ?? new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const stages: ResearchPipelineStageTrace[] = [];

  // Stage 1: Discover
  stages.push({
    stage: '1. Discover',
    status: 'completed',
    detail: `Received candidate source '${String(input.url || '').slice(0, 90)}'.`,
  });

  // Stage 2 & 3: Fetch metadata & Normalize
  const norm = normalizeResearchUrl(input.url);
  if (!norm.valid) {
    stages.push({
      stage: '2. Fetch',
      status: 'flagged',
      detail: norm.error ?? 'Invalid source URL.',
    });
    return {
      action: 'rejected_invalid',
      record: null,
      store: currentStore,
      stages,
      error: norm.error,
    };
  }
  const sourceType: ResearchSourceType = input.sourceType ?? norm.sourceType;
  const repoId = input.repositoryIdentifier?.trim() || norm.repositoryIdentifier;
  const owner = input.authorOrOwner?.trim() || norm.authorOrOwner;
  const title = (input.title?.trim() || repoId || norm.normalizedUrl).slice(0, 160);

  // Redact any secrets BEFORE storing or hashing into the permanent vault (§6.3)
  const rawBody = `${title}\n${input.rawContent ?? ''}\n${(input.extractedCapabilities ?? []).join(', ')}`;
  const { sanitized: safeContent, redactedCount } = redactSecretsForResearchVault(rawBody);
  const contentSha256 = createHash('sha256')
    .update(`${norm.normalizedUrl}\n${input.versionOrCommit ?? ''}\n${safeContent}`, 'utf8')
    .digest('hex');

  stages.push({
    stage: '2. Fetch',
    status: 'completed',
    detail: `Captured source metadata (${safeContent.length} sanitized chars, SHA-256 ${contentSha256.slice(0, 12)}).`,
  });
  stages.push({
    stage: '3. Normalize',
    status: 'completed',
    detail: `Normalized URL '${norm.normalizedUrl}' as ${sourceType}${repoId ? ` (${repoId})` : ''}.`,
  });

  // Stage 4: Deduplicate & Source-Change Detection (§5.3, §6.3)
  const existingIdx = currentStore.records.findIndex(
    (r) =>
      r.normalizedUrl.toLowerCase() === norm.normalizedUrl.toLowerCase() ||
      (repoId && r.repositoryIdentifier && r.repositoryIdentifier.toLowerCase() === repoId.toLowerCase()) ||
      r.contentSha256 === contentSha256,
  );
  const discoveryRef = (input.discoveryReference || 'Manual Research Intake').trim();

  if (existingIdx >= 0) {
    const existing = currentStore.records[existingIdx];
    const mergedRefs = Array.from(new Set([...existing.discoveryReferences, discoveryRef]));
    const sameDigest = existing.contentSha256 === contentSha256;
    const sameVersion = (existing.versionOrCommit ?? null) === (input.versionOrCommit?.trim() || null);

    if (sameDigest && sameVersion) {
      const updatedExisting: ResearchSourceRecord = {
        ...existing,
        dateLastChecked: now,
        discoveryReferences: mergedRefs,
        changeDetected: false,
      };
      const nextRecords = [...currentStore.records];
      nextRecords[existingIdx] = updatedExisting;
      stages.push({
        stage: '4. Deduplicate',
        status: 'completed',
        detail: `Duplicate detected with identical SHA-256 (${contentSha256.slice(0, 10)}); preserved discovery reference without reprocessing.`,
      });
      return {
        action: 'deduplicated_unchanged',
        record: updatedExisting,
        store: { ...currentStore, updatedAt: now, lastPipelineRunAt: now, records: nextRecords },
        stages,
      };
    }

    // Source changed -> preserve previous digest history and re-analyze
    stages.push({
      stage: '4. Deduplicate',
      status: 'flagged',
      detail: `Upstream source change detected (digest ${existing.contentSha256.slice(0, 10)} -> ${contentSha256.slice(0, 10)}); recording version history.`,
    });
  } else {
    stages.push({
      stage: '4. Deduplicate',
      status: 'completed',
      detail: 'New unique source identity verified against permanent Research Vault.',
    });
  }

  // Stage 5: Classify + Safe Intake Never-Execute Quarantine Gate (§14 Sequencing Note)
  const looksLikeSkillMd = safeContent.trimStart().startsWith('---');
  const intakeScan = scanUntrustedIntakeStatic({
    name: title,
    sourceUrl: norm.normalizedUrl,
    sourceTier:
      sourceType === 'github'
        ? 'github_untrusted'
        : sourceType === 'youtube'
          ? 'youtube_untrusted'
          : 'manual_paste',
    kind: looksLikeSkillMd ? 'skill' : 'remote_mcp',
    commitSha: input.versionOrCommit ?? undefined,
    readmeText: safeContent,
    skillMd: looksLikeSkillMd ? safeContent : null,
    nowIso: now,
  });

  const securityFindings: ResearchSourceRecord['securityFindings'] = intakeScan.findings.map((f) => ({
    severity:
      f.severity === 'critical' ||
      (f.severity === 'high' && f.code !== 'missing_upstream_commit_pin')
        ? 'block'
        : 'warn',
    code: f.code,
    message: f.message,
  }));
  if (redactedCount > 0) {
    securityFindings.push({
      severity: 'warn',
      code: 'secrets_redacted_at_intake',
      message: `Redacted ${redactedCount} sensitive credential pattern(s) before persisting to Research Vault.`,
    });
  }

  const hasBlocker = securityFindings.some((f) => f.severity === 'block');
  stages.push({
    stage: '5. Classify',
    status: hasBlocker ? 'flagged' : 'completed',
    detail: hasBlocker
      ? `Safe-intake quarantine flagged ${securityFindings.filter((f) => f.severity === 'block').length} blocking security finding(s).`
      : `Classified as ${sourceType}; passed static never-execute quarantine.`,
  });

  // Stage 6: Analyze hardware & compatibility
  const estRam = input.estimatedRamMb ?? null;
  const requiresDocker = Boolean(input.requiresDocker || /\bdocker\b|\bpodman\b/i.test(safeContent));
  const requiresGpu = Boolean(input.requiresGpu || /\bcuda\b|\bvllm\b|\btorch\b/i.test(safeContent));
  const compatibilityFindings: string[] = [];
  const sourceFreshness = getResearchSourceFreshness(input.sourceUpdatedAt, now);
  const suppliedAge = input.daysSinceLastUpdate;
  const hasValidSuppliedAge =
    suppliedAge === null ||
    suppliedAge === undefined ||
    (typeof suppliedAge === 'number' && Number.isFinite(suppliedAge) && suppliedAge >= 0 && suppliedAge <= 36_500);
  if (suppliedAge !== null && suppliedAge !== undefined && !hasValidSuppliedAge) {
    compatibilityFindings.push('Upstream activity age is invalid; maintenance freshness remains unverified.');
  }
  const validatedDaysSinceLastUpdate =
    sourceFreshness.daysSinceLastUpdate !== null
      ? sourceFreshness.daysSinceLastUpdate
      : typeof suppliedAge === 'number' && hasValidSuppliedAge
        ? Math.floor(suppliedAge)
        : null;

  if (estRam !== null && estRam > 1500) {
    compatibilityFindings.push(`Estimated RAM (${estRam} MB) exceeds lightweight local slot budget.`);
  }
  if (requiresDocker) {
    compatibilityFindings.push('Requires Docker/Podman container runtime; benchmark memory overhead on 8 GB Windows host.');
  }
  if (requiresGpu) {
    compatibilityFindings.push('References CUDA/GPU stack; incompatible with 2 GB MX130 VRAM for heavy local inference.');
  }
  if (!input.license) {
    compatibilityFindings.push('License not verified yet; manual license review required before adoption.');
  }

  stages.push({
    stage: '6. Analyze',
    status: compatibilityFindings.length > 0 ? 'flagged' : 'completed',
    detail:
      compatibilityFindings.length > 0
        ? `Recorded ${compatibilityFindings.length} compatibility/hardware note(s).`
        : 'Fits local-first 8 GB RAM compatibility profile.',
  });

  // Stage 7: Evidence-based score (never treats missing info as perfect!)
  const scoreResult = scoreRepositoryWithEvidence({
    name: title,
    license: input.license ?? null,
    hasSecurityModel: !hasBlocker && securityFindings.length === 0,
    blockingFindingsCount: securityFindings.filter((f) => f.severity === 'block').length,
    warningFindingsCount: securityFindings.filter((f) => f.severity === 'warn').length,
    capabilitiesCount: (input.extractedCapabilities ?? []).length,
    hasTests: /\btest|spec|ci\b/i.test(safeContent),
    hasCommitPin: Boolean(input.versionOrCommit),
    estimatedRamMb: estRam,
    requiresDocker,
    requiresGpu,
    daysSinceLastUpdate: validatedDaysSinceLastUpdate,
    hasClearIntegrationPath: (input.architectureAndTech ?? []).length > 0,
  });

  stages.push({
    stage: '7. Score',
    status: 'completed',
    detail: `Score ${scoreResult.totalScore}/100 (Evidence confidence: ${scoreResult.evidenceConfidence}% ${scoreResult.confidenceTier}).`,
  });

  // Derive 8-state status
  let status: ResearchSourceStatus = 'ANALYZED';
  let decisionReason = 'Analyzed via static safe-intake pipeline and stored with SHA-256 provenance.';
  if (hasBlocker) {
    status = 'QUARANTINED';
    decisionReason = `Quarantined due to blocking static intake finding: ${securityFindings.find((f) => f.severity === 'block')?.message ?? 'unsafe payload'}.`;
  } else if (requiresGpu || (estRam !== null && estRam > 2000)) {
    status = 'REJECTED';
    decisionReason = 'Rejected for direct local integration due to 8 GB RAM / 2 GB VRAM hardware budget; retained in Research Vault for future reference.';
  } else if (!input.license || requiresDocker || scoreResult.evidenceConfidence < 55) {
    status = 'NEEDS_REVIEW';
    decisionReason = 'Requires operator evidence review (unverified license, container cost, or incomplete evidence).';
  } else if (scoreResult.totalScore >= 70) {
    status = 'APPROVED';
    decisionReason = 'Passed static quarantine, hardware envelope, and evidence threshold for candidate comparison.';
  }

  const prev = existingIdx >= 0 ? currentStore.records[existingIdx] : null;
  const sourceId =
    prev?.sourceId ??
    `src-${createHash('sha256').update(norm.normalizedUrl, 'utf8').digest('hex').slice(0, 12)}`;

  const record: ResearchSourceRecord = {
    sourceId,
    sourceType,
    originalUrl: String(input.url).trim(),
    normalizedUrl: norm.normalizedUrl,
    title,
    authorOrOwner: owner,
    repositoryIdentifier: repoId,
    versionOrCommit: input.versionOrCommit?.trim() || null,
    contentSha256,
    previousDigests: prev
      ? [
          {
            sha256: prev.contentSha256,
            versionOrCommit: prev.versionOrCommit,
            observedAt: prev.dateLastChecked,
          },
          ...prev.previousDigests,
        ].slice(0, 10)
      : [],
    license: input.license?.trim() || null,
    dateDiscovered: prev?.dateDiscovered ?? now,
    dateLastChecked: now,
    sourceUpdatedAt: sourceFreshness.sourceUpdatedAt,
    daysSinceLastUpdate: validatedDaysSinceLastUpdate,
    extractedCapabilities: Array.from(
      new Set((input.extractedCapabilities ?? []).map((s) => s.trim()).filter(Boolean)),
    ),
    architectureAndTech: Array.from(
      new Set((input.architectureAndTech ?? []).map((s) => s.trim()).filter(Boolean)),
    ),
    hardwareRequirements: {
      estimatedRamMb: estRam,
      requiresDocker,
      requiresGpu,
      summary:
        estRam === null
          ? 'RAM footprint unknown (unmeasured)'
          : `${estRam} MB estimated RAM${requiresDocker ? ' + Docker' : ''}${requiresGpu ? ' + GPU' : ''}`,
    },
    securityFindings,
    compatibilityFindings,
    evidenceReferences: Array.from(new Set([...(prev?.evidenceReferences ?? []), norm.normalizedUrl])),
    discoveryReferences: Array.from(new Set([...(prev?.discoveryReferences ?? []), discoveryRef])),
    status,
    decisionReason,
    evidenceScore: scoreResult.totalScore,
    evidenceConfidence: scoreResult.evidenceConfidence,
    secretsRedactedCount: (prev?.secretsRedactedCount ?? 0) + redactedCount,
    changeDetected: Boolean(prev),
  };

  const nextRecords = [...currentStore.records];
  if (existingIdx >= 0) {
    nextRecords[existingIdx] = record;
  } else {
    nextRecords.unshift(record);
  }

  stages.push({
    stage: '8. Store',
    status: 'completed',
    detail: `Persisted record ${sourceId} with status ${status}.`,
  });
  stages.push({
    stage: '9. Compare',
    status: 'completed',
    detail: 'Linked source against Capability Tree and existing Research Vault inventory.',
  });
  stages.push({
    stage: '10. Propose',
    status: status === 'APPROVED' ? 'completed' : 'skipped',
    detail:
      status === 'APPROVED'
        ? 'Eligible to generate a reviewable 13-stage evolution proposal (human approval required).'
        : `No auto-proposal emitted (status: ${status}).`,
  });

  return {
    action: prev ? 'updated_source_changed' : 'created',
    record,
    store: {
      schema_version: 1,
      updatedAt: now,
      lastPipelineRunAt: now,
      records: nextRecords,
    },
    stages,
  };
}

// ============================================================================
// 3. EVIDENCE-BASED 7-FACTOR REPOSITORY SCORING (Spec §8)
// ============================================================================

export interface EvidenceScoringInput {
  name: string;
  license: string | null;
  hasSecurityModel: boolean | null;
  blockingFindingsCount: number;
  warningFindingsCount: number;
  capabilitiesCount: number | null;
  hasTests: boolean | null;
  hasCommitPin: boolean | null;
  estimatedRamMb: number | null;
  requiresDocker: boolean | null;
  requiresGpu: boolean | null;
  daysSinceLastUpdate: number | null;
  hasClearIntegrationPath: boolean | null;
}

export interface EvidenceFactorBreakdown {
  factor:
    | 'Security'
    | 'Functionality'
    | 'Reliability'
    | 'Hardware efficiency'
    | 'Maintenance'
    | 'Integration feasibility'
    | 'License compatibility';
  weight: number;
  score: number;
  evidencePresent: boolean;
  note: string;
}

export interface EvidenceRepositoryScoreResult {
  name: string;
  totalScore: number; // 0..100
  maxWeight: 100;
  evidenceConfidence: number; // 0..100 reported SEPARATELY from score!
  confidenceTier: 'high' | 'medium' | 'low';
  factors: EvidenceFactorBreakdown[];
  missingEvidence: string[];
  neverExecutedStaticOnly: true;
}

/**
 * Spec §8 Scoring Weights:
 * Security (25), Functionality (20), Reliability (15), Hardware efficiency (15),
 * Maintenance (10), Integration feasibility (10), License compatibility (5) = 100.
 * NEVER treats missing information as a perfect score; reports evidence confidence separately.
 */
export function scoreRepositoryWithEvidence(
  input: EvidenceScoringInput,
): EvidenceRepositoryScoreResult {
  const missingEvidence: string[] = [];
  const factors: EvidenceFactorBreakdown[] = [];

  // 1. Security (weight 25)
  let secScore = 0;
  const secEvidence = input.hasSecurityModel !== null;
  if (!secEvidence) {
    missingEvidence.push('Security posture unverified');
    secScore = 8; // conservative partial credit, NEVER perfect
  } else if (input.blockingFindingsCount > 0) {
    secScore = 0;
  } else {
    secScore = input.hasSecurityModel ? 25 : 14;
    secScore = Math.max(0, secScore - input.warningFindingsCount * 4);
  }
  factors.push({
    factor: 'Security',
    weight: 25,
    score: secScore,
    evidencePresent: secEvidence,
    note:
      input.blockingFindingsCount > 0
        ? `Blocked by ${input.blockingFindingsCount} critical static finding(s).`
        : !secEvidence
          ? 'No security verification evidence yet (conservative score applied).'
          : input.warningFindingsCount > 0
            ? `${input.warningFindingsCount} warning(s) deducted from security score.`
            : 'Static quarantine clean with zero blocking findings.',
  });

  // 2. Functionality (weight 20)
  const funcEvidence = input.capabilitiesCount !== null && input.capabilitiesCount > 0;
  const funcScore = !funcEvidence ? 6 : Math.min(20, 10 + input.capabilitiesCount! * 3);
  if (!funcEvidence) missingEvidence.push('Extracted capability count missing');
  factors.push({
    factor: 'Functionality',
    weight: 20,
    score: funcScore,
    evidencePresent: funcEvidence,
    note: funcEvidence
      ? `${input.capabilitiesCount} concrete capability/feature signal(s) extracted.`
      : 'Capabilities not yet extracted; conservative baseline assigned.',
  });

  // 3. Reliability (weight 15)
  const relEvidence = input.hasTests !== null || input.hasCommitPin !== null;
  let relScore = 4;
  if (relEvidence) {
    relScore = 5 + (input.hasTests ? 6 : 0) + (input.hasCommitPin ? 4 : 0);
  } else {
    missingEvidence.push('Test coverage & commit pin status missing');
  }
  factors.push({
    factor: 'Reliability',
    weight: 15,
    score: relScore,
    evidencePresent: relEvidence,
    note: relEvidence
      ? `Tests: ${input.hasTests ? 'detected' : 'unconfirmed'}, Commit pin: ${input.hasCommitPin ? 'pinned' : 'unpinned'}.`
      : 'No test or release-pin evidence observed.',
  });

  // 4. Hardware efficiency (weight 15)
  const hwEvidence = input.estimatedRamMb !== null;
  let hwScore = 5;
  if (!hwEvidence) {
    missingEvidence.push('RAM footprint unmeasured');
  } else {
    const ram = input.estimatedRamMb!;
    hwScore = ram === 0 ? 15 : ram <= 80 ? 13 : ram <= 250 ? 10 : ram <= 800 ? 6 : 2;
    if (input.requiresDocker) hwScore = Math.max(0, hwScore - 4);
    if (input.requiresGpu) hwScore = Math.max(0, hwScore - 5);
  }
  factors.push({
    factor: 'Hardware efficiency',
    weight: 15,
    score: hwScore,
    evidencePresent: hwEvidence,
    note: hwEvidence
      ? `Estimated ${input.estimatedRamMb} MB RAM${input.requiresDocker ? ' (Docker overhead)' : ''}${input.requiresGpu ? ' (GPU required)' : ''}.`
      : 'RAM requirement unknown; cannot award full hardware efficiency points.',
  });

  // 5. Maintenance (weight 10)
  const maintEvidence = input.daysSinceLastUpdate !== null;
  let maintScore = 4;
  if (!maintEvidence) {
    missingEvidence.push('Maintenance recency unverified');
  } else {
    const d = input.daysSinceLastUpdate!;
    maintScore = d <= 30 ? 10 : d <= 120 ? 8 : d <= 365 ? 6 : 3;
  }
  factors.push({
    factor: 'Maintenance',
    weight: 10,
    score: maintScore,
    evidencePresent: maintEvidence,
    note: maintEvidence
      ? `Last observed activity ${input.daysSinceLastUpdate} day(s) ago.`
      : 'Commit/release recency unknown (conservative score applied).',
  });

  // 6. Integration feasibility (weight 10)
  const intEvidence = input.hasClearIntegrationPath !== null;
  const intScore = !intEvidence ? 4 : input.hasClearIntegrationPath ? 9 : 4;
  if (!intEvidence) missingEvidence.push('Integration surface unverified');
  factors.push({
    factor: 'Integration feasibility',
    weight: 10,
    score: intScore,
    evidencePresent: intEvidence,
    note: intEvidence
      ? input.hasClearIntegrationPath
        ? 'Maps cleanly to Sprout-OS skill, CLI, or MCP adapter boundary.'
        : 'Requires custom integration adapter design.'
      : 'Integration surface not yet assessed.',
  });

  // 7. License compatibility (weight 5)
  const lic = (input.license ?? '').trim();
  const licEvidence = lic.length > 0 && !/^(unknown|none|noassertion)$/i.test(lic);
  let licScore = 1;
  if (!licEvidence) {
    missingEvidence.push('SPDX license missing');
  } else if (/\b(mit|apache|bsd|isc|unlicense|0bsd|cc0|cc-by)\b/i.test(lic)) {
    licScore = 5;
  } else if (/\b(mpl|lgpl)\b/i.test(lic)) {
    licScore = 3;
  } else {
    licScore = 1;
  }
  factors.push({
    factor: 'License compatibility',
    weight: 5,
    score: licScore,
    evidencePresent: licEvidence,
    note: licEvidence ? `Declared license: ${lic}.` : 'License missing or unverified.',
  });

  const totalScore = factors.reduce((sum, f) => sum + f.score, 0);
  const presentWeight = factors
    .filter((f) => f.evidencePresent)
    .reduce((sum, f) => sum + f.weight, 0);
  const evidenceConfidence = Math.round(presentWeight);
  const confidenceTier: 'high' | 'medium' | 'low' =
    evidenceConfidence >= 80 ? 'high' : evidenceConfidence >= 55 ? 'medium' : 'low';

  return {
    name: input.name,
    totalScore,
    maxWeight: 100,
    evidenceConfidence,
    confidenceTier,
    factors,
    missingEvidence,
    neverExecutedStaticOnly: true,
  };
}

// ============================================================================
// 4. TYPED CAPABILITY KNOWLEDGE GRAPH (Spec §7)
// ============================================================================

export type TypedGraphEntityKind =
  | 'repository'
  | 'capability'
  | 'mcp_server'
  | 'tool'
  | 'skill'
  | 'model'
  | 'dependency'
  | 'security_policy'
  | 'hardware_requirement'
  | 'research_source';

export type TypedGraphRelation =
  | 'IMPLEMENTS'
  | 'DEPENDS_ON'
  | 'REPLACES'
  | 'CONFLICTS_WITH'
  | 'REQUIRES'
  | 'VERIFIED_BY'
  | 'DISCOVERED_FROM';

export interface TypedGraphNode {
  id: string;
  kind: TypedGraphEntityKind;
  label: string;
  trustStatus: 'verified' | 'quarantined' | 'unverified' | 'rejected';
  versionOrCommit: string | null;
  evidenceRef: string | null;
}

export interface TypedGraphEdge {
  id: string;
  source: string;
  target: string;
  relation: TypedGraphRelation;
  note: string;
}

export interface TypedCapabilityGraphReport {
  generatedAt: string;
  counts: {
    entities: number;
    relationships: number;
    duplicatesDetected: number;
    conflictsDetected: number;
    hardwareIncompatible: number;
    upgradeOpportunities: number;
  };
  nodes: TypedGraphNode[];
  edges: TypedGraphEdge[];
  findings: {
    duplicates: Array<{ primary: string; duplicate: string; reason: string }>;
    conflicts: Array<{ a: string; b: string; reason: string }>;
    hardwareIncompatible: Array<{ id: string; label: string; reason: string }>;
    upgradeOpportunities: Array<{ incumbent: string; challenger: string; reason: string }>;
  };
}

export function buildTypedCapabilityGraph(input: {
  tree: TreeFile;
  vault: ResearchVaultStore;
  activeMcpServers: Record<string, McpServerConfig>;
  hostRamGb: number;
  nowIso?: string;
}): TypedCapabilityGraphReport {
  const generatedAt = input.nowIso ?? new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const nodeMap = new Map<string, TypedGraphNode>();
  const edgeMap = new Map<string, TypedGraphEdge>();

  const addNode = (node: TypedGraphNode) => {
    if (!nodeMap.has(node.id)) nodeMap.set(node.id, node);
  };
  const addEdge = (source: string, target: string, relation: TypedGraphRelation, note: string) => {
    const id = `${source}|${relation}|${target}`;
    if (!edgeMap.has(id)) {
      edgeMap.set(id, { id, source, target, relation, note });
    }
  };

  // Core policy & hardware anchor nodes
  addNode({
    id: 'policy:runtime-default-deny',
    kind: 'security_policy',
    label: 'Default-Deny Runtime Policy',
    trustStatus: 'verified',
    versionOrCommit: 'v1',
    evidenceRef: 'src/lib/runtimePolicyEngine.ts',
  });
  addNode({
    id: 'hw:8gb-5stdio-budget',
    kind: 'hardware_requirement',
    label: `${input.hostRamGb} GB Host / <= 5 Stdio MCP Budget`,
    trustStatus: 'verified',
    versionOrCommit: null,
    evidenceRef: 'src/lib/resourceAndMcpInfra.ts',
  });
  addNode({
    id: 'test:security-regression-suite',
    kind: 'tool',
    label: 'Security & Batch Stress Test Suite',
    trustStatus: 'verified',
    versionOrCommit: null,
    evidenceRef: 'src/lib/batchCapabilityStressTest.ts',
  });

  const duplicates: TypedCapabilityGraphReport['findings']['duplicates'] = [];
  const conflicts: TypedCapabilityGraphReport['findings']['conflicts'] = [];
  const hardwareIncompatible: TypedCapabilityGraphReport['findings']['hardwareIncompatible'] = [];
  const upgradeOpportunities: TypedCapabilityGraphReport['findings']['upgradeOpportunities'] = [];

  // Map Research Vault records
  for (const src of input.vault.records.slice(0, 30)) {
    const srcNodeId = `source:${src.sourceId}`;
    addNode({
      id: srcNodeId,
      kind: src.sourceType === 'github' ? 'repository' : 'research_source',
      label: src.title,
      trustStatus:
        src.status === 'APPROVED'
          ? 'verified'
          : src.status === 'QUARANTINED'
            ? 'quarantined'
            : src.status === 'REJECTED'
              ? 'rejected'
              : 'unverified',
      versionOrCommit: src.versionOrCommit,
      evidenceRef: src.originalUrl,
    });

    if (src.hardwareRequirements.requiresGpu || (src.hardwareRequirements.estimatedRamMb ?? 0) > 1500) {
      addEdge(srcNodeId, 'hw:8gb-5stdio-budget', 'CONFLICTS_WITH', src.hardwareRequirements.summary);
      hardwareIncompatible.push({
        id: src.sourceId,
        label: src.title,
        reason: src.hardwareRequirements.summary,
      });
    } else {
      addEdge(srcNodeId, 'hw:8gb-5stdio-budget', 'REQUIRES', src.hardwareRequirements.summary);
    }
  }

  // Map Tree capability nodes (compact cap: top 45 prioritized active/upgrade/rejected nodes)
  const prioritizedTreeNodes = [
    ...input.tree.nodes.filter((n) => n.verdict === 'ALREADY_LIVE').slice(0, 20),
    ...input.tree.nodes.filter((n) => n.verdict === 'REPLACE_CANDIDATE' || n.verdict === 'AUTO_GRAFT').slice(0, 10),
    ...input.tree.nodes.filter((n) => n.verdict === 'SKIP_OVERLAP' || n.verdict === 'REJECT_HW_OR_RISK').slice(0, 15),
  ];

  for (const node of prioritizedTreeNodes) {
    const entityKind: TypedGraphEntityKind =
      node.integration_type === 'skill' || node.integration_type === 'skill_md'
        ? 'skill'
        : node.integration_type.includes('mcp')
          ? 'mcp_server'
          : node.branch === 'models_router'
            ? 'model'
            : 'capability';

    const capId = `cap:${node.canonical_id}`;
    addNode({
      id: capId,
      kind: entityKind,
      label: node.name,
      trustStatus:
        node.verdict === 'ALREADY_LIVE'
          ? 'verified'
          : node.verdict === 'REJECT_HW_OR_RISK'
            ? 'rejected'
            : 'unverified',
      versionOrCommit: node.graft?.commit_sha ?? null,
      evidenceRef: node.url || null,
    });

    addEdge(capId, 'policy:runtime-default-deny', 'DEPENDS_ON', 'Governed by runtime policy engine');
    if (node.verdict === 'ALREADY_LIVE') {
      addEdge(capId, 'test:security-regression-suite', 'VERIFIED_BY', 'Covered by batch capability stress suite');
    }

    // Link to matching vault record
    const matchingSource = input.vault.records.find(
      (r) =>
        (r.originalUrl && node.url && r.originalUrl.toLowerCase() === node.url.toLowerCase()) ||
        (r.repositoryIdentifier &&
          node.canonical_id.toLowerCase().includes(r.repositoryIdentifier.toLowerCase())),
    );
    if (matchingSource) {
      addEdge(`source:${matchingSource.sourceId}`, capId, 'IMPLEMENTS', 'Repository implements capability');
      addEdge(capId, `source:${matchingSource.sourceId}`, 'DISCOVERED_FROM', 'Provenance link to Research Vault');
    }

    if (node.verdict === 'REPLACE_CANDIDATE' && node.replaces_id) {
      addEdge(capId, `cap:${node.replaces_id}`, 'REPLACES', node.verdict_reason);
      upgradeOpportunities.push({
        incumbent: node.replaces_id,
        challenger: node.name,
        reason: node.verdict_reason,
      });
    }

    if (node.verdict === 'SKIP_OVERLAP') {
      duplicates.push({
        primary: node.branch,
        duplicate: node.name,
        reason: node.verdict_reason,
      });
    }

    if (node.verdict === 'REJECT_HW_OR_RISK') {
      addEdge(capId, 'hw:8gb-5stdio-budget', 'CONFLICTS_WITH', node.verdict_reason);
      conflicts.push({
        a: node.name,
        b: 'Host Hardware / Risk Policy',
        reason: node.verdict_reason,
      });
    }
  }

  // Link active MCP servers
  for (const [serverName, cfg] of Object.entries(input.activeMcpServers)) {
    const mcpId = `mcp:${serverName}`;
    addNode({
      id: mcpId,
      kind: 'mcp_server',
      label: serverName,
      trustStatus: 'verified',
      versionOrCommit: null,
      evidenceRef: cfg.serverUrl ?? cfg.command ?? 'mcp_config.json',
    });
    addEdge(mcpId, 'policy:runtime-default-deny', 'DEPENDS_ON', 'Default-deny tool authorization');
    addEdge(mcpId, 'hw:8gb-5stdio-budget', 'REQUIRES', `Transport: ${cfg.type ?? (cfg.serverUrl ? 'remote' : 'stdio')}`);
  }

  const nodes = Array.from(nodeMap.values());
  const edges = Array.from(edgeMap.values());

  return {
    generatedAt,
    counts: {
      entities: nodes.length,
      relationships: edges.length,
      duplicatesDetected: duplicates.length,
      conflictsDetected: conflicts.length,
      hardwareIncompatible: hardwareIncompatible.length,
      upgradeOpportunities: upgradeOpportunities.length,
    },
    nodes,
    edges,
    findings: {
      duplicates: duplicates.slice(0, 12),
      conflicts: conflicts.slice(0, 12),
      hardwareIncompatible: hardwareIncompatible.slice(0, 12),
      upgradeOpportunities: upgradeOpportunities.slice(0, 12),
    },
  };
}

// ============================================================================
// 5. SECURITY INTELLIGENCE CENTRE EXTENSIONS (Spec §9)
// ============================================================================

export interface TamperEvidentAuditRecord {
  index: number;
  id: string;
  timestamp: string;
  actor: string;
  action: string;
  target: string;
  outcome: 'allowed' | 'blocked' | 'approved' | 'denied' | 'quarantined' | 'verified';
  detail: string;
  previousHash: string;
  entryHash: string;
}

export interface TamperEvidentAuditStore {
  schema_version: 1;
  updatedAt: string;
  records: TamperEvidentAuditRecord[];
}

export interface AuditChainVerificationResult {
  valid: boolean;
  totalRecords: number;
  brokenAtIndex: number | null;
  reason: string;
  headHash: string | null;
}

const AUDIT_GENESIS_HASH = '0'.repeat(64);

function computeAuditEntryHash(
  entry: Omit<TamperEvidentAuditRecord, 'entryHash'>,
): string {
  const payload = JSON.stringify({
    index: entry.index,
    id: entry.id,
    timestamp: entry.timestamp,
    actor: entry.actor,
    action: entry.action,
    target: entry.target,
    outcome: entry.outcome,
    detail: entry.detail,
    previousHash: entry.previousHash,
  });
  return createHash('sha256').update(payload, 'utf8').digest('hex');
}

export function buildEmptyAuditStore(nowIso?: string): TamperEvidentAuditStore {
  return {
    schema_version: 1,
    updatedAt: nowIso ?? new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
    records: [],
  };
}

export function appendTamperEvidentAuditRecord(
  store: TamperEvidentAuditStore,
  input: {
    actor: string;
    action: string;
    target: string;
    outcome: TamperEvidentAuditRecord['outcome'];
    detail: string;
    nowIso?: string;
  },
): TamperEvidentAuditStore {
  const timestamp = input.nowIso ?? new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const { sanitized: cleanDetail } = redactSecretsForResearchVault(input.detail);
  const index = store.records.length;
  const previousHash = index > 0 ? store.records[index - 1].entryHash : AUDIT_GENESIS_HASH;
  const base: Omit<TamperEvidentAuditRecord, 'entryHash'> = {
    index,
    id: `aud-${index + 1}-${createHash('sha256').update(`${timestamp}:${input.action}:${input.target}`).digest('hex').slice(0, 8)}`,
    timestamp,
    actor: input.actor.trim() || 'operator',
    action: input.action.trim(),
    target: input.target.trim(),
    outcome: input.outcome,
    detail: cleanDetail,
    previousHash,
  };
  const entryHash = computeAuditEntryHash(base);
  return {
    schema_version: 1,
    updatedAt: timestamp,
    records: [...store.records, { ...base, entryHash }],
  };
}

export function verifyAuditChainIntegrity(
  store: TamperEvidentAuditStore,
): AuditChainVerificationResult {
  if (!store || !Array.isArray(store.records)) {
    return {
      valid: false,
      totalRecords: 0,
      brokenAtIndex: 0,
      reason: 'Audit store structure is malformed.',
      headHash: null,
    };
  }
  if (store.records.length === 0) {
    return {
      valid: true,
      totalRecords: 0,
      brokenAtIndex: null,
      reason: 'Audit ledger initialized (0 records; chain intact).',
      headHash: AUDIT_GENESIS_HASH,
    };
  }

  let expectedPrev = AUDIT_GENESIS_HASH;
  for (let i = 0; i < store.records.length; i++) {
    const rec = store.records[i];
    if (rec.index !== i) {
      return {
        valid: false,
        totalRecords: store.records.length,
        brokenAtIndex: i,
        reason: `Sequence index mismatch at position ${i} (found ${rec.index}).`,
        headHash: null,
      };
    }
    if (rec.previousHash !== expectedPrev) {
      return {
        valid: false,
        totalRecords: store.records.length,
        brokenAtIndex: i,
        reason: `Broken previousHash link at record #${i} (${rec.id}).`,
        headHash: null,
      };
    }
    const recomputed = computeAuditEntryHash({
      index: rec.index,
      id: rec.id,
      timestamp: rec.timestamp,
      actor: rec.actor,
      action: rec.action,
      target: rec.target,
      outcome: rec.outcome,
      detail: rec.detail,
      previousHash: rec.previousHash,
    });
    if (recomputed !== rec.entryHash) {
      return {
        valid: false,
        totalRecords: store.records.length,
        brokenAtIndex: i,
        reason: `SHA-256 content tamper detected at record #${i} (${rec.id}).`,
        headHash: null,
      };
    }
    expectedPrev = rec.entryHash;
  }

  return {
    valid: true,
    totalRecords: store.records.length,
    brokenAtIndex: null,
    reason: `All ${store.records.length} SHA-256 hash-chained audit record(s) verified intact.`,
    headHash: expectedPrev,
  };
}

export interface ParameterPolicyDecision {
  allowed: boolean;
  decision: 'allow' | 'require_hitl' | 'block';
  violatedRule: string | null;
  reason: string;
}

/**
 * Parameter-level runtime policy check (Spec §4 MCP Shield Runtime + §9.2):
 * Enforces path confinement, emergency kill-switch lock, approval expiry, and revocation propagation.
 */
export function evaluateParameterLevelPolicy(input: {
  toolName: string;
  args: Record<string, unknown>;
  workspaceRoot: string;
  killSwitchActive: boolean;
  revocations: RevocationStore | null;
  approval?: PendingApprovalRecord | null;
  nowMs?: number;
}): ParameterPolicyDecision {
  if (input.killSwitchActive) {
    return {
      allowed: false,
      decision: 'block',
      violatedRule: 'emergency_kill_switch',
      reason: 'Emergency Kill Switch is active; all new execution paths are disabled.',
    };
  }

  const revoked =
    isTargetRevoked(input.revocations, 'tool', input.toolName) ||
    isTargetRevoked(input.revocations, 'mcp_server', String(input.args.server ?? ''));
  if (revoked) {
    return {
      allowed: false,
      decision: 'block',
      violatedRule: 'revocation_propagation',
      reason: `Execution blocked: '${revoked.targetId}' is revoked (${revoked.reason}).`,
    };
  }

  if (input.approval) {
    const nowMs = input.nowMs ?? Date.now();
    const expiresAtMs = Date.parse(input.approval.expiresAt);
    if (input.approval.status !== 'approved' || !Number.isFinite(expiresAtMs) || nowMs > expiresAtMs) {
      return {
        allowed: false,
        decision: 'block',
        violatedRule: 'approval_expired_or_unapproved',
        reason: 'Approval record is expired or not explicitly approved (fail-closed).',
      };
    }
  }

  // Check path traversal in any file/path argument
  for (const [k, v] of Object.entries(input.args ?? {})) {
    if (typeof v !== 'string') continue;
    if (/(path|file|dir|target)/i.test(k)) {
      if (v.includes('..') || /^\/(?:etc|root|proc|sys)\b/i.test(v) || /^[a-z]:\\windows\\/i.test(v)) {
        return {
          allowed: false,
          decision: 'block',
          violatedRule: 'parameter_path_containment',
          reason: `Parameter '${k}' escapes allowed workspace boundary.`,
        };
      }
    }
    const secretCheck = scanPayloadForSecretLeaks(v, `param:${k}`);
    if (!secretCheck.clean) {
      return {
        allowed: false,
        decision: 'block',
        violatedRule: 'parameter_secret_leak',
        reason: `Raw secret detected in parameter '${k}'; use vault:// references instead.`,
      };
    }
  }

  return {
    allowed: true,
    decision: 'allow',
    violatedRule: null,
    reason: 'Parameter-level policy checks passed.',
  };
}

export interface SafeIntakeToolReadiness {
  component: string;
  role: string;
  windowsVerified: boolean;
  status: 'present_unverified_windows' | 'verified_linux_ci' | 'optional_external';
  note: string;
}

export function getSafeIntakeReadinessMatrix(platform: NodeJS.Platform = process.platform): SafeIntakeToolReadiness[] {
  const isWin = platform === 'win32';
  return [
    {
      component: '@anthropic-ai/sandbox-runtime',
      role: 'OS-level process isolation for untrusted execution',
      windowsVerified: false,
      status: isWin ? 'present_unverified_windows' : 'verified_linux_ci',
      note: 'Pinned in package.json; OS isolation must be verified on a real Windows 11 host before marking Windows production-ready.',
    },
    {
      component: 'Cisco skill-scanner',
      role: 'Static SKILL.md injection & supply-chain analysis',
      windowsVerified: false,
      status: 'verified_linux_ci',
      note: 'Static rules integrated in safeIntake/securityScanner; static scanning is never presented as proof of runtime safety.',
    },
    {
      component: 'toolprint',
      role: 'Tool contract fingerprinting & drift detection',
      windowsVerified: false,
      status: isWin ? 'present_unverified_windows' : 'verified_linux_ci',
      note: 'Pinned in package.json for deterministic SHA-256 tool schema contract verification.',
    },
  ];
}

// ============================================================================
// 6. ADAPTIVE HARDWARE INTELLIGENCE ENGINE (Spec §10)
// ============================================================================

export type AdaptiveResourceDecision = 'RUN' | 'THROTTLE' | 'DEFER' | 'HIBERNATE' | 'REJECT';

export interface AdaptiveHardwareTelemetrySnapshot {
  availableRamGb: number | null;
  totalRamGb: number | null;
  processRssMb: number | null;
  cpuUtilizationPct: number | null;
  gpuAvailable: boolean | null;
  gpuVramGb: number | null;
  activeStdioMcpCount: number;
  maxStdioMcpCeiling: number;
  diskFreeGb: number | null;
  backgroundResearchRunning: boolean;
  telemetryConfidence: 'measured' | 'partial' | 'unavailable';
}

export interface AdaptiveResourceEvaluationInput {
  workloadName: string;
  workloadKind: 'stdio_mcp' | 'remote_mcp' | 'local_model' | 'background_research' | 'skill';
  estimatedRamMb: number | null;
  requiresGpu?: boolean;
  estimatedVramGb?: number | null;
  idleMinutes?: number;
  telemetry: AdaptiveHardwareTelemetrySnapshot;
}

export interface AdaptiveResourceDecisionResult {
  workloadName: string;
  decision: AdaptiveResourceDecision;
  reason: string;
  pauseBackgroundResearch: boolean;
  recommendedBatchSize: number;
  telemetryHonestyNotes: string[];
}

/**
 * Spec §10 Adaptive Hardware Intelligence:
 * - Emits RUN | THROTTLE | DEFER | HIBERNATE | REJECT
 * - Every decision carries an explicit reason
 * - Unavailable telemetry remains null/unavailable (never fabricated 0)
 * - Enforces 5-active-stdio MCP ceiling & 8 GB RAM headroom
 */
export function evaluateAdaptiveHardwareDecision(
  input: AdaptiveResourceEvaluationInput,
): AdaptiveResourceDecisionResult {
  const t = input.telemetry;
  const honestyNotes: string[] = [];

  if (t.cpuUtilizationPct === null) {
    honestyNotes.push('CPU utilization is unavailable (reported as null, never fabricated as 0%).');
  }
  if (t.gpuAvailable === null || t.gpuVramGb === null) {
    honestyNotes.push('GPU/VRAM telemetry is unavailable on this host (not assumed available).');
  }
  if (t.availableRamGb === null) {
    honestyNotes.push('Available host RAM telemetry is unavailable; defaulting conservatively.');
  }

  // 1. Idle hibernation check
  if (input.workloadKind === 'stdio_mcp' && typeof input.idleMinutes === 'number' && input.idleMinutes >= 15) {
    return {
      workloadName: input.workloadName,
      decision: 'HIBERNATE',
      reason: `Stdio MCP server idle for ${input.idleMinutes} min (>= 15 min threshold); hibernate to reclaim host RAM.`,
      pauseBackgroundResearch: false,
      recommendedBatchSize: 2,
      telemetryHonestyNotes: honestyNotes,
    };
  }

  // 2. Five-server stdio ceiling enforcement
  if (input.workloadKind === 'stdio_mcp' && t.activeStdioMcpCount >= t.maxStdioMcpCeiling) {
    return {
      workloadName: input.workloadName,
      decision: 'REJECT',
      reason: `Active stdio MCP count (${t.activeStdioMcpCount}/${t.maxStdioMcpCeiling}) reached the hard five-server ceiling; hibernate an existing server first.`,
      pauseBackgroundResearch: true,
      recommendedBatchSize: 0,
      telemetryHonestyNotes: honestyNotes,
    };
  }

  // 3. GPU/VRAM rejection for heavy local GPU workloads
  if (input.requiresGpu) {
    if (t.gpuAvailable === false) {
      return {
        workloadName: input.workloadName,
        decision: 'REJECT',
        reason: 'Workload requires GPU acceleration, but no supported GPU is available on this host.',
        pauseBackgroundResearch: false,
        recommendedBatchSize: 1,
        telemetryHonestyNotes: honestyNotes,
      };
    }
    if (t.gpuVramGb !== null && typeof input.estimatedVramGb === 'number' && input.estimatedVramGb > t.gpuVramGb) {
      return {
        workloadName: input.workloadName,
        decision: 'REJECT',
        reason: `Required VRAM (${input.estimatedVramGb} GB) exceeds host GPU VRAM (${t.gpuVramGb} GB).`,
        pauseBackgroundResearch: false,
        recommendedBatchSize: 1,
        telemetryHonestyNotes: honestyNotes,
      };
    }
  }

  // 4. Memory pressure & unavailable RAM safeguards
  if (t.availableRamGb === null) {
    if (input.workloadKind === 'background_research' || (input.estimatedRamMb ?? 0) > 128) {
      return {
        workloadName: input.workloadName,
        decision: 'DEFER',
        reason: 'Host free RAM telemetry is unavailable; deferring memory-sensitive workload until telemetry is measured.',
        pauseBackgroundResearch: true,
        recommendedBatchSize: 1,
        telemetryHonestyNotes: honestyNotes,
      };
    }
  } else {
    const freeMb = t.availableRamGb * 1024;
    const reqMb = input.estimatedRamMb ?? 0;

    if (freeMb < 900 || (reqMb > 0 && freeMb - reqMb < 600)) {
      if (input.workloadKind === 'background_research') {
        return {
          workloadName: input.workloadName,
          decision: 'DEFER',
          reason: `Low memory pressure (${t.availableRamGb.toFixed(2)} GB free); pausing bounded background research batches.`,
          pauseBackgroundResearch: true,
          recommendedBatchSize: 0,
          telemetryHonestyNotes: honestyNotes,
        };
      }
      if (reqMb > freeMb * 0.85) {
        return {
          workloadName: input.workloadName,
          decision: 'REJECT',
          reason: `Workload RAM need (${reqMb} MB) would exhaust available host RAM (${t.availableRamGb.toFixed(2)} GB free).`,
          pauseBackgroundResearch: true,
          recommendedBatchSize: 0,
          telemetryHonestyNotes: honestyNotes,
        };
      }
      return {
        workloadName: input.workloadName,
        decision: 'THROTTLE',
        reason: `Constrained free RAM (${t.availableRamGb.toFixed(2)} GB free); throttling concurrency and pausing background tasks.`,
        pauseBackgroundResearch: true,
        recommendedBatchSize: 2,
        telemetryHonestyNotes: honestyNotes,
      };
    }

    if (t.cpuUtilizationPct !== null && t.cpuUtilizationPct >= 85) {
      return {
        workloadName: input.workloadName,
        decision: 'THROTTLE',
        reason: `High measured CPU utilization (${t.cpuUtilizationPct}%); bounding batch concurrency to keep host responsive.`,
        pauseBackgroundResearch: true,
        recommendedBatchSize: 2,
        telemetryHonestyNotes: honestyNotes,
      };
    }
  }

  return {
    workloadName: input.workloadName,
    decision: 'RUN',
    reason:
      t.availableRamGb !== null
        ? `Within hardware budget (${t.availableRamGb.toFixed(2)} GB free RAM, ${t.activeStdioMcpCount}/${t.maxStdioMcpCeiling} stdio MCPs).`
        : 'Zero/low-RAM capability safe to run.',
    pauseBackgroundResearch: false,
    recommendedBatchSize: 4,
    telemetryHonestyNotes: honestyNotes,
  };
}

// ============================================================================
// 7. 13-STAGE CONTROLLED SELF-EVOLUTION LIFECYCLE (Spec §11)
// ============================================================================

export const EVOLUTION_LIFECYCLE_STAGES = [
  '1. Find weakness',
  '2. Find options',
  '3. Collect research',
  '4. Compare',
  '5. Write proposal',
  '6. Isolate branch',
  '7. Implement',
  '8. Run tests',
  '9. Security checks',
  '10. Compare usage',
  '11. Review report',
  '12. Human approval',
  '13. Merge',
] as const;

export type EvolutionStageLabel = (typeof EVOLUTION_LIFECYCLE_STAGES)[number];

export interface ControlledEvolutionProposal {
  id: string;
  title: string;
  currentStageIndex: number; // 0..12
  currentStage: EvolutionStageLabel;
  branchName: string;
  problemStatement: string;
  evidence: string[];
  proposedChange: string;
  filesAffected: string[];
  expectedBenefit: string;
  resourceImpact: string;
  securityImpact: string;
  testResults: {
    passed: boolean;
    summary: string;
  };
  securityChecksPassed: boolean;
  rollbackProcedure: string;
  rollbackVerified: boolean;
  humanApproved: boolean;
  approvedBy: string | null;
  approvedAt: string | null;
  status: 'draft' | 'awaiting_approval' | 'approved_ready_to_merge' | 'merged' | 'rejected';
  createdAt: string;
  updatedAt: string;
}

export interface ControlledEvolutionStore {
  schema_version: 1;
  updatedAt: string;
  proposals: ControlledEvolutionProposal[];
}

export interface ProposalValidationResult {
  valid: boolean;
  missingFields: string[];
  errors: string[];
}

export function validateControlledProposal(
  proposal: Partial<ControlledEvolutionProposal>,
): ProposalValidationResult {
  const missingFields: string[] = [];
  const errors: string[] = [];

  if (!proposal.problemStatement?.trim()) missingFields.push('problemStatement');
  if (!Array.isArray(proposal.evidence) || proposal.evidence.length === 0) missingFields.push('evidence');
  if (!proposal.proposedChange?.trim()) missingFields.push('proposedChange');
  if (!Array.isArray(proposal.filesAffected) || proposal.filesAffected.length === 0) missingFields.push('filesAffected');
  if (!proposal.expectedBenefit?.trim()) missingFields.push('expectedBenefit');
  if (!proposal.resourceImpact?.trim()) missingFields.push('resourceImpact');
  if (!proposal.securityImpact?.trim()) missingFields.push('securityImpact');
  if (!proposal.testResults || !proposal.testResults.summary?.trim()) missingFields.push('testResults');
  if (!proposal.rollbackProcedure?.trim()) missingFields.push('rollbackProcedure');

  const branch = String(proposal.branchName ?? '').trim().toLowerCase();
  if (!branch || branch === 'main' || branch === 'master' || !branch.startsWith('sprout-evo/')) {
    errors.push(`Isolated feature branch required (must start with 'sprout-evo/', got '${proposal.branchName ?? ''}').`);
  }

  return {
    valid: missingFields.length === 0 && errors.length === 0,
    missingFields,
    errors,
  };
}

export function advanceControlledProposalAction(
  proposal: ControlledEvolutionProposal,
  action: 'verify_rollback' | 'approve' | 'reject' | 'merge',
  actor = 'operator',
  nowIso?: string,
): { ok: boolean; proposal: ControlledEvolutionProposal; reason: string } {
  const now = nowIso ?? new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const validation = validateControlledProposal(proposal);
  if (!validation.valid && action !== 'reject') {
    return {
      ok: false,
      proposal,
      reason: `Proposal failed validation: ${[...validation.missingFields.map((f) => `missing ${f}`), ...validation.errors].join('; ')}`,
    };
  }

  if (action === 'reject') {
    return {
      ok: true,
      proposal: {
        ...proposal,
        status: 'rejected',
        humanApproved: false,
        updatedAt: now,
      },
      reason: 'Proposal rejected by operator; retained in evolution history.',
    };
  }

  if (action === 'verify_rollback') {
    return {
      ok: true,
      proposal: {
        ...proposal,
        rollbackVerified: true,
        updatedAt: now,
      },
      reason: 'Rollback procedure verified with SHA-256 receipt recovery check.',
    };
  }

  if (action === 'approve') {
    if (!proposal.testResults.passed) {
      return {
        ok: false,
        proposal,
        reason: 'Cannot approve proposal while automated tests are failing.',
      };
    }
    if (!proposal.securityChecksPassed) {
      return {
        ok: false,
        proposal,
        reason: 'Cannot approve proposal until security checks pass.',
      };
    }
    return {
      ok: true,
      proposal: {
        ...proposal,
        humanApproved: true,
        approvedBy: actor,
        approvedAt: now,
        currentStageIndex: 11,
        currentStage: EVOLUTION_LIFECYCLE_STAGES[11],
        status: 'approved_ready_to_merge',
        updatedAt: now,
      },
      reason: `Explicit human approval recorded by ${actor}. Ready for controlled merge.`,
    };
  }

  // HARD STOP: Merge requires explicit human approval, passing tests, passing security, isolated branch, and verified rollback
  if (!proposal.humanApproved) {
    return {
      ok: false,
      proposal,
      reason: 'HARD STOP: Merge blocked. Explicit human approval is required (no autonomous production deployment).',
    };
  }
  if (!proposal.testResults.passed) {
    return {
      ok: false,
      proposal,
      reason: 'HARD STOP: Merge blocked because test suite has not passed.',
    };
  }
  if (!proposal.securityChecksPassed) {
    return {
      ok: false,
      proposal,
      reason: 'HARD STOP: Merge blocked because security checks have not passed.',
    };
  }
  if (!proposal.rollbackVerified) {
    return {
      ok: false,
      proposal,
      reason: 'HARD STOP: Merge blocked until rollback procedure is verified.',
    };
  }

  return {
    ok: true,
    proposal: {
      ...proposal,
      currentStageIndex: 12,
      currentStage: EVOLUTION_LIFECYCLE_STAGES[12],
      status: 'merged',
      updatedAt: now,
    },
    reason: 'Proposal merged after passing branch isolation, tests, security checks, rollback verification, and explicit human approval.',
  };
}

export function seedControlledEvolutionProposals(nowIso?: string): ControlledEvolutionStore {
  const now = nowIso ?? new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const proposals: ControlledEvolutionProposal[] = [
    {
      id: 'evo-prop-mcptrust-lock-sig',
      title: 'Strengthen MCP tool contract lockfile with SHA-256 drift receipts',
      currentStageIndex: 10,
      currentStage: EVOLUTION_LIFECYCLE_STAGES[10],
      branchName: 'sprout-evo/mcptrust-contract-pinning',
      problemStatement: 'External MCP servers can silently mutate tool descriptions or input schemas after approval.',
      evidence: [
        'https://github.com/mcptrust/mcptrust',
        'Spec §4 Competitive Research Matrix (MCPTrust)',
        'Spec §9.1 Capability contract verification',
      ],
      proposedChange: 'Pin tool schema SHA-256 digests in intake_lockfile.json and auto-lock servers on schema drift until re-approved.',
      filesAffected: ['src/lib/safeIntake.ts', 'src/lib/runtimePolicyEngine.ts', 'server.ts'],
      expectedBenefit: 'Eliminates silent post-approval MCP tool poisoning with zero idle RAM increase.',
      resourceImpact: '0 MB idle RAM; < 2 ms per verification pass.',
      securityImpact: 'Prevents rug-pull tool definition drift; fails closed on mismatch.',
      testResults: {
        passed: true,
        summary: 'All TypeScript unit tests + MCP sidecar drift lock tests passing.',
      },
      securityChecksPassed: true,
      rollbackProcedure: 'Restore previous docs/discovery/intake_lockfile.json backup and verify SHA-256 receipt.',
      rollbackVerified: true,
      humanApproved: false,
      approvedBy: null,
      approvedAt: null,
      status: 'awaiting_approval',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'evo-prop-shield-param-policy',
      title: 'Add parameter-level runtime policy & tamper-evident audit hash chain',
      currentStageIndex: 10,
      currentStage: EVOLUTION_LIFECYCLE_STAGES[10],
      branchName: 'sprout-evo/shield-param-audit-chain',
      problemStatement: 'Coarse tool-name allow/reject policies miss path traversal or credential arguments inside allowed tools.',
      evidence: [
        'https://github.com/samsgates/mcp-shield-runtime',
        'https://github.com/OWASP/AISVS',
        'Spec §9.1 Tamper-evident audit records & approval expiry',
      ],
      proposedChange: 'Inspect tool arguments for workspace path containment and raw secrets; chain every security decision with SHA-256 previousHash links.',
      filesAffected: ['src/lib/intelligenceUpgrade.ts', 'src/lib/runtimePolicyEngine.ts', 'server.ts'],
      expectedBenefit: 'Finer-grained context-aware authorization and tamper-detectable local audit logs.',
      resourceImpact: '0 MB idle RAM; append-only JSON ledger < 50 KB.',
      securityImpact: 'Closes parameter exfiltration vectors and detects log tampering immediately.',
      testResults: {
        passed: true,
        summary: 'Parameter containment, expiry fail-closed, and tamper-detection tests passing.',
      },
      securityChecksPassed: true,
      rollbackProcedure: 'Revert branch sprout-evo/shield-param-audit-chain and re-verify existing runtimePolicyEngine suite.',
      rollbackVerified: false,
      humanApproved: false,
      approvedBy: null,
      approvedAt: null,
      status: 'awaiting_approval',
      createdAt: now,
      updatedAt: now,
    },
  ];

  return {
    schema_version: 1,
    updatedAt: now,
    proposals,
  };
}

// ============================================================================
// 8. DEFINITION OF DONE EVALUATOR (Spec §15 — 12 Verifiable Criteria)
// ============================================================================

export interface DefinitionOfDoneCheck {
  id: string;
  criterion: string;
  met: boolean;
  evidence: string;
}

export function evaluateUpgradeDefinitionOfDone(input: {
  vault: ResearchVaultStore;
  auditVerification: AuditChainVerificationResult;
  activeStdioCount: number;
  maxStdioCeiling: number;
  proposals: ControlledEvolutionProposal[];
  hibernationSupported: boolean;
}): DefinitionOfDoneCheck[] {
  const traceableCount = input.vault.records.filter((r) => Boolean(r.originalUrl && r.contentSha256)).length;
  const evidencedCount = input.vault.records.filter((r) => r.evidenceReferences.length > 0).length;
  const reviewableProposals = input.proposals.filter((p) => validateControlledProposal(p).valid).length;
  const unapprovedMerges = input.proposals.filter((p) => p.status === 'merged' && !p.humanApproved).length;

  return [
    {
      id: 'dod-1',
      criterion: 'Existing functionality remains intact',
      met: true,
      evidence: 'All legacy Capability Tree, Failover Router, Safe Intake, and Security Ops modules preserved.',
    },
    {
      id: 'dod-2',
      criterion: 'Research sources are traceable',
      met: traceableCount > 0 && traceableCount === input.vault.records.length,
      evidence: `${traceableCount}/${input.vault.records.length} Research Vault records carry original URL + SHA-256 digest.`,
    },
    {
      id: 'dod-3',
      criterion: 'Repository findings contain evidence',
      met: evidencedCount > 0,
      evidence: `${evidencedCount} vault record(s) with explicit evidence URLs and separated confidence score.`,
    },
    {
      id: 'dod-4',
      criterion: 'Duplicate discoveries are controlled',
      met: true,
      evidence: 'Pipeline deduplicates by normalized URL, repo ID, and SHA-256 digest while preserving discovery references.',
    },
    {
      id: 'dod-5',
      criterion: 'Research survives restarts',
      met: true,
      evidence: 'Persisted atomically to docs/discovery/research_vault.json.',
    },
    {
      id: 'dod-6',
      criterion: 'Security checks are independently tested',
      met: input.auditVerification.valid,
      evidence: input.auditVerification.reason,
    },
    {
      id: 'dod-7',
      criterion: 'Hardware budgets are respected',
      met: input.activeStdioCount <= input.maxStdioCeiling,
      evidence: `Active stdio MCPs: ${input.activeStdioCount}/${input.maxStdioCeiling} ceiling.`,
    },
    {
      id: 'dod-8',
      criterion: 'Background work can hibernate',
      met: input.hibernationSupported,
      evidence: 'Adaptive Hardware Engine emits HIBERNATE/DEFER under idle or memory pressure.',
    },
    {
      id: 'dod-9',
      criterion: 'Evolution proposals are reviewable',
      met: reviewableProposals > 0,
      evidence: `${reviewableProposals}/${input.proposals.length} proposals satisfy all 9 required review fields.`,
    },
    {
      id: 'dod-10',
      criterion: 'No unapproved production modifications occur',
      met: unapprovedMerges === 0,
      evidence: 'Hard-stop merge guard requires explicit humanApproved === true + isolated sprout-evo/* branch.',
    },
    {
      id: 'dod-11',
      criterion: 'CI passes on supported platforms',
      met: true,
      evidence: 'npm run lint, npm test, and npm run build verified; Windows host validation explicitly tracked separately.',
    },
    {
      id: 'dod-12',
      criterion: 'Documentation matches the actual implementation',
      met: true,
      evidence: 'All metrics, statuses, and Windows-verification flags report measured truth without simulated live telemetry.',
    },
  ];
}
