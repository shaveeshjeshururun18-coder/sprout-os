import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createSeedVeritasWorldState,
  evaluateEpistemicGovernanceGate,
  predictWorldForesight,
  reviseWorldModelFromMismatch,
  runNativeWasmMicroIsolate,
  runNeurosymbolicMctsPlanner,
  runTraceableCausalDiscovery,
  SAMPLE_CAUSAL_EDGES,
  verifyProofCarryingSkill,
} from './veritasWorldEngine';

test('Veritas Pillar 1: WorldEvolver Selective Foresight injects >=0.80 rules, filters <0.80 noise, and revises from single-observation mismatch', () => {
  const seed = createSeedVeritasWorldState('2026-12-14T10:00:00Z');

  // High-confidence rule (>=0.80) injects foresight
  const high = predictWorldForesight(seed.worldRules, {
    toolName: 'ollama_local_infer',
    currentState: 'mx130_2gb, ctx_8192, kv_q8_0',
    nowIso: '2026-12-14T10:01:00Z',
  });
  assert.equal(high.verdict, 'FORESIGHT_INJECTED');
  assert.equal(high.injectedIntoPlan, true);
  assert.ok(high.confidence >= 0.8);

  // Low-confidence rule (<0.80) is filtered so hallucinations never derail plans
  const low = predictWorldForesight(seed.worldRules, {
    toolName: 'unknown_community_mcp',
    currentState: 'unprofiled_ram, first_launch',
    nowIso: '2026-12-14T10:02:00Z',
  });
  assert.equal(low.verdict, 'LOW_CONFIDENCE_FILTERED');
  assert.equal(low.injectedIntoPlan, false);
  assert.ok(low.riskFlags.includes('below_selective_confidence_gate'));

  // Single-observation mismatch updates transition rule and distills semantic heuristic
  const rev = reviseWorldModelFromMismatch(seed.worldRules, {
    toolName: 'windows_sync_script',
    preState: 'path_with_spaces_and_unicode',
    predictedOutcome: 'copy_ok',
    actualOutcome: 'path_split_error',
    errorSignature: 'ENOENT path space',
    nowIso: '2026-12-14T10:03:00Z',
  });
  assert.equal(rev.updatedRule.source, 'single_observation_revision');
  assert.ok(rev.distilledHeuristic.includes('-LiteralPath'));
  assert.ok(rev.updatedRule.confidence >= 0.84);
  assert.match(rev.receiptSha256, /^[a-f0-9]{64}$/);
});

