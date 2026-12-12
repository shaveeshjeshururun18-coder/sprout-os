import test from 'node:test';
import assert from 'node:assert/strict';
import {
  advanceControlledProposalAction,
  appendTamperEvidentAuditRecord,
  buildEmptyAuditStore,
  buildEmptyResearchVault,
  buildTypedCapabilityGraph,
  COMPETITIVE_RESEARCH_MATRIX,
  evaluateAdaptiveHardwareDecision,
  evaluateParameterLevelPolicy,
  evaluateUpgradeDefinitionOfDone,
  normalizeResearchUrl,
  runResearchPipeline,
  scoreRepositoryWithEvidence,
  seedControlledEvolutionProposals,
  validateControlledProposal,
  verifyAuditChainIntegrity,
  type ResearchSourceRecord,
} from './intelligenceUpgrade';
import type { RevocationStore } from './securityOpsEngine';
import type { PendingApprovalRecord } from './runtimePolicyEngine';
import type { TreeFile } from './types';

// ── 1. DISCOVERY & RESEARCH VAULT TESTS (Spec §13) ──────────────────────────

test('Discovery: deduplicates identical sources, preserves references, detects source changes, rejects invalid URLs, and redacts secrets', () => {
  let vault = buildEmptyResearchVault('2026-12-11T00:00:00Z');

  // Invalid / loopback SSRF URL rejected cleanly
  const bad = runResearchPipeline(vault, {
    url: 'http://127.0.0.1:8080/internal-admin',
    title: 'Localhost',
  });
  assert.equal(bad.action, 'rejected_invalid');
  assert.equal(bad.store.records.length, 0);

  // Ingest valid repo containing an accidental secret token -> secret MUST be redacted before storage
  const first = runResearchPipeline(vault, {
    url: 'https://github.com/mcptrust/mcptrust',
    title: 'MCPTrust',
    versionOrCommit: 'v1.0.0',
    license: 'Apache-2.0',
    rawContent: 'Signed lockfiles tool. Accidental leak ghp_1234567890abcdefghij1234567890abcd should never persist.',
    extractedCapabilities: ['Signed capability lockfiles', 'Contract drift detection'],
    architectureAndTech: ['Go CLI'],
    estimatedRamMb: 20,
    discoveryReference: 'Run 1',
    nowIso: '2026-12-11T01:00:00Z',
  });
  assert.equal(first.action, 'created');
  assert.ok(first.record);
  assert.equal(first.record.secretsRedactedCount >= 1, true);
  assert.ok(!JSON.stringify(first.record).includes('ghp_1234567890abcdefghij'));
  // Secret redaction triggers a security warning so it stays ANALYZED rather than auto-APPROVED
  assert.equal(first.record.status, 'ANALYZED');
  vault = first.store;

  // Clean, well-evidenced source with no leaked secrets reaches APPROVED
  const cleanApproved = runResearchPipeline(vault, {
    url: 'https://github.com/samsgates/mcp-shield-runtime',
    title: 'MCP Shield Runtime',
    versionOrCommit: 'v1.2.0',
    license: 'MIT',
    rawContent: 'Parameter-level policy engine with security model, unit test suite, and tamper-evident audit logging.',
    extractedCapabilities: ['Parameter-level policies', 'Approval queues', 'Tamper-evident logs'],
    architectureAndTech: ['TypeScript'],
    estimatedRamMb: 25,
    discoveryReference: 'Run 1 Clean',
    nowIso: '2026-12-11T01:30:00Z',
  });
  assert.equal(cleanApproved.action, 'created');
  assert.equal(cleanApproved.record?.status, 'APPROVED');
  assert.ok((cleanApproved.record?.evidenceScore ?? 0) >= 70);
  vault = cleanApproved.store;

  // Re-ingest identical content -> deduplicated without reprocessing, preserving new discovery reference
  const dup = runResearchPipeline(vault, {
    url: 'https://github.com/mcptrust/mcptrust/',
    title: 'MCPTrust',
    versionOrCommit: 'v1.0.0',
    license: 'Apache-2.0',
    rawContent: 'Signed lockfiles tool. Accidental leak ghp_1234567890abcdefghij1234567890abcd should never persist.',
    extractedCapabilities: ['Signed capability lockfiles', 'Contract drift detection'],
    architectureAndTech: ['Go CLI'],
    estimatedRamMb: 20,
    discoveryReference: 'Run 2',
    nowIso: '2026-12-11T02:00:00Z',
  });
  assert.equal(dup.action, 'deduplicated_unchanged');
  assert.equal(dup.store.records.length, 2);
  assert.deepEqual(dup.record?.discoveryReferences, ['Run 1', 'Run 2']);
  vault = dup.store;

  // Upstream version/content change -> detected & previous digest archived in version history
  const changed = runResearchPipeline(vault, {
    url: 'https://github.com/mcptrust/mcptrust',
    title: 'MCPTrust',
    versionOrCommit: 'v1.1.0',
    license: 'Apache-2.0',
    rawContent: 'Signed lockfiles v1.1 with new Ed25519 attestation checks and test suite.',
    extractedCapabilities: ['Signed capability lockfiles', 'Contract drift detection', 'Ed25519 attestation'],
    architectureAndTech: ['Go CLI'],
    estimatedRamMb: 20,
    discoveryReference: 'Run 3',
    nowIso: '2026-12-11T03:00:00Z',
  });
  assert.equal(changed.action, 'updated_source_changed');
  assert.equal(changed.record?.changeDetected, true);
  assert.equal(changed.record?.previousDigests.length, 1);
  assert.equal(changed.record?.versionOrCommit, 'v1.1.0');

  // Heavy GPU repo is rejected for local hardware budget BUT retained in vault (§6.3)
  const heavy = runResearchPipeline(changed.store, {
    url: 'https://github.com/example/heavy-cuda-vllm',
    title: 'Heavy CUDA Stack',
    license: 'MIT',
    rawContent: 'Requires CUDA and PyTorch vllm cluster.',
    estimatedRamMb: 4200,
    requiresGpu: true,
    nowIso: '2026-12-11T04:00:00Z',
  });
  assert.equal(heavy.record?.status, 'REJECTED');
  assert.equal(heavy.store.records.length, 3);
});

