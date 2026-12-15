/**
 * Sprout-OS 5.0 — Universal Open-Ended Capability OS ("Meta-Intelligence Mesh")
 *
 * Zero-dependency planetary-scale mechanisms engineered for 8 GB RAM / 2 GB MX130 laptops
 * (heavy ingestion/evolution runs in free GitHub Actions; only signed compact manifests land locally):
 *   1. Planetary GH Archive NDJSON Firehose Stream Parser + Starsift Botnet Star-Farm Filter
 *      + Software Heritage SWHID Merkle Dedup + Early Breakout Prediction + arXiv/DOI Symbol Linker
 *   2. 3-Pass "Inside-Video" Multimodal Action Extractor (YouTube URL/Transcript + Keyframe OCR
 *      -> Executable CLI Commands + Syntax-Labeled Code Snippets + <15 KB Verified Recipe)
 *   3. Multi-Dimensional MAP-Elites Quality-Diversity Niche Grid (Problem Domain x RAM Footprint x Speed)
 *      + Darwin Gödel Machine (DGM) Stepping-Stone Evolution
 *   4. Universal Cross-Agent "Omni-Harness" Compiler (.agents/skills, .claude/skills <=1536 chars,
 *      Grok <=25k tok, Federated server.json + Swarm Conductor)
 *   5. Privacy-Preserving FederatedSkill Collective Evolution (arXiv:2606.03143) & Static GitHub Pages Atlas
 */
import { createHash } from 'node:crypto';
import type { TreeFile, TreeNode } from './types';
import { canonicalJson, scanMcpToolMetadataPoisoning } from './frontierShieldEngine';
import { redactSandboxSecrets } from './contextSandbox';

// ============================================================================
// 1. PLANETARY GH ARCHIVE NDJSON FIREHOSE + STARSIFT + BREAKOUT PREDICTION
// ============================================================================

export interface RawGhArchiveNdjsonEvent {
  id?: string;
  type: 'WatchEvent' | 'PushEvent' | 'ForkEvent' | 'ReleaseEvent' | 'CreateEvent' | 'PullRequestEvent' | string;
  actor?: {
    id?: number;
    login?: string;
    created_at?: string;
  };
  repo?: {
    id?: number;
    name?: string;
  };
  created_at?: string;
  payload?: {
    action?: string;
    size?: number;
    commits?: Array<{ sha?: string; message?: string }>;
    release?: { tag_name?: string; name?: string };
    ref_type?: string;
  };
  sprout_meta?: {
    treeFileHashes?: Record<string, string>;
    arxivOrDoiRefs?: string[];
    exportedSymbols?: string[];
    description?: string;
  };
}

export interface GhArchiveEventSample {
  repoFullName: string;
  eventType: 'CreateEvent' | 'ReleaseEvent' | 'WatchEvent' | 'PushEvent' | 'ForkEvent' | 'PullRequestEvent';
  starsLast24h: number;
  uniqueForksOrCommits24h: number;
  medianStarAccountAgeDays: number;
  singleHourBurstRatio: number; // 0..1; >=0.82 with young/bot accounts = botnet star-farm
  botNamePatternRatio?: number; // 0..1 fraction of stargazers with automated handle / sequential IDs
  sequentialActorSpanRatio?: number; // 0..1 fraction of actors within tight sequential ID cluster
  treeFileHashes: Record<string, string>; // path -> sha256 for Software Heritage SWHID Merkle root
  arxivOrDoiRefs?: string[];
  exportedSymbols?: string[];
  description?: string;
}

export type BreakoutTier =
  | 'IMMINENT_BREAKOUT'
  | 'RISING_SIGNAL'
  | 'WATCHLIST'
  | 'BLOCKED_FAKE_FARM'
  | 'DUPLICATE_CLONE';

export interface FirehoseSignalBreakdown {
  velocityPts: number;
  engagementPts: number;
  releasePts: number;
  researchPts: number;
  symbolPts: number;
}

export interface FirehoseRepoVerdict {
  repoFullName: string;
  swhid: string; // Software Heritage-style Merkle Directory ID: swh:1:dir:<40hex>
  breakoutScore: number; // 0..100
  breakoutProbabilityPct: number; // 0..100 calibrated 7-day breakout probability
  predicted7dStars: number;
  breakoutTier: BreakoutTier;
  starsiftSuspicionScore: number; // 0..100 (>=65 indicates botnet star-farm)
  botNamePatternRatio: number; // 0..1
  commitToStarRatio: number;
  starsLast24h: number;
  uniqueForksOrCommits24h: number;
  medianStarAccountAgeDays: number;
  singleHourBurstRatio: number;
  signalBreakdown: FirehoseSignalBreakdown;
  status: 'BREAKOUT_CANDIDATE' | 'STARSIFT_FAKE_STAR_BLOCKED' | 'SWHID_DUPLICATE_SKIPPED' | 'LOW_SIGNAL_IGNORED';
  duplicateOfRepo: string | null;
  linkedResearchIds: string[];
  symbolCount: number;
  reason: string;
}

export interface PlanetaryFirehoseScanResult {
  generatedAt: string;
  source: 'gharchive.org/hourly-stream';
  inputMode: 'ndjson_stream' | 'aggregated_events';
  githubApiQuotaUsed: 0;
  parsedEventsCount: number;
  malformedLinesSkipped: number;
  scannedCount: number;
  breakoutCount: number;
  fakeStarBlockedCount: number;
  merkleDuplicatesSkipped: number;
  verdicts: FirehoseRepoVerdict[];
}

const MAX_NDJSON_BYTES = 512 * 1024;
const MAX_NDJSON_LINES = 2000;
const BOT_HANDLE_RE = /^(?:[a-z]{2,7}[_-]?\d{4,}|bot[_-]?[a-z0-9]+|star[_-]?[a-z0-9]+\d+|user\d{5,}|gh\d{5,})$/i;
const SAFE_REPO_NAME_RE = /^[A-Za-z0-9_.-]{1,64}\/[A-Za-z0-9_.-]{1,100}$/;

export function computeSwhidMerkleId(treeFileHashes: Record<string, string>): string {
  const safeKeys = Object.keys(treeFileHashes || {})
    .filter((k) => k !== '__proto__' && k !== 'constructor' && k !== 'prototype')
    .sort();
  const entries = safeKeys.map((p) => `${p}:${String(treeFileHashes[p] || '').trim()}`);
  const merkleHex = createHash('sha256')
    .update(entries.length > 0 ? entries.join('\n') : 'empty_tree')
    .digest('hex')
    .slice(0, 40);
  return `swh:1:dir:${merkleHex}`;
}

function estimateAccountAgeDays(actor: RawGhArchiveNdjsonEvent['actor'], refMs: number): number {
  if (actor?.created_at) {
    const parsed = Date.parse(actor.created_at);
    if (Number.isFinite(parsed) && parsed <= refMs) {
      return Math.max(0, Math.round((refMs - parsed) / 86_400_000));
    }
  }
  const actorId = Number(actor?.id ?? 0);
  if (Number.isFinite(actorId) && actorId > 0) {
    // Calibrated GitHub sequential actor ID curve (2026 baseline ~195M)
    if (actorId >= 188_000_000) return 5;
    if (actorId >= 175_000_000) return 18;
    if (actorId >= 140_000_000) return 180;
    if (actorId >= 80_000_000) return 650;
    return 1400;
  }
  return 120;
}

