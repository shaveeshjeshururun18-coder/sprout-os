import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { scanPayloadForSecretLeaks, type SecretLeakFinding } from './securityOpsEngine.ts';

export type LicenseGateVerdict = 'ALLOW_PERMISSIVE' | 'HOLD_FOR_REVIEW' | 'HARD_REJECT';

export interface LicenseGateResult {
  spdx: string;
  normalized: string;
  verdict: LicenseGateVerdict;
  copyleftObligation: boolean;
  commercialRestriction: boolean;
  requiresManualLegalReview: boolean;
  reason: string;
}

const PERMISSIVE_SPDX = new Set([
  'MIT',
  'APACHE-2.0',
  'BSD-2-CLAUSE',
  'BSD-3-CLAUSE',
  'ISC',
  '0BSD',
  'CC0-1.0',
  'UNLICENSE',
  'ZLIB',
  'PYTHON-2.0',
  'PSF-2.0',
  'BLUEOAK-1.0.0',
]);

const HOLD_REVIEW_SPDX = new Set([
  'MPL-2.0',
  'LGPL-2.1',
  'LGPL-2.1-ONLY',
  'LGPL-2.1-OR-LATER',
  'LGPL-3.0',
  'GPL-2.0',
  'GPL-3.0',
  'AGPL-3.0',
  'AGPL-3.0-ONLY',
  'AGPL-3.0-OR-LATER',
  'SSPL-1.0',
  'BSL-1.1',
  'ELASTIC-2.0',
  'FSL-1.1-ALV2',
  'COMMERCIAL',
]);

const HARD_REJECT_SPDX = new Set([
  '',
  'UNKNOWN',
  'NOASSERTION',
  'NONE',
  'UNLICENSED',
  'PROPRIETARY',
  'ALL-RIGHTS-RESERVED',
  'PROHIBITED',
]);

/**
 * Mandatory License Admission Gate (Blueprint §8, AT-18).
 * Never treats unknown, missing, or prohibited licenses as permissive.
 */
export function evaluateLicenseGate(spdxRaw: string | null | undefined): LicenseGateResult {
  const spdx = String(spdxRaw ?? '').trim();
  const normalized = spdx.toUpperCase();

  if (HARD_REJECT_SPDX.has(normalized)) {
    return {
      spdx: spdx || 'UNKNOWN',
      normalized: normalized || 'UNKNOWN',
      verdict: 'HARD_REJECT',
      copyleftObligation: false,
      commercialRestriction: true,
      requiresManualLegalReview: true,
      reason: `License '${spdx || 'UNKNOWN'}' is unknown, missing, or prohibited; blocked by default-deny license gate.`,
    };
  }

  // Handle simple compound SPDX expressions (e.g. "MIT OR Apache-2.0" vs "MIT AND AGPL-3.0")
  if (normalized.includes(' OR ')) {
    const parts = normalized.split(' OR ').map((p) => p.trim().replace(/^\(|\)$/g, ''));
    if (parts.some((p) => PERMISSIVE_SPDX.has(p))) {
      return {
        spdx,
        normalized,
        verdict: 'ALLOW_PERMISSIVE',
        copyleftObligation: false,
        commercialRestriction: false,
        requiresManualLegalReview: false,
        reason: `Dual/disjunctive license (${spdx}) offers an approved permissive SPDX option.`,
      };
    }
  }

  if (PERMISSIVE_SPDX.has(normalized)) {
    return {
      spdx,
      normalized,
      verdict: 'ALLOW_PERMISSIVE',
      copyleftObligation: false,
      commercialRestriction: false,
      requiresManualLegalReview: false,
      reason: `Permissive SPDX license '${spdx}' passes automated license gate.`,
    };
  }

  if (
    HOLD_REVIEW_SPDX.has(normalized) ||
    /AGPL|SSPL|BSL|GPL|LGPL|COMMERCIAL|ENTERPRISE/i.test(normalized)
  ) {
    const copyleft = /AGPL|GPL|LGPL|MPL/i.test(normalized);
    const commercial = /AGPL|SSPL|BSL|ELASTIC|COMMERCIAL|ENTERPRISE/i.test(normalized);
    return {
      spdx,
      normalized,
      verdict: 'HOLD_FOR_REVIEW',
      copyleftObligation: copyleft,
      commercialRestriction: commercial,
      requiresManualLegalReview: true,
      reason: `License '${spdx}' carries copyleft or hosted/commercial restrictions; hold for explicit legal review before adoption.`,
    };
  }

  return {
    spdx,
    normalized,
    verdict: 'HOLD_FOR_REVIEW',
    copyleftObligation: false,
    commercialRestriction: false,
    requiresManualLegalReview: true,
    reason: `Unrecognized or custom SPDX expression '${spdx}'; hold for manual license verification.`,
  };
}