test('Research URL admission: rejects non-public IPv4/IPv6, reserved ranges, local hosts, and embedded credentials', () => {
  const rejected = [
    'http://127.0.0.1/admin',
    'http://10.0.0.8/private',
    'http://172.16.0.1/private',
    'http://172.31.255.254/private',
    'http://192.168.1.2/private',
    'http://169.254.169.254/latest/meta-data',
    'http://100.64.0.1/cgnat',
    'http://192.0.2.1/documentation',
    'http://198.51.100.2/documentation',
    'http://203.0.113.9/documentation',
    'http://224.0.0.1/multicast',
    'http://[::1]/admin',
    'http://[fc00::1]/private',
    'http://[fe80::1]/link-local',
    'http://[ff02::1]/multicast',
    'http://[2001:db8::1]/documentation',
    'http://[2001:0::1]/teredo',
    'http://[2001:0000::1]/teredo-expanded',
    'http://[2001:2::1]/benchmark',
    'http://[2001:10::1]/orchid',
    'http://[2001:20::1]/orchid2',
    'http://[2002:c000:0201::1]/6to4',
    'http://[3fff::1]/rfc9637-doc',
    'http://[::ffff:127.0.0.1]/ipv4-mapped',
    'https://user:password@example.com/private',
    'http://printer.local/admin',
    'http://host.localhost/admin',
  ];

  for (const url of rejected) {
    const result = normalizeResearchUrl(url);
    assert.equal(result.valid, false, `Expected URL to be rejected: ${url}`);
  }

  const accepted = [
    'https://github.com/modelcontextprotocol/typescript-sdk',
    'https://example.com/docs',
    'https://[2606:4700:4700::1111]/',
  ];
  for (const url of accepted) {
    const result = normalizeResearchUrl(url);
    assert.equal(result.valid, true, `Expected public URL to be accepted: ${url}`);
  }
});

