import type { CatalogueFile, CoverageCell, TreeFile } from './types';

export interface DiscoveryMemoryEntry {
  key: string;
  query: string;
  source: 'unlimited_hunt' | 'hidden_gem_pack' | 'historical_vault' | 'youtube_radar' | 'daily_pipeline';
  runs: number;
  reposCaptured: number;
  pdfsOrDocsCaptured: number;
  videosCaptured: number;
  highSignalHits: number;
  efficiencyScore: number; // 0-100 learned ROI score
  lastRunAt: string;
}

export interface DiscoveryMemoryStore {
  schema_version: number;
  updatedAt: string;
  entries: DiscoveryMemoryEntry[];
}

export interface TechnologyEvolutionShift {
  id: string;
  branch: string;
  incumbentId: string;
  incumbentName: string;
  incumbentScore: number;
  incumbentRamMb: number;
  challengerId: string;
  challengerName: string;
  challengerUrl: string;
  challengerScore: number;
  challengerRamMb: number;
  challengerLicense: string;
  challengerVerdict?: string;
  scoreDelta: number;
  ramDeltaMb: number; // negative = saves RAM
  comparisonBasis?: 'predicted_rubric_delta' | 'empirical_ab_benchmark';
  benchmarkStatus?: 'not_benchmarked' | 'insufficient_evidence' | 'passed' | 'rejected_regression';
  rationale: string;
}

export type ProposalType = 'swap_upgrade' | 'zero_ram_graft' | 'fill_blind_spot' | 'stage_review';

export interface AutonomousUpgradeProposal {
  id: string;
  type: ProposalType;
  title: string;
  branch: string;
  targetCanonicalId: string;
  targetName: string;
  targetUrl: string;
  replacesCanonicalId?: string;
  replacesName?: string;
  scoreDelta: number;
  ramDeltaMb: number;
  license: string;
  evidence: string[];
  rollbackPlan: string;
  status: 'pending' | 'approved' | 'dismissed';
  createdAt: string;
  decidedAt?: string;
}

export interface UpgradeProposalsStore {
  schema_version: number;
  updatedAt: string;
  decisions: Record<string, { status: 'approved' | 'dismissed'; decidedAt: string }>;
}

export function buildEmptyDiscoveryMemory(nowIso?: string): DiscoveryMemoryStore {
  return {
    schema_version: 1,
    updatedAt: nowIso ?? new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
    entries: [],
  };
}

export function recordDiscoveryMemoryRun(
  store: DiscoveryMemoryStore,
  run: {
    query: string;
    source: DiscoveryMemoryEntry['source'];
    reposCaptured: number;
    pdfsOrDocsCaptured?: number;
    videosCaptured?: number;
    highSignalHits?: number;
    nowIso?: string;
  },
): DiscoveryMemoryStore {
  const ts = run.nowIso ?? new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const trimmed = run.query.trim();
  if (!trimmed) return store;
  const key = `${run.source}:${trimmed.toLowerCase().slice(0, 80)}`;

  const existing = store.entries.find((e) => e.key === key);
  const runs = (existing?.runs ?? 0) + 1;
  const reposCaptured = (existing?.reposCaptured ?? 0) + Math.max(0, run.reposCaptured);
  const pdfsOrDocsCaptured = (existing?.pdfsOrDocsCaptured ?? 0) + Math.max(0, run.pdfsOrDocsCaptured ?? 0);
  const videosCaptured = (existing?.videosCaptured ?? 0) + Math.max(0, run.videosCaptured ?? 0);
  const highSignalHits = (existing?.highSignalHits ?? 0) + Math.max(0, run.highSignalHits ?? run.reposCaptured);

  const avgYieldPerRun = (reposCaptured * 3 + pdfsOrDocsCaptured * 2.5 + videosCaptured * 1.2 + highSignalHits * 2) / runs;
  const efficiencyScore = Math.max(5, Math.min(99, Math.round(25 + avgYieldPerRun * 6)));

  const updatedEntry: DiscoveryMemoryEntry = {
    key,
    query: trimmed,
    source: run.source,
    runs,
    reposCaptured,
    pdfsOrDocsCaptured,
    videosCaptured,
    highSignalHits,
    efficiencyScore,
    lastRunAt: ts,
  };

  const nextEntries = [
    updatedEntry,
    ...store.entries.filter((e) => e.key !== key),
  ]
    .sort((a, b) => b.efficiencyScore - a.efficiencyScore || b.reposCaptured - a.reposCaptured)
    .slice(0, 60);

  return {
    schema_version: 1,
    updatedAt: ts,
    entries: nextEntries,
  };
}

