import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  addHybridMemoryDocument,
  computeFailureArmUcb1,
  createSeedMendelSwarmState,
  evolveDeclarativeRule,
  extractLineageParentsFromMapElites,
  handoffBlackboardWorktree,
  ingestSafetyGateRollbackEvent,
  MENDEL_LINEAGE_POOL,
  runMendelHybridization,
  runRsiDualSpeedExploration,
  SAMPLE_MENDEL_PARENTS,
  sanitizeWorktreeBranch,
  searchHybridBm25VectorMemory,
  solveBradleyTerryRatings,
  synthesizeFailureBanditChallenge,
  verifySynthesizedChallenge,
  type SupportedCliAgent,
} from './mendelSwarmEngine.ts';

describe('Sprout-OS 7.0 — Mendel & Swarm Continuum Engine', () => {
  it('1. Bradley-Terry solver & Mendel MGM cross-lineage hybridization prune to Top-2 finalists and save CI compute', () => {
    const ratings = solveBradleyTerryRatings(
      ['alpha', 'beta', 'gamma'],
      [
        { winnerId: 'alpha', loserId: 'beta' },
        { winnerId: 'alpha', loserId: 'gamma' },
        { winnerId: 'beta', loserId: 'gamma' },
      ],
    );
    assert.ok(ratings.alpha > ratings.beta);
    assert.ok(ratings.beta > ratings.gamma);
    const total = ratings.alpha + ratings.beta + ratings.gamma;
    assert.ok(Math.abs(total - 100) < 0.2);

    const run = runMendelHybridization({
      parentA: SAMPLE_MENDEL_PARENTS.parentA,
      parentB: SAMPLE_MENDEL_PARENTS.parentB,
      variantCount: 8,
      nowIso: '2026-12-14T20:00:00Z',
    });

    assert.equal(run.totalVariantsGenerated, 8);
    assert.equal(run.finalistsCount, 2);
    assert.equal(run.ciComputeSavedPct, 75);
    assert.equal(run.pairwiseMatchesEvaluated, 28);
    assert.equal(run.candidates.filter((c) => c.selectedForFullBenchmark).length, 2);
    assert.equal(run.candidates[0].verdict, 'TOP2_BENCHMARK_FINALIST');
    assert.equal(run.candidates[2].verdict, 'PRUNED_BY_BT_JUDGE');
    assert.ok(run.candidates[0].bradleyTerryStrength >= run.candidates[1].bradleyTerryStrength);
    assert.equal(run.receiptSha256.length, 64);
  });

  it('2. ActiveSaddler UCB1 bandit selects high-priority failure arm and RSIAgent Broad->Deep freezes signed rules', () => {
    const seed = createSeedMendelSwarmState('2026-12-14T20:00:00Z');
    const score = computeFailureArmUcb1(seed.failureBanditArms[0], 5);
    assert.ok(score > 0);

    const out1 = synthesizeFailureBanditChallenge(seed.failureBanditArms, {
      preferredArmId: 'arm-mx130-vram',
      nowIso: '2026-12-14T20:01:00Z',
    });
    assert.equal(out1.selectedArm.armId, 'arm-mx130-vram');
    assert.equal(out1.selectedArm.pulls, 2);
    assert.equal(out1.challenge.difficulty, 'stress');
    assert.match(out1.challenge.expectedInvariant, /DEGRADE/);

    const out2 = synthesizeFailureBanditChallenge(out1.updatedArms, {
      preferredArmId: 'arm-mx130-vram',
      nowIso: '2026-12-14T20:02:00Z',
    });
    assert.equal(out2.challenge.difficulty, 'adversarial');

    const rsi = runRsiDualSpeedExploration({
      domain: 'cross_cli_swarm_memory',
      nowIso: '2026-12-14T20:03:00Z',
    });
    assert.equal(rsi.broadReposScanned, 10);
    assert.equal(rsi.deepEdgeCasesProbed, 18);
    assert.equal(rsi.frozenRulesCommitted.length, 3);
    assert.ok(rsi.frozenRulesCommitted.every((r) => r.sha256.length === 64));
  });

  it('3. RuleEvolve promotes leaner higher-pass-rate rules and rejects bloated regressions', () => {
    const seed = createSeedMendelSwarmState('2026-12-14T20:00:00Z');
    const before = seed.codingRules[0];

    const promoted = evolveDeclarativeRule(seed.codingRules, {
      ruleId: before.ruleId,
      nowIso: '2026-12-14T20:05:00Z',
    });
    assert.equal(promoted.event.verdict, 'RULE_PROMOTED');
    assert.ok(promoted.event.tokensAfter < promoted.event.tokensBefore);
    assert.ok(promoted.event.passRateAfterPct > promoted.event.passRateBeforePct);

    const updatedRule = promoted.rules.find((r) => r.ruleId === before.ruleId)!;
    assert.equal(updatedRule.generation, before.generation + 1);

    const rejected = evolveDeclarativeRule(promoted.rules, {
      ruleId: before.ruleId,
      simulateBloatedRegression: true,
      nowIso: '2026-12-14T20:06:00Z',
    });
    assert.equal(rejected.event.verdict, 'RULE_REJECTED_BLOAT_OR_REGRESSION');
    assert.ok(rejected.event.tokensAfter > rejected.event.tokensBefore);
    assert.ok(rejected.event.passRateAfterPct < rejected.event.passRateBeforePct);
    const unchanged = rejected.rules.find((r) => r.ruleId === before.ruleId)!;
    assert.equal(unchanged.generation, updatedRule.generation);
  });

  it('4. Cross-CLI Blackboard handoff preserves 0 re-explanation tokens, scrubs secrets, and blocks unsafe branches/CLIs', () => {
    const seed = createSeedMendelSwarmState('2026-12-14T20:00:00Z');
    const secretToken = 'ghp_1234567890abcdefghijklmnopqrstuvwx99';

    const handed = handoffBlackboardWorktree(seed.blackboard, {
      toCli: 'claude_code',
      worktreeBranch: 'sprout-evo/mendel-verify',
      contextNote: `Continue test verification with token ${secretToken}`,
      newAgendaTitle: `Audit leak ${secretToken}`,
      newAgendaPriority: 'P0',
      nowIso: '2026-12-14T20:10:00Z',
    });

    assert.equal(handed.board.activeOwnerCli, 'claude_code');
    assert.equal(handed.board.worktreeBranch, 'sprout-evo/mendel-verify');
    assert.equal(handed.board.zeroReExplanationTokens, true);
    assert.equal(handed.receipt.fromCli, 'antigravity');
    assert.equal(handed.receipt.toCli, 'claude_code');
    assert.equal(handed.receipt.reExplanationTokensSaved, 2450);
    assert.ok(!handed.board.activeContextSummary.includes(secretToken));
    assert.ok(!handed.board.agenda[0].title.includes(secretToken));
    assert.equal(handed.receipt.leaseSha256.length, 64);

    assert.throws(() => sanitizeWorktreeBranch('../escape-branch'), /Invalid worktree branch/);
    assert.throws(
      () =>
        handoffBlackboardWorktree(handed.board, {
          toCli: 'rogue_shell' as SupportedCliAgent,
        }),
      /Unsupported CLI agent/,
    );
  });

  it('5. Hybrid BM25 + Vector RRF memory ranks relevant docs sub-millisecond within <5 MB and scrubs secrets on index', () => {
    const seed = createSeedMendelSwarmState('2026-12-14T20:00:00Z');
    const fakeKey = 'sk-proj-abcdefghijklmnopqrstuvwxyz1234567890ABCD';

    const indexed = addHybridMemoryDocument(seed.hybridMemoryDocs, {
      sourceKind: 'log',
      title: 'Z3 Proof Cache & Secret Scrub Audit',
      body: `Formal Z3 proof certificate verified in 420 microseconds without leaking ${fakeKey}`,
      nowIso: '2026-12-14T20:12:00Z',
    });

    assert.ok(!indexed.doc.body.includes(fakeKey));

    const search = searchHybridBm25VectorMemory(indexed.docs, 'Z3 proof certificate microseconds', 5);
    assert.equal(search.within5MbBudget, true);
    assert.ok(search.estimatedIndexRamKb < 5 * 1024);
    assert.ok(search.hits.length >= 1);
    assert.equal(search.hits[0].docId, indexed.doc.docId);
    assert.ok(search.hits[0].bm25Score > 0);
    assert.ok(search.hits[0].vectorCosine > 0);
    assert.ok(search.hits[0].rrfScore > 0);
  });

  it('6. ActiveSaddler auto-generates targeted challenges on safety-gate rollbacks and co-evolves via verify/escalate loop', () => {
    const seed = createSeedMendelSwarmState('2026-12-14T22:00:00Z');
    const leakedToken = 'ghp_99887766554433221100aabbccddeeff1122';

    const firstRollback = ingestSafetyGateRollbackEvent(seed, {
      gateState: 'AUTO_ROLLBACK',
      actionName: 'autonomous_workspace_refactor',
      reason: `Structural F1 fell to 0.41 while touching ${leakedToken}`,
      decisionId: 'ep-dec-001',
      structuralFidelityF1: 0.41,
      freeRamGb: 2.3,
      nowIso: '2026-12-14T22:01:00Z',
    });

    assert.equal(firstRollback.createdNewArm, true);
    assert.equal(firstRollback.selectedArm.sourceGate, 'AUTO_ROLLBACK');
    assert.equal(firstRollback.challenge.autoTriggeredByGate, true);
    assert.equal(firstRollback.challenge.sourceDecisionId, 'ep-dec-001');
    assert.ok(!firstRollback.challenge.expectedInvariant.includes(leakedToken));
    assert.equal(firstRollback.receiptSha256.length, 64);

    // Repeat rollback increments same failure arm rather than duplicating it
    const secondRollback = ingestSafetyGateRollbackEvent(firstRollback.updatedState, {
      gateState: 'AUTO_ROLLBACK',
      actionName: 'autonomous_workspace_refactor',
      reason: 'Second F1 mismatch during refactor',
      decisionId: 'ep-dec-002',
      structuralFidelityF1: 0.39,
      nowIso: '2026-12-14T22:02:00Z',
    });
    assert.equal(secondRollback.createdNewArm, false);
    assert.equal(secondRollback.selectedArm.occurrences, 2);
    assert.equal(secondRollback.challenge.difficulty, 'stress');

    // Failing verification escalates occurrences and spawns an [Escalated] harder challenge
    const failedVerify = verifySynthesizedChallenge(secondRollback.updatedState, {
      challengeId: secondRollback.challenge.challengeId,
      passed: false,
      nowIso: '2026-12-14T22:03:00Z',
    });
    assert.equal(failedVerify.challenge.verificationOutcome, 'FAIL_REGRESSION');
    assert.ok(failedVerify.escalatedChallenge !== null);
    assert.match(failedVerify.escalatedChallenge!.testTitle, /^\[Escalated\]/);
    assert.equal(failedVerify.arm.occurrences, 3);

    // Passing verification freezes challenge into VERIFIED_FROZEN and rewards regret resolved
    const passedVerify = verifySynthesizedChallenge(failedVerify.updatedState, {
      challengeId: failedVerify.escalatedChallenge!.challengeId,
      passed: true,
      nowIso: '2026-12-14T22:04:00Z',
    });
    assert.equal(passedVerify.challenge.status, 'VERIFIED_FROZEN');
    assert.equal(passedVerify.challenge.verificationOutcome, 'PASS_VERIFIED');
    assert.equal(passedVerify.escalatedChallenge, null);
  });

  it('7. Mendel cross-lineage pool enforces distinct parents, hard RAM cap, Top-K filter, and auditable pairwise duels', () => {
    assert.ok(MENDEL_LINEAGE_POOL.length >= 6);

    const mergedPool = extractLineageParentsFromMapElites({
      mapElitesGrid: {
        cells: [
          {
            nicheKey: 'security:ultra_lite:realtime',
            domain: 'security',
            ramBucket: 'ultra_lite',
            champion: { id: 'sec-1', name: 'custom/wasm-guard', ramMb: 18, fitnessScore: 95.4, latencyMs: 22 },
          },
        ],
      },
    });
    assert.ok(mergedPool.some((p) => p.name === 'custom/wasm-guard'));

    // Self-breeding is rejected
    assert.throws(
      () =>
        runMendelHybridization({
          parentA: MENDEL_LINEAGE_POOL[0],
          parentB: MENDEL_LINEAGE_POOL[0],
        }),
      /two distinct parent lineages/,
    );

    // Strict 64 MB RAM cap rejects heavy hybrids before Top-K benchmark promotion
    const strictRun = runMendelHybridization({
      parentA: MENDEL_LINEAGE_POOL[0], // 14 MB
      parentB: MENDEL_LINEAGE_POOL[1], // 185 MB
      variantCount: 8,
      topKFinalists: 2,
      ramBudgetMb: 64,
      nowIso: '2026-12-14T22:10:00Z',
    });

    assert.equal(strictRun.ramBudgetMb, 64);
    assert.ok(strictRun.ramRejectedCount > 0);
    assert.ok(strictRun.candidates.some((c) => c.verdict === 'REJECTED_RAM_BUDGET'));
    assert.ok(strictRun.candidates.filter((c) => c.selectedForFullBenchmark).every((c) => c.estimatedRamMb <= 64));
    assert.ok(strictRun.pairwiseDuels.length >= 3);
    assert.ok(strictRun.candidates[0].parentATraits.length > 0);
    assert.ok(strictRun.candidates[0].parentBTraits.length > 0);
    assert.ok(strictRun.candidates[0].reactionNormMutation.length > 0);
  });
});
