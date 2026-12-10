export type AutopilotPhase = 'INITIAL_BOOM' | 'SLOW_TRICKLE';

export type AutopilotJobKind =
  | 'free_research_addons'
  | 'reverify_existing_catalogue'
  | 'youtube_channel_batch'
  | 'hidden_gem_pack'
  | 'unlimited_dynamic_hunt'
  | 'historical_vault_harvest'
  | 'web_models_registry';

export interface AutopilotJob {
  id: string;
  kind: AutopilotJobKind;
  label: string;
  params: {
    channelIds?: string[];
    packId?: string;
    eraPackId?: string;
    dynamicCursor?: number;
    catalogueOffset?: number;
    catalogueLimit?: number;
  };
}

export type AutopilotTickSource = 'scheduled' | 'operator_interactive';

export interface AutopilotCheckpoint {
  runId: string;
  jobId: string;
  idempotencyKey: string;
  status: 'completed' | 'failed' | 'skipped';
  reconciled: boolean;
  completedAt: string;
  artifactManifestSha256?: string;
}

export interface AutopilotTickLog {
  tickId: string;
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  phase: AutopilotPhase;
  jobId?: string;
  jobKind: AutopilotJobKind;
  jobLabel: string;
  source?: AutopilotTickSource;
  forcedOverride?: boolean;
  runId?: string;
  idempotencyKey?: string;
  status:
    | 'ok'
    | 'skipped_ram'
    | 'skipped_disabled'
    | 'skipped_idempotent'
    | 'skipped_backoff'
    | 'error';
  summary: string;
  reposSaved: number;
  videosArchived: number;
  watchlistAdded: number;
  grafted: number;
  etag304Hits: number;
}

export interface AutopilotState {
  schema_version: number;
  enabled: boolean;
  phase: AutopilotPhase;
  tickIntervalMinutes: number;
  boomIntervalMinutes: number;
  minFreeRamGb: number;
  running: boolean;
  consecutiveFailures: number;
  backoffUntil: string | null;
  lastTickAt: string | null;
  nextTickAt: string | null;
  boomCompletedAt: string | null;
  boomTotalJobs: number;
  boomCompletedJobs: number;
  initialBoomQueue: AutopilotJob[];
  trickleCursor: number;
  dynamicQueryCursor: number;
  customHuntQueries: string[];
  completedJobKeys?: string[];
  lastCheckpoint?: AutopilotCheckpoint | null;
  totals: {
    ticksRun: number;
    reposSaved: number;
    videosArchived: number;
    watchlistAdded: number;
    grafted: number;
    etag304Hits: number;
  };
  history: AutopilotTickLog[];
}