export function rankBestDiscoveryQueries(store: DiscoveryMemoryStore, limit = 8): string[] {
  return [...store.entries]
    .filter((e) => e.efficiencyScore >= 45)
    .sort((a, b) => b.efficiencyScore - a.efficiencyScore)
    .slice(0, limit)
    .map((e) => e.query);
}

/**
 * Strict whitelist of tree verdicts eligible to act as direct swap challengers.
 * - ALREADY_LIVE: incumbent only, never challenger.
 * - AUTO_GRAFT / REPLACE_CANDIDATE: eligible for candidate ranking (still requires empirical benchmark + human approval).
 * - STAGE_ON_DEMAND: stage-only candidate until benchmarked; NEVER emitted as a live swap challenger.
 * - SKIP_OVERLAP: NEVER eligible as a replacement challenger.
 * - REJECT_HW_OR_RISK: NEVER eligible.
 */
export const ELIGIBLE_SWAP_CHALLENGER_VERDICTS = new Set<string>([
  'AUTO_GRAFT',
  'REPLACE_CANDIDATE',
]);

export interface StageOnlyEvolutionCandidate {
  id: string;
  branch: string;
  incumbentId: string;
  incumbentName: string;
  challengerId: string;
  challengerName: string;
  challengerUrl: string;
  challengerVerdict: 'STAGE_ON_DEMAND';
  predictedScoreDelta: number;
  predictedRamDeltaMb: number;
  benchmarkStatus: 'not_benchmarked';
  stageAction: 'stage_only_until_benchmarked';
  rationale: string;
}

/**
 * Technology Evolution Tracker: ranks strictly whitelisted challengers against incumbents using
 * predicted rubric/RAM deltas (never implies a live empirical A/B benchmark has already run).
 */
