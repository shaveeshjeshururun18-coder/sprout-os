import type { AutopilotTickLog } from './autopilot';
import type { AutonomousUpgradeProposal } from './evolutionEngine';
import { FREE_RESEARCH_ADDONS } from './freeResearchAddons';
import { HIDDEN_GEM_SEARCH_PACKS } from './hiddenGemHunter';
import { HISTORICAL_ERA_LABELS, HISTORICAL_HARVEST_PACKS, type VaultAssetItem, type VaultEraBucket } from './historicalVault';
import type { ExperimentMemoryRecord } from './integrationFactory';
import type { SafeHandsFreeConfig } from './safeHandsFree';
import type { GraftReceipt } from './types';

export type EvolutionHistoryCategory =
  | 'discovery_sweep'
  | 'historical_era'
  | 'upgrade_proposal'
  | 'graft_rollback'
  | 'experiment_memory'
  | 'governance_milestone';

export type AutonomyTier =
  | 'autonomous_safe'
  | 'human_approval_required'
  | 'human_approved'
  | 'rolled_back';

export interface EvolutionHistoryEvent {
  id: string;
  timestamp: string;
  category: EvolutionHistoryCategory;
  autonomyTier: AutonomyTier;
  title: string;
  summary: string;
  source: string;
  eraLabel?: string;
  targetUrl?: string;
  metrics: string[];
}

export interface EvolutionHistoryStore {
  schema_version: 1;
  updatedAt: string;
  records: EvolutionHistoryEvent[];
}

export interface GovernanceRuleItem {
  id: string;
  stage: string;
  action: string;
  mode: 'autonomous_safe' | 'safe_hands_free' | 'human_approval_required';
  guardrail: string;
}

export interface MegaOmniSweepCoverage {
  targets: Array<{
    id: string;
    label: string;
    packIds: string[];
    addonIds: string[];
    channels: string[];
  }>;
  channels: string[];
  historicalEras: string[];
  totalSearchPacks: number;
  totalZeroKeyAddons: number;
  totalHistoricalPacks: number;
}

export interface AutonomyPolicyEnforcement {
  canAutoDiscover: true;
  canAutoEvaluateAndStage: true;
  canAutoApplySafeLowRisk: boolean;
  autoRollbackArmed: true;
  canAutoModifyLiveHost: false;
  canAutoMergePr: false;
  canAutoReplaceLiveTool: false;
  canAutoExposeSecrets: false;
  requiresHumanApprovalForLiveChanges: true;
  rollbackGuaranteedForApprovedChanges: true;
}

export const AUTONOMY_POLICY_ENFORCEMENT: AutonomyPolicyEnforcement = {
  canAutoDiscover: true,
  canAutoEvaluateAndStage: true,
  canAutoApplySafeLowRisk: true,
  autoRollbackArmed: true,
  canAutoModifyLiveHost: false,
  canAutoMergePr: false,
  canAutoReplaceLiveTool: false,
  canAutoExposeSecrets: false,
  requiresHumanApprovalForLiveChanges: true,
  rollbackGuaranteedForApprovedChanges: true,
};

export function buildAutonomyPolicyForHandsFree(config?: SafeHandsFreeConfig | null): AutonomyPolicyEnforcement {
  return {
    ...AUTONOMY_POLICY_ENFORCEMENT,
    canAutoApplySafeLowRisk: Boolean(config?.enabled),
  };
}

export const EVOLUTION_GOVERNANCE_RULES: readonly GovernanceRuleItem[] = [
  {
    id: 'gov-discover',
    stage: '1. Discover (Mega Mode)',
    action: 'Search GitHub (historical + fresh), YouTube Shorts, YouTube Videos, Official Docs, arXiv PDFs & MCP Registry for Obsidian MCP, free API tiers, free MCPs & free agents',
    mode: 'autonomous_safe',
    guardrail: 'Read-only metadata fetch; never executes untrusted repo scripts; respects RAM floor.',
  },
  {
    id: 'gov-qualify',
    stage: '2. Qualify & Scan',
    action: 'Run static security scan, SPDX license check, CycloneDX SBOM generation & 8 GB RAM compatibility evaluation',
    mode: 'autonomous_safe',
    guardrail: 'Hard-rejects malicious payloads, secret exfiltration, unknown licenses & RAM-heavy traps.',
  },
  {
    id: 'gov-prototype',
    stage: '3. Prototype & Benchmark',
    action: 'Stage candidate in isolation, run Promptfoo/MCP verification fixtures, and record baseline vs. challenger telemetry',
    mode: 'autonomous_safe',
    guardrail: 'Isolated worktree only; failed experiments are saved to memory so bad upgrades are not repeated.',
  },
  {
    id: 'gov-propose',
    stage: '4. Propose Upgrade / Draft PR',
    action: 'Prepare digest-bound upgrade proposals and read-only evidence draft PRs with rollback plans',
    mode: 'autonomous_safe',
    guardrail: 'No direct pushes to main; no auto-merge.',
  },
  {
    id: 'gov-live-swap',
    stage: '5. Verified Safe Upgrades (Skills, Free MCPs & Swaps)',
    action: 'Apply permissive-license (MIT/Apache-2.0) 0 MB skills, free MCPs, or benchmark-passed upgrades',
    mode: 'human_approval_required',
    guardrail: 'Enable Safe Hands-Free Mode for zero-click auto-apply with automatic post-apply health check & auto-rollback.',
  },
  {
    id: 'gov-host-sync',
    stage: '6. Live Host Sync, Secrets & High-Risk Repos (Hard Lock)',
    action: 'Write live Windows host config, edit security policy, access vault:// tokens, merge PRs, or approve high-risk/unknown-license repos',
    mode: 'human_approval_required',
    guardrail: 'Hard-locked: always requires explicit human approval + SHA-256 backup receipt; secrets remain vault:// placeholders.',
  },
] as const;

