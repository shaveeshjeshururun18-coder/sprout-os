import { scanInjectionAndSupplyChain } from './securityScanner';
import { validateSkillPayload } from './capabilityTree';
import { isValidPinnedCommitSha, type UnifiedIntakeLockEntry } from './safeIntake';
import {
  isTargetRevoked,
  scanPayloadForSecretLeaks,
  type RevocationStore,
} from './securityOpsEngine';
import type { McpServerConfig, TreeNode } from './types';

export type StressTestProfile = 'standard' | 'burst' | 'security_strict';
export type StressCheckStatus = 'pass' | 'warn' | 'fail';

export interface StressTestConfig {
  concurrency: number;
  iterations: number;
  profile: StressTestProfile;
  branch: string;
  includeNetworkProbes: boolean;
  nodeIds?: string[];
}

export interface NodeStressCheckResult {
  id: string;
  label: string;
  status: StressCheckStatus;
  durationMs: number;
  detail: string;
}

export interface NodeStressTestResult {
  canonicalId: string;
  name: string;
  branch: string;
  integrationType: string;
  ramFootprintMb: number;
  status: StressCheckStatus;
  iterationsRun: number;
  checksPassed: number;
  checksWarned: number;
  checksFailed: number;
  minMs: number;
  avgMs: number;
  p95Ms: number;
  maxMs: number;
  checks: NodeStressCheckResult[];
  testedAt: string;
}

export interface BatchStressTestSummary {
  totalActiveNodes: number;
  testedNodes: number;
  passedNodes: number;
  warnedNodes: number;
  failedNodes: number;
  passRatePct: number;
  totalIterationsExecuted: number;
  totalChecksExecuted: number;
  wallDurationMs: number;
  throughputNodesPerSec: number;
  p50LatencyMs: number;
  p95LatencyMs: number;
  maxLatencyMs: number;
  peakConcurrencyObserved: number;
  simultaneousRamMb: number;
  hostTotalRamGb: number;
  hostFreeRamGb: number;
  ramBudgetStatus: StressCheckStatus;
}

export interface BatchStressTestReport {
  runId: string;
  startedAt: string;
  completedAt: string;
  config: StressTestConfig;
  summary: BatchStressTestSummary;
  results: NodeStressTestResult[];
}

export interface BatchStressTestContext {
  activeNodes: TreeNode[];
  hostTotalRamGb: number;
  hostFreeRamGb: number;
  revocations: RevocationStore | null;
  activeMcpServers: Record<string, McpServerConfig>;
  lockfileEntries: Record<string, UnifiedIntakeLockEntry>;
  /** Lookup skill SKILL.md content by slug or canonical_id (server reads from disk safely). */
  readSkillContent?: (node: TreeNode) => Promise<{
    slug: string | null;
    content: string | null;
    sha256: string | null;
  }>;
  /** Optional SSRF-safe remote MCP probe callback (only invoked when includeNetworkProbes=true). */
  probeRemoteMcp?: (
    serverUrl: string,
    node: TreeNode,
  ) => Promise<{ ok: boolean; latencyMs: number; detail: string; toolsCount?: number }>;
  /** Optional monotonic millisecond clock for deterministic unit testing. */
  nowMs?: () => number;
}

const ALLOWED_PROFILES = new Set<StressTestProfile>(['standard', 'burst', 'security_strict']);

export function normalizeStressTestConfig(
  raw?: Partial<StressTestConfig> | null,
): StressTestConfig {
  const profileRaw = String(raw?.profile ?? 'standard').trim() as StressTestProfile;
  const profile: StressTestProfile = ALLOWED_PROFILES.has(profileRaw) ? profileRaw : 'standard';

  const defaultConcurrency = profile === 'burst' ? 12 : 8;
  const defaultIterations = profile === 'burst' ? 5 : 3;

  const rawConc = Number(raw?.concurrency);
  const concurrency = Number.isFinite(rawConc)
    ? Math.max(1, Math.min(16, Math.trunc(rawConc)))
    : defaultConcurrency;

  const rawIter = Number(raw?.iterations);
  const iterations = Number.isFinite(rawIter)
    ? Math.max(1, Math.min(5, Math.trunc(rawIter)))
    : defaultIterations;

  const branch = String(raw?.branch ?? 'ALL').trim() || 'ALL';
  const includeNetworkProbes = Boolean(raw?.includeNetworkProbes);

  const nodeIds = Array.isArray(raw?.nodeIds)
    ? Array.from(
        new Set(
          raw.nodeIds
            .map((id) => String(id ?? '').trim())
            .filter(Boolean)
            .slice(0, 200),
        ),
      )
    : undefined;

  return {
    concurrency,
    iterations,
    profile,
    branch,
    includeNetworkProbes,
    ...(nodeIds && nodeIds.length > 0 ? { nodeIds } : {}),
  };
}