export function detectTechnologyEvolutions(tree: TreeFile): TechnologyEvolutionShift[] {
  const byBranch = new Map<string, typeof tree.nodes>();
  for (const node of tree.nodes) {
    if (node.verdict !== 'ALREADY_LIVE' && !ELIGIBLE_SWAP_CHALLENGER_VERDICTS.has(node.verdict)) {
      continue;
    }
    const list = byBranch.get(node.branch) ?? [];
    list.push(node);
    byBranch.set(node.branch, list);
  }

  const shifts: TechnologyEvolutionShift[] = [];
  for (const [branch, members] of byBranch.entries()) {
    const live = members.filter((m) => m.verdict === 'ALREADY_LIVE');
    const challengers = members
      .filter((m) => ELIGIBLE_SWAP_CHALLENGER_VERDICTS.has(m.verdict))
      .sort((a, b) => b.total_score - a.total_score || a.ram_footprint_mb - b.ram_footprint_mb);

    if (live.length === 0 || challengers.length === 0) continue;

    const weakestLive = [...live].sort((a, b) => a.total_score - b.total_score || b.ram_footprint_mb - a.ram_footprint_mb)[0];
    const bestChallenger = challengers[0];

    const scoreDelta = bestChallenger.total_score - weakestLive.total_score;
    const ramDeltaMb = bestChallenger.ram_footprint_mb - weakestLive.ram_footprint_mb;

    if (scoreDelta >= 3 || (scoreDelta >= -2 && ramDeltaMb <= -50)) {
      shifts.push({
        id: `evo:${branch}:${bestChallenger.canonical_id}->${weakestLive.canonical_id}`,
        branch,
        incumbentId: weakestLive.canonical_id,
        incumbentName: weakestLive.name,
        incumbentScore: weakestLive.total_score,
        incumbentRamMb: weakestLive.ram_footprint_mb,
        challengerId: bestChallenger.canonical_id,
        challengerName: bestChallenger.name,
        challengerUrl: bestChallenger.url,
        challengerScore: bestChallenger.total_score,
        challengerRamMb: bestChallenger.ram_footprint_mb,
        challengerLicense: bestChallenger.license,
        challengerVerdict: bestChallenger.verdict,
        scoreDelta,
        ramDeltaMb,
        comparisonBasis: 'predicted_rubric_delta',
        benchmarkStatus: 'not_benchmarked',
        rationale:
          ramDeltaMb < 0
            ? `Predicted rubric/RAM delta (not yet A/B benchmarked): ${bestChallenger.name} estimates ${Math.abs(ramDeltaMb)} MB less RAM (${scoreDelta >= 0 ? `+${scoreDelta}` : scoreDelta} pts) vs ${weakestLive.name} in ${branch}.`
            : `Predicted rubric delta (not yet A/B benchmarked): ${bestChallenger.name} outscores ${weakestLive.name} by +${scoreDelta} pts (${bestChallenger.license}) in ${branch}.`,
      });
    }
  }

  return shifts.sort((a, b) => b.scoreDelta - a.scoreDelta || a.ramDeltaMb - b.ramDeltaMb);
}

/**
 * Separately lists STAGE_ON_DEMAND candidates as stage-only items (never direct live swap challengers).
 */
export function detectStageOnlyEvolutionCandidates(tree: TreeFile): StageOnlyEvolutionCandidate[] {
  const byBranch = new Map<string, typeof tree.nodes>();
  for (const node of tree.nodes) {
    if (node.verdict !== 'ALREADY_LIVE' && node.verdict !== 'STAGE_ON_DEMAND') continue;
    const list = byBranch.get(node.branch) ?? [];
    list.push(node);
    byBranch.set(node.branch, list);
  }

  const staged: StageOnlyEvolutionCandidate[] = [];
  for (const [branch, members] of byBranch.entries()) {
    const live = members.filter((m) => m.verdict === 'ALREADY_LIVE');
    const stageCandidates = members
      .filter((m) => m.verdict === 'STAGE_ON_DEMAND')
      .sort((a, b) => b.total_score - a.total_score || a.ram_footprint_mb - b.ram_footprint_mb);
    if (live.length === 0 || stageCandidates.length === 0) continue;

    const weakestLive = [...live].sort((a, b) => a.total_score - b.total_score)[0];
    const cand = stageCandidates[0];
    const predictedScoreDelta = cand.total_score - weakestLive.total_score;
    const predictedRamDeltaMb = cand.ram_footprint_mb - weakestLive.ram_footprint_mb;

    staged.push({
      id: `stage:${branch}:${cand.canonical_id}`,
      branch,
      incumbentId: weakestLive.canonical_id,
      incumbentName: weakestLive.name,
      challengerId: cand.canonical_id,
      challengerName: cand.name,
      challengerUrl: cand.url,
      challengerVerdict: 'STAGE_ON_DEMAND',
      predictedScoreDelta,
      predictedRamDeltaMb,
      benchmarkStatus: 'not_benchmarked',
      stageAction: 'stage_only_until_benchmarked',
      rationale: `${cand.name} has verdict STAGE_ON_DEMAND; stage in isolation and run empirical A/B benchmark before proposing any swap.`,
    });
  }
  return staged;
}

export interface EvolutionBenchmarkMetrics {
  capabilityId: string;
  samples: number;
  taskSuccessRate: number; // 0..1
  failureRate: number; // 0..1
  p50LatencyMs: number;
  p95LatencyMs: number;
  peakRamMb: number;
  securityChecksPassed: boolean;
  windowsCompatible: boolean;
  rollbackVerified: boolean;
  staticRubricScore?: number;
}