export function buildInitialBoomQueue(opts: {
  channelIds: string[];
  packIds: string[];
  catalogueCount: number;
}): AutopilotJob[] {
  const jobs: AutopilotJob[] = [];

  // 1. Install zero-key Free Research, YouTube & Free LLM API Addons pack first
  jobs.push({
    id: 'boom-free-addons',
    kind: 'free_research_addons',
    label: 'Install Free Research, YouTube & Free LLM API Addons Pack',
    params: {},
  });

  // 2. Sweep ALL tracked YouTube channels in gentle batches of 4 (captures pre-existing Shorts & videos)
  const batchSize = 4;
  for (let i = 0; i < opts.channelIds.length; i += batchSize) {
    const slice = opts.channelIds.slice(i, i + batchSize);
    jobs.push({
      id: `boom-yt-${i / batchSize + 1}`,
      kind: 'youtube_channel_batch',
      label: `Backfill YouTube Creator Radar batch ${i / batchSize + 1} (${slice.length} channels)`,
      params: { channelIds: slice },
    });
  }

  // 3. Hunt ALL Hidden-Gem problem-driven search packs (Shorts + Videos + Web + GitHub)
  for (const packId of opts.packIds) {
    jobs.push({
      id: `boom-gem-${packId}`,
      kind: 'hidden_gem_pack',
      label: `Hunt Hidden-Gem pack: ${packId}`,
      params: { packId },
    });
  }

  // 4. Re-verify pre-existing Catalogue GitHub repos in gentle ETag-cached batches of 10
  const catBatch = 10;
  const maxReverify = Math.min(Math.max(opts.catalogueCount, 10), 120);
  for (let offset = 0; offset < maxReverify; offset += catBatch) {
    jobs.push({
      id: `boom-cat-${offset}`,
      kind: 'reverify_existing_catalogue',
      label: `Re-verify pre-existing Catalogue repos (${offset + 1}-${Math.min(offset + catBatch, maxReverify)}) via ETag`,
      params: { catalogueOffset: offset, catalogueLimit: catBatch },
    });
  }

  // 5. Harvest Historical-to-Modern Usable Knowledge Vault (PDFs, arXiv, Docs, Evergreen Videos & All-Time GitHub Pillars)
  for (const eraPack of [
    { id: 'foundations_pdf_and_code', label: 'Harvest History Foundations (≤2021): PDFs, Docs & Timeless GitHub Pillars' },
    { id: 'modern_wave_2022_2024', label: 'Harvest Modern Wave (2022–2024): Local AI, RAG, ReAct/QLoRA PDFs & SaaS Kits' },
    { id: 'current_2025_2026_profitable', label: 'Harvest Current Era (2025–2026): MCP, Reasoning PDFs, Docs & Profitable Tools' },
    { id: 'obsidian_mcp_and_free_ecosystem', label: 'Harvest All-Eras Omni Pack: Obsidian MCP, Free APIs, Free MCPs & Free Agents' },
  ]) {
    jobs.push({
      id: `boom-vault-${eraPack.id}`,
      kind: 'historical_vault_harvest',
      label: eraPack.label,
      params: { eraPackId: eraPack.id },
    });
  }

  // 6. Sweep Live Web News, Hugging Face AI Models & Official MCP Registry
  jobs.push({
    id: 'boom-web-models',
    kind: 'web_models_registry',
    label: 'Sweep Hacker News, Dev.to, Hugging Face Models & Official MCP Registry',
    params: {},
  });

  return jobs;
}

export function buildDefaultAutopilotState(opts: {
  channelIds: string[];
  packIds: string[];
  catalogueCount: number;
  nowIso?: string;
}): AutopilotState {
  const nowIso = opts.nowIso ?? new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const queue = buildInitialBoomQueue(opts);
  return {
    schema_version: 1,
    enabled: false,
    phase: 'INITIAL_BOOM',
    tickIntervalMinutes: 15,
    boomIntervalMinutes: 3,
    minFreeRamGb: 0.45,
    running: false,
    consecutiveFailures: 0,
    backoffUntil: null,
    lastTickAt: null,
    nextTickAt: nowIso,
    boomCompletedAt: null,
    boomTotalJobs: queue.length,
    boomCompletedJobs: 0,
    initialBoomQueue: queue,
    trickleCursor: 0,
    dynamicQueryCursor: 0,
    customHuntQueries: [],
    completedJobKeys: [],
    lastCheckpoint: null,
    totals: {
      ticksRun: 0,
      reposSaved: 0,
      videosArchived: 0,
      watchlistAdded: 0,
      grafted: 0,
      etag304Hits: 0,
    },
    history: [],
  };
}

export function buildAutopilotIdempotencyKey(runId: string, jobId: string): string {
  const cleanRun = String(runId || 'default-run').trim();
  const cleanJob = String(jobId || 'unknown-job').trim();
  return `${cleanRun}:${cleanJob}`;
}

export interface AutopilotGuardDecision {
  allow: boolean;
  skipStatus?: 'skipped_disabled' | 'skipped_ram' | 'skipped_idempotent';
  reason?: string;
  forcedOverride: boolean;
  idempotencyKey: string;
}

