import test from 'node:test';
import assert from 'node:assert/strict';
import { buildInitialBoomQueue, selectNextTrickleJob, type AutopilotTickLog } from './autopilot';
import type { AutonomousUpgradeProposal } from './evolutionEngine';
import {
  AUTONOMY_POLICY_ENFORCEMENT,
  EVOLUTION_GOVERNANCE_RULES,
  appendEvolutionHistoryRecord,
  buildEmptyEvolutionHistoryStore,
  buildEvolutionHistoryTimeline,
  buildGovernanceRulesForHandsFree,
  buildMegaOmniSweepCoverage,
  filterEvolutionHistory,
} from './evolutionHistory';
import {
  buildDefaultSafeHandsFreeConfig,
  evaluateSafeHandsFreeEligibility,
  normalizeSafeHandsFreeConfig,
  verifyPostApplyHealth,
} from './safeHandsFree';
import { FREE_RESEARCH_ADDONS } from './freeResearchAddons';
import { HIDDEN_GEM_SEARCH_PACKS } from './hiddenGemHunter';
import { HISTORICAL_HARVEST_PACKS, buildSeededKnowledgeVault } from './historicalVault';
import type { ExperimentMemoryRecord } from './integrationFactory';
import type { GraftReceipt } from './types';
import { evaluateYoutubeVideoQuality } from './youtubeChannels';

test('Mega Mode & Hidden-Gem packs cover Obsidian MCP, Free API Keys, Free MCPs & Free Agents across Shorts, Videos, Docs & GitHub', () => {
  const packIds = new Set(HIDDEN_GEM_SEARCH_PACKS.map((p) => p.id));
  assert.ok(packIds.has('obsidian-mcp-vault'));
  assert.ok(packIds.has('free-apis-research'));
  assert.ok(packIds.has('free-ai-agents-everywhere'));

  for (const id of ['obsidian-mcp-vault', 'free-apis-research', 'free-ai-agents-everywhere']) {
    const pack = HIDDEN_GEM_SEARCH_PACKS.find((p) => p.id === id);
    assert.ok(pack, `Expected pack ${id}`);
    assert.ok(pack.youtubeQueries.length >= 3, `${id} should include YouTube Shorts + Video queries`);
    assert.ok(pack.webQueries.length >= 2, `${id} should include web/docs queries`);
    assert.ok(pack.githubQueries.length >= 2, `${id} should include GitHub queries`);
  }

  const histIds = new Set(HISTORICAL_HARVEST_PACKS.map((p) => p.id));
  assert.ok(histIds.has('obsidian_mcp_and_free_ecosystem'));

  const queue = buildInitialBoomQueue({
    channelIds: ['UC1'],
    packIds: HIDDEN_GEM_SEARCH_PACKS.map((p) => p.id),
    catalogueCount: 10,
  });
  assert.ok(queue.some((j) => j.kind === 'hidden_gem_pack' && j.params.packId === 'obsidian-mcp-vault'));
  assert.ok(queue.some((j) => j.kind === 'hidden_gem_pack' && j.params.packId === 'free-ai-agents-everywhere'));
  assert.ok(
    queue.some(
      (j) => j.kind === 'historical_vault_harvest' && j.params.eraPackId === 'obsidian_mcp_and_free_ecosystem',
    ),
  );

  // Slow trickle rotates through all 4 historical harvest packs including obsidian_mcp_and_free_ecosystem
  const pickedEras = new Set<string>();
  for (let c = 3; c < 40; c += 5) {
    const job = selectNextTrickleJob(c, {
      channelIds: ['UC1'],
      packIds: HIDDEN_GEM_SEARCH_PACKS.map((p) => p.id),
      catalogueCount: 10,
    });
    if (job.kind === 'historical_vault_harvest' && job.params.eraPackId) {
      pickedEras.add(job.params.eraPackId);
    }
  }
  assert.ok(pickedEras.has('obsidian_mcp_and_free_ecosystem'));
});

test('Free Research Addons include zero-RAM Obsidian MCP, Obsidian Skills, Free MCP & Free Agents with vault:// hygiene', () => {
  const byId = new Map(FREE_RESEARCH_ADDONS.map((a) => [a.id, a]));
  const required = [
    'obsidian-mcp-server',
    'obsidian-official-skills',
    'awesome-free-mcp-directory',
    'awesome-free-ai-agents',
    'awesome-freellm-apis',
  ];
  for (const id of required) {
    const addon = byId.get(id);
    assert.ok(addon, `Missing addon ${id}`);
    assert.equal(addon.ramMb, 0, `${id} must stay 0 MB idle RAM`);
  }

  const obsidianMcp = byId.get('obsidian-mcp-server')!;
  const skillMd =
    obsidianMcp.entryTemplate.graft && 'skill_md' in obsidianMcp.entryTemplate.graft
      ? obsidianMcp.entryTemplate.graft.skill_md ?? ''
      : '';
  assert.match(skillMd, /vault:\/\/OBSIDIAN_API_KEY/);
  assert.match(skillMd, /Human approval required/i);
});