export interface CycloneDxComponent {
  type: 'library' | 'application';
  name: string;
  version: string;
  purl: string;
  scope: 'required' | 'optional';
  properties: Array<{ name: string; value: string }>;
}

export interface CycloneDxSbom {
  bomFormat: 'CycloneDX';
  specVersion: '1.5';
  serialNumber: string;
  version: 1;
  metadata: {
    timestamp: string;
    tools: Array<{ vendor: string; name: string; version: string }>;
    component: {
      type: 'application';
      name: string;
      version: string;
    };
    properties: Array<{ name: string; value: string }>;
  };
  components: CycloneDxComponent[];
  manifestSha256: string;
}

/**
 * Generates a machine-readable CycloneDX 1.5 SBOM from package.json and optional candidate dependencies
 * (Blueprint Phase 1 / AT-17). Never fabricates unverified transitive license claims.
 */
export function generateCycloneDxSbom(input: {
  rootDir?: string;
  packageJson?: {
    name?: string;
    version?: string;
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
  };
  candidateName?: string;
  sourceCommit?: string;
  nowIso?: string;
}): CycloneDxSbom {
  const nowIso = input.nowIso ?? new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  let pkg = input.packageJson;
  if (!pkg && input.rootDir) {
    const pkgPath = path.resolve(input.rootDir, 'package.json');
    if (fs.existsSync(pkgPath)) {
      pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    }
  }
  const appName = input.candidateName ?? pkg?.name ?? 'sprout-os-mission-control';
  const appVersion = pkg?.version ?? '1.0.0';

  const components: CycloneDxComponent[] = [];
  const addDeps = (deps: Record<string, string> | undefined, scope: 'required' | 'optional') => {
    if (!deps) return;
    for (const [name, versionRaw] of Object.entries(deps).sort(([a], [b]) => a.localeCompare(b))) {
      const cleanVersion = versionRaw.replace(/^[~^>=<]+/, '');
      const encodedName = name.startsWith('@')
        ? `%40${encodeURIComponent(name.slice(1)).replace(/%2F/g, '/')}`
        : encodeURIComponent(name);
      const exactPinned = /^\d+\.\d+\.\d+/.test(versionRaw.trim());
      components.push({
        type: 'library',
        name,
        version: cleanVersion,
        purl: `pkg:npm/${encodedName}@${cleanVersion}`,
        scope,
        properties: [
          { name: 'sprout:declaredRange', value: versionRaw },
          { name: 'sprout:exactPinned', value: String(exactPinned) },
          { name: 'sprout:licenseVerification', value: 'requires_registry_or_lockfile_audit' },
        ],
      });
    }
  };

  addDeps(pkg?.dependencies, 'required');
  addDeps(pkg?.devDependencies, 'optional');

  const coreDigest = createHash('sha256')
    .update(JSON.stringify({ appName, appVersion, sourceCommit: input.sourceCommit ?? null, components }))
    .digest('hex');

  return {
    bomFormat: 'CycloneDX',
    specVersion: '1.5',
    serialNumber: `urn:uuid:${coreDigest.slice(0, 8)}-${coreDigest.slice(8, 12)}-4${coreDigest.slice(13, 16)}-a${coreDigest.slice(17, 20)}-${coreDigest.slice(20, 32)}`,
    version: 1,
    metadata: {
      timestamp: nowIso,
      tools: [
        {
          vendor: 'Sprout-OS',
          name: 'sprout-supply-chain-sbom-generator',
          version: '1.0.0',
        },
      ],
      component: {
        type: 'application',
        name: appName,
        version: appVersion,
      },
      properties: [
        { name: 'sprout:componentCount', value: String(components.length) },
        { name: 'sprout:sourceCommit', value: input.sourceCommit ?? 'workspace_snapshot' },
      ],
    },
    components,
    manifestSha256: coreDigest,
  };
}

// ── Blueprint §7 & §8: Historical + Current TechnologyCandidate & 8-Dimension Qualification Rubric ──

export type CandidateAdmissionDecision =
  | 'HARD_REJECT'
  | 'HOLD_FOR_REVIEW'
  | 'PROTOTYPE'
  | 'ADOPT_ELIGIBLE';