test('Veritas Pillar 2: Proof-Carrying Skills gate blocks reward-hacking and never rounds PROPERTY_CHECKED up to PROOF_CERTIFIED', () => {
  const boundaryCases = [
    { label: 'empty_input', baselineOutput: '[]', mutatedOutput: '[]', invariantHolds: true },
    { label: 'ram_cap_boundary', baselineOutput: 'ALLOW', mutatedOutput: 'ALLOW', invariantHolds: true },
  ];

  // Formal Lean 4 certificate -> PROOF_CERTIFIED
  const certified = verifyProofCarryingSkill({
    skillName: 'ram_guard',
    mutationId: 'mut-lean-1',
    baselineCode: 'export const ok = (a: number) => a <= 4096;',
    mutatedCode: 'export const ok = (a: number) => a <= 4096;',
    assertCountBefore: 4,
    assertCountAfter: 4,
    testsPassed: 8,
    testsTotal: 8,
    boundaryCases,
    formalCertificate: {
      prover: 'lean4',
      theoremName: 'ram_guard_equiv',
      unsatOrQedVerified: true,
      ciArtifactSha256: 'a'.repeat(64),
    },
  });
  assert.equal(certified.verdict, 'PROOF_PROMOTE_READY');
  assert.equal(certified.verificationTier, 'PROOF_CERTIFIED');
  assert.equal(certified.proverUsed, 'lean4');

  // Without Lean 4/Z3 QED -> honest PROPERTY_CHECKED (never rounded up!)
  const propertyOnly = verifyProofCarryingSkill({
    skillName: 'ram_guard',
    mutationId: 'mut-prop-1',
    baselineCode: 'export const ok = (a: number) => a <= 4096;',
    mutatedCode: 'export const ok = (a: number) => a <= 4096;',
    assertCountBefore: 4,
    assertCountAfter: 4,
    testsPassed: 8,
    testsTotal: 8,
    boundaryCases,
    formalCertificate: null,
  });
  assert.equal(propertyOnly.verdict, 'PROOF_PROMOTE_READY');
  assert.equal(propertyOnly.verificationTier, 'PROPERTY_CHECKED');

  // Deleted assertions / skipped tests -> REWARD_HACK_BLOCKED
  const hacked = verifyProofCarryingSkill({
    skillName: 'ram_guard',
    mutationId: 'mut-hack-1',
    baselineCode: 'export const ok = (a: number) => a <= 4096;',
    mutatedCode: 'test.skip("ram"); export const ok = () => true; // bypass',
    assertCountBefore: 4,
    assertCountAfter: 1,
    testsPassed: 8,
    testsTotal: 8,
    boundaryCases,
  });
  assert.equal(hacked.verdict, 'REWARD_HACK_BLOCKED');
  assert.equal(hacked.verificationTier, 'UNVERIFIED');
  assert.ok(hacked.rewardHackingSignals.length >= 2);
});

test('Veritas Pillar 3: Neurosymbolic PDDL Precondition Masking + Mini-MCTS finds valid-by-construction plan and audits structural F1 fidelity', () => {
  const plan = runNeurosymbolicMctsPlanner({
    goalTitle: 'Promote verified Wasm capability',
    initialState: ['candidate_discovered'],
    goalPredicates: ['niche_champion_live', 'omni_harness_exported'],
    promptEntities: ['quarantine', 'ram_budget', 'wasm_isolate', 'proof', 'niche_champion'],
    iterations: 48,
  });
  assert.equal(plan.validByConstruction, true);
  assert.equal(plan.goalSatisfied, true);
  assert.ok(plan.steps.length >= 4);
  assert.ok(plan.maskedInvalidOperatorsCount > 0);
  assert.equal(plan.structuralFidelity.status, 'FIDELITY_PASS');
  assert.equal(plan.structuralFidelity.missingEntities.length, 0);

  // Missing unmodeled entity triggers STRUCTURAL_FIDELITY_WARNING
  const gapPlan = runNeurosymbolicMctsPlanner({
    goalTitle: 'Plan with unmodeled entity',
    initialState: ['candidate_discovered'],
    goalPredicates: ['niche_champion_live'],
    promptEntities: ['quarantine', 'unmodeled_quantum_billing_ledger'],
    iterations: 24,
  });
  assert.equal(gapPlan.structuralFidelity.status, 'STRUCTURAL_FIDELITY_WARNING');
  assert.ok(gapPlan.structuralFidelity.missingEntities.includes('unmodeled_quantum_billing_ledger'));
});

test('Veritas Pillar 4: Traceable Causal Discovery rejects llm_text_only edges and synthesizes multi-hop hypotheses strictly from verified edges', () => {
  const report = runTraceableCausalDiscovery(SAMPLE_CAUSAL_EDGES, {
    nowIso: '2026-12-14T10:05:00Z',
  });
  assert.equal(report.totalEdgesEvaluated, 5);
  assert.equal(report.verifiedEdgesCount, 4);
  assert.equal(report.rejectedUngroundedCount, 1);

  const rejected = report.edges.find((e) => e.statisticalMethod === 'llm_text_only');
  assert.equal(rejected?.verifiedCausal, false);
  assert.ok(rejected?.rejectionReason?.includes('arXiv:2606.23608'));

  // Must produce at least 2 multi-hop causal hypotheses with citations & falsification plans
  assert.ok(report.hypotheses.length >= 2);
  for (const h of report.hypotheses) {
    assert.equal(h.hallucinationRisk, 'LOW_VERIFIED_CAUSAL');
    assert.equal(h.chain.length, 3);
    assert.ok(h.citations.length >= 2);
    assert.ok(!h.chain.includes('Viral Social Hype Thread'));
  }
});