test('YouTube quality evaluator recognizes Obsidian MCP, Free API Keys, Free MCP & Free AI Agent Shorts/Videos', () => {
  const evalResult = evaluateYoutubeVideoQuality({
    title: 'Obsidian MCP Server + Free AI API Keys & Free Agents Setup #shorts',
    description: 'Connect your local Obsidian vault using free MCP servers and open source GitHub repo.',
    extractedRepos: [
      { owner: 'MarkusPfundstein', repo: 'mcp-obsidian', url: 'https://github.com/MarkusPfundstein/mcp-obsidian' },
    ],
    extractedResources: [],
  });
  assert.equal(evalResult.verdict, 'keep');
  assert.ok(evalResult.score >= 50);
});

test('Autonomy governance strictly enforces human approval for live host changes, swaps, secrets & PR merges', () => {
  assert.equal(AUTONOMY_POLICY_ENFORCEMENT.canAutoDiscover, true);
  assert.equal(AUTONOMY_POLICY_ENFORCEMENT.canAutoEvaluateAndStage, true);
  assert.equal(AUTONOMY_POLICY_ENFORCEMENT.canAutoModifyLiveHost, false);
  assert.equal(AUTONOMY_POLICY_ENFORCEMENT.canAutoMergePr, false);
  assert.equal(AUTONOMY_POLICY_ENFORCEMENT.canAutoReplaceLiveTool, false);
  assert.equal(AUTONOMY_POLICY_ENFORCEMENT.canAutoExposeSecrets, false);
  assert.equal(AUTONOMY_POLICY_ENFORCEMENT.requiresHumanApprovalForLiveChanges, true);
  assert.equal(AUTONOMY_POLICY_ENFORCEMENT.rollbackGuaranteedForApprovedChanges, true);

  const autoStages = EVOLUTION_GOVERNANCE_RULES.filter((r) => r.mode === 'autonomous_safe');
  const humanStages = EVOLUTION_GOVERNANCE_RULES.filter((r) => r.mode === 'human_approval_required');
  assert.ok(autoStages.length >= 3);
  assert.ok(humanStages.length >= 2);
});