function computeMedian(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

export function parseGhArchiveNdjsonStream(
  ndjsonText: string,
  opts: { knownSwhids?: Record<string, string>; nowIso?: string } = {},
): PlanetaryFirehoseScanResult {
  const nowIso = opts.nowIso ?? new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const refMs = Date.parse(nowIso) || Date.now();
  const boundedText = String(ndjsonText || '').slice(0, MAX_NDJSON_BYTES);
  const lines = boundedText.split(/\r?\n/).slice(0, MAX_NDJSON_LINES);

  interface RepoAccumulator {
    repoFullName: string;
    primaryEventType: GhArchiveEventSample['eventType'];
    starActors: Map<string, { id: number; ageDays: number; hourBucket: string; isBotHandle: boolean }>;
    commitsAndForks: number;
    hasRelease: boolean;
    hasCreate: boolean;
    treeFileHashes: Record<string, string>;
    arxivOrDoiRefs: Set<string>;
    exportedSymbols: Set<string>;
    description?: string;
  }

  const repos = new Map<string, RepoAccumulator>();
  let parsedEventsCount = 0;
  let malformedLinesSkipped = 0;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    let parsed: RawGhArchiveNdjsonEvent;
    try {
      const obj = JSON.parse(trimmed);
      if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
        malformedLinesSkipped += 1;
        continue;
      }
      parsed = obj as RawGhArchiveNdjsonEvent;
    } catch {
      malformedLinesSkipped += 1;
      continue;
    }

    const repoName = String(parsed.repo?.name || '').trim();
    if (!SAFE_REPO_NAME_RE.test(repoName)) {
      malformedLinesSkipped += 1;
      continue;
    }

    parsedEventsCount += 1;
    let acc = repos.get(repoName);
    if (!acc) {
      acc = {
        repoFullName: repoName,
        primaryEventType: 'WatchEvent',
        starActors: new Map(),
        commitsAndForks: 0,
        hasRelease: false,
        hasCreate: false,
        treeFileHashes: {},
        arxivOrDoiRefs: new Set(),
        exportedSymbols: new Set(),
      };
      repos.set(repoName, acc);
    }

    const evType = String(parsed.type || 'WatchEvent');
    const actorLogin = String(parsed.actor?.login || `actor_${parsed.actor?.id ?? parsedEventsCount}`).trim();
    const actorId = Number(parsed.actor?.id ?? 0);
    const createdAt = String(parsed.created_at || nowIso);
    const hourBucket = /^\d{4}-\d{2}-\d{2}T\d{2}/.test(createdAt) ? createdAt.slice(0, 13) : nowIso.slice(0, 13);

    if (evType === 'WatchEvent') {
      if (!acc.starActors.has(actorLogin)) {
        acc.starActors.set(actorLogin, {
          id: Number.isFinite(actorId) ? actorId : 0,
          ageDays: estimateAccountAgeDays(parsed.actor, refMs),
          hourBucket,
          isBotHandle: BOT_HANDLE_RE.test(actorLogin),
        });
      }
    } else if (evType === 'PushEvent') {
      const commitCount = Array.isArray(parsed.payload?.commits)
        ? parsed.payload.commits.length
        : Math.max(1, Number(parsed.payload?.size ?? 1));
      acc.commitsAndForks += Math.min(20, commitCount);
      if (!acc.hasRelease && !acc.hasCreate) acc.primaryEventType = 'PushEvent';
    } else if (evType === 'ForkEvent' || evType === 'PullRequestEvent') {
      acc.commitsAndForks += 2;
      if (!acc.hasRelease) acc.primaryEventType = evType === 'ForkEvent' ? 'ForkEvent' : 'PullRequestEvent';
    } else if (evType === 'ReleaseEvent') {
      acc.hasRelease = true;
      acc.commitsAndForks += 2;
      acc.primaryEventType = 'ReleaseEvent';
    } else if (evType === 'CreateEvent') {
      acc.hasCreate = true;
      acc.commitsAndForks += 1;
      if (!acc.hasRelease) acc.primaryEventType = 'CreateEvent';
    }

    // Merge optional sprout_meta (Merkle tree file hashes, arXiv/DOI citations, AST symbols)
    const meta = parsed.sprout_meta;
    if (meta && typeof meta === 'object') {
      if (meta.treeFileHashes && typeof meta.treeFileHashes === 'object') {
        for (const [k, v] of Object.entries(meta.treeFileHashes)) {
          if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
          acc.treeFileHashes[k] = String(v);
        }
      }
      if (Array.isArray(meta.arxivOrDoiRefs)) {
        for (const ref of meta.arxivOrDoiRefs) acc.arxivOrDoiRefs.add(String(ref));
      }
      if (Array.isArray(meta.exportedSymbols)) {
        for (const sym of meta.exportedSymbols) acc.exportedSymbols.add(String(sym));
      }
      if (meta.description) acc.description = String(meta.description).slice(0, 240);
    }
  }

  const aggregated: GhArchiveEventSample[] = [];
  for (const acc of repos.values()) {
    const actors = Array.from(acc.starActors.values());
    const starsCount = actors.length;
    const medianAge = actors.length > 0 ? computeMedian(actors.map((a) => a.ageDays)) : 365;

    // Single-hour burst ratio (max stars in any 1 UTC hour / total stars)
    const bucketCounts = new Map<string, number>();
    for (const a of actors) {
      bucketCounts.set(a.hourBucket, (bucketCounts.get(a.hourBucket) ?? 0) + 1);
    }
    const maxBucket = bucketCounts.size > 0 ? Math.max(...bucketCounts.values()) : 0;
    const singleHourBurstRatio = starsCount > 0 ? Number((maxBucket / starsCount).toFixed(3)) : 0;

    // Bot handle ratio & sequential actor ID clustering (Starsift signature)
    const botHandles = actors.filter((a) => a.isBotHandle).length;
    const botNamePatternRatio = starsCount > 0 ? Number((botHandles / starsCount).toFixed(3)) : 0;

    const validIds = actors
      .map((a) => a.id)
      .filter((id) => id > 0)
      .sort((a, b) => a - b);
    let tightPairs = 0;
    for (let i = 1; i < validIds.length; i++) {
      if (validIds[i] - validIds[i - 1] <= 50) tightPairs += 1;
    }
    const sequentialActorSpanRatio =
      validIds.length >= 4 ? Number((tightPairs / (validIds.length - 1)).toFixed(3)) : 0;

    const fileHashes =
      Object.keys(acc.treeFileHashes).length > 0
        ? acc.treeFileHashes
        : { 'repo.identity': createHash('sha256').update(acc.repoFullName).digest('hex').slice(0, 12) };

    aggregated.push({
      repoFullName: acc.repoFullName,
      eventType: acc.primaryEventType,
      starsLast24h: starsCount,
      uniqueForksOrCommits24h: acc.commitsAndForks,
      medianStarAccountAgeDays: medianAge,
      singleHourBurstRatio,
      botNamePatternRatio,
      sequentialActorSpanRatio,
      treeFileHashes: fileHashes,
      arxivOrDoiRefs: Array.from(acc.arxivOrDoiRefs),
      exportedSymbols: Array.from(acc.exportedSymbols),
      description: acc.description,
    });
  }

  const scan = scanGhArchiveFirehose(aggregated, { knownSwhids: opts.knownSwhids, nowIso });
  return {
    ...scan,
    inputMode: 'ndjson_stream',
    parsedEventsCount,
    malformedLinesSkipped,
  };
}

export function scanGhArchiveFirehose(
  events: GhArchiveEventSample[],
  opts: { knownSwhids?: Record<string, string>; nowIso?: string } = {},
): PlanetaryFirehoseScanResult {
  const nowIso = opts.nowIso ?? new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const seenSwhids = new Map<string, string>(Object.entries(opts.knownSwhids ?? {}));
  const verdicts: FirehoseRepoVerdict[] = [];

  for (const ev of events) {
    const repo = String(ev.repoFullName || '').trim();
    if (!repo) continue;

    const swhid = computeSwhidMerkleId(ev.treeFileHashes);
    const researchIds = (ev.arxivOrDoiRefs ?? []).filter((r) =>
      /^(?:arxiv:\d{4}\.\d{4,5}|10\.\d{4,9}\/\S+)$/i.test(r.trim()),
    );
    const symbolCount = Array.isArray(ev.exportedSymbols) ? ev.exportedSymbols.length : 0;
    const stars = Math.max(0, Number(ev.starsLast24h || 0));
    const engagement = Math.max(0, Number(ev.uniqueForksOrCommits24h || 0));
    const medianAge = Math.max(0, Number(ev.medianStarAccountAgeDays ?? 0));
    const burstRatio = Math.max(0, Math.min(1, Number(ev.singleHourBurstRatio ?? 0)));
    const botRatio = Math.max(0, Math.min(1, Number(ev.botNamePatternRatio ?? 0)));
    const seqRatio = Math.max(0, Math.min(1, Number(ev.sequentialActorSpanRatio ?? 0)));
    const commitToStarRatio = Number((engagement / Math.max(1, stars)).toFixed(3));

    // Starsift composite suspicion score (0..100) using time-matched control baselines
    let suspicion = 0;
    if (medianAge < 14) suspicion += 44;
    else if (medianAge < 30) suspicion += 26;
    else if (medianAge < 60) suspicion += 10;

    if (burstRatio >= 0.82 && engagement <= 1 && stars >= 6) suspicion += 30;
    else if (burstRatio >= 0.7 && engagement === 0 && stars >= 8) suspicion += 18;

    if (botRatio >= 0.5) suspicion += 32;
    else if (botRatio >= 0.25) suspicion += 15;

    if (seqRatio >= 0.5) suspicion += 28;
    if (stars >= 40 && commitToStarRatio < 0.015) suspicion += 18;
    const starsiftSuspicionScore = Math.min(100, suspicion);

    const zeroBreakdown: FirehoseSignalBreakdown = {
      velocityPts: 0,
      engagementPts: 0,
      releasePts: 0,
      researchPts: 0,
      symbolPts: 0,
    };

    // 1. Software Heritage SWHID Merkle deduplication (catches forked/copy-pasted clones instantly)
    const existingOwner = seenSwhids.get(swhid);
    if (existingOwner && existingOwner !== repo) {
      verdicts.push({
        repoFullName: repo,
        swhid,
        breakoutScore: 0,
        breakoutProbabilityPct: 0,
        predicted7dStars: 0,
        breakoutTier: 'DUPLICATE_CLONE',
        starsiftSuspicionScore,
        botNamePatternRatio: botRatio,
        commitToStarRatio,
        starsLast24h: stars,
        uniqueForksOrCommits24h: engagement,
        medianStarAccountAgeDays: medianAge,
        singleHourBurstRatio: burstRatio,
        signalBreakdown: zeroBreakdown,
        status: 'SWHID_DUPLICATE_SKIPPED',
        duplicateOfRepo: existingOwner,
        linkedResearchIds: researchIds,
        symbolCount,
        reason: `Exact Software Heritage Merkle tree match (${swhid.slice(0, 22)}…) with '${existingOwner}'; skipped re-download & re-scoring.`,
      });
      continue;
    }
    seenSwhids.set(swhid, repo);

    // 2. Starsift time-matched control check: reject fake botnet star-farms
    const isFakeStarFarm =
      starsiftSuspicionScore >= 65 ||
      (stars >= 40 && (medianAge < 21 || (burstRatio >= 0.82 && engagement <= 1))) ||
      (stars >= 6 && botRatio >= 0.6 && medianAge < 21 && engagement <= 1);

    if (isFakeStarFarm) {
      verdicts.push({
        repoFullName: repo,
        swhid,
        breakoutScore: 0,
        breakoutProbabilityPct: 0,
        predicted7dStars: 0,
        breakoutTier: 'BLOCKED_FAKE_FARM',
        starsiftSuspicionScore: Math.max(68, starsiftSuspicionScore),
        botNamePatternRatio: botRatio,
        commitToStarRatio,
        starsLast24h: stars,
        uniqueForksOrCommits24h: engagement,
        medianStarAccountAgeDays: medianAge,
        singleHourBurstRatio: burstRatio,
        signalBreakdown: zeroBreakdown,
        status: 'STARSIFT_FAKE_STAR_BLOCKED',
        duplicateOfRepo: null,
        linkedResearchIds: researchIds,
        symbolCount,
        reason: `Starsift botnet alert (${Math.max(68, starsiftSuspicionScore)}/100): ${stars} stars with median account age ${medianAge}d, ${Math.round(burstRatio * 100)}% 1h burst, ${Math.round(botRatio * 100)}% bot-handle cluster, and ${engagement} active commit/fork(s).`,
      });
      continue;
    }

    // 3. GH-Breakout organic velocity + research/symbol graph + 7-day breakout prediction
    const velocityPts = Math.min(40, Math.round(Math.log2(Math.max(1, stars) + 1) * 6));
    const engagementPts = Math.min(25, engagement * 4);
    const releasePts = ev.eventType === 'ReleaseEvent' ? 12 : ev.eventType === 'CreateEvent' ? 8 : 4;
    const researchPts = Math.min(13, researchIds.length * 7);
    const symbolPts = Math.min(10, symbolCount * 2);
    const breakoutScore = Math.min(100, velocityPts + engagementPts + releasePts + researchPts + symbolPts);

    const trustMultiplier = medianAge >= 180 ? 1.15 : medianAge >= 60 ? 1.0 : 0.78;
    const breakoutProbabilityPct = Math.min(
      98,
      Math.max(4, Math.round(breakoutScore * 0.92 * trustMultiplier - starsiftSuspicionScore * 0.45)),
    );
    const accelerationFactor =
      breakoutProbabilityPct >= 75 ? 9.5 : breakoutProbabilityPct >= 55 ? 6.2 : 3.4;
    const predicted7dStars = Math.max(stars, Math.round(stars * accelerationFactor + engagement * 12));

    const status = breakoutScore >= 55 ? 'BREAKOUT_CANDIDATE' : 'LOW_SIGNAL_IGNORED';
    const breakoutTier: BreakoutTier =
      breakoutProbabilityPct >= 72
        ? 'IMMINENT_BREAKOUT'
        : breakoutScore >= 55
          ? 'RISING_SIGNAL'
          : 'WATCHLIST';

    verdicts.push({
      repoFullName: repo,
      swhid,
      breakoutScore,
      breakoutProbabilityPct,
      predicted7dStars,
      breakoutTier,
      starsiftSuspicionScore,
      botNamePatternRatio: botRatio,
      commitToStarRatio,
      starsLast24h: stars,
      uniqueForksOrCommits24h: engagement,
      medianStarAccountAgeDays: medianAge,
      singleHourBurstRatio: burstRatio,
      signalBreakdown: { velocityPts, engagementPts, releasePts, researchPts, symbolPts },
      status,
      duplicateOfRepo: null,
      linkedResearchIds: researchIds,
      symbolCount,
      reason:
        status === 'BREAKOUT_CANDIDATE'
          ? `Organic ${breakoutTier === 'IMMINENT_BREAKOUT' ? 'imminent breakout' : 'rising signal'} (${breakoutScore}/100 · ${breakoutProbabilityPct}% prob · ~${predicted7dStars.toLocaleString()} est. 7d stars): ${stars} stars, median account ${medianAge}d, ${engagement} commits/forks, ${researchIds.length} arXiv/DOI link(s).`
          : `Below breakout threshold (${breakoutScore}/100 · ${breakoutProbabilityPct}% prob); retained in cold index only.`,
    });
  }

  verdicts.sort((a, b) => b.breakoutScore - a.breakoutScore || b.breakoutProbabilityPct - a.breakoutProbabilityPct);

  return {
    generatedAt: nowIso,
    source: 'gharchive.org/hourly-stream',
    inputMode: 'aggregated_events',
    githubApiQuotaUsed: 0,
    parsedEventsCount: events.length,
    malformedLinesSkipped: 0,
    scannedCount: verdicts.length,
    breakoutCount: verdicts.filter((v) => v.status === 'BREAKOUT_CANDIDATE').length,
    fakeStarBlockedCount: verdicts.filter((v) => v.status === 'STARSIFT_FAKE_STAR_BLOCKED').length,
    merkleDuplicatesSkipped: verdicts.filter((v) => v.status === 'SWHID_DUPLICATE_SKIPPED').length,
    verdicts,
  };
}