/**
 * Pure guard evaluator for Autopilot ticks.
 * - Scheduled automation (`source === 'scheduled'`) ALWAYS enforces `enabled === true` (unless
 *   an explicit `allowDisabledOverride` flag is set) and ALWAYS enforces `minFreeRamGb` (cannot force).
 * - Only `operator_interactive` may request `force: true` to override RAM floor, and that override
 *   is explicitly recorded as `forcedOverride: true`.
 * - Any job whose `idempotencyKey` (`runId:jobId` or stable `jobId` already completed in the same run)
 *   is already in `completedJobKeys` is skipped with zero duplicate side effects.
 */
export function evaluateAutopilotTickGuards(
  state: AutopilotState,
  job: AutopilotJob,
  opts: {
    source: AutopilotTickSource;
    force?: boolean;
    allowDisabledOverride?: boolean;
    freeRamGb: number;
    runId?: string;
  },
): AutopilotGuardDecision {
  const runId = String(opts.runId || 'interactive').trim();
  const idempotencyKey = buildAutopilotIdempotencyKey(runId, job.id);
  const completedKeys = Array.isArray(state.completedJobKeys) ? state.completedJobKeys : [];

  // 1. Idempotency check: prevent duplicate execution on retry after crash/PR failure
  if (completedKeys.includes(idempotencyKey)) {
    return {
      allow: false,
      skipStatus: 'skipped_idempotent',
      reason: `Job '${job.id}' already completed for idempotency key '${idempotencyKey}'; skipping duplicate execution.`,
      forcedOverride: false,
      idempotencyKey,
    };
  }

  // 2. Explicit enabled=false semantics for scheduled automation
  if (opts.source === 'scheduled' && !state.enabled && !opts.allowDisabledOverride) {
    return {
      allow: false,
      skipStatus: 'skipped_disabled',
      reason: 'Autopilot is disabled (enabled=false in autopilot_state.json); scheduled tick exited without work.',
      forcedOverride: false,
      idempotencyKey,
    };
  }

  // 3. RAM floor check: scheduled mode can NEVER bypass minFreeRamGb
  const canForce = opts.source === 'operator_interactive' && Boolean(opts.force);
  if (opts.freeRamGb < state.minFreeRamGb && !canForce) {
    return {
      allow: false,
      skipStatus: 'skipped_ram',
      reason: `Paused to protect host RAM (${opts.freeRamGb} GB free < ${state.minFreeRamGb} GB floor; source=${opts.source}).`,
      forcedOverride: false,
      idempotencyKey,
    };
  }

  return {
    allow: true,
    forcedOverride: canForce && opts.freeRamGb < state.minFreeRamGb,
    idempotencyKey,
  };
}

export interface AutopilotArtifactManifestEntry {
  name: string;
  bytes: number;
  sha256: string;
}

export interface AutopilotArtifactManifest {
  schema_version: 1;
  runId: string;
  createdAt: string;
  fileCount: number;
  durableFiles: AutopilotArtifactManifestEntry[];
}

export function buildAutopilotArtifactManifest(opts: {
  runId: string;
  stagedFiles: Array<{ name: string; content: string | Buffer }>;
  sha256Fn: (data: string | Buffer) => string;
  nowIso?: string;
}): { ok: boolean; manifest?: AutopilotArtifactManifest; error?: string } {
  const createdAt = opts.nowIso ?? new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  if (!Array.isArray(opts.stagedFiles) || opts.stagedFiles.length === 0) {
    return {
      ok: false,
      error: 'Artifact staging directory is empty; refusing upload before creating manifest.',
    };
  }
  const durableFiles: AutopilotArtifactManifestEntry[] = opts.stagedFiles.map((f) => {
    const bytes = typeof f.content === 'string' ? Buffer.byteLength(f.content, 'utf8') : f.content.length;
    return {
      name: f.name,
      bytes,
      sha256: opts.sha256Fn(f.content),
    };
  });
  return {
    ok: true,
    manifest: {
      schema_version: 1,
      runId: opts.runId,
      createdAt,
      fileCount: durableFiles.length,
      durableFiles,
    },
  };
}