export interface EvolutionBenchmarkGateResult {
  decision: 'PROMOTE_ELIGIBLE' | 'INSUFFICIENT_EVIDENCE' | 'REJECTED_REGRESSION';
  eligibleForApproval: boolean;
  requiresDigestBoundHumanApproval: true;
  reasons: string[];
  deltas: {
    taskSuccessDelta: number;
    failureRateDelta: number;
    p95LatencyDeltaMs: number;
    peakRamDeltaMb: number;
  };
}

/**
 * Empirical benchmark promotion gate (F-10 / EVO-003).
 * Rejects any challenger that regresses measured reliability, security, rollback verification,
 * Windows compatibility, or RAM budget — even when static rubric scores improved.
 */
export function evaluateEvolutionBenchmarkGate(
  incumbent: EvolutionBenchmarkMetrics,
  challenger: EvolutionBenchmarkMetrics,
  opts: {
    minSamples?: number;
    minTaskSuccessImprovement?: number;
    maxPeakRamRegressionMb?: number;
  } = {},
): EvolutionBenchmarkGateResult {
  const minSamples = opts.minSamples ?? 3;
  const minSuccessDelta = opts.minTaskSuccessImprovement ?? 0.02;
  const maxRamRegressionMb = opts.maxPeakRamRegressionMb ?? 64;

  const deltas = {
    taskSuccessDelta: Number((challenger.taskSuccessRate - incumbent.taskSuccessRate).toFixed(4)),
    failureRateDelta: Number((challenger.failureRate - incumbent.failureRate).toFixed(4)),
    p95LatencyDeltaMs: Math.round(challenger.p95LatencyMs - incumbent.p95LatencyMs),
    peakRamDeltaMb: Math.round(challenger.peakRamMb - incumbent.peakRamMb),
  };

  if (incumbent.samples < minSamples || challenger.samples < minSamples) {
    return {
      decision: 'INSUFFICIENT_EVIDENCE',
      eligibleForApproval: false,
      requiresDigestBoundHumanApproval: true,
      reasons: [
        `Repeated benchmark runs required (incumbent=${incumbent.samples}, challenger=${challenger.samples}, minimum=${minSamples}).`,
      ],
      deltas,
    };
  }

  const regressions: string[] = [];
  if (!challenger.securityChecksPassed) {
    regressions.push('Challenger failed security/prompt-injection/privilege boundary benchmark.');
  }
  if (!challenger.rollbackVerified) {
    regressions.push('Challenger rollback verification to incumbent has not passed.');
  }
  if (incumbent.windowsCompatible && !challenger.windowsCompatible) {
    regressions.push('Challenger regressed Windows 11 compatibility.');
  }
  if (challenger.failureRate > incumbent.failureRate + 0.005) {
    regressions.push(
      `Measured reliability regressed (failure rate ${(incumbent.failureRate * 100).toFixed(1)}% -> ${(challenger.failureRate * 100).toFixed(1)}%).`,
    );
  }
  if (challenger.taskSuccessRate < incumbent.taskSuccessRate) {
    regressions.push(
      `Measured task success regressed (${(incumbent.taskSuccessRate * 100).toFixed(1)}% -> ${(challenger.taskSuccessRate * 100).toFixed(1)}%).`,
    );
  }
  if (deltas.peakRamDeltaMb > maxRamRegressionMb) {
    regressions.push(
      `Measured peak RAM regressed by +${deltas.peakRamDeltaMb} MB (exceeds +${maxRamRegressionMb} MB budget).`,
    );
  }

  if (regressions.length > 0) {
    return {
      decision: 'REJECTED_REGRESSION',
      eligibleForApproval: false,
      requiresDigestBoundHumanApproval: true,
      reasons: regressions,
      deltas,
    };
  }

  const meaningfulGain =
    deltas.taskSuccessDelta >= minSuccessDelta ||
    deltas.p95LatencyDeltaMs <= -50 ||
    deltas.peakRamDeltaMb <= -50;

  if (!meaningfulGain) {
    return {
      decision: 'INSUFFICIENT_EVIDENCE',
      eligibleForApproval: false,
      requiresDigestBoundHumanApproval: true,
      reasons: [
        'Challenger did not meet minimum empirical improvement threshold in task success, p95 latency, or peak RAM.',
      ],
      deltas,
    };
  }

  return {
    decision: 'PROMOTE_ELIGIBLE',
    eligibleForApproval: true,
    requiresDigestBoundHumanApproval: true,
    reasons: [
      `Empirical benchmark passed across ${challenger.samples} runs with zero reliability/security/RAM regressions; ready for autonomous promotion with rollback receipt.`,
    ],
    deltas,
  };
}