test('Research source classification: accepts genuine provider domains and rejects lookalike suffixes', () => {
  const legitimate: Array<[string, string]> = [
    ['https://github.com/openai/openai', 'github'],
    ['https://m.youtube.com/watch?v=abc123', 'youtube'],
    ['https://youtu.be/abc123', 'youtube'],
    ['https://export.arxiv.org/abs/1234.5678', 'research'],
    ['https://api.openalex.org/works', 'research'],
    ['https://dx.doi.org/10.1000/example', 'research'],
    ['https://github.com./openai/openai', 'github'],
  ];

  for (const [url, expectedType] of legitimate) {
    const result = normalizeResearchUrl(url);
    assert.equal(result.valid, true, `Expected valid source URL: ${url}`);
    assert.equal(result.sourceType, expectedType, `Unexpected classification for ${url}`);
  }

  const lookalikes = [
    'https://youtube.com.attacker.example/watch?v=abc123',
    'https://notyoutube.com/watch?v=abc123',
    'https://arxiv.org.attacker.example/abs/1234.5678',
    'https://openalex.org.attacker.example/works',
    'https://doi.org.attacker.example/10.1000/example',
  ];

  for (const url of lookalikes) {
    const result = normalizeResearchUrl(url);
    assert.equal(result.valid, true, `Lookalike URL remains an ordinary public URL: ${url}`);
    assert.equal(result.sourceType, 'documentation', `Lookalike domain was over-trusted: ${url}`);
  }
});

test('Research freshness: scores only validated upstream timestamps/ages and never rewards invalid or future dates', () => {
  const common = {
    url: 'https://github.com/example/freshness-fixture',
    title: 'Freshness Fixture',
    versionOrCommit: 'abc123',
    license: 'MIT',
    rawContent: 'Security model, tests, CI, integration adapter, and clear capabilities.',
    extractedCapabilities: ['capability one', 'capability two'],
    architectureAndTech: ['TypeScript adapter'],
    estimatedRamMb: 40,
    nowIso: '2026-12-11T00:00:00Z',
  };

  const fresh = runResearchPipeline(buildEmptyResearchVault(common.nowIso), {
    ...common,
    sourceUpdatedAt: '2026-12-06T00:00:00Z',
  });
  assert.equal(fresh.record?.sourceUpdatedAt, '2026-12-06T00:00:00.000Z');
  assert.equal(fresh.record?.daysSinceLastUpdate, 5);

  const unknown = runResearchPipeline(buildEmptyResearchVault(common.nowIso), common);
  const invalid = runResearchPipeline(buildEmptyResearchVault(common.nowIso), {
    ...common,
    sourceUpdatedAt: 'not-a-date',
  });
  const future = runResearchPipeline(buildEmptyResearchVault(common.nowIso), {
    ...common,
    sourceUpdatedAt: '2026-12-12T00:00:00Z',
  });
  const impossibleCalendarDate = runResearchPipeline(buildEmptyResearchVault(common.nowIso), {
    ...common,
    sourceUpdatedAt: '2026-02-31T00:00:00Z',
  });
  const negativeAge = runResearchPipeline(buildEmptyResearchVault(common.nowIso), {
    ...common,
    url: 'https://github.com/example/invalid-age-check',
    daysSinceLastUpdate: -1,
  });

  assert.equal(unknown.record?.daysSinceLastUpdate ?? null, null);
  assert.equal(invalid.record?.sourceUpdatedAt ?? null, null);
  assert.equal(invalid.record?.daysSinceLastUpdate ?? null, null);
  assert.equal(future.record?.sourceUpdatedAt ?? null, null);
  assert.equal(future.record?.daysSinceLastUpdate ?? null, null);
  assert.equal(impossibleCalendarDate.record?.sourceUpdatedAt ?? null, null);
  assert.equal(impossibleCalendarDate.record?.daysSinceLastUpdate ?? null, null);
  assert.equal(impossibleCalendarDate.record?.evidenceScore, unknown.record?.evidenceScore);
  assert.equal(invalid.record?.evidenceScore, unknown.record?.evidenceScore);
  assert.equal(future.record?.evidenceScore, unknown.record?.evidenceScore);
  assert.ok(negativeAge.record?.compatibilityFindings.some((f) => f.includes('age is invalid')));
  assert.equal(negativeAge.record?.evidenceScore, unknown.record?.evidenceScore);
  assert.ok((fresh.record?.evidenceScore ?? 0) > (unknown.record?.evidenceScore ?? 0));

  const stale = runResearchPipeline(buildEmptyResearchVault(common.nowIso), {
    ...common,
    sourceUpdatedAt: '2025-12-10T00:00:00Z',
  });
  assert.equal(stale.record?.daysSinceLastUpdate, 366);
  assert.ok((stale.record?.evidenceScore ?? 0) < (unknown.record?.evidenceScore ?? 0));

  const numericFresh = runResearchPipeline(buildEmptyResearchVault(common.nowIso), {
    ...common,
    url: 'https://github.com/example/numeric-fresh',
    daysSinceLastUpdate: 12,
  });
  const scoreOf = (record: ResearchSourceRecord | null) => record?.evidenceScore ?? 0;
  assert.ok(scoreOf(numericFresh.record) > scoreOf(stale.record));
});