export function verifyUploadedArtifactListing(opts: {
  expectedArtifactName: string;
  uploadedArtifactId: string | null | undefined;
  listedArtifacts: Array<{ id?: string | number; name?: string }>;
}): { ok: boolean; error?: string } {
  if (!opts.uploadedArtifactId || !String(opts.uploadedArtifactId).trim()) {
    return {
      ok: false,
      error: `Upload step did not return an artifact ID for '${opts.expectedArtifactName}'.`,
    };
  }
  const match = (opts.listedArtifacts ?? []).find(
    (a) => a && a.name === opts.expectedArtifactName,
  );
  if (!match) {
    return {
      ok: false,
      error: `Uploaded artifact '${opts.expectedArtifactName}' (id=${opts.uploadedArtifactId}) could not be listed in GitHub Actions API; failing before PR job.`,
    };
  }
  return { ok: true };
}

/**
 * Selects the next gentle incremental job during SLOW_TRICKLE phase.
 * Rotates: 2 YouTube channels -> 1 Hidden-Gem pack -> 5 Catalogue ETag refreshes -> Web/Models delta.
 */
export function selectNextTrickleJob(
  cursor: number,
  opts: {
    channelIds: string[];
    packIds: string[];
    catalogueCount: number;
  },
): AutopilotJob {
  const slot = cursor % 5;
  if (slot === 0 && opts.channelIds.length > 0) {
    const start = (Math.floor(cursor / 5) * 2) % opts.channelIds.length;
    const picked = [
      opts.channelIds[start],
      opts.channelIds[(start + 1) % opts.channelIds.length],
    ].filter((v, idx, arr) => v && arr.indexOf(v) === idx);
    return {
      id: `trickle-yt-${cursor}`,
      kind: 'youtube_channel_batch',
      label: `Trickle check ${picked.length} YouTube channel(s) via zero-key Atom RSS`,
      params: { channelIds: picked },
    };
  }

  if (slot === 1) {
    const dynCursor = Math.floor(cursor / 5);
    return {
      id: `trickle-unlimited-${cursor}`,
      kind: 'unlimited_dynamic_hunt',
      label: `Unlimited Hidden-Gem dynamic hunt #${dynCursor + 1} (Shorts + Videos + Web + GitHub)`,
      params: { dynamicCursor: dynCursor },
    };
  }

  if (slot === 2 && opts.catalogueCount > 0) {
    const batch = 5;
    const offset = (Math.floor(cursor / 5) * batch) % Math.max(opts.catalogueCount, 1);
    return {
      id: `trickle-cat-${cursor}`,
      kind: 'reverify_existing_catalogue',
      label: `Trickle ETag re-verify pre-existing repos (${offset + 1}-${offset + batch})`,
      params: { catalogueOffset: offset, catalogueLimit: batch },
    };
  }

  if (slot === 3) {
    const eraPackIds = [
      'foundations_pdf_and_code',
      'modern_wave_2022_2024',
      'current_2025_2026_profitable',
      'obsidian_mcp_and_free_ecosystem',
    ];
    const eraPackId = eraPackIds[Math.floor(cursor / 5) % eraPackIds.length];
    return {
      id: `trickle-vault-${cursor}`,
      kind: 'historical_vault_harvest',
      label: `Trickle Historical→Modern PDFs, Docs & GitHub harvest (${eraPackId})`,
      params: { eraPackId },
    };
  }

  return {
    id: `trickle-web-${cursor}`,
    kind: 'web_models_registry',
    label: 'Trickle delta sweep: Web News, AI Models & Official MCP Registry',
    params: {},
  };
}