export interface CandidateQualificationInput {
  canonical_id: string;
  kind: 'mcp' | 'skill' | 'model' | 'cli' | 'library' | 'adapter';
  name: string;
  origin_url: string;
  upstream_commit?: string | null;
  release_tag?: string | null;
  license_spdx: string;
  estimated_ram_mb: number;
  measured_ram_mb?: number | null;
  critical_vulnerabilities?: number;
  malicious_indicators?: string[];
  unsafe_install_hooks?: boolean;
  secret_exfiltration_risk?: boolean;
  native_binaries?: boolean;
  privileged_host_access?: boolean;
  write_github_scopes?: boolean;
  network_exposure?: boolean;
  windows_compatible?: boolean | 'unknown';
  scorecard_score?: number | null;
  benchmark_passed?: boolean;
  /** Dimension scores 0..100 (stars alone are explicitly ignored!) */
  dimensions: {
    capabilityFit: number; // 20%
    securityAndProvenance: number; // 20%
    compatibility: number; // 15%
    resourceEfficiency: number; // 15%
    maintenanceAndEcosystem: number; // 10%
    licenseAndLegal: number; // 10%
    reversibility: number; // 5%
    evidenceQuality: number; // 5%
  };
}

export interface CandidateQualificationResult {
  canonical_id: string;
  weightedScore: number; // 0..100
  decision: CandidateAdmissionDecision;
  licenseGate: LicenseGateResult;
  hardRejectTriggers: string[];
  holdTriggers: string[];
  dimensionWeights: Readonly<Record<keyof CandidateQualificationInput['dimensions'], number>>;
  confidence: 'high' | 'medium' | 'low';
  evaluatedAt: string;
}

export const ADMISSION_WEIGHTS: Readonly<Record<keyof CandidateQualificationInput['dimensions'], number>> =
  Object.freeze({
    capabilityFit: 0.2,
    securityAndProvenance: 0.2,
    compatibility: 0.15,
    resourceEfficiency: 0.15,
    maintenanceAndEcosystem: 0.1,
    licenseAndLegal: 0.1,
    reversibility: 0.05,
    evidenceQuality: 0.05,
  });

function clamp100(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(100, n));
}

/**
 * Implements Blueprint §8 Candidate Scoring & Admission Gates (AT-18, AT-24, AT-26).
 */
export function scoreCandidateAdmission(
  input: CandidateQualificationInput,
  nowIso?: string,
): CandidateQualificationResult {
  const evaluatedAt = nowIso ?? new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const licenseGate = evaluateLicenseGate(input.license_spdx);

  const hardRejectTriggers: string[] = [];
  const holdTriggers: string[] = [];

  if (!input.origin_url || !/^https:\/\/.+/i.test(input.origin_url.trim())) {
    hardRejectTriggers.push('Unverifiable or non-HTTPS origin URL.');
  }
  if (input.malicious_indicators && input.malicious_indicators.length > 0) {
    hardRejectTriggers.push(`Malicious indicators detected: ${input.malicious_indicators.join(', ')}.`);
  }
  if ((input.critical_vulnerabilities ?? 0) > 0) {
    hardRejectTriggers.push(`${input.critical_vulnerabilities} critical unmitigated vulnerability/vulnerabilities.`);
  }
  if (licenseGate.verdict === 'HARD_REJECT') {
    hardRejectTriggers.push(licenseGate.reason);
  }
  if (input.secret_exfiltration_risk) {
    hardRejectTriggers.push('Secret exfiltration indicator detected.');
  }
  if (input.unsafe_install_hooks) {
    hardRejectTriggers.push('Unsafe untrusted install lifecycle hooks detected.');
  }
  const effectiveRam = input.measured_ram_mb ?? input.estimated_ram_mb;
  if (effectiveRam > 1536) {
    hardRejectTriggers.push(`Unbounded or excessive RAM demand (${effectiveRam} MB exceeds 1536 MB host guardrail).`);
  }

  if (licenseGate.verdict === 'HOLD_FOR_REVIEW') {
    holdTriggers.push(licenseGate.reason);
  }
  if (input.native_binaries) {
    holdTriggers.push('Contains native binaries requiring platform and supply-chain review.');
  }
  if (input.privileged_host_access) {
    holdTriggers.push('Requests privileged host access.');
  }
  if (input.write_github_scopes) {
    holdTriggers.push('Requests write-capable GitHub token scopes.');
  }
  if (input.network_exposure) {
    holdTriggers.push('Exposes a network listening surface.');
  }
  if (!input.upstream_commit && !input.release_tag) {
    holdTriggers.push('Missing pinned upstream commit SHA or release tag (ambiguous provenance).');
  }

  const d = input.dimensions;
  const weightedScore = Number(
    (
      clamp100(d.capabilityFit) * ADMISSION_WEIGHTS.capabilityFit +
      clamp100(d.securityAndProvenance) * ADMISSION_WEIGHTS.securityAndProvenance +
      clamp100(d.compatibility) * ADMISSION_WEIGHTS.compatibility +
      clamp100(d.resourceEfficiency) * ADMISSION_WEIGHTS.resourceEfficiency +
      clamp100(d.maintenanceAndEcosystem) * ADMISSION_WEIGHTS.maintenanceAndEcosystem +
      clamp100(d.licenseAndLegal) * ADMISSION_WEIGHTS.licenseAndLegal +
      clamp100(d.reversibility) * ADMISSION_WEIGHTS.reversibility +
      clamp100(d.evidenceQuality) * ADMISSION_WEIGHTS.evidenceQuality
    ).toFixed(1),
  );

  let decision: CandidateAdmissionDecision;
  if (hardRejectTriggers.length > 0) {
    decision = 'HARD_REJECT';
  } else if (holdTriggers.length > 0) {
    decision = 'HOLD_FOR_REVIEW';
  } else if (
    weightedScore >= 75 &&
    input.benchmark_passed === true &&
    input.windows_compatible === true &&
    input.measured_ram_mb !== null &&
    input.measured_ram_mb !== undefined
  ) {
    decision = 'ADOPT_ELIGIBLE';
  } else {
    decision = 'PROTOTYPE';
  }

  const confidence: 'high' | 'medium' | 'low' =
    input.measured_ram_mb != null && input.upstream_commit && input.scorecard_score != null
      ? 'high'
      : input.upstream_commit || input.release_tag
        ? 'medium'
        : 'low';

  return {
    canonical_id: input.canonical_id,
    weightedScore,
    decision,
    licenseGate,
    hardRejectTriggers,
    holdTriggers,
    dimensionWeights: ADMISSION_WEIGHTS,
    confidence,
    evaluatedAt,
  };
}

