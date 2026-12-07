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
  scoreDelta: number;
  ramDeltaMb: number; // negative = saves RAM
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
 * Technology Evolution Tracker: compares live tools vs stronger/lighter candidates in every branch.
 */
export function detectTechnologyEvolutions(tree: TreeFile): TechnologyEvolutionShift[] {
  const byBranch = new Map<string, typeof tree.nodes>();
  for (const node of tree.nodes) {
    if (node.verdict === 'REJECT_HW_OR_RISK') continue;
    const list = byBranch.get(node.branch) ?? [];
    list.push(node);
    byBranch.set(node.branch, list);
  }

  const shifts: TechnologyEvolutionShift[] = [];
  for (const [branch, members] of byBranch.entries()) {
    const live = members.filter((m) => m.verdict === 'ALREADY_LIVE');
    const challengers = members
      .filter((m) => m.verdict !== 'ALREADY_LIVE')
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
        scoreDelta,
        ramDeltaMb,
        rationale:
          ramDeltaMb < 0
            ? `${bestChallenger.name} cuts RAM by ${Math.abs(ramDeltaMb)} MB (${scoreDelta >= 0 ? `+${scoreDelta}` : scoreDelta} pts) vs ${weakestLive.name} in ${branch}.`
            : `${bestChallenger.name} outscores ${weakestLive.name} by +${scoreDelta} pts (${bestChallenger.license}) in ${branch}.`,
      });
    }
  }

  return shifts.sort((a, b) => b.scoreDelta - a.scoreDelta || a.ramDeltaMb - b.ramDeltaMb);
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

  // 1. Evolution Swap Upgrades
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
        `Rubric score: ${evo.incumbentScore} → ${evo.challengerScore} (${evo.scoreDelta >= 0 ? '+' : ''}${evo.scoreDelta} pts)`,
        `RAM delta: ${evo.incumbentRamMb} MB → ${evo.challengerRamMb} MB`,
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