/**
 * Pure state transition helper after a tick completes (or fails/skips).
 */
export function advanceAutopilotState(
  state: AutopilotState,
  log: AutopilotTickLog,
  opts: {
    poppedBoomJob: boolean;
    nowMs?: number;
  },
): AutopilotState {
  const nowMs = opts.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString().replace(/\.\d{3}Z$/, 'Z');
  const nextQueue = opts.poppedBoomJob ? state.initialBoomQueue.slice(1) : [...state.initialBoomQueue];
  let nextPhase: AutopilotPhase = state.phase;
  let boomCompletedAt = state.boomCompletedAt;
  let boomCompletedJobs = state.boomCompletedJobs;
  let trickleCursor = state.trickleCursor;
  let dynamicQueryCursor = state.dynamicQueryCursor ?? 0;

  const prevKeys = Array.isArray(state.completedJobKeys) ? state.completedJobKeys : [];
  let completedJobKeys = prevKeys;
  let lastCheckpoint = state.lastCheckpoint ?? null;

  if (log.status === 'ok') {
    if (opts.poppedBoomJob) {
      boomCompletedJobs += 1;
      if (nextQueue.length === 0) {
        nextPhase = 'SLOW_TRICKLE';
        boomCompletedAt = nowIso;
      }
    } else if (state.phase === 'SLOW_TRICKLE') {
      trickleCursor += 1;
      if (log.jobKind === 'unlimited_dynamic_hunt') {
        dynamicQueryCursor += 1;
      }
    }
    if (log.idempotencyKey && !completedJobKeys.includes(log.idempotencyKey)) {
      completedJobKeys = [...completedJobKeys, log.idempotencyKey].slice(-100);
    }
    if (log.runId && log.jobId && log.idempotencyKey) {
      lastCheckpoint = {
        runId: log.runId,
        jobId: log.jobId,
        idempotencyKey: log.idempotencyKey,
        status: 'completed',
        reconciled: false,
        completedAt: nowIso,
      };
    }
  }

  const consecutiveFailures = log.status === 'error' ? state.consecutiveFailures + 1 : 0;
  const backoffMinutes =
    consecutiveFailures === 0
      ? 0
      : Math.min(30, 2 * Math.pow(2, consecutiveFailures - 1));
  const backoffUntil =
    backoffMinutes > 0
      ? new Date(nowMs + backoffMinutes * 60_000).toISOString().replace(/\.\d{3}Z$/, 'Z')
      : null;

  const intervalMin =
    backoffMinutes > 0
      ? backoffMinutes
      : nextPhase === 'INITIAL_BOOM'
        ? Math.max(1, state.boomIntervalMinutes)
        : Math.max(2, state.tickIntervalMinutes);
  const nextTickAt = new Date(nowMs + intervalMin * 60_000).toISOString().replace(/\.\d{3}Z$/, 'Z');

  const isWorkExecuted = log.status === 'ok' || log.status === 'error';

  return {
    ...state,
    phase: nextPhase,
    running: false,
    consecutiveFailures,
    backoffUntil,
    lastTickAt: nowIso,
    nextTickAt,
    boomCompletedAt,
    boomCompletedJobs,
    initialBoomQueue: nextQueue,
    trickleCursor,
    dynamicQueryCursor,
    completedJobKeys,
    lastCheckpoint,
    totals: {
      ticksRun: state.totals.ticksRun + (isWorkExecuted ? 1 : 0),
      reposSaved: state.totals.reposSaved + log.reposSaved,
      videosArchived: state.totals.videosArchived + log.videosArchived,
      watchlistAdded: state.totals.watchlistAdded + log.watchlistAdded,
      grafted: state.totals.grafted + log.grafted,
      etag304Hits: state.totals.etag304Hits + log.etag304Hits,
    },
    history: [log, ...state.history].slice(0, 30),
  };
}