export interface TechnologyCandidateObservation {
  observation_id: string;
  canonical_id: string;
  observed_at: string;
  upstream_commit: string | null;
  release_tag: string | null;
  license_spdx: string;
  estimated_ram_mb: number;
  measured_ram_mb: number | null;
  decision: CandidateAdmissionDecision;
  weighted_score: number;
  provenance_urls: string[];
  confidence: 'high' | 'medium' | 'low';
  stale_after: string;
}

/**
 * Append-only candidate observation log (Blueprint §7):
 * Never overwrites a prior candidate snapshot; always appends a new versioned observation.
 */
export function appendCandidateObservation(
  history: TechnologyCandidateObservation[],
  next: Omit<TechnologyCandidateObservation, 'observation_id' | 'stale_after'> & {
    staleDays?: number;
  },
): TechnologyCandidateObservation[] {
  const staleDays = Math.max(1, next.staleDays ?? 30);
  const obsDate = new Date(next.observed_at);
  const staleAfter = Number.isNaN(obsDate.getTime())
    ? next.observed_at
    : new Date(obsDate.getTime() + staleDays * 86_400_000).toISOString().replace(/\.\d{3}Z$/, 'Z');

  const digest = createHash('sha256')
    .update(`${next.canonical_id}|${next.observed_at}|${next.upstream_commit ?? ''}|${history.length}`)
    .digest('hex')
    .slice(0, 12);

  const record: TechnologyCandidateObservation = {
    observation_id: `obs:${digest}`,
    canonical_id: next.canonical_id,
    observed_at: next.observed_at,
    upstream_commit: next.upstream_commit,
    release_tag: next.release_tag,
    license_spdx: next.license_spdx,
    estimated_ram_mb: next.estimated_ram_mb,
    measured_ram_mb: next.measured_ram_mb,
    decision: next.decision,
    weighted_score: next.weighted_score,
    provenance_urls: [...new Set(next.provenance_urls.filter(Boolean))],
    confidence: next.confidence,
    stale_after: staleAfter,
  };

  return [...history, record];
}

export interface ArtifactSecretScanReport {
  clean: boolean;
  scannedTargets: number;
  findings: Array<{ target: string; finding: SecretLeakFinding }>;
  scannedAt: string;
}

/**
 * Gitleaks-style artifact/PR/log secret scanner (Blueprint Phase 1 / AT-13).
 * Verifies no raw keys appear in source snippets, logs, traces, artifacts, or generated PRs.
 */
export function scanArtifactsForSecrets(
  artifacts: Array<{ name: string; content: string }>,
  nowIso?: string,
): ArtifactSecretScanReport {
  const scannedAt = nowIso ?? new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const findings: Array<{ target: string; finding: SecretLeakFinding }> = [];

  for (const item of artifacts) {
    const res = scanPayloadForSecretLeaks(item.content, item.name);
    for (const f of res.findings) {
      findings.push({ target: item.name, finding: f });
    }
  }

  return {
    clean: findings.length === 0,
    scannedTargets: artifacts.length,
    findings,
    scannedAt,
  };
}
