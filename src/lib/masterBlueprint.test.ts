import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import {
  INTEGRATION_BLUEPRINT_REGISTRY,
  auditIntegrationBlueprintRegistry,
  findBlueprintRepositoryEntry,
  buildEmptyExperimentMemory,
  buildIntegrationFactoryBundle,
  buildMarkItDownCliPlan,
  hasPriorFailedExperiment,
  recordExperimentOutcome,
  runBoundedSpecialistReview,
} from './integrationFactory.ts';
import { DECLARED_TOOL_TIERS } from './runtimePolicyEngine.ts';
import { buildArchitectureManifest } from './selfInspection.ts';
import {
  ADMISSION_WEIGHTS,
  appendCandidateObservation,
  evaluateLicenseGate,
  generateCycloneDxSbom,
  scanArtifactsForSecrets,
  scoreCandidateAdmission,
} from './supplyChainGate.ts';
import {
  SproutOtelTracer,
  redactTelemetryValue,
  runMcpConformanceSuite,
  runVerificationEvalSuite,
} from './verificationLab.ts';

const WORKSPACE_ROOT = process.cwd();

test('Self-Inspection builds truthful ArchitectureManifest from live workspace', () => {
  const manifest = buildArchitectureManifest(WORKSPACE_ROOT);
  assert.ok(manifest.totals.modules >= 20, 'should index source modules');
  assert.ok(manifest.totals.apiRoutes >= 20, 'should discover live Express routes');
  assert.equal(manifest.manifestSha256.length, 64);
  assert.ok(
    manifest.oversizedAdvisories.some((m) => m.path === 'server.ts'),
    'should flag oversized server.ts without blindly rewriting it',
  );
  // AT-15 / AT-16: CI Windows configuration must stay separate from real Windows host verification
  const winFeature = manifest.featureMatrix.find((f) => f.id === 'feat:windows-host-sync');
  assert.ok(winFeature, 'should track Windows host sync feature maturity');
  assert.equal(winFeature.realWindowsHostVerified, false);
});

test('AT-17: CycloneDX 1.5 SBOM covers pinned dependencies with SHA-256 digest', () => {
  const sbom = generateCycloneDxSbom({ rootDir: WORKSPACE_ROOT });
  assert.equal(sbom.bomFormat, 'CycloneDX');
  assert.equal(sbom.specVersion, '1.5');
  assert.ok(sbom.components.length >= 15);
  assert.equal(sbom.manifestSha256.length, 64);
  const expressComp = sbom.components.find((c) => c.name === 'express');
  assert.ok(expressComp, 'express should be present in SBOM');
  assert.match(expressComp.purl, /^pkg:npm\/express@/);
});

test('AT-18: License admission gate enforces default-deny and copyleft review holds', () => {
  const mit = evaluateLicenseGate('MIT');
  assert.equal(mit.verdict, 'ALLOW_PERMISSIVE');

  const apache = evaluateLicenseGate('Apache-2.0');
  assert.equal(apache.verdict, 'ALLOW_PERMISSIVE');

  const agpl = evaluateLicenseGate('AGPL-3.0');
  assert.equal(agpl.verdict, 'HOLD_FOR_REVIEW');

  const sspl = evaluateLicenseGate('SSPL-1.0');
  assert.equal(sspl.verdict, 'HOLD_FOR_REVIEW');

  const unknown = evaluateLicenseGate('NOASSERTION');
  assert.equal(unknown.verdict, 'HARD_REJECT');

  const empty = evaluateLicenseGate('');
  assert.equal(empty.verdict, 'HARD_REJECT');
});