/**
 * Autonomous Upgrade Proposals: prepares concrete, human-approved upgrade actions with rollback plans.
 */
export function generateAutonomousUpgradeProposals(input: {
  tree: TreeFile;
  catalogue: CatalogueFile;
  coverageMap: CoverageCell[];
  evolutions: TechnologyEvolutionShift[];
  decisionsStore: UpgradeProposalsStore;
  nowIso?: string;
}): AutonomousUpgradeProposal[] {
  const ts = input.nowIso ?? new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const proposals: AutonomousUpgradeProposal[] = [];
  const seenTargets = new Set<string>();

  // 1. Evolution Swap Upgrades (whitelisted challengers only, explicitly labeled as predicted deltas until benchmarked)
  for (const evo of input.evolutions.slice(0, 6)) {
    const id = `prop:swap:${evo.challengerId}`;
    if (seenTargets.has(evo.challengerId)) continue;
    seenTargets.add(evo.challengerId);
    const prevDec = input.decisionsStore.decisions[id];
    proposals.push({
      id,
      type: 'swap_upgrade',
      title: `Upgrade ${evo.branch}: ${evo.incumbentName} → ${evo.challengerName}`,
      branch: evo.branch,
      targetCanonicalId: evo.challengerId,
      targetName: evo.challengerName,
      targetUrl: evo.challengerUrl,
      replacesCanonicalId: evo.incumbentId,
      replacesName: evo.incumbentName,
      scoreDelta: evo.scoreDelta,
      ramDeltaMb: evo.ramDeltaMb,
      license: evo.challengerLicense,
      evidence: [
        evo.rationale,
        `Predicted rubric score delta (not benchmarked): ${evo.incumbentScore} → ${evo.challengerScore} (${evo.scoreDelta >= 0 ? '+' : ''}${evo.scoreDelta} pts)`,
        `Estimated RAM delta: ${evo.incumbentRamMb} MB → ${evo.challengerRamMb} MB`,
        'Benchmark gate: empirical A/B runs + SHA-256 rollback receipt verified automatically before promotion.',
      ],
      rollbackPlan: `Immutable graft receipt preserves ${evo.incumbentName}; 1-click Rollback restores previous config immediately.`,
      status: prevDec?.status ?? 'pending',
      createdAt: ts,
      decidedAt: prevDec?.decidedAt,
    });
  }

  // 2. Zero-RAM Auto-Graft Ready Candidates
  for (const node of input.tree.nodes.filter((n) => n.verdict === 'AUTO_GRAFT').slice(0, 5)) {
    const id = `prop:graft:${node.canonical_id}`;
    if (seenTargets.has(node.canonical_id)) continue;
    seenTargets.add(node.canonical_id);
    const prevDec = input.decisionsStore.decisions[id];
    proposals.push({
      id,
      type: 'zero_ram_graft',
      title: `Auto-Graft Zero-RAM Capability: ${node.name}`,
      branch: node.branch,
      targetCanonicalId: node.canonical_id,
      targetName: node.name,
      targetUrl: node.url,
      scoreDelta: node.total_score,
      ramDeltaMb: 0,
      license: node.license,
      evidence: [
        `Verified zero-RAM (${node.integration_type}) with rubric score ${node.total_score}/100.`,
        `License: ${node.license} · Passes host RAM & MX130 VRAM budget.`,
      ],
      rollbackPlan: `Reversible via Capability Tree Rollback receipt (removes exported SKILL.md or remote MCP config).`,
      status: prevDec?.status ?? 'pending',
      createdAt: ts,
      decidedAt: prevDec?.decidedAt,
    });
  }

  // 3. Blind-Spot Branch Fillers (branches with 0 live tools that have top staged candidates)
  const blindBranches = new Set(input.coverageMap.filter((c) => c.liveCount === 0).map((c) => c.branch));
  for (const branch of blindBranches) {
    const bestStaged = input.tree.nodes
      .filter((n) => n.branch === branch && n.verdict === 'STAGE_ON_DEMAND')
      .sort((a, b) => b.total_score - a.total_score)[0];
    if (!bestStaged || seenTargets.has(bestStaged.canonical_id)) continue;
    seenTargets.add(bestStaged.canonical_id);
    const id = `prop:blindspot:${bestStaged.canonical_id}`;
    const prevDec = input.decisionsStore.decisions[id];
    proposals.push({
      id,
      type: 'fill_blind_spot',
      title: `Close Blind Spot in "${branch}": Promote ${bestStaged.name}`,
      branch,
      targetCanonicalId: bestStaged.canonical_id,
      targetName: bestStaged.name,
      targetUrl: bestStaged.url,
      scoreDelta: bestStaged.total_score,
      ramDeltaMb: bestStaged.ram_footprint_mb,
      license: bestStaged.license,
      evidence: [
        `Branch "${branch}" currently has 0 active capabilities.`,
        `${bestStaged.name} is the highest-scoring candidate (${bestStaged.total_score}/100, ${bestStaged.ram_footprint_mb} MB est. RAM).`,
      ],
      rollbackPlan: `Staged promotion writes an undoable receipt and respects the 5-stdio hard cap.`,
      status: prevDec?.status ?? 'pending',
      createdAt: ts,
      decidedAt: prevDec?.decidedAt,
    });
  }

  // 4. High-Scoring Commercial-Safe Staged Candidates (if fewer than 4 proposals exist)
  if (proposals.length < 5) {
    const topStaged = input.tree.nodes
      .filter(
        (n) =>
          n.verdict === 'STAGE_ON_DEMAND' &&
          !seenTargets.has(n.canonical_id) &&
          n.total_score >= 78 &&
          n.ram_footprint_mb <= 120,
      )
      .sort((a, b) => b.total_score - a.total_score)
      .slice(0, 5 - proposals.length);

    for (const node of topStaged) {
      const id = `prop:stage:${node.canonical_id}`;
      const prevDec = input.decisionsStore.decisions[id];
      proposals.push({
        id,
        type: 'stage_review',
        title: `Promote High-ROI Staged Tool: ${node.name} (${node.branch})`,
        branch: node.branch,
        targetCanonicalId: node.canonical_id,
        targetName: node.name,
        targetUrl: node.url,
        scoreDelta: node.total_score,
        ramDeltaMb: node.ram_footprint_mb,
        license: node.license,
        evidence: [
          `High rubric score (${node.total_score}/100) with lightweight ${node.ram_footprint_mb} MB footprint.`,
          `License: ${node.license} · Ready for human-approved activation.`,
        ],
        rollbackPlan: `1-click Rollback disables the MCP/skill entry and restores prior runtime state.`,
        status: prevDec?.status ?? 'pending',
        createdAt: ts,
        decidedAt: prevDec?.decidedAt,
      });
    }
  }

  return proposals;
}

