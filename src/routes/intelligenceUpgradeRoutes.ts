import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Express, Request, Response } from 'express';
import {
  COMPETITIVE_RESEARCH_MATRIX,
  EVOLUTION_LIFECYCLE_STAGES,
  REFERENCE_LIBRARY,
  advanceControlledProposalAction,
  appendTamperEvidentAuditRecord,
  buildEmptyAuditStore,
  buildTypedCapabilityGraph,
  evaluateAdaptiveHardwareDecision,
  evaluateParameterLevelPolicy,
  evaluateUpgradeDefinitionOfDone,
  getSafeIntakeReadinessMatrix,
  runResearchPipeline,
  scoreRepositoryWithEvidence,
  seedControlledEvolutionProposals,
  seedResearchVaultFromExistingWorkspace,
  verifyAuditChainIntegrity,
  type AdaptiveHardwareTelemetrySnapshot,
  type AdaptiveResourceDecisionResult,
  type AdaptiveResourceEvaluationInput,
  type AuditChainVerificationResult,
  type ControlledEvolutionStore,
  type EvidenceScoringInput,
  type ResearchIntakeInput,
  type ResearchSourceType,
  type ResearchVaultStore,
  type TamperEvidentAuditStore,
} from '../lib/intelligenceUpgrade.ts';
import type { KnowledgeVaultStore } from '../lib/historicalVault.ts';
import type { CatalogueFile, McpServerConfig, TreeFile, WorkspaceRuntimeState } from '../lib/types.ts';

export interface IntelligenceUpgradeRouterDeps {
  rootDir: string;
  discoveryDir: string;
}

function readJsonOrNull<T>(filePath: string): T | null {
  try {
    if (!fs.existsSync(filePath)) return null;
    return JSON.parse(fs.readFileSync(filePath, 'utf8')) as T;
  } catch {
    return null;
  }
}