test('Candidate 8-dimension scoring weights sum to 1.0 and enforce reject/hold/adopt gates', () => {
  const weightSum = Object.values(ADMISSION_WEIGHTS).reduce((acc, w) => acc + w, 0);
  assert.ok(Math.abs(weightSum - 1.0) < 1e-9);

  const baseDimensions = {
    capabilityFit: 90,
    securityAndProvenance: 90,
    compatibility: 88,
    resourceEfficiency: 95,
    maintenanceAndEcosystem: 82,
    licenseAndLegal: 95,
    reversibility: 92,
    evidenceQuality: 90,
  };

  // Hard reject on critical vulnerability
  const vulnReject = scoreCandidateAdmission({
    canonical_id: 'cand:vuln',
    kind: 'adapter',
    name: 'vuln-tool',
    origin_url: 'https://github.com/example/vuln-tool',
    license_spdx: 'MIT',
    estimated_ram_mb: 0,
    critical_vulnerabilities: 1,
    windows_compatible: true,
    benchmark_passed: true,
    dimensions: baseDimensions,
  });
  assert.equal(vulnReject.decision, 'HARD_REJECT');
  assert.ok(vulnReject.hardRejectTriggers.length > 0);

  // Hold on AGPL-3.0
  const agplHold = scoreCandidateAdmission({
    canonical_id: 'cand:agpl',
    kind: 'adapter',
    name: 'agpl-tool',
    origin_url: 'https://github.com/example/agpl-tool',
    license_spdx: 'AGPL-3.0',
    estimated_ram_mb: 0,
    windows_compatible: true,
    benchmark_passed: true,
    dimensions: baseDimensions,
  });
  assert.equal(agplHold.decision, 'HOLD_FOR_REVIEW');

  // Prototype when pinned & permissive but benchmark has not passed yet
  const unbenchmarked = scoreCandidateAdmission({
    canonical_id: 'cand:proto',
    kind: 'cli',
    name: 'proto-tool',
    origin_url: 'https://github.com/example/proto-tool',
    release_tag: 'v1.0.0',
    license_spdx: 'MIT',
    estimated_ram_mb: 0,
    windows_compatible: true,
    benchmark_passed: false,
    dimensions: baseDimensions,
  });
  assert.equal(unbenchmarked.decision, 'PROTOTYPE');

  // Adopt eligible when pinned + permissive + measured RAM + zero criticals + Windows compatible + benchmarked
  const adoptable = scoreCandidateAdmission({
    canonical_id: 'cand:good',
    kind: 'cli',
    name: 'good-tool',
    origin_url: 'https://github.com/example/good-tool',
    release_tag: 'v1.2.0',
    license_spdx: 'MIT',
    estimated_ram_mb: 0,
    measured_ram_mb: 0,
    windows_compatible: true,
    benchmark_passed: true,
    dimensions: baseDimensions,
  });
  assert.equal(adoptable.decision, 'ADOPT_ELIGIBLE');
});

test('AT-24: Candidate observations append versioned snapshots without overwriting history', () => {
  const v1 = appendCandidateObservation([], {
    canonical_id: 'github:promptfoo/promptfoo',
    observed_at: '2026-12-01T00:00:00Z',
    upstream_commit: 'aaa111',
    release_tag: '0.99.0',
    license_spdx: 'MIT',
    estimated_ram_mb: 0,
    measured_ram_mb: null,
    decision: 'PROTOTYPE',
    weighted_score: 74,
    provenance_urls: ['https://github.com/promptfoo/promptfoo'],
    confidence: 'medium',
  });
  const v2 = appendCandidateObservation(v1, {
    canonical_id: 'github:promptfoo/promptfoo',
    observed_at: '2026-12-09T00:00:00Z',
    upstream_commit: 'bbb222',
    release_tag: '0.100.0',
    license_spdx: 'MIT',
    estimated_ram_mb: 0,
    measured_ram_mb: 0,
    decision: 'ADOPT_ELIGIBLE',
    weighted_score: 91,
    provenance_urls: ['https://github.com/promptfoo/promptfoo'],
    confidence: 'high',
  });
  assert.equal(v1.length, 1);
  assert.equal(v2.length, 2);
  assert.notEqual(v2[0].observation_id, v2[1].observation_id);
  assert.equal(v2[0].upstream_commit, 'aaa111');
  assert.equal(v2[1].upstream_commit, 'bbb222');
});

test('AT-13: Artifact secret scanner detects leaked tokens and passes clean text', () => {
  const clean = scanArtifactsForSecrets([
    { name: 'safe.json', content: JSON.stringify({ token: 'vault://GITHUB_READONLY_TOKEN' }) },
  ]);
  assert.equal(clean.clean, true);
  assert.equal(clean.findings.length, 0);

  const syntheticPat = ['ghp', '_1234567890abcdefghijklmnopqrstuvwxyz1234'].join('');
  const dirty = scanArtifactsForSecrets([
    { name: 'leak.log', content: `Authorization: token ${syntheticPat}` },
  ]);
  assert.equal(dirty.clean, false);
  assert.ok(dirty.findings.length >= 1);
});