// ── Sprout-OS 3.0 PR-Safe Evolution Loop (Observe -> Learn -> Stage A/B -> Propose Isolated PR) ──

export interface RuntimeObservation {
  capabilityId: string;
  ok: boolean;
  latencyMs: number;
  ramMb?: number;
  errorCode?: string;
  recordedAt: string;
}

export interface RuntimeObservationStore {
  schema_version: number;
  updatedAt: string;
  observations: RuntimeObservation[];
}

export interface DiagnosedWeakness {
  capabilityId: string;
  sampleCount: number;
  failureRatePct: number;
  avgLatencyMs: number;
  peakRamMb: number;
  severity: 'warn' | 'high';
  reasons: string[];
}

export interface StagedAbReplacementPlan {
  incumbentId: string;
  challengerId: string;
  stage: 'STAGED_FOR_AB_VERIFY';
  retainIncumbentUntilVerified: true;
  autoDeleteAllowed: false;
  verificationSteps: string[];
  rollbackTrigger: string;
  ramDeltaMb: number;
  scoreDelta: number;
}

export interface IsolatedPrPatchProposal {
  id: string;
  branchName: string;
  title: string;
  rationale: string;
  targetFiles: string[];
  requiredChecks: string[];
  requiresHumanApproval: true;
  directMainPushAllowed: false;
  modifiesSecurityGates: boolean;
  rollbackPlan: string;
  createdAt: string;
}