test('Evolution History timeline aggregates all sources chronologically, deduplicates, persists, and filters cleanly', () => {
  const ticks: AutopilotTickLog[] = [
    {
      tickId: 'tick-1',
      startedAt: '2026-12-09T07:00:00Z',
      finishedAt: '2026-12-09T07:00:12Z',
      durationMs: 12000,
      phase: 'INITIAL_BOOM',
      jobId: 'boom-gem-obsidian-mcp-vault',
      jobKind: 'hidden_gem_pack',
      jobLabel: 'Hunt Hidden-Gem pack: obsidian-mcp-vault',
      source: 'operator_interactive',
      status: 'ok',
      summary: 'Found 4 Obsidian MCP repos and 2 YouTube Shorts.',
      reposSaved: 4,
      videosArchived: 2,
      watchlistAdded: 1,
      grafted: 0,
      etag304Hits: 1,
    },
  ];

  const proposals: AutonomousUpgradeProposal[] = [
    {
      id: 'prop-1',
      type: 'swap_upgrade',
      title: 'Upgrade Obsidian vault skill with mcp-obsidian wrapper',
      targetCanonicalId: 'github:markuspfundstein/mcp-obsidian',
      targetName: 'MarkusPfundstein/mcp-obsidian',
      targetUrl: 'https://github.com/MarkusPfundstein/mcp-obsidian',
      branch: 'docs',
      scoreDelta: 8,
      ramDeltaMb: 0,
      license: 'MIT',
      evidence: ['Zero-RAM on-demand uvx wrapper with MIT license.'],
      rollbackPlan: 'Revert skill receipt in one click.',
      status: 'pending',
      createdAt: '2026-12-09T08:00:00Z',
    },
  ];

  const receipts: GraftReceipt[] = [
    {
      receipt_id: 'rcpt-1',
      timestamp: '20261206T045810Z',
      receipt_path: 'docs/discovery/receipts/rcpt-1.json',
      canonical_id: 'github:obsidianmd/obsidian-skills',
      action: 'graft_skill',
      source_url: 'https://github.com/obsidianmd/obsidian-skills',
      installed_paths: ['docs/discovery/skills/obsidian-skills/SKILL.md'],
      backups: {},
      checks_passed: ['license_mit', 'static_scan_clean'],
      status: 'grafted',
    },
  ];

  const experiments: ExperimentMemoryRecord[] = [
    {
      experimentId: 'exp-1',
      recordedAt: '2026-12-09T07:30:00Z',
      candidateRepo: 'promptfoo/promptfoo',
      hypothesis: 'Benchmark prompt-injection fixture suite',
      outcome: 'adopted_draft_pr',
      failureClass: 'none',
      environment: 'linux-node-v22',
      measuredRamDeltaMb: 0,
      measuredLatencyDeltaMs: 12,
      lessons: 'All 7 verification fixtures passed.',
      nextHypothesis: 'Submit draft PR for human approval.',
    },
  ];

  const vault = buildSeededKnowledgeVault('2026-12-09T05:00:00Z');
  const store = appendEvolutionHistoryRecord(
    buildEmptyEvolutionHistoryStore('2026-12-09T08:10:00Z'),
    {
      id: 'mega-omni-sweep:test',
      timestamp: '2026-12-09T08:15:00Z',
      category: 'discovery_sweep',
      autonomyTier: 'autonomous_safe',
      title: 'Queued Mega Omni-Sweep',
      summary: 'Covers Obsidian MCP, Free APIs, Free MCPs & Free Agents.',
      source: 'Mega Mode Omni-Sweep',
      metrics: ['18 jobs queued'],
    },
    '2026-12-09T08:15:00Z',
  );

  const timeline = buildEvolutionHistoryTimeline({
    autopilotHistory: ticks,
    proposals,
    receipts,
    experiments,
    vaultItems: vault.items,
    customRecords: store.records,
    nowIso: '2026-12-09T08:20:00Z',
  });

  // Newest-first sorting check
  assert.equal(timeline[0].id, 'mega-omni-sweep:test');
  assert.ok(timeline.some((e) => e.category === 'historical_era' && e.eraLabel?.includes('2021')));
  assert.ok(timeline.some((e) => e.category === 'upgrade_proposal' && e.autonomyTier === 'human_approval_required'));
  const receiptEvent = timeline.find((e) => e.id === 'receipt:rcpt-1');
  assert.ok(receiptEvent);
  assert.equal(receiptEvent.autonomyTier, 'human_approved');
  assert.equal(receiptEvent.timestamp, '2026-12-06T04:58:10Z');
  assert.ok(timeline.some((e) => e.category === 'experiment_memory'));

  // Filtering checks
  const obsidianMatches = filterEvolutionHistory(timeline, { query: 'obsidian' });
  assert.ok(obsidianMatches.length >= 3);
  const approvalNeeded = filterEvolutionHistory(timeline, { autonomyTier: 'human_approval_required' });
  assert.ok(approvalNeeded.every((e) => e.autonomyTier === 'human_approval_required'));

  // Mega coverage check
  const coverage = buildMegaOmniSweepCoverage();
  assert.equal(coverage.targets.length, 4);
  assert.ok(coverage.totalSearchPacks >= 7);
  assert.ok(coverage.totalZeroKeyAddons >= 12);
});