function saveJsonAtomic(filePath: string, payload: unknown): void {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const tmp = `${filePath}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  fs.renameSync(tmp, filePath);
}

function readActiveMcpServers(
  rootDir: string,
  discoveryDir: string,
  runtimeState: WorkspaceRuntimeState | null,
): Record<string, McpServerConfig> {
  if (runtimeState?.mcpServers && typeof runtimeState.mcpServers === 'object' && Object.keys(runtimeState.mcpServers).length > 0) {
    return runtimeState.mcpServers;
  }
  const discoveryMcpPath = path.resolve(discoveryDir, 'mcp_config.json');
  const fromDiscovery = readJsonOrNull<{ mcpServers?: Record<string, McpServerConfig> }>(discoveryMcpPath);
  if (fromDiscovery?.mcpServers && typeof fromDiscovery.mcpServers === 'object') {
    return fromDiscovery.mcpServers;
  }
  const rootMcpPath = path.resolve(rootDir, '.mcp.json');
  const fromRoot = readJsonOrNull<{ mcpServers?: Record<string, McpServerConfig> }>(rootMcpPath);
  if (fromRoot?.mcpServers && typeof fromRoot.mcpServers === 'object') {
    return fromRoot.mcpServers;
  }
  return {};
}

function sampleLiveHardwareTelemetry(
  activeMcpServers: Record<string, McpServerConfig>,
  rootDir: string,
): AdaptiveHardwareTelemetrySnapshot {
  const totalBytes = os.totalmem();
  const freeBytes = os.freemem();
  const totalRamGb = Number.isFinite(totalBytes) && totalBytes > 0 ? Number((totalBytes / 1024 ** 3).toFixed(2)) : null;
  const availableRamGb = Number.isFinite(freeBytes) && freeBytes >= 0 ? Number((freeBytes / 1024 ** 3).toFixed(2)) : null;
  const rssBytes = process.memoryUsage().rss;
  const processRssMb = Number.isFinite(rssBytes) && rssBytes > 0 ? Math.round(rssBytes / (1024 * 1024)) : null;

  const activeStdioMcpCount = Object.values(activeMcpServers).filter(
    (cfg) => cfg && (cfg.type === 'stdio' || (!cfg.type && typeof cfg.command === 'string')),
  ).length;

  // Attempt honest disk free measurement via Node 20+ statfsSync; leave null if unavailable (never fabricate 0)
  let diskFreeGb: number | null = null;
  try {
    if (typeof fs.statfsSync === 'function') {
      const st = fs.statfsSync(rootDir);
      const freeDiskBytes = Number(st.bavail) * Number(st.bsize);
      if (Number.isFinite(freeDiskBytes) && freeDiskBytes >= 0) {
        diskFreeGb = Number((freeDiskBytes / 1024 ** 3).toFixed(2));
      }
    }
  } catch {
    diskFreeGb = null;
  }

  // Honest telemetry: single-sample process CPU % & GPU VRAM are NOT fabricated as 0 when unavailable
  const cpuUtilizationPct: number | null = null;
  const gpuAvailable: boolean | null = null;
  const gpuVramGb: number | null = null;

  const telemetryConfidence: AdaptiveHardwareTelemetrySnapshot['telemetryConfidence'] =
    availableRamGb !== null && totalRamGb !== null && processRssMb !== null
      ? 'partial'
      : 'unavailable';

  return {
    availableRamGb,
    totalRamGb,
    processRssMb,
    cpuUtilizationPct,
    gpuAvailable,
    gpuVramGb,
    activeStdioMcpCount,
    maxStdioMcpCeiling: 5,
    diskFreeGb,
    backgroundResearchRunning: false,
    telemetryConfidence,
  };
}

/**
 * Modular domain router for Sprout-OS World-Class Intelligence Upgrade
 * (Spec §§4–15, Appendices A & B).
 */
export function registerIntelligenceUpgradeRoutes(
  app: Express,
  deps: IntelligenceUpgradeRouterDeps,
): void {
  const researchVaultPath = path.resolve(deps.discoveryDir, 'research_vault.json');
  const auditLedgerPath = path.resolve(deps.discoveryDir, 'tamper_evident_audit.json');
  const evolutionStorePath = path.resolve(deps.discoveryDir, 'controlled_evolution.json');
  const cataloguePath = path.resolve(deps.discoveryDir, 'catalogue.json');
  const treePath = path.resolve(deps.discoveryDir, 'tree.json');
  const historicalVaultPath = path.resolve(deps.discoveryDir, 'knowledge_vault.json');
  const runtimeStatePath = path.resolve(deps.discoveryDir, 'runtime_state.json');

  function loadOrSeedResearchVault(nowIso: string): ResearchVaultStore {
    const existing = readJsonOrNull<ResearchVaultStore>(researchVaultPath);
    if (existing && Array.isArray(existing.records) && existing.records.length > 0) {
      return existing;
    }
    const catalogue = readJsonOrNull<CatalogueFile>(cataloguePath) ?? {
      schema_version: 1,
      updated_at: nowIso,
      projects: {},
    };
    const historicalVault = readJsonOrNull<KnowledgeVaultStore>(historicalVaultPath);
    const seeded = seedResearchVaultFromExistingWorkspace({
      existingStore: existing,
      catalogue,
      historicalVault,
      nowIso,
    });
    saveJsonAtomic(researchVaultPath, seeded);
    return seeded;
  }

  function loadOrSeedAuditStore(nowIso: string): TamperEvidentAuditStore {
    const existing = readJsonOrNull<TamperEvidentAuditStore>(auditLedgerPath);
    if (existing && Array.isArray(existing.records) && existing.records.length > 0) {
      return existing;
    }
    let store = buildEmptyAuditStore(nowIso);
    store = appendTamperEvidentAuditRecord(store, {
      actor: 'system',
      action: 'bootstrap_intelligence_upgrade',
      target: 'docs/discovery/research_vault.json',
      outcome: 'verified',
      detail: 'Initialized tamper-evident SHA-256 audit chain and seeded Research Vault via static safe-intake.',
      nowIso,
    });
    saveJsonAtomic(auditLedgerPath, store);
    return store;
  }

  function loadOrSeedEvolutionStore(nowIso: string): ControlledEvolutionStore {
    const existing = readJsonOrNull<ControlledEvolutionStore>(evolutionStorePath);
    if (existing && Array.isArray(existing.proposals) && existing.proposals.length > 0) {
      return existing;
    }
    const seeded = seedControlledEvolutionProposals(nowIso);
    saveJsonAtomic(evolutionStorePath, seeded);
    return seeded;
  }

  function assembleOverview(nowIso: string) {
    const vault = loadOrSeedResearchVault(nowIso);
    const auditStore = loadOrSeedAuditStore(nowIso);
    const auditVerification = verifyAuditChainIntegrity(auditStore);
    const evolutionStore = loadOrSeedEvolutionStore(nowIso);
    const runtimeState = readJsonOrNull<WorkspaceRuntimeState>(runtimeStatePath);
    const activeMcpServers = readActiveMcpServers(deps.rootDir, deps.discoveryDir, runtimeState);
    const telemetry = sampleLiveHardwareTelemetry(activeMcpServers, deps.rootDir);
    const tree: TreeFile = readJsonOrNull<TreeFile>(treePath) ?? {
      schema_version: 1,
      updated_at: nowIso,
      env: {
        total_ram_gb: telemetry.totalRamGb ?? 8,
        free_ram_gb: telemetry.availableRamGb ?? 0,
        vram_gb: 2,
        disk_e_free_gb: telemetry.diskFreeGb ?? 0,
        active_mcps_count: telemetry.activeStdioMcpCount,
        installed_plugins_count: 0,
        installed_skills_count: 0,
      },
      counts: {
        ALREADY_LIVE: 0,
        REPLACE_CANDIDATE: 0,
        AUTO_GRAFT: 0,
        STAGE_ON_DEMAND: 0,
        SKIP_OVERLAP: 0,
        REJECT_HW_OR_RISK: 0,
      },
      nodes: [],
    };

    const knowledgeGraph = buildTypedCapabilityGraph({
      tree,
      vault,
      activeMcpServers,
      hostRamGb: telemetry.totalRamGb ?? 8,
      nowIso,
    });

    // Live hardware decisions across representative Sprout-OS workload profiles
    const hardwareDecisions: AdaptiveResourceDecisionResult[] = [
      evaluateAdaptiveHardwareDecision({
        workloadName: 'Research Vault Bounded Batch',
        workloadKind: 'background_research',
        estimatedRamMb: 95,
        telemetry,
      }),
      evaluateAdaptiveHardwareDecision({
        workloadName: 'New Local Stdio MCP Server',
        workloadKind: 'stdio_mcp',
        estimatedRamMb: 110,
        telemetry,
      }),
      evaluateAdaptiveHardwareDecision({
        workloadName: 'Idle Stdio MCP (20m inactive)',
        workloadKind: 'stdio_mcp',
        estimatedRamMb: 90,
        idleMinutes: 20,
        telemetry,
      }),
      evaluateAdaptiveHardwareDecision({
        workloadName: 'Remote Streamable HTTPS MCP',
        workloadKind: 'remote_mcp',
        estimatedRamMb: 15,
        telemetry,
      }),
      evaluateAdaptiveHardwareDecision({
        workloadName: 'Local 7B GPU Model',
        workloadKind: 'local_model',
        estimatedRamMb: 4200,
        requiresGpu: true,
        estimatedVramGb: 6,
        telemetry,
      }),
    ];

    const definitionOfDone = evaluateUpgradeDefinitionOfDone({
      vault,
      auditVerification,
      activeStdioCount: telemetry.activeStdioMcpCount,
      maxStdioCeiling: telemetry.maxStdioMcpCeiling,
      proposals: evolutionStore.proposals,
      hibernationSupported: true,
    });

    const statusCounts: Record<string, number> = {
      DISCOVERED: 0,
      FETCHED: 0,
      ANALYZED: 0,
      QUARANTINED: 0,
      APPROVED: 0,
      REJECTED: 0,
      ARCHIVED: 0,
      NEEDS_REVIEW: 0,
    };
    for (const r of vault.records) {
      statusCounts[r.status] = (statusCounts[r.status] ?? 0) + 1;
    }

    return {
      generatedAt: nowIso,
      vault,
      statusCounts,
      competitiveMatrix: COMPETITIVE_RESEARCH_MATRIX,
      referenceLibrary: REFERENCE_LIBRARY,
      evolutionStages: EVOLUTION_LIFECYCLE_STAGES,
      knowledgeGraph,
      auditStore,
      auditVerification,
      safeIntakeReadiness: getSafeIntakeReadinessMatrix(process.platform),
      hardwareTelemetry: telemetry,
      hardwareDecisions,
      evolutionStore,
      definitionOfDone,
      platformSummary: {
        currentPlatform: process.platform,
        activeProfile: runtimeState?.activeProfile ?? 'core',
      },
    };
  }

  // ── GET /api/intelligence-upgrade/overview ─────────────────────────────────
  app.get('/api/intelligence-upgrade/overview', (_req: Request, res: Response) => {
    try {
      const nowIso = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
      res.json(assembleOverview(nowIso));
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load Intelligence Upgrade overview.' });
    }
  });

  // ── POST /api/intelligence-upgrade/ingest ──────────────────────────────────
  app.post('/api/intelligence-upgrade/ingest', (req: Request, res: Response) => {
    try {
      const nowIso = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
      const body = (req.body ?? {}) as Record<string, unknown>;
      const url = typeof body.url === 'string' ? body.url.trim() : '';
      if (!url || url.length > 2048) {
        res.status(400).json({ error: 'A valid public http(s) URL is required.' });
        return;
      }

      const allowedTypes: ResearchSourceType[] = ['github', 'youtube', 'documentation', 'research'];
      const sourceType =
        typeof body.sourceType === 'string' && allowedTypes.includes(body.sourceType as ResearchSourceType)
          ? (body.sourceType as ResearchSourceType)
          : undefined;

      const parseStringArray = (val: unknown): string[] => {
        if (Array.isArray(val)) {
          return val
            .map((v) => String(v ?? '').trim())
            .filter(Boolean)
            .slice(0, 20);
        }
        if (typeof val === 'string') {
          return val
            .split(/[,;\n]+/)
            .map((s) => s.trim())
            .filter(Boolean)
            .slice(0, 20);
        }
        return [];
      };

      const intakeInput: ResearchIntakeInput = {
        url,
        sourceType,
        title: typeof body.title === 'string' ? body.title.trim().slice(0, 200) : undefined,
        authorOrOwner: typeof body.authorOrOwner === 'string' ? body.authorOrOwner.trim().slice(0, 120) : undefined,
        versionOrCommit: typeof body.versionOrCommit === 'string' ? body.versionOrCommit.trim().slice(0, 80) : undefined,
        license: typeof body.license === 'string' ? body.license.trim().slice(0, 80) : undefined,
        rawContent: typeof body.rawContent === 'string' ? body.rawContent.slice(0, 20_000) : undefined,
        extractedCapabilities: parseStringArray(body.extractedCapabilities),
        architectureAndTech: parseStringArray(body.architectureAndTech),
        estimatedRamMb:
          typeof body.estimatedRamMb === 'number' && Number.isFinite(body.estimatedRamMb) && body.estimatedRamMb >= 0
            ? Math.round(body.estimatedRamMb)
            : null,
        requiresDocker: body.requiresDocker === true,
        requiresGpu: body.requiresGpu === true,
        discoveryReference:
          typeof body.discoveryReference === 'string' && body.discoveryReference.trim()
            ? body.discoveryReference.trim().slice(0, 160)
            : 'Mission Control Safe Intake',
        sourceUpdatedAt:
          typeof body.sourceUpdatedAt === 'string' && body.sourceUpdatedAt.trim()
            ? body.sourceUpdatedAt.trim().slice(0, 40)
            : undefined,
        daysSinceLastUpdate:
          typeof body.daysSinceLastUpdate === 'number'
            ? body.daysSinceLastUpdate
            : undefined,
        nowIso,
      };

      const currentVault = loadOrSeedResearchVault(nowIso);
      const result = runResearchPipeline(currentVault, intakeInput);

      if (result.action !== 'rejected_invalid') {
        saveJsonAtomic(researchVaultPath, result.store);
      }

      // Append tamper-evident audit entry
      let auditStore = loadOrSeedAuditStore(nowIso);
      auditStore = appendTamperEvidentAuditRecord(auditStore, {
        actor: 'operator',
        action: `research_intake_${result.action}`,
        target: result.record?.normalizedUrl ?? url.slice(0, 160),
        outcome:
          result.action === 'rejected_invalid' || result.record?.status === 'QUARANTINED'
            ? 'blocked'
            : result.record?.status === 'APPROVED'
              ? 'approved'
              : 'verified',
        detail: result.record
          ? `Status ${result.record.status} · SHA-256 ${result.record.contentSha256.slice(0, 12)} · Secrets redacted: ${result.record.secretsRedactedCount}`
          : result.stages.find((s) => s.status === 'flagged')?.detail ?? 'Rejected invalid URL',
        nowIso,
      });
      saveJsonAtomic(auditLedgerPath, auditStore);

      res.json({
        result,
        overview: assembleOverview(nowIso),
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Research intake pipeline failed.' });
    }
  });

  // ── POST /api/intelligence-upgrade/score-repo ──────────────────────────────
  app.post('/api/intelligence-upgrade/score-repo', (req: Request, res: Response) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const parseNullableBool = (v: unknown): boolean | null =>
        v === true ? true : v === false ? false : null;
      const parseNullableNum = (v: unknown): number | null =>
        typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null;

      const input: EvidenceScoringInput = {
        name: typeof body.name === 'string' && body.name.trim() ? body.name.trim().slice(0, 160) : 'Unnamed Candidate',
        license: typeof body.license === 'string' && body.license.trim() ? body.license.trim().slice(0, 80) : null,
        hasSecurityModel: parseNullableBool(body.hasSecurityModel),
        blockingFindingsCount: Math.max(0, Math.min(50, Number(body.blockingFindingsCount) || 0)),
        warningFindingsCount: Math.max(0, Math.min(50, Number(body.warningFindingsCount) || 0)),
        capabilitiesCount: parseNullableNum(body.capabilitiesCount),
        hasTests: parseNullableBool(body.hasTests),
        hasCommitPin: parseNullableBool(body.hasCommitPin),
        estimatedRamMb: parseNullableNum(body.estimatedRamMb),
        requiresDocker: parseNullableBool(body.requiresDocker),
        requiresGpu: parseNullableBool(body.requiresGpu),
        daysSinceLastUpdate: parseNullableNum(body.daysSinceLastUpdate),
        hasClearIntegrationPath: parseNullableBool(body.hasClearIntegrationPath),
      };

      const score = scoreRepositoryWithEvidence(input);
      res.json({ score });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Evidence repository scoring failed.' });
    }
  });

  // ── POST /api/intelligence-upgrade/hardware-decide ─────────────────────────
  app.post('/api/intelligence-upgrade/hardware-decide', (req: Request, res: Response) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const runtimeState = readJsonOrNull<WorkspaceRuntimeState>(runtimeStatePath);
      const activeMcpServers = readActiveMcpServers(deps.rootDir, deps.discoveryDir, runtimeState);
      const liveTelemetry = sampleLiveHardwareTelemetry(activeMcpServers, deps.rootDir);

      const allowedKinds: AdaptiveResourceEvaluationInput['workloadKind'][] = [
        'stdio_mcp',
        'remote_mcp',
        'local_model',
        'background_research',
        'skill',
      ];
      const workloadKind =
        typeof body.workloadKind === 'string' && allowedKinds.includes(body.workloadKind as AdaptiveResourceEvaluationInput['workloadKind'])
          ? (body.workloadKind as AdaptiveResourceEvaluationInput['workloadKind'])
          : 'stdio_mcp';

      const workloadName =
        typeof body.workloadName === 'string' && body.workloadName.trim()
          ? body.workloadName.trim().slice(0, 120)
          : 'Custom Workload';

      const estimatedRamMb =
        typeof body.estimatedRamMb === 'number' && Number.isFinite(body.estimatedRamMb) && body.estimatedRamMb >= 0
          ? body.estimatedRamMb
          : null;

      const idleMinutes =
        typeof body.idleMinutes === 'number' && Number.isFinite(body.idleMinutes) && body.idleMinutes >= 0
          ? body.idleMinutes
          : undefined;

      const decision = evaluateAdaptiveHardwareDecision({
        workloadName,
        workloadKind,
        estimatedRamMb,
        requiresGpu: body.requiresGpu === true,
        estimatedVramGb:
          typeof body.estimatedVramGb === 'number' && Number.isFinite(body.estimatedVramGb) && body.estimatedVramGb >= 0
            ? body.estimatedVramGb
            : null,
        idleMinutes,
        telemetry: liveTelemetry,
      });

      res.json({ decision, telemetry: liveTelemetry });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Hardware decision evaluation failed.' });
    }
  });

  // ── POST /api/intelligence-upgrade/proposals/:id/action ────────────────────
  app.post('/api/intelligence-upgrade/proposals/:id/action', (req: Request, res: Response) => {
    try {
      const nowIso = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
      const proposalId = String(req.params.id ?? '').trim();
      const body = (req.body ?? {}) as Record<string, unknown>;
      const action = body.action;
      if (
        action !== 'verify_rollback' &&
        action !== 'approve' &&
        action !== 'reject' &&
        action !== 'merge'
      ) {
        res.status(400).json({ error: 'Invalid action. Expected verify_rollback, approve, reject, or merge.' });
        return;
      }

      const actor =
        typeof body.actor === 'string' && body.actor.trim()
          ? body.actor.trim().slice(0, 80)
          : 'operator';

      const store = loadOrSeedEvolutionStore(nowIso);
      const idx = store.proposals.findIndex((p) => p.id === proposalId);
      if (idx < 0) {
        res.status(404).json({ error: `Proposal '${proposalId}' not found.` });
        return;
      }

      const transition = advanceControlledProposalAction(store.proposals[idx], action, actor, nowIso);
      if (transition.ok) {
        const nextProposals = [...store.proposals];
        nextProposals[idx] = transition.proposal;
        saveJsonAtomic(evolutionStorePath, {
          schema_version: 1,
          updatedAt: nowIso,
          proposals: nextProposals,
        });
      }

      // Always audit proposal actions including HARD STOP merge blocks
      let auditStore = loadOrSeedAuditStore(nowIso);
      auditStore = appendTamperEvidentAuditRecord(auditStore, {
        actor,
        action: `evolution_proposal_${action}`,
        target: proposalId,
        outcome: transition.ok
          ? action === 'approve' || action === 'merge'
            ? 'approved'
            : action === 'reject'
              ? 'denied'
              : 'verified'
          : 'blocked',
        detail: transition.reason,
        nowIso,
      });
      saveJsonAtomic(auditLedgerPath, auditStore);

      res.json({
        ok: transition.ok,
        reason: transition.reason,
        proposal: transition.proposal,
        overview: assembleOverview(nowIso),
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Proposal action failed.' });
    }
  });

  // ── POST /api/intelligence-upgrade/audit/verify ────────────────────────────
  app.post('/api/intelligence-upgrade/audit/verify', (req: Request, res: Response) => {
    try {
      const nowIso = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
      const body = (req.body ?? {}) as Record<string, unknown>;
      const simulateTamperDrill = body.simulateTamperDrill === true;

      const auditStore = loadOrSeedAuditStore(nowIso);
      const verification = verifyAuditChainIntegrity(auditStore);

      let drillResult: AuditChainVerificationResult | null = null;
      if (simulateTamperDrill && auditStore.records.length > 0) {
        // Non-destructive in-memory tamper drill proving SHA-256 chain catches modification
        const tamperedCopy: TamperEvidentAuditStore = {
          ...auditStore,
          records: auditStore.records.map((r, i) =>
            i === 0 ? { ...r, detail: '[IN-MEMORY TAMPER DRILL] Altered historical audit detail' } : r,
          ),
        };
        drillResult = verifyAuditChainIntegrity(tamperedCopy);
      }

      // Also verify parameter-level containment policy check as a live security sanity probe
      const policyProbe = evaluateParameterLevelPolicy({
        toolName: 'read_file',
        args: { path: '../../etc/passwd' },
        workspaceRoot: deps.rootDir,
        killSwitchActive: false,
        revocations: null,
      });

      res.json({
        verification,
        drillResult,
        policyProbe,
        checkedAt: nowIso,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Audit chain verification failed.' });
    }
  });
}
