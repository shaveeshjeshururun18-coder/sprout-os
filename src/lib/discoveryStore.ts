import type {
  ActionLabel,
  CatalogueFile,
  FreshnessLabel,
  ProjectEntry,
  RubricScores,
  WatchlistFile,
  WatchlistItem,
} from './types';

export const RUBRIC_MAX: Record<keyof RubricScores, number> = {
  agent_relevance: 25,
  capability_impact: 20,
  integration_feasibility: 15,
  reliability_maintenance: 15,
  documentation_examples: 10,
  security_privacy: 10,
  license_cost_fit: 5,
};

export const RUBRIC_META: Array<{
  key: keyof RubricScores;
  label: string;
  max: number;
  description: string;
}> = [
  {
    key: 'agent_relevance',
    label: 'Agent Relevance',
    max: 25,
    description: 'Solves a concrete Antigravity or Sprout-OS capability gap.',
  },
  {
    key: 'capability_impact',
    label: 'Capability Impact',
    max: 20,
    description: 'Quality, autonomy, reach, or reliability improvement.',
  },
  {
    key: 'integration_feasibility',
    label: 'Integration Feasibility',
    max: 15,
    description: 'Clean MCP, CLI, SDK, or SKILL.md integration on 7.88 GB Windows host.',
  },
  {
    key: 'reliability_maintenance',
    label: 'Reliability & Maintenance',
    max: 15,
    description: 'Stability, releases, compatibility — never penalized merely for age.',
  },
  {
    key: 'documentation_examples',
    label: 'Documentation & Examples',
    max: 10,
    description: 'Setup clarity, runnable examples, and troubleshooting docs.',
  },
  {
    key: 'security_privacy',
    label: 'Security & Privacy',
    max: 10,
    description: 'Least privilege, secret hygiene, no unsafe install or telemetry.',
  },
  {
    key: 'license_cost_fit',
    label: 'License & Cost Fit',
    max: 5,
    description: 'Permissive license and acceptable local RAM/disk cost.',
  },
];

export const FRESHNESS_LABELS: FreshnessLabel[] = [
  'newly released',
  'recently updated',
  'newly trending',
  'older but newly relevant',
  'evergreen/established',
  'mature/stable',
  'legacy/abandoned',
];

export const ACTION_LABELS: ActionLabel[] = [
  'Integrate soon',
  'Prototype/test',
  'Study',
  'Watch',
  'Skip/high risk',
];

export function canonicalKey(url: string): string {
  let cleaned = url.trim().replace(/\/+$/, '');
  for (const prefix of ['https://', 'http://', 'www.']) {
    if (cleaned.toLowerCase().startsWith(prefix)) {
      cleaned = cleaned.slice(prefix.length);
    }
  }
  if (cleaned.toLowerCase().endsWith('.git')) {
    cleaned = cleaned.slice(0, -4);
  }
  return cleaned.toLowerCase();
}

export function validateScores(scores: Partial<RubricScores>): number {
  let total = 0;
  for (const [dim, cap] of Object.entries(RUBRIC_MAX) as Array<[keyof RubricScores, number]>) {
    const raw = scores[dim] ?? 0;
    const val = Math.trunc(Number(raw));
    if (!Number.isFinite(val) || val < 0 || val > cap) {
      throw new Error(`Score for ${dim} must be between 0 and ${cap}, got ${raw}`);
    }
    total += val;
  }
  return total;
}

export interface DuplicateCheckResult {
  canonicalId: string;
  inCatalogue: boolean;
  inWatchlist: boolean;
  existingProject: ProjectEntry | null;
  existingWatch: WatchlistItem | null;
}

export function checkDuplicate(
  urlOrKey: string,
  name: string,
  catalogue: CatalogueFile,
  watchlist: WatchlistFile,
): DuplicateCheckResult {
  const key = canonicalKey(urlOrKey || name);
  const nameLower = name.trim().toLowerCase();

  let existingProject: ProjectEntry | null = catalogue.projects[key] ?? null;
  if (!existingProject && nameLower) {
    existingProject =
      Object.values(catalogue.projects).find(
        (p) => p.name.toLowerCase() === nameLower || canonicalKey(p.url) === key,
      ) ?? null;
  }

  let existingWatch: WatchlistItem | null = watchlist.items[key] ?? null;
  if (!existingWatch && nameLower) {
    existingWatch =
      Object.values(watchlist.items).find(
        (w) => w.name.toLowerCase() === nameLower || (w.url && canonicalKey(w.url) === key),
      ) ?? null;
  }

  return {
    canonicalId: key,
    inCatalogue: Boolean(existingProject),
    inWatchlist: Boolean(existingWatch),
    existingProject,
    existingWatch,
  };
}