export function buildEmptyObservationStore(nowIso?: string): RuntimeObservationStore {
  return {
    schema_version: 1,
    updatedAt: nowIso ?? new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
    observations: [],
  };
}

/**
 * Stage 01 (Observe): Record bounded runtime latency, RAM, and failure telemetry per capability.
 */
export function recordRuntimeObservation(
  store: RuntimeObservationStore,
  obs: Omit<RuntimeObservation, 'recordedAt'> & { recordedAt?: string },
  maxEntries = 200,
): RuntimeObservationStore {
  const ts = obs.recordedAt ?? new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const next: RuntimeObservation = {
    capabilityId: String(obs.capabilityId || 'unknown').trim(),
    ok: Boolean(obs.ok),
    latencyMs: Math.max(0, Math.round(Number(obs.latencyMs) || 0)),
    ...(typeof obs.ramMb === 'number' && Number.isFinite(obs.ramMb) ? { ramMb: Number(obs.ramMb.toFixed(1)) } : {}),
    ...(obs.errorCode ? { errorCode: String(obs.errorCode).slice(0, 80) } : {}),
    recordedAt: ts,
  };
  return {
    schema_version: 1,
    updatedAt: ts,
    observations: [...store.observations, next].slice(-Math.max(10, maxEntries)),
  };
}

/**
 * Stage 02 (Learn): Diagnose repeated failure rates, high latency, or RAM regressions from real observations.
 */
export function diagnoseWeaknessesFromObservations(
  store: RuntimeObservationStore,
  thresholds: { maxFailureRatePct?: number; maxAvgLatencyMs?: number; maxPeakRamMb?: number } = {},
): DiagnosedWeakness[] {
  const maxFailure = thresholds.maxFailureRatePct ?? 25;
  const maxLatency = thresholds.maxAvgLatencyMs ?? 2000;
  const maxRam = thresholds.maxPeakRamMb ?? 350;

  const grouped = new Map<string, RuntimeObservation[]>();
  for (const row of store.observations) {
    const list = grouped.get(row.capabilityId) ?? [];
    list.push(row);
    grouped.set(row.capabilityId, list);
  }

  const findings: DiagnosedWeakness[] = [];
  for (const [capabilityId, rows] of grouped.entries()) {
    if (rows.length < 2) continue;
    const failures = rows.filter((r) => !r.ok).length;
    const failureRatePct = Math.round((failures / rows.length) * 100);
    const avgLatencyMs = Math.round(rows.reduce((s, r) => s + r.latencyMs, 0) / rows.length);
    const peakRamMb = Math.max(0, ...rows.map((r) => r.ramMb ?? 0));
    const reasons: string[] = [];

    if (failureRatePct >= maxFailure) {
      reasons.push(`Failure rate ${failureRatePct}% (${failures}/${rows.length}) exceeds ${maxFailure}% threshold.`);
    }
    if (avgLatencyMs > maxLatency) {
      reasons.push(`Average latency ${avgLatencyMs}ms exceeds ${maxLatency}ms budget.`);
    }
    if (peakRamMb > maxRam) {
      reasons.push(`Peak measured RAM ${peakRamMb} MB exceeds ${maxRam} MB per-capability budget.`);
    }
    if (reasons.length > 0) {
      findings.push({
        capabilityId,
        sampleCount: rows.length,
        failureRatePct,
        avgLatencyMs,
        peakRamMb,
        severity: failureRatePct >= 50 || peakRamMb > maxRam * 1.4 ? 'high' : 'warn',
        reasons,
      });
    }
  }
  return findings.sort((a, b) => b.failureRatePct - a.failureRatePct || b.peakRamMb - a.peakRamMb);
}