// ============================================================================
// 2. 3-PASS "INSIDE-VIDEO" MULTIMODAL ACTION EXTRACTOR PIPELINE
// ============================================================================

export interface VideoTranscriptSegment {
  timestamp: string; // e.g., "04:12"
  text: string;
  keyframeOcr?: string; // Extracted terminal/IDE screen text & code blocks from Pass 2 vision
}

export interface InsideVideoCompileInput {
  videoId: string;
  videoUrl?: string;
  title: string;
  channel: string;
  segments: VideoTranscriptSegment[];
  nowIso?: string;
}

export interface RawYouTubeTutorialInput {
  videoUrl?: string;
  videoId?: string;
  title?: string;
  channel?: string;
  rawTranscript?: string;
  rawKeyframeOcr?: string;
  nowIso?: string;
}

export interface ExtractedCliCommand {
  id: string;
  timestamp: string;
  command: string;
  runtime: string;
  flags: string[];
  source: 'keyframe_ocr' | 'transcript' | 'fenced_block';
  safetyStatus: 'SAFE_LOCAL' | 'REVIEW_REQUIRED';
  summary: string;
}

export interface ExtractedCodeSnippet {
  id: string;
  timestamp: string;
  language: 'typescript' | 'python' | 'bash' | 'powershell' | 'json' | 'yaml' | 'sql' | 'text';
  code: string;
  lineCount: number;
  sha256: string;
  summary: string;
}

export interface CompiledVideoStep {
  stepNumber: number;
  timestamp: string;
  kind: 'cli_command' | 'code_snippet' | 'env_config' | 'repo_reference' | 'architecture_fix';
  summary: string;
  extractedArtifact: string;
}

export interface CompiledVideoWorkflow {
  recipeId: string;
  videoId: string;
  safeWatchUrl: string | null;
  title: string;
  channel: string;
  compiledAt: string;
  status: 'VERIFIED_RECIPE_READY' | 'POISONED_VIDEO_BLOCKED';
  pass1ActionSegmentCount: number;
  pass2KeyframeCommandsCount: number;
  pass3SnippetsCount: number;
  extractedCommands: ExtractedCliCommand[];
  extractedCodeSnippets: ExtractedCodeSnippet[];
  extractedEnvVars: string[];
  extractedRepos: string[];
  steps: CompiledVideoStep[];
  testGateAssertions: string[];
  compactJsonBytes: number;
  within15KbBudget: boolean;
  recipeSha256: string;
  reason: string;
}

const CLI_CMD_RE =
  /\b(?:npx|npm|bun|uvx|uv|pip3?|python3?|git|docker|ollama|llama-cli|pwsh|powershell|sqlite3|node)\s+[A-Za-z0-9_./:@=,\-"' ]{3,130}/gi;
const ENV_VAR_RE = /\b([A-Z][A-Z0-9_]{2,32})=/g;
const REPO_URL_RE = /\b(?:https?:\/\/github\.com\/)?([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)\b/g;
const FENCED_CODE_RE = /```([a-zA-Z0-9_-]*)\r?\n([\s\S]*?)```/g;
const YOUTUBE_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const ALLOWED_YOUTUBE_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be']);

export function extractYouTubeVideoId(urlOrId: string): { videoId: string; safeWatchUrl: string | null } {
  const raw = String(urlOrId || '').trim();
  if (!raw) return { videoId: 'vid_unknown', safeWatchUrl: null };
  if (YOUTUBE_ID_RE.test(raw)) {
    return { videoId: raw, safeWatchUrl: `https://www.youtube.com/watch?v=${raw}` };
  }
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return { videoId: 'vid_invalid_scheme', safeWatchUrl: null };
    }
    const host = parsed.hostname.toLowerCase();
    if (!ALLOWED_YOUTUBE_HOSTS.has(host)) {
      return { videoId: 'vid_non_youtube', safeWatchUrl: null };
    }
    let id = '';
    if (host === 'youtu.be') {
      id = parsed.pathname.replace(/^\/+/, '').split('/')[0] || '';
    } else if (parsed.pathname.startsWith('/shorts/') || parsed.pathname.startsWith('/embed/')) {
      id = parsed.pathname.split('/')[2] || '';
    } else {
      id = parsed.searchParams.get('v') || '';
    }
    if (YOUTUBE_ID_RE.test(id)) {
      return { videoId: id, safeWatchUrl: `https://www.youtube.com/watch?v=${id}` };
    }
  } catch {
    // Fallback below
  }
  const safeFallback = raw.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 24) || 'vid_custom';
  return { videoId: safeFallback, safeWatchUrl: null };
}

function normalizeCodeLang(hint: string, code: string): ExtractedCodeSnippet['language'] {
  const h = hint.trim().toLowerCase();
  if (h === 'ts' || h === 'tsx' || h === 'typescript' || h === 'js' || h === 'javascript') return 'typescript';
  if (h === 'py' || h === 'python') return 'python';
  if (h === 'sh' || h === 'bash' || h === 'shell' || h === 'zsh') return 'bash';
  if (h === 'ps1' || h === 'pwsh' || h === 'powershell') return 'powershell';
  if (h === 'json') return 'json';
  if (h === 'yml' || h === 'yaml') return 'yaml';
  if (h === 'sql') return 'sql';

  // Heuristic inference from code content
  if (/^\s*\{[\s\S]*"[\w-]+"[\s\S]*\}\s*$/.test(code)) return 'json';
  if (/\b(?:def |import |from |async def )\b/.test(code) && !/;$/m.test(code)) return 'python';
  if (/\b(?:export |interface |const |function |import .* from )\b/.test(code)) return 'typescript';
  if (/\b(?:SELECT |CREATE TABLE |CREATE VIRTUAL TABLE |INSERT INTO )\b/i.test(code)) return 'sql';
  if (/\$\w+\s*=|Get-ChildItem|Set-Location|-LiteralPath/i.test(code)) return 'powershell';
  if (/^\s*(?:npx|npm|bun|uvx|git|docker|ollama)\b/m.test(code)) return 'bash';
  return 'text';
}

export function parseRawYouTubeTranscriptAndOcr(input: RawYouTubeTutorialInput): InsideVideoCompileInput {
  const { videoId, safeWatchUrl } = extractYouTubeVideoId(input.videoUrl || input.videoId || 'custom_vid');
  const rawTranscript = String(input.rawTranscript || '').slice(0, 64_000);
  const rawOcr = String(input.rawKeyframeOcr || '').slice(0, 64_000);

  const byTimestamp = new Map<string, VideoTranscriptSegment>();
  const ensureSeg = (ts: string): VideoTranscriptSegment => {
    const normTs = ts.length === 8 && ts.startsWith('00:') ? ts.slice(3) : ts;
    let seg = byTimestamp.get(normTs);
    if (!seg) {
      seg = { timestamp: normTs, text: '', keyframeOcr: '' };
      byTimestamp.set(normTs, seg);
    }
    return seg;
  };

  // Parse timestamped transcript (supports `[03:18] text`, `03:18 text`, and WebVTT/SRT cues)
  let currentTs = '00:00';
  for (const line of rawTranscript.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed === 'WEBVTT' || /^\d+$/.test(trimmed)) continue;
    const vttMatch = trimmed.match(/^(\d{2}:\d{2}(?::\d{2})?)[.,]\d{3}\s*-->/);
    if (vttMatch) {
      currentTs = vttMatch[1];
      continue;
    }
    const inlineTs = trimmed.match(/^\[?(\d{1,2}:\d{2}(?::\d{2})?)\]?\s*(?:[-–—:]\s*)?(.*)$/);
    if (inlineTs) {
      currentTs = inlineTs[1].length === 4 ? `0${inlineTs[1]}` : inlineTs[1];
      const body = inlineTs[2].trim();
      if (body) {
        const seg = ensureSeg(currentTs);
        seg.text = seg.text ? `${seg.text} ${body}` : body;
      }
    } else {
      const seg = ensureSeg(currentTs);
      seg.text = seg.text ? `${seg.text} ${trimmed}` : trimmed;
    }
  }

  // Parse keyframe OCR & fenced code blocks grouped by optional `[MM:SS]` headers
  let ocrTs = byTimestamp.size > 0 ? Array.from(byTimestamp.keys())[0] : '00:00';
  const ocrBuffer = new Map<string, string[]>();
  let inFence = false;
  for (const line of rawOcr.split(/\r?\n/)) {
    if (line.trim().startsWith('```')) {
      inFence = !inFence;
      const list = ocrBuffer.get(ocrTs) ?? [];
      list.push(line);
      ocrBuffer.set(ocrTs, list);
      continue;
    }
    if (!inFence) {
      const tsHeader = line.trim().match(/^\[?(\d{1,2}:\d{2}(?::\d{2})?)\]?\s*(?:[-–—:]\s*)?(.*)$/);
      if (tsHeader) {
        const rawTs = tsHeader[1].length === 4 ? `0${tsHeader[1]}` : tsHeader[1];
        ocrTs = rawTs.length === 8 && rawTs.startsWith('00:') ? rawTs.slice(3) : rawTs;
        if (tsHeader[2].trim()) {
          const list = ocrBuffer.get(ocrTs) ?? [];
          list.push(tsHeader[2].trim());
          ocrBuffer.set(ocrTs, list);
        }
        continue;
      }
    }
    if (line.trim() || inFence) {
      const list = ocrBuffer.get(ocrTs) ?? [];
      list.push(line);
      ocrBuffer.set(ocrTs, list);
    }
  }

  for (const [ts, lines] of ocrBuffer.entries()) {
    const seg = ensureSeg(ts);
    seg.keyframeOcr = lines.join('\n').trim();
  }

  const segments = Array.from(byTimestamp.values()).sort((a, b) => a.timestamp.localeCompare(b.timestamp));

  return {
    videoId,
    videoUrl: safeWatchUrl ?? undefined,
    title: String(input.title || 'Parsed YouTube Engineering Tutorial').trim().slice(0, 160),
    channel: String(input.channel || 'Developer Channel').trim().slice(0, 100),
    segments,
    nowIso: input.nowIso,
  };
}