test('Safe Hands-Free Mode auto-applies verified 0 MB permissive upgrades, enforces hard locks, and triggers auto-rollback on health failure', () => {
  const cfg = buildDefaultSafeHandsFreeConfig('2026-12-09T09:00:00Z');
  assert.equal(cfg.enabled, true);
  assert.equal(cfg.maxRamDeltaMb, 0);
  assert.equal(cfg.autoRollbackOnHealthFailure, true);
  assert.equal(cfg.lockedBoundaries.vaultSecretsRequireHuman, true);
  assert.equal(cfg.lockedBoundaries.liveHostConfigSyncRequiresHuman, true);

  // Attempting to tamper with RAM ceiling or hard locks is clamped/blocked by normalizer
  const tampered = normalizeSafeHandsFreeConfig({
    enabled: true,
    maxRamDeltaMb: 9999,
    autoRollbackOnHealthFailure: false as unknown as true,
    lockedBoundaries: {
      vaultSecretsRequireHuman: false as unknown as true,
      securityPolicyEditsRequireHuman: false as unknown as true,
      liveHostConfigSyncRequiresHuman: false as unknown as true,
      prMergeRequiresHuman: false as unknown as true,
      highRiskOrUnverifiedRequireHuman: false as unknown as true,
    },
  });
  assert.equal(tampered.maxRamDeltaMb, 128);
  assert.equal(tampered.autoRollbackOnHealthFailure, true);
  assert.equal(tampered.lockedBoundaries.vaultSecretsRequireHuman, true);
  assert.equal(tampered.lockedBoundaries.securityPolicyEditsRequireHuman, true);

  const safeZeroRamProposal: AutonomousUpgradeProposal = {
    id: 'prop-safe-0mb',
    type: 'zero_ram_graft',
    title: 'Auto-install obsidianmd/obsidian-skills',
    branch: 'docs',
    targetCanonicalId: 'github:obsidianmd/obsidian-skills',
    targetName: 'obsidianmd/obsidian-skills',
    targetUrl: 'https://github.com/obsidianmd/obsidian-skills',
    scoreDelta: 12,
    ramDeltaMb: 0,
    license: 'MIT',
    evidence: ['0 MB skill · MIT license'],
    rollbackPlan: '1-click rollback receipt',
    status: 'pending',
    createdAt: '2026-12-09T09:00:00Z',
  };

  // Eligible when 0 MB + MIT + clean
  const okDecision = evaluateSafeHandsFreeEligibility(safeZeroRamProposal, cfg, {
    freeRamGb: 2.5,
    staticScanPassed: true,
  });
  assert.equal(okDecision.eligible, true);
  assert.equal(okDecision.decision, 'auto_apply');

  // Hard-locked when vault:// secret or security flag or unknown license is present
  const secretLocked = evaluateSafeHandsFreeEligibility(safeZeroRamProposal, cfg, {
    freeRamGb: 2.5,
    requiresVaultSecrets: true,
  });
  assert.equal(secretLocked.eligible, false);
  assert.equal(secretLocked.blockedByHardLock, true);

  const unknownLicense = evaluateSafeHandsFreeEligibility(
    { ...safeZeroRamProposal, license: 'AGPL-3.0' },
    cfg,
    { freeRamGb: 2.5 },
  );
  assert.equal(unknownLicense.eligible, false);
  assert.equal(unknownLicense.blockedByHardLock, true);

  // Swap upgrade requires passing empirical benchmark before Safe Hands-Free auto-apply
  const unbenchmarkedSwap = evaluateSafeHandsFreeEligibility(
    { ...safeZeroRamProposal, type: 'swap_upgrade' },
    cfg,
    { freeRamGb: 2.5, benchmarkPassed: false },
  );
  assert.equal(unbenchmarkedSwap.eligible, false);

  const benchmarkedSwap = evaluateSafeHandsFreeEligibility(
    { ...safeZeroRamProposal, type: 'swap_upgrade' },
    cfg,
    { freeRamGb: 2.5, benchmarkPassed: true },
  );
  assert.equal(benchmarkedSwap.eligible, true);

  // Governance rules show Stage 5 as safe_hands_free when ON and Stage 6 always human_approval_required
  const rulesOn = buildGovernanceRulesForHandsFree(cfg);
  assert.equal(rulesOn.find((r) => r.id === 'gov-live-swap')?.mode, 'safe_hands_free');
  assert.equal(rulesOn.find((r) => r.id === 'gov-host-sync')?.mode, 'human_approval_required');

  // Post-apply health verification passes when healthy and fails cleanly when triggered for rollback
  const healthyCheck = verifyPostApplyHealth({
    targetCanonicalId: safeZeroRamProposal.targetCanonicalId,
    runtimeState: {
      planGate: { active: false, approved: false, plan_file: '' },
      activeProfile: 'default',
      mcpServers: {},
      mcpServersDisabled: {},
      graftedSkills: ['obsidian-skills'],
      approvedIds: [safeZeroRamProposal.targetCanonicalId],
    },
  });
  assert.equal(healthyCheck.healthy, true);

  const failedCheck = verifyPostApplyHealth({
    targetCanonicalId: safeZeroRamProposal.targetCanonicalId,
    runtimeState: {
      planGate: { active: false, approved: false, plan_file: '' },
      activeProfile: 'default',
      mcpServers: {},
      mcpServersDisabled: {},
      graftedSkills: [],
      approvedIds: [safeZeroRamProposal.targetCanonicalId],
    },
    simulateFailure: true,
  });
  assert.equal(failedCheck.healthy, false);
  assert.ok(failedCheck.failureReason);
});