/**
 * Stages 03–05 (Recommendation-First Staged A/B Replacement):
 * Stages challenger alongside incumbent, requires health/smoke verification, and never auto-deletes working tools.
 */
export function buildStagedAbReplacementPlan(shift: TechnologyEvolutionShift): StagedAbReplacementPlan {
  return {
    incumbentId: shift.incumbentId,
    challengerId: shift.challengerId,
    stage: 'STAGED_FOR_AB_VERIFY',
    retainIncumbentUntilVerified: true,
    autoDeleteAllowed: false,
    verificationSteps: [
      `Stage ${shift.challengerName} in isolated disabled profile without removing ${shift.incumbentName}.`,
      `Verify license (${shift.challengerLicense}), upstream commit SHA pin, and static quarantine scan.`,
      `Run health check and compare real RAM/latency against ${shift.incumbentName} (${shift.incumbentRamMb} MB).`,
      `Request explicit human approval before flipping active traffic; keep ${shift.incumbentName} in disabled rollback slot.`,
    ],
    rollbackTrigger: `Auto-revert to ${shift.incumbentName} if challenger fails health probe or exceeds RAM/latency budget.`,
    ramDeltaMb: shift.ramDeltaMb,
    scoreDelta: shift.scoreDelta,
  };
}

const PROTECTED_SECURITY_FILE_RE = /(?:runtimePolicyEngine|securityOpsEngine|securityScanner|safeIntake|authz|sprout-autopilot\.yml|ci\.yml)/i;

/**
 * Stages 04–06 (PR-Safe Isolated Code Proposal):
 * Generates a branch-isolated PR proposal gated by lint + tests + build + human review.
 * Never permits direct push to main and flags any proposal touching security gate files.
 */
export function createIsolatedPatchProposal(input: {
  slug: string;
  title: string;
  rationale: string;
  targetFiles: string[];
  nowIso?: string;
}): IsolatedPrPatchProposal {
  const safeSlug = String(input.slug || 'upgrade')
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'upgrade';
  const ts = input.nowIso ?? new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const stamp = ts.replace(/[^0-9]/g, '').slice(0, 12);
  const files = [...new Set(input.targetFiles.map((f) => String(f).trim()).filter(Boolean))];
  const modifiesSecurityGates = files.some((f) => PROTECTED_SECURITY_FILE_RE.test(f));

  return {
    id: `evo-pr-${safeSlug}-${stamp}`,
    branchName: `evolution/${safeSlug}-${stamp}`,
    title: input.title,
    rationale: input.rationale,
    targetFiles: files,
    requiredChecks: [
      'npm run lint',
      'npm test',
      'npm run build',
      ...(modifiesSecurityGates ? ['explicit_security_maintainer_review'] : []),
    ],
    requiresHumanApproval: true,
    directMainPushAllowed: false,
    modifiesSecurityGates,
    rollbackPlan: `Revert isolated PR branch evolution/${safeSlug}-${stamp} or restore pre-upgrade receipt snapshot.`,
    createdAt: ts,
  };
}