test('Repository Scoring & Knowledge Graph: never treats missing evidence as perfect score and emits typed edges', () => {
  const missingInfoScore = scoreRepositoryWithEvidence({
    name: 'unknown-repo',
    license: null,
    hasSecurityModel: null,
    blockingFindingsCount: 0,
    warningFindingsCount: 0,
    capabilitiesCount: null,
    hasTests: null,
    hasCommitPin: null,
    estimatedRamMb: null,
    requiresDocker: null,
    requiresGpu: null,
    daysSinceLastUpdate: null,
    hasClearIntegrationPath: null,
  });
  assert.ok(missingInfoScore.totalScore < 45, `missing info should never get high score, got ${missingInfoScore.totalScore}`);
  assert.equal(missingInfoScore.evidenceConfidence, 0);
  assert.equal(missingInfoScore.confidenceTier, 'low');
  assert.ok(missingInfoScore.missingEvidence.length >= 6);

  const wellEvidenced = scoreRepositoryWithEvidence({
    name: 'verified-tool',
    license: 'MIT',
    hasSecurityModel: true,
    blockingFindingsCount: 0,
    warningFindingsCount: 0,
    capabilitiesCount: 4,
    hasTests: true,
    hasCommitPin: true,
    estimatedRamMb: 0,
    requiresDocker: false,
    requiresGpu: false,
    daysSinceLastUpdate: 5,
    hasClearIntegrationPath: true,
  });
  assert.ok(wellEvidenced.totalScore >= 90);
  assert.equal(wellEvidenced.evidenceConfidence, 100);
  assert.equal(wellEvidenced.confidenceTier, 'high');
  assert.equal(COMPETITIVE_RESEARCH_MATRIX.length, 7);

  // Build typed capability graph
  const minimalTree: TreeFile = {
    schema_version: 1,
    updated_at: '2026-12-11T00:00:00Z',
    env: {
      total_ram_gb: 8,
      free_ram_gb: 3.2,
      vram_gb: 2,
      disk_e_free_gb: 40,
      active_mcps_count: 3,
      installed_plugins_count: 1,
      installed_skills_count: 4,
    },
    counts: {
      ALREADY_LIVE: 1,
      REPLACE_CANDIDATE: 1,
      AUTO_GRAFT: 0,
      STAGE_ON_DEMAND: 0,
      SKIP_OVERLAP: 1,
      REJECT_HW_OR_RISK: 1,
    },
    nodes: [
      {
        canonical_id: 'github.com/org/live-skill',
        name: 'live-skill',
        url: 'https://github.com/org/live-skill',
        branch: 'docs',
        integration_type: 'skill',
        ram_footprint_mb: 0,
        total_score: 92,
        license: 'MIT',
        verdict: 'ALREADY_LIVE',
        verdict_reason: 'Active',
        action_hint: 'Active',
        graft: null,
      },
      {
        canonical_id: 'github.com/org/better-skill',
        name: 'better-skill',
        url: 'https://github.com/org/better-skill',
        branch: 'docs',
        integration_type: 'skill',
        ram_footprint_mb: 0,
        total_score: 97,
        license: 'MIT',
        verdict: 'REPLACE_CANDIDATE',
        verdict_reason: 'Higher score',
        action_hint: 'Swap',
        replaces_id: 'github.com/org/live-skill',
        graft: null,
      },
      {
        canonical_id: 'github.com/org/dup-skill',
        name: 'dup-skill',
        url: 'https://github.com/org/dup-skill',
        branch: 'docs',
        integration_type: 'skill',
        ram_footprint_mb: 0,
        total_score: 70,
        license: 'MIT',
        verdict: 'SKIP_OVERLAP',
        verdict_reason: 'Overlaps live-skill',
        action_hint: 'Skip',
        graft: null,
      },
      {
        canonical_id: 'github.com/org/heavy-server',
        name: 'heavy-server',
        url: 'https://github.com/org/heavy-server',
        branch: 'models_router',
        integration_type: 'mcp_stdio',
        ram_footprint_mb: 3500,
        total_score: 60,
        license: 'MIT',
        verdict: 'REJECT_HW_OR_RISK',
        verdict_reason: 'Exceeds 8 GB host RAM',
        action_hint: 'Reject',
        graft: null,
      },
    ],
  };

  const graph = buildTypedCapabilityGraph({
    tree: minimalTree,
    vault: buildEmptyResearchVault('2026-12-11T00:00:00Z'),
    activeMcpServers: {
      github: {
        type: 'stdio',
        command: 'npx',
        args: ['-y', '@modelcontextprotocol/server-github'],
        ramEstimateMb: 90,
      },
    },
    hostRamGb: 8,
  });
  assert.ok(graph.edges.some((e) => e.relation === 'REPLACES'));
  assert.ok(graph.edges.some((e) => e.relation === 'CONFLICTS_WITH'));
  assert.ok(graph.edges.some((e) => e.relation === 'VERIFIED_BY'));
  assert.equal(graph.counts.duplicatesDetected, 1);
  assert.equal(graph.counts.upgradeOpportunities, 1);
});

