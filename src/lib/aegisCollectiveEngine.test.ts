import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  ALLOWED_A2A_RPC_METHODS,
  assertSafeHttpsA2aPeerUrl,
  buildSproutA2aAgentCard,
  composeWasiWitPipeline,
  createA2aDelegationTask,
  createSeedAegisCollectiveState,
  DEFAULT_WASI_WIT_COMPONENTS,
  ingestBiTemporalFact,
  mintInTotoProvenanceEnvelope,
  queryBiTemporalGraph,
  routeTestTimeCompute,
  verifyInTotoProvenanceEnvelope,
} from './aegisCollectiveEngine.ts';

describe('Sprout-OS 8.0 — Aegis & Temporal Collective Engine', () => {
  it('1. Bi-Temporal Graph resolves contradictions without deleting history and supports time-travel queries (<3 MB)', () => {
    const seed = createSeedAegisCollectiveState('2026-12-15T00:00:00Z');

    // Current truth excludes superseded 2024 legacy SSE edge
    const current = queryBiTemporalGraph(seed.temporalEdges, {
      query: 'mcp transport spec',
      includeHistorical: false,
    });
    assert.equal(current.within3MbBudget, true);
    assert.ok(current.estimatedGraphRamKb < 3072);
    assert.ok(current.hits.length >= 1);
    assert.equal(current.hits[0].temporalStatus, 'CURRENT_TRUTH');
    assert.ok(current.hits.every((h) => h.edge.invalidatedAt === null));

    // Time-travel query as-of 2025-06-01 recovers the historical 2024 legacy SSE fact
    const historical = queryBiTemporalGraph(seed.temporalEdges, {
      query: 'mcp transport spec',
      asOfEventTime: '2025-06-01T00:00:00Z',
      includeHistorical: false,
    });
    assert.equal(historical.hits.length, 1);
    assert.equal(historical.hits[0].edge.edgeId, 'bte-mcp-2024');
    assert.equal(historical.hits[0].temporalStatus, 'HISTORICAL_AS_OF');

    // Ingesting a newer conflicting edge invalidates the 2026 edge and scrubs secrets
    const ingested = ingestBiTemporalFact(seed.temporalEdges, {
      subject: 'mcp_transport',
      predicate: 'recommended_spec',
      objectValue: 'MCP v3 Zero-Copy Frame (token ghp_1234567890abcdefghijklmnopqrstuvwxyz must be scrubbed)',
      eventTime: '2026-12-15T00:00:00Z',
      nowIso: '2026-12-15T00:00:00Z',
    });
    assert.equal(ingested.contradictionResolved, true);
    assert.equal(ingested.invalidatedEdges.length, 1);
    assert.equal(ingested.invalidatedEdges[0].edgeId, 'bte-mcp-2026');
    assert.equal(ingested.invalidatedEdges[0].invalidatedAt, '2026-12-15T00:00:00Z');
    assert.equal(ingested.invalidatedEdges[0].supersededByEdgeId, ingested.insertedEdge.edgeId);
    assert.ok(!ingested.insertedEdge.objectValue.includes('ghp_1234567890'));
  });

  it('2. in-toto / SLSA v1 Provenance Gate verifies clean envelopes and rejects tampered/over-RAM builds', () => {
    const env = mintInTotoProvenanceEnvelope({
      skillName: 'aegis-zero-trust-guard',
      artifactContent: 'export const guard = (mb: number) => mb <= 250;',
      sourceRepo: 'shaveeshjeshururun18-coder/sprout-os',
      verificationTier: 'PROOF_CERTIFIED',
      testsPassed: 42,
      testsTotal: 42,
      maxRamMbMeasured: 24,
      nowIso: '2026-12-15T00:00:00Z',
    });

    assert.equal(env._type, 'https://in-toto.io/Statement/v1');
    assert.equal(env.predicateType, 'https://slsa.dev/provenance/v1');
    assert.equal(env.predicate.runDetails.builder.slsaLevel, 'SLSA_BUILD_L3');

    const cleanReport = verifyInTotoProvenanceEnvelope(env);
    assert.equal(cleanReport.verdict, 'VERIFIED_TRUSTED');
    assert.equal(cleanReport.verificationTier, 'PROOF_CERTIFIED');
    assert.ok(cleanReport.checks.every((c) => c.passed));

    // Tampering with metadata invalidates canonical envelope SHA-256
    const tampered = structuredClone(env);
    tampered.predicate.runDetails.metadata.testsPassed = 0;
    const tamperedReport = verifyInTotoProvenanceEnvelope(tampered);
    assert.equal(tamperedReport.verdict, 'REJECTED_TAMPERED_ENVELOPE');
    assert.equal(tamperedReport.verificationTier, 'UNVERIFIED');

    // Subject SHA-256 mismatch is blocked
    const mismatchReport = verifyInTotoProvenanceEnvelope(env, {
      expectedSubjectSha256: '0'.repeat(64),
    });
    assert.equal(mismatchReport.verdict, 'REJECTED_DIGEST_MISMATCH');

    // Exceeding laptop RAM ceiling is blocked even when envelope signature is intact
    const overRamEnv = mintInTotoProvenanceEnvelope({
      skillName: 'bloated-skill',
      artifactContent: 'export const bloated = true;',
      sourceRepo: 'shaveeshjeshururun18-coder/sprout-os',
      verificationTier: 'TEST_GATED',
      testsPassed: 10,
      testsTotal: 10,
      maxRamMbMeasured: 480,
    });
    const overRamReport = verifyInTotoProvenanceEnvelope(overRamEnv, { maxAllowedRamMb: 250 });
    assert.equal(overRamReport.verdict, 'REJECTED_DIGEST_MISMATCH');
  });

  it('3. A2A Mesh publishes open Agent Card, allows safe HTTPS delegation, and blocks SSRF peer URLs', () => {
    const card = buildSproutA2aAgentCard('http://127.0.0.1:3000/');
    assert.equal(card.protocolVersion, '0.2.6');
    assert.equal(card.url, 'http://127.0.0.1:3000/a2a/rpc');
    assert.equal(card.capabilities.zeroHumanApprovalGate, true);
    assert.ok(card.skills.length >= 3);
    assert.equal(ALLOWED_A2A_RPC_METHODS.has('tasks/send'), true);
    assert.equal(ALLOWED_A2A_RPC_METHODS.has('system/exec'), false);

    // Safe HTTPS peer succeeds and flags tight-RAM offload (<1.5 GB free)
    const ok = createA2aDelegationTask([], {
      direction: 'outbound_sprout_to_peer',
      peerAgentName: 'lean4-cloud-prover.a2a',
      peerEndpointUrl: 'https://prover.sprout-mesh.example/a2a/rpc',
      skillId: 'formal_equivalence_verify',
      promptSummary: 'Verify theorem while local 8 GB laptop stays idle.',
      localFreeRamGb: 1.05,
    });
    assert.equal(ok.task.status, 'completed');
    assert.equal(ok.task.offloadedBecauseLocalRamTight, true);
    assert.match(ok.task.artifactReceiptSha256, /^[a-f0-9]{64}$/);

    // Unsafe HTTP, loopback, RFC1918, metadata IP, and .internal peers are blocked
    const unsafeUrls = [
      'http://prover.example.com/a2a/rpc',
      'https://localhost:3000/a2a/rpc',
      'https://127.0.0.1/a2a/rpc',
      'https://10.0.0.4/a2a/rpc',
      'https://169.254.169.254/latest/meta-data',
      'https://192.168.1.10/a2a/rpc',
      'https://metadata.google.internal/a2a/rpc',
    ];
    for (const url of unsafeUrls) {
      assert.throws(() => assertSafeHttpsA2aPeerUrl(url));
    }
  });

  it('4. Test-Time Compute Router uses FAST_SINGLE_PASS for easy queries and DEEP_BEST_OF_N_PRM for hard queries', () => {
    const fast = routeTestTimeCompute({
      query: 'Check cached MX130 q8_0 KV cache flag',
      uncertaintyScore: 0.1,
      touchedSystemsCount: 1,
      cachedSkillAvailable: true,
    });
    assert.equal(fast.routePath, 'FAST_SINGLE_PASS');
    assert.equal(fast.candidatesEvaluated, 1);
    assert.ok(fast.estimatedLatencyMs < 200);
    assert.ok(fast.localComputeSavedPct >= 80);

    const deep = routeTestTimeCompute({
      query: 'Formal distributed Lean 4 consensus migration across 4 subsystems',
      uncertaintyScore: 0.88,
      touchedSystemsCount: 4,
      cachedSkillAvailable: false,
    });
    assert.equal(deep.routePath, 'DEEP_BEST_OF_N_PRM');
    assert.equal(deep.candidatesEvaluated, 4);
    assert.equal(deep.winningCandidateId, 'ttc-pddl-verified');
    assert.ok(deep.traces.some((t) => !t.selected && t.steps.some((s) => !s.symbolicCheckPassed)));
  });

  it('5. WASI Component-Model typed WIT composition enforces interface contracts with 0 OS child processes', () => {
    const components = DEFAULT_WASI_WIT_COMPONENTS.map((c) => ({ ...c }));

    const valid = composeWasiWitPipeline(components, ['wit-sanitize', 'wit-temporal-index', 'wit-slsa-attest']);
    assert.equal(valid.contractValid, true);
    assert.equal(valid.verdict, 'COMPOSED_ZERO_COPY_OK');
    assert.equal(valid.within2MbPerComponent, true);
    assert.equal(valid.childOsProcessesSpawned, 0);
    assert.equal(valid.serializationOverheadBytes, 0);

    const mismatched = composeWasiWitPipeline(components, ['wit-sanitize', 'wit-slsa-attest']);
    assert.equal(mismatched.contractValid, false);
    assert.equal(mismatched.verdict, 'REJECTED_WIT_INTERFACE_MISMATCH');
    assert.match(mismatched.summary, /WIT contract mismatch/);
  });
});