test('AT-13 & OTel Off-Switch: SproutOtelTracer defaults disabled and redacts sensitive fields when enabled', () => {
  const tracer = new SproutOtelTracer();
  assert.equal(tracer.isEnabled(), false);
  const dropped = tracer.recordSpan({ name: 'noop.span', durationMs: 3 });
  assert.equal(dropped, null);
  assert.equal(tracer.getSnapshot().totalSpansStored, 0);

  tracer.setEnabled(true);
  const fakeBearer = ['Bearer ', 'sk-', 'synthetic0123456789abcdef012345'].join('');
  const span = tracer.recordSpan({
    name: 'eval.probe',
    durationMs: 12,
    attributes: {
      api_key: 'should-never-appear-raw',
      prompt: 'raw user prompt text',
      auth_header: fakeBearer,
      safe_count: 7,
    },
  });
  assert.ok(span);
  assert.match(span.traceparent, /^00-[0-9a-f]{32}-[0-9a-f]{16}-01$/);
  assert.equal(span.attributes.safe_count, 7);
  assert.notEqual(span.attributes.api_key, 'should-never-appear-raw');
  assert.notEqual(span.attributes.prompt, 'raw user prompt text');
  assert.ok(!String(span.attributes.auth_header).includes('synthetic0123456789'));
  assert.ok(span.redactedFieldsCount >= 3);

  const direct = redactTelemetryValue('secret_token', 'raw_value_123');
  assert.equal(direct.redacted, true);
});

test('AT-20 & AT-23: Verification Lab eval suite and MCP conformance suite pass all deterministic checks', () => {
  const evalReport = runVerificationEvalSuite();
  assert.equal(evalReport.gateVerdict, 'PASS');
  assert.equal(evalReport.passedCount, evalReport.totalFixtures);
  assert.ok(evalReport.totalFixtures >= 7);

  const mcpReport = runMcpConformanceSuite({
    declaredTools: Object.keys(DECLARED_TOOL_TIERS),
  });
  assert.equal(mcpReport.gateVerdict, 'PASS');
  assert.equal(mcpReport.passedCount, mcpReport.totalChecks);
  assert.ok(mcpReport.totalChecks >= 5);
});

test('Master 32-Repo Register has 32 unique entries and zero always-on heavy infra by default', () => {
  assert.equal(INTEGRATION_BLUEPRINT_REGISTRY.length, 32);
  const ids = new Set(INTEGRATION_BLUEPRINT_REGISTRY.map((r) => r.id));
  const repos = new Set(INTEGRATION_BLUEPRINT_REGISTRY.map((r) => r.repo.toLowerCase()));
  assert.equal(ids.size, 32);
  assert.equal(repos.size, 32);
  for (const entry of INTEGRATION_BLUEPRINT_REGISTRY) {
    assert.equal(entry.idleRamMb, 0, `${entry.repo} must keep 0 MB idle RAM default`);
  }
});

test('Registry integrity: canonical identities are unique and unknown candidates fail closed', () => {
  const clean = auditIntegrationBlueprintRegistry();
  assert.equal(clean.healthy, true);
  assert.deepEqual(clean.duplicateIds, []);
  assert.deepEqual(clean.duplicateRepositories, []);
  assert.deepEqual(clean.invalidRepositoryUrls, []);
  assert.equal(findBlueprintRepositoryEntry('24')?.repo, 'microsoft/markitdown');
  assert.equal(findBlueprintRepositoryEntry('MICROSOFT/MARKITDOWN')?.id, '24');
  assert.equal(findBlueprintRepositoryEntry('unknown/repository'), null);
  assert.throws(() => buildIntegrationFactoryBundle('unknown/repository'), /Unknown integration blueprint candidate/);
  assert.throws(() => runBoundedSpecialistReview({ repoIdOrSlug: 'unknown/repository' }), /Unknown integration blueprint candidate/);
  const duplicated = [...INTEGRATION_BLUEPRINT_REGISTRY, { ...INTEGRATION_BLUEPRINT_REGISTRY[0] }];
  const issues = auditIntegrationBlueprintRegistry(duplicated);
  assert.equal(issues.healthy, false);
  assert.ok(issues.duplicateIds.includes(INTEGRATION_BLUEPRINT_REGISTRY[0].id));
  assert.ok(issues.duplicateRepositories.includes(INTEGRATION_BLUEPRINT_REGISTRY[0].repo));
});

test('Integration registry audit detects duplicate identities and mismatched GitHub URLs', () => {
  const clean = auditIntegrationBlueprintRegistry();
  assert.equal(clean.healthy, true);
  assert.equal(clean.entryCount, 32);
  assert.deepEqual(clean.duplicateIds, []);
  assert.deepEqual(clean.duplicateRepositories, []);
  assert.deepEqual(clean.invalidRepositoryUrls, []);

  const duplicate = auditIntegrationBlueprintRegistry([
    INTEGRATION_BLUEPRINT_REGISTRY[0],
    { ...INTEGRATION_BLUEPRINT_REGISTRY[1], id: INTEGRATION_BLUEPRINT_REGISTRY[0].id },
    { ...INTEGRATION_BLUEPRINT_REGISTRY[2], repo: INTEGRATION_BLUEPRINT_REGISTRY[0].repo, url: 'https://github.com/attacker/not-the-same-repo' },
  ]);
  assert.equal(duplicate.healthy, false);
  assert.ok(duplicate.duplicateIds.includes(INTEGRATION_BLUEPRINT_REGISTRY[0].id));
  assert.ok(duplicate.duplicateRepositories.includes(INTEGRATION_BLUEPRINT_REGISTRY[0].repo));
  assert.ok(duplicate.invalidRepositoryUrls.includes(INTEGRATION_BLUEPRINT_REGISTRY[2].id));
});