// ── 2. SECURITY INTELLIGENCE CENTRE TESTS (Spec §13) ────────────────────────

test('Security: tamper-evident SHA-256 audit ledger detects modifications; parameter policy enforces kill switch, expiry, revocation & path containment', () => {
  let audit = buildEmptyAuditStore('2026-12-11T00:00:00Z');
  audit = appendTamperEvidentAuditRecord(audit, {
    actor: 'operator',
    action: 'ingest_source',
    target: 'mcptrust/mcptrust',
    outcome: 'approved',
    detail: 'Ingested cleanly with token ghp_1234567890abcdefghij1234567890abcd redacted',
    nowIso: '2026-12-11T00:01:00Z',
  });
  audit = appendTamperEvidentAuditRecord(audit, {
    actor: 'operator',
    action: 'verify_lockfile',
    target: 'docs/discovery/intake_lockfile.json',
    outcome: 'verified',
    detail: 'All hashes match',
    nowIso: '2026-12-11T00:02:00Z',
  });

  // Secret redacted in audit detail
  assert.ok(!audit.records[0].detail.includes('ghp_1234567890abcdefghij'));
  assert.equal(verifyAuditChainIntegrity(audit).valid, true);

  // Tamper with record #0 -> chain integrity MUST fail at index 0
  const tampered = {
    ...audit,
    records: audit.records.map((r, i) => (i === 0 ? { ...r, detail: 'Tampered record' } : r)),
  };
  const tamperCheck = verifyAuditChainIntegrity(tampered);
  assert.equal(tamperCheck.valid, false);
  assert.equal(tamperCheck.brokenAtIndex, 0);

  // Parameter policy: kill switch blocks execution
  const killBlocked = evaluateParameterLevelPolicy({
    toolName: 'read_file',
    args: { path: 'README.md' },
    workspaceRoot: '/app',
    killSwitchActive: true,
    revocations: null,
  });
  assert.equal(killBlocked.allowed, false);
  assert.equal(killBlocked.violatedRule, 'emergency_kill_switch');

  // Parameter policy: path traversal blocked
  const traversalBlocked = evaluateParameterLevelPolicy({
    toolName: 'read_file',
    args: { path: '../../etc/passwd' },
    workspaceRoot: '/app',
    killSwitchActive: false,
    revocations: null,
  });
  assert.equal(traversalBlocked.allowed, false);
  assert.equal(traversalBlocked.violatedRule, 'parameter_path_containment');

  // Parameter policy: expired approval fails closed
  const expiredApproval: PendingApprovalRecord = {
    id: 'apr-1',
    toolName: 'write_file',
    tier: 'WORKSPACE_WRITE',
    declared: true,
    args: {},
    argsPrettyJson: '{}',
    callDigestSha256: 'a'.repeat(64),
    riskScore: 40,
    reasons: [],
    status: 'approved',
    createdAt: '2026-12-10T00:00:00Z',
    decidedAt: '2026-12-10T00:01:00Z',
    expiresAt: '2026-12-10T00:15:00Z',
  };
  const expiredRes = evaluateParameterLevelPolicy({
    toolName: 'write_file',
    args: { path: 'docs/out.md' },
    workspaceRoot: '/app',
    killSwitchActive: false,
    revocations: null,
    approval: expiredApproval,
    nowMs: Date.parse('2026-12-11T00:00:00Z'),
  });
  assert.equal(expiredRes.allowed, false);
  assert.equal(expiredRes.violatedRule, 'approval_expired_or_unapproved');

  // Parameter policy: revocation propagation blocks revoked tool
  const revStore: RevocationStore = {
    schema_version: 1,
    updated_at: '2026-12-11T00:00:00Z',
    entries: [
      {
        id: 'rev-tool',
        targetType: 'tool',
        targetId: 'scrape_url',
        reason: 'Compromised endpoint',
        revokedAt: '2026-12-11T00:00:00Z',
        revokedBy: 'operator',
        active: true,
        restoredAt: null,
      },
    ],
  };
  const revBlocked = evaluateParameterLevelPolicy({
    toolName: 'scrape_url',
    args: { url: 'https://example.com' },
    workspaceRoot: '/app',
    killSwitchActive: false,
    revocations: revStore,
  });
  assert.equal(revBlocked.allowed, false);
  assert.equal(revBlocked.violatedRule, 'revocation_propagation');
});