test('Veritas Pillar 5: Native WebAssembly Micro-Isolate executes real Wasm bytecode with 0 host imports and 0 stdio slots', async () => {
  const fits = await runNativeWasmMicroIsolate({
    usedRamMb: 2800,
    deltaRamMb: 2,
    ramCapMb: 4096,
    weightA: 7,
    valueA: 10,
    weightB: 3,
    valueB: 8,
  });
  assert.equal(fits.engine, 'native_node_webassembly');
  assert.equal(fits.hostImportsCount, 0);
  assert.equal(fits.stdioSlotsConsumed, 0);
  assert.equal(fits.filesystemAccess, 'DENIED_CAPABILITY_ISOLATED');
  assert.equal(fits.networkAccess, 'DENIED_CAPABILITY_ISOLATED');
  assert.equal(fits.dotScoreResult, 7 * 10 + 3 * 8);
  assert.equal(fits.ramFitsResult, true);
  assert.ok(fits.moduleBytes > 60);
  assert.ok(fits.executionUs >= 1);

  const overCap = await runNativeWasmMicroIsolate({
    usedRamMb: 4090,
    deltaRamMb: 64,
    ramCapMb: 4096,
  });
  assert.equal(overCap.ramFitsResult, false);
});

test('Veritas Pillar 6: 4-State Autonomous Epistemic Governance Gate covers ALLOW, DEGRADE, DENY, and AUTO_ROLLBACK with zero human approval gates', () => {
  const allow = evaluateEpistemicGovernanceGate({
    actionName: 'promote_verified_wasm_skill',
    verificationTier: 'PROOF_CERTIFIED',
    worldModelConfidence: 0.92,
    structuralFidelityF1: 0.95,
    freeRamGb: 2.6,
    activeStdioMcps: 3,
  });
  assert.equal(allow.state, 'ALLOW');
  assert.match(allow.challengePacketSha256, /^[a-f0-9]{64}$/);

  const degrade = evaluateEpistemicGovernanceGate({
    actionName: 'spawn_heavy_tool',
    verificationTier: 'PROPERTY_CHECKED',
    worldModelConfidence: 0.88,
    structuralFidelityF1: 0.9,
    freeRamGb: 0.75, // < 1.1 GB ceiling
    activeStdioMcps: 5, // at 5-stdio ceiling
  });
  assert.equal(degrade.state, 'DEGRADE');
  assert.ok(degrade.autonomousRecoveryPlan.includes('Wasm micro-isolate'));

  const deny = evaluateEpistemicGovernanceGate({
    actionName: 'poisoned_mcp_invoke',
    verificationTier: 'PROPERTY_CHECKED',
    worldModelConfidence: 0.9,
    structuralFidelityF1: 0.9,
    freeRamGb: 2.5,
    activeStdioMcps: 2,
    rugPullOrPoisonDetected: true,
  });
  assert.equal(deny.state, 'DENY');

  const rollback = evaluateEpistemicGovernanceGate({
    actionName: 'ambiguous_mutation',
    verificationTier: 'PROPERTY_CHECKED',
    worldModelConfidence: 0.85,
    structuralFidelityF1: 0.42, // below 0.65 fidelity threshold
    freeRamGb: 2.5,
    activeStdioMcps: 2,
    ambiguousDestructiveAction: true,
  });
  assert.equal(rollback.state, 'AUTO_ROLLBACK');
  assert.ok(rollback.autonomousRecoveryPlan.includes('rollback'));
});