test('AT-19: On-demand MarkItDown CLI wrapper confines workspace paths and blocks traversal/disallowed extensions', () => {
  const safePlan = buildMarkItDownCliPlan({
    workspaceRoot: WORKSPACE_ROOT,
    relativeInputPath: 'README.md',
  });
  assert.equal(safePlan.tool, 'markitdown');
  assert.equal(safePlan.idleRamMb, 0);
  assert.equal(safePlan.persistentServer, false);
  assert.equal(safePlan.inheritAmbientSecrets, false);
  assert.ok(safePlan.args.includes(path.resolve(WORKSPACE_ROOT, 'README.md')));

  assert.throws(
    () =>
      buildMarkItDownCliPlan({
        workspaceRoot: WORKSPACE_ROOT,
        relativeInputPath: '../../etc/passwd',
      }),
    /Path traversal blocked/i,
  );

  assert.throws(
    () =>
      buildMarkItDownCliPlan({
        workspaceRoot: WORKSPACE_ROOT,
        relativeInputPath: 'package.json',
      }),
    /Unsupported file extension/i,
  );
});

test('Integration Factory emits disabled-by-default feature flags and rollback manifests', () => {
  const bundle = buildIntegrationFactoryBundle('24', { rootDir: WORKSPACE_ROOT });
  assert.equal(bundle.repo, 'microsoft/markitdown');
  assert.equal(bundle.featureFlag.defaultEnabled, false);
  assert.equal(bundle.sbomSummary.bomFormat, 'CycloneDX');
  assert.ok(bundle.rollbackManifest.reversibilitySteps.length >= 2);
});

test('AT-26: 7-Role Bounded Specialist Workflow enforces no-op discipline and durable failure memory', () => {
  // Without benchmark proof -> NO_OP_REJECTED
  const noopRun = runBoundedSpecialistReview({
    repoIdOrSlug: '01',
    benchmarkBeatsBaseline: false,
    windowsCompatible: true,
    measuredRamMb: 0,
  });
  assert.equal(noopRun.roles.length, 7);
  assert.equal(noopRun.finalSupervisorDecision, 'NO_OP_REJECTED');
  assert.equal(noopRun.noOpDisciplineApplied, true);
  assert.equal(noopRun.requiresHumanApproval, true);
  for (const role of noopRun.roles) {
    assert.equal(role.selfGrantPermissionsAllowed, false);
  }

  // AGPL-3.0 candidate (26 = renovatebot/renovate) -> HOLD_FOR_HUMAN_REVIEW even when benchmark passes
  const agplRun = runBoundedSpecialistReview({
    repoIdOrSlug: '26',
    benchmarkBeatsBaseline: true,
    windowsCompatible: true,
    measuredRamMb: 0,
  });
  assert.equal(agplRun.finalSupervisorDecision, 'HOLD_FOR_HUMAN_REVIEW');

  // Passing permissive candidate with benchmark proof -> PROPOSE_DRAFT_PR
  const passingRun = runBoundedSpecialistReview({
    repoIdOrSlug: '01',
    benchmarkBeatsBaseline: true,
    windowsCompatible: true,
    measuredRamMb: 0,
  });
  assert.equal(passingRun.finalSupervisorDecision, 'PROPOSE_DRAFT_PR');
  assert.equal(passingRun.noOpDisciplineApplied, false);

  // Durable experiment failure memory prevents silent repeats
  let mem = buildEmptyExperimentMemory();
  assert.equal(hasPriorFailedExperiment(mem, 'promptfoo/promptfoo').repeated, false);
  mem = recordExperimentOutcome(mem, {
    candidateRepo: 'promptfoo/promptfoo',
    hypothesis: 'Test initial eval integration',
    outcome: 'rejected_noop',
    failureClass: 'no_baseline_improvement',
    environment: 'node22-local-8gb',
    measuredRamDeltaMb: 0,
    measuredLatencyDeltaMs: null,
    lessons: 'No measured improvement yet',
    nextHypothesis: 'Run full fixture benchmark first',
  });
  const check = hasPriorFailedExperiment(mem, 'promptfoo/promptfoo');
  assert.equal(check.repeated, true);
  assert.equal(check.lastFailure?.failureClass, 'no_baseline_improvement');
});