export function computePercentile(sortedValues: number[], percentile: number): number {
  if (sortedValues.length === 0) return 0;
  const clamped = Math.max(0, Math.min(100, percentile));
  const idx = Math.ceil((clamped / 100) * sortedValues.length) - 1;
  const safeIdx = Math.max(0, Math.min(sortedValues.length - 1, idx));
  return Number(sortedValues[safeIdx].toFixed(2));
}

export function deriveNodeStatus(checks: NodeStressCheckResult[]): StressCheckStatus {
  if (checks.some((c) => c.status === 'fail')) return 'fail';
  if (checks.some((c) => c.status === 'warn')) return 'warn';
  return 'pass';
}

function findMatchingMcpServer(
  node: TreeNode,
  activeMcpServers: Record<string, McpServerConfig>,
): { name: string; config: McpServerConfig } | null {
  const candidates = [
    node.graft?.mcp_name,
    node.canonical_id.replace(/^mcp\//i, ''),
    node.name.toLowerCase().split(/[\s(/]+/)[0],
  ]
    .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    .map((v) => v.trim().toLowerCase());

  for (const [serverName, config] of Object.entries(activeMcpServers)) {
    const lower = serverName.toLowerCase();
    if (candidates.some((c) => c === lower || lower.includes(c) || c.includes(lower))) {
      return { name: serverName, config };
    }
    if (
      config.serverUrl &&
      node.url &&
      config.serverUrl.toLowerCase() === node.url.toLowerCase()
    ) {
      return { name: serverName, config };
    }
  }
  return null;
}

function findMatchingLockEntry(
  node: TreeNode,
  lockfileEntries: Record<string, UnifiedIntakeLockEntry>,
  skillSlug?: string | null,
): UnifiedIntakeLockEntry | null {
  const targets = new Set<string>(
    [
      node.canonical_id,
      node.name,
      node.url,
      skillSlug ?? '',
      node.graft?.slug ?? '',
      node.graft?.mcp_name ?? '',
    ]
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  );

  for (const entry of Object.values(lockfileEntries)) {
    const entryKeys = [
      entry.id,
      entry.name,
      entry.name.replace(/^sprout\//i, ''),
      entry.sourceUrl,
      entry.upstreamRepo ?? '',
    ]
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    if (entryKeys.some((k) => targets.has(k))) {
      return entry;
    }
  }
  return null;
}

export async function runWithConcurrencyLimit<T, R>(
  items: readonly T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<{ results: R[]; peakConcurrency: number }> {
  const bounded = Math.max(1, Math.min(limit, items.length || 1));
  const results = new Array<R>(items.length);
  let nextIndex = 0;
  let activeCount = 0;
  let peakConcurrency = 0;

  async function runWorker(): Promise<void> {
    while (true) {
      const idx = nextIndex;
      nextIndex += 1;
      if (idx >= items.length) return;
      activeCount += 1;
      if (activeCount > peakConcurrency) {
        peakConcurrency = activeCount;
      }
      try {
        results[idx] = await worker(items[idx], idx);
      } finally {
        activeCount -= 1;
      }
    }
  }

  await Promise.all(Array.from({ length: bounded }, () => runWorker()));
  return { results, peakConcurrency };
}

async function evaluateSingleNodePass(
  node: TreeNode,
  config: StressTestConfig,
  ctx: BatchStressTestContext,
  now: () => number,
): Promise<NodeStressCheckResult[]> {
  const checks: NodeStressCheckResult[] = [];
  const strict = config.profile === 'security_strict';

  // 1. Trust & Revocation Gate
  const tRev = now();
  const revocationHit =
    isTargetRevoked(ctx.revocations, 'tool', node.canonical_id) ||
    isTargetRevoked(ctx.revocations, 'skill', node.graft?.slug || node.name) ||
    isTargetRevoked(ctx.revocations, 'mcp_server', node.graft?.mcp_name || node.name);
  checks.push({
    id: 'trust_revocation',
    label: 'Trust & Revocation Gate',
    status: revocationHit ? 'fail' : 'pass',
    durationMs: Number(Math.max(0.05, now() - tRev).toFixed(2)),
    detail: revocationHit
      ? `Revoked (${revocationHit.targetType}: ${revocationHit.reason})`
      : 'Not revoked in active trust store.',
  });

  // 2. Skill Integrity & Prompt-Injection Scan (for skill/cli_wrapper nodes or any node with SKILL.md)
  const isSkillLike =
    node.integration_type === 'skill' ||
    node.integration_type === 'skill_md' ||
    node.integration_type === 'cli_wrapper' ||
    Boolean(node.graft?.slug);

  let skillInfo: { slug: string | null; content: string | null; sha256: string | null } = {
    slug: node.graft?.slug ?? null,
    content: node.graft?.skill_md ?? null,
    sha256: null,
  };
  if (isSkillLike && ctx.readSkillContent) {
    skillInfo = await ctx.readSkillContent(node);
  }

  if (isSkillLike) {
    const tSkill = now();
    if (skillInfo.content) {
      const validationErrors = validateSkillPayload(skillInfo.content);
      const injectionFindings = scanInjectionAndSupplyChain(
        skillInfo.content,
        skillInfo.slug ? `skills/${skillInfo.slug}/SKILL.md` : node.name,
      );
      const blockingFindings = injectionFindings.filter((f) => f.severity === 'block');
      const warningFindings = injectionFindings.filter((f) => f.severity !== 'block');
      const secretScan = scanPayloadForSecretLeaks(skillInfo.content, node.name);

      if (!secretScan.clean) {
        checks.push({
          id: 'skill_integrity',
          label: 'Skill Payload & Injection Scan',
          status: 'fail',
          durationMs: Number(Math.max(0.05, now() - tSkill).toFixed(2)),
          detail: `Raw secret detected in SKILL.md (${secretScan.findings[0]?.label ?? 'credential'}).`,
        });
      } else if (validationErrors.length > 0 || blockingFindings.length > 0) {
        checks.push({
          id: 'skill_integrity',
          label: 'Skill Payload & Injection Scan',
          status: 'fail',
          durationMs: Number(Math.max(0.05, now() - tSkill).toFixed(2)),
          detail: validationErrors[0] ?? blockingFindings[0]?.message ?? 'Skill validation failed.',
        });
      } else if (warningFindings.length > 0) {
        checks.push({
          id: 'skill_integrity',
          label: 'Skill Payload & Injection Scan',
          status: strict ? 'fail' : 'warn',
          durationMs: Number(Math.max(0.05, now() - tSkill).toFixed(2)),
          detail: `${warningFindings.length} security warning(s): ${warningFindings[0].message}`,
        });
      } else {
        checks.push({
          id: 'skill_integrity',
          label: 'Skill Payload & Injection Scan',
          status: 'pass',
          durationMs: Number(Math.max(0.05, now() - tSkill).toFixed(2)),
          detail: `SKILL.md validated cleanly (${skillInfo.content.length} chars, 0 injection hits).`,
        });
      }
    } else {
      checks.push({
        id: 'skill_integrity',
        label: 'Skill Payload & Injection Scan',
        status: node.integration_type === 'cli_wrapper' ? 'pass' : strict ? 'fail' : 'warn',
        durationMs: Number(Math.max(0.05, now() - tSkill).toFixed(2)),
        detail:
          node.integration_type === 'cli_wrapper'
            ? 'CLI wrapper active with zero idle RAM footprint.'
            : 'No local SKILL.md file matched on disk; verified via catalogue metadata only.',
      });
    }
  }

  // 3. Lockfile Pin & SHA-256 Verification
  const tLock = now();
  const lockEntry = findMatchingLockEntry(node, ctx.lockfileEntries, skillInfo.slug);
  if (lockEntry) {
    const shaDrifted = Boolean(
      lockEntry.skillSha256 && skillInfo.sha256 && lockEntry.skillSha256 !== skillInfo.sha256,
    );
    const missingPin = Boolean(
      lockEntry.upstreamRepo && !isValidPinnedCommitSha(lockEntry.upstreamCommitSha),
    );
    if (shaDrifted) {
      checks.push({
        id: 'lockfile_pin',
        label: 'Lockfile SHA-256 & Commit Pin',
        status: 'fail',
        durationMs: Number(Math.max(0.05, now() - tLock).toFixed(2)),
        detail: `Disk SHA-256 drifted from lockfile (${lockEntry.skillSha256?.slice(0, 10)}).`,
      });
    } else if (missingPin) {
      checks.push({
        id: 'lockfile_pin',
        label: 'Lockfile SHA-256 & Commit Pin',
        status: strict ? 'fail' : 'warn',
        durationMs: Number(Math.max(0.05, now() - tLock).toFixed(2)),
        detail: `Upstream repo '${lockEntry.upstreamRepo}' lacks a pinned commit SHA.`,
      });
    } else {
      checks.push({
        id: 'lockfile_pin',
        label: 'Lockfile SHA-256 & Commit Pin',
        status: 'pass',
        durationMs: Number(Math.max(0.05, now() - tLock).toFixed(2)),
        detail: lockEntry.upstreamCommitSha
          ? `Verified lockfile entry pinned at ${lockEntry.upstreamCommitSha.slice(0, 10)}.`
          : 'Verified against intake lockfile.',
      });
    }
  } else if (strict && node.canonical_id.startsWith('github.com/')) {
    checks.push({
      id: 'lockfile_pin',
      label: 'Lockfile SHA-256 & Commit Pin',
      status: 'warn',
      durationMs: Number(Math.max(0.05, now() - tLock).toFixed(2)),
      detail: 'Active GitHub capability has no intake_lockfile.json pin yet (strict advisory).',
    });
  }

  // 4. MCP Config, Drift-Lock & Secret Hygiene (for MCP-backed capabilities)
  const matchedMcp = findMatchingMcpServer(node, ctx.activeMcpServers);
  const isMcpType =
    node.integration_type === 'remote_mcp' ||
    node.integration_type === 'stdio_mcp' ||
    Boolean(matchedMcp);

  if (isMcpType) {
    const tMcp = now();
    if (matchedMcp) {
      const secretRes = scanPayloadForSecretLeaks(matchedMcp.config, `mcp:${matchedMcp.name}`);
      const isDriftLocked = matchedMcp.config.lockStatus === 'drift_locked';
      if (!secretRes.clean) {
        checks.push({
          id: 'mcp_hygiene',
          label: 'MCP Config & Secret Hygiene',
          status: 'fail',
          durationMs: Number(Math.max(0.05, now() - tMcp).toFixed(2)),
          detail: `Raw credential detected in MCP server '${matchedMcp.name}' config; use vault:// placeholder.`,
        });
      } else if (isDriftLocked) {
        checks.push({
          id: 'mcp_hygiene',
          label: 'MCP Config & Secret Hygiene',
          status: 'fail',
          durationMs: Number(Math.max(0.05, now() - tMcp).toFixed(2)),
          detail: `MCP server '${matchedMcp.name}' is drift_locked pending tool schema re-approval.`,
        });
      } else {
        checks.push({
          id: 'mcp_hygiene',
          label: 'MCP Config & Secret Hygiene',
          status: 'pass',
          durationMs: Number(Math.max(0.05, now() - tMcp).toFixed(2)),
          detail: `Active ${matchedMcp.config.type} MCP '${matchedMcp.name}' passed vault:// & lock checks.`,
        });
      }

      if (
        config.includeNetworkProbes &&
        matchedMcp.config.type === 'remote' &&
        matchedMcp.config.serverUrl &&
        ctx.probeRemoteMcp
      ) {
        const probeRes = await ctx.probeRemoteMcp(matchedMcp.config.serverUrl, node);
        checks.push({
          id: 'remote_mcp_probe',
          label: 'Live Remote HTTPS MCP Probe',
          status: probeRes.ok ? 'pass' : 'warn',
          durationMs: Number(Math.max(0.05, probeRes.latencyMs).toFixed(2)),
          detail: probeRes.detail,
        });
      }
    } else {
      checks.push({
        id: 'mcp_hygiene',
        label: 'MCP Config & Secret Hygiene',
        status: strict ? 'warn' : 'pass',
        durationMs: Number(Math.max(0.05, now() - tMcp).toFixed(2)),
        detail: 'No dedicated runtime mcpServers binding required for this node.',
      });
    }
  }

  // 5. Hardware & RAM Budget Gate
  const tRam = now();
  const hostBudgetMb = Math.max(512, Math.round(ctx.hostTotalRamGb * 1024));
  const freeRamMb = Math.max(0, Math.round(ctx.hostFreeRamGb * 1024));
  const nodeRamMb = Math.max(0, Number(node.ram_footprint_mb) || 0);
  if (nodeRamMb > hostBudgetMb * 0.65) {
    checks.push({
      id: 'ram_budget',
      label: 'Host RAM Budget Gate',
      status: 'fail',
      durationMs: Number(Math.max(0.05, now() - tRam).toFixed(2)),
      detail: `Footprint ${nodeRamMb} MB exceeds 65% of ${ctx.hostTotalRamGb} GB host RAM.`,
    });
  } else if (nodeRamMb > 0 && freeRamMb > 0 && nodeRamMb > freeRamMb) {
    checks.push({
      id: 'ram_budget',
      label: 'Host RAM Budget Gate',
      status: 'warn',
      durationMs: Number(Math.max(0.05, now() - tRam).toFixed(2)),
      detail: `Footprint ${nodeRamMb} MB exceeds currently free RAM (${freeRamMb} MB); run on-demand only.`,
    });
  } else {
    checks.push({
      id: 'ram_budget',
      label: 'Host RAM Budget Gate',
      status: 'pass',
      durationMs: Number(Math.max(0.05, now() - tRam).toFixed(2)),
      detail:
        nodeRamMb === 0
          ? 'Zero idle RAM footprint (0 MB).'
          : `${nodeRamMb} MB footprint fits within ${ctx.hostTotalRamGb} GB host budget.`,
    });
  }

  // 6. API Key Hygiene & Security Policy Gate
  const tKey = now();
  const keyPolicy = node.api_key_policy ?? 'zero_key';
  if (keyPolicy === 'unnecessary_key') {
    checks.push({
      id: 'api_key_hygiene',
      label: 'API Key Hygiene Gate',
      status: strict ? 'fail' : 'warn',
      durationMs: Number(Math.max(0.05, now() - tKey).toFixed(2)),
      detail: node.zero_key_alternative
        ? `Unnecessary API key — zero-key alternative available: ${node.zero_key_alternative}.`
        : 'Flagged as unnecessary API key; consider pruning or switching to zero-key alternative.',
    });
  } else {
    checks.push({
      id: 'api_key_hygiene',
      label: 'API Key Hygiene Gate',
      status: 'pass',
      durationMs: Number(Math.max(0.05, now() - tKey).toFixed(2)),
      detail:
        keyPolicy === 'necessary_key'
          ? `Necessary key scoped via vault://${node.api_key_env ?? 'SECRET'}.`
          : 'Zero-key capability verified.',
    });
  }

  return checks;
}

export async function runBatchCapabilityStressTest(
  ctx: BatchStressTestContext,
  rawConfig?: Partial<StressTestConfig> | null,
): Promise<BatchStressTestReport> {
  const now = ctx.nowMs ?? (() => performance.now());
  const config = normalizeStressTestConfig(rawConfig);
  const startedAt = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const wallStart = now();

  const liveNodes = ctx.activeNodes.filter((n) => n.verdict === 'ALREADY_LIVE');
  const idFilter = config.nodeIds ? new Set(config.nodeIds) : null;
  const scopedNodes = liveNodes.filter((n) => {
    if (config.branch !== 'ALL' && n.branch !== config.branch) return false;
    if (idFilter && !idFilter.has(n.canonical_id)) return false;
    return true;
  });

  const { results, peakConcurrency } = await runWithConcurrencyLimit(
    scopedNodes,
    config.concurrency,
    async (node) => {
      const iterDurations: number[] = [];
      let lastChecks: NodeStressCheckResult[] = [];

      for (let i = 0; i < config.iterations; i += 1) {
        const iterStart = now();
        // Run network probe only on first iteration to avoid hammering remote MCPs during burst runs
        const iterConfig =
          i === 0 ? config : { ...config, includeNetworkProbes: false };
        const checks = await evaluateSingleNodePass(node, iterConfig, ctx, now);
        const iterMs = Math.max(0.05, now() - iterStart);
        iterDurations.push(iterMs);
        lastChecks = checks;
      }

      const sortedIter = [...iterDurations].sort((a, b) => a - b);
      const sumMs = sortedIter.reduce((acc, v) => acc + v, 0);
      const checksPassed = lastChecks.filter((c) => c.status === 'pass').length;
      const checksWarned = lastChecks.filter((c) => c.status === 'warn').length;
      const checksFailed = lastChecks.filter((c) => c.status === 'fail').length;

      return {
        canonicalId: node.canonical_id,
        name: node.name,
        branch: node.branch,
        integrationType: node.integration_type,
        ramFootprintMb: Math.max(0, Number(node.ram_footprint_mb) || 0),
        status: deriveNodeStatus(lastChecks),
        iterationsRun: config.iterations,
        checksPassed,
        checksWarned,
        checksFailed,
        minMs: Number(sortedIter[0].toFixed(2)),
        avgMs: Number((sumMs / sortedIter.length).toFixed(2)),
        p95Ms: computePercentile(sortedIter, 95),
        maxMs: Number(sortedIter[sortedIter.length - 1].toFixed(2)),
        checks: lastChecks,
        testedAt: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
      } satisfies NodeStressTestResult;
    },
  );

  // Sort results: failures first, then warnings, then slowest p95, then name
  const statusRank: Record<StressCheckStatus, number> = { fail: 0, warn: 1, pass: 2 };
  results.sort((a, b) => {
    const rDiff = statusRank[a.status] - statusRank[b.status];
    if (rDiff !== 0) return rDiff;
    const latDiff = b.p95Ms - a.p95Ms;
    if (Math.abs(latDiff) > 0.01) return latDiff;
    return a.name.localeCompare(b.name);
  });

  const wallDurationMs = Number(Math.max(1, now() - wallStart).toFixed(2));
  const completedAt = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');

  const passedNodes = results.filter((r) => r.status === 'pass').length;
  const warnedNodes = results.filter((r) => r.status === 'warn').length;
  const failedNodes = results.filter((r) => r.status === 'fail').length;
  const allP95s = results.map((r) => r.p95Ms).sort((a, b) => a - b);
  const totalChecksExecuted = results.reduce(
    (acc, r) => acc + r.checks.length * r.iterationsRun,
    0,
  );
  const simultaneousRamMb = results.reduce((acc, r) => acc + r.ramFootprintMb, 0);
  const hostBudgetMb = Math.max(512, Math.round(ctx.hostTotalRamGb * 1024));
  const ramBudgetStatus: StressCheckStatus =
    simultaneousRamMb > hostBudgetMb * 0.8
      ? 'fail'
      : simultaneousRamMb > hostBudgetMb * 0.5
        ? 'warn'
        : 'pass';

  const runId = `stress-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

  return {
    runId,
    startedAt,
    completedAt,
    config,
    summary: {
      totalActiveNodes: liveNodes.length,
      testedNodes: results.length,
      passedNodes,
      warnedNodes,
      failedNodes,
      passRatePct:
        results.length === 0 ? 100 : Number(((passedNodes / results.length) * 100).toFixed(1)),
      totalIterationsExecuted: results.length * config.iterations,
      totalChecksExecuted,
      wallDurationMs,
      throughputNodesPerSec: Number(
        ((results.length / Math.max(wallDurationMs, 1)) * 1000).toFixed(1),
      ),
      p50LatencyMs: computePercentile(allP95s, 50),
      p95LatencyMs: computePercentile(allP95s, 95),
      maxLatencyMs: allP95s.length > 0 ? allP95s[allP95s.length - 1] : 0,
      peakConcurrencyObserved: peakConcurrency,
      simultaneousRamMb,
      hostTotalRamGb: ctx.hostTotalRamGb,
      hostFreeRamGb: ctx.hostFreeRamGb,
      ramBudgetStatus,
    },
    results,
  };
}