// ── 3. ADAPTIVE HARDWARE INTELLIGENCE TESTS (Spec §13) ──────────────────────

test('Hardware: enforces five-server ceiling, idle hibernation, low-memory deferral, and honest unavailable telemetry', () => {
  // Five-server ceiling -> REJECT
  const ceiling = evaluateAdaptiveHardwareDecision({
    workloadName: 'extra-stdio-mcp',
    workloadKind: 'stdio_mcp',
    estimatedRamMb: 80,
    telemetry: {
      availableRamGb: 3.5,
      totalRamGb: 8,
      processRssMb: 120,
      cpuUtilizationPct: 18,
      gpuAvailable: false,
      gpuVramGb: null,
      activeStdioMcpCount: 5,
      maxStdioMcpCeiling: 5,
      diskFreeGb: 50,
      backgroundResearchRunning: false,
      telemetryConfidence: 'measured',
    },
  });
  assert.equal(ceiling.decision, 'REJECT');
  assert.ok(ceiling.reason.includes('5/5'));

  // Idle stdio MCP -> HIBERNATE
  const idle = evaluateAdaptiveHardwareDecision({
    workloadName: 'idle-mcp',
    workloadKind: 'stdio_mcp',
    estimatedRamMb: 90,
    idleMinutes: 20,
    telemetry: {
      availableRamGb: 3.0,
      totalRamGb: 8,
      processRssMb: 90,
      cpuUtilizationPct: 12,
      gpuAvailable: null,
      gpuVramGb: null,
      activeStdioMcpCount: 3,
      maxStdioMcpCeiling: 5,
      diskFreeGb: 40,
      backgroundResearchRunning: false,
      telemetryConfidence: 'measured',
    },
  });
  assert.equal(idle.decision, 'HIBERNATE');

  // Low memory -> DEFER background research & pause batches
  const lowMem = evaluateAdaptiveHardwareDecision({
    workloadName: 'daily-research-batch',
    workloadKind: 'background_research',
    estimatedRamMb: 120,
    telemetry: {
      availableRamGb: 0.65,
      totalRamGb: 8,
      processRssMb: 350,
      cpuUtilizationPct: null,
      gpuAvailable: null,
      gpuVramGb: null,
      activeStdioMcpCount: 3,
      maxStdioMcpCeiling: 5,
      diskFreeGb: 40,
      backgroundResearchRunning: true,
      telemetryConfidence: 'partial',
    },
  });
  assert.equal(lowMem.decision, 'DEFER');
  assert.equal(lowMem.pauseBackgroundResearch, true);
  assert.ok(lowMem.telemetryHonestyNotes.some((n) => n.includes('CPU utilization is unavailable')));

  // Unavailable RAM telemetry -> DEFER memory-sensitive workload conservatively
  const unavailRam = evaluateAdaptiveHardwareDecision({
    workloadName: 'local-model-run',
    workloadKind: 'local_model',
    estimatedRamMb: 1200,
    telemetry: {
      availableRamGb: null,
      totalRamGb: 8,
      processRssMb: null,
      cpuUtilizationPct: null,
      gpuAvailable: null,
      gpuVramGb: null,
      activeStdioMcpCount: 2,
      maxStdioMcpCeiling: 5,
      diskFreeGb: null,
      backgroundResearchRunning: false,
      telemetryConfidence: 'unavailable',
    },
  });
  assert.equal(unavailRam.decision, 'DEFER');
});