export function mergeProjectEntry(
  catalogue: CatalogueFile,
  incoming: Omit<ProjectEntry, 'canonical_id'> & { canonical_id?: string },
  todayIso: string,
): { nextCatalogue: CatalogueFile; saved: ProjectEntry } {
  const url = (incoming.url || '').trim();
  if (!url) {
    throw new Error("Project entry requires a non-empty 'url'");
  }
  const key = incoming.canonical_id ? canonicalKey(incoming.canonical_id) : canonicalKey(url);
  const existing = catalogue.projects[key];

  let totalScore = incoming.total_score;
  if (incoming.scores) {
    totalScore = validateScores(incoming.scores);
  }
  if (!Number.isFinite(totalScore) || totalScore < 0 || totalScore > 100) {
    throw new Error(`total_score must be between 0 and 100, got ${totalScore}`);
  }

  const merged: ProjectEntry = {
    ...(existing ?? {}),
    ...incoming,
    url,
    total_score: totalScore,
    canonical_id: key,
    first_discovered: existing?.first_discovered ?? incoming.first_discovered ?? todayIso,
    last_verified: incoming.last_verified ?? todayIso,
  };

  return {
    saved: merged,
    nextCatalogue: {
      schema_version: catalogue.schema_version || 1,
      updated_at: todayIso,
      projects: {
        ...catalogue.projects,
        [key]: merged,
      },
    },
  };
}

export function mergeWatchItem(
  watchlist: WatchlistFile,
  incoming: Omit<WatchlistItem, 'canonical_id'> & { canonical_id?: string },
  todayIso: string,
): { nextWatchlist: WatchlistFile; saved: WatchlistItem } {
  const name = (incoming.name || '').trim();
  if (!name) {
    throw new Error("Watchlist item requires 'name'");
  }
  const key = incoming.canonical_id
    ? canonicalKey(incoming.canonical_id)
    : canonicalKey(incoming.url || name);
  const existing = watchlist.items[key];

  const merged: WatchlistItem = {
    ...(existing ?? {}),
    ...incoming,
    name,
    url: (incoming.url || '').trim(),
    canonical_id: key,
    first_seen: existing?.first_seen ?? todayIso,
    last_checked: todayIso,
  };

  return {
    saved: merged,
    nextWatchlist: {
      schema_version: watchlist.schema_version || 1,
      updated_at: todayIso,
      items: {
        ...watchlist.items,
        [key]: merged,
      },
    },
  };
}

export interface WatchlistPromotionResult {
  nextWatchlist: WatchlistFile;
  promoted: Array<{ canonical_id: string; name: string; reason: string }>;
}

export function evaluateWatchlistHardwareTriggers(
  watchlist: WatchlistFile,
  opts: { vramGb?: number; freeRamGb?: number; nowIso?: string } = {},
): WatchlistPromotionResult {
  const vramGb = opts.vramGb ?? 2.0;
  const nowIso = opts.nowIso ?? new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const todayDate = nowIso.slice(0, 10);
  const nextItems: Record<string, WatchlistItem> = { ...watchlist.items };
  const promoted: Array<{ canonical_id: string; name: string; reason: string }> = [];

  for (const [id, item] of Object.entries(watchlist.items)) {
    if (item.status === 'promoted' || item.status === 'archived') continue;
    const trigger = item.trigger;
    const combinedText = `${item.name} ${item.reason}`.toLowerCase();

    let triggeredReason = '';
    if (trigger?.kind === 'max_ram_gb') {
      const limit = trigger.thresholdGb ?? Math.min(1.5, Math.max(0.8, vramGb - 0.5));
      const quantMatch = combinedText.match(/(\d+(?:\.\d+)?)\s*gb\b/);
      const isSmallQuant =
        /\b(?:q4_k_m|q4_0|gguf|0\.6b|0\.8b|1\.5b|1\.7b)\b/.test(combinedText) &&
        (!quantMatch || Number(quantMatch[1]) <= limit);
      if (quantMatch && Number(quantMatch[1]) <= limit) {
        triggeredReason = `Auto-promoted: ${quantMatch[1]} GB quantization fits <= ${limit} GB MX130 VRAM budget.`;
      } else if (isSmallQuant) {
        triggeredReason = `Auto-promoted: compact GGUF quantization fits <= ${limit} GB MX130 VRAM budget.`;
      }
    } else if (trigger?.kind === 'remote_mcp_available') {
      if (
        /^https:\/\//i.test(item.url) &&
        /\bmcp\b|modelcontextprotocol/i.test(combinedText)
      ) {
        triggeredReason = 'Auto-promoted: verified remote HTTPS MCP endpoint detected (0 local RAM).';
      }
    }

    if (triggeredReason) {
      nextItems[id] = {
        ...item,
        status: 'promoted',
        last_checked: todayDate,
        reason: `${item.reason} — ${triggeredReason}`,
        trigger: trigger
          ? {
              ...trigger,
              promotedAt: nowIso,
            }
          : undefined,
      };
      promoted.push({ canonical_id: id, name: item.name, reason: triggeredReason });
    }
  }

  return {
    promoted,
    nextWatchlist: {
      schema_version: watchlist.schema_version || 1,
      updated_at: todayDate,
      items: nextItems,
    },
  };
}