export function buildGovernanceRulesForHandsFree(config?: SafeHandsFreeConfig | null): GovernanceRuleItem[] {
  const handsFreeOn = Boolean(config?.enabled);
  const ramCap = config?.maxRamDeltaMb ?? 0;
  return EVOLUTION_GOVERNANCE_RULES.map((rule) => {
    if (rule.id !== 'gov-live-swap') return { ...rule };
    if (handsFreeOn) {
      return {
        ...rule,
        mode: 'safe_hands_free',
        guardrail: `Safe Hands-Free ON: auto-applies ≤${ramCap} MB MIT/Apache-2.0 skills, free MCPs & benchmark-passed swaps; verifies health and auto-rolls back on failure.`,
      };
    }
    return { ...rule };
  });
}

export function buildMegaOmniSweepCoverage(): MegaOmniSweepCoverage {
  const packIds = new Set(HIDDEN_GEM_SEARCH_PACKS.map((p) => p.id));
  const addonIds = new Set(FREE_RESEARCH_ADDONS.map((a) => a.id));
  const pickPacks = (ids: string[]) => ids.filter((id) => packIds.has(id));
  const pickAddons = (ids: string[]) => ids.filter((id) => addonIds.has(id));

  return {
    targets: [
      {
        id: 'obsidian-mcp',
        label: 'Obsidian MCP & Vault Skills',
        packIds: pickPacks(['obsidian-mcp-vault']),
        addonIds: pickAddons(['obsidian-mcp-server', 'obsidian-official-skills']),
        channels: ['GitHub Repos', 'YouTube Shorts', 'YouTube Videos', 'Official Docs'],
      },
      {
        id: 'free-api-keys',
        label: 'Free LLM API Tiers (No Card)',
        packIds: pickPacks(['free-apis-research']),
        addonIds: pickAddons(['awesome-freellm-apis', 'free-llm-directory']),
        channels: ['GitHub Repos', 'YouTube Shorts', 'YouTube Videos', 'Official Docs'],
      },
      {
        id: 'free-mcps',
        label: 'Free Zero-Key MCP Servers',
        packIds: pickPacks(['hidden-agent-mcps', 'free-apis-research']),
        addonIds: pickAddons([
          'duckduckgo-mcp-server',
          'mcp-youtube-transcript',
          'you-com-free-mcp',
          'context7-remote-docs',
          'awesome-free-mcp-directory',
        ]),
        channels: ['Official MCP Registry', 'GitHub Repos', 'YouTube Shorts', 'YouTube Videos', 'Official Docs'],
      },
      {
        id: 'free-agents',
        label: 'Free Open-Source AI Agents',
        packIds: pickPacks(['free-ai-agents-everywhere', 'browser-automation-workflows', 'low-ram-models']),
        addonIds: pickAddons(['awesome-free-ai-agents', 'jina-reader']),
        channels: ['GitHub Repos', 'YouTube Shorts', 'YouTube Videos', 'Official Docs', 'arXiv PDFs'],
      },
    ],
    channels: [
      'YouTube Shorts',
      'YouTube Long-Form Videos',
      'Official Docs & PDFs',
      'GitHub Repos (Historical + Fresh)',
      'Official MCP Registry & Hugging Face',
    ],
    historicalEras: [
      HISTORICAL_ERA_LABELS.foundations_pre_2022,
      HISTORICAL_ERA_LABELS.modern_2022_2024,
      HISTORICAL_ERA_LABELS.current_2025_now,
    ],
    totalSearchPacks: HIDDEN_GEM_SEARCH_PACKS.length,
    totalZeroKeyAddons: FREE_RESEARCH_ADDONS.length,
    totalHistoricalPacks: HISTORICAL_HARVEST_PACKS.length,
  };
}