// ── 4. CONTROLLED SELF-EVOLUTION TESTS (Spec §13) ───────────────────────────

test('Evolution: validates all 9 proposal fields, enforces branch isolation, blocks unapproved merge (hard stop), and requires rollback verification', () => {
  // Invalid proposal missing fields & targeting main branch
  const invalid = validateControlledProposal({
    title: 'Bad Proposal',
    branchName: 'main',
    problemStatement: '',
    evidence: [],
  });
  assert.equal(invalid.valid, false);
  assert.ok(invalid.missingFields.length >= 7);
  assert.ok(invalid.errors.some((e) => e.includes('sprout-evo/')));

  const seeded = seedControlledEvolutionProposals('2026-12-11T00:00:00Z');
  const prop = seeded.proposals[1]; // rollbackVerified = false, humanApproved = false

  // Hard stop: merge without human approval MUST fail
  const blockedUnapproved = advanceControlledProposalAction(prop, 'merge', 'autopilot');
  assert.equal(blockedUnapproved.ok, false);
  assert.ok(blockedUnapproved.reason.includes('HARD STOP'));

  // Test failure blocks approval
  const failingTestProp = { ...prop, testResults: { passed: false, summary: '2 tests failed' } };
  const blockedFailedTest = advanceControlledProposalAction(failingTestProp, 'approve', 'operator');
  assert.equal(blockedFailedTest.ok, false);

  // Approve -> still blocked on merge until rollback is verified
  const approved = advanceControlledProposalAction(prop, 'approve', 'operator');
  assert.equal(approved.ok, true);
  assert.equal(approved.proposal.humanApproved, true);

  const blockedNoRollback = advanceControlledProposalAction(approved.proposal, 'merge', 'operator');
  assert.equal(blockedNoRollback.ok, false);
  assert.ok(blockedNoRollback.reason.includes('rollback'));

  // Verify rollback -> now merge succeeds cleanly
  const rollbackOk = advanceControlledProposalAction(approved.proposal, 'verify_rollback', 'operator');
  assert.equal(rollbackOk.ok, true);
  assert.equal(rollbackOk.proposal.rollbackVerified, true);

  const merged = advanceControlledProposalAction(rollbackOk.proposal, 'merge', 'operator');
  assert.equal(merged.ok, true);
  assert.equal(merged.proposal.status, 'merged');

  // Verify Definition of Done evaluator reports all 12 criteria
  const dod = evaluateUpgradeDefinitionOfDone({
    vault: buildEmptyResearchVault('2026-12-11T00:00:00Z'),
    auditVerification: verifyAuditChainIntegrity(buildEmptyAuditStore()),
    activeStdioCount: 3,
    maxStdioCeiling: 5,
    proposals: [merged.proposal],
    hibernationSupported: true,
  });
  assert.equal(dod.length, 12);
});