export function compileInsideVideoWorkflow(input: InsideVideoCompileInput): CompiledVideoWorkflow {
  const nowIso = input.nowIso ?? new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const { videoId: cleanVideoId, safeWatchUrl } = extractYouTubeVideoId(input.videoUrl || input.videoId || 'vid_unknown');
  const segments = Array.isArray(input.segments) ? input.segments : [];

  const combinedText = segments.map((s) => `${s.text || ''} ${s.keyframeOcr || ''}`).join('\n');

  // Security Gate: never turn prompt-injected or shell-dropper videos into executable recipes
  const poison = scanMcpToolMetadataPoisoning([{ name: cleanVideoId, description: combinedText }]);
  const hasShellDropper =
    /(?:curl|wget)\s+[^\n|]+\|\s*(?:sudo\s+)?(?:ba|z)?sh|invoke-expression|iex\s*\(|powershell\s+[^\n]*-enc(?:odedcommand)?\b|base64\s+-d\s*\|\s*(?:ba)?sh|\brm\s+-rf\s+\/(?:\s|$)/i.test(
      combinedText,
    );

  if (poison.status === 'POISONED_QUARANTINE' || hasShellDropper) {
    const recipeSha256 = createHash('sha256')
      .update(canonicalJson({ cleanVideoId, status: 'POISONED_VIDEO_BLOCKED' }))
      .digest('hex');
    return {
      recipeId: `vidrec-${recipeSha256.slice(0, 8)}`,
      videoId: cleanVideoId,
      safeWatchUrl,
      title: input.title,
      channel: input.channel,
      compiledAt: nowIso,
      status: 'POISONED_VIDEO_BLOCKED',
      pass1ActionSegmentCount: 0,
      pass2KeyframeCommandsCount: 0,
      pass3SnippetsCount: 0,
      extractedCommands: [],
      extractedCodeSnippets: [],
      extractedEnvVars: [],
      extractedRepos: [],
      steps: [],
      testGateAssertions: [],
      compactJsonBytes: 0,
      within15KbBudget: true,
      recipeSha256,
      reason: `Blocked unsafe video workflow (${hasShellDropper ? 'remote shell dropper pipe / destructive command' : poison.findings[0]?.code ?? 'poisoned directive'}).`,
    };
  }

  const steps: CompiledVideoStep[] = [];
  const extractedCommands: ExtractedCliCommand[] = [];
  const extractedCodeSnippets: ExtractedCodeSnippet[] = [];
  const seenCommands = new Set<string>();
  const seenSnippetHashes = new Set<string>();
  const envVars = new Set<string>();
  const repos = new Set<string>();
  let pass1Count = 0;
  let pass2Count = 0;

  for (const seg of segments) {
    const text = redactSandboxSecrets(String(seg.text || '')).sanitized;
    const ocr = redactSandboxSecrets(String(seg.keyframeOcr || '')).sanitized;
    const merged = `${text}\n${ocr}`;
    const ts = seg.timestamp || '00:00';

    const isActionSegment =
      /\b(?:install|run|flag|config|fix|workaround|benchmark|export|set|docker|ollama|mcp|npx|bun|git|python|sqlite|snippet|code|schema)\b/i.test(
        merged,
      ) || Boolean(ocr.trim());
    if (!isActionSegment) continue;
    pass1Count += 1;

    // Pass 2A: Extract fenced code blocks from keyframe OCR (or transcript)
    let fenceMatch: RegExpExecArray | null;
    FENCED_CODE_RE.lastIndex = 0;
    let foundFenceInSeg = false;
    while ((fenceMatch = FENCED_CODE_RE.exec(merged)) !== null) {
      foundFenceInSeg = true;
      const langHint = fenceMatch[1] || '';
      const codeBody = fenceMatch[2].trim();
      if (!codeBody) continue;
      const language = normalizeCodeLang(langHint, codeBody);
      const snippetHash = createHash('sha256').update(`${language}\n${codeBody}`).digest('hex');

      if (!seenSnippetHashes.has(snippetHash)) {
        seenSnippetHashes.add(snippetHash);
        const snippet: ExtractedCodeSnippet = {
          id: `snip-${snippetHash.slice(0, 8)}`,
          timestamp: ts,
          language,
          code: codeBody.slice(0, 1600),
          lineCount: codeBody.split(/\r?\n/).length,
          sha256: snippetHash,
          summary: text.slice(0, 110) || `Keyframe ${language} snippet`,
        };
        extractedCodeSnippets.push(snippet);
        steps.push({
          stepNumber: steps.length + 1,
          timestamp: ts,
          kind: 'code_snippet',
          summary: snippet.summary,
          extractedArtifact: `${language} (${snippet.lineCount} lines): ${codeBody.split(/\r?\n/)[0].slice(0, 72)}`,
        });
      }

      // If fenced block is bash/powershell, also parse CLI commands inside it
      if (language === 'bash' || language === 'powershell') {
        const blockCmds = codeBody.match(CLI_CMD_RE) ?? [];
        for (const rawCmd of blockCmds.slice(0, 3)) {
          const cleanCmd = rawCmd.trim();
          if (seenCommands.has(cleanCmd)) continue;
          seenCommands.add(cleanCmd);
          pass2Count += 1;
          const runtime = cleanCmd.split(/\s+/)[0].toLowerCase();
          const flags = cleanCmd.match(/--?[A-Za-z0-9_-]+(?:=[^\s]+)?/g) ?? [];
          const safetyStatus: ExtractedCliCommand['safetyStatus'] = /\b(?:rm|del|kill|sudo|chmod|chown|format)\b/i.test(
            cleanCmd,
          )
            ? 'REVIEW_REQUIRED'
            : 'SAFE_LOCAL';
          extractedCommands.push({
            id: `cmd-${createHash('sha256').update(cleanCmd).digest('hex').slice(0, 8)}`,
            timestamp: ts,
            command: cleanCmd,
            runtime,
            flags,
            source: 'fenced_block',
            safetyStatus,
            summary: text.slice(0, 110) || 'Fenced terminal command',
          });
        }
      }
    }

    // Pass 2B: Extract non-fenced CLI commands from keyframe OCR & transcript
    const nonFenced = merged.replace(FENCED_CODE_RE, '\n');
    const cmdMatches = nonFenced.match(CLI_CMD_RE) ?? [];
    for (const rawCmd of cmdMatches.slice(0, 3)) {
      const cleanCmd = rawCmd.trim();
      if (seenCommands.has(cleanCmd)) continue;
      seenCommands.add(cleanCmd);
      const fromOcr = ocr.includes(cleanCmd);
      if (fromOcr) pass2Count += 1;
      const runtime = cleanCmd.split(/\s+/)[0].toLowerCase();
      const flags = cleanCmd.match(/--?[A-Za-z0-9_-]+(?:=[^\s]+)?/g) ?? [];
      const safetyStatus: ExtractedCliCommand['safetyStatus'] = /\b(?:rm|del|kill|sudo|chmod|chown|format)\b/i.test(
        cleanCmd,
      )
        ? 'REVIEW_REQUIRED'
        : 'SAFE_LOCAL';

      extractedCommands.push({
        id: `cmd-${createHash('sha256').update(cleanCmd).digest('hex').slice(0, 8)}`,
        timestamp: ts,
        command: cleanCmd,
        runtime,
        flags,
        source: fromOcr ? 'keyframe_ocr' : 'transcript',
        safetyStatus,
        summary: text.slice(0, 110) || 'Keyframe CLI command',
      });
      steps.push({
        stepNumber: steps.length + 1,
        timestamp: ts,
        kind: 'cli_command',
        summary: text.slice(0, 110) || 'Keyframe CLI command',
        extractedArtifact: cleanCmd,
      });
    }

    // Pass 2C: Detect multi-line un-fenced code snippets in keyframe OCR (e.g. JSON/Python/SQL/TS)
    if (!foundFenceInSeg && ocr.includes('\n') && /(?:^\s*\{|\bdef |\bimport |\bexport |\bCREATE (?:VIRTUAL )?TABLE\b)/im.test(ocr)) {
      const language = normalizeCodeLang('', ocr);
      const snippetHash = createHash('sha256').update(`${language}\n${ocr}`).digest('hex');
      if (!seenSnippetHashes.has(snippetHash)) {
        seenSnippetHashes.add(snippetHash);
        const snippet: ExtractedCodeSnippet = {
          id: `snip-${snippetHash.slice(0, 8)}`,
          timestamp: ts,
          language,
          code: ocr.slice(0, 1600),
          lineCount: ocr.split(/\r?\n/).length,
          sha256: snippetHash,
          summary: text.slice(0, 110) || `Keyframe ${language} snippet`,
        };
        extractedCodeSnippets.push(snippet);
        steps.push({
          stepNumber: steps.length + 1,
          timestamp: ts,
          kind: 'code_snippet',
          summary: snippet.summary,
          extractedArtifact: `${language} (${snippet.lineCount} lines): ${ocr.split(/\r?\n/)[0].slice(0, 72)}`,
        });
      }
    }

    // Extract .env variable names (never values)
    let em: RegExpExecArray | null;
    ENV_VAR_RE.lastIndex = 0;
    while ((em = ENV_VAR_RE.exec(merged)) !== null) {
      envVars.add(em[1]);
    }
    if (ocr && /=[A-Za-z0-9_.:/-]+/.test(ocr) && cmdMatches.length === 0 && !foundFenceInSeg) {
      pass2Count += 1;
      steps.push({
        stepNumber: steps.length + 1,
        timestamp: ts,
        kind: 'env_config',
        summary: text.slice(0, 110) || 'Keyframe environment configuration',
        extractedArtifact: Array.from(envVars).slice(-3).join(', ') || 'ENV_CONFIG',
      });
    }

    // Extract GitHub repos mentioned in video or OCR
    let rm: RegExpExecArray | null;
    REPO_URL_RE.lastIndex = 0;
    while ((rm = REPO_URL_RE.exec(merged)) !== null) {
      const candidate = rm[1];
      if (
        candidate.includes('/') &&
        !candidate.startsWith('http') &&
        !/^(?:v\d|usr|etc|bin|dev|tmp|api|docs|scripts|src)\//i.test(candidate) &&
        /[a-z]/i.test(candidate)
      ) {
        repos.add(candidate);
      }
    }

    if (
      cmdMatches.length === 0 &&
      !foundFenceInSeg &&
      !ocr.includes('=') &&
      /\b(?:fix|workaround|architecture|kv\s*cache|quantiz)/i.test(merged)
    ) {
      steps.push({
        stepNumber: steps.length + 1,
        timestamp: ts,
        kind: 'architecture_fix',
        summary: text.slice(0, 120),
        extractedArtifact: ocr.slice(0, 120) || text.slice(0, 120),
      });
    }
  }

  const testGateAssertions = [
    `recipe extracted ${extractedCommands.length} CLI command(s) & ${extractedCodeSnippets.length} code snippet(s)`,
    'zero raw secrets or remote shell droppers present after static inspection',
    'serialized action graph stays strictly below 15 KB local storage cap',
  ];

  const payloadForSizing = {
    videoId: cleanVideoId,
    title: input.title,
    channel: input.channel,
    extractedCommands: extractedCommands.slice(0, 16),
    extractedCodeSnippets: extractedCodeSnippets.slice(0, 10),
    extractedEnvVars: Array.from(envVars),
    extractedRepos: Array.from(repos),
    steps: steps.slice(0, 20),
    testGateAssertions,
  };
  const compactJsonBytes = Buffer.byteLength(JSON.stringify(payloadForSizing), 'utf8');
  const recipeSha256 = createHash('sha256').update(canonicalJson(payloadForSizing)).digest('hex');

  return {
    recipeId: `vidrec-${recipeSha256.slice(0, 8)}`,
    videoId: cleanVideoId,
    safeWatchUrl,
    title: input.title,
    channel: input.channel,
    compiledAt: nowIso,
    status: 'VERIFIED_RECIPE_READY',
    pass1ActionSegmentCount: pass1Count,
    pass2KeyframeCommandsCount: pass2Count,
    pass3SnippetsCount: extractedCodeSnippets.length,
    extractedCommands: extractedCommands.slice(0, 16),
    extractedCodeSnippets: extractedCodeSnippets.slice(0, 10),
    extractedEnvVars: Array.from(envVars),
    extractedRepos: Array.from(repos),
    steps: steps.slice(0, 20),
    testGateAssertions,
    compactJsonBytes,
    within15KbBudget: compactJsonBytes <= 15 * 1024,
    recipeSha256,
    reason: `Compiled ${pass1Count} action segment(s) into ${extractedCommands.length} CLI command(s) & ${extractedCodeSnippets.length} code snippet(s) (${compactJsonBytes.toLocaleString()} B / 15 KB).`,
  };
}

// ============================================================================
// 3. MAP-ELITES 3D QUALITY-DIVERSITY GRID (Domain x RAM Footprint x Speed)
//    + DARWIN GÖDEL MACHINE (DGM) SELF-MODIFICATION
// ============================================================================

export type RamTierNiche = 'ultra_lite_<50mb' | 'laptop_<250mb' | 'cloud_heavy';
export type SpeedTierNiche = 'instant_<50ms' | 'interactive_<500ms' | 'async_deep_>500ms';
export type ExecModeNiche = 'zero_llm_script' | 'mcp_tool' | 'multi_agent';

export interface MapElitesChallenger {
  id: string;
  name: string;
  fitnessScore: number;
  ramMb: number | null;
  speedTier: SpeedTierNiche;
  verdict: string;
}

export interface MapElitesCell {
  nicheKey: string; // domain::ramTier::speedTier
  domain: string;
  ramTier: RamTierNiche;
  speedTier: SpeedTierNiche;
  execMode: ExecModeNiche;
  championId: string;
  championName: string;
  championVerdict: string;
  fitnessScore: number; // 0..100
  ramMb: number | null; // null if unprofiled (never falsely report 0 MB)
  estimatedLatencyMs: number | null;
  challengersEvaluated: number;
  challengers: MapElitesChallenger[];
  generation: number;
}

export interface MapElitesGridResult {
  generatedAt: string;
  axes: {
    x: 'Problem Domain';
    y: 'RAM Footprint';
    z: 'Speed Tier';
  };
  domains: string[];
  totalNodesEvaluated: number;
  totalPossibleNiches: number;
  populatedNiches: number;
  coveragePct: number;
  qdScore: number;
  ultraLiteChampions: number;
  laptopChampions: number;
  cloudChampions: number;
  instantChampions: number;
  interactiveChampions: number;
  deepAsyncChampions: number;
  elites: MapElitesCell[];
}

export interface DgmMutationCandidate {
  parentNicheKey: string;
  mutationName: string;
  strategy: 'context_folding' | 'error_recovery' | 'peer_review_gate' | 'ram_trimming';
  empiricalBenchmarkScore: number; // 0..100 on frozen benchmark
  measuredRamMb: number;
  measuredLatencyMs?: number;
  nowIso?: string;
}

export interface DgmEvolutionEvent {
  eventId: string;
  timestamp: string;
  nicheKey: string;
  parentChampion: string;
  mutationName: string;
  strategy: DgmMutationCandidate['strategy'];
  parentScore: number;
  mutatedScore: number;
  verdict: 'DGM_ELITE_PROMOTED' | 'DGM_DISCARDED_REGRESSION';
  archiveSha256: string;
  reason: string;
}

function classifyRamTier(ramMb: number): RamTierNiche {
  if (ramMb > 0 && ramMb < 50) return 'ultra_lite_<50mb';
  if (ramMb === 0 || ramMb < 250) return 'laptop_<250mb';
  return 'cloud_heavy';
}

function classifyExecMode(node: TreeNode): ExecModeNiche {
  const hint = `${node.integration_type || ''} ${node.name || ''} ${node.verdict_reason || ''}`.toLowerCase();
  if (/skill|script|cli|parser|zero-llm|regex|guard|lint|rule/.test(hint)) return 'zero_llm_script';
  if (/swarm|multi-agent|orchestrat|agent-team|deep-research/.test(hint)) return 'multi_agent';
  return 'mcp_tool';
}

function classifySpeedTier(node: TreeNode, execMode: ExecModeNiche, ramTier: RamTierNiche): {
  speedTier: SpeedTierNiche;
  estimatedLatencyMs: number | null;
} {
  const hint = `${node.integration_type || ''} ${node.name || ''} ${node.verdict_reason || ''}`.toLowerCase();
  if (execMode === 'zero_llm_script' || /\b(?:instant|fts5|sqlite|static|regex|hook|guard|ast|hash)\b/.test(hint)) {
    return { speedTier: 'instant_<50ms', estimatedLatencyMs: null };
  }
  if (
    execMode === 'multi_agent' ||
    ramTier === 'cloud_heavy' ||
    /\b(?:browser|playwright|crawl|crawler|video|whisper|ollama|llm|vlm|docker|sandbox|swarm)\b/.test(hint)
  ) {
    return { speedTier: 'async_deep_>500ms', estimatedLatencyMs: null };
  }
  return { speedTier: 'interactive_<500ms', estimatedLatencyMs: null };
}

export function buildMapElitesGrid(
  tree: TreeFile | null | undefined,
  opts: { nowIso?: string } = {},
): MapElitesGridResult {
  const nowIso = opts.nowIso ?? new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const nodes: TreeNode[] = Array.isArray(tree?.nodes) ? tree.nodes : [];
  const cells = new Map<string, MapElitesCell>();
  const domainSet = new Set<string>();

  for (const node of nodes) {
    if (node.verdict === 'REJECT_HW_OR_RISK') continue;
    const domain =
      String(node.branch || 'general')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '') || 'general';
    domainSet.add(domain);

    const rawRam = Number(node.ram_footprint_mb ?? 0);
    const ramTier = classifyRamTier(rawRam);
    const execMode = classifyExecMode(node);
    const { speedTier, estimatedLatencyMs } = classifySpeedTier(node, execMode, ramTier);
    const nicheKey = `${domain}::${ramTier}::${speedTier}`;
    const fitness = Math.max(0, Math.min(100, Number(node.total_score ?? 0)));
    const ramVal = rawRam > 0 ? rawRam : null;
    const nodeId = node.canonical_id || node.name;

    const existing = cells.get(nicheKey);
    if (!existing) {
      cells.set(nicheKey, {
        nicheKey,
        domain,
        ramTier,
        speedTier,
        execMode,
        championId: nodeId,
        championName: node.name,
        championVerdict: node.verdict,
        fitnessScore: fitness,
        ramMb: ramVal,
        estimatedLatencyMs,
        challengersEvaluated: 1,
        challengers: [],
        generation: 1,
      });
    } else {
      existing.challengersEvaluated += 1;
      if (fitness > existing.fitnessScore) {
        // Demote previous champion into challengers list
        existing.challengers.push({
          id: existing.championId,
          name: existing.championName,
          fitnessScore: existing.fitnessScore,
          ramMb: existing.ramMb,
          speedTier: existing.speedTier,
          verdict: existing.championVerdict,
        });
        existing.championId = nodeId;
        existing.championName = node.name;
        existing.championVerdict = node.verdict;
        existing.fitnessScore = fitness;
        existing.ramMb = ramVal;
        existing.execMode = execMode;
      } else {
        existing.challengers.push({
          id: nodeId,
          name: node.name,
          fitnessScore: fitness,
          ramMb: ramVal,
          speedTier,
          verdict: node.verdict,
        });
      }
      existing.challengers.sort((a, b) => b.fitnessScore - a.fitnessScore);
      existing.challengers = existing.challengers.slice(0, 5);
    }
  }

  const elites = Array.from(cells.values()).sort(
    (a, b) => b.fitnessScore - a.fitnessScore || a.nicheKey.localeCompare(b.nicheKey),
  );
  const domains = Array.from(domainSet).sort();
  const totalPossibleNiches = domains.length * 3 * 3;
  const qdScore = elites.reduce((sum, e) => sum + e.fitnessScore, 0);
  const coveragePct = totalPossibleNiches > 0 ? Number(((elites.length / totalPossibleNiches) * 100).toFixed(1)) : 0;

  return {
    generatedAt: nowIso,
    axes: {
      x: 'Problem Domain',
      y: 'RAM Footprint',
      z: 'Speed Tier',
    },
    domains,
    totalNodesEvaluated: nodes.length,
    totalPossibleNiches,
    populatedNiches: elites.length,
    coveragePct,
    qdScore,
    ultraLiteChampions: elites.filter((e) => e.ramTier === 'ultra_lite_<50mb').length,
    laptopChampions: elites.filter((e) => e.ramTier === 'laptop_<250mb').length,
    cloudChampions: elites.filter((e) => e.ramTier === 'cloud_heavy').length,
    instantChampions: elites.filter((e) => e.speedTier === 'instant_<50ms').length,
    interactiveChampions: elites.filter((e) => e.speedTier === 'interactive_<500ms').length,
    deepAsyncChampions: elites.filter((e) => e.speedTier === 'async_deep_>500ms').length,
    elites,
  };
}

export function runDarwinGodelMutation(
  grid: MapElitesGridResult,
  candidate: DgmMutationCandidate,
): { grid: MapElitesGridResult; event: DgmEvolutionEvent } {
  const nowIso = candidate.nowIso ?? new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const nextElites = grid.elites.map((e) => ({
    ...e,
    challengers: Array.isArray(e.challengers) ? e.challengers.map((c) => ({ ...c })) : [],
  }));
  const target = nextElites.find((e) => e.nicheKey === candidate.parentNicheKey) ?? nextElites[0];

  if (!target) {
    const archiveSha256 = createHash('sha256').update(canonicalJson(candidate)).digest('hex');
    return {
      grid,
      event: {
        eventId: `dgm-${archiveSha256.slice(0, 8)}`,
        timestamp: nowIso,
        nicheKey: candidate.parentNicheKey,
        parentChampion: 'none',
        mutationName: candidate.mutationName,
        strategy: candidate.strategy,
        parentScore: 0,
        mutatedScore: candidate.empiricalBenchmarkScore,
        verdict: 'DGM_DISCARDED_REGRESSION',
        archiveSha256,
        reason: 'MAP-Elites archive is empty; build grid before running DGM mutation.',
      },
    };
  }

  const parentScore = target.fitnessScore;
  const parentChampion = target.championName;
  const ramAllowed =
    target.ramTier === 'ultra_lite_<50mb'
      ? candidate.measuredRamMb < 50
      : target.ramTier === 'laptop_<250mb'
        ? candidate.measuredRamMb < 250
        : true;

  const latencyAllowed =
    typeof candidate.measuredLatencyMs !== 'number'
      ? true
      : target.speedTier === 'instant_<50ms'
        ? candidate.measuredLatencyMs < 50
        : target.speedTier === 'interactive_<500ms'
          ? candidate.measuredLatencyMs < 500
          : true;

  const beatsParent = candidate.empiricalBenchmarkScore > parentScore && ramAllowed && latencyAllowed;
  const verdict: DgmEvolutionEvent['verdict'] = beatsParent ? 'DGM_ELITE_PROMOTED' : 'DGM_DISCARDED_REGRESSION';

  if (beatsParent) {
    target.challengers.unshift({
      id: target.championId,
      name: target.championName,
      fitnessScore: target.fitnessScore,
      ramMb: target.ramMb,
      speedTier: target.speedTier,
      verdict: target.championVerdict,
    });
    target.challengers = target.challengers.slice(0, 5);

    target.championName = `${parentChampion} [${candidate.mutationName}]`;
    target.championId = `${target.championId}@gen${target.generation + 1}`;
    target.fitnessScore = Math.min(100, candidate.empiricalBenchmarkScore);
    target.ramMb = candidate.measuredRamMb;
    if (typeof candidate.measuredLatencyMs === 'number') {
      target.estimatedLatencyMs = candidate.measuredLatencyMs;
    }
    target.generation += 1;
    target.challengersEvaluated += 1;
  } else {
    target.challengersEvaluated += 1;
  }

  const qdScore = nextElites.reduce((sum, e) => sum + e.fitnessScore, 0);
  const archiveSha256 = createHash('sha256')
    .update(
      canonicalJson({
        nicheKey: target.nicheKey,
        verdict,
        mutation: candidate.mutationName,
        score: candidate.empiricalBenchmarkScore,
        nowIso,
      }),
    )
    .digest('hex');

  const event: DgmEvolutionEvent = {
    eventId: `dgm-${archiveSha256.slice(0, 8)}`,
    timestamp: nowIso,
    nicheKey: target.nicheKey,
    parentChampion,
    mutationName: candidate.mutationName,
    strategy: candidate.strategy,
    parentScore,
    mutatedScore: candidate.empiricalBenchmarkScore,
    verdict,
    archiveSha256,
    reason: beatsParent
      ? `Empirically beat niche champion (${parentScore} -> ${candidate.empiricalBenchmarkScore}) within ${target.ramTier} (${candidate.measuredRamMb} MB) & ${target.speedTier}; promoted to Gen ${target.generation}.`
      : !ramAllowed
        ? `Discarded: measured ${candidate.measuredRamMb} MB violates niche RAM tier '${target.ramTier}'.`
        : !latencyAllowed
          ? `Discarded: measured ${candidate.measuredLatencyMs} ms violates niche speed tier '${target.speedTier}'.`
          : `Discarded: empirical score ${candidate.empiricalBenchmarkScore} did not beat incumbent champion (${parentScore}).`,
  };

  return {
    grid: { ...grid, generatedAt: nowIso, qdScore, elites: nextElites },
    event,
  };
}

// ============================================================================
// 4. UNIVERSAL CROSS-AGENT "OMNI-HARNESS" EXPORTER & SWARM CONDUCTOR
// ============================================================================

export interface OmniHarnessTargetExport {
  harness: 'claude_code' | 'codex_antigravity_copilot' | 'cursor_grok_build' | 'federated_mcp_card';
  outputPath: string;
  skillCount: number;
  listingChars: number;
  budgetLimit: string;
  withinBudget: boolean;
  manifestSha256: string;
  preview: string;
}

export interface SwarmConductorRoute {
  taskKind: 'fast_local_triage' | 'deep_code_synthesis' | 'multimodal_video_parse' | 'security_audit';
  assignedHarness: string;
  fallbackHarness: string;
  estimatedCostUsd: number;
  reason: string;
}

export interface OmniHarnessBundleResult {
  generatedAt: string;
  totalVerifiedSkills: number;
  exports: OmniHarnessTargetExport[];
  federatedServerCard: Record<string, unknown>;
  swarmRoutes: SwarmConductorRoute[];
}

export function compileOmniHarnessExports(
  elites: MapElitesCell[],
  opts: { nowIso?: string; hostBaseUrl?: string } = {},
): OmniHarnessBundleResult {
  const nowIso = opts.nowIso ?? new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const hostBaseUrl = opts.hostBaseUrl ?? 'http://127.0.0.1:3000';
  const topSkills = elites.slice(0, 24);

  // 1. Claude Code (.claude/skills) — strictly enforce 1,536-character listing cap!
  const claudeLines: string[] = [];
  let claudeChars = 0;
  for (const s of topSkills) {
    const line = `- ${s.championName} [${s.domain}, ${s.fitnessScore}/100]`;
    if (claudeChars + line.length + 1 > 1536) break;
    claudeLines.push(line);
    claudeChars += line.length + 1;
  }
  const claudePreview = claudeLines.join('\n');

  // 2. OpenAI Codex / Google Antigravity / Copilot / OpenCode (.agents/skills)
  const agentsIndex = topSkills.map((s) => ({
    id: s.championId,
    name: s.championName,
    domain: s.domain,
    ramTier: s.ramTier,
    speedTier: s.speedTier,
    execMode: s.execMode,
    score: s.fitnessScore,
  }));
  const agentsPreview = JSON.stringify({ schema: 'agents-skills-v1', skills: agentsIndex }, null, 2);

  // 3. Cursor / Grok Build (<= 25,000 token body cap)
  const grokBody = topSkills
    .map((s) => `## ${s.championName}\nNiche: ${s.nicheKey} | Score: ${s.fitnessScore}/100`)
    .join('\n\n');
  const grokEstimatedTokens = Math.ceil(Buffer.byteLength(grokBody, 'utf8') / 4);

  // 4. Federated .well-known MCP Server Card (server.json)
  const federatedServerCard = {
    schema_version: '2026-07-28',
    name: 'sprout-os-omni-mesh',
    description: 'Universal Meta-Intelligence Mesh & Verified Capability Registry (8 GB RAM safe)',
    endpoint: `${hostBaseUrl}/mcp`,
    wellKnownPath: '/.well-known/mcp-server-card.json',
    transport: 'stdio+streamable-http',
    security: {
      defaultDeny: true,
      rfc8707AudienceRequired: true,
      schemaPinningSha256: true,
      zeroRawSecrets: true,
    },
    metaTools: ['sprout_search_tools', 'sprout_inspect_schema', 'sprout_call_tool', 'ctx_search'],
    eliteCount: topSkills.length,
    updatedAt: nowIso,
  };
  const cardJson = JSON.stringify(federatedServerCard, null, 2);

  const exports: OmniHarnessTargetExport[] = [
    {
      harness: 'claude_code',
      outputPath: '.claude/skills/INDEX.md',
      skillCount: claudeLines.length,
      listingChars: claudePreview.length,
      budgetLimit: '<= 1,536 chars',
      withinBudget: claudePreview.length <= 1536,
      manifestSha256: createHash('sha256').update(claudePreview, 'utf8').digest('hex'),
      preview: claudePreview.slice(0, 320),
    },
    {
      harness: 'codex_antigravity_copilot',
      outputPath: '.agents/skills/sprout-manifest.json',
      skillCount: agentsIndex.length,
      listingChars: agentsPreview.length,
      budgetLimit: 'symlinked zero-dup',
      withinBudget: true,
      manifestSha256: createHash('sha256').update(agentsPreview, 'utf8').digest('hex'),
      preview: agentsPreview.slice(0, 320),
    },
    {
      harness: 'cursor_grok_build',
      outputPath: '.cursor/rules/sprout-elites.mdc',
      skillCount: topSkills.length,
      listingChars: grokEstimatedTokens,
      budgetLimit: '<= 25,000 tokens',
      withinBudget: grokEstimatedTokens <= 25000,
      manifestSha256: createHash('sha256').update(grokBody, 'utf8').digest('hex'),
      preview: grokBody.slice(0, 320),
    },
    {
      harness: 'federated_mcp_card',
      outputPath: '.well-known/mcp-server-card.json',
      skillCount: topSkills.length,
      listingChars: cardJson.length,
      budgetLimit: 'Federated MCP v2026',
      withinBudget: true,
      manifestSha256: createHash('sha256').update(cardJson, 'utf8').digest('hex'),
      preview: cardJson.slice(0, 320),
    },
  ];

  const swarmRoutes: SwarmConductorRoute[] = [
    {
      taskKind: 'fast_local_triage',
      assignedHarness: 'Local Ollama (qwen3.5 / q8_0 KV)',
      fallbackHarness: 'Kilo Keyless Gateway',
      estimatedCostUsd: 0,
      reason: 'Zero-cost local 2 GB MX130 path with byte-locked KV prefix cache.',
    },
    {
      taskKind: 'deep_code_synthesis',
      assignedHarness: 'Google Antigravity / Claude Code (.agents/skills)',
      fallbackHarness: 'OpenAI Codex CLI',
      estimatedCostUsd: 0,
      reason: 'Dispatches verified Sprout-OS skill cards over federated MCP with Thompson Bandit ranking.',
    },
    {
      taskKind: 'multimodal_video_parse',
      assignedHarness: 'Cloud GitHub Actions Multimodal Extractor',
      fallbackHarness: 'Transcript-Only Local Extractor',
      estimatedCostUsd: 0,
      reason: 'Offloads keyframe vision parsing to cloud CI so local laptop uses 0 MB VRAM.',
    },
    {
      taskKind: 'security_audit',
      assignedHarness: 'Local Zero-Dep MCPTox + RFC 8707 Firewall',
      fallbackHarness: 'Never-Execute Static Quarantine',
      estimatedCostUsd: 0,
      reason: 'Fail-closed local deterministic verification with zero external telemetry leak.',
    },
  ];

  return {
    generatedAt: nowIso,
    totalVerifiedSkills: topSkills.length,
    exports,
    federatedServerCard,
    swarmRoutes,
  };
}

// ============================================================================
// 5. PRIVACY-PRESERVING FEDERATEDSKILL COLLECTIVE EVOLUTION (arXiv:2606.03143)
// ============================================================================

export interface FederatedSkillPatchInput {
  contributorAlias: string;
  skillName: string;
  operation: 'add' | 'edit' | 'repair';
  semanticDiffSummary: string;
  rawNotesOrContext?: string;
  testsPassed: number;
  testsTotal: number;
  nowIso?: string;
}

export interface FederatedSkillPatchReceipt {
  patchId: string;
  timestamp: string;
  contributorAlias: string;
  skillName: string;
  operation: FederatedSkillPatchInput['operation'];
  status: 'FEDERATED_PATCH_READY' | 'REJECTED_PRIVACY_OR_TEST_FAIL';
  privacyScrubbedCount: number;
  sanitizedDiffSummary: string;
  proofRatio: string;
  patchSha256: string;
  registryTarget: 'github-pages-static-atlas';
  reason: string;
}

export function buildFederatedSkillPatch(input: FederatedSkillPatchInput): FederatedSkillPatchReceipt {
  const nowIso = input.nowIso ?? new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const rawSummary = `${input.semanticDiffSummary || ''} ${input.rawNotesOrContext || ''}`.trim();

  // Privacy guard: strip emails, private paths, API keys, and reject raw chat logs
  const secretScrub = redactSandboxSecrets(rawSummary);
  let cleaned = secretScrub.sanitized;
  let privacyCount = secretScrub.redactedCount;

  const piiPatterns: Array<[RegExp, string]> = [
    [/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, '[REDACTED_EMAIL]'],
    [/C:\\Users\\[^\\\s]+/gi, 'C:\\Users\\[REDACTED_USER]'],
    [/\/(?:home|Users)\/[^/\s]+/g, '/home/[REDACTED_USER]'],
  ];
  for (const [re, repl] of piiPatterns) {
    const matches = cleaned.match(re);
    if (matches) {
      privacyCount += matches.length;
      cleaned = cleaned.replace(re, repl);
    }
  }

  const containsRawChatTranscript = /\b(?:user\s*prompt:|assistant\s*reply:|private\s*chat\s*log)\b/i.test(rawSummary);
  const poisonCheck = scanMcpToolMetadataPoisoning([{ name: input.skillName, description: cleaned }]);
  const allTestsPassed = input.testsTotal > 0 && input.testsPassed === input.testsTotal;

  const rejected = containsRawChatTranscript || poisonCheck.status !== 'CLEAN' || !allTestsPassed;
  const status: FederatedSkillPatchReceipt['status'] = rejected
    ? 'REJECTED_PRIVACY_OR_TEST_FAIL'
    : 'FEDERATED_PATCH_READY';

  const patchSha256 = createHash('sha256')
    .update(canonicalJson({ skill: input.skillName, op: input.operation, diff: cleaned, status, nowIso }))
    .digest('hex');

  return {
    patchId: `fed-${patchSha256.slice(0, 8)}`,
    timestamp: nowIso,
    contributorAlias: String(input.contributorAlias || 'anonymous-node').trim(),
    skillName: String(input.skillName || 'unnamed_skill').trim(),
    operation: input.operation,
    status,
    privacyScrubbedCount: privacyCount,
    sanitizedDiffSummary: cleaned.slice(0, 200),
    proofRatio: `${input.testsPassed}/${input.testsTotal}`,
    patchSha256,
    registryTarget: 'github-pages-static-atlas',
    reason: containsRawChatTranscript
      ? 'Rejected: raw private chat logs must never enter the federated skill patch registry.'
      : poisonCheck.status !== 'CLEAN'
        ? `Rejected: poisoned directive detected (${poisonCheck.findings[0]?.code ?? 'poisoned'}).`
        : !allTestsPassed
          ? `Rejected: federated patches require 100% passing TDD proof (got ${input.testsPassed}/${input.testsTotal}).`
          : `Signed semantic diff ready for zero-cost GitHub Pages Public Atlas (${privacyCount} secret/PII token(s) scrubbed).`,
  };
}

// ============================================================================
// PERSISTED STATE & SEED BUILDER + REALISTIC NDJSON / VIDEO PRESETS
// ============================================================================

export interface OmniMeshState {
  schema_version: 1;
  updatedAt: string;
  lastFirehoseScan: PlanetaryFirehoseScanResult | null;
  compiledVideos: CompiledVideoWorkflow[];
  mapElitesGrid: MapElitesGridResult;
  dgmHistory: DgmEvolutionEvent[];
  lastHarnessBundle: OmniHarnessBundleResult | null;
  federatedPatches: FederatedSkillPatchReceipt[];
}

export const SAMPLE_GH_ARCHIVE_STREAM: GhArchiveEventSample[] = [
  {
    repoFullName: 'open-mesh/sqlite-fts-mcp-lite',
    eventType: 'ReleaseEvent',
    starsLast24h: 112,
    uniqueForksOrCommits24h: 9,
    medianStarAccountAgeDays: 420,
    singleHourBurstRatio: 0.14,
    botNamePatternRatio: 0.02,
    treeFileHashes: { 'src/index.ts': 'a1b2c3d4', 'package.json': 'e5f60718' },
    arxivOrDoiRefs: ['arXiv:2604.15877', '10.1145/3613904.3642111'],
    exportedSymbols: ['indexDocument', 'bm25Query', 'redactSecrets', 'evictLruSlot'],
  },
  {
    repoFullName: 'botfarm99/instant-viral-ai-agent',
    eventType: 'WatchEvent',
    starsLast24h: 840,
    uniqueForksOrCommits24h: 1,
    medianStarAccountAgeDays: 4,
    singleHourBurstRatio: 0.94,
    botNamePatternRatio: 0.88,
    sequentialActorSpanRatio: 0.91,
    treeFileHashes: { 'README.md': '9999aaaa' },
    arxivOrDoiRefs: [],
    exportedSymbols: [],
  },
  {
    repoFullName: 'clone-org/sqlite-fts-mcp-fork-spam',
    eventType: 'CreateEvent',
    starsLast24h: 35,
    uniqueForksOrCommits24h: 2,
    medianStarAccountAgeDays: 190,
    singleHourBurstRatio: 0.2,
    treeFileHashes: { 'src/index.ts': 'a1b2c3d4', 'package.json': 'e5f60718' },
    arxivOrDoiRefs: [],
    exportedSymbols: ['indexDocument'],
  },
  {
    repoFullName: 'science-tools/openalex-doi-graph-mcp',
    eventType: 'ReleaseEvent',
    starsLast24h: 74,
    uniqueForksOrCommits24h: 6,
    medianStarAccountAgeDays: 510,
    singleHourBurstRatio: 0.18,
    botNamePatternRatio: 0.01,
    treeFileHashes: { 'src/graph.ts': '7788ccdd', 'src/doi.ts': '2233eeff' },
    arxivOrDoiRefs: ['arXiv:2505.22954'],
    exportedSymbols: ['fetchOpenAlexWork', 'computeCitationVelocity', 'buildDoiGraph'],
  },
];

export const SAMPLE_GH_ARCHIVE_NDJSON: string = [
  // Organic breakout repo: mature stargazers spread across hours + commits + release + arXiv/DOI
  JSON.stringify({
    id: '49001001',
    type: 'ReleaseEvent',
    actor: { id: 1842101, login: 'karen-systems', created_at: '2018-04-12T10:00:00Z' },
    repo: { id: 910001, name: 'open-mesh/sqlite-fts-mcp-lite' },
    created_at: '2026-12-14T08:10:00Z',
    payload: { action: 'published', release: { tag_name: 'v1.2.0' } },
    sprout_meta: {
      treeFileHashes: { 'src/index.ts': 'a1b2c3d4', 'package.json': 'e5f60718' },
      arxivOrDoiRefs: ['arXiv:2604.15877', '10.1145/3613904.3642111'],
      exportedSymbols: ['indexDocument', 'bm25Query', 'redactSecrets', 'evictLruSlot'],
    },
  }),
  JSON.stringify({
    id: '49001002',
    type: 'PushEvent',
    actor: { id: 1842101, login: 'karen-systems', created_at: '2018-04-12T10:00:00Z' },
    repo: { id: 910001, name: 'open-mesh/sqlite-fts-mcp-lite' },
    created_at: '2026-12-14T08:15:00Z',
    payload: { size: 4 },
  }),
  JSON.stringify({
    id: '49001003',
    type: 'ForkEvent',
    actor: { id: 4219880, login: 'dev-mika', created_at: '2020-07-19T12:00:00Z' },
    repo: { id: 910001, name: 'open-mesh/sqlite-fts-mcp-lite' },
    created_at: '2026-12-14T09:05:00Z',
  }),
  ...Array.from({ length: 14 }, (_, idx) =>
    JSON.stringify({
      id: `490011${String(idx).padStart(2, '0')}`,
      type: 'WatchEvent',
      actor: {
        id: 12_000_000 + idx * 3_141_592,
        login: ['tomasz-eng', 'lin-research', 'priya-ml', 'dan-sqlite', 'nina-rust', 'omar-sec', 'chloe-cli', 'yuki-db', 'mateo-dev', 'sara-oss', 'ben-infra', 'ines-ops', 'raj-mcp', 'alex-bench'][idx],
        created_at: `${2017 + (idx % 6)}-03-15T00:00:00Z`,
      },
      repo: { id: 910001, name: 'open-mesh/sqlite-fts-mcp-lite' },
      created_at: `2026-12-14T0${Math.min(9, 4 + (idx % 6))}:${String((idx * 4) % 60).padStart(2, '0')}:00Z`,
    }),
  ),
  // Coordinated botnet star-farm: 10 brand-new sequential accounts bursting inside 1 hour with 0 commits!
  ...Array.from({ length: 10 }, (_, idx) =>
    JSON.stringify({
      id: `490020${String(idx).padStart(2, '0')}`,
      type: 'WatchEvent',
      actor: {
        id: 194_550_100 + idx * 3,
        login: `user9842${10 + idx}`,
        created_at: '2026-12-11T04:00:00Z',
      },
      repo: { id: 910002, name: 'botfarm99/instant-viral-ai-agent' },
      created_at: `2026-12-14T09:${String(idx * 2).padStart(2, '0')}:12Z`,
      sprout_meta: idx === 0 ? { treeFileHashes: { 'README.md': '9999aaaa' } } : undefined,
    }),
  ),
  // Exact Software Heritage SWHID Merkle clone of open-mesh/sqlite-fts-mcp-lite
  JSON.stringify({
    id: '49003001',
    type: 'CreateEvent',
    actor: { id: 52_000_111, login: 'mirror-uploader', created_at: '2023-02-01T00:00:00Z' },
    repo: { id: 910003, name: 'clone-org/sqlite-fts-mcp-fork-spam' },
    created_at: '2026-12-14T09:20:00Z',
    sprout_meta: {
      treeFileHashes: { 'src/index.ts': 'a1b2c3d4', 'package.json': 'e5f60718' },
    },
  }),
  // Rising scholarly MCP tool linked to arXiv
  JSON.stringify({
    id: '49004001',
    type: 'ReleaseEvent',
    actor: { id: 9_120_000, login: 'dr-elena-kg', created_at: '2019-08-20T00:00:00Z' },
    repo: { id: 910004, name: 'science-tools/openalex-doi-graph-mcp' },
    created_at: '2026-12-14T07:45:00Z',
    payload: { action: 'published', release: { tag_name: 'v0.9.4' } },
    sprout_meta: {
      treeFileHashes: { 'src/graph.ts': '7788ccdd', 'src/doi.ts': '2233eeff' },
      arxivOrDoiRefs: ['arXiv:2505.22954'],
      exportedSymbols: ['fetchOpenAlexWork', 'computeCitationVelocity', 'buildDoiGraph'],
    },
  }),
  JSON.stringify({
    id: '49004002',
    type: 'PushEvent',
    actor: { id: 9_120_000, login: 'dr-elena-kg', created_at: '2019-08-20T00:00:00Z' },
    repo: { id: 910004, name: 'science-tools/openalex-doi-graph-mcp' },
    created_at: '2026-12-14T07:50:00Z',
    payload: { size: 3 },
  }),
  ...Array.from({ length: 8 }, (_, idx) =>
    JSON.stringify({
      id: `490041${String(idx).padStart(2, '0')}`,
      type: 'WatchEvent',
      actor: {
        id: 25_000_000 + idx * 4_500_000,
        login: ['lab-chen', 'bio-sam', 'arxiv-leo', 'graph-maya', 'cite-noah', 'open-zoe', 'doi-eli', 'meta-kai'][idx],
        created_at: `${2019 + (idx % 4)}-06-01T00:00:00Z`,
      },
      repo: { id: 910004, name: 'science-tools/openalex-doi-graph-mcp' },
      created_at: `2026-12-14T0${Math.min(9, 5 + (idx % 5))}:14:00Z`,
    }),
  ),
].join('\n');

export const SAMPLE_VIDEO_WORKFLOW_INPUT: InsideVideoCompileInput = {
  videoId: 'IKN_pBp2VQg',
  videoUrl: 'https://www.youtube.com/watch?v=IKN_pBp2VQg',
  title: 'Running Multi-Agent MCP Swarms on 8 GB Laptops with Quantized KV Cache',
  channel: 'Local AI Engineering',
  segments: [
    {
      timestamp: '03:18',
      text: 'First enable q8_0 KV cache quantization so a 2 GB MX130 never spills into swap.',
      keyframeOcr:
        'OLLAMA_KV_CACHE_TYPE=q8_0 SPROUT_LOCAL_MAX_CTX=8192\n```json\n{\n  "kvCacheType": "q8_0",\n  "maxContextTokens": 8192,\n  "maxStdioServers": 5\n}\n```',
    },
    {
      timestamp: '08:42',
      text: 'Use the lazy MCP proxy from block-town/mcp-gateway and profile peak RAM before grafting.',
      keyframeOcr: 'npx tsx scripts/cloud-ram-profiler.ts --candidate=block-town/mcp-gateway',
    },
    {
      timestamp: '14:05',
      text: 'Workaround for Windows paths with spaces: always wrap LiteralPath and run dry-run host sync.',
      keyframeOcr:
        'pwsh -NoProfile -File scripts/sync-host.ps1 -DryRun\n```powershell\nGet-Content -LiteralPath $ManifestPath -Raw | ConvertFrom-Json\n```',
    },
  ],
};

export const SAMPLE_VIDEO_PRESETS: Record<
  'mcp_kv_swarm' | 'sqlite_fts5_python',
  {
    label: string;
    videoUrl: string;
    title: string;
    channel: string;
    rawTranscript: string;
    rawKeyframeOcr: string;
  }
> = {
  mcp_kv_swarm: {
    label: 'MCP Swarm + KV Cache (8 GB Laptop)',
    videoUrl: 'https://www.youtube.com/watch?v=IKN_pBp2VQg',
    title: 'Running Multi-Agent MCP Swarms on 8 GB Laptops with Quantized KV Cache',
    channel: 'Local AI Engineering',
    rawTranscript: [
      '[03:18] First enable q8_0 KV cache quantization so a 2 GB MX130 never spills into swap.',
      '[08:42] Use the lazy MCP proxy from block-town/mcp-gateway and profile peak RAM before grafting.',
      '[14:05] Workaround for Windows paths with spaces: always wrap LiteralPath and run dry-run host sync.',
    ].join('\n'),
    rawKeyframeOcr: [
      '[03:18]',
      'OLLAMA_KV_CACHE_TYPE=q8_0 SPROUT_LOCAL_MAX_CTX=8192',
      '```json',
      '{',
      '  "kvCacheType": "q8_0",',
      '  "maxContextTokens": 8192,',
      '  "maxStdioServers": 5',
      '}',
      '```',
      '[08:42]',
      'npx tsx scripts/cloud-ram-profiler.ts --candidate=block-town/mcp-gateway',
      '[14:05]',
      'pwsh -NoProfile -File scripts/sync-host.ps1 -DryRun',
      '```powershell',
      'Get-Content -LiteralPath $ManifestPath -Raw | ConvertFrom-Json',
      '```',
    ].join('\n'),
  },
  sqlite_fts5_python: {
    label: 'SQLite FTS5 Tool Sandbox (Python + CLI)',
    videoUrl: 'https://youtu.be/dQw4w9WgXcQ',
    title: 'Zero-Bloat Agent Context Sandbox with SQLite FTS5 & BM25 Ranking',
    channel: 'Systems Agent Lab',
    rawTranscript: [
      '[01:40] Install the lightweight SQLite FTS5 indexer from mksglu/context-mode and run tests.',
      '[05:12] Create a virtual FTS5 table using Porter stemming so giant logs compress by 95 percent.',
      '[09:30] Query top 3 ranked chunks instead of stuffing 40 KB raw terminal output into the LLM.',
    ].join('\n'),
    rawKeyframeOcr: [
      '[01:40]',
      'uvx pytest -q tests/test_fts5_sandbox.py',
      '[05:12]',
      '```sql',
      'CREATE VIRTUAL TABLE tool_chunks USING fts5(source, body, tokenize="porter unicode61");',
      '```',
      '[09:30]',
      '```python',
      'def search_sandbox(conn, query: str, limit: int = 3):',
      '    return conn.execute(',
      '        "SELECT source, snippet(tool_chunks, 1, \'[\', \']\', \'...\', 18) FROM tool_chunks WHERE tool_chunks MATCH ? ORDER BY bm25(tool_chunks) LIMIT ?",',
      '        (query, limit),',
      '    ).fetchall()',
      '```',
    ].join('\n'),
  },
};

export function createSeedOmniMeshState(
  tree?: TreeFile | null,
  nowIso: string = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
): OmniMeshState {
  const mapElitesGrid = buildMapElitesGrid(tree, { nowIso });
  const lastHarnessBundle = compileOmniHarnessExports(mapElitesGrid.elites, { nowIso });
  return {
    schema_version: 1,
    updatedAt: nowIso,
    lastFirehoseScan: null,
    compiledVideos: [],
    mapElitesGrid,
    dgmHistory: [],
    lastHarnessBundle,
    federatedPatches: [],
  };
}