export function buildEmptyEvolutionHistoryStore(nowIso?: string): EvolutionHistoryStore {
  return {
    schema_version: 1,
    updatedAt: nowIso ?? new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
    records: [],
  };
}

export function appendEvolutionHistoryRecord(
  store: EvolutionHistoryStore,
  record: EvolutionHistoryEvent,
  nowIso?: string,
): EvolutionHistoryStore {
  const ts = nowIso ?? new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const deduped = store.records.filter((r) => r.id !== record.id);
  return {
    schema_version: 1,
    updatedAt: ts,
    records: [record, ...deduped].slice(0, 150),
  };
}

function normalizeTimestamp(raw: string | undefined | null, fallback: string): string {
  if (!raw || typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}T/.test(trimmed)) return trimmed;
  const compact = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/i.exec(trimmed);
  if (compact) {
    return `${compact[1]}-${compact[2]}-${compact[3]}T${compact[4]}:${compact[5]}:${compact[6]}Z`;
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return `${trimmed}T00:00:00Z`;
  return fallback;
}

export function buildEvolutionHistoryTimeline(input: {
  autopilotHistory?: AutopilotTickLog[];
  receipts?: GraftReceipt[];
  proposals?: AutonomousUpgradeProposal[];
  experiments?: ExperimentMemoryRecord[];
  vaultItems?: VaultAssetItem[];
  customRecords?: EvolutionHistoryEvent[];
  nowIso?: string;
}): EvolutionHistoryEvent[] {
  const nowIso = input.nowIso ?? new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const byId = new Map<string, EvolutionHistoryEvent>();

  const push = (ev: EvolutionHistoryEvent) => {
    if (!byId.has(ev.id)) {
      byId.set(ev.id, ev);
    }
  };

  // 1. Persisted custom evolution milestones (e.g., Mega Omni-Sweep triggers, governance events)
  for (const rec of input.customRecords ?? []) {
    push({
      ...rec,
      timestamp: normalizeTimestamp(rec.timestamp, nowIso),
      metrics: Array.isArray(rec.metrics) ? rec.metrics : [],
    });
  }

  // 2. Autopilot & Mega Mode sweep ticks
  for (const tick of input.autopilotHistory ?? []) {
    const metrics: string[] = [
      tick.phase,
      `${tick.reposSaved} repos`,
      `${tick.videosArchived} videos/Shorts`,
    ];
    if (tick.grafted > 0) metrics.push(`${tick.grafted} staged/grafted`);
    if (tick.etag304Hits > 0) metrics.push(`${tick.etag304Hits} ETag 304s`);

    push({
      id: `autopilot:${tick.tickId}`,
      timestamp: normalizeTimestamp(tick.finishedAt || tick.startedAt, nowIso),
      category: 'discovery_sweep',
      autonomyTier: 'autonomous_safe',
      title: tick.jobLabel,
      summary: tick.summary,
      source: `Autopilot (${tick.jobKind})`,
      metrics,
    });
  }

  // 3. Upgrade proposals (pending human approval vs. approved vs. dismissed)
  for (const prop of input.proposals ?? []) {
    const autonomyTier: AutonomyTier =
      prop.status === 'approved'
        ? 'human_approved'
        : prop.status === 'dismissed'
          ? 'rolled_back'
          : 'human_approval_required';

    push({
      id: `proposal:${prop.id}`,
      timestamp: normalizeTimestamp(prop.decidedAt || prop.createdAt, nowIso),
      category: 'upgrade_proposal',
      autonomyTier,
      title: prop.title,
      summary: prop.evidence[0] || prop.rollbackPlan,
      source: `Evolution Engine (${prop.type.replace(/_/g, ' ')})`,
      targetUrl: prop.targetUrl,
      metrics: [
        `Status: ${prop.status}`,
        'Human approval required',
        prop.ramDeltaMb <= 0
          ? `${prop.ramDeltaMb} MB RAM delta`
          : `+${prop.ramDeltaMb} MB RAM delta`,
      ],
    });
  }

  // 4. Graft & rollback receipts
  for (const receipt of input.receipts ?? []) {
    const isRollback = receipt.status === 'rolled_back' || Boolean(receipt.rolled_back_at);
    const isHandsFreeAuto = receipt.action === 'safe_hands_free_auto_apply';
    const label = receipt.canonical_id || receipt.action || receipt.receipt_id;
    push({
      id: `receipt:${receipt.receipt_id}`,
      timestamp: normalizeTimestamp(receipt.rolled_back_at || receipt.timestamp, nowIso),
      category: 'graft_rollback',
      autonomyTier: isRollback
        ? 'rolled_back'
        : isHandsFreeAuto
          ? 'autonomous_safe'
          : 'human_approved',
      title: isRollback
        ? `Rolled back ${label}`
        : isHandsFreeAuto
          ? `Safe Hands-Free Auto-Applied ${label}`
          : `Integrated ${label} (${receipt.action})`,
      summary:
        receipt.installed_paths.length > 0
          ? `Paths: ${receipt.installed_paths.slice(0, 2).join(', ')}`
          : `Status: ${receipt.status}`,
      source: isHandsFreeAuto ? 'Safe Hands-Free Engine' : 'Guarded Grafter',
      targetUrl: receipt.source_url || undefined,
      metrics: [
        receipt.action,
        isRollback ? 'Auto-rolled back cleanly' : 'Rollback receipt stored',
      ],
    });
  }

  // 5. Specialist review & experiment memory records
  for (const exp of input.experiments ?? []) {
    const autonomyTier: AutonomyTier =
      exp.outcome === 'adopted_draft_pr'
        ? 'human_approval_required'
        : exp.outcome === 'held_for_review'
          ? 'human_approval_required'
          : 'autonomous_safe';

    const metrics: string[] = [
      `Outcome: ${exp.outcome.replace(/_/g, ' ')}`,
      exp.environment,
    ];
    if (exp.measuredRamDeltaMb !== null) {
      metrics.push(`${exp.measuredRamDeltaMb} MB measured RAM`);
    }
    push({
      id: `experiment:${exp.experimentId}`,
      timestamp: normalizeTimestamp(exp.recordedAt, nowIso),
      category: 'experiment_memory',
      autonomyTier,
      title: `Experiment: ${exp.candidateRepo}`,
      summary: `${exp.lessons} Next: ${exp.nextHypothesis}`,
      source: 'Verification Lab Memory',
      targetUrl: `https://github.com/${exp.candidateRepo}`,
      metrics,
    });
  }

  // 6. Historical Knowledge Vault era summary milestones (so historical evolution across eras is visible)
  const eraGroups: Record<VaultEraBucket, VaultAssetItem[]> = {
    foundations_pre_2022: [],
    modern_2022_2024: [],
    current_2025_now: [],
  };
  for (const item of input.vaultItems ?? []) {
    if (eraGroups[item.era]) {
      eraGroups[item.era].push(item);
    }
  }
  const eraRepresentativeDates: Record<VaultEraBucket, string> = {
    foundations_pre_2022: '2021-12-31T00:00:00Z',
    modern_2022_2024: '2024-12-31T00:00:00Z',
    current_2025_now: nowIso,
  };

  for (const eraKey of ['current_2025_now', 'modern_2022_2024', 'foundations_pre_2022'] as VaultEraBucket[]) {
    const group = eraGroups[eraKey];
    if (group.length === 0) continue;
    const topTitles = group
      .slice(0, 3)
      .map((i) => i.title.split('—')[0].trim())
      .join(', ');
    const formats = new Set(group.map((i) => i.format));
    const latestItemDate = group
      .map((i) => normalizeTimestamp(i.lastVerifiedAt || i.publishedAt, eraRepresentativeDates[eraKey]))
      .sort()
      .reverse()[0];

    push({
      id: `era:${eraKey}`,
      timestamp: eraKey === 'current_2025_now' ? latestItemDate : eraRepresentativeDates[eraKey],
      category: 'historical_era',
      autonomyTier: 'autonomous_safe',
      title: `Historical Archive: ${HISTORICAL_ERA_LABELS[eraKey]}`,
      summary: `${group.length} verified assets preserved (including ${topTitles}).`,
      source: 'All-Time Knowledge Vault',
      eraLabel: HISTORICAL_ERA_LABELS[eraKey],
      metrics: [
        `${group.length} assets`,
        `${formats.size} formats`,
        'Zero recent-only cutoff',
      ],
    });
  }

  return [...byId.values()].sort((a, b) => b.timestamp.localeCompare(a.timestamp));
}

export function filterEvolutionHistory(
  events: EvolutionHistoryEvent[],
  opts: {
    category?: EvolutionHistoryCategory | 'all';
    autonomyTier?: AutonomyTier | 'all';
    query?: string;
  } = {},
): EvolutionHistoryEvent[] {
  const category = opts.category ?? 'all';
  const tier = opts.autonomyTier ?? 'all';
  const q = (opts.query ?? '').trim().toLowerCase();

  return events.filter((ev) => {
    if (category !== 'all' && ev.category !== category) return false;
    if (tier !== 'all' && ev.autonomyTier !== tier) return false;
    if (q) {
      const hay = `${ev.title} ${ev.summary} ${ev.source} ${ev.eraLabel ?? ''} ${ev.metrics.join(' ')}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}
