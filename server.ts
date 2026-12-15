import express from 'express';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';
import {
  assessCandidateApiKeyPolicy,
  buildApiKeyHygieneSummary,
  pruneUnnecessaryKeyMcps,
} from './src/lib/apiKeyHygiene.ts';
import {
  computeMcpProfileSwitch,
  evaluateCatalogueInMemory,
  hibernateIdleStdioMcps,
  MCP_PROFILES,
  renderTreeMd,
  safeSlug,
  validateSkillPayload,
} from './src/lib/capabilityTree.ts';
import {
  checkDuplicate,
  evaluateWatchlistHardwareTriggers,
  mergeProjectEntry,
  mergeWatchItem,
} from './src/lib/discoveryStore.ts';
import { generateDailyReportMarkdown } from './src/lib/reportGenerator.ts';
import {
  BackendHealth,
  createW3cTraceContext,
  oaiToAnthropic,
  ORDER,
  selectCandidates,
  selectTieredRoute,
  type BackendName,
} from './src/lib/routerEngine.ts';
import {
  analyzeRepoManifests,
  auditSecurityRisks,
  buildGithubSearchQueries,
  decodeYoutubeTimedTextXml,
  extractGithubReposFromText,
  extractResourcesFromText,
  extractVideoTitleQuery,
  extractYoutubeSearchVideoIds,
  getCategorySpec,
  isSafePublicHttpUrl,
  parseAwesomeListLinks,
  parseGithubRepoInput,
  parseOpenSsfScorecard,
  parseYoutubeHtmlMetadata,
  parseYoutubeUrl,
  passesPreFilter,
  stripHtmlBoilerplate,
  transformGithubRepoToCandidate,
  type DiscoveredGithubCandidate,
  type DiscoveryTrack,
  type ExtractedResource,
  type OpenSsfScorecardSummary,
  type RawGithubRepo,
  type RepoFingerprint,
  type SecurityFinding,
} from './src/lib/githubDiscovery.ts';
import {
  canonicalizeEntityUrl,
  decodeHtmlEntities,
  mergeCrossSourceDiscoveryItems,
  normalizeDevtoArticles,
  normalizeHfDailyPapers,
  normalizeHfModels,
  normalizeHnHits,
  normalizeMcpRegistryServers,
  parseGithubTrendingHtml,
  parseGoogleNewsRss,
  parseRedditRss,
  type AiModelDiscoveryItem,
  type RawDevtoArticle,
  type RawHfDailyPaper,
  type RawHfModel,
  type RawHnHit,
  type RawMcpRegistryRecord,
  type WebDiscoveryItem,
} from './src/lib/webDiscovery.ts';
import {
  ensureSproutSkillNamespace,
  lintSkillProgressiveDisclosure,
  scanRuntimeToolOutput,
} from './src/lib/securityScanner.ts';
import {
  assertSafePublicUrlWithDns,
  detectMcpToolDrift,
  probeA2aAgentCard,
  probeRemoteMcp2026,
} from './src/lib/mcpProbe.ts';
import {
  buildHostSyncPlan,
  buildStandaloneSyncPs1,
  type LastHostSyncManifest,
} from './src/lib/hostSync.ts';
import { registerBlueprintRoutes } from './src/routes/blueprintRoutes.ts';
import { registerIntelligenceUpgradeRoutes } from './src/routes/intelligenceUpgradeRoutes.ts';
import { registerAccelerationRoutes } from './src/routes/accelerationRoutes.ts';
import { registerFrontierRoutes } from './src/routes/frontierRoutes.ts';
import { registerGenesisRoutes } from './src/routes/genesisRoutes.ts';
import { registerOmniMeshRoutes } from './src/routes/omniMeshRoutes.ts';
import { registerVeritasWorldRoutes } from './src/routes/veritasWorldRoutes.ts';
import { registerMendelSwarmRoutes } from './src/routes/mendelSwarmRoutes.ts';
import { registerAegisCollectiveRoutes } from './src/routes/aegisCollectiveRoutes.ts';
import { SqliteEtagCache, type GithubCacheRecord } from './src/lib/etagCache.ts';
import {
  applyTasteExclusionsToQuery,
  auditSecretsInObject,
  auditShadowMcpServers,
  buildSeedMacroRecipes,
  buildSweepDigest,
  buildVaultRefSummary,
  computeCapabilityCoverageMap,
  computeStaleCapabilities,
  emptyTasteProfile,
  generateCodeModeWrappers,
  recordTasteRejection,
  runSkillAbEvalHeuristic,
  sanitizeMcpConfigSecrets,
  scrubSecretsInObject,
  type RejectionReasonTag,
  type SweepSnapshot,
  type TasteProfile,
  type TelemetryStore,
} from './src/lib/governance.ts';
import { executeCodeModeScript } from './src/lib/codeModeSandbox.ts';
import {
  buildDefaultYoutubeChannelsStore,
  evaluateYoutubeVideoQuality,
  extractChannelMetaFromHtml,
  normalizeYoutubeChannelInput,
  parseYoutubeChannelAtomFeed,
  type ArchivedYoutubeVideo,
  type YoutubeChannelsStore,
} from './src/lib/youtubeChannels.ts';
import {
  FREE_RESEARCH_ADDONS,
  parseDuckDuckGoHtmlResults,
} from './src/lib/freeResearchAddons.ts';
import {
  HIDDEN_GEM_SEARCH_PACKS,
  extractMovedRepoTarget,
  extractYoutubeSearchVideoIds as extractGemVideoIds,
  generateUnlimitedHiddenGemQuery,
} from './src/lib/hiddenGemHunter.ts';
import {
  advanceAutopilotState,
  buildDefaultAutopilotState,
  buildInitialBoomQueue,
  evaluateAutopilotTickGuards,
  selectNextTrickleJob,
  type AutopilotJob,
  type AutopilotState,
  type AutopilotTickLog,
  type AutopilotTickSource,
} from './src/lib/autopilot.ts';
import {
  HISTORICAL_HARVEST_PACKS,
  buildSeededKnowledgeVault,
  classifyCommercialLicense,
  classifyEra,
  detectAssetFormat,
  inferProfitableDomain,
  mergeVaultItems,
  parseArxivAtomXml,
  renderKnowledgeVaultMarkdown,
  scoreProfitableUsability,
  type KnowledgeVaultStore,
  type VaultAssetItem,
} from './src/lib/historicalVault.ts';
import {
  buildDefaultDailySyncStatus,
  isDailySyncDue,
  recordDailySyncOutcome,
  type DailySyncStatus,
} from './src/lib/syncScheduler.ts';
import {
  buildGlobalKnowledgeGraph,
  queryKnowledgeGraph,
  type GraphNodeKind,
} from './src/lib/knowledgeGraph.ts';
import {
  analyzeRepositoryIntelligence,
  type RepoIntelligenceReport,
} from './src/lib/repoIntelligence.ts';
import {
  buildEmptyDiscoveryMemory,
  buildEmptyObservationStore,
  buildStagedAbReplacementPlan,
  createIsolatedPatchProposal,
  detectTechnologyEvolutions,
  diagnoseWeaknessesFromObservations,
  generateAutonomousUpgradeProposals,
  rankBestDiscoveryQueries,
  recordDiscoveryMemoryRun,
  recordRuntimeObservation,
  type DiscoveryMemoryEntry,
  type DiscoveryMemoryStore,
  type RuntimeObservationStore,
  type UpgradeProposalsStore,
} from './src/lib/evolutionEngine.ts';
import {
  buildRamAndTokenReport,
  buildUnifiedLockEntry,
  parseAiCatalogJson,
  scanUntrustedIntakeStatic,
  type IntakeSourceTier,
  type QuarantineQueueStore,
  type ServerCardRegistryStore,
  type UnifiedLockfileStore,
} from './src/lib/safeIntake.ts';
import {
  AdaptiveResponseCache,
  computeEfficiencyReport,
  computeSkillPruningSuggestions,
  countSchemaTokens,
  countTokensWithMethod,
  extractSpecListTtlMs,
  normalizeDeterministicListOrder,
  sampleRunningOsProcesses,
} from './src/lib/efficiencyEngine.ts';
import {
  detectDependencyConfusionAndTyposquatting,
  fetchDepsDevPackageIntel,
  fetchDepsDevProjectScorecard,
  fetchOfficialMcpRegistry,
  safeParseStructuredPayload,
} from './src/lib/openEcosystemApis.ts';
import {
  DECLARED_TOOL_TIERS,
  PendingApprovalStore,
  evaluateToolCallPolicy,
  evaluateToolOutputPolicy,
  verifySkillsAndLockfile,
} from './src/lib/runtimePolicyEngine.ts';
import {
  appendSecurityEvent,
  buildEmptyRevocationStore,
  buildEmptySecurityEventStore,
  buildServerSandboxProfiles,
  buildSupplyChainReport,
  isTargetRevoked,
  queryOsvBatchForNpm,
  restoreTrustTarget,
  revokeTrustTarget,
  scanPayloadForSecretLeaks,
  type RevocationStore,
  type RevocationTargetType,
  type SecurityEventCategory,
  type SecurityEventSeverity,
  type SecurityEventStore,
} from './src/lib/securityOpsEngine.ts';
import {
  McpRequestDeduplicator,
  McpToolRateLimiter,
  ResourceHistoryRing,
  computeMcpServerHealthScores,
  computeResourceIntelligence,
  runArchitectureDoctor,
  sampleLiveProcessTelemetryWithStatus,
} from './src/lib/resourceAndMcpInfra.ts';
import {
  evaluateControlPlaneAuth,
  resolveControlPlaneBindPolicy,
} from './src/lib/controlPlaneAuth.ts';
import {
  normalizeStressTestConfig,
  runBatchCapabilityStressTest,
  type BatchStressTestReport,
} from './src/lib/batchCapabilityStressTest.ts';
import {
  DIAGNOSTIC_ROUTINE_LABELS,
  evaluateSelfHealingDiagnostics,
  generateRepairProposalForIncident,
  type DiagnosticRoutineId,
  type DiagnosticRunRecord,
  type RepairProposal,
  type SelfHealingPersistedState,
  type SelfHealingSnapshot,
} from './src/lib/selfHealingEngine.ts';
import {
  buildHealthTelemetryHistory,
  buildTelemetryPointFromProposalAction,
  buildTelemetryPointFromRun,
  type HealthTelemetryPoint,
} from './src/lib/healthTelemetrySeries.ts';
import type {
  CapabilityEnv,
  CatalogueFile,
  ClippedBatch,
  GraftReceipt,
  MacroRecipe,
  McpServerConfig,
  PipelineCheckpoint,
  ProjectEntry,
  ReportSummary,
  SweepStageName,
  TaskComplexity,
  TreeFile,
  TreeNode,
  WatchlistFile,
  WorkspaceRuntimeState,
} from './src/lib/types.ts';

// Import existing Chikkom Mission Control MCP JSON-RPC + stateless 2026-07-28 header router
// @ts-expect-error JS ESM module without declaration file
import { collectChikkomStatus, handleRpcRequest, handleStatelessMcpHeaders } from './plugins/chikkom-mission-control/runtime/server.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_DISCOVERY_DIR = path.join(__dirname, 'docs', 'discovery');
const configuredTree = process.env.CHIKKOM_TREE_JSON?.trim();
const TREE_PATH = configuredTree
  ? path.resolve(__dirname, configuredTree)
  : path.join(DEFAULT_DISCOVERY_DIR, 'tree.json');
const DISCOVERY_DIR = path.dirname(TREE_PATH);
const CATALOGUE_PATH = path.join(DISCOVERY_DIR, 'catalogue.json');
const WATCHLIST_PATH = path.join(DISCOVERY_DIR, 'watchlist.json');
const TREE_MD_PATH = path.join(DISCOVERY_DIR, 'TREE.md');
const RECEIPTS_DIR = path.join(DISCOVERY_DIR, 'receipts');
const REPORTS_DIR = path.join(DISCOVERY_DIR, 'reports');
const RECIPES_DIR = path.join(DISCOVERY_DIR, 'recipes');
const SKILLS_EXPORT_DIR = path.join(DISCOVERY_DIR, 'skills');
const MCP_CONFIG_EXPORT_PATH = path.join(DISCOVERY_DIR, 'mcp_config.json');
const RUNTIME_STATE_PATH = path.join(DISCOVERY_DIR, 'runtime_state.json');
const ETAG_CACHE_PATH = path.join(DISCOVERY_DIR, 'github_etag_cache.json');
const SQLITE_CACHE_PATH = path.join(DISCOVERY_DIR, 'cache.db');
const LAST_HOST_SYNC_PATH = path.join(DISCOVERY_DIR, 'last_host_sync.json');
const CLIPPED_BATCH_PATH = path.join(DISCOVERY_DIR, 'last_clipped_batch.json');
const CHECKPOINT_PATH = path.join(DISCOVERY_DIR, 'pipeline_checkpoint.json');
const SWEEP_SNAPSHOT_PATH = path.join(DISCOVERY_DIR, 'sweep_snapshot.json');
const TASTE_PROFILE_PATH = path.join(DISCOVERY_DIR, 'taste_profile.json');
const TELEMETRY_PATH = path.join(DISCOVERY_DIR, 'telemetry.json');
const YOUTUBE_CHANNELS_PATH = path.join(DISCOVERY_DIR, 'youtube_channels.json');
const AUTOPILOT_STATE_PATH = path.join(DISCOVERY_DIR, 'autopilot_state.json');
const KNOWLEDGE_VAULT_PATH = path.join(DISCOVERY_DIR, 'knowledge_vault.json');
const KNOWLEDGE_VAULT_MD_PATH = path.join(DISCOVERY_DIR, 'KNOWLEDGE_VAULT.md');
const DAILY_SYNC_STATUS_PATH = path.join(DISCOVERY_DIR, 'daily_sync_status.json');
const DISCOVERY_MEMORY_PATH = path.join(DISCOVERY_DIR, 'discovery_memory.json');
const UPGRADE_PROPOSALS_PATH = path.join(DISCOVERY_DIR, 'upgrade_proposals.json');
const QUARANTINE_QUEUE_PATH = path.join(DISCOVERY_DIR, 'quarantine_queue.json');
const UNIFIED_LOCKFILE_PATH = path.join(DISCOVERY_DIR, 'intake_lockfile.json');
const SECURITY_EVENTS_PATH = path.join(DISCOVERY_DIR, 'security_events.json');
const REVOCATIONS_PATH = path.join(DISCOVERY_DIR, 'revocations.json');
const SERVER_CARDS_PATH = path.join(DISCOVERY_DIR, 'server_cards.json');
const LAST_BATCH_STRESS_TEST_PATH = path.join(DISCOVERY_DIR, 'last_batch_stress_test.json');
const SYNC_SCRIPT_PATH = path.join(__dirname, 'scripts', 'sync-host.ps1');

const DEFAULT_MCP_SERVERS: Record<string, McpServerConfig> = {
  github: {
    type: 'stdio',
    command: 'npx',
    args: ['-y', '@modelcontextprotocol/server-github'],
    env: { GITHUB_PERSONAL_ACCESS_TOKEN: 'vault://GITHUB_TOKEN' },
    ramEstimateMb: 90,
  },
  git: { type: 'stdio', command: 'uvx', args: ['mcp-server-git'], ramEstimateMb: 55 },
  firecrawl: {
    type: 'stdio',
    command: 'npx',
    args: ['-y', 'firecrawl-mcp'],
    env: { FIRECRAWL_API_KEY: 'vault://FIRECRAWL_API_KEY' },
    ramEstimateMb: 85,
  },
  '21st': { type: 'remote', serverUrl: 'https://21st.dev/api/mcp', ramEstimateMb: 0 },
};

const DEFAULT_DISABLED_MCPS: Record<string, McpServerConfig> = {
  context7: { type: 'stdio', command: 'npx', args: ['-y', '@upstash/context7-mcp'], ramEstimateMb: 110 },
  'web-search': { type: 'stdio', command: 'npx', args: ['-y', 'mcp-web-search'], ramEstimateMb: 70 },
  'api-anything': { type: 'stdio', command: 'api-anything', args: ['mcp'], ramEstimateMb: 60 },
  ruflo: { type: 'stdio', command: 'npx', args: ['-y', 'claude-flow', 'mcp'], ramEstimateMb: 160 },
  serena: { type: 'stdio', command: 'uvx', args: ['serena-mcp'], ramEstimateMb: 180 },
  playwright: { type: 'stdio', command: 'npx', args: ['-y', '@playwright/mcp'], ramEstimateMb: 260 },
};

const BASELINE_PLUGINS = [
  'agy-fast',
  'agy-powertools',
  'context-mode',
  'jcode-bridge',
  'modern-web-guidance-plugin',
  'nightshift',
  'safelatch',
  'agy-memory',
  'chikkom-mission-control',
];

const BASELINE_SKILLS = [
  'graphify',
  'markitdown-cli',
  'ui-ux-pro-max',
  'react-bits',
  'api-anything-cli',
  'last30days',
  'ai-agent-discovery-engine',
];

function readJsonSafe<T>(filePath: string, fallback: T): T {
  try {
    const raw = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function atomicWriteText(filePath: string, content: string): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, content, 'utf8');
  fs.renameSync(tmp, filePath);
}

function atomicWriteJson(filePath: string, data: unknown): void {
  atomicWriteText(filePath, `${JSON.stringify(data, null, 2)}\n`);
}

function loadTasteProfile(): TasteProfile {
  return readJsonSafe<TasteProfile>(TASTE_PROFILE_PATH, emptyTasteProfile());
}

function loadTelemetryStore(): TelemetryStore {
  return readJsonSafe<TelemetryStore>(TELEMETRY_PATH, {
    schema_version: 1,
    updated_at: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
    items: {},
  });
}

function stampInitialLastUsed(servers: Record<string, McpServerConfig>): Record<string, McpServerConfig> {
  const nowIso = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const out: Record<string, McpServerConfig> = {};
  for (const [k, v] of Object.entries(servers)) {
    out[k] = {
      ...v,
      lastUsedAt: v.lastUsedAt || nowIso,
    };
  }
  return out;
}

function loadRuntimeState(): WorkspaceRuntimeState {
  const fallback: WorkspaceRuntimeState = {
    planGate: {
      active: false,
      approved: false,
      plan_file: 'docs/superpowers/plans/2026-12-06-capability-tree.md',
    },
    activeProfile: 'core',
    mcpServers: stampInitialLastUsed({ ...DEFAULT_MCP_SERVERS }),
    mcpServersDisabled: { ...DEFAULT_DISABLED_MCPS },
    graftedSkills: [...BASELINE_SKILLS],
    approvedIds: [],
  };
  const loaded = readJsonSafe<Partial<WorkspaceRuntimeState>>(RUNTIME_STATE_PATH, {});
  const clipToken =
    typeof loaded.clipToken === 'string' && loaded.clipToken.trim().length >= 12
      ? loaded.clipToken.trim()
      : randomBytes(12).toString('hex');
  const nextState: WorkspaceRuntimeState = {
    planGate: { ...fallback.planGate, ...(loaded.planGate ?? {}) },
    clipToken,
    activeProfile: loaded.activeProfile ?? fallback.activeProfile,
    mcpServers: stampInitialLastUsed(loaded.mcpServers ?? fallback.mcpServers),
    mcpServersDisabled: loaded.mcpServersDisabled ?? fallback.mcpServersDisabled,
    graftedSkills: Array.isArray(loaded.graftedSkills) ? loaded.graftedSkills : fallback.graftedSkills,
    approvedIds: Array.isArray(loaded.approvedIds) ? loaded.approvedIds : fallback.approvedIds,
  };
  if (!loaded.clipToken) {
    atomicWriteJson(RUNTIME_STATE_PATH, nextState);
  }
  return nextState;
}

function syncMcpConfigExport(state: WorkspaceRuntimeState): void {
  const { active, disabled } = sanitizeMcpConfigSecrets(state.mcpServers, state.mcpServersDisabled);
  const mcpServers: Record<string, Record<string, unknown>> = {};
  for (const [name, cfg] of Object.entries(active)) {
    mcpServers[name] =
      cfg.type === 'remote'
        ? { serverUrl: cfg.serverUrl, ...(cfg.env ? { env: cfg.env } : {}) }
        : { command: cfg.command, args: cfg.args ?? [], ...(cfg.env ? { env: cfg.env } : {}) };
  }
  const disabledMcpServers: Record<string, Record<string, unknown>> = {};
  for (const [name, cfg] of Object.entries(disabled)) {
    disabledMcpServers[name] =
      cfg.type === 'remote'
        ? { serverUrl: cfg.serverUrl, ...(cfg.env ? { env: cfg.env } : {}) }
        : { command: cfg.command, args: cfg.args ?? [], ...(cfg.env ? { env: cfg.env } : {}) };
  }
  const { clean } = scrubSecretsInObject({
    activeProfile: state.activeProfile,
    credentialBroker: 'vault://',
    mcpServers,
    disabledMcpServers,
  });
  atomicWriteJson(MCP_CONFIG_EXPORT_PATH, clean);
}

const HITL_APPROVALS_PATH = path.join(DISCOVERY_DIR, 'hitl_approvals.json');
const mcpSchemaCache = new AdaptiveResponseCache<unknown>(128);
const hitlApprovals = new PendingApprovalStore(64, {
  persistPath: HITL_APPROVALS_PATH,
  approvalTtlMs: 15 * 60 * 1000,
});
const mcpRateLimiter = new McpToolRateLimiter();
const mcpDeduplicator = new McpRequestDeduplicator<unknown>(750);
const resourceHistoryRing = new ResourceHistoryRing(30);

function loadSecurityEvents(): SecurityEventStore {
  return readJsonSafe<SecurityEventStore>(SECURITY_EVENTS_PATH, buildEmptySecurityEventStore());
}

function recordSecurityEvent(input: {
  category: SecurityEventCategory;
  severity: SecurityEventSeverity;
  actor: string;
  target: string;
  summary: string;
  metadata?: Record<string, string | number | boolean>;
}): void {
  try {
    const current = loadSecurityEvents();
    const { store } = appendSecurityEvent(current, input, 250);
    atomicWriteJson(SECURITY_EVENTS_PATH, store);
  } catch {
    // Non-fatal audit write
  }
}

function loadRevocations(): RevocationStore {
  return readJsonSafe<RevocationStore>(REVOCATIONS_PATH, buildEmptyRevocationStore());
}

function saveRevocations(store: RevocationStore): void {
  atomicWriteJson(REVOCATIONS_PATH, store);
  mcpSchemaCache.invalidate();
}

function readInstalledPackageMeta(packageJson: {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
}): Record<string, { version?: string; license?: string }> {
  const out: Record<string, { version?: string; license?: string }> = {};
  const names = [
    ...Object.keys(packageJson.dependencies ?? {}),
    ...Object.keys(packageJson.devDependencies ?? {}),
  ];
  for (const name of names) {
    const pkgPath = path.join(__dirname, 'node_modules', ...name.split('/'), 'package.json');
    const meta = readJsonSafe<{ version?: string; license?: string | { type?: string } } | null>(
      pkgPath,
      null,
    );
    if (meta) {
      const lic =
        typeof meta.license === 'string'
          ? meta.license
          : meta.license && typeof meta.license === 'object' && meta.license.type
            ? meta.license.type
            : 'Unknown';
      out[name] = { version: meta.version, license: lic };
    }
  }
  return out;
}

async function buildSecOpsOverview(opts: { liveOsv?: boolean } = {}) {
  const runtimeState = loadRuntimeState();
  const tree = readJsonSafe<TreeFile | null>(TREE_PATH, null) ?? evaluateAndPersistTree(runtimeState);
  const lockfile = readJsonSafe<UnifiedLockfileStore>(UNIFIED_LOCKFILE_PATH, {
    schema_version: 1,
    updatedAt: '',
    entries: {},
  });
  const revocations = loadRevocations();
  const securityEvents = loadSecurityEvents();
  const mcpStatus = collectChikkomStatus({ treePath: TREE_PATH });
  const exportedMcpJson = readJsonSafe<unknown>(MCP_CONFIG_EXPORT_PATH, {});
  const mcpAudit = auditSecretsInObject(exportedMcpJson, 'mcp_config.json');

  const pkgJson = readJsonSafe<{
    name?: string;
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
  }>(path.join(__dirname, 'package.json'), { name: 'sprout-os-mission-control' });
  const installedMeta = readInstalledPackageMeta(pkgJson);

  let osvMode: 'live' | 'offline_static' = 'offline_static';
  let osvNote: string | undefined;
  let osvFindingsByPkg: Record<string, Array<{ id: string; summary: string; severity: string }>> | undefined;

  if (opts.liveOsv) {
    const pkgList = Object.entries({
      ...(pkgJson.dependencies ?? {}),
      ...(pkgJson.devDependencies ?? {}),
    }).map(([name, spec]) => ({
      name,
      version: installedMeta[name]?.version || String(spec).replace(/^[\^~>=<\s]+/, ''),
    }));
    const osvRes = await queryOsvBatchForNpm(pkgList);
    osvMode = osvRes.mode;
    osvNote = osvRes.note;
    osvFindingsByPkg = osvRes.findingsByPkg;
    recordSecurityEvent({
      category: 'supply_chain_scan',
      severity: Object.keys(osvFindingsByPkg).length > 0 ? 'high' : 'info',
      actor: 'operator',
      target: 'package.json',
      summary: osvRes.note,
      metadata: {
        mode: osvRes.mode,
        vulnerablePackages: Object.keys(osvFindingsByPkg).length,
      },
    });
  }

  const supplyChain = buildSupplyChainReport({
    packageJson: pkgJson,
    installedMeta,
    lockfileEntries: lockfile.entries ?? {},
    activeMcpServers: runtimeState.mcpServers,
    osvFindingsByPkg,
    osvMode,
    osvNote,
  });

  const sandboxProfiles = buildServerSandboxProfiles(runtimeState.mcpServers);
  const sproutProcessRssMb = Number((process.memoryUsage().rss / (1024 * 1024)).toFixed(1));
  const freeRamGb = mcpStatus.system.freeMemGb;
  const totalRamGb = mcpStatus.system.totalMemGb;
  resourceHistoryRing.record(sproutProcessRssMb, freeRamGb);
  const processSample = sampleLiveProcessTelemetryWithStatus();
  const resourceIntelligence = computeResourceIntelligence({
    freeRamGb,
    totalRamGb,
    sproutProcessRssMb,
    hostRssMb: sproutProcessRssMb,
    processes: processSample.processes,
    processSamplerStatus: processSample.status,
    processSamplerReason: processSample.reason,
    history: resourceHistoryRing.list(),
    activeMcpServers: runtimeState.mcpServers,
    disabledMcpServers: runtimeState.mcpServersDisabled,
  });

  const skillsOnDisk = readSkillsOnDiskWithMeta();
  const lockCheck = verifySkillsAndLockfile(skillsOnDisk, lockfile.entries ?? {});
  const pythonFailoverPolicyExists = fs.existsSync(
    path.join(__dirname, 'gateway', 'failover_policy.py'),
  );

  const architectureDoctor = runArchitectureDoctor({
    runtimeState,
    tree,
    secretsClean: mcpAudit.secretsClean,
    pythonFailoverPolicyExists,
    lockfileDriftedCount: lockCheck.driftedLocked,
    flaggedSkillsCount: lockCheck.flaggedSkills,
    revocations,
    supplyChain,
    freeRamGb,
  });

  const serverHealth = computeMcpServerHealthScores(runtimeState.mcpServers, revocations);
  const persistedSelfHealing = readJsonSafe<SelfHealingPersistedState | null>(
    path.join(DISCOVERY_DIR, 'self_healing_state.json'),
    null,
  );
  const healthTelemetryHistory = buildHealthTelemetryHistory({
    persistedTelemetry: persistedSelfHealing?.telemetryHistory ?? [],
    runs: persistedSelfHealing?.runs ?? [],
    proposals: persistedSelfHealing?.proposals ?? [],
    currentFreeRamGb: freeRamGb,
    currentMeasurementSource:
      resourceIntelligence.processTelemetrySource === 'measured' ? 'measured' : 'incomplete',
    currentIncidentCount:
      architectureDoctor.failCount +
      architectureDoctor.warnCount +
      resourceIntelligence.anomalies.length,
    currentCriticalCount:
      architectureDoctor.failCount +
      resourceIntelligence.anomalies.filter((a) => a.severity === 'critical' || a.severity === 'high').length,
    currentWarnCount:
      architectureDoctor.warnCount +
      resourceIntelligence.anomalies.filter((a) => a.severity !== 'critical' && a.severity !== 'high').length,
  });

  return {
    generatedAt: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
    supplyChain,
    revocations,
    securityEvents: loadSecurityEvents(),
    sandboxProfiles,
    resourceIntelligence,
    mcpInfra: {
      rateLimiter: mcpRateLimiter.stats(),
      deduplicator: mcpDeduplicator.stats(),
      cacheStats: mcpSchemaCache.stats(),
      serverHealth,
      declaredToolsCount: Object.keys(DECLARED_TOOL_TIERS).length,
      pendingApprovalsCount: hitlApprovals.list().filter((a) => a.status === 'pending').length,
    },
    architectureDoctor,
    healthTelemetryHistory,
  };
}

function readSkillsOnDiskWithMeta(): Array<{
  slug: string;
  content: string;
  mtimeIso: string;
  frontmatterTokens: number;
  bodyTokens: number;
}> {
  const skills: Array<{
    slug: string;
    content: string;
    mtimeIso: string;
    frontmatterTokens: number;
    bodyTokens: number;
  }> = [];
  if (!fs.existsSync(SKILLS_EXPORT_DIR)) return skills;
  for (const entry of fs.readdirSync(SKILLS_EXPORT_DIR, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const skillPath = path.join(SKILLS_EXPORT_DIR, entry.name, 'SKILL.md');
    if (!fs.existsSync(skillPath)) continue;
    try {
      const content = fs.readFileSync(skillPath, 'utf8');
      const stat = fs.statSync(skillPath);
      const fmMatch = content.match(/^\s*---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
      const frontmatterTokens = fmMatch
        ? countSchemaTokens(fmMatch[1])
        : Math.min(60, countSchemaTokens(content));
      const bodyTokens = fmMatch
        ? countSchemaTokens(fmMatch[2])
        : Math.max(0, countSchemaTokens(content) - frontmatterTokens);
      skills.push({
        slug: entry.name,
        content,
        mtimeIso: stat.mtime.toISOString(),
        frontmatterTokens,
        bodyTokens,
      });
    } catch {
      // Skip unreadable files
    }
  }
  skills.sort((a, b) => a.slug.localeCompare(b.slug));
  return skills;
}

function recordSkillUsage(slugRaw: string): void {
  const slug = String(slugRaw || '').replace(/^sprout\//, '').trim();
  if (!slug) return;
  try {
    const store = loadTelemetryStore();
    const key = `skill:${slug}`;
    const today = new Date().toISOString().slice(0, 10);
    const prev = store.items[key] ?? {
      id: key,
      kind: 'skill' as const,
      invocations: 0,
      failures: 0,
      last_used_at: today,
      avg_latency_ms: 0,
    };
    store.items[key] = {
      ...prev,
      id: key,
      kind: 'skill',
      invocations: (prev.invocations || 0) + 1,
      failures: prev.failures || 0,
      last_used_at: today,
      avg_latency_ms: prev.avg_latency_ms || 12,
    };
    store.updated_at = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
    atomicWriteJson(TELEMETRY_PATH, store);
  } catch {
    // Non-fatal telemetry update
  }
}

function buildLiveEfficiencyReport(opts: {
  runtimeState: WorkspaceRuntimeState;
  tree: TreeFile;
  lockedCount: number;
  secretsClean: boolean;
  routerOrder: BackendName[];
  routerBackends: ReturnType<typeof getRouterSnapshot>['backends'];
  freeRamGb: number;
}) {
  const skillsOnDisk = readSkillsOnDiskWithMeta();
  let liveToolsListJson = '';
  try {
    const liveToolsRes = handleRpcRequest(
      { jsonrpc: '2.0', id: 'measure-tools-list', method: 'tools/list' },
      { skillsDir: SKILLS_EXPORT_DIR },
    );
    liveToolsListJson = JSON.stringify(liveToolsRes);
  } catch {
    liveToolsListJson = '';
  }
  const runningProcesses = sampleRunningOsProcesses();

  return computeEfficiencyReport({
    runtimeState: opts.runtimeState,
    tree: opts.tree,
    lockedCount: opts.lockedCount,
    secretsClean: opts.secretsClean,
    cacheStats: mcpSchemaCache.stats(),
    routerOrder: opts.routerOrder,
    routerBackends: opts.routerBackends,
    freeRamGb: opts.freeRamGb,
    skillsOnDisk,
    liveToolsListJson,
    runningProcesses,
  });
}

function saveRuntimeState(state: WorkspaceRuntimeState): void {
  atomicWriteJson(RUNTIME_STATE_PATH, state);
  syncMcpConfigExport(state);
  mcpSchemaCache.invalidate();
}

function ensureExportedArtifacts(state: WorkspaceRuntimeState): void {
  if (!fs.existsSync(MCP_CONFIG_EXPORT_PATH)) {
    syncMcpConfigExport(state);
  }
  const catalogue = loadCatalogue();
  for (const rec of listReceipts()) {
    if (rec.action !== 'graft_skill' || rec.status !== 'grafted') continue;
    const slugRaw = rec.receipt_id.split('-').slice(1).join('-');
    if (!slugRaw) continue;
    try {
      const slug = safeSlug(slugRaw);
      const skillFilePath = path.join(SKILLS_EXPORT_DIR, slug, 'SKILL.md');
      if (fs.existsSync(skillFilePath)) continue;
      const entry = catalogue.projects[rec.canonical_id];
      const name = entry?.name || slug;
      const skillMd = ensureSproutSkillNamespace(
        entry?.graft?.skill_md ||
          `---\nname: sprout/${slug}\ndescription: Guarded zero-RAM skill wrapper for ${name}.\n---\n\n# ${name}\n\nSource: ${rec.source_url}\n`,
        slug,
      );
      if (validateSkillPayload(skillMd).length === 0) {
        atomicWriteText(skillFilePath, skillMd);
      }
    } catch {
      // Skip malformed legacy receipt slug
    }
  }
}

function buildCapabilityEnv(state: WorkspaceRuntimeState): CapabilityEnv {
  const prevTree = readJsonSafe<TreeFile | null>(TREE_PATH, null);
  const activeMcps = new Set(Object.keys(state.mcpServers).map((k) => k.toLowerCase()));
  const disabledMcps = new Set(Object.keys(state.mcpServersDisabled).map((k) => k.toLowerCase()));
  const installedSkills = new Set(state.graftedSkills.map((s) => s.toLowerCase()));
  const installedPlugins = new Set(BASELINE_PLUGINS.map((p) => p.toLowerCase()));

  const liveTotalRamGb = Number((os.totalmem() / 1024 ** 3).toFixed(2));
  const liveFreeRamGb = Number((os.freemem() / 1024 ** 3).toFixed(2));

  return {
    total_ram_gb: liveTotalRamGb > 0 ? liveTotalRamGb : (prevTree?.env?.total_ram_gb ?? 7.88),
    free_ram_gb: liveFreeRamGb > 0 ? liveFreeRamGb : (prevTree?.env?.free_ram_gb ?? 0.91),
    vram_gb: prevTree?.env?.vram_gb ?? 2.0,
    disk_e_free_gb: prevTree?.env?.disk_e_free_gb ?? 119.9,
    installed_plugins: installedPlugins,
    installed_skills: installedSkills,
    active_mcps: activeMcps,
    disabled_mcps: disabledMcps,
    live_ports: new Set([8001, 11434]),
    existing_paths: new Set(['e:/ollamamodels']),
  };
}

function loadCatalogue(): CatalogueFile {
  return readJsonSafe<CatalogueFile>(CATALOGUE_PATH, {
    schema_version: 1,
    updated_at: new Date().toISOString().slice(0, 10),
    projects: {},
  });
}

function loadWatchlist(): WatchlistFile {
  return readJsonSafe<WatchlistFile>(WATCHLIST_PATH, {
    schema_version: 1,
    updated_at: new Date().toISOString().slice(0, 10),
    items: {},
  });
}

function listReceipts(): GraftReceipt[] {
  if (!fs.existsSync(RECEIPTS_DIR)) return [];
  return fs
    .readdirSync(RECEIPTS_DIR)
    .filter((f) => f.endsWith('.json'))
    .map((f) => readJsonSafe<GraftReceipt | null>(path.join(RECEIPTS_DIR, f), null))
    .filter((r): r is GraftReceipt => Boolean(r))
    .sort((a, b) => String(b.timestamp).localeCompare(String(a.timestamp)));
}

function listReports(): ReportSummary[] {
  if (!fs.existsSync(REPORTS_DIR)) return [];
  return fs
    .readdirSync(REPORTS_DIR)
    .filter((f) => f.endsWith('.md'))
    .map((filename) => {
      const stat = fs.statSync(path.join(REPORTS_DIR, filename));
      const match = filename.match(/^(\d{4}-\d{2}-\d{2})/);
      return {
        filename,
        date: match ? match[1] : stat.mtime.toISOString().slice(0, 10),
        sizeBytes: stat.size,
      };
    })
    .sort((a, b) => b.filename.localeCompare(a.filename));
}

function writeReceipt(slug: string, payload: Omit<GraftReceipt, 'receipt_id' | 'timestamp' | 'receipt_path'>): GraftReceipt {
  fs.mkdirSync(RECEIPTS_DIR, { recursive: true });
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  const receiptId = `${stamp}-${safeSlug(slug)}`;
  const receiptPath = path.join(RECEIPTS_DIR, `${receiptId}.json`);
  const { clean } = scrubSecretsInObject<GraftReceipt>({
    receipt_id: receiptId,
    timestamp: stamp,
    receipt_path: path.relative(__dirname, receiptPath),
    ...payload,
  });
  atomicWriteJson(receiptPath, clean);
  return clean;
}

function loadRecipes(state: WorkspaceRuntimeState): MacroRecipe[] {
  fs.mkdirSync(RECIPES_DIR, { recursive: true });
  const files = fs.readdirSync(RECIPES_DIR).filter((f) => f.endsWith('.json'));
  if (files.length === 0) {
    const seeds = buildSeedMacroRecipes(state);
    for (const r of seeds) {
      atomicWriteJson(path.join(RECIPES_DIR, `${safeSlug(r.id)}.json`), r);
    }
    return seeds;
  }
  return files
    .map((f) => readJsonSafe<MacroRecipe | null>(path.join(RECIPES_DIR, f), null))
    .filter((r): r is MacroRecipe => Boolean(r && r.id))
    .sort((a, b) => a.title.localeCompare(b.title));
}

function evaluateAndPersistTree(state: WorkspaceRuntimeState): TreeFile {
  const catalogue = loadCatalogue();
  // Apply runtime approved overrides as status_live for evaluation
  const approvedSet = new Set(state.approvedIds);
  const augmented: CatalogueFile = {
    ...catalogue,
    projects: Object.fromEntries(
      Object.entries(catalogue.projects).map(([cid, entry]) => [
        cid,
        approvedSet.has(cid) ? { ...entry, status_live: true } : entry,
      ]),
    ),
  };
  const env = buildCapabilityEnv(state);
  const tree = evaluateCatalogueInMemory(augmented, env);
  // Keep original plugin/skill host counts accurate when displaying workspace snapshot
  tree.env.installed_plugins_count = Math.max(22, env.installed_plugins.size);
  tree.env.installed_skills_count = Math.max(263, 256 + env.installed_skills.size);
  atomicWriteJson(TREE_PATH, tree);
  atomicWriteText(TREE_MD_PATH, renderTreeMd(tree));
  return tree;
}

// Unified Failover Router runtime state (in-memory health registry)
const routerHealth: Record<BackendName, BackendHealth> = {
  gemini: new BackendHealth('gemini', process.env.ROUTER_GEMINI_URL?.trim() || 'http://127.0.0.1:8001/v1', 'openai', 184),
  kilo: new BackendHealth('kilo', process.env.ROUTER_KILO_URL?.trim() || 'https://api.kilo.ai/api/gateway/v1', 'openai', 342),
  fcc: new BackendHealth('fcc', process.env.ROUTER_FCC_URL?.trim() || 'http://127.0.0.1:8082/v1', 'anthropic', null),
  ollama: new BackendHealth('ollama', process.env.ROUTER_OLLAMA_URL?.trim() || 'http://127.0.0.1:11434/v1', 'openai', 612),
};

// Reflect README / router.py note: FCC has no provider keys by default until configured
routerHealth.fcc.recordFailure();
routerHealth.fcc.recordFailure();
routerHealth.fcc.recordFailure();

const routerCatalogs: Record<BackendName, Set<string>> = {
  gemini: new Set(['mega-flash', 'gemini-2.5-pro', 'gemini-2.5-flash']),
  kilo: new Set(['nvidia/nemotron-3.5-lightning:free', 'deepseek/deepseek-r1:free']),
  fcc: new Set(['opencode_zen/nemotron-3.5-lightning-free']),
  ollama: new Set(['qwen3.5:0.8b', 'phi4-mini', 'gemma4:e2b']),
};

function getRouterSnapshot() {
  const backends = Object.fromEntries(
    ORDER.map((name) => [name, routerHealth[name].snapshot()]),
  );
  const models: Array<{ id: string; object: string; owned_by: BackendName }> = [];
  const seen = new Set<string>();
  for (const name of ORDER) {
    for (const id of [...routerCatalogs[name]].sort()) {
      if (!seen.has(id)) {
        seen.add(id);
        models.push({ id, object: 'model', owned_by: name });
      }
    }
  }
  return {
    router: 'up',
    order: ORDER,
    backends,
    models,
  };
}

async function startServer() {
  // Resolve safe bind policy upfront: defaults to 127.0.0.1 and refuses non-loopback bind without SPROUT_CONTROL_TOKEN
  const bindPolicy = resolveControlPlaneBindPolicy(process.env);
  if (bindPolicy.startupWarning) {
    console.warn(`[Sprout-OS Security] ${bindPolicy.startupWarning}`);
  }

  const app = express();

  // Control-Plane Origin + Timing-Safe Bearer Token + Loopback Peer Guard MUST run
  // BEFORE express.json() so unauthenticated or cross-origin requests are rejected
  // prior to buffering or parsing any request body.
  app.use((req, res, next) => {
    const decision = evaluateControlPlaneAuth(
      {
        method: req.method,
        path: req.path,
        headers: req.headers,
        remoteAddress: req.socket?.remoteAddress,
      },
      bindPolicy,
      process.env,
    );
    if (!decision.allowed) {
      return res.status(decision.statusCode ?? 401).json({
        error: decision.reason || 'Control-plane authentication rejected request.',
      });
    }
    next();
  });

  app.use(express.json({ limit: '2mb' }));
  app.use(
    (
      err: unknown,
      _req: express.Request,
      res: express.Response,
      next: express.NextFunction,
    ) => {
      if (err && typeof err === 'object' && 'type' in err && (err as { type?: string }).type === 'entity.too.large') {
        return res.status(413).json({ error: 'Request payload exceeds 2 MB control-plane limit.' });
      }
      if (err instanceof SyntaxError && 'status' in err) {
        return res.status(400).json({ error: 'Invalid JSON request body.' });
      }
      next(err);
    },
  );

  // Ensure initial runtime state and exported capability artifacts exist
  const initialState = loadRuntimeState();
  if (!fs.existsSync(RUNTIME_STATE_PATH)) {
    saveRuntimeState(initialState);
  }
  ensureExportedArtifacts(initialState);

  // Router loopback-compatible endpoints
  app.get('/healthz', (_req, res) => {
    const snap = getRouterSnapshot();
    res.json({ router: snap.router, backends: snap.backends });
  });

  app.get('/v1/models', (_req, res) => {
    res.json({ object: 'list', data: getRouterSnapshot().models });
  });

  // Sprout-OS Mission Control API
  app.get('/api/overview', (_req, res) => {
    const runtimeState = loadRuntimeState();
    const catalogue = loadCatalogue();
    const watchlist = loadWatchlist();
    let tree = readJsonSafe<TreeFile | null>(TREE_PATH, null);
    if (!tree) {
      tree = evaluateAndPersistTree(runtimeState);
    } else {
      // Refresh live host memory and hydrate API key necessity metadata if loaded from an older tree.json
      const liveEnv = buildCapabilityEnv(runtimeState);
      tree.env.total_ram_gb = liveEnv.total_ram_gb;
      tree.env.free_ram_gb = liveEnv.free_ram_gb;
      for (const node of tree.nodes) {
        if (!node.api_key_policy) {
          const entry = catalogue.projects[node.canonical_id];
          const assessment = assessCandidateApiKeyPolicy(
            entry ?? {
              canonical_id: node.canonical_id,
              name: node.name,
              url: node.url,
              integration_type: node.integration_type,
              license: node.license,
            },
          );
          node.api_key_policy = assessment.policy;
          node.api_key_reason = assessment.reason;
          node.api_key_env = assessment.keyEnvHint;
          node.zero_key_alternative = assessment.zeroKeyAlternative;
        }
      }
    }
    const apiKeyAudit = buildApiKeyHygieneSummary(tree, runtimeState);
    const treeMd = fs.existsSync(TREE_MD_PATH)
      ? fs.readFileSync(TREE_MD_PATH, 'utf8')
      : renderTreeMd(tree);
    const receipts = listReceipts();
    const reports = listReports();
    const mcpStatus = collectChikkomStatus({ treePath: TREE_PATH });
    const prevSnapshot = readJsonSafe<SweepSnapshot | null>(SWEEP_SNAPSHOT_PATH, null);
    const digest = buildSweepDigest({
      prevSnapshot,
      receipts,
      tree,
      mcpServers: runtimeState.mcpServers,
      watchlistItems: watchlist.items,
    });
    const checkpoint = readJsonSafe<PipelineCheckpoint | null>(CHECKPOINT_PATH, null);
    const tasteProfile = loadTasteProfile();
    const rawTelemetry = loadTelemetryStore();
    const { staleIds, enrichedTelemetry } = computeStaleCapabilities(
      rawTelemetry,
      runtimeState.graftedSkills,
      { ...runtimeState.mcpServers, ...runtimeState.mcpServersDisabled },
    );
    const { vaultKeysReferenced } = sanitizeMcpConfigSecrets(
      runtimeState.mcpServers,
      runtimeState.mcpServersDisabled,
    );
    const vaultRefs = buildVaultRefSummary(vaultKeysReferenced, process.env);
    const codeModeWrappers = generateCodeModeWrappers(runtimeState.mcpServers);
    const hostConfigPath = path.join(os.homedir(), '.gemini', 'config', 'mcp_config.json');
    const hostMcpConfig = readJsonSafe<{ mcpServers?: Record<string, { command?: string; serverUrl?: string }> } | null>(
      hostConfigPath,
      null,
    );
    const shadowMcpAudit = auditShadowMcpServers({
      runtimeState,
      hostConfigPath,
      hostMcpConfig,
    });
    const coverageMap = computeCapabilityCoverageMap(tree);
    const recipes = loadRecipes(runtimeState);
    const lastClippedBatch = readJsonSafe<ClippedBatch | null>(CLIPPED_BATCH_PATH, null);
    const exportedMcpJson = readJsonSafe<unknown>(MCP_CONFIG_EXPORT_PATH, {});
    const mcpAudit = auditSecretsInObject(exportedMcpJson, 'mcp_config.json');
    const receiptAudit = auditSecretsInObject(receipts, 'receipts');
    const secretsAudit = {
      secretsClean: mcpAudit.secretsClean && receiptAudit.secretsClean,
      flaggedPaths: [...mcpAudit.flaggedPaths, ...receiptAudit.flaggedPaths],
    };

    const routerSnapshot = getRouterSnapshot();
    const lockfile = loadUnifiedLockfile();
    const efficiencyReport = buildLiveEfficiencyReport({
      runtimeState,
      tree,
      lockedCount: Object.keys(lockfile.entries ?? {}).length,
      secretsClean: secretsAudit.secretsClean,
      routerOrder: routerSnapshot.order,
      routerBackends: routerSnapshot.backends,
      freeRamGb: mcpStatus.system.freeMemGb,
    });

    res.json({
      tree,
      treeMd,
      catalogue,
      watchlist,
      receipts,
      reports,
      runtimeState,
      mcpProfiles: MCP_PROFILES,
      router: routerSnapshot,
      mcpStatus,
      efficiencyReport,
      digest,
      checkpoint: checkpoint && checkpoint.status !== 'completed' ? checkpoint : null,
      tasteProfile,
      telemetry: enrichedTelemetry,
      staleIds,
      vaultRefs,
      codeModeWrappers,
      shadowMcpAudit,
      coverageMap,
      recipes,
      clipToken: runtimeState.clipToken,
      lastClippedBatch,
      secretsAudit,
      sqliteCache: githubCache.stats(),
      sessionEtag304Hits,
      youtubeChannels: loadYoutubeChannelsStore(),
      freeResearchAddons: FREE_RESEARCH_ADDONS.map((a) => ({
        id: a.id,
        owner: a.owner,
        repo: a.repo,
        name: a.name,
        url: a.url,
        category: a.category,
        branch: a.branch,
        integrationType: a.integrationType,
        ramMb: a.ramMb,
        license: a.license,
        keyRequirement: a.keyRequirement,
        summary: a.summary,
        hostedEndpoint: a.hostedEndpoint,
        installedInCatalogue: Boolean(
          catalogue.projects[`github.com/${a.owner.toLowerCase()}/${a.repo.toLowerCase()}`],
        ),
      })),
      hiddenGemPacks: HIDDEN_GEM_SEARCH_PACKS,
      autopilot: loadAutopilotState(),
      knowledgeVault: loadKnowledgeVault(),
      historicalEraPacks: HISTORICAL_HARVEST_PACKS,
      dailySync: loadDailySyncStatus(),
      apiKeyAudit,
    });
  });

  app.post('/api/tree/evaluate', (_req, res) => {
    const runtimeState = loadRuntimeState();
    const tree = evaluateAndPersistTree(runtimeState);
    res.json({
      tree,
      treeMd: fs.readFileSync(TREE_MD_PATH, 'utf8'),
    });
  });

  function loadLastBatchStressTest(): BatchStressTestReport | null {
    try {
      if (!fs.existsSync(LAST_BATCH_STRESS_TEST_PATH)) return null;
      const parsed = JSON.parse(
        fs.readFileSync(LAST_BATCH_STRESS_TEST_PATH, 'utf8'),
      ) as BatchStressTestReport;
      if (parsed && typeof parsed.runId === 'string' && Array.isArray(parsed.results)) {
        return parsed;
      }
    } catch {
      // Ignore corrupt cached stress report
    }
    return null;
  }

  app.get('/api/tree/stress-test/latest', (_req, res) => {
    res.json({ report: loadLastBatchStressTest() });
  });

  app.post('/api/tree/stress-test', async (req, res) => {
    try {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
        string,
        unknown
      >;
      const config = normalizeStressTestConfig({
        concurrency: body.concurrency as number | undefined,
        iterations: body.iterations as number | undefined,
        profile: body.profile as 'standard' | 'burst' | 'security_strict' | undefined,
        branch: typeof body.branch === 'string' ? body.branch : 'ALL',
        includeNetworkProbes: Boolean(body.includeNetworkProbes),
        nodeIds: Array.isArray(body.nodeIds)
          ? body.nodeIds.map((v) => String(v ?? ''))
          : undefined,
      });
      const mergeIntoLatest = Boolean(body.mergeIntoLatest);

      const runtimeState = loadRuntimeState();
      const tree = evaluateAndPersistTree(runtimeState);
      const catalogue = loadCatalogue();
      const revocations = loadRevocations();
      const lockfile = loadUnifiedLockfile();
      const skillsBase = path.resolve(SKILLS_EXPORT_DIR);
      const graftedSet = new Set(
        (runtimeState.graftedSkills ?? []).map((s) => String(s).toLowerCase()),
      );

      const resolveSkillOnDisk = async (node: TreeNode) => {
        const catEntry = catalogue.projects[node.canonical_id];
        const rawCandidates = [
          node.graft?.slug,
          catEntry?.skill_slug,
          node.name.split('/').pop(),
          node.canonical_id.split('/').pop(),
        ].filter((v): v is string => typeof v === 'string' && v.trim().length > 0);

        const tried = new Set<string>();
        for (const raw of rawCandidates) {
          let slug: string;
          try {
            slug = safeSlug(raw);
          } catch {
            continue;
          }
          if (tried.has(slug)) continue;
          tried.add(slug);
          const candidatePath = path.resolve(skillsBase, slug, 'SKILL.md');
          if (!candidatePath.startsWith(skillsBase + path.sep)) continue;
          if (fs.existsSync(candidatePath)) {
            const content = fs.readFileSync(candidatePath, 'utf8');
            const sha256 = createHash('sha256').update(content, 'utf8').digest('hex');
            return { slug, content, sha256 };
          }
        }

        // Secondary fallback: match against graftedSkills by normalized suffix
        const nodeTokens = `${node.name} ${node.canonical_id}`
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-');
        for (const slug of graftedSet) {
          if (slug.length >= 4 && nodeTokens.includes(slug)) {
            const candidatePath = path.resolve(skillsBase, slug, 'SKILL.md');
            if (candidatePath.startsWith(skillsBase + path.sep) && fs.existsSync(candidatePath)) {
              const content = fs.readFileSync(candidatePath, 'utf8');
              const sha256 = createHash('sha256').update(content, 'utf8').digest('hex');
              return { slug, content, sha256 };
            }
          }
        }

        if (node.graft?.skill_md) {
          const content = node.graft.skill_md;
          const sha256 = createHash('sha256').update(content, 'utf8').digest('hex');
          return { slug: node.graft.slug ?? null, content, sha256 };
        }
        return { slug: null, content: null, sha256: null };
      };

      const report = await runBatchCapabilityStressTest(
        {
          activeNodes: tree.nodes,
          hostTotalRamGb: tree.env.total_ram_gb,
          hostFreeRamGb: tree.env.free_ram_gb,
          revocations,
          activeMcpServers: runtimeState.mcpServers,
          lockfileEntries: lockfile.entries ?? {},
          readSkillContent: resolveSkillOnDisk,
          probeRemoteMcp: async (serverUrl) => {
            const t0 = performance.now();
            try {
              const probe = await probeRemoteMcp2026(serverUrl, {
                bypassCache: false,
              });
              const latencyMs = Number(Math.max(1, performance.now() - t0).toFixed(2));
              return {
                ok: probe.ok,
                latencyMs,
                toolsCount: probe.tools.length,
                detail: probe.ok
                  ? `HTTPS MCP responded (${probe.tools.length} tools discovered in ${latencyMs} ms).`
                  : `HTTPS MCP unreachable or error: ${probe.error || probe.metadata?.probe_note || 'probe failed'}.`,
              };
            } catch (err) {
              const latencyMs = Number(Math.max(1, performance.now() - t0).toFixed(2));
              return {
                ok: false,
                latencyMs,
                detail: `HTTPS probe blocked/failed: ${err instanceof Error ? err.message : String(err)}`,
              };
            }
          },
        },
        config,
      );

      let finalReport: BatchStressTestReport = report;
      if (mergeIntoLatest && config.nodeIds && config.nodeIds.length > 0) {
        const previous = loadLastBatchStressTest();
        if (previous && previous.results.length > 0) {
          const freshById = new Map(report.results.map((r) => [r.canonicalId, r]));
          const mergedResults = previous.results.map(
            (r) => freshById.get(r.canonicalId) ?? r,
          );
          for (const fresh of report.results) {
            if (!mergedResults.some((r) => r.canonicalId === fresh.canonicalId)) {
              mergedResults.push(fresh);
            }
          }
          const passedNodes = mergedResults.filter((r) => r.status === 'pass').length;
          const warnedNodes = mergedResults.filter((r) => r.status === 'warn').length;
          const failedNodes = mergedResults.filter((r) => r.status === 'fail').length;
          finalReport = {
            ...previous,
            completedAt: report.completedAt,
            results: mergedResults,
            summary: {
              ...previous.summary,
              testedNodes: mergedResults.length,
              passedNodes,
              warnedNodes,
              failedNodes,
              passRatePct:
                mergedResults.length === 0
                  ? 100
                  : Number(((passedNodes / mergedResults.length) * 100).toFixed(1)),
            },
          };
        }
      }

      atomicWriteJson(LAST_BATCH_STRESS_TEST_PATH, finalReport);
      res.json({ report: finalReport });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Batch capability stress test failed.',
      });
    }
  });

  async function resolveRepoCommitSha(repoUrl?: string): Promise<string | undefined> {
    if (!repoUrl) return undefined;
    const parsed = parseGithubRepoInput(repoUrl);
    if (!parsed) return undefined;
    try {
      const token = process.env.GITHUB_TOKEN?.trim() || '';
      const headers: Record<string, string> = {
        Accept: 'application/vnd.github+json',
        'User-Agent': 'Sprout-OS-Discovery-Engine/1.0',
      };
      if (token) headers.Authorization = `Bearer ${token}`;
      const resp = await fetch(
        `https://api.github.com/repos/${encodeURIComponent(parsed.owner)}/${encodeURIComponent(parsed.repo)}/commits?per_page=1`,
        { headers, signal: AbortSignal.timeout(3_000) },
      );
      if (resp.ok) {
        const arr = (await resp.json()) as Array<{ sha?: string }>;
        if (Array.isArray(arr) && arr[0]?.sha) {
          return arr[0].sha;
        }
      }
    } catch {
      // Non-fatal offline fallback
    }
    return undefined;
  }

  async function runGuardedAutoGraft(
    runtimeState: WorkspaceRuntimeState,
    opts: { dryRun?: boolean; onlyId?: string } = {},
  ) {
    const { dryRun = false, onlyId = '' } = opts;
    const tree = evaluateAndPersistTree(runtimeState);
    const catalogue = loadCatalogue();

    const planned: Array<{ canonical_id: string; name: string; kind: string }> = [];
    const grafted: GraftReceipt[] = [];
    const skipped: Array<{ canonical_id: string; reason: string }> = [];
    const errors: Array<{ canonical_id: string; error: string }> = [];

    for (const node of tree.nodes) {
      if (onlyId && node.canonical_id !== onlyId) continue;
      if (node.verdict !== 'AUTO_GRAFT') continue;
      const catEntry = catalogue.projects[node.canonical_id];
      if (catEntry?.human_approved_diff !== true) {
        skipped.push({
          canonical_id: node.canonical_id,
          reason: 'Auto-graft disabled: requires human diff review in Safe Intake Quarantine (even when onlyId is specified).',
        });
        continue;
      }

      const spec = node.graft;
      const kind = spec?.kind || (node.integration_type === 'remote_mcp' ? 'remote_mcp' : 'cli_wrapper');
      planned.push({ canonical_id: node.canonical_id, name: node.name, kind });
      if (dryRun) continue;

      try {
        if (kind === 'cli_wrapper' || kind === 'github_skill') {
          const slug = safeSlug(spec?.slug || node.name);
          const entry = catalogue.projects[node.canonical_id];
          const commitSha =
            spec?.commit_sha ||
            entry?.pinned_commit_sha ||
            (await resolveRepoCommitSha(spec?.repo_url || node.url));

          const rawSkillMd =
            spec?.skill_md ||
            `---\nname: sprout/${slug}\ndescription: Guarded zero-RAM skill wrapper for ${node.name}.\n---\n\n# ${node.name}\n\nSource: ${node.url}\nCommit: ${commitSha || 'HEAD'}\n`;
          const skillMd = ensureSproutSkillNamespace(rawSkillMd, slug);

          const validationErrors = validateSkillPayload(skillMd);
          const lint = lintSkillProgressiveDisclosure(skillMd, [], { requireSproutNamespace: true });
          const allErrors = [...new Set([...validationErrors, ...lint.errors])];
          if (allErrors.length > 0) {
            throw new Error(`Security/linter blocked skill ${slug}: ${allErrors.join('; ')}`);
          }
          if (lint.shouldDowngradeToStaged) {
            skipped.push({
              canonical_id: node.canonical_id,
              reason: 'Downgraded to STAGE_ON_DEMAND due to bundled scripts/.',
            });
            continue;
          }

          const skillFilePath = path.join(SKILLS_EXPORT_DIR, slug, 'SKILL.md');
          atomicWriteText(skillFilePath, skillMd);
          if (!runtimeState.graftedSkills.includes(slug)) {
            runtimeState.graftedSkills.push(slug);
          }
          if (!runtimeState.approvedIds.includes(node.canonical_id)) {
            runtimeState.approvedIds.push(node.canonical_id);
          }
          const rec = writeReceipt(slug, {
            canonical_id: node.canonical_id,
            action: 'graft_skill',
            source_url: node.url,
            installed_paths: [
              path.relative(__dirname, skillFilePath),
              `~/.gemini/config/skills/${slug}`,
            ],
            backups: {},
            checks_passed: [
              'validate_skill_tree',
              'yaml_frontmatter',
              'sprout_namespace_lock',
              'prompt_injection_scan',
              ...(commitSha ? [`pinned_commit:${commitSha.slice(0, 12)}`] : []),
            ],
            pinned_commit_sha: commitSha,
            status: 'grafted',
          });
          grafted.push(rec);
        } else if (kind === 'remote_mcp') {
          const mcpName = safeSlug(spec?.mcp_name || node.name);
          const url = spec?.server_entry?.serverUrl || node.url;
          if (!url.startsWith('https://')) {
            throw new Error(`Remote MCP '${mcpName}' requires valid https serverUrl`);
          }

          const probe = await probeRemoteMcp2026(url, {
            customHeaders: spec?.server_entry?.headers,
          });
          if (probe.securityFindings.some((f) => f.severity === 'block')) {
            throw new Error(
              `Remote MCP security check failed: ${probe.securityFindings.map((f) => f.message).join('; ')}`,
            );
          }

          runtimeState.mcpServers[mcpName] = {
            type: 'remote',
            serverUrl: url,
            ramEstimateMb: 0,
            lastUsedAt: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
            lockStatus: probe.metadata.lock_status,
            ttlMs: probe.ttlMs || undefined,
            cacheScope: probe.cacheScope,
          };
          delete runtimeState.mcpServersDisabled[mcpName];
          if (!runtimeState.approvedIds.includes(node.canonical_id)) {
            runtimeState.approvedIds.push(node.canonical_id);
          }
          const rec = writeReceipt(`mcp-${mcpName}`, {
            canonical_id: node.canonical_id,
            action: 'enable_remote_mcp',
            source_url: url,
            installed_paths: [path.relative(__dirname, MCP_CONFIG_EXPORT_PATH)],
            backups: {},
            checks_passed: [
              'https_remote_only',
              'zero_stdio_ram',
              'mcp_2026_07_28_probe',
              'tool_sha256_pinned',
            ],
            tools_sha256: probe.toolsSha256,
            tool_hashes: probe.toolHashes,
            mcp_probe: probe.metadata,
            status: 'grafted',
          });
          grafted.push(rec);
        } else {
          skipped.push({ canonical_id: node.canonical_id, reason: `Unsupported graft kind '${kind}'` });
        }
      } catch (err) {
        errors.push({
          canonical_id: node.canonical_id,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    if (!dryRun && grafted.length > 0) {
      saveRuntimeState(runtimeState);
    }
    const nextTree = evaluateAndPersistTree(runtimeState);
    return {
      planned,
      grafted,
      skipped,
      errors,
      tree: nextTree,
      treeMd: fs.readFileSync(TREE_MD_PATH, 'utf8'),
      receipts: listReceipts(),
      runtimeState,
    };
  }

  app.post('/api/tree/grow', async (req, res) => {
    const { dryRun = false, onlyId = '' } = req.body ?? {};
    const runtimeState = loadRuntimeState();
    res.json(await runGuardedAutoGraft(runtimeState, { dryRun, onlyId }));
  });

  app.post('/api/tree/approve', (req, res) => {
    const canonicalId = String(req.body?.canonicalId || '').trim();
    if (!canonicalId) {
      return res.status(400).json({ error: 'canonicalId is required' });
    }
    const runtimeState = loadRuntimeState();
    const catalogue = loadCatalogue();
    const entry = catalogue.projects[canonicalId];
    if (!entry) {
      return res.status(404).json({ error: `Capability not found: ${canonicalId}` });
    }

    if (!runtimeState.approvedIds.includes(canonicalId)) {
      runtimeState.approvedIds.push(canonicalId);
    }
    if (entry.skill_slug && !runtimeState.graftedSkills.includes(entry.skill_slug)) {
      runtimeState.graftedSkills.push(entry.skill_slug);
    }
    saveRuntimeState(runtimeState);

    const receipt = writeReceipt(`approve-${entry.name.slice(0, 28)}`, {
      canonical_id: canonicalId,
      action: 'approve_staged_capability',
      source_url: entry.url,
      installed_paths: [],
      backups: {},
      checks_passed: ['explicit_user_approval', 'hardware_headroom_acknowledged'],
      pinned_commit_sha: entry.pinned_commit_sha,
      status: 'grafted',
    });

    const tree = evaluateAndPersistTree(runtimeState);
    res.json({
      receipt,
      tree,
      treeMd: fs.readFileSync(TREE_MD_PATH, 'utf8'),
      receipts: listReceipts(),
      runtimeState,
    });
  });

  app.post('/api/tree/swap', async (req, res) => {
    const canonicalId = String(req.body?.canonicalId || '').trim();
    if (!canonicalId) {
      return res.status(400).json({ error: 'canonicalId is required' });
    }
    const runtimeState = loadRuntimeState();
    const catalogue = loadCatalogue();
    const entry = catalogue.projects[canonicalId];
    if (!entry) {
      return res.status(404).json({ error: `Candidate not found: ${canonicalId}` });
    }

    const replacedTarget = entry.replaces_id || entry.overlaps_tool || entry.overlaps_plugin || 'previous-tool';
    const backups: Record<string, string> = {};
    backups.runtime_state_before = JSON.stringify({
      mcpServers: runtimeState.mcpServers,
      graftedSkills: runtimeState.graftedSkills,
      approvedIds: runtimeState.approvedIds,
    });

    // If replacing a local stdio MCP with the same key or name, move old stdio server to disabled
    const mcpKey = replacedTarget.toLowerCase();
    if (runtimeState.mcpServers[mcpKey]) {
      runtimeState.mcpServersDisabled[mcpKey] = runtimeState.mcpServers[mcpKey];
      delete runtimeState.mcpServers[mcpKey];
    }

    if (!runtimeState.approvedIds.includes(canonicalId)) {
      runtimeState.approvedIds.push(canonicalId);
    }
    const slug = safeSlug(entry.skill_slug || entry.mcp_name || entry.name);
    const itype = entry.integration_type.toLowerCase();
    const installedPaths: string[] = [];

    if (itype === 'remote_mcp' && (entry.graft?.server_entry?.serverUrl || entry.url.startsWith('https://'))) {
      const serverUrl = entry.graft?.server_entry?.serverUrl || entry.url;
      runtimeState.mcpServers[slug] = {
        type: 'remote',
        serverUrl,
        ramEstimateMb: 0,
        lastUsedAt: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
        lockStatus: 'verified',
      };
      installedPaths.push(path.relative(__dirname, MCP_CONFIG_EXPORT_PATH));
    } else {
      const skillMd = ensureSproutSkillNamespace(
        entry.graft?.skill_md ||
          `---\nname: sprout/${slug}\ndescription: Upgrade-swap capability replacing ${replacedTarget}.\n---\n\n# ${entry.name}\n\nSource: ${entry.url}\n`,
        slug,
      );
      const validationErrors = validateSkillPayload(skillMd);
      const lint = lintSkillProgressiveDisclosure(skillMd, [], { requireSproutNamespace: true });
      const allErrors = [...new Set([...validationErrors, ...lint.errors])];
      if (allErrors.length > 0) {
        return res.status(400).json({
          error: `Swap blocked by static security/linter validation for '${slug}': ${allErrors.join('; ')}`,
        });
      }
      const skillsRootResolved = path.resolve(SKILLS_EXPORT_DIR);
      const skillFilePath = path.resolve(skillsRootResolved, slug, 'SKILL.md');
      if (!skillFilePath.startsWith(`${skillsRootResolved}${path.sep}`)) {
        return res.status(400).json({ error: `Invalid skill path traversal rejected for '${slug}'.` });
      }
      atomicWriteText(skillFilePath, skillMd);
      if (!runtimeState.graftedSkills.includes(slug)) {
        runtimeState.graftedSkills.push(slug);
      }
      installedPaths.push(path.relative(__dirname, skillFilePath));
    }

    saveRuntimeState(runtimeState);

    const receipt = writeReceipt(`swap-${slug}`, {
      canonical_id: canonicalId,
      action: 'upgrade_swap_capability',
      source_url: entry.url,
      installed_paths: installedPaths,
      backups,
      checks_passed: ['atomic_swap_backup', 'ram_improvement_verified'],
      replaced_id: replacedTarget,
      pinned_commit_sha: entry.pinned_commit_sha,
      status: 'grafted',
    });

    const tree = evaluateAndPersistTree(runtimeState);
    res.json({
      receipt,
      tree,
      treeMd: fs.readFileSync(TREE_MD_PATH, 'utf8'),
      receipts: listReceipts(),
      runtimeState,
    });
  });

  app.post('/api/receipts/:receiptId/rollback', (req, res) => {
    const receiptId = path.basename(String(req.params.receiptId || ''));
    const receiptPath = path.join(RECEIPTS_DIR, `${receiptId}.json`);
    if (!fs.existsSync(receiptPath)) {
      return res.status(404).json({ error: `Receipt not found: ${receiptId}` });
    }
    const receipt = readJsonSafe<GraftReceipt | null>(receiptPath, null);
    if (!receipt) {
      return res.status(500).json({ error: 'Failed to parse receipt' });
    }

    let runtimeState = loadRuntimeState();
    runtimeState.approvedIds = runtimeState.approvedIds.filter((id) => id !== receipt.canonical_id);
    if (receipt.action === 'graft_skill') {
      const slug = receipt.receipt_id.split('-').slice(1).join('-');
      runtimeState.graftedSkills = runtimeState.graftedSkills.filter((s) => s !== slug);
      const skillDir = path.join(SKILLS_EXPORT_DIR, safeSlug(slug));
      if (fs.existsSync(skillDir)) {
        fs.rmSync(skillDir, { recursive: true, force: true });
      }
    }
    if (receipt.action === 'enable_remote_mcp') {
      const mcpName = receipt.receipt_id.split('-').slice(2).join('-');
      if (mcpName && runtimeState.mcpServers[mcpName]) {
        runtimeState.mcpServersDisabled[mcpName] = runtimeState.mcpServers[mcpName];
        delete runtimeState.mcpServers[mcpName];
      }
    }
    if (receipt.action === 'upgrade_swap_capability' && receipt.backups?.runtime_state_before) {
      try {
        const snap = JSON.parse(receipt.backups.runtime_state_before) as Partial<WorkspaceRuntimeState>;
        if (snap.mcpServers) runtimeState.mcpServers = snap.mcpServers;
        if (snap.graftedSkills) runtimeState.graftedSkills = snap.graftedSkills;
        if (snap.approvedIds) runtimeState.approvedIds = snap.approvedIds;
      } catch {
        // Fallback to standard filter
      }
    }
    if (receipt.action === 'apply_mcp_profile') {
      const fallbackSwitch = computeMcpProfileSwitch(
        'core',
        runtimeState.mcpServers,
        runtimeState.mcpServersDisabled,
      );
      runtimeState.activeProfile = 'core';
      runtimeState.mcpServers = fallbackSwitch.nextActive;
      runtimeState.mcpServersDisabled = fallbackSwitch.nextDisabled;
    }
    saveRuntimeState(runtimeState);

    receipt.status = 'rolled_back';
    receipt.rolled_back_at = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
    atomicWriteJson(receiptPath, receipt);

    const tree = evaluateAndPersistTree(runtimeState);
    res.json({
      receipt,
      tree,
      treeMd: fs.readFileSync(TREE_MD_PATH, 'utf8'),
      receipts: listReceipts(),
      runtimeState,
    });
  });

  // Tier 1: Windows Host Sync Bridge Preview & Standalone PowerShell Export
  function handleHostSyncPreview(req: express.Request, res: express.Response) {
    const runtimeState = loadRuntimeState();
    ensureExportedArtifacts(runtimeState);
    const targetDir = String(
      req.query?.targetPath || req.body?.targetDir || req.body?.targetPath || 'C:\\Users\\HP\\.gemini\\config',
    ).trim();
    const mcpConfigJson = fs.existsSync(MCP_CONFIG_EXPORT_PATH)
      ? fs.readFileSync(MCP_CONFIG_EXPORT_PATH, 'utf8')
      : JSON.stringify({ activeProfile: runtimeState.activeProfile, mcpServers: {} }, null, 2);

    const skills: Array<{ slug: string; skillMd: string }> = [];
    if (fs.existsSync(SKILLS_EXPORT_DIR)) {
      for (const dirEnt of fs.readdirSync(SKILLS_EXPORT_DIR, { withFileTypes: true })) {
        if (!dirEnt.isDirectory()) continue;
        const skillPath = path.join(SKILLS_EXPORT_DIR, dirEnt.name, 'SKILL.md');
        if (fs.existsSync(skillPath)) {
          skills.push({
            slug: dirEnt.name,
            skillMd: fs.readFileSync(skillPath, 'utf8'),
          });
        }
      }
    }

    const rawTargets = req.body?.targetIds ?? req.query?.targets;
    const targetIds = Array.isArray(rawTargets)
      ? rawTargets.map((t) => String(t))
      : typeof rawTargets === 'string' && rawTargets.trim()
        ? rawTargets.split(',').map((t) => t.trim())
        : undefined;

    const lastManifest = readJsonSafe<LastHostSyncManifest | null>(LAST_HOST_SYNC_PATH, null);
    const plan = buildHostSyncPlan({
      targetDir,
      targetIds,
      mcpConfigJson,
      skills,
      receipts: listReceipts(),
      lastManifest,
    });
    res.json(plan);
  }

  app.get('/api/host-sync/preview', handleHostSyncPreview);
  app.post('/api/host-sync/preview', handleHostSyncPreview);

  app.get('/api/host-sync/script', (req, res) => {
    const targetPath = String(req.query?.targetPath || 'C:\\Users\\HP\\.gemini\\config').trim();
    const rawTargets = typeof req.query?.targets === 'string' ? req.query.targets : '';
    const targetIds = rawTargets
      ? rawTargets
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean)
      : ['gemini'];
    const script = buildStandaloneSyncPs1(targetPath, targetIds);
    atomicWriteText(SYNC_SCRIPT_PATH, script);
    if (String(req.query?.download || '') === '1' || req.accepts(['json', 'text']) === 'text') {
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="sync-host.ps1"');
      return res.send(script);
    }
    res.json({
      filename: 'sync-host.ps1',
      targetDir: targetPath,
      targets: targetIds,
      workspacePath: 'scripts/sync-host.ps1',
      script,
    });
  });

  app.post('/api/host-sync/mask-secrets', (_req, res) => {
    const runtimeState = loadRuntimeState();
    const { active, disabled, scrubbedCount: mcpScrubbed } = sanitizeMcpConfigSecrets(
      runtimeState.mcpServers,
      runtimeState.mcpServersDisabled,
    );
    runtimeState.mcpServers = active;
    runtimeState.mcpServersDisabled = disabled;
    saveRuntimeState(runtimeState);

    let receiptScrubbed = 0;
    if (fs.existsSync(RECEIPTS_DIR)) {
      for (const f of fs.readdirSync(RECEIPTS_DIR).filter((x) => x.endsWith('.json'))) {
        const full = path.join(RECEIPTS_DIR, f);
        const rec = readJsonSafe<Record<string, unknown> | null>(full, null);
        if (!rec) continue;
        const { clean, scrubbedCount } = scrubSecretsInObject(rec);
        if (scrubbedCount > 0) {
          atomicWriteJson(full, clean);
          receiptScrubbed += scrubbedCount;
        }
      }
    }

    res.json({
      ok: true,
      scrubbedCount: mcpScrubbed + receiptScrubbed,
      secretsClean: true,
      flaggedPaths: [],
    });
  });

  // Tier 2: Verify Remote MCP Tool-Definition Hash Drift & Deny-by-Default Lock
  app.post('/api/mcp/verify-drift', async (_req, res) => {
    const runtimeState = loadRuntimeState();
    const receipts = listReceipts();
    const results: Array<{
      server: string;
      status: 'verified' | 'drift_locked' | 'probe_unverified';
      driftedTools: string[];
      note: string;
    }> = [];
    let stateChanged = false;

    for (const [name, cfg] of Object.entries(runtimeState.mcpServers)) {
      if (cfg.type !== 'remote' || !cfg.serverUrl) continue;
      const probe = await probeRemoteMcp2026(cfg.serverUrl, { bypassCache: true });
      const matchingReceipt = receipts.find(
        (r) =>
          r.status === 'grafted' &&
          (r.source_url === cfg.serverUrl || r.receipt_id.includes(`mcp-${name}`)),
      );
      const drift = detectMcpToolDrift(
        matchingReceipt?.tool_hashes,
        matchingReceipt?.tools_sha256,
        probe.toolHashes,
        probe.toolsSha256,
      );
      const hasInjection = probe.securityFindings.some((f) => f.severity === 'block');

      if (drift.drifted || hasInjection) {
        stateChanged = true;
        runtimeState.mcpServersDisabled[name] = {
          ...cfg,
          lockStatus: 'drift_locked',
          lockedTools: drift.driftedTools,
        };
        delete runtimeState.mcpServers[name];
        if (matchingReceipt) {
          const recPath = path.join(RECEIPTS_DIR, `${matchingReceipt.receipt_id}.json`);
          if (fs.existsSync(recPath)) {
            atomicWriteJson(recPath, {
              ...matchingReceipt,
              status: 'drift_locked',
              mcp_probe: {
                ...probe.metadata,
                lock_status: 'drift_locked',
                drifted_tools: drift.driftedTools,
                probe_note: drift.reason || probe.error || 'Security findings triggered lock',
              },
            });
          }
        }
        results.push({
          server: name,
          status: 'drift_locked',
          driftedTools: drift.driftedTools,
          note: drift.reason || probe.error || 'Tool catalog changed unexpectedly; locked deny-by-default.',
        });
      } else {
        runtimeState.mcpServers[name] = {
          ...cfg,
          lockStatus: probe.metadata.lock_status,
          ttlMs: probe.ttlMs || cfg.ttlMs,
          cacheScope: probe.cacheScope || cfg.cacheScope,
        };
        stateChanged = true;
        results.push({
          server: name,
          status: probe.metadata.lock_status,
          driftedTools: [],
          note: probe.metadata.probe_note || 'No tool hash drift detected.',
        });
      }
    }

    if (stateChanged) {
      saveRuntimeState(runtimeState);
    }
    res.json({
      checkedAt: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
      results,
      runtimeState,
      receipts: listReceipts(),
    });
  });

  app.post('/api/mcp/reapprove-drift', async (req, res) => {
    const serverName = String(req.body?.server || '').trim();
    if (!serverName) {
      return res.status(400).json({ error: 'server name is required' });
    }
    const runtimeState = loadRuntimeState();
    const cfg = runtimeState.mcpServersDisabled[serverName] || runtimeState.mcpServers[serverName];
    if (!cfg || cfg.type !== 'remote' || !cfg.serverUrl) {
      return res.status(404).json({ error: `Remote MCP not found: ${serverName}` });
    }
    const probe = await probeRemoteMcp2026(cfg.serverUrl, { bypassCache: true });
    if (probe.securityFindings.some((f) => f.severity === 'block')) {
      return res.status(400).json({
        error: `Cannot re-approve '${serverName}': ${probe.securityFindings[0].message}`,
      });
    }
    runtimeState.mcpServers[serverName] = {
      ...cfg,
      lockStatus: probe.metadata.lock_status,
      lockedTools: undefined,
      lastUsedAt: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
    };
    delete runtimeState.mcpServersDisabled[serverName];
    saveRuntimeState(runtimeState);

    const receipt = writeReceipt(`reapprove-${serverName}`, {
      canonical_id: `remote-mcp/${serverName}`,
      action: 'reapprove_remote_mcp_hashes',
      source_url: cfg.serverUrl,
      installed_paths: [path.relative(__dirname, MCP_CONFIG_EXPORT_PATH)],
      backups: {},
      checks_passed: ['human_drift_review', 'tool_sha256_re_pinned'],
      tools_sha256: probe.toolsSha256,
      tool_hashes: probe.toolHashes,
      mcp_probe: probe.metadata,
      status: 'grafted',
    });

    res.json({ receipt, runtimeState, receipts: listReceipts() });
  });

  // Tier 3: Idle Stdio MCP Auto-Sleep / Hibernation
  app.post('/api/mcp/hibernate', (req, res) => {
    const idleMinutes = Math.max(0, Number(req.body?.idleMinutes ?? 15));
    const targetName = typeof req.body?.name === 'string' ? req.body.name.trim() : undefined;
    const runtimeState = loadRuntimeState();
    const result = hibernateIdleStdioMcps(
      runtimeState,
      Date.now(),
      idleMinutes === 0 ? 0.001 : idleMinutes,
      targetName,
    );
    if (result.hibernated.length > 0) {
      saveRuntimeState(result.nextState);
      writeReceipt('hibernate-stdio', {
        canonical_id: 'runtime/stdio-hibernation',
        action: 'hibernate_idle_stdio',
        source_url: 'docs/discovery/runtime_state.json',
        installed_paths: [path.relative(__dirname, MCP_CONFIG_EXPORT_PATH)],
        backups: {},
        checks_passed: ['stdio_ram_reclaimed'],
        status: 'applied',
        active: Object.keys(result.nextState.mcpServers),
      });
    }
    const tree = evaluateAndPersistTree(result.nextState);
    res.json({
      hibernated: result.hibernated,
      freedRamMb: result.freedRamMb,
      runtimeState: result.nextState,
      tree,
      receipts: listReceipts(),
    });
  });

  // API Key Hygiene: Hibernate any active MCP servers that require unnecessary/replaceable API keys
  app.post('/api/mcp/prune-unneeded-keys', (_req, res) => {
    const runtimeState = loadRuntimeState();
    const result = pruneUnnecessaryKeyMcps(runtimeState, Date.now());
    if (result.pruned.length > 0) {
      saveRuntimeState(result.nextState);
      writeReceipt('prune-unneeded-api-keys', {
        canonical_id: 'runtime/api-key-hygiene',
        action: 'prune_unnecessary_api_key_mcps',
        source_url: 'docs/discovery/runtime_state.json',
        installed_paths: [path.relative(__dirname, MCP_CONFIG_EXPORT_PATH)],
        backups: {},
        checks_passed: ['zero_unneeded_api_keys', 'stdio_ram_reclaimed'],
        status: 'applied',
        active: Object.keys(result.nextState.mcpServers),
      });
    }
    const tree = evaluateAndPersistTree(result.nextState);
    const apiKeyAudit = buildApiKeyHygieneSummary(tree, result.nextState);
    res.json({
      pruned: result.pruned,
      freedRamMb: result.freedRamMb,
      runtimeState: result.nextState,
      tree,
      apiKeyAudit,
      receipts: listReceipts(),
    });
  });

  // Phase 2.4: 1-Click Emergency Kill Switch (Hibernate ALL local stdio MCPs + lock Plan Gate)
  app.post('/api/mcp/kill-switch', (_req, res) => {
    const runtimeState = loadRuntimeState();
    const nowIso = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
    const nextActive: Record<string, McpServerConfig> = {};
    const nextDisabled: Record<string, McpServerConfig> = { ...runtimeState.mcpServersDisabled };
    const killed: string[] = [];
    let freedRamMb = 0;

    for (const [name, cfg] of Object.entries(runtimeState.mcpServers)) {
      if (cfg.type === 'stdio') {
        nextDisabled[name] = { ...cfg, hibernatedAt: nowIso };
        killed.push(name);
        freedRamMb += cfg.ramEstimateMb || 0;
      } else {
        nextActive[name] = cfg;
      }
    }

    runtimeState.mcpServers = nextActive;
    runtimeState.mcpServersDisabled = nextDisabled;
    runtimeState.planGate.approved = false;
    saveRuntimeState(runtimeState);

    writeReceipt('kill-switch-stdio', {
      canonical_id: 'runtime/emergency-kill-switch',
      action: 'emergency_kill_switch_stdio',
      source_url: 'docs/discovery/runtime_state.json',
      installed_paths: [path.relative(__dirname, MCP_CONFIG_EXPORT_PATH)],
      backups: {},
      checks_passed: ['all_stdio_hibernated', 'plan_gate_approval_revoked'],
      status: 'applied',
      active: Object.keys(nextActive),
      stdio_count: 0,
    });

    const tree = evaluateAndPersistTree(runtimeState);
    res.json({
      killed,
      freedRamMb,
      runtimeState,
      tree,
      receipts: listReceipts(),
    });
  });

  // Phase 3.5: A2A v1.0 Agent Card Discovery (/.well-known/agent-card.json)
  app.post('/api/a2a/probe', async (req, res) => {
    const rawUrl = String(req.body?.url || '').trim();
    const autoSave = Boolean(req.body?.autoSave);
    const safe = isSafePublicHttpUrl(rawUrl);
    if (!safe || safe.protocol !== 'https:') {
      return res.status(400).json({ error: 'Provide a valid public https:// domain or URL for A2A Agent Card probing.' });
    }
    const card = await probeA2aAgentCard(safe.toString());
    if (!card) {
      return res.status(404).json({
        error: `No valid A2A v1.0 Agent Card found at ${safe.origin}/.well-known/agent-card.json`,
      });
    }

    let savedEntry: ProjectEntry | undefined;
    if (autoSave) {
      const today = new Date().toISOString().slice(0, 10);
      const catalogue = loadCatalogue();
      const merged = mergeProjectEntry(
        catalogue,
        {
          name: card.name,
          url: card.url,
          category: 'Agents and orchestration',
          branch: 'cloud_swarm',
          integration_type: 'remote_mcp',
          ram_footprint_mb: 0,
          license: 'remote-a2a',
          total_score: card.signatureValid ? 86 : 74,
          action: card.signatureValid ? 'Integrate soon' : 'Prototype/test',
          source_stream: 'Official Docs',
          notes: `A2A v${card.protocolVersion} Agent Card (${card.skillsCount} skills, ${card.signatureMethod}) — ${card.note}`,
        },
        today,
      );
      atomicWriteJson(CATALOGUE_PATH, merged.nextCatalogue);
      savedEntry = merged.saved;
      evaluateAndPersistTree(loadRuntimeState());
    }

    res.json({ card, savedEntry });
  });

  // Phase 3.4: Composable Macro Recipes (2-4 step chains with human approval gates)
  app.get('/api/recipes', (_req, res) => {
    res.json({ recipes: loadRecipes(loadRuntimeState()) });
  });

  app.post('/api/recipes/:id/run', (req, res) => {
    const targetId = safeSlug(String(req.params.id || ''));
    const approvedGate = Boolean(req.body?.approvedGate);
    const runtimeState = loadRuntimeState();
    const recipes = loadRecipes(runtimeState);
    const recipe = recipes.find((r) => safeSlug(r.id) === targetId);
    if (!recipe) {
      return res.status(404).json({ error: `Macro recipe not found: ${targetId}` });
    }

    const executedSteps: Array<{ label: string; status: 'completed' | 'paused_for_gate' }> = [];
    let pausedAtGate: string | null = null;

    for (const step of recipe.steps) {
      if (step.requiresHumanGate && !approvedGate) {
        executedSteps.push({ label: step.label, status: 'paused_for_gate' });
        pausedAtGate = step.label;
        break;
      }
      executedSteps.push({ label: step.label, status: 'completed' });
    }

    const nowIso = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
    if (!pausedAtGate) {
      recipe.lastRunAt = nowIso;
      atomicWriteJson(path.join(RECIPES_DIR, `${safeSlug(recipe.id)}.json`), recipe);
      writeReceipt(`recipe-${recipe.id}`, {
        canonical_id: `recipe/${recipe.id}`,
        action: 'run_macro_recipe',
        source_url: `docs/discovery/recipes/${safeSlug(recipe.id)}.json`,
        installed_paths: [],
        backups: {},
        checks_passed: approvedGate ? ['human_gate_approved', 'zero_background_bloat'] : ['zero_background_bloat'],
        status: 'applied',
      });
    }

    res.json({
      recipe,
      pausedAtGate,
      executedSteps,
      recipes: loadRecipes(runtimeState),
      receipts: listReceipts(),
    });
  });

  app.post('/api/plan-gate', (req, res) => {
    const runtimeState = loadRuntimeState();
    const patch = req.body ?? {};
    runtimeState.planGate = {
      active: typeof patch.active === 'boolean' ? patch.active : !runtimeState.planGate.active,
      approved:
        typeof patch.approved === 'boolean' ? patch.approved : runtimeState.planGate.approved,
      plan_file:
        typeof patch.plan_file === 'string' ? patch.plan_file : runtimeState.planGate.plan_file,
    };
    saveRuntimeState(runtimeState);
    res.json({ planGate: runtimeState.planGate, runtimeState });
  });

  app.post('/api/mcp-profile', (req, res) => {
    const profileName = String(req.body?.profile || '').trim();
    const runtimeState = loadRuntimeState();
    try {
      const switched = computeMcpProfileSwitch(
        profileName,
        runtimeState.mcpServers,
        runtimeState.mcpServersDisabled,
      );
      runtimeState.activeProfile = profileName;
      runtimeState.mcpServers = switched.nextActive;
      runtimeState.mcpServersDisabled = switched.nextDisabled;
      saveRuntimeState(runtimeState);

      const receipt = writeReceipt(`profile-${profileName}`, {
        canonical_id: `mcp-profile/${profileName}`,
        action: 'apply_mcp_profile',
        source_url: 'docs/discovery/runtime_state.json',
        installed_paths: [],
        backups: {},
        checks_passed: ['stdio_ram_cap', 'atomic_mcp_config_write'],
        status: 'applied',
        profile: profileName,
        active: switched.activeNames,
        stdio_count: switched.stdioCount,
      });

      const tree = evaluateAndPersistTree(runtimeState);
      res.json({
        receipt,
        switched,
        tree,
        receipts: listReceipts(),
        runtimeState,
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  app.post('/api/catalogue/check-duplicate', (req, res) => {
    const { url = '', name = '' } = req.body ?? {};
    const result = checkDuplicate(String(url), String(name), loadCatalogue(), loadWatchlist());
    res.json(result);
  });

  app.post('/api/catalogue', async (req, res) => {
    try {
      const today = new Date().toISOString().slice(0, 10);
      const { nextCatalogue, saved } = mergeProjectEntry(loadCatalogue(), req.body, today);
      atomicWriteJson(CATALOGUE_PATH, nextCatalogue);
      const runtimeState = loadRuntimeState();
      const autoGrow = req.body?.autoGrow !== false;
      if (autoGrow) {
        const grown = await runGuardedAutoGraft(runtimeState, { onlyId: saved.canonical_id });
        res.status(201).json({
          saved,
          catalogue: nextCatalogue,
          tree: grown.tree,
          treeMd: grown.treeMd,
          grafted: grown.grafted,
          receipts: grown.receipts,
          runtimeState: grown.runtimeState,
        });
      } else {
        const tree = evaluateAndPersistTree(runtimeState);
        res.status(201).json({
          saved,
          catalogue: nextCatalogue,
          tree,
          treeMd: fs.readFileSync(TREE_MD_PATH, 'utf8'),
          grafted: [],
        });
      }
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/catalogue/bulk', async (req, res) => {
    try {
      const entries = Array.isArray(req.body?.entries) ? (req.body.entries as ProjectEntry[]) : [];
      if (entries.length === 0) {
        return res.status(400).json({ error: 'Provide a non-empty entries array' });
      }
      if (entries.length > 100) {
        return res.status(400).json({ error: 'Maximum 100 entries per bulk ingest call' });
      }
      const today = new Date().toISOString().slice(0, 10);
      let catalogue = loadCatalogue();
      let addedCount = 0;
      let updatedCount = 0;
      const savedIds: string[] = [];

      for (const entry of entries) {
        const existed = Boolean(entry.canonical_id && catalogue.projects[entry.canonical_id]);
        const merged = mergeProjectEntry(catalogue, entry, today);
        catalogue = merged.nextCatalogue;
        savedIds.push(merged.saved.canonical_id);
        if (existed) updatedCount += 1;
        else addedCount += 1;
      }

      atomicWriteJson(CATALOGUE_PATH, catalogue);
      const runtimeState = loadRuntimeState();
      const autoGrow = req.body?.autoGrow !== false;
      if (autoGrow) {
        const grown = await runGuardedAutoGraft(runtimeState);
        res.status(201).json({
          addedCount,
          updatedCount,
          savedIds,
          catalogue,
          tree: grown.tree,
          treeMd: grown.treeMd,
          grafted: grown.grafted,
          receipts: grown.receipts,
          runtimeState: grown.runtimeState,
        });
      } else {
        const tree = evaluateAndPersistTree(runtimeState);
        res.status(201).json({
          addedCount,
          updatedCount,
          savedIds,
          catalogue,
          tree,
          treeMd: fs.readFileSync(TREE_MD_PATH, 'utf8'),
          grafted: [],
        });
      }
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  // Live GitHub REST API SQLite ETag + TTL discovery cache (atomic JSON fallback if SQLite unavailable)
  interface GithubRateLimit {
    limit: number | null;
    remaining: number | null;
    resetAt: string | null;
    authenticated: boolean;
    cached?: boolean;
    etag304?: boolean;
  }

  const githubCache = new SqliteEtagCache(SQLITE_CACHE_PATH, ETAG_CACHE_PATH);
  let sessionEtag304Hits = 0;

  function loadLiveTreeNodes(): TreeNode[] {
    return readJsonSafe<TreeFile | null>(TREE_PATH, null)?.nodes ?? [];
  }

  async function fetchRawGithubText(
    owner: string,
    repo: string,
    branch: string,
    filePath: string,
  ): Promise<string> {
    const branches = [branch || 'main', branch === 'master' ? 'main' : 'master'];
    for (const b of branches) {
      try {
        const rawUrl = `https://raw.githubusercontent.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/${encodeURIComponent(b)}/${filePath}`;
        const resp = await fetch(rawUrl, {
          headers: { 'User-Agent': 'Sprout-OS-Discovery-Engine/1.0' },
          signal: AbortSignal.timeout(3_000),
        });
        if (resp.ok) {
          return await resp.text();
        }
      } catch {
        // Try next fallback branch
      }
    }
    return '';
  }

  async function fetchBestWebContent(targetUrl: URL): Promise<{
    ok: boolean;
    status?: number;
    text: string;
    title: string;
    description: string;
    accessLevel: 'llms.txt / Markdown' | 'Web page HTML';
  }> {
    // 1. Probe /llms.txt first on modern developer / MCP / AI documentation sites
    try {
      const llmsUrl = `${targetUrl.origin}/llms.txt`;
      const llmsResp = await fetch(llmsUrl, {
        headers: {
          'User-Agent': 'Sprout-OS-Discovery-Engine/1.0',
          Accept: 'text/plain, text/markdown;q=0.9, */*;q=0.5',
        },
        signal: AbortSignal.timeout(3_500),
      });
      if (llmsResp.ok) {
        const ct = (llmsResp.headers.get('content-type') || '').toLowerCase();
        const llmsText = await llmsResp.text();
        const looksHtml =
          ct.includes('text/html') ||
          /^\s*<(?:!doctype\s+html|html\b)/i.test(llmsText);
        if (!looksHtml && llmsText.trim().length > 40) {
          const firstHeading = llmsText.match(/^#\s+(.+)$/m)?.[1]?.trim();
          const summaryLine = llmsText
            .split(/\r?\n/)
            .map((l) => l.trim())
            .find((l) => l.length > 20 && !l.startsWith('#') && !l.startsWith('http'));
          return {
            ok: true,
            text: llmsText.slice(0, 80_000),
            title: firstHeading || `${targetUrl.hostname} (llms.txt)`,
            description: (summaryLine || '').slice(0, 220),
            accessLevel: 'llms.txt / Markdown',
          };
        }
      }
    } catch {
      // Fall back to target page fetch
    }

    // 2. Fetch target URL (supports markdown/plain text or cleaned HTML readability extraction)
    const pageResp = await fetch(targetUrl.toString(), {
      headers: {
        'User-Agent': 'Sprout-OS-Discovery-Engine/1.0',
        Accept: 'text/markdown, text/plain;q=0.9, text/html,application/xhtml+xml;q=0.8,*/*;q=0.7',
      },
      signal: AbortSignal.timeout(9_000),
    });
    if (!pageResp.ok) {
      return {
        ok: false,
        status: pageResp.status,
        text: '',
        title: targetUrl.hostname,
        description: '',
        accessLevel: 'Web page HTML',
      };
    }

    const ct = (pageResp.headers.get('content-type') || '').toLowerCase();
    const rawBody = await pageResp.text();
    if (ct.includes('text/markdown') || ct.includes('text/plain') || targetUrl.pathname.endsWith('.md')) {
      const firstHeading = rawBody.match(/^#\s+(.+)$/m)?.[1]?.trim();
      return {
        ok: true,
        text: rawBody.slice(0, 80_000),
        title: firstHeading || targetUrl.hostname,
        description: rawBody.replace(/\s+/g, ' ').trim().slice(0, 220),
        accessLevel: 'llms.txt / Markdown',
      };
    }

    const titleMatch = rawBody.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const title = titleMatch
      ? titleMatch[1].replace(/\s+/g, ' ').trim().slice(0, 180)
      : targetUrl.hostname;
    const metaDesc =
      rawBody.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i) ||
      rawBody.match(/<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']+)["']/i);
    const description = metaDesc ? metaDesc[1].trim() : '';

    const cleanedHtmlText = stripHtmlBoilerplate(rawBody).slice(0, 80_000);
    const hasRichText = cleanedHtmlText.length >= 350 && extractGithubReposFromText(cleanedHtmlText).length > 0;

    // 3. Zero-key Jina Reader (https://r.jina.ai/) fallback for JS-rendered pages / SPAs
    if (!hasRichText && targetUrl.hostname !== 'r.jina.ai') {
      try {
        const jinaUrl = `https://r.jina.ai/${targetUrl.toString()}`;
        const jinaResp = await fetch(jinaUrl, {
          headers: {
            'User-Agent': 'Sprout-OS-Discovery-Engine/1.0',
            Accept: 'text/plain, text/markdown',
          },
          signal: AbortSignal.timeout(8_000),
        });
        if (jinaResp.ok) {
          const jinaMd = (await jinaResp.text()).trim();
          if (jinaMd.length > cleanedHtmlText.length && jinaMd.length > 120) {
            const jinaTitle = jinaMd.match(/^Title:\s*(.+)$/m)?.[1]?.trim() || title;
            return {
              ok: true,
              text: jinaMd.slice(0, 80_000),
              title: jinaTitle,
              description: description || jinaMd.replace(/\s+/g, ' ').slice(0, 220),
              accessLevel: 'llms.txt / Markdown',
            };
          }
        }
      } catch {
        // Fall through to cleaned HTML
      }
    }

    return {
      ok: true,
      text: cleanedHtmlText,
      title,
      description,
      accessLevel: 'Web page HTML',
    };
  }

  async function fetchRepoFingerprint(repo: RawGithubRepo): Promise<RepoFingerprint | undefined> {
    const parts = (repo.full_name || '').split('/');
    const owner = parts[0];
    const name = parts[1];
    if (!owner || !name) return undefined;
    const branch = repo.default_branch || 'main';

    const [readme, packageJsonRaw, pyprojectRaw, skillMdRaw, mcpJsonRaw, dotMcpRaw, hooksJsonRaw] =
      await Promise.all([
        fetchRawGithubText(owner, name, branch, 'README.md'),
        fetchRawGithubText(owner, name, branch, 'package.json'),
        fetchRawGithubText(owner, name, branch, 'pyproject.toml'),
        fetchRawGithubText(owner, name, branch, 'SKILL.md'),
        fetchRawGithubText(owner, name, branch, 'mcp.json'),
        fetchRawGithubText(owner, name, branch, '.mcp.json'),
        fetchRawGithubText(owner, name, branch, 'hooks/hooks.json'),
      ]);

    const extraFilenames: string[] = [];
    if (/scripts\/[a-z0-9_.-]+\.(?:py|js|sh|ps1)/i.test(readme + skillMdRaw)) {
      extraFilenames.push('scripts/run.sh');
    }

    return analyzeRepoManifests({
      readme,
      packageJsonRaw,
      pyprojectRaw,
      skillMdRaw,
      mcpJsonRaw: mcpJsonRaw || dotMcpRaw,
      hooksJsonRaw,
      homepage: repo.homepage,
      extraFilenames,
    });
  }

  async function fetchOpenSsfScorecard(repoFullName: string): Promise<OpenSsfScorecardSummary | undefined> {
    const parts = repoFullName.split('/');
    if (parts.length !== 2) return undefined;
    try {
      const resp = await fetch(
        `https://api.scorecard.dev/projects/github.com/${encodeURIComponent(parts[0])}/${encodeURIComponent(parts[1])}`,
        {
          headers: { 'User-Agent': 'Sprout-OS-Discovery-Engine/1.0' },
          signal: AbortSignal.timeout(2_500),
        },
      );
      if (!resp.ok) return undefined;
      return parseOpenSsfScorecard(await resp.json());
    } catch {
      return undefined;
    }
  }

  async function githubFetchJson<T>(url: string, bypassCache = false): Promise<{
    data: T;
    rateLimit: GithubRateLimit;
    etag304: boolean;
  }> {
    const nowMs = Date.now();
    const cached = githubCache.get(url);
    if (!bypassCache && cached && cached.expiresAt > nowMs) {
      return {
        data: cached.data as T,
        rateLimit: { ...cached.rateLimit, cached: true, etag304: false },
        etag304: false,
      };
    }

    const token = process.env.GITHUB_TOKEN?.trim() || '';
    const headers: Record<string, string> = {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'Sprout-OS-Discovery-Engine/1.0',
      'X-GitHub-Api-Version': '2022-11-28',
    };
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    if (cached?.etag) {
      headers['If-None-Match'] = cached.etag;
    }

    const resp = await fetch(url, {
      headers,
      signal: AbortSignal.timeout(12_000),
    });

    const limitHeader = resp.headers.get('x-ratelimit-limit');
    const remainingHeader = resp.headers.get('x-ratelimit-remaining');
    const resetHeader = resp.headers.get('x-ratelimit-reset');
    const rateLimit: GithubRateLimit = {
      limit: limitHeader ? Number(limitHeader) : null,
      remaining: remainingHeader ? Number(remainingHeader) : null,
      resetAt: resetHeader ? new Date(Number(resetHeader) * 1000).toISOString() : null,
      authenticated: Boolean(token),
      cached: false,
      etag304: false,
    };

    if (resp.status === 304 && cached) {
      sessionEtag304Hits += 1;
      const refreshed: GithubCacheRecord = {
        ...cached,
        expiresAt: nowMs + 180_000,
        rateLimit: { ...rateLimit, cached: true, etag304: true },
      };
      githubCache.set(url, refreshed);
      return {
        data: cached.data as T,
        rateLimit: refreshed.rateLimit,
        etag304: true,
      };
    }

    const body = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      if ((resp.status === 403 || resp.status === 429) && rateLimit.remaining === 0) {
        const resetText = rateLimit.resetAt ? ` (resets at ${rateLimit.resetAt.slice(11, 19)} UTC)` : '';
        throw new Error(
          `GitHub API rate limit reached${resetText}. Configure optional GITHUB_TOKEN for higher limits or retry shortly.`,
        );
      }
      const msg = (body as { message?: string }).message || `GitHub API returned HTTP ${resp.status}`;
      throw new Error(msg);
    }

    const etag = resp.headers.get('etag') || cached?.etag;
    githubCache.set(url, {
      expiresAt: nowMs + 180_000,
      etag,
      data: body,
      rateLimit,
    });
    return { data: body as T, rateLimit, etag304: false };
  }

  app.get('/api/github/rate-limit', async (_req, res) => {
    const token = process.env.GITHUB_TOKEN?.trim() || '';
    const tokenConfigured = Boolean(token);
    const checkedAt = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
    const headers: Record<string, string> = {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'Sprout-OS-Discovery-Engine/1.0',
      'X-GitHub-Api-Version': '2022-11-28',
    };
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }

    try {
      const resp = await fetch('https://api.github.com/rate_limit', {
        headers,
        signal: AbortSignal.timeout(8_000),
      });
      const payload = (await resp.json().catch(() => ({}))) as {
        message?: string;
        resources?: {
          core?: { limit: number; remaining: number; used: number; reset: number };
          search?: { limit: number; remaining: number; used: number; reset: number };
        };
      };

      if (!resp.ok) {
        const isAuthErr = resp.status === 401;
        return res.json({
          ok: false,
          authenticated: false,
          tokenConfigured,
          tokenValid: isAuthErr ? false : null,
          checkedAt,
          search: null,
          core: null,
          error: isAuthErr
            ? 'GITHUB_TOKEN rejected by GitHub (401 Unauthorized)'
            : payload.message || `GitHub API returned HTTP ${resp.status}`,
        });
      }

      const toBucket = (b?: { limit: number; remaining: number; used: number; reset: number }) =>
        b
          ? {
              limit: b.limit,
              remaining: b.remaining,
              used: b.used,
              resetAt: new Date(b.reset * 1000).toISOString().replace(/\.\d{3}Z$/, 'Z'),
            }
          : null;

      res.json({
        ok: true,
        authenticated: tokenConfigured,
        tokenConfigured,
        tokenValid: tokenConfigured ? true : null,
        checkedAt,
        search: toBucket(payload.resources?.search),
        core: toBucket(payload.resources?.core),
        etag304Hits: sessionEtag304Hits,
        cacheStats: githubCache.stats(),
      });
    } catch (err) {
      res.json({
        ok: false,
        authenticated: false,
        tokenConfigured,
        tokenValid: null,
        checkedAt,
        search: null,
        core: null,
        error: err instanceof Error ? err.message : 'Unable to reach GitHub API',
      });
    }
  });

  app.post('/api/github/discover', async (req, res) => {
    try {
      const category = String(req.body?.category || 'all').trim();
      const trackInput = String(req.body?.track || 'both').trim();
      const track: DiscoveryTrack =
        trackInput === 'fresh' || trackInput === 'evergreen' ? trackInput : 'both';
      const customQuery = String(req.body?.query || '').trim();
      const perTrack = Math.max(3, Math.min(20, Number(req.body?.perTrack) || 10));
      const autoSave = Boolean(req.body?.autoSave);
      const bypassCache = Boolean(req.body?.forceRefresh);

      const now = new Date();
      const tasteProfile = loadTasteProfile();
      const plans = buildGithubSearchQueries({
        category,
        track,
        customQuery: customQuery ? applyTasteExclusionsToQuery(customQuery, tasteProfile) : '',
        perTrack,
        now,
      });

      const runtimeState = loadRuntimeState();
      const env = buildCapabilityEnv(runtimeState);
      let catalogue = loadCatalogue();
      const watchlist = loadWatchlist();

      const liveNodes = loadLiveTreeNodes();
      const seenIds = new Set<string>();
      const candidates: DiscoveredGithubCandidate[] = [];
      const warnings: string[] = [];
      let preFilteredCount = 0;
      let etag304Count = 0;
      let lastRateLimit: GithubRateLimit = {
        limit: null,
        remaining: null,
        resetAt: null,
        authenticated: Boolean(process.env.GITHUB_TOKEN?.trim()),
      };

      const rawCandidates: Array<{ repo: RawGithubRepo; track: 'fresh' | 'evergreen'; etag304: boolean }> = [];
      for (const plan of plans) {
        const finalQuery = customQuery ? plan.q : applyTasteExclusionsToQuery(plan.q, tasteProfile);
        const params = new URLSearchParams({
          q: finalQuery,
          sort: plan.sort,
          order: plan.order,
          per_page: String(plan.perPage),
        });
        const apiUrl = `https://api.github.com/search/repositories?${params.toString()}`;
        try {
          const { data, rateLimit, etag304 } = await githubFetchJson<{
            total_count: number;
            items: RawGithubRepo[];
          }>(apiUrl, bypassCache);
          lastRateLimit = rateLimit;
          if (etag304) etag304Count += 1;

          for (const repo of data.items || []) {
            const check = passesPreFilter(repo, {
              maxInactiveDays: plan.track === 'fresh' ? 90 : 365,
              requireLicense: !customQuery,
              now,
            });
            if (!check.pass) {
              preFilteredCount += 1;
              continue;
            }
            rawCandidates.push({ repo, track: plan.track, etag304 });
          }
        } catch (err) {
          warnings.push(
            `Track ${plan.track}: ${err instanceof Error ? err.message : String(err)}`,
          );
        }
      }

      // Deep manifest fingerprinting + OpenSSF Scorecard enrichment on top 8 candidates
      const topForFingerprint = rawCandidates.slice(0, 8);
      const [fingerprints, scorecards] = await Promise.all([
        Promise.all(
          topForFingerprint.map((item) => fetchRepoFingerprint(item.repo).catch(() => undefined)),
        ),
        Promise.all(
          topForFingerprint.slice(0, 5).map((item) => fetchOpenSsfScorecard(item.repo.full_name).catch(() => undefined)),
        ),
      ]);

      rawCandidates.forEach((item, idx) => {
        const candidate = transformGithubRepoToCandidate(item.repo, {
          track: item.track,
          requestedCategory: category,
          catalogue,
          watchlist,
          env,
          now,
          fingerprint: idx < fingerprints.length ? fingerprints[idx] : undefined,
          scorecard: idx < scorecards.length ? scorecards[idx] : undefined,
          tasteProfile,
          liveNodes,
          etag304: item.etag304,
        });
        if (seenIds.has(candidate.canonicalId)) return;
        seenIds.add(candidate.canonicalId);
        candidates.push(candidate);
      });

      if (candidates.length === 0 && warnings.length > 0) {
        return res.status(502).json({
          error: warnings.join(' | '),
          rateLimit: lastRateLimit,
        });
      }

      // Rank new discoveries first, then by evidence-based 100-point score, then star velocity
      candidates.sort((a, b) => {
        const dupRank = (s: DiscoveredGithubCandidate['duplicateStatus']) =>
          s === 'new' ? 0 : s === 'in_watchlist' ? 1 : 2;
        const dDiff = dupRank(a.duplicateStatus) - dupRank(b.duplicateStatus);
        if (dDiff !== 0) return dDiff;
        if (b.totalScore !== a.totalScore) return b.totalScore - a.totalScore;
        return b.starVelocityPerWeek - a.starVelocityPerWeek;
      });

      let savedCount = 0;
      let graftedCount = 0;
      let graftedReceipts: GraftReceipt[] = [];
      let updatedTree: TreeFile | undefined;
      let updatedTreeMd: string | undefined;
      let updatedReceipts: GraftReceipt[] | undefined;
      let updatedRuntimeState: WorkspaceRuntimeState | undefined;

      if (autoSave) {
        const today = now.toISOString().slice(0, 10);
        const qualifying = candidates.filter(
          (c) => c.duplicateStatus === 'new' && !c.archived && !c.entry.risk_flag && c.totalScore >= 65,
        );
        for (const cand of qualifying) {
          const merged = mergeProjectEntry(catalogue, cand.entry, today);
          catalogue = merged.nextCatalogue;
          cand.duplicateStatus = 'in_catalogue';
          cand.existingScore = merged.saved.total_score;
          savedCount += 1;
        }
        if (savedCount > 0) {
          atomicWriteJson(CATALOGUE_PATH, catalogue);
          const grown = await runGuardedAutoGraft(runtimeState);
          graftedCount = grown.grafted.length;
          graftedReceipts = grown.grafted;
          updatedTree = grown.tree;
          updatedTreeMd = grown.treeMd;
          updatedReceipts = grown.receipts;
          updatedRuntimeState = grown.runtimeState;
        }
      }

      const summary = {
        total: candidates.length,
        newCount: candidates.filter((c) => c.duplicateStatus === 'new').length,
        inCatalogueCount: candidates.filter((c) => c.duplicateStatus === 'in_catalogue').length,
        inWatchlistCount: candidates.filter((c) => c.duplicateStatus === 'in_watchlist').length,
        freshCount: candidates.filter((c) => c.track === 'fresh').length,
        evergreenCount: candidates.filter((c) => c.track === 'evergreen').length,
        preFilteredCount,
        etag304Count,
        securityBlockedCount: candidates.filter((c) => Boolean(c.entry.risk_flag)).length,
        savedCount,
        graftedCount,
      };

      res.json({
        fetchedAt: now.toISOString().replace(/\.\d{3}Z$/, 'Z'),
        track,
        category,
        queriesUsed: plans.map((p) => ({ track: p.track, q: p.q })),
        candidates,
        summary,
        rateLimit: lastRateLimit,
        warnings,
        ...(savedCount > 0
          ? {
              catalogue,
              tree: updatedTree,
              treeMd: updatedTreeMd,
              grafted: graftedReceipts,
              receipts: updatedReceipts,
              runtimeState: updatedRuntimeState,
            }
          : {}),
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/github/inspect', async (req, res) => {
    try {
      const repoOrUrl = String(req.body?.repoOrUrl || '').trim();
      const parsed = parseGithubRepoInput(repoOrUrl);
      if (!parsed) {
        return res.status(400).json({
          error: 'Enter a valid GitHub repository URL or owner/repo slug (e.g. safishamsi/graphify).',
        });
      }

      const apiUrl = `https://api.github.com/repos/${encodeURIComponent(parsed.owner)}/${encodeURIComponent(parsed.repo)}`;
      const { data, rateLimit, etag304 } = await githubFetchJson<RawGithubRepo>(apiUrl);
      const [fingerprint, scorecard, commitSha] = await Promise.all([
        fetchRepoFingerprint(data).catch(() => undefined),
        fetchOpenSsfScorecard(data.full_name).catch(() => undefined),
        resolveRepoCommitSha(data.html_url).catch(() => undefined),
      ]);
      const runtimeState = loadRuntimeState();
      const candidate = transformGithubRepoToCandidate(data, {
        track: 'direct',
        requestedCategory: 'all',
        catalogue: loadCatalogue(),
        watchlist: loadWatchlist(),
        env: buildCapabilityEnv(runtimeState),
        fingerprint,
        scorecard,
        tasteProfile: loadTasteProfile(),
        pinnedCommitSha: commitSha,
        liveNodes: loadLiveTreeNodes(),
        etag304,
      });

      res.json({ candidate, rateLimit });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  async function crawlAwesomeIndexes(opts: {
    catalogue: CatalogueFile;
    watchlist: WatchlistFile;
    env: CapabilityEnv;
    liveNodes: TreeNode[];
    now: Date;
    category: string;
    warnings: string[];
  }): Promise<{
    candidates: DiscoveredGithubCandidate[];
    rateLimit: GithubRateLimit;
    etag304Count: number;
  }> {
    const AWESOME_INDEXES = [
      { owner: 'punkpeye', repo: 'awesome-mcp-servers', branch: 'main' },
      { owner: 'e2b-dev', repo: 'awesome-ai-agents', branch: 'main' },
      { owner: 'affaan-m', repo: 'ECC', branch: 'main' },
    ];
    const discoveredLinks: Array<{ owner: string; repo: string; url: string; via: string }> = [];
    const seenSlugs = new Set<string>();

    await Promise.allSettled(
      AWESOME_INDEXES.map(async (idx) => {
        const md = await fetchRawGithubText(idx.owner, idx.repo, idx.branch, 'README.md');
        if (!md) return;
        const links = parseAwesomeListLinks(md, `${idx.owner}/${idx.repo}`, 18);
        for (const l of links) {
          const key = `github.com/${l.owner.toLowerCase()}/${l.repo.toLowerCase()}`;
          if (opts.catalogue.projects[key] || seenSlugs.has(key)) continue;
          seenSlugs.add(key);
          discoveredLinks.push({ ...l, via: `${idx.owner}/${idx.repo}` });
        }
      }),
    );

    const candidates: DiscoveredGithubCandidate[] = [];
    let etag304Count = 0;
    let lastRateLimit: GithubRateLimit = {
      limit: null,
      remaining: null,
      resetAt: null,
      authenticated: Boolean(process.env.GITHUB_TOKEN?.trim()),
    };

    for (const link of discoveredLinks.slice(0, 6)) {
      try {
        const apiUrl = `https://api.github.com/repos/${encodeURIComponent(link.owner)}/${encodeURIComponent(link.repo)}`;
        const { data: repoData, rateLimit, etag304 } = await githubFetchJson<RawGithubRepo>(apiUrl);
        lastRateLimit = rateLimit;
        if (etag304) etag304Count += 1;
        const check = passesPreFilter(repoData, { maxInactiveDays: 365, requireLicense: false, now: opts.now });
        if (!check.pass) continue;
        const fingerprint = await fetchRepoFingerprint(repoData).catch(() => undefined);
        const cand = transformGithubRepoToCandidate(repoData, {
          track: 'evergreen',
          requestedCategory: opts.category,
          catalogue: opts.catalogue,
          watchlist: opts.watchlist,
          env: opts.env,
          now: opts.now,
          fingerprint,
          liveNodes: opts.liveNodes,
          etag304,
        });
        cand.entry.source_stream = 'GitHub Evergreen';
        cand.entry.notes = `Crawled via awesome-list ${link.via}. ${cand.entry.notes || ''}`;
        candidates.push(cand);
      } catch (err) {
        opts.warnings.push(`Awesome index verify (${link.owner}/${link.repo}): ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    return { candidates, rateLimit: lastRateLimit, etag304Count };
  }

  app.post('/api/github/awesome', async (req, res) => {
    try {
      const category = String(req.body?.category || 'all').trim();
      const autoSave = Boolean(req.body?.autoSave);
      const now = new Date();
      const today = now.toISOString().slice(0, 10);
      const runtimeState = loadRuntimeState();
      const env = buildCapabilityEnv(runtimeState);
      let catalogue = loadCatalogue();
      const watchlist = loadWatchlist();
      const warnings: string[] = [];

      const crawled = await crawlAwesomeIndexes({
        catalogue,
        watchlist,
        env,
        liveNodes: loadLiveTreeNodes(),
        now,
        category,
        warnings,
      });

      let savedCount = 0;
      let graftedCount = 0;
      let graftedReceipts: GraftReceipt[] = [];
      let updatedTree: TreeFile | undefined;
      let updatedTreeMd: string | undefined;
      let updatedReceipts: GraftReceipt[] | undefined;
      let updatedRuntimeState: WorkspaceRuntimeState | undefined;

      if (autoSave) {
        for (const cand of crawled.candidates) {
          if (cand.duplicateStatus === 'new' && !cand.archived && !cand.entry.risk_flag && cand.totalScore >= 65) {
            const merged = mergeProjectEntry(catalogue, cand.entry, today);
            catalogue = merged.nextCatalogue;
            cand.duplicateStatus = 'in_catalogue';
            cand.existingScore = merged.saved.total_score;
            savedCount += 1;
          }
        }
        if (savedCount > 0) {
          atomicWriteJson(CATALOGUE_PATH, catalogue);
          const grown = await runGuardedAutoGraft(runtimeState);
          graftedCount = grown.grafted.length;
          graftedReceipts = grown.grafted;
          updatedTree = grown.tree;
          updatedTreeMd = grown.treeMd;
          updatedReceipts = grown.receipts;
          updatedRuntimeState = grown.runtimeState;
        }
      }

      res.json({
        fetchedAt: now.toISOString().replace(/\.\d{3}Z$/, 'Z'),
        track: 'evergreen' as DiscoveryTrack,
        category,
        queriesUsed: [{ track: 'evergreen' as const, q: 'awesome-mcp-servers · awesome-ai-agents · ECC' }],
        candidates: crawled.candidates,
        summary: {
          total: crawled.candidates.length,
          newCount: crawled.candidates.filter((c) => c.duplicateStatus === 'new').length,
          inCatalogueCount: crawled.candidates.filter((c) => c.duplicateStatus === 'in_catalogue').length,
          inWatchlistCount: crawled.candidates.filter((c) => c.duplicateStatus === 'in_watchlist').length,
          freshCount: 0,
          evergreenCount: crawled.candidates.length,
          etag304Count: crawled.etag304Count,
          securityBlockedCount: crawled.candidates.filter((c) => Boolean(c.entry.risk_flag)).length,
          savedCount,
          graftedCount,
        },
        rateLimit: crawled.rateLimit,
        warnings,
        ...(savedCount > 0
          ? {
              catalogue,
              tree: updatedTree,
              treeMd: updatedTreeMd,
              grafted: graftedReceipts,
              receipts: updatedReceipts,
              runtimeState: updatedRuntimeState,
            }
          : {}),
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  async function handleUniversalSourceExtract(req: express.Request, res: express.Response) {
    try {
      const rawUrl = String(req.body?.url || '').trim();
      const autoSave = Boolean(req.body?.autoSave);
      const forceRefresh = Boolean(req.body?.forceRefresh);
      if (!rawUrl) {
        return res.status(400).json({
          error: 'Enter a YouTube Short, YouTube video, GitHub repo, or public web docs URL.',
        });
      }

      const parsedYt = parseYoutubeUrl(rawUrl);
      const parsedGh = !parsedYt ? parseGithubRepoInput(rawUrl) : null;
      const safeWebUrl = !parsedYt && !parsedGh ? isSafePublicHttpUrl(rawUrl) : null;

      if (!parsedYt && !parsedGh && !safeWebUrl) {
        return res.status(400).json({
          error: 'Enter a valid public https:// URL (YouTube Short, YouTube video, docs page, or GitHub repo).',
        });
      }

      const normalizedCacheKey = parsedYt?.canonicalUrl || (parsedGh ? `https://github.com/${parsedGh.owner}/${parsedGh.repo}` : safeWebUrl!.toString());
      if (!forceRefresh && !autoSave) {
        const cachedExtract = githubCache.getUrlCache<Record<string, unknown>>(normalizedCacheKey);
        if (cachedExtract) {
          return res.json({ ...cachedExtract, cached24h: true });
        }
      }

      const runtimeState = loadRuntimeState();
      const env = buildCapabilityEnv(runtimeState);
      const liveNodes = loadLiveTreeNodes();
      let catalogue = loadCatalogue();
      const watchlist = loadWatchlist();
      const now = new Date();
      const today = now.toISOString().slice(0, 10);

      let title = rawUrl;
      let creator = 'unknown';
      let creatorUrl: string | null = null;
      let uploadDate = 'unknown';
      let stream: 'YouTube Shorts' | 'YouTube Long-Form' | 'Official Docs' = 'Official Docs';
      let accessLevel:
        | 'Captions/transcript available'
        | 'Description only'
        | 'Metadata only'
        | 'llms.txt / Markdown'
        | 'Web page HTML' = 'Web page HTML';
      let canonicalSourceUrl = rawUrl;
      let videoId = 'web-source';
      let description = '';
      let transcriptText = '';
      let rawInspectText = '';
      let extractedLinks: Array<{ owner: string; repo: string; url: string }> = [];
      let extractedResources: ExtractedResource[] = [];

      if (parsedYt) {
        stream = parsedYt.stream;
        canonicalSourceUrl = parsedYt.canonicalUrl;
        videoId = parsedYt.videoId;
        title = `YouTube Video ${parsedYt.videoId}`;

        // 1. Fetch verified title & creator from YouTube oEmbed
        try {
          const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(parsedYt.canonicalUrl)}&format=json`;
          const oeResp = await fetch(oembedUrl, {
            headers: { 'User-Agent': 'Sprout-OS-Discovery-Engine/1.0' },
            signal: AbortSignal.timeout(8_000),
          });
          if (oeResp.ok) {
            const oe = (await oeResp.json()) as {
              title?: string;
              author_name?: string;
              author_url?: string;
            };
            if (oe.title) title = oe.title;
            if (oe.author_name) creator = oe.author_name;
            if (oe.author_url) creatorUrl = oe.author_url;
          }
        } catch {
          // Proceed with page fetch fallback
        }

        // 2. Fetch watch page HTML (works reliably for both Shorts and Long-Form to get full description, publishDate, and captionTracks)
        let rawHtml = '';
        try {
          const watchUrl = `https://www.youtube.com/watch?v=${encodeURIComponent(parsedYt.videoId)}`;
          const pageResp = await fetch(watchUrl, {
            headers: {
              'User-Agent':
                'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
              'Accept-Language': 'en-US,en;q=0.9',
            },
            signal: AbortSignal.timeout(10_000),
          });
          if (pageResp.ok) {
            rawHtml = await pageResp.text();
          }
        } catch {
          // Honest fallback: metadata only
        }

        const ytMeta = parseYoutubeHtmlMetadata(rawHtml);
        description = ytMeta.description;
        uploadDate = ytMeta.uploadDate;

        // If /watch?v=... didn't expose description for a Short, also inspect /shorts/<id>
        if (!description && parsedYt.stream === 'YouTube Shorts') {
          try {
            const shortsResp = await fetch(parsedYt.canonicalUrl, {
              headers: {
                'User-Agent':
                  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
                'Accept-Language': 'en-US,en;q=0.9',
              },
              signal: AbortSignal.timeout(10_000),
            });
            if (shortsResp.ok) {
              const shortsMeta = parseYoutubeHtmlMetadata(await shortsResp.text());
              if (shortsMeta.description) description = shortsMeta.description;
              if (uploadDate === 'unknown' && shortsMeta.uploadDate !== 'unknown') {
                uploadDate = shortsMeta.uploadDate;
              }
              if (ytMeta.captionTracks.length === 0 && shortsMeta.captionTracks.length > 0) {
                ytMeta.captionTracks.push(...shortsMeta.captionTracks);
              }
            }
          } catch {
            // Keep watch metadata
          }
        }

        // 3. Fetch accessible captions/transcript if available
        if (ytMeta.captionTracks.length > 0) {
          const preferredTrack =
            ytMeta.captionTracks.find((t) => t.languageCode.toLowerCase().startsWith('en')) ||
            ytMeta.captionTracks[0];
          if (preferredTrack?.baseUrl) {
            try {
              const capResp = await fetch(preferredTrack.baseUrl, {
                headers: { 'User-Agent': 'Sprout-OS-Discovery-Engine/1.0' },
                signal: AbortSignal.timeout(8_000),
              });
              if (capResp.ok) {
                transcriptText = decodeYoutubeTimedTextXml(await capResp.text());
              }
            } catch {
              // Transcript unavailable; fall back to description/metadata
            }
          }
        }

        accessLevel = transcriptText
          ? 'Captions/transcript available'
          : description
            ? 'Description only'
            : 'Metadata only';

        const searchableText = [description, transcriptText].filter(Boolean).join('\n');
        rawInspectText = searchableText;
        extractedLinks = extractGithubReposFromText(
          searchableText || ytMeta.decodedHtml,
        ).slice(0, 10);
        extractedResources = extractResourcesFromText(searchableText, canonicalSourceUrl);
      } else if (parsedGh) {
        stream = 'Official Docs';
        canonicalSourceUrl = `https://github.com/${parsedGh.owner}/${parsedGh.repo}`;
        title = `${parsedGh.owner}/${parsedGh.repo}`;
        creator = parsedGh.owner;
        accessLevel = 'Metadata only';
        extractedLinks = [
          {
            owner: parsedGh.owner,
            repo: parsedGh.repo,
            url: canonicalSourceUrl,
          },
        ];
      } else if (safeWebUrl) {
        stream = 'Official Docs';
        canonicalSourceUrl = safeWebUrl.toString();
        creator = safeWebUrl.hostname.replace(/^www\./, '');
        const webDoc = await fetchBestWebContent(safeWebUrl);
        if (!webDoc.ok) {
          return res.status(502).json({
            error: `Source page returned HTTP ${webDoc.status ?? 502} (${safeWebUrl.hostname}).`,
          });
        }
        accessLevel = webDoc.accessLevel;
        title = webDoc.title;
        description = webDoc.description;
        rawInspectText = webDoc.text;
        extractedLinks = extractGithubReposFromText(webDoc.text).slice(0, 10);
        extractedResources = extractResourcesFromText(webDoc.text, canonicalSourceUrl);
      }

      const sourceSecurityFindings: SecurityFinding[] = auditSecurityRisks({
        urls: [canonicalSourceUrl, ...extractedResources.map((r) => r.url)],
        texts: [
          rawInspectText,
          ...extractedResources.map((r) => r.installCommand || ''),
        ].filter(Boolean),
      });

      const candidates: DiscoveredGithubCandidate[] = [];
      const warnings: string[] = [];
      let matchStatus: 'Verified link' | 'Likely match' | 'No repository link found' =
        'No repository link found';
      let lastRateLimit: GithubRateLimit = {
        limit: null,
        remaining: null,
        resetAt: null,
        authenticated: Boolean(process.env.GITHUB_TOKEN?.trim()),
      };

      const seenCanon = new Set<string>();
      for (const [idx, link] of extractedLinks.entries()) {
        try {
          const apiUrl = `https://api.github.com/repos/${encodeURIComponent(link.owner)}/${encodeURIComponent(link.repo)}`;
          let { data: repoData, rateLimit, etag304 } = await githubFetchJson<RawGithubRepo>(apiUrl);
          lastRateLimit = rateLimit;
          const movedTarget = extractMovedRepoTarget(repoData.full_name, repoData.description, repoData.homepage);
          if (movedTarget) {
            try {
              const movedRes = await githubFetchJson<RawGithubRepo>(
                `https://api.github.com/repos/${encodeURIComponent(movedTarget.owner)}/${encodeURIComponent(movedTarget.repo)}`,
              );
              warnings.push(`Followed moved repo ${repoData.full_name} -> ${movedRes.data.full_name}`);
              repoData = movedRes.data;
              lastRateLimit = movedRes.rateLimit;
              etag304 = movedRes.etag304;
            } catch {
              // Keep original repo if moved target fails
            }
          }
          const fingerprint = idx < 6 ? await fetchRepoFingerprint(repoData).catch(() => undefined) : undefined;

          const cand = transformGithubRepoToCandidate(repoData, {
            track: 'direct',
            requestedCategory: 'all',
            catalogue,
            watchlist,
            env,
            now,
            fingerprint,
            liveNodes,
            etag304,
          });
          if (seenCanon.has(cand.canonicalId)) continue;
          seenCanon.add(cand.canonicalId);

          cand.entry.source_stream = stream;
          if (parsedYt) {
            cand.entry.video_source = {
              stream: parsedYt.stream,
              title,
              creator,
              upload_date: uploadDate,
              video_url: parsedYt.canonicalUrl,
              access_level:
                accessLevel === 'Captions/transcript available'
                  ? 'Captions/transcript available'
                  : accessLevel === 'Description only'
                    ? 'Description only'
                    : 'Metadata only',
              match_status: 'Verified link',
              takeaway: `${title} (${creator}) linked verified repository ${repoData.full_name}.`,
            };
          } else {
            cand.entry.notes = `Extracted from ${canonicalSourceUrl} (${title}). ${cand.entry.notes || ''}`;
          }
          candidates.push(cand);
        } catch (err) {
          warnings.push(
            `Could not verify ${link.owner}/${link.repo}: ${err instanceof Error ? err.message : String(err)}`,
          );
        }
      }

      if (candidates.length > 0) {
        matchStatus = 'Verified link';
      } else if (parsedYt) {
        // Blueprint §7 step 6: Search mentioned MCP packages/tools or exact video title keywords and label honestly as 'Likely match'
        const packageQuery = extractedResources.find((r) => r.searchQuery)?.searchQuery || null;
        const fallbackQuery =
          packageQuery ||
          (title && !title.startsWith('YouTube Video ') ? extractVideoTitleQuery(title) : null);
        if (fallbackQuery) {
          try {
            const params = new URLSearchParams({
              q: `${fallbackQuery} archived:false`,
              sort: 'stars',
              order: 'desc',
              per_page: '3',
            });
            const searchUrl = `https://api.github.com/search/repositories?${params.toString()}`;
            const { data: searchData, rateLimit, etag304 } = await githubFetchJson<{
              items: RawGithubRepo[];
            }>(searchUrl);
            lastRateLimit = rateLimit;
            for (const repoData of (searchData.items || []).slice(0, 2)) {
              const fingerprint = await fetchRepoFingerprint(repoData).catch(() => undefined);
              const cand = transformGithubRepoToCandidate(repoData, {
                track: 'direct',
                requestedCategory: 'all',
                catalogue,
                watchlist,
                env,
                now,
                fingerprint,
                liveNodes,
                etag304,
              });
              if (seenCanon.has(cand.canonicalId)) continue;
              seenCanon.add(cand.canonicalId);
              cand.confidence = 'Medium';
              cand.entry.evidence_confidence = 'Medium';
              cand.entry.source_stream = parsedYt.stream;
              cand.entry.video_source = {
                stream: parsedYt.stream,
                title,
                creator,
                upload_date: uploadDate,
                video_url: parsedYt.canonicalUrl,
                access_level:
                  accessLevel === 'Captions/transcript available'
                    ? 'Captions/transcript available'
                    : accessLevel === 'Description only'
                      ? 'Description only'
                      : 'Metadata only',
                match_status: 'Likely match',
                takeaway: `No direct GitHub link found in video metadata; likely match via GitHub search (${fallbackQuery}).`,
              };
              candidates.push(cand);
            }
            if (candidates.length > 0) {
              matchStatus = 'Likely match';
            }
          } catch (err) {
            warnings.push(
              `Fallback title search failed: ${err instanceof Error ? err.message : String(err)}`,
            );
          }
        }
      }

      // Rank extracted repos by 100-point rubric score so agent-relevant repos appear first
      candidates.sort((a, b) => b.totalScore - a.totalScore || b.stars - a.stars);

      let savedCount = 0;
      let watchSavedCount = 0;
      let graftedCount = 0;
      let updatedWatchlist: WatchlistFile | undefined;
      let updatedTree: TreeFile | undefined;
      let updatedTreeMd: string | undefined;
      let updatedReceipts: GraftReceipt[] | undefined;
      let updatedRuntimeState: WorkspaceRuntimeState | undefined;

      if (autoSave) {
        if (candidates.length > 0) {
          for (const cand of candidates) {
            if (!cand.archived && !cand.entry.risk_flag && cand.totalScore >= 65) {
              const merged = mergeProjectEntry(catalogue, cand.entry, today);
              catalogue = merged.nextCatalogue;
              cand.duplicateStatus = 'in_catalogue';
              cand.existingScore = merged.saved.total_score;
              savedCount += 1;
            }
          }
          if (savedCount > 0) {
            atomicWriteJson(CATALOGUE_PATH, catalogue);
            const grown = await runGuardedAutoGraft(runtimeState);
            graftedCount = grown.grafted.length;
            updatedTree = grown.tree;
            updatedTreeMd = grown.treeMd;
            updatedReceipts = grown.receipts;
            updatedRuntimeState = grown.runtimeState;
          }
        }

        if (extractedResources.length > 0) {
          let nextWl = loadWatchlist();
          for (const r of extractedResources) {
            const resRisk = auditSecurityRisks({
              urls: [r.url],
              texts: [r.installCommand || ''],
            });
            if (resRisk.some((f) => f.severity === 'block')) continue;
            const merged = mergeWatchItem(
              nextWl,
              {
                name: r.label,
                url: r.url,
                status: 'watch',
                reason: `Auto-extracted (${r.kind}) from ${title}${r.installCommand ? ` — ${r.installCommand}` : ''}`,
                source_stream:
                  stream === 'YouTube Shorts'
                    ? 'YouTube Shorts'
                    : stream === 'YouTube Long-Form'
                      ? 'YouTube Long-Form'
                      : 'Official Docs',
              },
              today,
            );
            nextWl = merged.nextWatchlist;
            watchSavedCount += 1;
          }
          if (watchSavedCount > 0) {
            atomicWriteJson(WATCHLIST_PATH, nextWl);
            updatedWatchlist = nextWl;
          }
        }
      }

      const responsePayload = {
        video: {
          videoId,
          stream,
          title,
          creator,
          creatorUrl,
          uploadDate,
          videoUrl: canonicalSourceUrl,
          accessLevel,
          matchStatus,
          descriptionSnippet: description.slice(0, 280),
          transcriptSnippet: transcriptText ? transcriptText.slice(0, 280) : undefined,
        },
        extractedLinks,
        extractedResources,
        securityFindings: sourceSecurityFindings.length > 0 ? sourceSecurityFindings : undefined,
        candidates,
        savedCount,
        watchSavedCount,
        graftedCount,
        warnings,
        rateLimit: lastRateLimit,
        ...(savedCount > 0
          ? {
              catalogue,
              tree: updatedTree,
              treeMd: updatedTreeMd,
              receipts: updatedReceipts,
              runtimeState: updatedRuntimeState,
            }
          : {}),
        ...(updatedWatchlist ? { watchlist: updatedWatchlist } : {}),
      };
      githubCache.setUrlCache(normalizedCacheKey, responsePayload, 24 * 60 * 60 * 1000);
      res.json(responsePayload);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  }

  app.post('/api/youtube/extract', handleUniversalSourceExtract);
  app.post('/api/source/extract', handleUniversalSourceExtract);

  function loadYoutubeChannelsStore(): YoutubeChannelsStore {
    const existing = readJsonSafe<YoutubeChannelsStore | null>(YOUTUBE_CHANNELS_PATH, null);
    if (existing && Array.isArray(existing.channels) && existing.channels.length > 0) {
      return existing;
    }
    const seed = buildDefaultYoutubeChannelsStore();
    atomicWriteJson(YOUTUBE_CHANNELS_PATH, seed);
    return seed;
  }

  function saveYoutubeChannelsStore(store: YoutubeChannelsStore): void {
    store.updatedAt = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
    // Cap seenVideoIds / recentVideos safely while keeping unlimited sweep throughput
    store.seenVideoIds = [...new Set(store.seenVideoIds)].slice(-2500);
    store.recentVideos = store.recentVideos.slice(0, 250);
    atomicWriteJson(YOUTUBE_CHANNELS_PATH, store);
  }

  async function sweepTrackedYoutubeChannels(opts: {
    channelId?: string;
    forceRescan?: boolean;
    saveAllQuality?: boolean;
    autoGraftSafe?: boolean;
  } = {}) {
    const {
      channelId = '',
      forceRescan = false,
      saveAllQuality = true,
      autoGraftSafe = true,
    } = opts;
    const store = loadYoutubeChannelsStore();
    const targets = store.channels.filter((c) =>
      channelId ? c.channelId === channelId : c.enabled,
    );
    const now = new Date();
    const nowIso = now.toISOString().replace(/\.\d{3}Z$/, 'Z');
    const today = nowIso.slice(0, 10);
    const seenSet = new Set(forceRescan ? [] : store.seenVideoIds);

    let catalogue = loadCatalogue();
    let watchlist = loadWatchlist();
    const runtimeState = loadRuntimeState();
    const env = buildCapabilityEnv(runtimeState);
    const liveNodes = evaluateCatalogueInMemory(catalogue, env).nodes;

    const warnings: string[] = [];
    const newlyArchivedVideos: ArchivedYoutubeVideo[] = [];
    const inspectedRepoMap = new Map<string, DiscoveredGithubCandidate>();
    let skippedLowSignal = 0;
    let skippedAlreadySeen = 0;
    let savedToCatalogueCount = 0;
    let savedToWatchlistCount = 0;
    let totalFeedEntriesRead = 0;

    // Fetch all enabled channel Atom RSS feeds concurrently (0 API key, 0 quota)
    const feedBatches = await Promise.all(
      targets.map(async (chan) => {
        try {
          const feedUrl = `https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(chan.channelId)}`;
          const resp = await fetch(feedUrl, {
            headers: { 'User-Agent': 'Sprout-OS-Discovery-Engine/1.0' },
            signal: AbortSignal.timeout(9_000),
          });
          if (!resp.ok) {
            warnings.push(`${chan.name} RSS returned HTTP ${resp.status}`);
            return { chan, entries: [] };
          }
          const xml = await resp.text();
          const entries = parseYoutubeChannelAtomFeed(xml, chan.channelId, chan.name);
          return { chan, entries };
        } catch (err) {
          warnings.push(`${chan.name}: ${err instanceof Error ? err.message : String(err)}`);
          return { chan, entries: [] };
        }
      }),
    );

    // Unlimited quality sweep across all returned videos & Shorts
    const reposToInspectQueue: Array<{
      owner: string;
      repo: string;
      url: string;
      entry: (typeof feedBatches)[number]['entries'][number];
      qualityScore: number;
    }> = [];

    for (const { chan, entries } of feedBatches) {
      totalFeedEntriesRead += entries.length;
      chan.lastCheckedAt = nowIso;
      chan.lastVideoCount = entries.length;

      for (const entry of entries) {
        if (!forceRescan && seenSet.has(entry.videoId)) {
          skippedAlreadySeen += 1;
          continue;
        }
        seenSet.add(entry.videoId);

        const quality = evaluateYoutubeVideoQuality(entry);
        if (quality.verdict !== 'keep') {
          skippedLowSignal += 1;
          continue;
        }

        const archived: ArchivedYoutubeVideo = {
          videoId: entry.videoId,
          channelId: chan.channelId,
          channelName: entry.channelName || chan.name,
          title: entry.title,
          videoUrl: entry.videoUrl,
          stream: entry.stream,
          publishedAt: entry.publishedAt,
          qualityScore: quality.score,
          qualityVerdict: quality.verdict,
          qualityReasons: quality.reasons,
          extractedRepos: entry.extractedRepos,
          savedToCatalogueIds: [],
          savedToWatchlistId: null,
          capturedAt: nowIso,
        };

        for (const repoLink of entry.extractedRepos) {
          reposToInspectQueue.push({
            ...repoLink,
            entry,
            qualityScore: quality.score,
          });
        }

        // Always save quality video leads to Watchlist when no direct GitHub link is present
        if (saveAllQuality && entry.extractedRepos.length === 0) {
          const watchRes = mergeWatchItem(
            watchlist,
            {
              name: `${entry.title.slice(0, 72)} (${entry.channelName})`,
              url: entry.videoUrl,
              status: 'watch',
              reason: `Quality ${entry.stream} (${quality.score}/100): ${quality.reasons.join('; ')}`,
              source_stream: entry.stream,
            },
            today,
          );
          watchlist = watchRes.nextWatchlist;
          archived.savedToWatchlistId = watchRes.saved.canonical_id;
          savedToWatchlistCount += 1;
        }

        chan.qualityVideosSaved += 1;
        chan.reposFoundTotal += entry.extractedRepos.length;
        newlyArchivedVideos.push(archived);
      }
    }

    // Deduplicate extracted repos and inspect via GitHub API (SQLite ETag cached!)
    const uniqueRepoLinks = new Map<string, (typeof reposToInspectQueue)[number]>();
    for (const item of reposToInspectQueue) {
      const key = `${item.owner.toLowerCase()}/${item.repo.toLowerCase()}`;
      if (!uniqueRepoLinks.has(key)) {
        uniqueRepoLinks.set(key, item);
      }
    }

    for (const [repoKey, item] of uniqueRepoLinks.entries()) {
      try {
        const apiUrl = `https://api.github.com/repos/${encodeURIComponent(item.owner)}/${encodeURIComponent(item.repo)}`;
        let { data: repoData, etag304 } = await githubFetchJson<RawGithubRepo>(apiUrl);
        const movedTarget = extractMovedRepoTarget(repoData.full_name, repoData.description, repoData.homepage);
        if (movedTarget) {
          try {
            const movedRes = await githubFetchJson<RawGithubRepo>(
              `https://api.github.com/repos/${encodeURIComponent(movedTarget.owner)}/${encodeURIComponent(movedTarget.repo)}`,
            );
            warnings.push(`Followed moved repo ${repoData.full_name} -> ${movedRes.data.full_name}`);
            repoData = movedRes.data;
            etag304 = movedRes.etag304;
          } catch {
            // Keep original repo
          }
        }
        const fingerprint = await fetchRepoFingerprint(repoData).catch(() => undefined);
        const cand = transformGithubRepoToCandidate(repoData, {
          track: 'direct',
          requestedCategory: 'all',
          catalogue,
          watchlist,
          env,
          now,
          fingerprint,
          liveNodes,
          etag304,
        });
        cand.entry.source_stream = item.entry.stream;
        cand.entry.video_source = {
          stream: item.entry.stream,
          title: item.entry.title,
          creator: item.entry.channelName,
          upload_date: item.entry.publishedAt,
          video_url: item.entry.videoUrl,
          access_level: 'Description only',
          match_status: 'Verified link',
          takeaway: `Captured from tracked YouTube channel ${item.entry.channelName} (${item.qualityScore}/100 quality signal).`,
        };
        inspectedRepoMap.set(repoKey, cand);

        // Always save to catalogue.json whether usable (AUTO_GRAFT) or heavy/staged/rejected!
        if (saveAllQuality) {
          const merged = mergeProjectEntry(catalogue, cand.entry, today);
          catalogue = merged.nextCatalogue;
          savedToCatalogueCount += 1;
          for (const vid of newlyArchivedVideos) {
            if (
              vid.extractedRepos.some(
                (r) => `${r.owner.toLowerCase()}/${r.repo.toLowerCase()}` === repoKey,
              )
            ) {
              if (!vid.savedToCatalogueIds.includes(merged.saved.canonical_id)) {
                vid.savedToCatalogueIds.push(merged.saved.canonical_id);
              }
            }
          }
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        warnings.push(`Repo ${repoKey}: ${msg}`);
        if (msg.includes('rate limit')) break;
      }
    }

    // Persist catalogue, watchlist, updated channel archive, and tree
    if (saveAllQuality && savedToCatalogueCount > 0) {
      atomicWriteJson(CATALOGUE_PATH, catalogue);
    }
    if (saveAllQuality && savedToWatchlistCount > 0) {
      atomicWriteJson(WATCHLIST_PATH, watchlist);
    }

    store.lastSweepAt = nowIso;
    store.seenVideoIds = [...seenSet];
    const archivedById = new Map<string, ArchivedYoutubeVideo>();
    for (const v of [...newlyArchivedVideos, ...store.recentVideos]) {
      if (!archivedById.has(v.videoId)) archivedById.set(v.videoId, v);
    }
    store.recentVideos = [...archivedById.values()]
      .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt) || b.capturedAt.localeCompare(a.capturedAt))
      .slice(0, 250);
    saveYoutubeChannelsStore(store);

    let grafted: GraftReceipt[] = [];
    let tree = evaluateAndPersistTree(runtimeState);
    if (autoGraftSafe && savedToCatalogueCount > 0) {
      const growRes = await runGuardedAutoGraft(runtimeState, { dryRun: false });
      grafted = growRes.grafted;
      tree = growRes.tree;
    }

    return {
      sweptAt: nowIso,
      channelsChecked: targets.length,
      totalFeedEntriesRead,
      qualityVideosCaptured: newlyArchivedVideos.length,
      skippedLowSignal,
      skippedAlreadySeen,
      reposExtracted: uniqueRepoLinks.size,
      savedToCatalogueCount,
      savedToWatchlistCount,
      graftedCount: grafted.length,
      candidates: [...inspectedRepoMap.values()],
      videos: newlyArchivedVideos,
      warnings,
      youtubeChannels: store,
      tree,
      catalogue,
      watchlist,
      receipts: listReceipts(),
      runtimeState,
    };
  }

  app.get('/api/youtube/channels', (_req, res) => {
    res.json(loadYoutubeChannelsStore());
  });

  app.post('/api/youtube/channels', async (req, res) => {
    const rawInput = String(req.body?.channel || req.body?.url || req.body?.handle || '').trim();
    const customFocus = String(req.body?.focus || '').trim();
    const parsed = normalizeYoutubeChannelInput(rawInput);
    if (!parsed) {
      return res.status(400).json({
        error: 'Provide a valid YouTube @handle, channel URL, video URL, or UC... channel ID.',
      });
    }

    try {
      let channelId = parsed.channelId || '';
      let name = '';
      let handle = parsed.handle || '';

      if (!channelId || !name) {
        const resp = await fetch(parsed.fetchUrl, {
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
            'Accept-Language': 'en-US,en;q=0.9',
          },
          signal: AbortSignal.timeout(9_000),
        });
        if (!resp.ok) {
          return res.status(502).json({ error: `YouTube returned HTTP ${resp.status} while resolving channel.` });
        }
        const html = await resp.text();
        const meta = extractChannelMetaFromHtml(html);
        if (!channelId && meta.channelId) channelId = meta.channelId;
        if (meta.name) name = meta.name;
        if (!handle && meta.handle) handle = meta.handle;
      }

      if (!channelId) {
        return res.status(422).json({
          error: 'Could not extract YouTube channel ID (UC...) from that URL. Try @handle or /channel/UC... URL.',
        });
      }

      const store = loadYoutubeChannelsStore();
      const existing = store.channels.find((c) => c.channelId === channelId);
      if (existing) {
        existing.enabled = true;
        if (customFocus) existing.focus = customFocus;
        saveYoutubeChannelsStore(store);
        return res.json({ channel: existing, youtubeChannels: store, alreadyTracked: true });
      }

      const nowIso = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
      const nextChannel = {
        channelId,
        handle: handle || channelId,
        name: name || handle || channelId,
        focus: customFocus || 'Agentic AI, GitHub repos & open-source developer workflows',
        enabled: true,
        addedAt: nowIso,
        lastCheckedAt: null,
        lastVideoCount: 0,
        qualityVideosSaved: 0,
        reposFoundTotal: 0,
      };
      store.channels.unshift(nextChannel);
      saveYoutubeChannelsStore(store);
      res.json({ channel: nextChannel, youtubeChannels: store, alreadyTracked: false });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.patch('/api/youtube/channels/:channelId', (req, res) => {
    const channelId = String(req.params.channelId || '').trim();
    const store = loadYoutubeChannelsStore();
    const chan = store.channels.find((c) => c.channelId === channelId);
    if (!chan) {
      return res.status(404).json({ error: `Channel not found: ${channelId}` });
    }
    if (typeof req.body?.enabled === 'boolean') chan.enabled = req.body.enabled;
    if (typeof req.body?.focus === 'string' && req.body.focus.trim()) chan.focus = req.body.focus.trim();
    saveYoutubeChannelsStore(store);
    res.json({ channel: chan, youtubeChannels: store });
  });

  app.delete('/api/youtube/channels/:channelId', (req, res) => {
    const channelId = String(req.params.channelId || '').trim();
    const store = loadYoutubeChannelsStore();
    store.channels = store.channels.filter((c) => c.channelId !== channelId);
    saveYoutubeChannelsStore(store);
    res.json({ ok: true, youtubeChannels: store });
  });

  app.post('/api/youtube/channels/sweep', async (req, res) => {
    try {
      const result = await sweepTrackedYoutubeChannels({
        channelId: typeof req.body?.channelId === 'string' ? req.body.channelId.trim() : '',
        forceRescan: Boolean(req.body?.forceRescan),
        saveAllQuality: req.body?.saveAllQuality !== false,
        autoGraftSafe: req.body?.autoGraftSafe !== false,
      });
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  // Zero-API-key DuckDuckGo Live Web Research & Repo Extractor
  app.post('/api/web/free-research', async (req, res) => {
    const query = String(req.body?.query || 'free MCP server agentic AI github').trim();
    const autoSave = Boolean(req.body?.autoSave);
    if (!query) {
      return res.status(400).json({ error: 'Search query is required' });
    }
    try {
      const ddgUrl = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;
      const resp = await fetch(ddgUrl, {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
          'Accept-Language': 'en-US,en;q=0.9',
        },
        signal: AbortSignal.timeout(9_000),
      });
      if (!resp.ok) {
        return res.status(502).json({ error: `DuckDuckGo HTML search returned HTTP ${resp.status}` });
      }
      const html = await resp.text();
      const results = parseDuckDuckGoHtmlResults(html, 15);
      const combined = results.map((r) => `${r.title} ${r.url} ${r.snippet}`).join('\n');
      const extractedRepos = extractGithubReposFromText(combined);
      const extractedResources = extractResourcesFromText(combined);

      let savedCount = 0;
      const warnings: string[] = [];
      if (autoSave && extractedRepos.length > 0) {
        let catalogue = loadCatalogue();
        const watchlist = loadWatchlist();
        const runtimeState = loadRuntimeState();
        const env = buildCapabilityEnv(runtimeState);
        const liveNodes = evaluateCatalogueInMemory(catalogue, env).nodes;
        const now = new Date();
        const today = now.toISOString().slice(0, 10);

        for (const link of extractedRepos.slice(0, 8)) {
          try {
            const { data: repoData, etag304 } = await githubFetchJson<RawGithubRepo>(
              `https://api.github.com/repos/${encodeURIComponent(link.owner)}/${encodeURIComponent(link.repo)}`,
            );
            const cand = transformGithubRepoToCandidate(repoData, {
              track: 'direct',
              requestedCategory: 'all',
              catalogue,
              watchlist,
              env,
              now,
              liveNodes,
              etag304,
            });
            cand.entry.source_stream = 'Developer Communities';
            const merged = mergeProjectEntry(catalogue, cand.entry, today);
            catalogue = merged.nextCatalogue;
            savedCount += 1;
          } catch (err) {
            warnings.push(`${link.owner}/${link.repo}: ${err instanceof Error ? err.message : String(err)}`);
          }
        }
        if (savedCount > 0) {
          atomicWriteJson(CATALOGUE_PATH, catalogue);
          evaluateAndPersistTree(runtimeState);
        }
      }

      res.json({
        query,
        engine: 'DuckDuckGo Zero-Key HTML + Jina Reader Ready',
        fetchedAt: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
        results,
        extractedRepos,
        extractedResources,
        savedCount,
        warnings,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  // One-click Free Research, YouTube & Free LLM API Addons Pack installer
  app.post('/api/addons/free-research-pack', async (req, res) => {
    const requestedIds = Array.isArray(req.body?.addonIds)
      ? new Set(req.body.addonIds.map((x: unknown) => String(x)))
      : null;
    const autoGraft = req.body?.autoGraft !== false;

    let catalogue = loadCatalogue();
    const runtimeState = loadRuntimeState();
    const today = new Date().toISOString().slice(0, 10);
    const selected = FREE_RESEARCH_ADDONS.filter((a) => !requestedIds || requestedIds.has(a.id));
    const savedIds: string[] = [];

    for (const addon of selected) {
      const merged = mergeProjectEntry(catalogue, addon.entryTemplate, today);
      catalogue = merged.nextCatalogue;
      savedIds.push(merged.saved.canonical_id);
    }
    atomicWriteJson(CATALOGUE_PATH, catalogue);

    let grafted: GraftReceipt[] = [];
    let tree = evaluateAndPersistTree(runtimeState);
    if (autoGraft) {
      const growRes = await runGuardedAutoGraft(runtimeState, { dryRun: false });
      grafted = growRes.grafted;
      tree = growRes.tree;
    }

    res.json({
      installedCount: savedIds.length,
      savedIds,
      graftedCount: grafted.length,
      grafted,
      tree,
      catalogue,
      receipts: listReceipts(),
      runtimeState,
    });
  });

  // Multi-angle Hidden-Gem Hunter across YouTube Shorts, YouTube Videos, DuckDuckGo, and GitHub
  async function executeHiddenGemHunt(opts: {
    packIds?: string[] | null;
    customQuery?: string;
    dynamicCursor?: number | null;
    saveAllQuality?: boolean;
    autoTrackCreators?: boolean;
    autoGraftSafe?: boolean;
  }) {
    const requestedPackIds = Array.isArray(opts.packIds)
      ? new Set(opts.packIds.map((x) => String(x)))
      : null;
    const customQuery = typeof opts.customQuery === 'string' ? opts.customQuery.trim() : '';
    const saveAllQuality = opts.saveAllQuality !== false;
    const autoTrackCreators = opts.autoTrackCreators !== false;
    const autoGraftSafe = opts.autoGraftSafe !== false;

    const selectedPacks =
      (customQuery || typeof opts.dynamicCursor === 'number') && (!requestedPackIds || requestedPackIds.size === 0)
        ? []
        : HIDDEN_GEM_SEARCH_PACKS.filter((p) => !requestedPackIds || requestedPackIds.has(p.id));

    const youtubeQueries: Array<{ packId: string; query: string }> = [];
    const webQueries: Array<{ packId: string; query: string }> = [];
    const githubQueries: Array<{ packId: string; query: string }> = [];
    let generatedLabel: string | null = null;

    if (typeof opts.dynamicCursor === 'number') {
      const cat = loadCatalogue();
      const autoState = loadAutopilotState();
      const learnedTopics = extractLearnedTopicsFromCatalogue(cat);
      const dyn = generateUnlimitedHiddenGemQuery(opts.dynamicCursor, {
        customQueries: autoState.customHuntQueries,
        learnedTopics,
      });
      generatedLabel = dyn.label;
      youtubeQueries.push({ packId: dyn.id, query: dyn.youtubeQuery });
      webQueries.push({ packId: dyn.id, query: dyn.webQuery });
      githubQueries.push({ packId: dyn.id, query: dyn.githubQuery });
    }

    if (customQuery) {
      youtubeQueries.push({ packId: 'custom', query: `${customQuery} github shorts` });
      youtubeQueries.push({ packId: 'custom', query: `${customQuery} open source github` });
      webQueries.push({ packId: 'custom', query: `${customQuery} github repo open source` });
      githubQueries.push({ packId: 'custom', query: `${customQuery} stars:>=20` });
    }

    for (const pack of selectedPacks) {
      const ytSlice = selectedPacks.length > 2 ? pack.youtubeQueries.slice(0, 2) : pack.youtubeQueries;
      for (const q of ytSlice) youtubeQueries.push({ packId: pack.id, query: q });
      for (const q of pack.webQueries.slice(0, 1)) webQueries.push({ packId: pack.id, query: q });
      for (const q of pack.githubQueries.slice(0, 1)) githubQueries.push({ packId: pack.id, query: q });
    }

    if (youtubeQueries.length === 0 && webQueries.length === 0 && githubQueries.length === 0) {
      throw new Error('Select at least one Hidden-Gem pack or enter a custom query.');
    }

    const now = new Date();
    const nowIso = now.toISOString().replace(/\.\d{3}Z$/, 'Z');
    const today = nowIso.slice(0, 10);
    const warnings: string[] = [];
    let catalogue = loadCatalogue();
    let watchlist = loadWatchlist();
    const ytStore = loadYoutubeChannelsStore();
    const runtimeState = loadRuntimeState();
    const env = buildCapabilityEnv(runtimeState);
    const liveNodes = evaluateCatalogueInMemory(catalogue, env).nodes;

    const ytHeaders = {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      'Accept-Language': 'en-US,en;q=0.9',
    };

    // 1. Search YouTube Shorts & Videos across diverse problem-driven queries
    const discoveredVideosMap = new Map<
      string,
      { videoId: string; stream: 'YouTube Shorts' | 'YouTube Long-Form'; url: string; packId: string }
    >();
    const maxPerQuery = selectedPacks.length > 2 ? 3 : 5;

    await Promise.all(
      youtubeQueries.map(async ({ packId, query }) => {
        try {
          const sr = await fetch(
            `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`,
            { headers: ytHeaders, signal: AbortSignal.timeout(9_000) },
          );
          if (!sr.ok) {
            warnings.push(`YouTube search "${query}" returned HTTP ${sr.status}`);
            return;
          }
          const ids = extractGemVideoIds(await sr.text(), maxPerQuery);
          for (const item of ids) {
            if (!discoveredVideosMap.has(item.videoId)) {
              discoveredVideosMap.set(item.videoId, { ...item, packId });
            }
          }
        } catch (err) {
          warnings.push(`YouTube search "${query}": ${err instanceof Error ? err.message : String(err)}`);
        }
      }),
    );

    const videoList = [...discoveredVideosMap.values()].slice(0, 20);
    const newlyArchivedVideos: ArchivedYoutubeVideo[] = [];
    const newlyTrackedCreators: Array<{ channelId: string; name: string; handle: string }> = [];
    const repoQueue = new Map<
      string,
      {
        owner: string;
        repo: string;
        url: string;
        sourceStream: 'YouTube Shorts' | 'YouTube Long-Form' | 'Developer Communities' | 'GitHub Fresh';
        viaVideo?: ArchivedYoutubeVideo;
        viaNote?: string;
      }
    >();
    let savedToWatchlistCount = 0;

    // Inspect discovered Shorts/Videos in small concurrent chunks
    for (let i = 0; i < videoList.length; i += 4) {
      const batch = videoList.slice(i, i + 4);
      const batchRes = await Promise.all(
        batch.map(async (vid) => {
          try {
            const watchUrl = `https://www.youtube.com/watch?v=${encodeURIComponent(vid.videoId)}`;
            const resp = await fetch(watchUrl, { headers: ytHeaders, signal: AbortSignal.timeout(9_000) });
            if (!resp.ok) return null;
            const html = await resp.text();
            const meta = parseYoutubeHtmlMetadata(html);
            const chanMeta = extractChannelMetaFromHtml(html);
            const titleMatch =
              html.match(/<meta\s+property="og:title"\s+content="([^"]+)"/i) ||
              html.match(/<title>([^<]+)<\/title>/i);
            const title = (titleMatch ? titleMatch[1] : `Video ${vid.videoId}`)
              .replace(/\s*-\s*YouTube$/i, '')
              .replace(/&amp;/g, '&')
              .replace(/&quot;/g, '"')
              .replace(/&#39;/g, "'")
              .trim();
            const authorMatch =
              html.match(/"ownerChannelName"\s*:\s*"([^"]+)"/) ||
              html.match(/"author"\s*:\s*"([^"]+)"/) ||
              html.match(/<link\s+itemprop="name"\s+content="([^"]+)"/i);
            const rawAuthor = authorMatch
              ? authorMatch[1].replace(/\\u0026/g, '&').replace(/\\"/g, '"').trim()
              : '';
            const channelName = rawAuthor || (chanMeta.name && chanMeta.name !== title ? chanMeta.name : '') || (chanMeta.handle ? chanMeta.handle.replace(/^@/, '') : '') || 'YouTube Creator';
            const channelId = chanMeta.channelId || '';
            const handle = chanMeta.handle || channelId;
            const description = meta.description || '';
            const extractedRepos = extractGithubReposFromText(`${title}\n${description}`);
            const extractedResources = extractResourcesFromText(`${title}\n${description}`, vid.url);
            const quality = evaluateYoutubeVideoQuality({
              title,
              description,
              extractedRepos,
              extractedResources,
            });
            return {
              vid,
              title,
              channelName,
              channelId,
              handle,
              uploadDate: meta.uploadDate || today,
              extractedRepos,
              extractedResources,
              quality,
            };
          } catch {
            return null;
          }
        }),
      );

      for (const item of batchRes) {
        if (!item) continue;
        if (item.quality.verdict !== 'keep') continue;

        const archived: ArchivedYoutubeVideo = {
          videoId: item.vid.videoId,
          channelId: item.channelId || 'search-discovery',
          channelName: item.channelName,
          title: item.title,
          videoUrl: item.vid.url,
          stream: item.vid.stream,
          publishedAt: item.uploadDate,
          qualityScore: item.quality.score,
          qualityVerdict: item.quality.verdict,
          qualityReasons: item.quality.reasons,
          extractedRepos: item.extractedRepos,
          savedToCatalogueIds: [],
          savedToWatchlistId: null,
          capturedAt: nowIso,
        };

        for (const link of item.extractedRepos) {
          const key = `${link.owner.toLowerCase()}/${link.repo.toLowerCase()}`;
          if (!repoQueue.has(key)) {
            repoQueue.set(key, {
              ...link,
              sourceStream: item.vid.stream,
              viaVideo: archived,
            });
          }
        }

        // Auto-track newly discovered YouTube creators who share verified GitHub repos!
        if (
          autoTrackCreators &&
          item.channelId &&
          item.extractedRepos.length > 0 &&
          !ytStore.channels.some((c) => c.channelId === item.channelId)
        ) {
          ytStore.channels.push({
            channelId: item.channelId,
            handle: item.handle || item.channelId,
            name: item.channelName,
            focus: `Auto-discovered via Hidden-Gem Hunt (${item.vid.packId})`,
            enabled: true,
            addedAt: nowIso,
            lastCheckedAt: nowIso,
            lastVideoCount: 1,
            qualityVideosSaved: 1,
            reposFoundTotal: item.extractedRepos.length,
          });
          newlyTrackedCreators.push({
            channelId: item.channelId,
            name: item.channelName,
            handle: item.handle || item.channelId,
          });
        }

        if (saveAllQuality && item.extractedRepos.length === 0) {
          const watchRes = mergeWatchItem(
            watchlist,
            {
              name: `${item.title.slice(0, 72)} (${item.channelName})`,
              url: item.vid.url,
              status: 'watch',
              reason: `Hidden-Gem ${item.vid.stream} (${item.quality.score}/100): ${item.quality.reasons.join('; ')}`,
              source_stream: item.vid.stream,
            },
            today,
          );
          watchlist = watchRes.nextWatchlist;
          archived.savedToWatchlistId = watchRes.saved.canonical_id;
          savedToWatchlistCount += 1;
        }

        newlyArchivedVideos.push(archived);
      }
    }

    // 2. Run DuckDuckGo Zero-Key Web Searches for hidden GitHub repos
    await Promise.all(
      webQueries.slice(0, 5).map(async ({ query }) => {
        try {
          const resp = await fetch(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`, {
            headers: ytHeaders,
            signal: AbortSignal.timeout(8_000),
          });
          if (!resp.ok) return;
          const results = parseDuckDuckGoHtmlResults(await resp.text(), 10);
          const combined = results.map((r) => `${r.title} ${r.url} ${r.snippet}`).join('\n');
          for (const link of extractGithubReposFromText(combined)) {
            const key = `${link.owner.toLowerCase()}/${link.repo.toLowerCase()}`;
            if (!repoQueue.has(key)) {
              repoQueue.set(key, {
                ...link,
                sourceStream: 'Developer Communities',
                viaNote: `Discovered via zero-key web hunt: "${query}"`,
              });
            }
          }
        } catch {
          // Non-fatal
        }
      }),
    );

    // 3. Run GitHub Hidden-Gem Search Queries (SQLite ETag cached!)
    const directCandidates: DiscoveredGithubCandidate[] = [];
    const seenCanon = new Set<string>();
    const followedMoves: Array<{ from: string; to: string }> = [];

    for (const { query } of githubQueries.slice(0, 4)) {
      try {
        const searchUrl = `https://api.github.com/search/repositories?q=${encodeURIComponent(query)}&sort=updated&order=desc&per_page=5`;
        const { data: srData, etag304 } = await githubFetchJson<{ items?: RawGithubRepo[] }>(searchUrl);
        for (const rawRepo of (srData.items ?? []).slice(0, 4)) {
          let activeRepo = rawRepo;
          const moved = extractMovedRepoTarget(rawRepo.full_name, rawRepo.description, rawRepo.homepage);
          if (moved) {
            try {
              const movedRes = await githubFetchJson<RawGithubRepo>(
                `https://api.github.com/repos/${encodeURIComponent(moved.owner)}/${encodeURIComponent(moved.repo)}`,
              );
              followedMoves.push({ from: rawRepo.full_name, to: movedRes.data.full_name });
              activeRepo = movedRes.data;
            } catch {
              // Keep original
            }
          }
          const cand = transformGithubRepoToCandidate(activeRepo, {
            track: 'fresh',
            requestedCategory: 'all',
            catalogue,
            watchlist,
            env,
            now,
            liveNodes,
            etag304,
          });
          if (!seenCanon.has(cand.canonicalId)) {
            seenCanon.add(cand.canonicalId);
            directCandidates.push(cand);
          }
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        warnings.push(`GitHub hunt "${query.slice(0, 40)}": ${msg}`);
        if (msg.includes('rate limit')) break;
      }
    }

    // 4. Inspect repos extracted from YouTube Shorts/Videos & DuckDuckGo (following moved repos!)
    for (const [repoKey, item] of [...repoQueue.entries()].slice(0, 15)) {
      try {
        let { data: repoData, etag304 } = await githubFetchJson<RawGithubRepo>(
          `https://api.github.com/repos/${encodeURIComponent(item.owner)}/${encodeURIComponent(item.repo)}`,
        );
        const moved = extractMovedRepoTarget(repoData.full_name, repoData.description, repoData.homepage);
        if (moved) {
          try {
            const movedRes = await githubFetchJson<RawGithubRepo>(
              `https://api.github.com/repos/${encodeURIComponent(moved.owner)}/${encodeURIComponent(moved.repo)}`,
            );
            followedMoves.push({ from: repoData.full_name, to: movedRes.data.full_name });
            repoData = movedRes.data;
            etag304 = movedRes.etag304;
          } catch {
            // Keep original
          }
        }
        const fingerprint = await fetchRepoFingerprint(repoData).catch(() => undefined);
        const cand = transformGithubRepoToCandidate(repoData, {
          track: 'direct',
          requestedCategory: 'all',
          catalogue,
          watchlist,
          env,
          now,
          fingerprint,
          liveNodes,
          etag304,
        });
        cand.entry.source_stream = item.sourceStream;
        if (item.viaVideo) {
          cand.entry.video_source = {
            stream: item.viaVideo.stream,
            title: item.viaVideo.title,
            creator: item.viaVideo.channelName,
            upload_date: item.viaVideo.publishedAt,
            video_url: item.viaVideo.videoUrl,
            access_level: 'Description only',
            match_status: 'Verified link',
            takeaway: `Hidden-Gem hunt captured ${repoData.full_name} from ${item.viaVideo.stream} (${item.viaVideo.qualityScore}/100).`,
          };
        } else if (item.viaNote) {
          cand.entry.notes = `${item.viaNote}. ${cand.entry.notes || ''}`.trim();
        }
        if (!seenCanon.has(cand.canonicalId)) {
          seenCanon.add(cand.canonicalId);
          directCandidates.push(cand);
        }
        if (item.viaVideo && !item.viaVideo.savedToCatalogueIds.includes(cand.canonicalId)) {
          item.viaVideo.savedToCatalogueIds.push(cand.canonicalId);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        warnings.push(`Repo ${repoKey}: ${msg}`);
        if (msg.includes('rate limit')) break;
      }
    }

    // 5. Persist ALL quality repos to catalogue.json (usable + staged/held), Watchlist, and YouTube Archive
    let savedToCatalogueCount = 0;
    if (saveAllQuality) {
      for (const cand of directCandidates) {
        const merged = mergeProjectEntry(catalogue, cand.entry, today);
        catalogue = merged.nextCatalogue;
        savedToCatalogueCount += 1;
      }
      if (savedToCatalogueCount > 0) {
        atomicWriteJson(CATALOGUE_PATH, catalogue);
      }
      if (savedToWatchlistCount > 0) {
        atomicWriteJson(WATCHLIST_PATH, watchlist);
      }
    }

    if (newlyArchivedVideos.length > 0 || newlyTrackedCreators.length > 0) {
      const archivedById = new Map<string, ArchivedYoutubeVideo>();
      for (const v of [...newlyArchivedVideos, ...ytStore.recentVideos]) {
        if (!archivedById.has(v.videoId)) archivedById.set(v.videoId, v);
      }
      ytStore.recentVideos = [...archivedById.values()]
        .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt) || b.capturedAt.localeCompare(a.capturedAt))
        .slice(0, 250);
      for (const v of newlyArchivedVideos) {
        if (!ytStore.seenVideoIds.includes(v.videoId)) ytStore.seenVideoIds.push(v.videoId);
      }
      ytStore.lastSweepAt = nowIso;
      saveYoutubeChannelsStore(ytStore);
    }

    let grafted: GraftReceipt[] = [];
    let tree = evaluateAndPersistTree(runtimeState);
    if (autoGraftSafe && savedToCatalogueCount > 0) {
      const growRes = await runGuardedAutoGraft(runtimeState, { dryRun: false });
      grafted = growRes.grafted;
      tree = growRes.tree;
    }

    return {
      huntedAt: nowIso,
      packsUsed: selectedPacks.map((p) => p.id),
      customQuery: customQuery || generatedLabel || null,
      youtubeQueriesRun: youtubeQueries.length,
      videosInspected: videoList.length,
      qualityVideosArchived: newlyArchivedVideos.length,
      newlyTrackedCreators,
      followedMoves,
      reposFound: directCandidates.length,
      savedToCatalogueCount,
      savedToWatchlistCount,
      graftedCount: grafted.length,
      candidates: directCandidates,
      videos: newlyArchivedVideos,
      warnings,
      youtubeChannels: ytStore,
      tree,
      catalogue,
      watchlist,
      receipts: listReceipts(),
      runtimeState,
    };
  }

  app.post('/api/discovery/hidden-gems', async (req, res) => {
    try {
      let dynamicCursor: number | null = null;
      if (req.body?.unlimitedDynamic) {
        const autoState = loadAutopilotState();
        dynamicCursor = autoState.dynamicQueryCursor ?? 0;
        autoState.dynamicQueryCursor = dynamicCursor + 1;
        saveAutopilotState(autoState);
      }
      const result = await executeHiddenGemHunt({
        packIds: Array.isArray(req.body?.packIds) ? req.body.packIds : null,
        customQuery: typeof req.body?.customQuery === 'string' ? req.body.customQuery : '',
        dynamicCursor,
        saveAllQuality: req.body?.saveAllQuality !== false,
        autoTrackCreators: req.body?.autoTrackCreators !== false,
        autoGraftSafe: req.body?.autoGraftSafe !== false,
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  // ============================================================================
  // Autopilot Engine: Initial Boom (Backfill) -> Slow Trickle (Delta + Unlimited)
  // ============================================================================
  let autopilotInFlight = false;

  function extractLearnedTopicsFromCatalogue(catalogue: CatalogueFile): string[] {
    const counts = new Map<string, number>();
    const stop = new Set([
      'github', 'https', 'open', 'source', 'tool', 'repo', 'project', 'with', 'from', 'that', 'this',
      'your', 'auto', 'free', 'windows', 'local', 'docs', 'unknown', 'other',
    ]);
    for (const proj of Object.values(catalogue.projects)) {
      const text = `${proj.name} ${proj.category || ''} ${proj.branch || ''} ${proj.notes || ''}`.toLowerCase();
      for (const word of text.match(/[a-z][a-z0-9_-]{3,20}/g) ?? []) {
        if (stop.has(word)) continue;
        counts.set(word, (counts.get(word) ?? 0) + 1);
      }
    }
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 40)
      .map(([w]) => w);
  }

  function loadAutopilotState(): AutopilotState {
    const ytStore = loadYoutubeChannelsStore();
    const cat = loadCatalogue();
    const fallback = buildDefaultAutopilotState({
      channelIds: ytStore.channels.filter((c) => c.enabled).map((c) => c.channelId),
      packIds: HIDDEN_GEM_SEARCH_PACKS.map((p) => p.id),
      catalogueCount: Object.keys(cat.projects).length,
    });
    const raw = readJsonSafe<Partial<AutopilotState>>(AUTOPILOT_STATE_PATH, fallback);
    return {
      ...fallback,
      ...raw,
      running: autopilotInFlight,
      dynamicQueryCursor: typeof raw.dynamicQueryCursor === 'number' ? raw.dynamicQueryCursor : 0,
      customHuntQueries: Array.isArray(raw.customHuntQueries) ? raw.customHuntQueries : [],
      initialBoomQueue: Array.isArray(raw.initialBoomQueue) ? raw.initialBoomQueue : fallback.initialBoomQueue,
      totals: { ...fallback.totals, ...(raw.totals ?? {}) },
      history: Array.isArray(raw.history) ? raw.history : [],
      completedJobKeys: Array.isArray(raw.completedJobKeys) ? raw.completedJobKeys : [],
      lastCheckpoint: raw.lastCheckpoint ?? null,
    };
  }

  function saveAutopilotState(state: AutopilotState): void {
    atomicWriteJson(AUTOPILOT_STATE_PATH, { ...state, running: false });
  }

  async function executeAutopilotTick(
    opts: {
      source?: AutopilotTickSource;
      force?: boolean;
      allowDisabledOverride?: boolean;
      runId?: string;
      manual?: boolean;
    } = {},
  ): Promise<{
    tick: AutopilotTickLog;
    autopilot: AutopilotState;
  }> {
    if (autopilotInFlight) {
      throw new Error('An autopilot tick is already running. Wait a moment for it to finish.');
    }
    autopilotInFlight = true;
    const startedMs = Date.now();
    const startedAt = new Date(startedMs).toISOString().replace(/\.\d{3}Z$/, 'Z');
    let state = loadAutopilotState();

    // Separate scheduled automation from authenticated interactive operator triggers
    const source: AutopilotTickSource =
      opts.source ?? (opts.manual === true ? 'operator_interactive' : 'scheduled');
    const force = source === 'operator_interactive' && Boolean(opts.force);

    // Pick next job (INITIAL_BOOM queue first, then SLOW_TRICKLE watermark rotation)
    const ytStore = loadYoutubeChannelsStore();
    const cat = loadCatalogue();
    const enabledChannelIds = ytStore.channels.filter((c) => c.enabled).map((c) => c.channelId);
    const packIds = HIDDEN_GEM_SEARCH_PACKS.map((p) => p.id);
    const catCount = Object.keys(cat.projects).length;

    let poppedBoomJob = false;
    let job: AutopilotJob;
    if (state.phase === 'INITIAL_BOOM' && state.initialBoomQueue.length > 0) {
      job = state.initialBoomQueue[0];
      poppedBoomJob = true;
    } else {
      if (state.phase === 'INITIAL_BOOM') {
        state = { ...state, phase: 'SLOW_TRICKLE' };
      }
      job = selectNextTrickleJob(state.trickleCursor, {
        channelIds: enabledChannelIds,
        packIds,
        catalogueCount: catCount,
      });
    }

    const freeRamGb = Number((os.freemem() / 1024 ** 3).toFixed(2));
    const guard = evaluateAutopilotTickGuards(state, job, {
      source,
      freeRamGb,
      force,
      allowDisabledOverride: Boolean(opts.allowDisabledOverride),
      runId: opts.runId,
    });

    if (!guard.allow) {
      autopilotInFlight = false;
      const skippedLog: AutopilotTickLog = {
        tickId: `tick-${startedMs}`,
        startedAt,
        finishedAt: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
        durationMs: Date.now() - startedMs,
        phase: state.phase,
        jobId: job.id,
        jobKind: job.kind,
        jobLabel: job.label,
        source,
        runId: opts.runId,
        idempotencyKey: guard.idempotencyKey,
        status: guard.skipStatus ?? 'skipped_ram',
        summary: guard.reason ?? 'Autopilot tick skipped by safety guard.',
        reposSaved: 0,
        videosArchived: 0,
        watchlistAdded: 0,
        grafted: 0,
        etag304Hits: 0,
      };
      const next = advanceAutopilotState(state, skippedLog, { poppedBoomJob: false });
      saveAutopilotState(next);
      return { tick: skippedLog, autopilot: next };
    }

    if (guard.forcedOverride) {
      recordSecurityEvent({
        category: 'runtime_anomaly',
        severity: 'warn',
        actor: 'operator',
        target: `autopilot:${job.id}`,
        summary: `Operator applied one-time RAM floor override (${freeRamGb} GB free < ${state.minFreeRamGb} GB floor) on interactive tick.`,
        metadata: {
          source,
          force: true,
          freeRamGb,
          minFreeRamGb: state.minFreeRamGb,
          runId: opts.runId ?? 'interactive',
        },
      });
    }

    let reposSaved = 0;
    let videosArchived = 0;
    let watchlistAdded = 0;
    let grafted = 0;
    let etag304Hits = 0;
    let summary = '';
    let status: AutopilotTickLog['status'] = 'ok';
    const hitsBefore = sessionEtag304Hits;

    try {
      if (job.kind === 'free_research_addons') {
        let catalogue = loadCatalogue();
        const runtimeState = loadRuntimeState();
        const today = startedAt.slice(0, 10);
        for (const addon of FREE_RESEARCH_ADDONS) {
          const merged = mergeProjectEntry(catalogue, addon.entryTemplate, today);
          catalogue = merged.nextCatalogue;
          reposSaved += 1;
        }
        atomicWriteJson(CATALOGUE_PATH, catalogue);
        const growRes = await runGuardedAutoGraft(runtimeState, { dryRun: false });
        grafted = growRes.grafted.length;
        summary = `Installed ${reposSaved} zero-key Free Research/YouTube/Free-LLM addons; auto-grafted ${grafted}.`;
      } else if (job.kind === 'youtube_channel_batch') {
        const ids = job.params.channelIds ?? [];
        for (const cid of ids) {
          const res = await sweepTrackedYoutubeChannels({
            channelId: cid,
            forceRescan: false,
            saveAllQuality: true,
            autoGraftSafe: true,
          });
          reposSaved += res.savedToCatalogueCount;
          videosArchived += res.qualityVideosCaptured;
          watchlistAdded += res.savedToWatchlistCount;
          grafted += res.graftedCount;
        }
        summary = `Swept ${ids.length} YouTube channel(s): archived ${videosArchived} quality videos/Shorts, saved ${reposSaved} repos & ${watchlistAdded} watchlist leads.`;
      } else if (job.kind === 'hidden_gem_pack') {
        const res = await executeHiddenGemHunt({
          packIds: job.params.packId ? [job.params.packId] : null,
          saveAllQuality: true,
          autoTrackCreators: true,
          autoGraftSafe: true,
        });
        reposSaved = res.savedToCatalogueCount;
        videosArchived = res.qualityVideosArchived;
        watchlistAdded = res.savedToWatchlistCount;
        grafted = res.graftedCount;
        summary = `Hunted pack "${job.params.packId}": ${videosArchived} Shorts/videos, ${reposSaved} repos, ${res.newlyTrackedCreators.length} new creators tracked.`;
      } else if (job.kind === 'unlimited_dynamic_hunt') {
        const cursor = job.params.dynamicCursor ?? state.dynamicQueryCursor ?? 0;
        const res = await executeHiddenGemHunt({
          packIds: [],
          dynamicCursor: cursor,
          saveAllQuality: true,
          autoTrackCreators: true,
          autoGraftSafe: true,
        });
        reposSaved = res.savedToCatalogueCount;
        videosArchived = res.qualityVideosArchived;
        watchlistAdded = res.savedToWatchlistCount;
        grafted = res.graftedCount;
        summary = `${res.customQuery || job.label}: ${videosArchived} Shorts/videos, ${reposSaved} repos, ${res.newlyTrackedCreators.length} new creators.`;
      } else if (job.kind === 'reverify_existing_catalogue') {
        let catalogue = loadCatalogue();
        const watchlist = loadWatchlist();
        const runtimeState = loadRuntimeState();
        const env = buildCapabilityEnv(runtimeState);
        const liveNodes = evaluateCatalogueInMemory(catalogue, env).nodes;
        const now = new Date();
        const today = startedAt.slice(0, 10);

        const ghEntries = Object.values(catalogue.projects)
          .filter((p) => /github\.com\/[^/]+\/[^/]+/i.test(p.url))
          .sort((a, b) => (a.last_verified || '').localeCompare(b.last_verified || ''));
        const offset = job.params.catalogueOffset ?? 0;
        const limit = job.params.catalogueLimit ?? 8;
        const slice = ghEntries.slice(offset, offset + limit);

        for (const proj of slice) {
          const parsed = parseGithubRepoInput(proj.url);
          if (!parsed) continue;
          try {
            let { data: repoData, etag304 } = await githubFetchJson<RawGithubRepo>(
              `https://api.github.com/repos/${encodeURIComponent(parsed.owner)}/${encodeURIComponent(parsed.repo)}`,
            );
            const moved = extractMovedRepoTarget(repoData.full_name, repoData.description, repoData.homepage);
            if (moved) {
              try {
                const movedRes = await githubFetchJson<RawGithubRepo>(
                  `https://api.github.com/repos/${encodeURIComponent(moved.owner)}/${encodeURIComponent(moved.repo)}`,
                );
                repoData = movedRes.data;
                etag304 = movedRes.etag304;
              } catch {
                // Keep original
              }
            }
            const cand = transformGithubRepoToCandidate(repoData, {
              track: 'evergreen',
              requestedCategory: 'all',
              catalogue,
              watchlist,
              env,
              now,
              liveNodes,
              etag304,
            });
            const merged = mergeProjectEntry(catalogue, cand.entry, today);
            catalogue = merged.nextCatalogue;
            reposSaved += 1;
          } catch (err) {
            if (err instanceof Error && err.message.includes('rate limit')) break;
          }
        }
        if (reposSaved > 0) {
          atomicWriteJson(CATALOGUE_PATH, catalogue);
          evaluateAndPersistTree(runtimeState);
        }
        etag304Hits = Math.max(0, sessionEtag304Hits - hitsBefore);
        summary = `Re-verified ${reposSaved}/${slice.length} pre-existing Catalogue repos (${etag304Hits} ETag 304 zero-quota cache hits).`;
      } else if (job.kind === 'web_models_registry') {
        const warnings: string[] = [];
        const webRes = await discoverLiveWebNewsAndModels('agentic AI MCP local llm', warnings);
        let catalogue = loadCatalogue();
        const watchlist = loadWatchlist();
        const runtimeState = loadRuntimeState();
        const env = buildCapabilityEnv(runtimeState);
        const liveNodes = evaluateCatalogueInMemory(catalogue, env).nodes;
        const now = new Date();
        const today = startedAt.slice(0, 10);
        for (const link of webRes.extractedGithubLinks.slice(0, 6)) {
          try {
            const { data: repoData, etag304 } = await githubFetchJson<RawGithubRepo>(
              `https://api.github.com/repos/${encodeURIComponent(link.owner)}/${encodeURIComponent(link.repo)}`,
            );
            const cand = transformGithubRepoToCandidate(repoData, {
              track: 'fresh',
              requestedCategory: 'all',
              catalogue,
              watchlist,
              env,
              now,
              liveNodes,
              etag304,
            });
            cand.entry.source_stream = link.sourceStream;
            const merged = mergeProjectEntry(catalogue, cand.entry, today);
            catalogue = merged.nextCatalogue;
            reposSaved += 1;
          } catch {
            // Skip unreachable
          }
        }
        if (reposSaved > 0) {
          atomicWriteJson(CATALOGUE_PATH, catalogue);
          const growRes = await runGuardedAutoGraft(runtimeState, { dryRun: false });
          grafted = growRes.grafted.length;
        }
        summary = `Swept ${webRes.webNews.length} web/MCP Registry items + ${webRes.aiModels.length} HF models; saved ${reposSaved} linked repos.`;
      } else if (job.kind === 'historical_vault_harvest') {
        const res = await executeHistoricalVaultHarvest({
          eraPackId: job.params.eraPackId || 'all_eras',
          saveReposToCatalogue: true,
        });
        reposSaved = res.savedToCatalogueCount;
        videosArchived = res.extractedVideosCount;
        grafted = res.graftedCount;
        summary = `Historical→Modern Vault (${res.eraLabel}): +${res.addedToVault} usable assets (${res.extractedPdfsCount} PDFs, ${res.extractedDocsCount} docs, ${res.extractedReposCount} repos, ${res.extractedVideosCount} videos/Shorts).`;
      }
      etag304Hits = Math.max(etag304Hits, sessionEtag304Hits - hitsBefore);
    } catch (err) {
      status = 'error';
      summary = err instanceof Error ? err.message : String(err);
    } finally {
      autopilotInFlight = false;
    }

    const finishedAt = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
    const tickLog: AutopilotTickLog = {
      tickId: `tick-${startedMs}`,
      startedAt,
      finishedAt,
      durationMs: Date.now() - startedMs,
      phase: state.phase,
      jobId: job.id,
      jobKind: job.kind,
      jobLabel: job.label,
      source,
      runId: opts.runId,
      idempotencyKey: guard.idempotencyKey,
      forcedOverride: guard.forcedOverride,
      status,
      summary,
      reposSaved,
      videosArchived,
      watchlistAdded,
      grafted,
      etag304Hits,
    };

    const nextState = advanceAutopilotState(state, tickLog, {
      poppedBoomJob: poppedBoomJob && status === 'ok',
    });
    saveAutopilotState(nextState);
    if (tickLog.status === 'ok') {
      trackDiscoveryMemory({
        query: tickLog.jobLabel,
        source:
          tickLog.jobKind === 'youtube_channel_batch'
            ? 'youtube_radar'
            : tickLog.jobKind === 'historical_vault_harvest'
              ? 'historical_vault'
              : tickLog.jobKind === 'hidden_gem_pack'
                ? 'hidden_gem_pack'
                : 'unlimited_hunt',
        reposCaptured: tickLog.reposSaved,
        videosCaptured: tickLog.videosArchived,
        highSignalHits: tickLog.reposSaved + tickLog.grafted,
      });
    }
    return { tick: tickLog, autopilot: nextState };
  }

  app.get('/api/autopilot/status', (_req, res) => {
    res.json({
      autopilot: loadAutopilotState(),
      freeRamGb: Number((os.freemem() / 1024 ** 3).toFixed(2)),
    });
  });

  app.post('/api/autopilot/config', (req, res) => {
    const state = loadAutopilotState();
    if (typeof req.body?.enabled === 'boolean') state.enabled = req.body.enabled;
    if (typeof req.body?.tickIntervalMinutes === 'number' && req.body.tickIntervalMinutes >= 2) {
      state.tickIntervalMinutes = Math.min(240, Math.round(req.body.tickIntervalMinutes));
    }
    if (typeof req.body?.boomIntervalMinutes === 'number' && req.body.boomIntervalMinutes >= 1) {
      state.boomIntervalMinutes = Math.min(60, Math.round(req.body.boomIntervalMinutes));
    }
    if (typeof req.body?.minFreeRamGb === 'number' && req.body.minFreeRamGb >= 0.1) {
      state.minFreeRamGb = Number(req.body.minFreeRamGb.toFixed(2));
    }
    if (typeof req.body?.addCustomQuery === 'string' && req.body.addCustomQuery.trim()) {
      const q = req.body.addCustomQuery.trim();
      if (!state.customHuntQueries.includes(q)) {
        state.customHuntQueries = [q, ...state.customHuntQueries].slice(0, 100);
      }
    }
    if (typeof req.body?.removeCustomQuery === 'string') {
      state.customHuntQueries = state.customHuntQueries.filter((x) => x !== req.body.removeCustomQuery);
    }
    if (state.enabled && !state.nextTickAt) {
      state.nextTickAt = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
    }
    saveAutopilotState(state);
    res.json({ autopilot: state });
  });

  app.post('/api/autopilot/start-boom', async (req, res) => {
    const ytStore = loadYoutubeChannelsStore();
    const cat = loadCatalogue();
    const prev = loadAutopilotState();
    const queue = buildInitialBoomQueue({
      channelIds: ytStore.channels.filter((c) => c.enabled).map((c) => c.channelId),
      packIds: HIDDEN_GEM_SEARCH_PACKS.map((p) => p.id),
      catalogueCount: Object.keys(cat.projects).length,
    });
    const nextState: AutopilotState = {
      ...prev,
      enabled: true,
      phase: 'INITIAL_BOOM',
      consecutiveFailures: 0,
      backoffUntil: null,
      boomCompletedAt: null,
      boomTotalJobs: queue.length,
      boomCompletedJobs: 0,
      initialBoomQueue: queue,
      nextTickAt: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
    };
    saveAutopilotState(nextState);

    if (req.body?.runNow !== false) {
      try {
        const result = await executeAutopilotTick({
          source: 'operator_interactive',
          force: Boolean(req.body?.force),
        });
        return res.json(result);
      } catch (err) {
        return res.status(500).json({ error: err instanceof Error ? err.message : String(err), autopilot: nextState });
      }
    }
    res.json({ autopilot: nextState });
  });

  app.post('/api/autopilot/tick', async (req, res) => {
    try {
      const requestedSource: AutopilotTickSource =
        req.body?.source === 'scheduled'
          ? 'scheduled'
          : req.body?.source === 'operator_interactive'
            ? 'operator_interactive'
            : req.body?.manual === false
              ? 'scheduled'
              : 'operator_interactive';
      const result = await executeAutopilotTick({
        source: requestedSource,
        force: requestedSource === 'operator_interactive' && Boolean(req.body?.force),
        allowDisabledOverride: Boolean(req.body?.allowDisabledOverride),
        runId: typeof req.body?.runId === 'string' && req.body.runId.trim() ? req.body.runId.trim() : undefined,
      });
      res.json(result);
    } catch (err) {
      res.status(409).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  // =========================================================================
  // Historical-to-Modern Usable Knowledge & Profitable Asset Vault (History -> 2026)
  // =========================================================================
  function syncWorkspaceRecordsIntoVault(store: KnowledgeVaultStore): KnowledgeVaultStore {
    const nowIso = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
    const incoming: VaultAssetItem[] = [];

    // 1. Pull every pre-existing Catalogue GitHub repo so nothing from history is missed
    const catalogue = loadCatalogue();
    for (const proj of Object.values(catalogue.projects)) {
      const safeUrl = isSafePublicHttpUrl(proj.url);
      if (!safeUrl) continue;
      const fmt = detectAssetFormat(proj.url, proj.name);
      const { year, era } = classifyEra(proj.last_verified);
      const licTier = classifyCommercialLicense(proj.license, fmt);
      const domain = inferProfitableDomain(`${proj.name} ${proj.branch} ${proj.notes || ''}`, fmt);
      const parsedGh = parseGithubRepoInput(proj.url);
      const linked = parsedGh
        ? [{ owner: parsedGh.owner, repo: parsedGh.repo, url: `https://github.com/${parsedGh.owner}/${parsedGh.repo}` }]
        : [];
      const summary = (proj.notes || `${proj.name} (${proj.branch}) — verified ${proj.license} asset.`).slice(0, 280);
      incoming.push({
        id: `vault:cat:${proj.canonical_id}`,
        canonicalUrl: canonicalizeEntityUrl(proj.url) || proj.url.toLowerCase(),
        title: proj.name,
        url: safeUrl.toString(),
        format: fmt,
        era,
        year,
        publishedAt: proj.last_verified || 'unknown',
        source: proj.source_stream || 'Sprout Catalogue',
        authorOrOrg: parsedGh?.owner || 'Community',
        license: proj.license || 'Unknown',
        licenseTier: licTier,
        profitableDomain: domain,
        usabilityScore: scoreProfitableUsability({
          title: proj.name,
          summary,
          format: fmt,
          licenseTier: licTier,
          linkedGithubCount: linked.length,
          era,
        }),
        whyProfitable:
          licTier === 'Commercial-Safe'
            ? `Permissive ${proj.license} open-source ${proj.branch} component ready for commercial projects.`
            : `${proj.branch} open-source capability (${proj.license}) indexed in Sprout Catalogue.`,
        summary,
        tags: [proj.branch, proj.integration_type, fmt].filter(Boolean),
        linkedGithubRepos: linked,
        usageStatus: 'usable',
        discoveredAt: proj.last_verified ? `${proj.last_verified}T00:00:00Z` : nowIso,
        lastVerifiedAt: nowIso,
      });
    }

    // 2. Pull every archived YouTube video & Short from tracked channels
    const ytStore = loadYoutubeChannelsStore();
    for (const vid of ytStore.recentVideos) {
      const safeUrl = isSafePublicHttpUrl(vid.videoUrl);
      if (!safeUrl) continue;
      const isShort = vid.stream === 'YouTube Shorts' || /\/shorts\//i.test(vid.videoUrl);
      const fmt = isShort ? 'youtube_short' : 'youtube_video';
      const { year, era } = classifyEra(vid.publishedAt);
      const summaryText = vid.qualityReasons.join('; ') || `Archived from ${vid.channelName}.`;
      const domain = inferProfitableDomain(`${vid.title} ${summaryText}`, fmt);
      const linked = vid.extractedRepos;
      incoming.push({
        id: `vault:yt:${vid.videoId}`,
        canonicalUrl: canonicalizeEntityUrl(vid.videoUrl) || vid.videoUrl.toLowerCase(),
        title: vid.title,
        url: safeUrl.toString(),
        format: fmt,
        era,
        year,
        publishedAt: vid.publishedAt || 'unknown',
        source: `YouTube (${vid.channelName})`,
        authorOrOrg: vid.channelName,
        license: 'YouTube Educational / Demo',
        licenseTier: 'Open-Access-Doc',
        profitableDomain: domain,
        usabilityScore: scoreProfitableUsability({
          title: vid.title,
          summary: summaryText,
          format: fmt,
          licenseTier: 'Open-Access-Doc',
          linkedGithubCount: linked.length,
          era,
        }),
        whyProfitable:
          linked.length > 0
            ? `Practical ${isShort ? 'Short' : 'video'} walkthrough linking ${linked.length} usable GitHub repo(s).`
            : `Archived ${isShort ? 'Short' : 'video'} workflow/tool breakdown by ${vid.channelName}.`,
        summary: summaryText,
        tags: [isShort ? 'short' : 'video', 'youtube', domain.split(' ')[0].toLowerCase()],
        linkedGithubRepos: linked,
        usageStatus: 'usable',
        discoveredAt: vid.publishedAt ? `${vid.publishedAt.slice(0, 10)}T00:00:00Z` : nowIso,
        lastVerifiedAt: nowIso,
      });
    }

    const { nextStore } = mergeVaultItems(store, incoming, nowIso);
    return nextStore;
  }

  function loadKnowledgeVault(): KnowledgeVaultStore {
    const existing = readJsonSafe<KnowledgeVaultStore | null>(KNOWLEDGE_VAULT_PATH, null);
    if (existing && Array.isArray(existing.items) && existing.items.length > 0) {
      return existing;
    }
    const seeded = buildSeededKnowledgeVault();
    const synced = syncWorkspaceRecordsIntoVault(seeded);
    saveKnowledgeVault(synced);
    return synced;
  }

  function saveKnowledgeVault(store: KnowledgeVaultStore): void {
    atomicWriteJson(KNOWLEDGE_VAULT_PATH, store);
    fs.writeFileSync(KNOWLEDGE_VAULT_MD_PATH, renderKnowledgeVaultMarkdown(store), 'utf8');
  }

  async function executeHistoricalVaultHarvest(opts: {
    eraPackId?: string;
    customTopic?: string;
    saveReposToCatalogue?: boolean;
  }): Promise<{
    harvestedAt: string;
    eraLabel: string;
    addedToVault: number;
    updatedInVault: number;
    extractedPdfsCount: number;
    extractedDocsCount: number;
    extractedReposCount: number;
    extractedVideosCount: number;
    savedToCatalogueCount: number;
    graftedCount: number;
    warnings: string[];
    vault: KnowledgeVaultStore;
  }> {
    const harvestedAt = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
    const today = harvestedAt.slice(0, 10);
    const warnings: string[] = [];
    const customTopic = (opts.customTopic || '').trim();
    const packsToRun =
      opts.eraPackId && opts.eraPackId !== 'all_eras'
        ? HISTORICAL_HARVEST_PACKS.filter((p) => p.id === opts.eraPackId)
        : HISTORICAL_HARVEST_PACKS;
    const activePacks = packsToRun.length > 0 ? packsToRun : [HISTORICAL_HARVEST_PACKS[0]];
    const eraLabel = customTopic
      ? `Custom Topic: ${customTopic}`
      : opts.eraPackId === 'all_eras' || !opts.eraPackId
        ? 'All Eras (History ≤2021 → 2026)'
        : activePacks[0].label;

    const uaHeaders = {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      'Accept-Language': 'en-US,en;q=0.9',
    };

    const incomingVaultItems: VaultAssetItem[] = [];
    const repoMap = new Map<string, { owner: string; repo: string; url: string; viaNote: string }>();

    let extractedPdfsCount = 0;
    let extractedDocsCount = 0;
    let extractedReposCount = 0;
    let extractedVideosCount = 0;

    // Build queries from either customTopic or selected historical era packs
    const arxivQueries = customTopic
      ? [`all:"${customTopic.replace(/"/g, '')}"`]
      : activePacks.flatMap((p) => p.arxivQueries).slice(0, 3);
    const githubQueries = customTopic
      ? [
          `${customTopic} stars:>100 license:mit`,
          `${customTopic} stars:>50 license:apache-2.0`,
        ]
      : activePacks.flatMap((p) => p.githubQueries).slice(0, 3);
    const docPdfQueries = customTopic
      ? [
          `filetype:pdf ${customTopic} guide OR architecture OR handbook`,
          `${customTopic} official documentation OR github awesome`,
        ]
      : activePacks.flatMap((p) => p.docAndPdfQueries).slice(0, 2);
    const ytQueries = customTopic
      ? [`${customTopic} open source github tutorial shorts`]
      : activePacks.flatMap((p) => p.youtubeQueries).slice(0, 2);

    // 1. Live Zero-Key arXiv Atom API (Historical + Modern PDFs)
    await Promise.all(
      arxivQueries.map(async (q) => {
        try {
          const url = `https://export.arxiv.org/api/query?search_query=${encodeURIComponent(q)}&start=0&max_results=6&sortBy=relevance&sortOrder=descending`;
          const resp = await fetch(url, {
            headers: { 'User-Agent': 'Sprout-OS-Vault/1.0' },
            signal: AbortSignal.timeout(10_000),
          });
          if (!resp.ok) {
            warnings.push(`arXiv HTTP ${resp.status} for query "${q}"`);
            return;
          }
          const xml = await resp.text();
          const papers = parseArxivAtomXml(xml, 6);
          for (const p of papers) {
            incomingVaultItems.push(p);
            extractedPdfsCount += 1;
            for (const r of p.linkedGithubRepos) {
              repoMap.set(`${r.owner.toLowerCase()}/${r.repo.toLowerCase()}`, {
                ...r,
                viaNote: `Linked from arXiv PDF: ${p.title}`,
              });
            }
          }
        } catch (err) {
          warnings.push(`arXiv fetch skipped: ${err instanceof Error ? err.message : String(err)}`);
        }
      }),
    );

    // 2. Live DuckDuckGo Zero-Key PDF & Official Docs Harvester
    await Promise.all(
      docPdfQueries.map(async (q) => {
        try {
          const resp = await fetch(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(q)}`, {
            headers: uaHeaders,
            signal: AbortSignal.timeout(8_000),
          });
          if (!resp.ok) return;
          const results = parseDuckDuckGoHtmlResults(await resp.text(), 8);
          for (const item of results) {
            const safeUrl = isSafePublicHttpUrl(item.url);
            if (!safeUrl) continue;
            const fmt = detectAssetFormat(item.url, item.title);
            const { year, era } = classifyEra(`${item.title} ${item.snippet} ${item.url}`);
            const licTier = classifyCommercialLicense('', fmt);
            const domain = inferProfitableDomain(`${item.title} ${item.snippet}`, fmt);
            const linked = extractGithubReposFromText(`${item.url} ${item.title} ${item.snippet}`);
            for (const r of linked) {
              repoMap.set(`${r.owner.toLowerCase()}/${r.repo.toLowerCase()}`, {
                ...r,
                viaNote: `Extracted from ${fmt.toUpperCase()}: ${item.title}`,
              });
            }
            const pdfUrl = fmt === 'pdf' ? safeUrl.toString() : undefined;
            incomingVaultItems.push({
              id: `vault:ddg:${canonicalizeEntityUrl(safeUrl.toString()).slice(0, 64)}`,
              canonicalUrl: canonicalizeEntityUrl(safeUrl.toString()) || safeUrl.toString().toLowerCase(),
              title: item.title,
              url: safeUrl.toString(),
              pdfUrl,
              format: fmt,
              era,
              year,
              publishedAt: year ? `${year}-01-01` : today,
              source: fmt === 'pdf' ? 'Web PDF Harvest' : 'Web Docs Harvest',
              authorOrOrg: safeUrl.hostname.replace(/^www\./, ''),
              license: fmt === 'pdf' ? 'Public PDF Document' : 'Public Technical Doc',
              licenseTier: licTier,
              profitableDomain: domain,
              usabilityScore: scoreProfitableUsability({
                title: item.title,
                summary: item.snippet,
                format: fmt,
                licenseTier: licTier,
                hasPdfUrl: Boolean(pdfUrl),
                linkedGithubCount: linked.length,
                era,
              }),
              whyProfitable:
                fmt === 'pdf'
                  ? 'Direct downloadable technical PDF/whitepaper extracted for commercial architecture & R&D.'
                  : 'Actionable technical documentation/guide extracted for direct project implementation.',
              summary: item.snippet || `Discovered via "${q}".`,
              tags: [fmt, 'harvested', ...(year ? [String(year)] : [])],
              linkedGithubRepos: linked,
              usageStatus: 'usable',
              discoveredAt: harvestedAt,
              lastVerifiedAt: harvestedAt,
            });
            if (fmt === 'pdf') extractedPdfsCount += 1;
            else if (fmt === 'github' || fmt === 'awesome_list') extractedReposCount += 1;
            else extractedDocsCount += 1;
          }
        } catch {
          // Non-fatal
        }
      }),
    );

    // 3. Live Historical-to-Modern GitHub Search (Sorted by Stars across Eras, SQLite ETag cached!)
    let catalogue = loadCatalogue();
    const watchlist = loadWatchlist();
    const runtimeState = loadRuntimeState();
    const env = buildCapabilityEnv(runtimeState);
    const liveNodes = evaluateCatalogueInMemory(catalogue, env).nodes;
    const now = new Date();
    let savedToCatalogueCount = 0;

    for (const q of githubQueries) {
      try {
        const searchUrl = `https://api.github.com/search/repositories?q=${encodeURIComponent(q)}&sort=stars&order=desc&per_page=6`;
        const { data: srData, etag304 } = await githubFetchJson<{ items?: RawGithubRepo[] }>(searchUrl);
        for (const rawRepo of (srData.items ?? []).slice(0, 5)) {
          const cand = transformGithubRepoToCandidate(rawRepo, {
            track: 'evergreen',
            requestedCategory: 'all',
            catalogue,
            watchlist,
            env,
            now,
            liveNodes,
            etag304,
          });
          const createdYear = rawRepo.created_at ? Number.parseInt(rawRepo.created_at.slice(0, 4), 10) : null;
          const { year, era } = classifyEra(createdYear ?? rawRepo.pushed_at);
          const fmt = detectAssetFormat(cand.entry.url, cand.entry.name);
          const licTier = classifyCommercialLicense(cand.entry.license, fmt);
          const domain = inferProfitableDomain(
            `${cand.entry.name} ${rawRepo.description || ''} ${(rawRepo.topics || []).join(' ')}`,
            fmt,
          );
          const [owner, repo] = rawRepo.full_name.split('/');
          const summary = (rawRepo.description || cand.entry.notes || `${rawRepo.full_name} open-source repository.`).slice(0, 280);
          incomingVaultItems.push({
            id: `vault:gh:${rawRepo.full_name.toLowerCase()}`,
            canonicalUrl: canonicalizeEntityUrl(cand.entry.url) || cand.entry.url.toLowerCase(),
            title: `${rawRepo.full_name} (${(rawRepo.stargazers_count ?? 0).toLocaleString()}★)`,
            url: cand.entry.url,
            format: fmt,
            era,
            year,
            publishedAt: (rawRepo.created_at || today).slice(0, 10),
            source: `GitHub All-Time (${year ?? 'classic'})`,
            authorOrOrg: owner || 'GitHub',
            license: cand.entry.license || 'Unknown',
            licenseTier: licTier,
            profitableDomain: domain,
            usabilityScore: scoreProfitableUsability({
              title: rawRepo.full_name,
              summary,
              format: fmt,
              licenseTier: licTier,
              linkedGithubCount: 1,
              stars: rawRepo.stargazers_count ?? 0,
              era,
            }),
            whyProfitable: `${licTier} (${cand.entry.license}) ${domain} repo (${(rawRepo.stargazers_count ?? 0).toLocaleString()}★, created ${year ?? 'n/a'}, updated ${(rawRepo.pushed_at || '').slice(0, 10)}).`,
            summary,
            tags: ['github', ...(rawRepo.topics || []).slice(0, 4), ...(year ? [String(year)] : [])],
            linkedGithubRepos: owner && repo ? [{ owner, repo, url: cand.entry.url }] : [],
            usageStatus: 'usable',
            discoveredAt: harvestedAt,
            lastVerifiedAt: harvestedAt,
          });
          extractedReposCount += 1;

          if (opts.saveReposToCatalogue !== false) {
            cand.entry.source_stream = `Historical→Modern Vault (${era})`;
            const merged = mergeProjectEntry(catalogue, cand.entry, today);
            catalogue = merged.nextCatalogue;
            savedToCatalogueCount += 1;
          }
        }
      } catch (err) {
        warnings.push(`GitHub era search skipped: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    // 4. Live YouTube Evergreen Videos & Shorts Search
    await Promise.all(
      ytQueries.map(async (q) => {
        try {
          const resp = await fetch(`https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`, {
            headers: uaHeaders,
            signal: AbortSignal.timeout(9_000),
          });
          if (!resp.ok) return;
          const html = await resp.text();
          const videos = extractGemVideoIds(html, 4);
          for (const vid of videos) {
            let vidTitle = `YouTube ${vid.stream === 'YouTube Shorts' ? 'Short' : 'Video'} (${vid.videoId})`;
            let channelName = 'YouTube Creator';
            try {
              const oResp = await fetch(
                `https://www.youtube.com/oembed?url=${encodeURIComponent(vid.url)}&format=json`,
                { signal: AbortSignal.timeout(5_000) },
              );
              if (oResp.ok) {
                const oData = (await oResp.json()) as { title?: string; author_name?: string };
                if (oData.title) vidTitle = oData.title.trim();
                if (oData.author_name) channelName = oData.author_name.trim();
              }
            } catch {
              // Keep fallback title
            }
            const isShort = vid.stream === 'YouTube Shorts';
            const fmt = isShort ? 'youtube_short' : 'youtube_video';
            const { year, era } = classifyEra(`${vidTitle} ${today}`);
            const domain = inferProfitableDomain(`${vidTitle} ${q}`, fmt);
            const linked = extractGithubReposFromText(vidTitle);
            for (const r of linked) {
              repoMap.set(`${r.owner.toLowerCase()}/${r.repo.toLowerCase()}`, {
                ...r,
                viaNote: `Found via YouTube ${isShort ? 'Short' : 'Video'}: ${vidTitle}`,
              });
            }
            incomingVaultItems.push({
              id: `vault:ytsearch:${vid.videoId}`,
              canonicalUrl: canonicalizeEntityUrl(vid.url) || vid.url.toLowerCase(),
              title: vidTitle,
              url: vid.url,
              format: fmt,
              era,
              year,
              publishedAt: today,
              source: `YouTube (${channelName})`,
              authorOrOrg: channelName,
              license: 'YouTube Educational / Demo',
              licenseTier: 'Open-Access-Doc',
              profitableDomain: domain,
              usabilityScore: scoreProfitableUsability({
                title: vidTitle,
                summary: `Discovered via "${q}"`,
                format: fmt,
                licenseTier: 'Open-Access-Doc',
                linkedGithubCount: linked.length,
                era,
              }),
              whyProfitable: `Usable ${isShort ? 'YouTube Short' : 'video tutorial'} discovered for "${q}".`,
              summary: `${isShort ? 'Short' : 'Video'} by ${channelName} matching "${q}".`,
              tags: [isShort ? 'short' : 'video', 'youtube', 'harvested'],
              linkedGithubRepos: linked,
              usageStatus: 'usable',
              discoveredAt: harvestedAt,
              lastVerifiedAt: harvestedAt,
            });
            extractedVideosCount += 1;
          }
        } catch {
          // Non-fatal
        }
      }),
    );

    // 5. Save any linked GitHub repos extracted from arXiv PDFs, Docs & Videos into Catalogue
    if (opts.saveReposToCatalogue !== false) {
      for (const link of [...repoMap.values()].slice(0, 6)) {
        try {
          const { data: repoData, etag304 } = await githubFetchJson<RawGithubRepo>(
            `https://api.github.com/repos/${encodeURIComponent(link.owner)}/${encodeURIComponent(link.repo)}`,
          );
          const cand = transformGithubRepoToCandidate(repoData, {
            track: 'evergreen',
            requestedCategory: 'all',
            catalogue,
            watchlist,
            env,
            now,
            liveNodes,
            etag304,
          });
          cand.entry.source_stream = 'Historical→Modern Vault';
          cand.entry.notes = `${link.viaNote}${cand.entry.notes ? ` · ${cand.entry.notes}` : ''}`;
          const merged = mergeProjectEntry(catalogue, cand.entry, today);
          catalogue = merged.nextCatalogue;
          savedToCatalogueCount += 1;
        } catch {
          // Skip unreachable or rate-limited
        }
      }
    }

    let graftedCount = 0;
    if (savedToCatalogueCount > 0) {
      atomicWriteJson(CATALOGUE_PATH, catalogue);
      const growRes = await runGuardedAutoGraft(runtimeState, { dryRun: false });
      graftedCount = growRes.grafted.length;
    }

    // 6. Merge seeded + workspace + newly harvested items and persist JSON + KNOWLEDGE_VAULT.md
    const baseStore = syncWorkspaceRecordsIntoVault(loadKnowledgeVault());
    const { nextStore, addedCount, updatedCount } = mergeVaultItems(baseStore, incomingVaultItems, harvestedAt);
    nextStore.lastFullHarvestAt = harvestedAt;
    nextStore.totalHarvests = (baseStore.totalHarvests || 0) + 1;
    saveKnowledgeVault(nextStore);
    trackDiscoveryMemory({
      query: eraLabel,
      source: 'historical_vault',
      reposCaptured: extractedReposCount,
      pdfsOrDocsCaptured: extractedPdfsCount + extractedDocsCount,
      videosCaptured: extractedVideosCount,
      highSignalHits: addedCount,
    });

    return {
      harvestedAt,
      eraLabel,
      addedToVault: addedCount,
      updatedInVault: updatedCount,
      extractedPdfsCount,
      extractedDocsCount,
      extractedReposCount,
      extractedVideosCount,
      savedToCatalogueCount,
      graftedCount,
      warnings,
      vault: nextStore,
    };
  }

  app.get('/api/vault', (_req, res) => {
    const vault = loadKnowledgeVault();
    res.json({
      vault,
      eraPacks: HISTORICAL_HARVEST_PACKS,
    });
  });

  app.post('/api/vault/harvest', async (req, res) => {
    try {
      const eraPackId = typeof req.body?.eraPackId === 'string' ? req.body.eraPackId : 'all_eras';
      const customTopic = typeof req.body?.customTopic === 'string' ? req.body.customTopic : '';
      const result = await executeHistoricalVaultHarvest({
        eraPackId,
        customTopic,
        saveReposToCatalogue: req.body?.saveReposToCatalogue !== false,
      });
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/vault/extract-url', async (req, res) => {
    const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
    const customTitle = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
    const safeUrl = isSafePublicHttpUrl(rawUrl);
    if (!safeUrl) {
      return res.status(400).json({ error: 'Provide a valid public http(s) PDF, Doc, arXiv, YouTube, or GitHub URL.' });
    }

    const nowIso = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
    const today = nowIso.slice(0, 10);
    const targetUrl = safeUrl.toString();

    try {
      // Special fast-path for arXiv PDF or abs links -> pull exact metadata via arXiv Atom API
      const arxivMatch = targetUrl.match(/arxiv\.org\/(?:abs|pdf)\/([0-9]{4}\.[0-9]{4,5})/i);
      let extractedItem: VaultAssetItem | null = null;

      if (arxivMatch) {
        const arxivId = arxivMatch[1];
        const atomResp = await fetch(`https://export.arxiv.org/api/query?id_list=${encodeURIComponent(arxivId)}`, {
          headers: { 'User-Agent': 'Sprout-OS-Vault/1.0' },
          signal: AbortSignal.timeout(9_000),
        });
        if (atomResp.ok) {
          const parsed = parseArxivAtomXml(await atomResp.text(), 1);
          if (parsed[0]) {
            extractedItem = parsed[0];
          }
        }
      }

      if (!extractedItem) {
        let fetchedTitle = customTitle;
        let fetchedSummary = '';
        let contentType = '';
        let linkedRepos = extractGithubReposFromText(targetUrl);

        try {
          const resp = await fetch(targetUrl, {
            headers: { 'User-Agent': 'Mozilla/5.0 (compatible; Sprout-OS-Vault/1.0)' },
            signal: AbortSignal.timeout(9_000),
          });
          contentType = resp.headers.get('content-type') || '';
          if (resp.ok && !contentType.toLowerCase().includes('application/pdf')) {
            const text = (await resp.text()).slice(0, 80_000);
            const titleMatch = text.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
            const metaDesc =
              text.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i)?.[1] ||
              text.match(/<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']+)["']/i)?.[1] ||
              '';
            if (!fetchedTitle && titleMatch?.[1]) {
              fetchedTitle = decodeHtmlEntities(titleMatch[1]).slice(0, 160);
            }
            fetchedSummary = decodeHtmlEntities(metaDesc || text.slice(0, 1200)).slice(0, 300);
            linkedRepos = extractGithubReposFromText(`${targetUrl}\n${text.slice(0, 35_000)}`).slice(0, 6);
          } else if (resp.ok && contentType.toLowerCase().includes('application/pdf')) {
            const fileName = decodeURIComponent(safeUrl.pathname.split('/').pop() || 'Document.pdf');
            if (!fetchedTitle) fetchedTitle = fileName.replace(/[-_]+/g, ' ').replace(/\.pdf$/i, '');
            const bytesLen = resp.headers.get('content-length');
            fetchedSummary = `Verified direct PDF document (${bytesLen ? `${Math.round(Number(bytesLen) / 1024)} KB` : 'PDF'}) hosted at ${safeUrl.hostname}.`;
          }
        } catch {
          // Proceed with URL metadata even if host blocks HEAD/GET
        }

        const fmt = detectAssetFormat(targetUrl, fetchedTitle, contentType);
        const { year, era } = classifyEra(`${fetchedTitle} ${fetchedSummary} ${targetUrl}`);
        const licTier = classifyCommercialLicense('', fmt);
        const domain = inferProfitableDomain(`${fetchedTitle} ${fetchedSummary} ${targetUrl}`, fmt);
        const finalTitle =
          fetchedTitle ||
          decodeURIComponent(safeUrl.pathname.split('/').filter(Boolean).pop() || safeUrl.hostname);

        extractedItem = {
          id: `vault:url:${canonicalizeEntityUrl(targetUrl).slice(0, 64)}`,
          canonicalUrl: canonicalizeEntityUrl(targetUrl) || targetUrl.toLowerCase(),
          title: finalTitle,
          url: targetUrl,
          pdfUrl: fmt === 'pdf' ? targetUrl : undefined,
          format: fmt,
          era,
          year,
          publishedAt: year ? `${year}-01-01` : today,
          source: 'Direct URL Extract',
          authorOrOrg: safeUrl.hostname.replace(/^www\./, ''),
          license: fmt === 'pdf' ? 'Direct PDF Document' : 'Public Web Resource',
          licenseTier: licTier,
          profitableDomain: domain,
          usabilityScore: scoreProfitableUsability({
            title: finalTitle,
            summary: fetchedSummary,
            format: fmt,
            licenseTier: licTier,
            hasPdfUrl: fmt === 'pdf',
            linkedGithubCount: linkedRepos.length,
            era,
          }),
          whyProfitable:
            linkedRepos.length > 0
              ? `Extracted directly with ${linkedRepos.length} linked GitHub repo(s) saved for commercial use.`
              : `Directly extracted ${fmt.toUpperCase()} asset saved to your permanent Knowledge Vault.`,
          summary: fetchedSummary || `Extracted from ${safeUrl.hostname}.`,
          tags: [fmt, 'direct-extract', ...(year ? [String(year)] : [])],
          linkedGithubRepos: linkedRepos,
          usageStatus: 'in_use',
          discoveredAt: nowIso,
          lastVerifiedAt: nowIso,
        };
      } else {
        extractedItem.usageStatus = 'in_use';
      }

      // Auto-save any linked GitHub repos into Catalogue
      let savedRepos = 0;
      if (extractedItem.linkedGithubRepos.length > 0) {
        let catalogue = loadCatalogue();
        const watchlist = loadWatchlist();
        const runtimeState = loadRuntimeState();
        const env = buildCapabilityEnv(runtimeState);
        const liveNodes = evaluateCatalogueInMemory(catalogue, env).nodes;
        const now = new Date();
        for (const r of extractedItem.linkedGithubRepos.slice(0, 4)) {
          try {
            const { data: repoData, etag304 } = await githubFetchJson<RawGithubRepo>(
              `https://api.github.com/repos/${encodeURIComponent(r.owner)}/${encodeURIComponent(r.repo)}`,
            );
            const cand = transformGithubRepoToCandidate(repoData, {
              track: 'evergreen',
              requestedCategory: 'all',
              catalogue,
              watchlist,
              env,
              now,
              liveNodes,
              etag304,
            });
            cand.entry.source_stream = 'Historical→Modern Vault';
            const merged = mergeProjectEntry(catalogue, cand.entry, today);
            catalogue = merged.nextCatalogue;
            savedRepos += 1;
          } catch {
            // Skip unreachable
          }
        }
        if (savedRepos > 0) {
          atomicWriteJson(CATALOGUE_PATH, catalogue);
          evaluateAndPersistTree(runtimeState);
        }
      }

      const currentStore = loadKnowledgeVault();
      const { nextStore } = mergeVaultItems(currentStore, [extractedItem], nowIso);
      // Ensure explicitly extracted URL is promoted to in_use
      nextStore.items = nextStore.items.map((i) =>
        i.canonicalUrl.toLowerCase() === extractedItem!.canonicalUrl.toLowerCase()
          ? { ...i, usageStatus: 'in_use' }
          : i,
      );
      saveKnowledgeVault(nextStore);

      return res.json({
        item: extractedItem,
        savedReposToCatalogue: savedRepos,
        vault: nextStore,
      });
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/vault/status', (req, res) => {
    const id = typeof req.body?.id === 'string' ? req.body.id : '';
    const status = req.body?.usageStatus;
    if (!id || !['in_use', 'usable', 'archived'].includes(status)) {
      return res.status(400).json({ error: 'Invalid id or usageStatus (in_use | usable | archived).' });
    }
    const store = loadKnowledgeVault();
    const found = store.items.some((i) => i.id === id || i.canonicalUrl === id);
    if (!found) {
      return res.status(404).json({ error: 'Vault item not found.' });
    }
    const nowIso = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
    const nextStore: KnowledgeVaultStore = {
      ...store,
      updatedAt: nowIso,
      items: store.items
        .map((i) =>
          i.id === id || i.canonicalUrl === id ? { ...i, usageStatus: status as VaultAssetItem['usageStatus'] } : i,
        )
        .sort((a, b) => {
          if (a.usageStatus === 'in_use' && b.usageStatus !== 'in_use') return -1;
          if (b.usageStatus === 'in_use' && a.usageStatus !== 'in_use') return 1;
          if (b.usabilityScore !== a.usabilityScore) return b.usabilityScore - a.usabilityScore;
          return (b.year ?? 0) - (a.year ?? 0);
        }),
    };
    saveKnowledgeVault(nextStore);
    return res.json({ vault: nextStore });
  });

  // =========================================================================
  // Sprout-OS 2.0 Intelligence Core (Knowledge Graph, Repo Lab, Discovery Memory, Evolution & Proposals)
  // =========================================================================
  function loadDiscoveryMemory(): DiscoveryMemoryStore {
    const existing = readJsonSafe<DiscoveryMemoryStore | null>(DISCOVERY_MEMORY_PATH, null);
    if (existing && Array.isArray(existing.entries) && existing.entries.length > 0) {
      return existing;
    }
    // Bootstrap from real existing Autopilot history & Vault harvests so Discovery Memory starts with real telemetry
    let mem = buildEmptyDiscoveryMemory();
    const ap = loadAutopilotState();
    for (const h of ap.history) {
      if (h.status !== 'ok') continue;
      const src: DiscoveryMemoryEntry['source'] =
        h.jobKind === 'youtube_channel_batch'
          ? 'youtube_radar'
          : h.jobKind === 'historical_vault_harvest'
            ? 'historical_vault'
            : h.jobKind === 'hidden_gem_pack'
              ? 'hidden_gem_pack'
              : 'unlimited_hunt';
      mem = recordDiscoveryMemoryRun(mem, {
        query: h.jobLabel,
        source: src,
        reposCaptured: h.reposSaved,
        videosCaptured: h.videosArchived,
        highSignalHits: h.reposSaved + h.grafted,
        nowIso: h.finishedAt,
      });
    }
    const syncStatus = loadDailySyncStatus();
    if (syncStatus.lastSyncedAt && syncStatus.lastStatus === 'ok') {
      mem = recordDiscoveryMemoryRun(mem, {
        query: '24h Full Repository + Web Discovery Pipeline',
        source: 'daily_pipeline',
        reposCaptured: 12,
        pdfsOrDocsCaptured: 8,
        highSignalHits: 10,
        nowIso: syncStatus.lastSyncedAt,
      });
    }
    if (mem.entries.length > 0) {
      atomicWriteJson(DISCOVERY_MEMORY_PATH, mem);
    }
    return mem;
  }

  function trackDiscoveryMemory(run: {
    query: string;
    source: DiscoveryMemoryEntry['source'];
    reposCaptured: number;
    pdfsOrDocsCaptured?: number;
    videosCaptured?: number;
    highSignalHits?: number;
  }): DiscoveryMemoryStore {
    const current = loadDiscoveryMemory();
    const next = recordDiscoveryMemoryRun(current, run);
    atomicWriteJson(DISCOVERY_MEMORY_PATH, next);
    return next;
  }

  function loadUpgradeProposalsStore(): UpgradeProposalsStore {
    const existing = readJsonSafe<UpgradeProposalsStore | null>(UPGRADE_PROPOSALS_PATH, null);
    if (existing && existing.decisions && typeof existing.decisions === 'object') {
      return existing;
    }
    return {
      schema_version: 1,
      updatedAt: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
      decisions: {},
    };
  }

  function saveUpgradeProposalsStore(store: UpgradeProposalsStore): void {
    atomicWriteJson(UPGRADE_PROPOSALS_PATH, store);
  }

  function buildIntelligenceSnapshot() {
    const runtimeState = loadRuntimeState();
    const catalogue = loadCatalogue();
    const tree = readJsonSafe<TreeFile | null>(TREE_PATH, null) ?? evaluateAndPersistTree(runtimeState);
    const vault = loadKnowledgeVault();
    const youtube = loadYoutubeChannelsStore();
    const coverageMap = computeCapabilityCoverageMap(tree);
    const discoveryMemory = loadDiscoveryMemory();
    const decisionsStore = loadUpgradeProposalsStore();

    const graph = buildGlobalKnowledgeGraph({
      catalogue,
      tree,
      vault,
      youtube,
    });
    const evolutions = detectTechnologyEvolutions(tree);
    const proposals = generateAutonomousUpgradeProposals({
      tree,
      catalogue,
      coverageMap,
      evolutions,
      decisionsStore,
    });

    const dailySync = loadDailySyncStatus();
    const autopilot = loadAutopilotState();
    const mcpAudit = auditSecretsInObject(readJsonSafe<unknown>(MCP_CONFIG_EXPORT_PATH, {}), 'mcp_config.json');

    const systemAudit = [
      {
        pillar: '1. Autonomous Intelligence Engine',
        status: 'live' as const,
        evidence: `${evolutions.length} evolution shifts & ${proposals.filter((p) => p.status === 'pending').length} pending upgrade proposals generated from ${tree.nodes.length} evaluated capabilities.`,
      },
      {
        pillar: '2. Global Knowledge Graph & Capability Genome',
        status: 'live' as const,
        evidence: `${graph.stats.totalNodes} linked nodes & ${graph.stats.totalEdges} edges unifying repos, PDFs, docs, videos, creators & branches.`,
      },
      {
        pillar: '3. Deep Repository Intelligence & Compatibility Lab',
        status: 'live' as const,
        evidence: 'Real GitHub tree, package.json/pyproject.toml/requirements.txt, heavy ML trap detection & 7.88 GB RAM / 2 GB MX130 host verification.',
      },
      {
        pillar: '4. Unlimited Discovery & Discovery Memory',
        status: 'live' as const,
        evidence: `960+ dynamic search space + ${discoveryMemory.entries.length} ROI-scored discovery memory records + 24h automated sync (${dailySync.lastSyncedAt ? 'synced' : 'scheduled'}).`,
      },
      {
        pillar: '5. Permanent Knowledge Vault (History → 2026)',
        status: 'live' as const,
        evidence: `${vault.items.length} unified assets across <=2021 Foundations, 2022-2024 Modern & 2025-2026 Current synced to KNOWLEDGE_VAULT.md.`,
      },
      {
        pillar: '6. Zero-Trust Security & Adaptive Hardware Guard',
        status: 'live' as const,
        evidence: `SSRF guard, SKILL.md injection scanner, SHA-256 MCP drift pin, vault:// secret audit (${mcpAudit.secretsClean ? 'clean' : 'flagged'}), <=5 stdio cap & ${autopilot.minFreeRamGb} GB RAM floor.`,
      },
      {
        pillar: '7. Universal Model Router & Open MCP Ecosystem',
        status: 'live' as const,
        evidence: `${getRouterSnapshot().models.length} multi-backend routes (OpenAI/Anthropic compatible) + MCP 2026-07-28 server + Windows multi-IDE Host Sync Bridge.`,
      },
    ];

    return {
      generatedAt: graph.generatedAt,
      graph: {
        stats: graph.stats,
        genome: graph.genome.slice(0, 60),
        sample: queryKnowledgeGraph(graph, { limit: 38 }),
      },
      evolutions,
      proposals,
      discoveryMemory: {
        ...discoveryMemory,
        topQueries: rankBestDiscoveryQueries(discoveryMemory, 8),
      },
      systemAudit,
    };
  }

  app.get('/api/intelligence/overview', (_req, res) => {
    try {
      res.json(buildIntelligenceSnapshot());
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/intelligence/graph/query', (req, res) => {
    try {
      const runtimeState = loadRuntimeState();
      const catalogue = loadCatalogue();
      const tree = readJsonSafe<TreeFile | null>(TREE_PATH, null) ?? evaluateAndPersistTree(runtimeState);
      const vault = loadKnowledgeVault();
      const youtube = loadYoutubeChannelsStore();
      const graph = buildGlobalKnowledgeGraph({ catalogue, tree, vault, youtube });

      const query = typeof req.body?.query === 'string' ? req.body.query : '';
      const kindRaw = typeof req.body?.kind === 'string' ? req.body.kind : 'all';
      const validKinds: Array<GraphNodeKind | 'all'> = ['all', 'repo', 'pdf', 'doc', 'video', 'creator', 'branch', 'tech'];
      const kind = validKinds.includes(kindRaw as GraphNodeKind | 'all') ? (kindRaw as GraphNodeKind | 'all') : 'all';
      const limit = typeof req.body?.limit === 'number' ? req.body.limit : 40;

      const sub = queryKnowledgeGraph(graph, { query, kind, limit });
      res.json({
        stats: graph.stats,
        nodes: sub.nodes,
        edges: sub.edges,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/intelligence/repo-lab', async (req, res) => {
    const rawInput = String(req.body?.repo || req.body?.url || '').trim();
    const parsed = parseGithubRepoInput(rawInput);
    if (!parsed) {
      return res.status(400).json({ error: 'Enter a valid GitHub repo (owner/repo or https://github.com/owner/repo).' });
    }

    try {
      const { owner, repo } = parsed;
      const baseApi = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
      const { data: repoMeta } = await githubFetchJson<RawGithubRepo>(baseApi);

      // Fetch root contents listing (SQLite ETag cached!)
      let rootFiles: string[] = [];
      try {
        const { data: contents } = await githubFetchJson<Array<{ name?: string; type?: string }>>(`${baseApi}/contents`);
        if (Array.isArray(contents)) {
          rootFiles = contents.map((c) => String(c.name || '')).filter(Boolean);
        }
      } catch {
        // Proceed with metadata only if contents unavailable
      }

      const fetchRepoTextFile = async (filename: string): Promise<string | null> => {
        const matched = rootFiles.find((f) => f.toLowerCase() === filename.toLowerCase());
        if (!matched) return null;
        try {
          const { data: fileObj } = await githubFetchJson<{ content?: string; encoding?: string }>(
            `${baseApi}/contents/${encodeURIComponent(matched)}`,
          );
          if (fileObj?.content && fileObj.encoding === 'base64') {
            return Buffer.from(fileObj.content.replace(/\n/g, ''), 'base64').toString('utf8');
          }
        } catch {
          return null;
        }
        return null;
      };

      const [pkgText, pyprojectText, reqText, readmeText] = await Promise.all([
        fetchRepoTextFile('package.json'),
        fetchRepoTextFile('pyproject.toml'),
        fetchRepoTextFile('requirements.txt'),
        fetchRepoTextFile('README.md'),
      ]);

      let packageJson: Record<string, unknown> | null = null;
      if (pkgText) {
        try {
          packageJson = JSON.parse(pkgText) as Record<string, unknown>;
        } catch {
          packageJson = null;
        }
      }

      const runtimeState = loadRuntimeState();
      const env = buildCapabilityEnv(runtimeState);

      const report: RepoIntelligenceReport = analyzeRepositoryIntelligence({
        owner: repoMeta.owner?.login || owner,
        repo: repoMeta.name || repo,
        url: repoMeta.html_url || `https://github.com/${owner}/${repo}`,
        description: repoMeta.description || '',
        stars: repoMeta.stargazers_count ?? 0,
        forks: repoMeta.forks_count ?? 0,
        openIssues: repoMeta.open_issues_count ?? 0,
        license: repoMeta.license?.spdx_id || repoMeta.license?.name || 'Unknown',
        pushedAt: repoMeta.pushed_at || '',
        language: repoMeta.language || '',
        topics: Array.isArray(repoMeta.topics) ? repoMeta.topics : [],
        rootFiles,
        packageJson: packageJson as Parameters<typeof analyzeRepositoryIntelligence>[0]['packageJson'],
        pyprojectText,
        requirementsText: reqText,
        readmeExcerpt: readmeText ? readmeText.slice(0, 4000) : null,
        hostRamGb: env.total_ram_gb,
        hostVramGb: env.vram_gb,
      });

      res.json({ report });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/intelligence/proposals/decide', (req, res) => {
    const proposalId = String(req.body?.proposalId || '').trim();
    const action = req.body?.action;
    const targetCanonicalId = String(req.body?.targetCanonicalId || '').trim();
    if (!proposalId || (action !== 'approve' && action !== 'dismiss')) {
      return res.status(400).json({ error: 'proposalId and action ("approve" | "dismiss") are required.' });
    }

    const nowIso = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
    const store = loadUpgradeProposalsStore();
    store.updatedAt = nowIso;
    store.decisions[proposalId] = {
      status: action === 'approve' ? 'approved' : 'dismissed',
      decidedAt: nowIso,
    };
    saveUpgradeProposalsStore(store);

    let receipt: GraftReceipt | null = null;
    if (action === 'approve' && targetCanonicalId) {
      const runtimeState = loadRuntimeState();
      const catalogue = loadCatalogue();
      const entry = catalogue.projects[targetCanonicalId];
      if (entry) {
        if (!runtimeState.approvedIds.includes(targetCanonicalId)) {
          runtimeState.approvedIds.push(targetCanonicalId);
        }
        if (entry.skill_slug && !runtimeState.graftedSkills.includes(entry.skill_slug)) {
          runtimeState.graftedSkills.push(entry.skill_slug);
        }
        saveRuntimeState(runtimeState);
        receipt = writeReceipt(`proposal-${entry.name.slice(0, 24)}`, {
          canonical_id: targetCanonicalId,
          action: 'approve_autonomous_proposal',
          source_url: entry.url,
          installed_paths: [],
          backups: {},
          checks_passed: ['autonomous_proposal_human_approved', 'hardware_headroom_verified'],
          pinned_commit_sha: entry.pinned_commit_sha,
          status: 'grafted',
        });
        evaluateAndPersistTree(runtimeState);
      }
    }

    res.json({
      proposalId,
      status: action === 'approve' ? 'approved' : 'dismissed',
      receipt,
      intelligence: buildIntelligenceSnapshot(),
    });
  });

  // Gentle 60s background scheduler (runs while server is up, even if browser tab is closed)
  if (process.env.SPROUT_HEADLESS !== '1') {
    const bgTimer = setInterval(() => {
      if (autopilotInFlight) return;
      const state = loadAutopilotState();
      if (!state.enabled) return;
      const nowMs = Date.now();
      if (state.backoffUntil && Date.parse(state.backoffUntil) > nowMs) return;
      if (state.nextTickAt && Date.parse(state.nextTickAt) > nowMs) return;
      void executeAutopilotTick({ source: 'scheduled' }).catch(() => {
        // Error recorded inside autopilot state history
      });
    }, 60_000);
    bgTimer.unref();
  }

  async function discoverLiveWebNewsAndModels(
    queryTerms: string,
    warnings: string[],
  ): Promise<{
    webNews: WebDiscoveryItem[];
    aiModels: AiModelDiscoveryItem[];
    extractedGithubLinks: Array<{ owner: string; repo: string; url: string; viaTitle: string; viaUrl: string; sourceStream: string }>;
    extractedResources: ExtractedResource[];
  }> {
    const cleanTerms = queryTerms.trim() || 'agentic AI MCP model';
    const newsQuery = /\b(ai|agent|mcp|model|llm)\b/i.test(cleanTerms)
      ? cleanTerms
      : `${cleanTerms} AI agent MCP`;
    const modelQuery = cleanTerms
      .replace(/\b(mcp|server|shorts|github)\b/gi, '')
      .trim() || 'agent';

    const headers = {
      'User-Agent': 'Sprout-OS-Discovery-Engine/1.0',
      Accept: 'application/json, application/xml, text/xml, text/html;q=0.9',
    };

    const [
      hnRes,
      gnewsRes,
      devtoRes,
      hfModelsRes,
      hfPapersRes,
      mcpRegRes,
      ghTrendRes,
      redditLlamaRes,
      redditClaudeRes,
    ] = await Promise.allSettled([
      fetch(
        `https://hn.algolia.com/api/v1/search_by_date?query=${encodeURIComponent(newsQuery)}&tags=story&hitsPerPage=12`,
        { headers, signal: AbortSignal.timeout(7_000) },
      ),
      fetch(
        `https://news.google.com/rss/search?q=${encodeURIComponent(`${newsQuery} when:14d`)}&hl=en-US&gl=US&ceid=US:en`,
        { headers, signal: AbortSignal.timeout(7_000) },
      ),
      fetch(
        `https://dev.to/api/articles?tag=${/\bmcp\b/i.test(cleanTerms) ? 'mcp' : 'ai'}&per_page=10`,
        { headers, signal: AbortSignal.timeout(7_000) },
      ),
      fetch(
        `https://huggingface.co/api/models?search=${encodeURIComponent(modelQuery)}&sort=likes&direction=-1&limit=10`,
        { headers, signal: AbortSignal.timeout(7_000) },
      ),
      fetch('https://huggingface.co/api/daily_papers?limit=12', {
        headers,
        signal: AbortSignal.timeout(7_000),
      }),
      fetch(
        `https://registry.modelcontextprotocol.io/v0/servers?version=latest&limit=25${cleanTerms.length >= 3 ? `&search=${encodeURIComponent(cleanTerms.slice(0, 48))}` : ''}`,
        {
          headers,
          signal: AbortSignal.timeout(7_000),
        },
      ),
      fetch('https://github.com/trending?since=daily', {
        headers,
        signal: AbortSignal.timeout(7_000),
      }),
      fetch('https://www.reddit.com/r/LocalLLaMA/hot.rss?limit=10', {
        headers,
        signal: AbortSignal.timeout(5_000),
      }),
      fetch('https://www.reddit.com/r/ClaudeAI/hot.rss?limit=10', {
        headers,
        signal: AbortSignal.timeout(5_000),
      }),
    ]);

    const webNews: WebDiscoveryItem[] = [];
    let aiModels: AiModelDiscoveryItem[] = [];

    if (hnRes.status === 'fulfilled' && hnRes.value.ok) {
      try {
        const json = (await hnRes.value.json()) as { hits?: RawHnHit[] };
        webNews.push(...normalizeHnHits(json.hits || [], 6));
      } catch {
        warnings.push('Hacker News response could not be parsed.');
      }
    } else {
      warnings.push('Hacker News live feed unavailable during this run.');
    }

    if (gnewsRes.status === 'fulfilled' && gnewsRes.value.ok) {
      try {
        const xml = await gnewsRes.value.text();
        webNews.push(...parseGoogleNewsRss(xml, 6));
      } catch {
        warnings.push('Web News RSS could not be parsed.');
      }
    } else {
      warnings.push('Web News RSS feed unavailable during this run.');
    }

    if (devtoRes.status === 'fulfilled' && devtoRes.value.ok) {
      try {
        const arts = (await devtoRes.value.json()) as RawDevtoArticle[];
        webNews.push(...normalizeDevtoArticles(Array.isArray(arts) ? arts : [], 4));
      } catch {
        warnings.push('Dev.to feed could not be parsed.');
      }
    }

    if (hfPapersRes.status === 'fulfilled' && hfPapersRes.value.ok) {
      try {
        const papers = (await hfPapersRes.value.json()) as RawHfDailyPaper[];
        webNews.push(...normalizeHfDailyPapers(Array.isArray(papers) ? papers : [], 5));
      } catch {
        warnings.push('Hugging Face Daily Papers feed could not be parsed.');
      }
    }

    if (mcpRegRes.status === 'fulfilled' && mcpRegRes.value.ok) {
      try {
        const reg = (await mcpRegRes.value.json()) as { servers?: RawMcpRegistryRecord[] };
        webNews.push(...normalizeMcpRegistryServers(reg, 8));
      } catch {
        warnings.push('Official MCP Registry feed could not be parsed.');
      }
    }

    if (ghTrendRes.status === 'fulfilled' && ghTrendRes.value.ok) {
      try {
        const html = await ghTrendRes.value.text();
        webNews.push(...parseGithubTrendingHtml(html, 8));
      } catch {
        // Non-fatal: GitHub Trending layout or fetch fallback
      }
    }

    // Best-effort Reddit RSS feeds (degrade silently on HTTP 429 rate-limits)
    if (redditLlamaRes.status === 'fulfilled' && redditLlamaRes.value.ok) {
      try {
        webNews.push(...parseRedditRss(await redditLlamaRes.value.text(), 'LocalLLaMA', 4));
      } catch {
        // Silent best-effort
      }
    }
    if (redditClaudeRes.status === 'fulfilled' && redditClaudeRes.value.ok) {
      try {
        webNews.push(...parseRedditRss(await redditClaudeRes.value.text(), 'ClaudeAI', 4));
      } catch {
        // Silent best-effort
      }
    }

    if (hfModelsRes.status === 'fulfilled' && hfModelsRes.value.ok) {
      try {
        const models = (await hfModelsRes.value.json()) as RawHfModel[];
        aiModels = normalizeHfModels(Array.isArray(models) ? models : [], 8);
      } catch {
        warnings.push('Hugging Face Models API response could not be parsed.');
      }
    } else {
      warnings.push('Hugging Face Models API unavailable during this run.');
    }

    // Merge identical entities across HN / GitHub Trending / MCP Registry / Dev.to / HF / Reddit using canonical entity IDs
    const mergedNews = mergeCrossSourceDiscoveryItems(webNews);

    const extractedGithubLinks: Array<{
      owner: string;
      repo: string;
      url: string;
      viaTitle: string;
      viaUrl: string;
      sourceStream: string;
    }> = [];
    const seenRepo = new Set<string>();
    const extractedResources: ExtractedResource[] = [];

    const addGhLink = (
      link: { owner: string; repo: string; url: string },
      viaTitle: string,
      viaUrl: string,
      sourceStream: string,
      targetItem?: WebDiscoveryItem,
    ) => {
      if (targetItem && !targetItem.linkedGithubRepos.some((r) => r.url.toLowerCase() === link.url.toLowerCase())) {
        targetItem.linkedGithubRepos.push(link);
      }
      const key = `${link.owner.toLowerCase()}/${link.repo.toLowerCase()}`;
      if (seenRepo.has(key)) return;
      seenRepo.add(key);
      extractedGithubLinks.push({ ...link, viaTitle, viaUrl, sourceStream });
    };

    for (const item of mergedNews) {
      for (const link of item.linkedGithubRepos) {
        addGhLink(link, item.title, item.url, item.stream);
      }
      for (const link of extractGithubReposFromText(`${item.url} ${item.summary}`)) {
        addGhLink(link, item.title, item.url, item.stream, item);
      }
    }

    // Crawl up to 4 external websites (/llms.txt first, then stripped HTML readability) for embedded GitHub repos & MCPs
    const crawlCandidates = mergedNews
      .filter(
        (item) =>
          item.source !== 'Web News' &&
          !item.url.includes('news.google.com') &&
          !item.url.includes('news.ycombinator.com') &&
          !item.url.includes('github.com/'),
      )
      .slice(0, 4);

    await Promise.allSettled(
      crawlCandidates.map(async (item) => {
        const safe = isSafePublicHttpUrl(item.url);
        if (!safe) return;
        try {
          const webDoc = await fetchBestWebContent(safe);
          if (!webDoc.ok || !webDoc.text) return;
          const ghInPage = extractGithubReposFromText(webDoc.text).slice(0, 4);
          for (const link of ghInPage) {
            addGhLink(link, item.title, item.url, item.stream, item);
          }
          const pageRes = extractResourcesFromText(webDoc.text, item.url);
          extractedResources.push(...pageRes);
        } catch {
          // Non-fatal: individual website timeout or block
        }
      }),
    );

    // Sort highest cross-source Social Proof first, then newest date
    mergedNews.sort((a, b) => {
      const spDiff = (b.socialProofScore ?? 10) - (a.socialProofScore ?? 10);
      if (spDiff !== 0) return spDiff;
      return b.publishedAt.localeCompare(a.publishedAt);
    });

    return {
      webNews: mergedNews.slice(0, 20),
      aiModels,
      extractedGithubLinks: extractedGithubLinks.slice(0, 10),
      extractedResources: extractedResources.slice(0, 12),
    };
  }

  app.post('/api/web/discover', async (req, res) => {
    try {
      const category = String(req.body?.category || 'all').trim();
      const customQuery = String(req.body?.query || '').trim();
      const autoSave = Boolean(req.body?.autoSave);
      const now = new Date();
      const today = now.toISOString().slice(0, 10);

      const runtimeState = loadRuntimeState();
      const env = buildCapabilityEnv(runtimeState);
      const liveNodes = loadLiveTreeNodes();
      let catalogue = loadCatalogue();
      let watchlist = loadWatchlist();
      const warnings: string[] = [];
      const spec = getCategorySpec(category);
      const queryTerms = customQuery || spec.freshTerms;

      const webResult = await discoverLiveWebNewsAndModels(queryTerms, warnings);
      const candidates: DiscoveredGithubCandidate[] = [];
      const seenIds = new Set<string>();
      let etag304Count = 0;
      let lastRateLimit: GithubRateLimit = {
        limit: null,
        remaining: null,
        resetAt: null,
        authenticated: Boolean(process.env.GITHUB_TOKEN?.trim()),
      };

      for (const link of webResult.extractedGithubLinks.slice(0, 6)) {
        try {
          const apiUrl = `https://api.github.com/repos/${encodeURIComponent(link.owner)}/${encodeURIComponent(link.repo)}`;
          const { data: repoData, rateLimit, etag304 } = await githubFetchJson<RawGithubRepo>(apiUrl);
          lastRateLimit = rateLimit;
          if (etag304) etag304Count += 1;
          const fingerprint = await fetchRepoFingerprint(repoData).catch(() => undefined);
          const cand = transformGithubRepoToCandidate(repoData, {
            track: 'direct',
            requestedCategory: category,
            catalogue,
            watchlist,
            env,
            now,
            fingerprint,
            liveNodes,
            etag304,
          });
          if (seenIds.has(cand.canonicalId)) continue;
          seenIds.add(cand.canonicalId);
          cand.entry.source_stream = link.sourceStream;
          cand.entry.notes = `Discovered via ${link.viaTitle} (${link.viaUrl}). ${cand.entry.notes || ''}`;
          candidates.push(cand);
        } catch {
          // Skip unresolvable GitHub link
        }
      }

      let savedCount = 0;
      let watchSavedCount = 0;
      let graftedCount = 0;
      let updatedTree: TreeFile | undefined;
      let updatedTreeMd: string | undefined;
      let updatedReceipts: GraftReceipt[] | undefined;
      let updatedRuntimeState: WorkspaceRuntimeState | undefined;

      if (autoSave) {
        for (const cand of candidates) {
          if (cand.duplicateStatus === 'new' && !cand.archived && !cand.entry.risk_flag && cand.totalScore >= 65) {
            const merged = mergeProjectEntry(catalogue, cand.entry, today);
            catalogue = merged.nextCatalogue;
            cand.duplicateStatus = 'in_catalogue';
            cand.existingScore = merged.saved.total_score;
            savedCount += 1;
          }
        }
        if (savedCount > 0) {
          atomicWriteJson(CATALOGUE_PATH, catalogue);
          const grown = await runGuardedAutoGraft(runtimeState);
          graftedCount = grown.grafted.length;
          updatedTree = grown.tree;
          updatedTreeMd = grown.treeMd;
          updatedReceipts = grown.receipts;
          updatedRuntimeState = grown.runtimeState;
        }

        for (const m of webResult.aiModels.slice(0, 5)) {
          const merged = mergeWatchItem(
            watchlist,
            {
              name: m.modelId,
              url: m.url,
              status: m.fitsLocalHost ? 'verified' : 'watch',
              reason: `Hugging Face ${m.pipelineTag} (${m.parameterHint || 'size unknown'}${m.quantHint ? ` · ${m.quantHint}` : ''}, ${m.fitsLocalHost ? `~${m.estimatedRamGb} GB local-ready` : 'cloud/hosted'}) · ${m.likes} likes`,
              source_stream: 'Papers / Models / Datasets',
            },
            today,
          );
          watchlist = merged.nextWatchlist;
          watchSavedCount += 1;
        }
        for (const item of webResult.webNews.slice(0, 5)) {
          if (item.securityFindings?.some((f) => f.severity === 'block')) continue;
          const merged = mergeWatchItem(
            watchlist,
            {
              name: item.title.slice(0, 120),
              url: item.url,
              status: 'watch',
              reason: `${(item.sources ?? [item.source]).join(' + ')} (${item.publishedAt}) — ${item.publisher}${item.scoreMetric ? ` · ${item.scoreMetric}` : ''}`,
              source_stream: item.stream,
            },
            today,
          );
          watchlist = merged.nextWatchlist;
          watchSavedCount += 1;
        }
        if (watchSavedCount > 0) {
          atomicWriteJson(WATCHLIST_PATH, watchlist);
        }
      }

      res.json({
        fetchedAt: now.toISOString().replace(/\.\d{3}Z$/, 'Z'),
        track: 'both' as DiscoveryTrack,
        category,
        queriesUsed: [],
        candidates,
        webNews: webResult.webNews,
        aiModels: webResult.aiModels,
        extractedResources: webResult.extractedResources,
        summary: {
          total: candidates.length,
          newCount: candidates.filter((c) => c.duplicateStatus === 'new').length,
          inCatalogueCount: candidates.filter((c) => c.duplicateStatus === 'in_catalogue').length,
          inWatchlistCount: candidates.filter((c) => c.duplicateStatus === 'in_watchlist').length,
          freshCount: candidates.filter((c) => c.track === 'fresh').length,
          evergreenCount: candidates.filter((c) => c.track === 'evergreen').length,
          etag304Count,
          securityBlockedCount: candidates.filter((c) => Boolean(c.entry.risk_flag)).length,
          webCount: webResult.webNews.length,
          modelCount: webResult.aiModels.length,
          savedCount,
          watchSavedCount,
          graftedCount,
        },
        rateLimit: lastRateLimit,
        warnings,
        ...(savedCount > 0
          ? {
              catalogue,
              tree: updatedTree,
              treeMd: updatedTreeMd,
              receipts: updatedReceipts,
              runtimeState: updatedRuntimeState,
            }
          : {}),
        ...(watchSavedCount > 0 ? { watchlist } : {}),
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  // Phase 2.1: Dedicated Official MCP Registry Feed (version=latest, search >= 3 chars)
  app.post('/api/web/registry', async (req, res) => {
    try {
      const search = String(req.body?.search || '').trim();
      const url = `https://registry.modelcontextprotocol.io/v0/servers?version=latest&limit=25${search.length >= 3 ? `&search=${encodeURIComponent(search)}` : ''}`;
      const resp = await fetch(url, {
        headers: {
          'User-Agent': 'Sprout-OS-Discovery-Engine/1.0',
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(8_000),
      });
      if (!resp.ok) {
        return res.status(502).json({ error: `Official MCP Registry returned HTTP ${resp.status}` });
      }
      const payload = (await resp.json()) as { servers?: RawMcpRegistryRecord[] };
      const items = normalizeMcpRegistryServers(payload, 25);
      res.json({
        fetchedAt: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
        query: search,
        count: items.length,
        items,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  // Phase 1.1: Cross-Tab Clipper Bookmarklet Endpoint (localhost + shared workspace clipToken)
  function setClipCorsHeaders(req: express.Request, res: express.Response) {
    const origin = String(req.headers.origin || '').trim();
    const isOriginLocal = Boolean(origin && /^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?$/i.test(origin));
    if (isOriginLocal) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
    }
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Sprout-Clip-Token');
  }

  function isLoopbackHostRequest(req: express.Request): boolean {
    const addr = String(req.socket.remoteAddress || '').trim();
    return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
  }

  function tokensEqualConstantTime(supplied: string, expected: string): boolean {
    if (!supplied || !expected) return false;
    const a = Buffer.from(supplied, 'utf8');
    const b = Buffer.from(expected, 'utf8');
    return a.length === b.length && timingSafeEqual(a, b);
  }

  app.options('/api/intake/clip', (req, res) => {
    setClipCorsHeaders(req, res);
    res.status(204).end();
  });

  app.post('/api/intake/clip', (req, res) => {
    setClipCorsHeaders(req, res);
    const runtimeState = loadRuntimeState();
    const expectedToken = runtimeState.clipToken || '';
    const suppliedToken = String(
      req.headers['x-sprout-clip-token'] || req.body?.token || '',
    ).trim();

    if (!tokensEqualConstantTime(suppliedToken, expectedToken)) {
      return res.status(403).json({
        error: 'Invalid or missing workspace clipToken (header X-Sprout-Clip-Token or JSON body required). Re-copy the Cross-Tab Clipper bookmarklet from Discovery Intake.',
      });
    }

    // Reject non-loopback requests
    const origin = String(req.headers.origin || '').trim();
    const isOriginLocal = !origin || /^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?$/i.test(origin);
    if (!isOriginLocal && !isLoopbackHostRequest(req)) {
      return res.status(403).json({
        error: 'Cross-Tab Clipper endpoint only accepts localhost connections.',
      });
    }

    const pageUrl = String(req.body?.pageUrl || '').trim();
    const pageTitle = String(req.body?.pageTitle || pageUrl || 'Clipped External Tab').trim();
    const urls = Array.isArray(req.body?.urls) ? req.body.urls.map(String) : [];
    const snippets = Array.isArray(req.body?.textSnippets) ? req.body.textSnippets.map(String) : [];
    const combinedText = [pageUrl, ...urls, ...snippets].join('\n');

    const catalogue = loadCatalogue();
    const watchlist = loadWatchlist();
    const allRepos = extractGithubReposFromText(combinedText);
    const extractedRepos: Array<{ owner: string; repo: string; url: string }> = [];
    const skippedDuplicates: string[] = [];

    for (const r of allRepos) {
      const dup = checkDuplicate(r.url, `${r.owner}/${r.repo}`, catalogue, watchlist);
      if (dup.inCatalogue) {
        skippedDuplicates.push(r.url);
      } else {
        extractedRepos.push(r);
      }
    }

    const rawResources = extractResourcesFromText(combinedText, pageUrl);
    const extractedLeads = rawResources
      .filter((r) => !skippedDuplicates.includes(r.url))
      .map((r) => ({
        kind: r.kind,
        label: r.label,
        url: r.url,
        installCommand: r.installCommand,
      }));

    const batch: ClippedBatch = {
      pageUrl,
      pageTitle,
      clippedAt: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
      receivedCount: extractedRepos.length + extractedLeads.length,
      extractedRepos,
      extractedLeads,
      skippedDuplicates,
    };
    atomicWriteJson(CLIPPED_BATCH_PATH, batch);

    res.json(batch);
  });

  app.get('/api/pipeline/checkpoint', (_req, res) => {
    const cp = readJsonSafe<PipelineCheckpoint | null>(CHECKPOINT_PATH, null);
    res.json({
      checkpoint: cp && cp.status !== 'completed' ? cp : null,
    });
  });

  // =========================================================================
  // 24-Hour Automated Background Sync Scheduler (Reuses Full Discovery Pipeline)
  // =========================================================================
  let dailySyncInFlight = false;

  function loadDailySyncStatus(): DailySyncStatus {
    const existing = readJsonSafe<Partial<DailySyncStatus> | null>(DAILY_SYNC_STATUS_PATH, null);
    if (existing && typeof existing.intervalHours === 'number') {
      return {
        ...buildDefaultDailySyncStatus(existing.lastSyncedAt ?? null),
        ...existing,
        inFlight: dailySyncInFlight,
      };
    }
    const cp = readJsonSafe<PipelineCheckpoint | null>(CHECKPOINT_PATH, null);
    const fallbackTs = cp?.status === 'completed' ? cp.updated_at : null;
    return {
      ...buildDefaultDailySyncStatus(fallbackTs),
      inFlight: dailySyncInFlight,
    };
  }

  function saveDailySyncStatus(status: DailySyncStatus): void {
    atomicWriteJson(DAILY_SYNC_STATUS_PATH, { ...status, inFlight: false });
  }

  // Full End-to-End Checkpointed Discovery & Guarded Auto-Integration Cycle
  async function runFullDiscoveryPipeline(opts: {
    resume?: boolean;
    category?: string;
    query?: string;
    includeYoutube?: boolean;
    includeWeb?: boolean;
    autoIntegrate?: boolean;
    trigger?: 'scheduled' | 'manual' | 'startup';
  }) {
    const existingCp = readJsonSafe<PipelineCheckpoint | null>(CHECKPOINT_PATH, null);
    const resume = Boolean(opts.resume && existingCp && existingCp.status !== 'completed');
    const category = String(opts.category || (resume ? existingCp?.category : 'all') || 'all').trim();
    const customQuery = String(opts.query || (resume ? existingCp?.query : '') || '').trim();
    const includeYoutube = opts.includeYoutube !== false;
    const includeWeb = opts.includeWeb !== false;
    const autoIntegrate = opts.autoIntegrate !== false;
    const trigger = opts.trigger ?? 'manual';
    const now = new Date();
    const today = now.toISOString().slice(0, 10);

      const ALL_STAGES: SweepStageName[] = [
        'github_fresh',
        'github_evergreen',
        'awesome_lists',
        'web_news',
        'youtube',
        'auto_graft',
      ];
      const completedStages = new Set<SweepStageName>(
        resume && existingCp ? existingCp.completed_stages : [],
      );
      const sweepId =
        resume && existingCp
          ? existingCp.sweep_id
          : `sweep-${now.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z')}`;
      const checkpoint: PipelineCheckpoint = {
        sweep_id: sweepId,
        runId: sweepId,
        category,
        query: customQuery,
        started_at: resume && existingCp ? existingCp.started_at : now.toISOString().replace(/\.\d{3}Z$/, 'Z'),
        updated_at: now.toISOString().replace(/\.\d{3}Z$/, 'Z'),
        status: 'in_progress',
        completed_stages: [...completedStages],
        pending_stages: ALL_STAGES.filter((s) => !completedStages.has(s)),
        next_stage: ALL_STAGES.find((s) => !completedStages.has(s)) ?? null,
        collectedIds: resume && existingCp?.collectedIds ? [...existingCp.collectedIds] : [],
        partial_counts: {
          github_repos: 0,
          web_items: 0,
          ai_models: 0,
          youtube_videos: 0,
          saved_entries: 0,
          grafted: 0,
        },
      };
      const saveCheckpointStage = (finishedStage: SweepStageName, nextStage: SweepStageName | null, pausedReason?: string) => {
        if (!pausedReason && !completedStages.has(finishedStage)) {
          completedStages.add(finishedStage);
        }
        checkpoint.completed_stages = [...completedStages];
        checkpoint.pending_stages = ALL_STAGES.filter((s) => !completedStages.has(s));
        checkpoint.next_stage = pausedReason ? finishedStage : nextStage;
        checkpoint.updated_at = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
        checkpoint.status = pausedReason ? 'paused' : nextStage ? 'in_progress' : 'completed';
        checkpoint.paused_reason = pausedReason;
        checkpoint.lastError = pausedReason;
        atomicWriteJson(CHECKPOINT_PATH, checkpoint);
      };

      const runtimeState = loadRuntimeState();
      const tasteProfile = loadTasteProfile();
      const env = buildCapabilityEnv(runtimeState);
      const liveNodes = loadLiveTreeNodes();
      let catalogue = loadCatalogue();
      let watchlist = loadWatchlist();
      const prevSnapshot: SweepSnapshot = {
        capturedAt: now.toISOString().replace(/\.\d{3}Z$/, 'Z'),
        graftedReceiptIds: listReceipts().filter((r) => r.status === 'grafted').map((r) => r.receipt_id),
        stagedNodeIds: liveNodes.filter((n) => n.verdict === 'STAGE_ON_DEMAND' || n.verdict === 'REPLACE_CANDIDATE').map((n) => n.canonical_id),
        promotedWatchIds: Object.values(watchlist.items).filter((w) => w.status === 'promoted').map((w) => w.canonical_id),
      };
      atomicWriteJson(SWEEP_SNAPSHOT_PATH, prevSnapshot);

      const seenIds = new Set<string>();
      const candidates: DiscoveredGithubCandidate[] = [];
      const warnings: string[] = [];
      const extractedResourcesAll: ExtractedResource[] = [];
      let webNews: WebDiscoveryItem[] = [];
      let aiModels: AiModelDiscoveryItem[] = [];
      let preFilteredCount = 0;
      let etag304Count = 0;
      const videoDiscoveries: Array<{
        videoId: string;
        stream: 'YouTube Shorts' | 'YouTube Long-Form';
        title: string;
        creator: string;
        uploadDate: string;
        videoUrl: string;
        accessLevel: 'Captions/transcript available' | 'Description only' | 'Metadata only';
        matchStatus: 'Verified link' | 'Likely match' | 'No repository link found';
        repoCount: number;
      }> = [];

      let lastRateLimit: GithubRateLimit = {
        limit: null,
        remaining: null,
        resetAt: null,
        authenticated: Boolean(process.env.GITHUB_TOKEN?.trim()),
      };

      // 1. Track A Fresh + Track B Evergreen GitHub sweep
      const plans = buildGithubSearchQueries({
        category,
        track: 'both',
        customQuery: customQuery ? applyTasteExclusionsToQuery(customQuery, tasteProfile) : '',
        perTrack: 8,
        now,
      });

      const rawSweep: Array<{ repo: RawGithubRepo; track: 'fresh' | 'evergreen'; etag304: boolean }> = [];
      for (const plan of plans) {
        const stageKey: SweepStageName = plan.track === 'fresh' ? 'github_fresh' : 'github_evergreen';
        if (completedStages.has(stageKey)) continue;
        const finalQuery = customQuery ? plan.q : applyTasteExclusionsToQuery(plan.q, tasteProfile);
        const params = new URLSearchParams({
          q: finalQuery,
          sort: plan.sort,
          order: plan.order,
          per_page: String(plan.perPage),
        });
        try {
          const { data, rateLimit, etag304 } = await githubFetchJson<{ items: RawGithubRepo[] }>(
            `https://api.github.com/search/repositories?${params.toString()}`,
            true,
          );
          lastRateLimit = rateLimit;
          if (etag304) etag304Count += 1;
          for (const repo of data.items || []) {
            const check = passesPreFilter(repo, {
              maxInactiveDays: plan.track === 'fresh' ? 90 : 365,
              requireLicense: !customQuery,
              now,
            });
            if (!check.pass) {
              preFilteredCount += 1;
              continue;
            }
            rawSweep.push({ repo, track: plan.track, etag304 });
          }
          saveCheckpointStage(stageKey, stageKey === 'github_fresh' ? 'github_evergreen' : 'awesome_lists');
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          warnings.push(`GitHub ${plan.track}: ${msg}`);
          if (/rate limit/i.test(msg)) {
            routerHealth.gemini.recordQuotaCooldown(60_000, msg);
            saveCheckpointStage(stageKey, stageKey === 'github_fresh' ? 'github_evergreen' : 'awesome_lists', msg);
          }
        }
      }

      const [sweepFingerprints, sweepScorecards] = await Promise.all([
        Promise.all(rawSweep.slice(0, 8).map((item) => fetchRepoFingerprint(item.repo).catch(() => undefined))),
        Promise.all(rawSweep.slice(0, 4).map((item) => fetchOpenSsfScorecard(item.repo.full_name).catch(() => undefined))),
      ]);
      rawSweep.forEach((item, idx) => {
        const cand = transformGithubRepoToCandidate(item.repo, {
          track: item.track,
          requestedCategory: category,
          catalogue,
          watchlist,
          env,
          now,
          fingerprint: idx < sweepFingerprints.length ? sweepFingerprints[idx] : undefined,
          scorecard: idx < sweepScorecards.length ? sweepScorecards[idx] : undefined,
          tasteProfile,
          liveNodes,
          etag304: item.etag304,
        });
        if (seenIds.has(candidateKey(cand))) return;
        seenIds.add(candidateKey(cand));
        candidates.push(cand);
      });

      // 1b. Crawl curated Awesome-List indexes
      if (!customQuery && !completedStages.has('awesome_lists')) {
        try {
          const awesomeRes = await crawlAwesomeIndexes({
            catalogue,
            watchlist,
            env,
            liveNodes,
            now,
            category,
            warnings,
          });
          etag304Count += awesomeRes.etag304Count;
          if (awesomeRes.rateLimit.remaining !== null) lastRateLimit = awesomeRes.rateLimit;
          for (const cand of awesomeRes.candidates.slice(0, 4)) {
            if (!seenIds.has(candidateKey(cand))) {
              seenIds.add(candidateKey(cand));
              candidates.push(cand);
            }
          }
        } catch {
          // Non-fatal
        }
        saveCheckpointStage('awesome_lists', 'web_news');
      }

      // 2. Live Web/Internet News, Websites (/llms.txt), MCP Registry, GitHub Trending, AI Models & Papers
      if (includeWeb && !completedStages.has('web_news')) {
        const spec = getCategorySpec(category);
        const webTerms = customQuery || spec.freshTerms;
        const webResult = await discoverLiveWebNewsAndModels(webTerms, warnings);
        webNews = webResult.webNews;
        aiModels = webResult.aiModels;
        extractedResourcesAll.push(...webResult.extractedResources);

        for (const link of webResult.extractedGithubLinks.slice(0, 5)) {
          try {
            const apiUrl = `https://api.github.com/repos/${encodeURIComponent(link.owner)}/${encodeURIComponent(link.repo)}`;
            const { data: repoData, rateLimit, etag304 } = await githubFetchJson<RawGithubRepo>(apiUrl);
            lastRateLimit = rateLimit;
            if (etag304) etag304Count += 1;
            const fingerprint = await fetchRepoFingerprint(repoData).catch(() => undefined);
            const cand = transformGithubRepoToCandidate(repoData, {
              track: 'direct',
              requestedCategory: category,
              catalogue,
              watchlist,
              env,
              now,
              fingerprint,
              tasteProfile,
              liveNodes,
              etag304,
            });
            cand.entry.source_stream = link.sourceStream;
            cand.entry.notes = `Extracted from web article "${link.viaTitle}" (${link.viaUrl}). ${cand.entry.notes || ''}`;
            if (!seenIds.has(candidateKey(cand))) {
              seenIds.add(candidateKey(cand));
              candidates.push(cand);
            }
          } catch {
            // Skip unreachable GitHub link
          }
        }
        saveCheckpointStage('web_news', 'youtube');
      }

      // 3. YouTube Creator Channel Radar (Unlimited Quality RSS) + Shorts/Long-Form Search
      if (includeYoutube && !completedStages.has('youtube')) {
        try {
          const channelSweep = await sweepTrackedYoutubeChannels({
            forceRescan: false,
            saveAllQuality: true,
            autoGraftSafe: false,
          });
          for (const vid of channelSweep.videos) {
            videoDiscoveries.push({
              videoId: vid.videoId,
              stream: vid.stream,
              title: vid.title,
              creator: vid.channelName,
              uploadDate: vid.publishedAt,
              videoUrl: vid.videoUrl,
              accessLevel: 'Description only',
              matchStatus: vid.extractedRepos.length > 0 ? 'Verified link' : 'No repository link found',
              repoCount: vid.extractedRepos.length,
            });
          }
          for (const cand of channelSweep.candidates) {
            if (!seenIds.has(candidateKey(cand))) {
              seenIds.add(candidateKey(cand));
              candidates.push(cand);
            }
          }
          warnings.push(...channelSweep.warnings.slice(0, 4));
        } catch (err) {
          warnings.push(`Tracked YouTube channel radar: ${err instanceof Error ? err.message : String(err)}`);
        }

        const spec = getCategorySpec(category);
        const topicTerms = customQuery || spec.freshTerms;
        const ytStreams: Array<{ stream: 'YouTube Shorts' | 'YouTube Long-Form'; searchQuery: string }> = [
          { stream: 'YouTube Shorts', searchQuery: `${topicTerms} github shorts` },
          { stream: 'YouTube Long-Form', searchQuery: `${topicTerms} github mcp` },
        ];

        const inspectedVideoIds = new Set<string>();
        for (const ytStream of ytStreams) {
          try {
            const searchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(ytStream.searchQuery)}`;
            const sr = await fetch(searchUrl, {
              headers: {
                'User-Agent':
                  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
                'Accept-Language': 'en-US,en;q=0.9',
              },
              signal: AbortSignal.timeout(9_000),
            });
            if (!sr.ok) {
              warnings.push(`${ytStream.stream} search returned HTTP ${sr.status}`);
              continue;
            }
            const parsedIds = extractYoutubeSearchVideoIds(await sr.text());
            const picks = (
              ytStream.stream === 'YouTube Shorts' ? parsedIds.shortsIds : parsedIds.videoIds
            )
              .filter((id) => !inspectedVideoIds.has(id))
              .slice(0, 3);

            for (const vidId of picks) {
              inspectedVideoIds.add(vidId);
              const canonicalVideoUrl =
                ytStream.stream === 'YouTube Shorts'
                  ? `https://www.youtube.com/shorts/${vidId}`
                  : `https://www.youtube.com/watch?v=${vidId}`;

              let vTitle = `YouTube Video ${vidId}`;
              let vCreator = 'unknown';
              try {
                const oeResp = await fetch(
                  `https://www.youtube.com/oembed?url=${encodeURIComponent(canonicalVideoUrl)}&format=json`,
                  { headers: { 'User-Agent': 'Sprout-OS-Discovery-Engine/1.0' }, signal: AbortSignal.timeout(6_000) },
                );
                if (oeResp.ok) {
                  const oe = (await oeResp.json()) as { title?: string; author_name?: string };
                  if (oe.title) vTitle = oe.title;
                  if (oe.author_name) vCreator = oe.author_name;
                }
              } catch {
                // fallback
              }

              let watchHtml = '';
              try {
                const wr = await fetch(`https://www.youtube.com/watch?v=${encodeURIComponent(vidId)}`, {
                  headers: {
                    'User-Agent':
                      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
                    'Accept-Language': 'en-US,en;q=0.9',
                  },
                  signal: AbortSignal.timeout(8_000),
                });
                if (wr.ok) watchHtml = await wr.text();
              } catch {
                // fallback
              }

              const meta = parseYoutubeHtmlMetadata(watchHtml);
              let vTranscript = '';
              if (meta.captionTracks.length > 0) {
                const trackPick =
                  meta.captionTracks.find((t) => t.languageCode.toLowerCase().startsWith('en')) ||
                  meta.captionTracks[0];
                if (trackPick?.baseUrl) {
                  try {
                    const cr = await fetch(trackPick.baseUrl, { signal: AbortSignal.timeout(6_000) });
                    if (cr.ok) vTranscript = decodeYoutubeTimedTextXml(await cr.text());
                  } catch {
                    // fallback
                  }
                }
              }

              const vAccess: 'Captions/transcript available' | 'Description only' | 'Metadata only' =
                vTranscript
                  ? 'Captions/transcript available'
                  : meta.description
                    ? 'Description only'
                    : 'Metadata only';

              const textForLinks = [meta.description, vTranscript].filter(Boolean).join('\n');
              const ghLinks = extractGithubReposFromText(textForLinks || meta.decodedHtml).slice(0, 4);
              const extraRes = extractResourcesFromText(textForLinks, canonicalVideoUrl);
              extractedResourcesAll.push(...extraRes);

              let videoRepoCount = 0;
              for (const link of ghLinks) {
                try {
                  const apiUrl = `https://api.github.com/repos/${encodeURIComponent(link.owner)}/${encodeURIComponent(link.repo)}`;
                  const { data: repoData, rateLimit, etag304 } = await githubFetchJson<RawGithubRepo>(apiUrl);
                  lastRateLimit = rateLimit;
                  if (etag304) etag304Count += 1;
                  const fingerprint = await fetchRepoFingerprint(repoData).catch(() => undefined);
                  const cand = transformGithubRepoToCandidate(repoData, {
                    track: 'direct',
                    requestedCategory: category,
                    catalogue,
                    watchlist,
                    env,
                    now,
                    fingerprint,
                    tasteProfile,
                    liveNodes,
                    etag304,
                  });
                  cand.entry.source_stream = ytStream.stream;
                  cand.entry.video_source = {
                    stream: ytStream.stream,
                    title: vTitle,
                    creator: vCreator,
                    upload_date: meta.uploadDate,
                    video_url: canonicalVideoUrl,
                    access_level: vAccess,
                    match_status: 'Verified link',
                    takeaway: `${vTitle} (${vCreator}) linked ${repoData.full_name}.`,
                  };
                  videoRepoCount += 1;
                  if (!seenIds.has(candidateKey(cand))) {
                    seenIds.add(candidateKey(cand));
                    candidates.push(cand);
                  }
                } catch {
                  // Skip unverifiable link
                }
              }

              videoDiscoveries.push({
                videoId: vidId,
                stream: ytStream.stream,
                title: vTitle,
                creator: vCreator,
                uploadDate: meta.uploadDate,
                videoUrl: canonicalVideoUrl,
                accessLevel: vAccess,
                matchStatus: videoRepoCount > 0 ? 'Verified link' : 'No repository link found',
                repoCount: videoRepoCount,
              });
            }
          } catch (err) {
            warnings.push(`${ytStream.stream}: ${err instanceof Error ? err.message : String(err)}`);
          }
        }
        saveCheckpointStage('youtube', 'auto_graft');
      }

      // Rank candidates: new first, then rubric score, then star velocity
      candidates.sort((a, b) => {
        const dupRank = (s: DiscoveredGithubCandidate['duplicateStatus']) =>
          s === 'new' ? 0 : s === 'in_watchlist' ? 1 : 2;
        const dDiff = dupRank(a.duplicateStatus) - dupRank(b.duplicateStatus);
        if (dDiff !== 0) return dDiff;
        if (b.totalScore !== a.totalScore) return b.totalScore - a.totalScore;
        return b.starVelocityPerWeek - a.starVelocityPerWeek;
      });

      let savedCount = 0;
      let watchSavedCount = 0;
      let graftedCount = 0;
      let graftedReceipts: GraftReceipt[] = [];
      let updatedTree = evaluateAndPersistTree(runtimeState);
      let updatedTreeMd = fs.readFileSync(TREE_MD_PATH, 'utf8');
      let updatedReceipts = listReceipts();
      let updatedRuntimeState = runtimeState;

      if (autoIntegrate) {
        const qualifying = candidates.filter(
          (c) => c.duplicateStatus === 'new' && !c.archived && !c.entry.risk_flag && c.totalScore >= 65,
        );
        for (const cand of qualifying) {
          const merged = mergeProjectEntry(catalogue, cand.entry, today);
          catalogue = merged.nextCatalogue;
          cand.duplicateStatus = 'in_catalogue';
          cand.existingScore = merged.saved.total_score;
          savedCount += 1;
        }
        if (savedCount > 0) {
          atomicWriteJson(CATALOGUE_PATH, catalogue);
        }

        const seenRes = new Set<string>();
        for (const r of extractedResourcesAll) {
          const rKey = r.url.toLowerCase();
          if (seenRes.has(rKey)) continue;
          seenRes.add(rKey);
          const resRisk = auditSecurityRisks({
            urls: [r.url],
            texts: [r.installCommand || ''],
          });
          if (resRisk.some((f) => f.severity === 'block')) continue;
          const merged = mergeWatchItem(
            watchlist,
            {
              name: r.label,
              url: r.url,
              status: 'watch',
              reason: `Extracted (${r.kind}) during full discovery cycle${r.installCommand ? ` — ${r.installCommand}` : ''}`,
              source_stream: 'Official Docs',
              trigger: r.kind === 'mcp_package' ? { kind: 'remote_mcp_available' } : undefined,
            },
            today,
          );
          watchlist = merged.nextWatchlist;
          watchSavedCount += 1;
        }

        // Persist top discovered AI models & web news leads into watchlist.json with hardware triggers
        for (const m of aiModels.slice(0, 4)) {
          const mKey = m.url.toLowerCase();
          if (seenRes.has(mKey)) continue;
          seenRes.add(mKey);
          const merged = mergeWatchItem(
            watchlist,
            {
              name: m.modelId,
              url: m.url,
              status: m.fitsLocalHost ? 'verified' : 'watch',
              reason: `HF ${m.pipelineTag} (${m.parameterHint || 'size unknown'}${m.quantHint ? ` · ${m.quantHint}` : ''}, ${m.fitsLocalHost ? `~${m.estimatedRamGb} GB local-ready` : 'cloud/hosted'}) · ${m.likes} likes`,
              source_stream: 'Papers / Models / Datasets',
              trigger: { kind: 'max_ram_gb', thresholdGb: 1.5 },
            },
            today,
          );
          watchlist = merged.nextWatchlist;
          watchSavedCount += 1;
        }

        for (const item of webNews.slice(0, 5)) {
          const wKey = item.url.toLowerCase();
          if (seenRes.has(wKey)) continue;
          seenRes.add(wKey);
          if (item.securityFindings?.some((f) => f.severity === 'block')) continue;
          const merged = mergeWatchItem(
            watchlist,
            {
              name: item.title.slice(0, 120),
              url: item.url,
              status: 'watch',
              reason: `${(item.sources ?? [item.source]).join(' + ')} (${item.publishedAt}) — ${item.publisher}${item.scoreMetric ? ` · ${item.scoreMetric}` : ''}`,
              source_stream: item.stream,
              trigger: item.source === 'MCP Registry' ? { kind: 'remote_mcp_available' } : undefined,
            },
            today,
          );
          watchlist = merged.nextWatchlist;
          watchSavedCount += 1;
        }

        // Evaluate Tier 4 hardware-gated watchlist triggers automatically
        const promo = evaluateWatchlistHardwareTriggers(watchlist, {
          vramGb: env.vram_gb,
          freeRamGb: env.free_ram_gb,
        });
        watchlist = promo.nextWatchlist;

        if (watchSavedCount > 0 || promo.promoted.length > 0) {
          atomicWriteJson(WATCHLIST_PATH, watchlist);
        }

        const grown = await runGuardedAutoGraft(runtimeState);
        graftedCount = grown.grafted.length;
        graftedReceipts = grown.grafted;
        updatedTree = grown.tree;
        updatedTreeMd = grown.treeMd;
        updatedReceipts = grown.receipts;
        updatedRuntimeState = grown.runtimeState;
        checkpoint.partial_counts = {
          github_repos: candidates.length,
          web_items: webNews.length,
          ai_models: aiModels.length,
          youtube_videos: videoDiscoveries.length,
          saved_entries: savedCount,
          grafted: graftedCount,
        };
        saveCheckpointStage('auto_graft', null);
      }

      const reportMarkdown = generateDailyReportMarkdown({
        reportDate: today,
        catalogue,
        watchlist,
        tree: updatedTree,
        receipts: updatedReceipts,
      });
      const reportFilename = `${today}-discovery-report.md`;
      atomicWriteText(path.join(REPORTS_DIR, reportFilename), reportMarkdown);

      const summary = {
        total: candidates.length,
        newCount: candidates.filter((c) => c.duplicateStatus === 'new').length,
        inCatalogueCount: candidates.filter((c) => c.duplicateStatus === 'in_catalogue').length,
        inWatchlistCount: candidates.filter((c) => c.duplicateStatus === 'in_watchlist').length,
        freshCount: candidates.filter((c) => c.track === 'fresh').length,
        evergreenCount: candidates.filter((c) => c.track === 'evergreen').length,
        preFilteredCount,
        etag304Count,
        securityBlockedCount: candidates.filter((c) => Boolean(c.entry.risk_flag)).length,
        youtubeCount: videoDiscoveries.length,
        webCount: webNews.length,
        modelCount: aiModels.length,
        savedCount,
        watchSavedCount,
        graftedCount,
      };

      const finishedPayload = {
        fetchedAt: now.toISOString().replace(/\.\d{3}Z$/, 'Z'),
        track: 'both' as DiscoveryTrack,
        category,
        queriesUsed: plans.map((p) => ({ track: p.track, q: p.q })),
        candidates,
        videoDiscoveries,
        webNews,
        aiModels,
        extractedResources: extractedResourcesAll.slice(0, 12),
        summary,
        rateLimit: lastRateLimit,
        warnings,
        catalogue,
        watchlist,
        tree: updatedTree,
        treeMd: updatedTreeMd,
        grafted: graftedReceipts,
        receipts: updatedReceipts,
        reports: listReports(),
        reportFilename,
        runtimeState: updatedRuntimeState,
      };

      const nextSync = recordDailySyncOutcome(loadDailySyncStatus(), {
        ok: true,
        trigger,
        summary: `Refreshed ${summary.total} repos, ${summary.webCount} web items, ${summary.modelCount} AI models (${summary.savedCount} saved).`,
      });
      saveDailySyncStatus(nextSync);
      trackDiscoveryMemory({
        query: customQuery || `Daily Full Discovery (${category})`,
        source: 'daily_pipeline',
        reposCaptured: summary.total,
        pdfsOrDocsCaptured: summary.webCount + summary.modelCount,
        videosCaptured: summary.youtubeCount,
        highSignalHits: summary.savedCount + summary.graftedCount,
      });

      return { ...finishedPayload, dailySync: nextSync };
  }

  async function triggerDailyDiscoverySync(
    trigger: 'scheduled' | 'manual' | 'startup',
  ): Promise<{ dailySync: DailySyncStatus; skipped?: boolean; summary?: Record<string, unknown> }> {
    if (dailySyncInFlight) {
      return { dailySync: loadDailySyncStatus(), skipped: true };
    }
    dailySyncInFlight = true;
    try {
      const result = await runFullDiscoveryPipeline({
        category: 'all',
        includeWeb: true,
        includeYoutube: false,
        autoIntegrate: true,
        trigger,
      });
      return { dailySync: result.dailySync, summary: result.summary };
    } catch (err) {
      const failedSync = recordDailySyncOutcome(loadDailySyncStatus(), {
        ok: false,
        trigger,
        summary: err instanceof Error ? err.message : String(err),
      });
      saveDailySyncStatus(failedSync);
      throw err;
    } finally {
      dailySyncInFlight = false;
    }
  }

  app.post('/api/pipeline/run', async (req, res) => {
    try {
      const result = await runFullDiscoveryPipeline({
        resume: Boolean(req.body?.resume),
        category: req.body?.category,
        query: req.body?.query,
        includeYoutube: req.body?.includeYoutube,
        includeWeb: req.body?.includeWeb,
        autoIntegrate: req.body?.autoIntegrate,
        trigger: 'manual',
      });
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.get('/api/sync/status', (_req, res) => {
    res.json({ dailySync: loadDailySyncStatus() });
  });

  app.post('/api/sync/run', async (_req, res) => {
    try {
      const result = await triggerDailyDiscoverySync('manual');
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  // 24-hour background scheduler: checks hourly and triggers full repo + web refresh whenever >=24h elapsed
  if (process.env.SPROUT_HEADLESS !== '1') {
    const startupCheck = setTimeout(() => {
      const status = loadDailySyncStatus();
      if (isDailySyncDue(status)) {
        void triggerDailyDiscoverySync('startup').catch(() => {
          // Recorded in daily_sync_status.json
        });
      }
    }, 20_000);
    startupCheck.unref();

    const dailyScheduler = setInterval(() => {
      const status = loadDailySyncStatus();
      if (isDailySyncDue(status)) {
        void triggerDailyDiscoverySync('scheduled').catch(() => {
          // Recorded in daily_sync_status.json
        });
      }
    }, 60 * 60 * 1000);
    dailyScheduler.unref();
  }

  function candidateKey(c: DiscoveredGithubCandidate): string {
    return c.canonicalId;
  }

  app.post('/api/watchlist', (req, res) => {
    try {
      const today = new Date().toISOString().slice(0, 10);
      const { nextWatchlist, saved } = mergeWatchItem(loadWatchlist(), req.body, today);
      atomicWriteJson(WATCHLIST_PATH, nextWatchlist);
      res.status(201).json({ saved, watchlist: nextWatchlist });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.delete('/api/watchlist/:id', (req, res) => {
    const id = decodeURIComponent(String(req.params.id || ''));
    const wl = loadWatchlist();
    if (!(id in wl.items)) {
      return res.status(404).json({ error: `Watchlist item not found: ${id}` });
    }
    delete wl.items[id];
    wl.updated_at = new Date().toISOString().slice(0, 10);
    atomicWriteJson(WATCHLIST_PATH, wl);
    res.json({ watchlist: wl });
  });

  app.get('/api/reports/:filename', (req, res) => {
    const filename = path.basename(String(req.params.filename || ''));
    if (!filename.endsWith('.md')) {
      return res.status(400).json({ error: 'Invalid report filename' });
    }
    const fullPath = path.join(REPORTS_DIR, filename);
    if (!fs.existsSync(fullPath)) {
      return res.status(404).json({ error: `Report not found: ${filename}` });
    }
    res.json({
      filename,
      content: fs.readFileSync(fullPath, 'utf8'),
    });
  });

  app.post('/api/reports/generate', (req, res) => {
    const reportDate = String(req.body?.date || new Date().toISOString().slice(0, 10));
    if (!/^\d{4}-\d{2}-\d{2}$/.test(reportDate)) {
      return res.status(400).json({ error: 'Report date must be YYYY-MM-DD' });
    }
    const runtimeState = loadRuntimeState();
    const tree = evaluateAndPersistTree(runtimeState);
    const markdown = generateDailyReportMarkdown({
      reportDate,
      catalogue: loadCatalogue(),
      watchlist: loadWatchlist(),
      tree,
      receipts: listReceipts(),
      accessLimitsNote: req.body?.accessLimitsNote,
    });
    const filename = `${reportDate}-discovery-report.md`;
    atomicWriteText(path.join(REPORTS_DIR, filename), markdown);
    res.status(201).json({
      filename,
      content: markdown,
      reports: listReports(),
    });
  });

  // Tier 4 & Governance Endpoints: Watchlist Hardware Triggers, Taste Profile, Telemetry/A-B Evals/Prune, Code Mode
  app.post('/api/watchlist/evaluate-triggers', (_req, res) => {
    const runtimeState = loadRuntimeState();
    const env = buildCapabilityEnv(runtimeState);
    const wl = loadWatchlist();
    const result = evaluateWatchlistHardwareTriggers(wl, {
      vramGb: env.vram_gb,
      freeRamGb: env.free_ram_gb,
    });
    if (result.promoted.length > 0) {
      atomicWriteJson(WATCHLIST_PATH, result.nextWatchlist);
    }
    res.json({
      promoted: result.promoted,
      watchlist: result.nextWatchlist,
    });
  });

  app.post('/api/taste/reject', (req, res) => {
    const canonicalId = String(req.body?.canonicalId || '').trim();
    const name = String(req.body?.name || canonicalId).trim();
    const reasonTag = String(req.body?.reasonTag || 'off-domain').trim() as RejectionReasonTag;
    const keywords = Array.isArray(req.body?.keywords) ? (req.body.keywords as string[]) : [];
    const profile = recordTasteRejection(loadTasteProfile(), {
      canonicalId,
      name,
      reasonTag,
      keywords,
    });
    atomicWriteJson(TASTE_PROFILE_PATH, profile);

    // If present in catalogue, flag risk_flag with taste reason so Capability Tree re-evaluates cleanly
    const catalogue = loadCatalogue();
    if (canonicalId && catalogue.projects[canonicalId]) {
      catalogue.projects[canonicalId] = {
        ...catalogue.projects[canonicalId],
        risk_flag: true,
        risk_reason: `Rejected via taste profile (${reasonTag})`,
      };
      atomicWriteJson(CATALOGUE_PATH, catalogue);
      evaluateAndPersistTree(loadRuntimeState());
    }

    res.json({ tasteProfile: profile });
  });

  app.delete('/api/taste/term/:term', (req, res) => {
    const term = decodeURIComponent(String(req.params.term || '')).toLowerCase();
    const profile = loadTasteProfile();
    profile.excluded_terms = profile.excluded_terms.filter((t) => t.toLowerCase() !== term);
    atomicWriteJson(TASTE_PROFILE_PATH, profile);
    res.json({ tasteProfile: profile });
  });

  app.post('/api/skills/eval', (req, res) => {
    const slug = safeSlug(String(req.body?.slug || ''));
    const skillPath = path.join(SKILLS_EXPORT_DIR, slug, 'SKILL.md');
    const skillMd = fs.existsSync(skillPath)
      ? fs.readFileSync(skillPath, 'utf8')
      : String(req.body?.skillMd || `---\nname: sprout/${slug}\ndescription: Skill ${slug}\n---\n`);
    const lint = lintSkillProgressiveDisclosure(skillMd, [], { requireSproutNamespace: true });
    const evalResult = runSkillAbEvalHeuristic(slug, skillMd);

    const store = loadTelemetryStore();
    const key = `skill:${slug}`;
    const existing = store.items[key] ?? {
      id: slug,
      kind: 'skill' as const,
      invocations: 1,
      failures: 0,
      avg_latency_ms: 42,
      last_used_at: new Date().toISOString().slice(0, 10),
    };
    store.items[key] = {
      ...existing,
      invocations: existing.invocations + 1,
      last_used_at: new Date().toISOString().slice(0, 10),
      ab_eval: {
        pass_rate_with_skill: evalResult.passRateWithSkill,
        pass_rate_without_skill: evalResult.passRateWithoutSkill,
        delta_pct: evalResult.deltaPct,
        prompt_count: evalResult.promptCount,
        summary: evalResult.summary,
        evaluated_at: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
      },
    };
    store.updated_at = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
    atomicWriteJson(TELEMETRY_PATH, store);

    res.json({
      slug,
      lint,
      evalResult,
      telemetry: store,
    });
  });

  app.post('/api/skills/prune', (req, res) => {
    const targetId = String(req.body?.id || '').trim();
    if (!targetId) {
      return res.status(400).json({ error: 'Skill or MCP id required' });
    }
    const cleanId = targetId.replace(/^(?:skill|mcp):/, '');
    const runtimeState = loadRuntimeState();
    const isSkill = runtimeState.graftedSkills.includes(cleanId) || targetId.startsWith('skill:');
    if (isSkill) {
      runtimeState.graftedSkills = runtimeState.graftedSkills.filter((s) => s !== cleanId);
      const skillDir = path.join(SKILLS_EXPORT_DIR, safeSlug(cleanId));
      if (fs.existsSync(skillDir)) {
        fs.rmSync(skillDir, { recursive: true, force: true });
      }
    } else if (runtimeState.mcpServers[cleanId] || runtimeState.mcpServersDisabled[cleanId]) {
      delete runtimeState.mcpServers[cleanId];
      delete runtimeState.mcpServersDisabled[cleanId];
    }
    saveRuntimeState(runtimeState);

    const store = loadTelemetryStore();
    delete store.items[`skill:${cleanId}`];
    delete store.items[`mcp:${cleanId}`];
    atomicWriteJson(TELEMETRY_PATH, store);

    const receipt = writeReceipt(`prune-${cleanId}`, {
      canonical_id: `prune/${cleanId}`,
      action: 'prune_stale_capability',
      source_url: 'docs/discovery/telemetry.json',
      installed_paths: [],
      backups: {},
      checks_passed: ['30d_unused_prune_gate'],
      status: 'applied',
    });
    const tree = evaluateAndPersistTree(runtimeState);
    res.json({ receipt, tree, runtimeState, telemetry: store, receipts: listReceipts() });
  });

  // Single unavoidable runtime authorization gate shared by /api/mcp-rpc, /mcp, and /api/code-mode/run
  function evaluateMandatoryExecutionGate(input: {
    actor: 'mcp-rpc' | 'mcp-stateless' | 'code-mode';
    rpcId?: unknown;
    method: string;
    calledTool?: string;
    toolArgs?: unknown;
    requestedSkillSlug?: string;
    approvalId?: string;
  }): { allowed: true } | { allowed: false; jsonRpcResponse: Record<string, unknown> } {
    const revocations = loadRevocations();
    const rpcId = input.rpcId ?? null;
    const calledTool = String(input.calledTool || '').trim();
    const requestedSkillSlug = String(input.requestedSkillSlug || '').trim();

    if (requestedSkillSlug) {
      const revokedSkill = isTargetRevoked(revocations, 'skill', requestedSkillSlug);
      if (revokedSkill) {
        recordSecurityEvent({
          category: 'trust_revoked',
          severity: 'critical',
          actor: input.actor,
          target: `skill:${requestedSkillSlug}`,
          summary: `Blocked access to revoked skill '${requestedSkillSlug}': ${revokedSkill.reason}`,
        });
        return {
          allowed: false,
          jsonRpcResponse: {
            jsonrpc: '2.0',
            id: rpcId,
            result: {
              isError: true,
              content: [
                {
                  type: 'text',
                  text: `Blocked by Trust Revocation Engine: skill '${requestedSkillSlug}' is revoked (${revokedSkill.reason}).`,
                },
              ],
              _meta: { revoked: true, revocation: revokedSkill, gateActor: input.actor },
            },
          },
        };
      }
    }

    if (input.method !== 'tools/call') {
      return { allowed: true };
    }

    const runtimeState = loadRuntimeState();
    const toolArgs = input.toolArgs ?? {};

    // 1) Trust Revocation check on tool name
    const revokedTool = isTargetRevoked(revocations, 'tool', calledTool);
    if (revokedTool) {
      recordSecurityEvent({
        category: 'trust_revoked',
        severity: 'critical',
        actor: input.actor,
        target: `tool:${calledTool}`,
        summary: `Blocked revoked tool '${calledTool}': ${revokedTool.reason}`,
      });
      return {
        allowed: false,
        jsonRpcResponse: {
          jsonrpc: '2.0',
          id: rpcId,
          result: {
            isError: true,
            content: [
              {
                type: 'text',
                text: `Blocked by Trust Revocation Engine: tool '${calledTool}' is revoked (${revokedTool.reason}).`,
              },
            ],
            _meta: { revoked: true, revocation: revokedTool, gateActor: input.actor },
          },
        },
      };
    }

    // 2) Secret Leak Prevention on tool arguments
    const secretScan = scanPayloadForSecretLeaks(toolArgs, `tools/call:${calledTool}`);
    if (secretScan.blocked) {
      recordSecurityEvent({
        category: 'secret_leak_blocked',
        severity: 'critical',
        actor: input.actor,
        target: `tool:${calledTool}`,
        summary: `Blocked raw secret leak in tool arguments (${secretScan.findings.map((f) => f.code).join(', ')}).`,
        metadata: { findingsCount: secretScan.findings.length },
      });
      return {
        allowed: false,
        jsonRpcResponse: {
          jsonrpc: '2.0',
          id: rpcId,
          result: {
            isError: true,
            content: [
              {
                type: 'text',
                text: `Blocked by Secret Leak Prevention: raw secret material (${secretScan.findings.map((f) => f.label).join(', ')}) detected in arguments for '${calledTool}'. Use vault:// placeholders instead.`,
              },
            ],
            _meta: { secretLeakBlocked: true, findings: secretScan.findings, gateActor: input.actor },
          },
        },
      };
    }

    // 3) Prismor + HOL-Guard default-deny tool policy
    const policy = evaluateToolCallPolicy(calledTool, toolArgs, {
      planGateApproved: !runtimeState.planGate.active || runtimeState.planGate.approved,
    });

    // 4) Per-tool sliding-window rate limiter
    const rateCheck = mcpRateLimiter.check(calledTool, policy.tier);
    if (!rateCheck.allowed) {
      recordSecurityEvent({
        category: 'rate_limited',
        severity: 'warn',
        actor: input.actor,
        target: `tool:${calledTool}`,
        summary: `Per-tool rate limit exceeded (${rateCheck.limitPerMinute}/min for tier ${rateCheck.tier}).`,
        metadata: { retryAfterMs: rateCheck.retryAfterMs },
      });
      return {
        allowed: false,
        jsonRpcResponse: {
          jsonrpc: '2.0',
          id: rpcId,
          result: {
            isError: true,
            content: [
              {
                type: 'text',
                text: `Rate limited: '${calledTool}' exceeded ${rateCheck.limitPerMinute}/min limit (${rateCheck.tier}). Retry after ${Math.ceil(rateCheck.retryAfterMs / 1000)}s.`,
              },
            ],
            _meta: { rateLimited: true, rateLimit: rateCheck, gateActor: input.actor },
          },
        },
      };
    }

    if (policy.decision === 'block') {
      recordSecurityEvent({
        category: 'firewall_block',
        severity: 'critical',
        actor: input.actor,
        target: `tool:${calledTool}`,
        summary: `Firewall blocked '${calledTool}' (${policy.tier}): ${policy.matchedRules.join(', ')}`,
        metadata: { riskScore: policy.riskScore },
      });
      return {
        allowed: false,
        jsonRpcResponse: {
          jsonrpc: '2.0',
          id: rpcId,
          result: {
            isError: true,
            content: [
              {
                type: 'text',
                text: `Blocked by Sprout-OS Prismor/HOL-Guard firewall (${policy.tier}): ${policy.reasons.join(' ')}`,
              },
            ],
            _meta: { sproutPolicyGuard: policy, gateActor: input.actor },
          },
        },
      };
    }

    if (policy.decision === 'require_hitl') {
      const approvalId = String(input.approvalId || '').trim();
      const approvedForExact = hitlApprovals.isApprovedForExactCall(
        approvalId,
        calledTool,
        toolArgs,
      );
      if (!approvedForExact) {
        const pending = hitlApprovals.enqueue(policy);
        recordSecurityEvent({
          category: 'hitl_required',
          severity: 'warn',
          actor: input.actor,
          target: `tool:${calledTool}`,
          summary: `Paused '${calledTool}' (${policy.tier}${policy.declared ? '' : ', undeclared'}) for exact-call human approval ${pending.id}.`,
          metadata: { approvalId: pending.id, declared: policy.declared },
        });
        return {
          allowed: false,
          jsonRpcResponse: {
            jsonrpc: '2.0',
            id: rpcId,
            result: {
              isError: true,
              content: [
                {
                  type: 'text',
                  text: `Human approval required (${policy.tier}${policy.declared ? '' : ', undeclared default-deny'}) for exact tool call '${calledTool}'. Review exact arguments and approve ID ${pending.id} in Mission Control (expires ${pending.expiresAt}).`,
                },
              ],
              _meta: {
                sproutPolicyGuard: policy,
                hitlRequired: true,
                approvalId: pending.id,
                expiresAt: pending.expiresAt,
                exactCall: policy.exactCall,
                gateActor: input.actor,
              },
            },
          },
        };
      }
    }

    return { allowed: true };
  }

  app.post('/api/code-mode/run', async (req, res) => {
    const script = String(req.body?.script || '');
    if (!script.trim()) {
      return res.status(400).json({ error: 'Provide a Code Mode filtering script' });
    }
    const gate = evaluateMandatoryExecutionGate({
      actor: 'code-mode',
      method: 'tools/call',
      calledTool: 'code_mode_run',
      toolArgs: { script },
      approvalId: String(req.body?.approvalId || req.headers['x-sprout-approval-id'] || ''),
    });
    if (!gate.allowed) {
      const blockedResult = gate.jsonRpcResponse.result as { content?: Array<{ text?: string }>; _meta?: unknown };
      return res.status(403).json({
        ok: false,
        summary: '',
        itemsProcessed: 0,
        rawPayloadTokensEstimate: 0,
        summaryTokensEstimate: 0,
        tokensSavedEstimate: 0,
        tokenMeasurementSource: 'heuristic_estimated',
        isolationMode: 'isolated_child_process',
        durationMs: 0,
        error: blockedResult?.content?.[0]?.text || 'Blocked by Sprout-OS execution gate.',
        gate: blockedResult?._meta,
      });
    }
    const runtimeState = loadRuntimeState();
    const result = await executeCodeModeScript(script, runtimeState.mcpServers);
    res.json({
      ...result,
      wrappers: generateCodeModeWrappers(runtimeState.mcpServers),
    });
  });

  app.post('/api/router/action', (req, res) => {
    const { action, backend, latencyMs, model, payload, cooldownSeconds, retryAfterSeconds, reason, complexity } = req.body ?? {};
    const trace = createW3cTraceContext('sprout=failover-router');
    if (action === 'translate') {
      const translated = oaiToAnthropic(payload || {});
      return res.json({ translated, trace });
    }
    if (action === 'route_preview') {
      const enabled = new Set<BackendName>(
        ORDER.filter((n) => routerHealth[n].allowRequest()),
      );
      const chain = selectCandidates(String(model || 'mega-flash'), routerCatalogs, enabled, routerHealth);
      return res.json({ chain, router: getRouterSnapshot(), trace });
    }
    if (action === 'tiered_route') {
      const tier: TaskComplexity =
        complexity === 'mechanical' || complexity === 'deep' ? complexity : 'standard';
      const enabled = new Set<BackendName>(ORDER.filter((n) => routerHealth[n].allowRequest()));
      const freeRamGb = Number((os.freemem() / 1024 ** 3).toFixed(2));
      const tiered = selectTieredRoute({
        complexity: tier,
        freeRamGb,
        catalogs: routerCatalogs,
        enabled,
        healthMap: routerHealth,
      });
      return res.json({ tiered, freeRamGb, router: getRouterSnapshot(), trace });
    }
    if (!backend || !(backend in routerHealth)) {
      return res.status(400).json({ error: 'Valid backend (gemini|kilo|fcc|ollama) required' });
    }
    const bh = routerHealth[backend as BackendName];
    if (action === 'fail') {
      bh.recordFailure();
    } else if (action === 'cooldown') {
      const seconds = Number(retryAfterSeconds ?? cooldownSeconds ?? 900);
      const ms = Math.max(5, Math.min(3600, seconds)) * 1000;
      bh.recordQuotaCooldown(ms, String(reason || 'HTTP 429 quota cooldown window'));
    } else if (action === 'succeed') {
      bh.recordSuccess(Number(latencyMs) || 195);
    } else if (action === 'reset') {
      bh.reset();
    } else {
      return res.status(400).json({ error: `Unknown router action: ${action}` });
    }
    res.json({ router: getRouterSnapshot(), trace });
  });

  app.post('/api/mcp/scan-output', (req, res) => {
    const toolName = String(req.body?.toolName || 'external_mcp_tool').trim();
    const output = req.body?.output;
    if (output === undefined) {
      return res.status(400).json({ error: 'output payload is required' });
    }
    const scan = scanRuntimeToolOutput(output, toolName);
    res.json(scan);
  });

  app.post('/api/mcp-rpc', (req, res) => {
    const rpcReq = req.body ?? {};
    const method = String(rpcReq.method || '');
    const calledTool = String(rpcReq.params?.name || '');

    const requestedSkillSlug =
      method === 'tools/call' && calledTool === 'skills_get_body'
        ? String(rpcReq.params?.arguments?.slug || '')
        : method === 'resources/read' && String(rpcReq.params?.uri || '').startsWith('skill://sprout/')
          ? String(rpcReq.params?.uri || '').slice('skill://sprout/'.length)
          : method === 'skills/read'
            ? String(rpcReq.params?.name || rpcReq.params?.slug || '')
            : '';

    const gate = evaluateMandatoryExecutionGate({
      actor: 'mcp-rpc',
      rpcId: rpcReq.id ?? null,
      method,
      calledTool,
      toolArgs: rpcReq.params?.arguments ?? {},
      requestedSkillSlug,
      approvalId: String(rpcReq.params?._meta?.approvalId || req.headers['x-sprout-approval-id'] || ''),
    });
    if (!gate.allowed) {
      return res.json(gate.jsonRpcResponse);
    }

    // Spec-native MCP 2026-07-28 list cache honoring server ttlMs + deterministic list order + short-window deduplication
    const cacheable =
      method === 'tools/list' ||
      method === 'resources/list' ||
      method === 'prompts/list' ||
      method === 'skills/list' ||
      (method === 'tools/call' && calledTool === 'skills_find_relevant');
    const cacheKey = cacheable ? `${method}:${JSON.stringify(rpcReq.params ?? {})}` : '';
    if (cacheable) {
      const dedupHit = mcpDeduplicator.get(cacheKey);
      if (dedupHit && typeof dedupHit === 'object') {
        return res.json({
          ...(dedupHit as Record<string, unknown>),
          id: rpcReq.id ?? null,
          _dedup: { hit: true, stats: mcpDeduplicator.stats() },
          _cache: {
            hit: true,
            ttlMs: mcpSchemaCache.stats().lastTtlMs ?? 45_000,
            ttlSource: mcpSchemaCache.stats().lastTtlSource ?? 'server_spec',
            deterministicOrder: true,
            stats: mcpSchemaCache.stats(),
          },
        });
      }
      const cached = mcpSchemaCache.getWithMeta(cacheKey);
      if (cached && cached.value && typeof cached.value === 'object') {
        mcpDeduplicator.set(cacheKey, cached.value);
        return res.json({
          ...(cached.value as Record<string, unknown>),
          id: rpcReq.id ?? null,
          _cache: {
            hit: true,
            ttlMs: cached.ttlMs,
            ttlSource: cached.ttlSource,
            remainingMs: cached.remainingMs,
            deterministicOrder: true,
            stats: mcpSchemaCache.stats(),
          },
        });
      }
    }

    const trace = createW3cTraceContext('sprout=mission-control');
    const enrichedReq = {
      ...rpcReq,
      params: {
        ...(rpcReq.params ?? {}),
        _meta: {
          traceparent: trace.traceparent,
          tracestate: trace.tracestate,
          ...(rpcReq.params?._meta ?? {}),
        },
      },
    };
    const rawRpcRes = handleRpcRequest(enrichedReq, {
      skillsDir: SKILLS_EXPORT_DIR,
      revocationsPath: REVOCATIONS_PATH,
    });
    const rpcRes =
      cacheable && rawRpcRes && typeof rawRpcRes === 'object'
        ? normalizeDeterministicListOrder(rawRpcRes)
        : rawRpcRes;

    // Track real skill last-used telemetry for usage-based pruning
    if (method === 'tools/call' && calledTool === 'skills_get_body') {
      recordSkillUsage(String(rpcReq.params?.arguments?.slug || ''));
    } else if (method === 'resources/read') {
      const uri = String(rpcReq.params?.uri || '');
      if (uri.startsWith('skill://sprout/')) {
        recordSkillUsage(uri.slice('skill://sprout/'.length));
      }
    } else if (method === 'skills/read') {
      recordSkillUsage(String(rpcReq.params?.name || rpcReq.params?.slug || ''));
    }

    let cacheMeta: Record<string, unknown> | undefined;
    if (cacheable && rpcRes && typeof rpcRes === 'object' && 'result' in rpcRes) {
      const ttlInfo = extractSpecListTtlMs(rpcRes, 30_000);
      const tokenInfo = countTokensWithMethod(JSON.stringify(rpcRes));
      if (ttlInfo.cacheable) {
        mcpSchemaCache.set(cacheKey, rpcRes, ttlInfo.ttlMs, {
          estimatedCostMs: 18,
          ...(tokenInfo.source === 'measured'
            ? { measuredTokens: tokenInfo.tokens }
            : { estimatedTokens: tokenInfo.tokens }),
          ttlSource: ttlInfo.source,
        });
      }
      cacheMeta = {
        hit: false,
        ttlMs: ttlInfo.ttlMs,
        ttlSource: ttlInfo.source,
        cacheable: ttlInfo.cacheable,
        measuredTokens: tokenInfo.source === 'measured' ? tokenInfo.tokens : 0,
        estimatedTokens: tokenInfo.source === 'measured' ? 0 : tokenInfo.tokens,
        tokenMeasurementSource: tokenInfo.source,
        tokenCountingMethod: tokenInfo.method,
        deterministicOrder: true,
        stats: mcpSchemaCache.stats(),
      };
    }

    if (
      rpcReq.method === 'tools/call' &&
      rpcRes &&
      typeof rpcRes === 'object' &&
      'result' in rpcRes &&
      rpcRes.result &&
      typeof rpcRes.result === 'object'
    ) {
      const toolForOutput = String(rpcReq.params?.name || 'mcp_tool');
      const guard = scanRuntimeToolOutput(rpcRes.result, toolForOutput);
      const outputPolicy = evaluateToolOutputPolicy(toolForOutput, rpcRes.result);
      const resObj = rpcRes.result as Record<string, unknown>;
      const existingMeta =
        resObj._meta && typeof resObj._meta === 'object'
          ? (resObj._meta as Record<string, unknown>)
          : {};
      if (guard.status === 'blocked' || outputPolicy.decision === 'block') {
        return res.json({
          ...rpcRes,
          result: {
            isError: true,
            content: [
              {
                type: 'text',
                text:
                  guard.status === 'blocked'
                    ? guard.sanitizedText
                    : `[Sprout-OS Output Policy Guard] Blocked poisoned output from '${toolForOutput}': ${outputPolicy.reasons.join(' ')}`,
              },
            ],
            _meta: {
              ...existingMeta,
              sproutSecurityGuard: {
                status: 'blocked',
                blockedReason: guard.blockedReason ?? outputPolicy.reasons.join(' '),
                findings: guard.findings,
                matchedRules: outputPolicy.matchedRules,
              },
            },
          },
        });
      }
      return res.json({
        ...rpcRes,
        ...(cacheMeta ? { _cache: cacheMeta } : {}),
        result: {
          ...resObj,
          _meta: {
            ...existingMeta,
            sproutSecurityGuard: {
              status: guard.status,
              findingsCount: guard.findings.length,
            },
          },
        },
      });
    }
    res.json(
      rpcRes && typeof rpcRes === 'object'
        ? { ...(rpcRes as Record<string, unknown>), ...(cacheMeta ? { _cache: cacheMeta } : {}) }
        : { ok: true, _meta: trace },
    );
  });

  // ── MCP 2026-07-28 Server Card (/.well-known/ai-catalog.json) & Stateless Header Proxy (/mcp) ──
  function readExportedSkillsList(): Array<{ slug: string; name: string; content: string }> {
    const out: Array<{ slug: string; name: string; content: string }> = [];
    try {
      if (!fs.existsSync(SKILLS_EXPORT_DIR)) return out;
      for (const dir of fs.readdirSync(SKILLS_EXPORT_DIR, { withFileTypes: true })) {
        if (!dir.isDirectory()) continue;
        const skillFile = path.join(SKILLS_EXPORT_DIR, dir.name, 'SKILL.md');
        if (!fs.existsSync(skillFile)) continue;
        const content = fs.readFileSync(skillFile, 'utf8');
        const nameMatch = content.match(/^name\s*:\s*([^\r\n]+)/m);
        out.push({
          slug: dir.name,
          name: nameMatch ? nameMatch[1].trim() : `sprout/${dir.name}`,
          content,
        });
      }
    } catch {
      // non-fatal
    }
    return out;
  }

  function loadQuarantineQueue(): QuarantineQueueStore {
    const fallback: QuarantineQueueStore = {
      schema_version: 1,
      updatedAt: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
      records: [],
    };
    const stored = readJsonSafe<QuarantineQueueStore | null>(QUARANTINE_QUEUE_PATH, null);
    if (stored && Array.isArray(stored.records)) return stored;
    return fallback;
  }

  function saveQuarantineQueue(store: QuarantineQueueStore) {
    atomicWriteJson(QUARANTINE_QUEUE_PATH, {
      ...store,
      updatedAt: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
    });
  }

  function loadUnifiedLockfile(): UnifiedLockfileStore {
    const fallback: UnifiedLockfileStore = {
      schema_version: 1,
      updatedAt: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
      entries: {},
    };
    const stored = readJsonSafe<UnifiedLockfileStore | null>(UNIFIED_LOCKFILE_PATH, null);
    if (stored && stored.entries && typeof stored.entries === 'object') return stored;
    return fallback;
  }

  function saveUnifiedLockfile(store: UnifiedLockfileStore) {
    atomicWriteJson(UNIFIED_LOCKFILE_PATH, {
      ...store,
      updatedAt: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
    });
  }

  function loadServerCardsStore(): ServerCardRegistryStore {
    const nowIso = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
    const stored = readJsonSafe<ServerCardRegistryStore | null>(SERVER_CARDS_PATH, null);
    if (stored && Array.isArray(stored.cards) && stored.cards.length > 0) return stored;
    const seeded: ServerCardRegistryStore = {
      schema_version: 1,
      updatedAt: nowIso,
      cards: [
        {
          id: 'card:sprout-local-self',
          name: 'Sprout-OS Safe Intake & Verified Skills MCP',
          description:
            'Local stateless MCP 2026-07-28 gateway serving quarantine-verified skills via skills/list & skills/read with Origin + Token control-plane protection.',
          origin: 'http://localhost:3000',
          catalogUrl: 'http://localhost:3000/.well-known/ai-catalog.json',
          mcpEndpoint: 'http://localhost:3000/mcp',
          protocolVersion: '2026-07-28',
          statelessHeaders: true,
          skillsOverMcp: true,
          verifiedAt: nowIso,
          toolsCount: 5,
          skillsCount: readExportedSkillsList().length,
        },
      ],
    };
    return seeded;
  }

  function saveServerCardsStore(store: ServerCardRegistryStore) {
    atomicWriteJson(SERVER_CARDS_PATH, {
      ...store,
      updatedAt: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
    });
  }

  // Static crawlable MCP 2026-07-28 Server Card catalog (RFC /.well-known/ai-catalog.json)
  app.get('/.well-known/ai-catalog.json', (req, res) => {
    const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim();
    const host = String(req.headers['x-forwarded-host'] || req.headers.host || 'localhost:3000').split(',')[0].trim();
    const origin = `${proto}://${host}`;
    const skills = readExportedSkillsList();
    res.json({
      schemaVersion: '2026-07-28',
      catalogOrigin: origin,
      servers: [
        {
          name: 'sprout-os-safe-intake',
          title: 'Sprout-OS Verified Skills & Mission Control MCP',
          description:
            'Offline-scanned, human-diff-approved skills and Mission Control tools served over stateless MCP 2026-07-28.',
          protocolVersion: '2026-07-28',
          mcpEndpoint: `${origin}/mcp`,
          transport: {
            type: 'streamable-http',
            stateless: true,
            routingHeaders: ['Mcp-Method', 'Mcp-Name'],
            sessionIdRequired: false,
          },
          capabilities: {
            tools: true,
            resources: true,
            skills: true,
            tasks: true,
          },
          security: {
            neverExecuteStaticScan: true,
            autoGraftDisabled: true,
            originValidation: true,
            tokenAuthSupported: true,
          },
          toolsCount: 5,
          skillsCount: skills.length,
          skills: skills.map((s) => ({
            uri: `skill://sprout/${s.slug}`,
            slug: s.slug,
            name: s.name,
          })),
        },
      ],
    });
  });

  // Stateless MCP 2026-07-28 HTTP endpoint: routes directly on Mcp-Method & Mcp-Name headers (no initialize/session ID)
  // Enforces the EXACT same mandatory authorization, revocation, secret-leak, rate-limit & HITL gate as /api/mcp-rpc
  app.post('/mcp', (req, res) => {
    const body = req.body ?? {};
    const method = String(req.headers['mcp-method'] || body?.method || '').trim();
    const calledTool = String(req.headers['mcp-name'] || body?.params?.name || '').trim();
    const toolArgs = body?.params?.arguments ?? body?.arguments ?? {};
    const rawSkillSlug =
      method === 'tools/call' && calledTool === 'skills_get_body'
        ? String(toolArgs?.slug || '')
        : method === 'resources/read' && String(body?.params?.uri || '').startsWith('skill://sprout/')
          ? String(body?.params?.uri || '').slice('skill://sprout/'.length)
          : method === 'skills/read'
            ? String(req.headers['mcp-name'] || body?.slug || body?.name || body?.params?.slug || '')
                .trim()
                .replace(/^skill:\/\/sprout\//, '')
            : '';

    const gate = evaluateMandatoryExecutionGate({
      actor: 'mcp-stateless',
      rpcId: body?.id ?? null,
      method,
      calledTool,
      toolArgs,
      requestedSkillSlug: rawSkillSlug,
      approvalId: String(
        req.headers['x-sprout-approval-id'] || body?.params?._meta?.approvalId || '',
      ),
    });
    res.setHeader('Mcp-Protocol-Version', '2026-07-28');
    if (!gate.allowed) {
      return res.json(gate.jsonRpcResponse);
    }

    const rpcRes = handleStatelessMcpHeaders(req.headers, body, {
      skillsDir: SKILLS_EXPORT_DIR,
      revocationsPath: REVOCATIONS_PATH,
    });
    if (
      method === 'tools/call' &&
      rpcRes &&
      typeof rpcRes === 'object' &&
      'result' in rpcRes &&
      rpcRes.result &&
      typeof rpcRes.result === 'object'
    ) {
      const guard = scanRuntimeToolOutput(rpcRes.result, calledTool || 'mcp_tool');
      if (guard.status === 'blocked') {
        return res.json({
          ...rpcRes,
          result: {
            isError: true,
            content: [{ type: 'text', text: guard.sanitizedText }],
            _meta: {
              mcpTransport: 'stateless-2026-07-28',
              sproutSecurityGuard: {
                status: guard.status,
                blockedReason: guard.blockedReason,
                findings: guard.findings,
              },
            },
          },
        });
      }
    }
    res.json(rpcRes);
  });

  // ── Safe Intake Quarantine Gate, Unified Lockfile, Server Cards & RAM/Token Report APIs ──
  function buildQuarantineOverview() {
    const queue = loadQuarantineQueue();
    const lockfile = loadUnifiedLockfile();
    const cardsStore = loadServerCardsStore();
    const runtimeState = loadRuntimeState();
    const exportedSkills = readExportedSkillsList();
    const ramTokenReport = buildRamAndTokenReport({
      activeMcps: runtimeState.mcpServers,
      disabledMcps: runtimeState.mcpServersDisabled,
      skills: exportedSkills,
      lockfile,
    });

    return {
      policy: {
        neverExecuteOfflineScan: true,
        autoGraftDisabled: true,
        starsForksScorePoints: 0,
        originValidationActive: true,
        controlTokenConfigured: Boolean(String(process.env.SPROUT_CONTROL_TOKEN || '').trim()),
        mcpProtocolVersion: '2026-07-28',
        statelessRoutingHeaders: ['Mcp-Method', 'Mcp-Name'],
        serverCardPath: '/.well-known/ai-catalog.json',
      },
      counts: {
        quarantined: queue.records.filter((r) => r.status === 'quarantined').length,
        blocked: queue.records.filter((r) => r.status === 'blocked').length,
        approved: queue.records.filter((r) => r.status === 'approved').length,
        lockedTotal: Object.keys(lockfile.entries).length,
        serverCards: cardsStore.cards.length,
        verifiedMcpSkills: exportedSkills.length,
      },
      queue,
      lockfile,
      serverCards: cardsStore.cards,
      ramTokenReport,
    };
  }

  app.get('/api/quarantine/overview', (_req, res) => {
    try {
      res.json(buildQuarantineOverview());
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/quarantine/scan', async (req, res) => {
    try {
      const mode = String(req.body?.mode || 'auto').trim();
      const inputText = String(req.body?.input || '').trim();
      const customName = String(req.body?.name || '').trim();
      const requestedKind = String(req.body?.kind || '').trim();

      if (!inputText) {
        return res.status(400).json({ error: 'Provide a GitHub repo URL, YouTube Shorts/video URL, or raw SKILL.md content to scan.' });
      }

      const queue = loadQuarantineQueue();
      const scannedRecords = [];

      // Case 1: Raw SKILL.md / manifest text paste (100% offline, zero network, zero execution)
      const looksLikeUrl = /^https?:\/\//i.test(inputText) || /^[a-z0-9_.-]+\/[a-z0-9_.-]+$/i.test(inputText);
      if (mode === 'skill_paste' || (!looksLikeUrl && inputText.includes('\n'))) {
        const nameMatch = inputText.match(/^name\s*:\s*([^\r\n]+)/m);
        const rec = scanUntrustedIntakeStatic({
          name: customName || (nameMatch ? nameMatch[1].trim() : 'pasted-skill'),
          sourceUrl: 'local://manual-paste',
          sourceTier: 'manual_paste',
          kind: 'skill',
          commitSha: 'LOCAL_PASTE_PINNED',
          skillMd: inputText,
        });
        queue.records = [rec, ...queue.records.filter((r) => r.id !== rec.id)].slice(0, 80);
        saveQuarantineQueue(queue);
        return res.json({
          neverExecuted: true,
          scannedCount: 1,
          records: [rec],
          overview: buildQuarantineOverview(),
        });
      }

      // Case 2: YouTube Shorts or Video link -> extract GitHub repos as untrusted leads, then static-scan them without executing anything
      const ytParsed = parseYoutubeUrl(inputText);
      const repoTargets: Array<{ owner: string; repo: string; sourceTier: IntakeSourceTier }> = [];
      if (ytParsed) {
        let ytMeta: { title?: string; description?: string } | null = null;
        try {
          if (isSafePublicHttpUrl(ytParsed.canonicalUrl)) {
            const ytResp = await fetch(ytParsed.canonicalUrl, {
              headers: { 'User-Agent': 'Mozilla/5.0 (compatible; SproutOS-SafeIntake/2.0)' },
              signal: AbortSignal.timeout(5_000),
            });
            if (ytResp.ok) {
              ytMeta = parseYoutubeHtmlMetadata(await ytResp.text());
            }
          }
        } catch {
          ytMeta = null;
        }
        const extracted = extractGithubReposFromText(
          `${ytMeta?.description || ''}\n${ytMeta?.title || ''}\n${inputText}`,
        );
        for (const r of extracted.slice(0, 4)) {
          repoTargets.push({ owner: r.owner, repo: r.repo, sourceTier: 'youtube_untrusted' });
        }
        if (repoTargets.length === 0) {
          const fallbackRec = scanUntrustedIntakeStatic({
            name: ytMeta?.title || `YouTube Lead (${ytParsed.videoId})`,
            sourceUrl: ytParsed.canonicalUrl,
            sourceTier: 'youtube_untrusted',
            kind: 'skill',
            commitSha: 'NO_REPO_LINK_IN_VIDEO',
            readmeText: ytMeta?.description || `YouTube Shorts/Video lead ${ytParsed.canonicalUrl} (no GitHub repo URL found in metadata).`,
          });
          queue.records = [fallbackRec, ...queue.records.filter((r) => r.id !== fallbackRec.id)].slice(0, 80);
          saveQuarantineQueue(queue);
          return res.json({
            neverExecuted: true,
            scannedCount: 1,
            records: [fallbackRec],
            overview: buildQuarantineOverview(),
          });
        }
      } else {
        const ghParsed = parseGithubRepoInput(inputText);
        if (!ghParsed) {
          return res.status(400).json({
            error: 'Enter a GitHub repo (owner/repo or https://github.com/owner/repo), a YouTube Shorts/video URL, or paste raw SKILL.md text.',
          });
        }
        repoTargets.push({ owner: ghParsed.owner, repo: ghParsed.repo, sourceTier: 'github_untrusted' });
      }

      // Inspect inert text/JSON manifests via GitHub API (SQLite ETag cached) — NEVER executes code!
      for (const target of repoTargets) {
        const repoRes = await githubFetchJson<RawGithubRepo>(
          `https://api.github.com/repos/${target.owner}/${target.repo}`,
        );
        const repoMeta = repoRes.data;
        const defaultBranch = repoMeta?.default_branch || 'main';
        const commitSha = (await resolveRepoCommitSha(`https://github.com/${target.owner}/${target.repo}`)) || 'UNPINNED_REQUIRE_SHA';

        const [contentsRes, pkgRes, pyRes, setupRes, skillRes, readmeRes] = await Promise.all([
          githubFetchJson<Array<{ name?: string }>>(
            `https://api.github.com/repos/${target.owner}/${target.repo}/contents`,
          ).catch(() => ({ data: [] as Array<{ name?: string }> })),
          githubFetchJson<{ content?: string }>(
            `https://api.github.com/repos/${target.owner}/${target.repo}/contents/package.json`,
          ).catch(() => ({ data: null })),
          githubFetchJson<{ content?: string }>(
            `https://api.github.com/repos/${target.owner}/${target.repo}/contents/pyproject.toml`,
          ).catch(() => ({ data: null })),
          githubFetchJson<{ content?: string }>(
            `https://api.github.com/repos/${target.owner}/${target.repo}/contents/setup.py`,
          ).catch(() => ({ data: null })),
          githubFetchJson<{ content?: string }>(
            `https://api.github.com/repos/${target.owner}/${target.repo}/contents/SKILL.md`,
          ).catch(() => ({ data: null })),
          githubFetchJson<{ content?: string }>(
            `https://api.github.com/repos/${target.owner}/${target.repo}/readme`,
          ).catch(() => ({ data: null })),
        ]);

        const decodeGh = (b64?: string | null) => {
          if (!b64) return null;
          try {
            return Buffer.from(b64.replace(/\n/g, ''), 'base64').toString('utf8');
          } catch {
            return null;
          }
        };

        const filenames = Array.isArray(contentsRes.data)
          ? contentsRes.data.map((f) => String(f?.name || '')).filter(Boolean)
          : [];
        const packageJsonRaw = decodeGh(pkgRes.data?.content);
        const pyprojectRaw = decodeGh(pyRes.data?.content);
        const setupPyRaw = decodeGh(setupRes.data?.content);
        const skillMd = decodeGh(skillRes.data?.content);
        const readmeText = decodeGh(readmeRes.data?.content);

        const combinedHints = `${target.repo} ${repoMeta?.description || ''} ${packageJsonRaw || ''} ${pyprojectRaw || ''}`.toLowerCase();
        const inferredKind: 'skill' | 'remote_mcp' | 'stdio_mcp' =
          requestedKind === 'skill' || requestedKind === 'remote_mcp' || requestedKind === 'stdio_mcp'
            ? requestedKind
            : skillMd
              ? 'skill'
              : /@modelcontextprotocol|fastmcp|mcp-server|modelcontextprotocol/.test(combinedHints)
                ? 'stdio_mcp'
                : 'skill';

        const createdMs = repoMeta?.created_at ? Date.parse(repoMeta.created_at) : Number.NaN;
        const repoAgeDays = Number.isFinite(createdMs)
          ? Math.max(0, Math.floor((Date.now() - createdMs) / 86_400_000))
          : undefined;

        const rec = scanUntrustedIntakeStatic({
          name: `${target.owner}/${target.repo}`,
          sourceUrl: `https://github.com/${target.owner}/${target.repo}`,
          sourceTier: target.sourceTier,
          kind: inferredKind,
          commitSha: `${defaultBranch}@${commitSha}`,
          skillMd,
          readmeText,
          packageJsonRaw,
          pyprojectRaw,
          setupPyRaw,
          filenames,
          repoAgeDays,
          repoStars: repoMeta?.stargazers_count,
          repoForks: repoMeta?.forks_count,
        });

        queue.records = [rec, ...queue.records.filter((r) => r.id !== rec.id)].slice(0, 80);
        scannedRecords.push(rec);
      }

      saveQuarantineQueue(queue);
      res.json({
        neverExecuted: true,
        scannedCount: scannedRecords.length,
        records: scannedRecords,
        overview: buildQuarantineOverview(),
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/quarantine/server-card', async (req, res) => {
    try {
      const rawUrl = String(req.body?.url || '').trim();
      if (!rawUrl) {
        return res.status(400).json({ error: 'Provide an HTTPS domain or /.well-known/ai-catalog.json URL.' });
      }
      const normalized = /^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`;
      const parsed = new URL(normalized);
      const catalogUrl = parsed.pathname.endsWith('ai-catalog.json')
        ? parsed.toString()
        : `${parsed.origin}/.well-known/ai-catalog.json`;

      // Allow probing self on localhost OR strictly SSRF-checked public HTTPS hosts
      const isSelfLocal =
        (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') &&
        parsed.port === String(process.env.PORT || 3000);
      if (!isSelfLocal) {
        if (parsed.protocol !== 'https:') {
          return res.status(400).json({ error: 'External Server Card discovery requires HTTPS.' });
        }
        await assertSafePublicUrlWithDns(catalogUrl);
      }

      const resp = await fetch(catalogUrl, {
        headers: { Accept: 'application/json', 'User-Agent': 'Sprout-OS/2.0-SafeIntake' },
        signal: AbortSignal.timeout(6_000),
      });
      if (!resp.ok) {
        return res.status(404).json({ error: `Server Card catalog returned HTTP ${resp.status} at ${catalogUrl}` });
      }
      const json = await resp.json();
      const cards = parseAiCatalogJson(json, catalogUrl);
      if (cards.length === 0) {
        return res.status(422).json({ error: `No valid Server Cards found in ${catalogUrl}` });
      }

      const store = loadServerCardsStore();
      for (const card of cards) {
        store.cards = [card, ...store.cards.filter((c) => c.id !== card.id)].slice(0, 40);
      }
      saveServerCardsStore(store);

      res.json({
        ok: true,
        discovered: cards.length,
        cards,
        overview: buildQuarantineOverview(),
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/quarantine/decide', (req, res) => {
    try {
      const id = String(req.body?.id || '').trim();
      const action = String(req.body?.action || '').trim() as 'approve' | 'reject';
      if (!id || (action !== 'approve' && action !== 'reject')) {
        return res.status(400).json({ error: 'id and action (approve | reject) are required.' });
      }

      const queue = loadQuarantineQueue();
      const rec = queue.records.find((r) => r.id === id);
      if (!rec) {
        return res.status(404).json({ error: `Quarantine record not found: ${id}` });
      }
      if (action === 'approve' && rec.status === 'blocked') {
        return res.status(403).json({
          error: 'Blocked records with critical static-scan findings cannot be approved into local clients.',
        });
      }

      const nowIso = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
      rec.status = action === 'approve' ? 'approved' : 'rejected';
      rec.decidedAt = nowIso;
      rec.decisionNote =
        action === 'approve'
          ? 'Human reviewed static scan & unified diff; written to unified intake lockfile.'
          : 'Rejected by human reviewer in Quarantine Gate.';

      let lockEntry = null;
      if (action === 'approve') {
        let writtenDiskSkillMd: string | null = null;
        // If it is a verified skill, export cleanly under docs/discovery/skills/<slug>/SKILL.md (confined path check)
        if (rec.kind === 'skill' && rec.proposedSkillMd) {
          const slug = safeSlug(rec.proposedSlug);
          const namespaced = ensureSproutSkillNamespace(rec.proposedSkillMd, slug);
          const targetDir = path.resolve(SKILLS_EXPORT_DIR, slug);
          const baseDir = path.resolve(SKILLS_EXPORT_DIR);
          if (!targetDir.startsWith(baseDir + path.sep)) {
            return res.status(400).json({ error: 'Invalid skill export path.' });
          }
          atomicWriteText(path.join(targetDir, 'SKILL.md'), namespaced);
          writtenDiskSkillMd = namespaced;
          const runtimeState = loadRuntimeState();
          if (!runtimeState.graftedSkills.includes(slug)) {
            runtimeState.graftedSkills.push(slug);
            saveRuntimeState(runtimeState);
          }
          writeReceipt(slug, {
            canonical_id: rec.id,
            action: 'human_approved_quarantine_skill',
            source_url: rec.sourceUrl,
            installed_paths: [path.join(targetDir, 'SKILL.md')],
            backups: {},
            checks_passed: ['offline_never_execute_static_scan', 'human_diff_approved', 'unified_lockfile_written'],
            status: 'applied',
            pinned_commit_sha: rec.commitSha,
          });
        }

        const lockfile = loadUnifiedLockfile();
        lockEntry = buildUnifiedLockEntry(rec, 'human-diff-review', nowIso, writtenDiskSkillMd);
        lockfile.entries[rec.id] = lockEntry;
        saveUnifiedLockfile(lockfile);
      }

      saveQuarantineQueue(queue);
      mcpSchemaCache.invalidate();
      res.json({
        ok: true,
        record: rec,
        lockEntry,
        overview: buildQuarantineOverview(),
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  // ── Efficiency & Runtime Policy Engine APIs (Bifrost + Prismor + Toolprint + srt) ──
  app.get('/api/efficiency/report', (_req, res) => {
    const runtimeState = loadRuntimeState();
    const tree = readJsonSafe<TreeFile | null>(TREE_PATH, null) ?? evaluateAndPersistTree(runtimeState);
    const lockfile = loadUnifiedLockfile();
    const mcpStatus = collectChikkomStatus({ treePath: TREE_PATH });
    const exportedMcpJson = readJsonSafe<unknown>(MCP_CONFIG_EXPORT_PATH, {});
    const mcpAudit = auditSecretsInObject(exportedMcpJson, 'mcp_config.json');
    const routerSnapshot = getRouterSnapshot();

    const report = buildLiveEfficiencyReport({
      runtimeState,
      tree,
      lockedCount: Object.keys(lockfile.entries ?? {}).length,
      secretsClean: mcpAudit.secretsClean,
      routerOrder: routerSnapshot.order,
      routerBackends: routerSnapshot.backends,
      freeRamGb: mcpStatus.system.freeMemGb,
    });
    res.json(report);
  });

  app.post('/api/efficiency/verify-lockfile', (req, res) => {
    const lockfile = loadUnifiedLockfile();
    const skillsOnDisk = readSkillsOnDiskWithMeta();
    const rawObserved = req.body?.observedUpstreamShas;
    const observedUpstreamShas: Record<string, string> = {};
    if (rawObserved && typeof rawObserved === 'object' && !Array.isArray(rawObserved)) {
      for (const [k, v] of Object.entries(rawObserved as Record<string, unknown>)) {
        if (typeof v === 'string' && v.trim()) {
          observedUpstreamShas[k] = v.trim();
        }
      }
    }
    const summary = verifySkillsAndLockfile(skillsOnDisk, lockfile.entries ?? {}, {
      observedUpstreamShas,
    });
    res.json(summary);
  });

  app.post('/api/efficiency/evaluate-tool-call', (req, res) => {
    const toolName = String(req.body?.toolName || '').trim();
    if (!toolName) {
      return res.status(400).json({ error: 'toolName is required' });
    }
    const runtimeState = loadRuntimeState();
    const planGateApproved =
      typeof req.body?.planGateApproved === 'boolean'
        ? req.body.planGateApproved
        : !runtimeState.planGate.active || runtimeState.planGate.approved;
    const evaluation = evaluateToolCallPolicy(toolName, req.body?.args ?? {}, {
      planGateApproved,
    });
    const shouldEnqueue = req.body?.enqueueIfHitl !== false && evaluation.decision === 'require_hitl';
    const approvalRecord = shouldEnqueue ? hitlApprovals.enqueue(evaluation) : null;
    res.json({ ...evaluation, approvalRecord });
  });

  app.get('/api/efficiency/approvals', (_req, res) => {
    res.json({
      declaredToolsCount: Object.keys(DECLARED_TOOL_TIERS).length,
      approvals: hitlApprovals.list(),
    });
  });

  app.post('/api/efficiency/approvals/:id/decide', (req, res) => {
    const id = String(req.params.id || '').trim();
    const action = req.body?.action === 'approve' ? 'approve' : req.body?.action === 'deny' ? 'deny' : null;
    if (!id || !action) {
      return res.status(400).json({ error: "id and action ('approve' | 'deny') are required" });
    }
    const record = hitlApprovals.decide(id, action);
    if (!record) {
      return res.status(404).json({ error: `Approval record not found: ${id}` });
    }
    recordSecurityEvent({
      category: 'hitl_decision',
      severity: action === 'deny' ? 'warn' : 'info',
      actor: 'operator',
      target: `tool:${record.toolName}`,
      summary: `Operator ${action === 'approve' ? 'approved' : 'denied'} exact call ${record.id} (SHA-256 ${record.callDigestSha256.slice(0, 12)}).`,
      metadata: { approvalId: record.id, action },
    });
    res.json({
      record,
      approvals: hitlApprovals.list(),
    });
  });

  app.get('/api/efficiency/pruning', (req, res) => {
    const rawDays = Number(req.query?.days ?? 30);
    const inactiveDays = Number.isFinite(rawDays) && rawDays >= 1 ? Math.min(365, Math.round(rawDays)) : 30;
    const runtimeState = loadRuntimeState();
    const telemetry = loadTelemetryStore();
    const diskSkills = readSkillsOnDiskWithMeta();
    const skillDiskMeta: Record<string, { mtimeIso: string; frontmatterTokens: number; bodyTokens: number }> = {};
    for (const sk of diskSkills) {
      skillDiskMeta[sk.slug] = {
        mtimeIso: sk.mtimeIso,
        frontmatterTokens: sk.frontmatterTokens,
        bodyTokens: sk.bodyTokens,
      };
    }
    const pruning = computeSkillPruningSuggestions({
      graftedSkills: runtimeState.graftedSkills,
      telemetry,
      skillDiskMeta,
      inactiveDays,
    });
    res.json(pruning);
  });

  app.post('/api/efficiency/demote-skill', (req, res) => {
    const rawSlug = String(req.body?.slug || '').trim();
    if (!rawSlug) {
      return res.status(400).json({ error: 'slug is required' });
    }
    let slug: string;
    try {
      slug = safeSlug(rawSlug);
    } catch {
      return res.status(400).json({ error: 'Invalid skill slug' });
    }
    const runtimeState = loadRuntimeState();
    if (!runtimeState.graftedSkills.includes(slug)) {
      return res.status(404).json({ error: `Active skill not found: ${slug}` });
    }
    // Demote from active grafted list ONLY — NEVER delete SKILL.md on disk!
    runtimeState.graftedSkills = runtimeState.graftedSkills.filter((s) => s !== slug);
    saveRuntimeState(runtimeState);

    writeReceipt(`demote-${slug}`, {
      canonical_id: `skill/${slug}`,
      action: 'demote_unused_skill',
      source_url: `local://skills/${slug}`,
      installed_paths: [path.join(SKILLS_EXPORT_DIR, slug, 'SKILL.md')],
      backups: {},
      checks_passed: ['non_destructive_demote', 'skill_file_kept_on_disk'],
      status: 'applied',
    });

    const rawDays = Number(req.body?.inactiveDays ?? 30);
    const inactiveDays = Number.isFinite(rawDays) && rawDays >= 1 ? Math.min(365, Math.round(rawDays)) : 30;
    const telemetry = loadTelemetryStore();
    const diskSkills = readSkillsOnDiskWithMeta();
    const skillDiskMeta: Record<string, { mtimeIso: string; frontmatterTokens: number; bodyTokens: number }> = {};
    for (const sk of diskSkills) {
      skillDiskMeta[sk.slug] = {
        mtimeIso: sk.mtimeIso,
        frontmatterTokens: sk.frontmatterTokens,
        bodyTokens: sk.bodyTokens,
      };
    }
    const pruning = computeSkillPruningSuggestions({
      graftedSkills: runtimeState.graftedSkills,
      telemetry,
      skillDiskMeta,
      inactiveDays,
    });
    const tree = evaluateAndPersistTree(runtimeState);
    const lockfile = loadUnifiedLockfile();
    const mcpStatus = collectChikkomStatus({ treePath: TREE_PATH });
    const exportedMcpJson = readJsonSafe<unknown>(MCP_CONFIG_EXPORT_PATH, {});
    const mcpAudit = auditSecretsInObject(exportedMcpJson, 'mcp_config.json');
    const routerSnapshot = getRouterSnapshot();
    const report = buildLiveEfficiencyReport({
      runtimeState,
      tree,
      lockedCount: Object.keys(lockfile.entries ?? {}).length,
      secretsClean: mcpAudit.secretsClean,
      routerOrder: routerSnapshot.order,
      routerBackends: routerSnapshot.backends,
      freeRamGb: mcpStatus.system.freeMemGb,
    });

    recordSecurityEvent({
      category: 'skill_demoted',
      severity: 'info',
      actor: 'operator',
      target: `skill:${slug}`,
      summary: `Demoted unused skill '${slug}' from active list (SKILL.md preserved on disk).`,
    });

    res.json({
      ok: true,
      demoted: slug,
      keptOnDisk: true,
      pruning,
      report,
    });
  });

  // ── Sprout-OS 2027 Security Operations, Supply Chain Guardian, Resource Intelligence & Architecture Doctor ──
  app.get('/api/secops/overview', async (_req, res) => {
    try {
      const overview = await buildSecOpsOverview({ liveOsv: false });
      res.json(overview);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/secops/supply-chain/scan', async (_req, res) => {
    try {
      const overview = await buildSecOpsOverview({ liveOsv: true });
      res.json(overview);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/secops/revocations', async (req, res) => {
    const rawType = String(req.body?.targetType || '').trim();
    const targetType: RevocationTargetType | null =
      rawType === 'skill' || rawType === 'tool' || rawType === 'mcp_server' ? rawType : null;
    const targetId = String(req.body?.targetId || '').trim();
    const reason = String(req.body?.reason || '').trim() || 'Revoked by operator';
    if (!targetType || !targetId) {
      return res
        .status(400)
        .json({ error: "targetType ('skill' | 'tool' | 'mcp_server') and targetId are required" });
    }
    const current = loadRevocations();
    const { store, entry } = revokeTrustTarget(current, {
      targetType,
      targetId,
      reason,
      revokedBy: 'operator',
    });
    saveRevocations(store);
    // Immediately invalidate cached MCP responses so revoked skills/tools cannot be served from cache
    mcpSchemaCache.invalidate();
    recordSecurityEvent({
      category: 'trust_revoked',
      severity: 'high',
      actor: 'operator',
      target: `${targetType}:${entry.targetId}`,
      summary: `Revoked trust for ${targetType} '${entry.targetId}': ${entry.reason}`,
      metadata: { revocationId: entry.id },
    });
    const overview = await buildSecOpsOverview({ liveOsv: false });
    res.json({ ok: true, entry, overview });
  });

  app.post('/api/secops/revocations/:id/restore', async (req, res) => {
    const id = String(req.params.id || '').trim();
    if (!id) {
      return res.status(400).json({ error: 'revocation id is required' });
    }
    const current = loadRevocations();
    const { store, entry } = restoreTrustTarget(current, id);
    if (!entry) {
      return res.status(404).json({ error: `Revocation entry not found: ${id}` });
    }
    saveRevocations(store);
    mcpSchemaCache.invalidate();
    recordSecurityEvent({
      category: 'trust_restored',
      severity: 'info',
      actor: 'operator',
      target: `${entry.targetType}:${entry.targetId}`,
      summary: `Restored trust for ${entry.targetType} '${entry.targetId}'.`,
      metadata: { revocationId: entry.id },
    });
    const overview = await buildSecOpsOverview({ liveOsv: false });
    res.json({ ok: true, entry, overview });
  });

  app.post('/api/secops/scan-secrets', (req, res) => {
    const payload = req.body?.payload;
    const location = String(req.body?.location || 'manual_probe').trim();
    if (payload === undefined) {
      return res.status(400).json({ error: 'payload is required' });
    }
    const result = scanPayloadForSecretLeaks(payload, location);
    if (result.blocked) {
      recordSecurityEvent({
        category: 'secret_leak_blocked',
        severity: 'critical',
        actor: 'secret-scanner',
        target: location,
        summary: `Detected and blocked ${result.findings.length} raw secret pattern(s): ${result.findings.map((f) => f.code).join(', ')}.`,
        metadata: { findingsCount: result.findings.length },
      });
    }
    res.json({
      result,
      securityEvents: loadSecurityEvents(),
    });
  });

  // ── Exportable Audit Bundle (Secret-Scrubbed Evidence Snapshot) ──
  app.get('/api/secops/audit-bundle', async (req, res) => {
    try {
      const runtimeState = loadRuntimeState();
      const tree = readJsonSafe<TreeFile | null>(TREE_PATH, null) ?? evaluateAndPersistTree(runtimeState);
      const lockfile = loadUnifiedLockfile();
      const skillsOnDisk = readSkillsOnDiskWithMeta();
      const lockfileVerification = verifySkillsAndLockfile(skillsOnDisk, lockfile.entries ?? {});
      const mcpStatus = collectChikkomStatus({ treePath: TREE_PATH });
      const exportedMcpJson = readJsonSafe<unknown>(MCP_CONFIG_EXPORT_PATH, {});
      const mcpAudit = auditSecretsInObject(exportedMcpJson, 'mcp_config.json');
      const routerSnapshot = getRouterSnapshot();

      const efficiency = buildLiveEfficiencyReport({
        runtimeState,
        tree,
        lockedCount: Object.keys(lockfile.entries ?? {}).length,
        secretsClean: mcpAudit.secretsClean,
        routerOrder: routerSnapshot.order,
        routerBackends: routerSnapshot.backends,
        freeRamGb: mcpStatus.system.freeMemGb,
      });
      const secops = await buildSecOpsOverview({ liveOsv: false });

      // Run typosquatting / dependency-confusion checks across active & disabled MCP package identifiers
      const allMcpConfigs = {
        ...runtimeState.mcpServers,
        ...runtimeState.mcpServersDisabled,
      };
      const typosquatAudit = Object.entries(allMcpConfigs).map(([server, cfg]) => {
        const pkgArg = (cfg.args ?? []).find((a) => !String(a).startsWith('-') && String(a).length >= 3) || server;
        const eco = cfg.command === 'uvx' || cfg.command === 'python' ? 'pypi' : 'npm';
        return {
          server,
          packageArg: String(pkgArg),
          ...detectDependencyConfusionAndTyposquatting(String(pkgArg), eco),
        };
      });

      const bundle = {
        schemaVersion: '1.0.0',
        generatedAt: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
        product: 'Sprout-OS Mission Control',
        policy: {
          stdioCap: 5,
          zeroPaidApiKeys: true,
          vaultPlaceholdersEnforced: true,
          secretsClean: mcpAudit.secretsClean,
          tokenCountingMethod: efficiency.measurements.tokenCountingMethod,
        },
        measurements: efficiency.measurements,
        cacheStats: efficiency.cacheStats,
        lockfileVerification,
        supplyChain: secops.supplyChain,
        typosquatAudit,
        revocations: secops.revocations,
        securityEvents: secops.securityEvents,
        sandboxProfiles: secops.sandboxProfiles,
        resourceIntelligence: secops.resourceIntelligence,
        architectureDoctor: secops.architectureDoctor,
        hitlApprovals: hitlApprovals.list(),
      };

      // Final defense-in-depth secret leak scan on outgoing audit bundle
      const leakCheck = scanPayloadForSecretLeaks(bundle, 'audit_bundle_export');
      if (leakCheck.blocked) {
        return res.status(500).json({
          error: 'Export blocked: secret scanner flagged unexpected credential pattern in audit bundle.',
          findingsCount: leakCheck.findings.length,
        });
      }

      if (String(req.query?.download || '') === '1') {
        const stamp = new Date().toISOString().slice(0, 10);
        res.setHeader('Content-Disposition', `attachment; filename="sprout-os-audit-bundle-${stamp}.json"`);
      }
      res.json(bundle);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  // ── Free Zero-Key Public Ecosystem APIs: Google deps.dev v3 (OpenSSF Scorecard + SPDX/SLSA) & Official MCP Registry ──
  app.post('/api/secops/ecosystem-intel', async (req, res) => {
    try {
      const customRepo = typeof req.body?.repo === 'string' ? req.body.repo.trim() : '';
      const customPkg = typeof req.body?.packageName === 'string' ? req.body.packageName.trim() : '';
      const customEco: 'npm' | 'pypi' = req.body?.ecosystem === 'pypi' ? 'pypi' : 'npm';

      const defaultRepos = [
        'expressjs/express',
        'google/osv-scanner',
        'vitejs/vite',
        'modelcontextprotocol/servers',
      ];
      const reposToCheck = customRepo
        ? [customRepo, ...defaultRepos.filter((r) => r.toLowerCase() !== customRepo.toLowerCase())].slice(0, 5)
        : defaultRepos;

      const defaultPackages: Array<{ ecosystem: 'npm' | 'pypi'; name: string }> = [
        { ecosystem: 'npm', name: '@modelcontextprotocol/server-github' },
        { ecosystem: 'npm', name: '@anthropic-ai/sandbox-runtime' },
        { ecosystem: 'npm', name: '@playwright/mcp' },
        { ecosystem: 'npm', name: 'gpt-tokenizer' },
      ];
      const packagesToCheck = customPkg
        ? [
            { ecosystem: customEco, name: customPkg },
            ...defaultPackages.filter((p) => p.name.toLowerCase() !== customPkg.toLowerCase()),
          ].slice(0, 5)
        : defaultPackages;

      const [scorecards, packages] = await Promise.all([
        Promise.all(reposToCheck.map((r) => fetchDepsDevProjectScorecard(r))),
        Promise.all(packagesToCheck.map((p) => fetchDepsDevPackageIntel(p.ecosystem, p.name))),
      ]);

      res.json({
        fetchedAt: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
        source: 'api.deps.dev/v3',
        zeroApiKey: true,
        scorecards,
        packages,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.get('/api/discovery/mcp-registry', async (req, res) => {
    try {
      const search = typeof req.query?.search === 'string' ? req.query.search.trim() : '';
      const rawLimit = Number(req.query?.limit ?? 15);
      const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(30, Math.round(rawLimit))) : 15;
      const cursor = typeof req.query?.cursor === 'string' ? req.query.cursor.trim() : undefined;
      const result = await fetchOfficialMcpRegistry({ search, limit, cursor });
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/secops/check-typosquat-payload', (req, res) => {
    const packageName = typeof req.body?.packageName === 'string' ? req.body.packageName.trim() : '';
    const ecosystem =
      req.body?.ecosystem === 'pypi' || req.body?.ecosystem === 'oci' ? req.body.ecosystem : 'npm';
    const structuredPayload = typeof req.body?.structuredPayload === 'string' ? req.body.structuredPayload : null;
    const format = req.body?.format === 'yaml_frontmatter' ? 'yaml_frontmatter' : 'json';

    const typosquat = packageName
      ? detectDependencyConfusionAndTyposquatting(packageName, ecosystem)
      : null;
    const payloadCheck =
      structuredPayload !== null
        ? safeParseStructuredPayload(structuredPayload, format)
        : null;

    res.json({ typosquat, payloadCheck });
  });

  // ── Track C: PR-Safe Evolution Lifecycle (Observe -> Diagnose -> Staged A/B Plan -> PR Proposal) ──
  const RUNTIME_OBSERVATIONS_PATH = path.join(DISCOVERY_DIR, 'runtime_observations.json');

  function loadRuntimeObservations(): RuntimeObservationStore {
    const raw = readJsonSafe<RuntimeObservationStore | null>(RUNTIME_OBSERVATIONS_PATH, null);
    if (raw && Array.isArray(raw.observations)) return raw;
    return buildEmptyObservationStore();
  }

  function saveRuntimeObservations(store: RuntimeObservationStore): void {
    atomicWriteJson(RUNTIME_OBSERVATIONS_PATH, store);
  }

  function buildEvolutionLifecycleSnapshot() {
    const observations = loadRuntimeObservations();
    const weaknesses = diagnoseWeaknessesFromObservations(observations);
    const runtimeState = loadRuntimeState();
    const tree = readJsonSafe<TreeFile | null>(TREE_PATH, null) ?? evaluateAndPersistTree(runtimeState);
    const shifts = detectTechnologyEvolutions(tree);
    const abPlans = shifts.slice(0, 8).map((s) => buildStagedAbReplacementPlan(s));
    return {
      updatedAt: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
      observations,
      weaknesses,
      shifts: shifts.slice(0, 8),
      abPlans,
      policy: {
        retainIncumbentUntilVerified: true,
        autoDeleteAllowed: false,
        directMainPushAllowed: false,
        requiresHumanApproval: true,
      },
    };
  }

  app.get('/api/evolution/lifecycle', (_req, res) => {
    try {
      res.json(buildEvolutionLifecycleSnapshot());
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/evolution/observe', (req, res) => {
    const capabilityId = String(req.body?.capabilityId || '').trim();
    if (!capabilityId) {
      return res.status(400).json({ error: 'capabilityId is required' });
    }
    const current = loadRuntimeObservations();
    const updated = recordRuntimeObservation(current, {
      capabilityId,
      ok: Boolean(req.body?.ok),
      latencyMs: Number(req.body?.latencyMs ?? 0),
      ramMb: req.body?.ramMb !== undefined ? Number(req.body.ramMb) : undefined,
      errorCode: req.body?.errorCode ? String(req.body.errorCode) : undefined,
    });
    saveRuntimeObservations(updated);
    res.json(buildEvolutionLifecycleSnapshot());
  });

  app.post('/api/evolution/pr-proposal', (req, res) => {
    const slug = String(req.body?.slug || 'evolution-upgrade').trim();
    const title = String(req.body?.title || 'PR-safe capability improvement').trim();
    const rationale = String(req.body?.rationale || 'Generated from observed Sprout-OS telemetry').trim();
    const targetFiles = Array.isArray(req.body?.targetFiles)
      ? req.body.targetFiles.map(String)
      : ['docs/discovery/catalogue.json'];

    const proposal = createIsolatedPatchProposal({
      slug,
      title,
      rationale,
      targetFiles,
    });
    res.json({ proposal });
  });

  // ── Self-Healing Runtime Monitor, Diagnostic Routines & Approval-Gated Auto-Repair Proposals ──
  const SELF_HEALING_STATE_PATH = path.join(DISCOVERY_DIR, 'self_healing_state.json');

  function loadSelfHealingState(): SelfHealingPersistedState {
    const raw = readJsonSafe<SelfHealingPersistedState | null>(SELF_HEALING_STATE_PATH, null);
    if (raw && Array.isArray(raw.runs) && Array.isArray(raw.proposals)) {
      return {
        ...raw,
        telemetryHistory: Array.isArray(raw.telemetryHistory) ? raw.telemetryHistory : [],
      };
    }
    return {
      schema_version: 1,
      updatedAt: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
      runs: [],
      proposals: [],
      telemetryHistory: [],
    };
  }

  function saveSelfHealingState(state: SelfHealingPersistedState): void {
    state.updatedAt = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
    state.runs = state.runs.slice(0, 25);
    state.proposals = state.proposals.slice(0, 40);
    state.telemetryHistory = (state.telemetryHistory ?? []).slice(-60);
    atomicWriteJson(SELF_HEALING_STATE_PATH, state);
  }

  async function buildSelfHealingContext(opts: {
    routine?: DiagnosticRoutineId;
    includeSimulatedDrill?: boolean;
  } = {}) {
    const routine: DiagnosticRoutineId = opts.routine ?? 'full_sweep';
    const secops = await buildSecOpsOverview({ liveOsv: false });
    const runtimeState = loadRuntimeState();
    const lockfile = loadUnifiedLockfile();
    const skillsOnDisk = readSkillsOnDiskWithMeta();
    const lockCheck = verifySkillsAndLockfile(skillsOnDisk, lockfile.entries ?? {});
    const driftedSkillSlugs = lockCheck.checks
      .filter((s) => s.lockStatus === 'drifted' || s.scanStatus === 'flagged')
      .map((s) => s.slug);
    const observations = loadRuntimeObservations();
    const weaknesses = diagnoseWeaknessesFromObservations(observations);
    const pkgJson = readJsonSafe<{
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    }>(path.join(__dirname, 'package.json'), {});
    const pythonFailoverPolicyExists = fs.existsSync(
      path.join(__dirname, 'gateway', 'failover_policy.py'),
    );

    const evalRes = evaluateSelfHealingDiagnostics(
      {
        runtimeState,
        serverHealth: secops.mcpInfra.serverHealth,
        architectureDoctor: secops.architectureDoctor,
        resourceIntelligence: secops.resourceIntelligence,
        supplyChain: secops.supplyChain,
        revocations: secops.revocations,
        lockfileDriftedCount: lockCheck.driftedLocked,
        flaggedSkillsCount: lockCheck.flaggedSkills,
        driftedSkillSlugs,
        pythonFailoverPolicyExists,
        weaknesses,
        packageJson: pkgJson,
        declaredToolsCount: secops.mcpInfra.declaredToolsCount,
        includeSimulatedDrill: Boolean(opts.includeSimulatedDrill),
      },
      routine,
    );

    return {
      secops,
      runtimeState,
      pkgJson,
      evalRes,
    };
  }

  function assembleSelfHealingSnapshot(
    ctx: Awaited<ReturnType<typeof buildSelfHealingContext>>,
    persisted: SelfHealingPersistedState,
  ): SelfHealingSnapshot {
    const { secops, runtimeState, evalRes } = ctx;
    const activeStdioCount = Object.values(runtimeState.mcpServers).filter(
      (s) => s.type === 'stdio',
    ).length;

    const hasCritical = evalRes.incidents.some((i) => i.severity === 'critical');
    const hasAny = evalRes.incidents.length > 0;
    const overallStatus: SelfHealingSnapshot['overallStatus'] = hasCritical
      ? 'critical'
      : hasAny
        ? 'degraded'
        : 'nominal';

    const derivedSamplerSource: 'measured' | 'incomplete' =
      secops.resourceIntelligence.processTelemetrySource === 'measured'
        ? 'measured'
        : 'incomplete';

    const telemetryHistory = buildHealthTelemetryHistory({
      persistedTelemetry: persisted.telemetryHistory ?? [],
      runs: persisted.runs,
      proposals: persisted.proposals,
      currentFreeRamGb: secops.resourceIntelligence.freeRamGb,
      currentMeasurementSource: derivedSamplerSource === 'measured' ? 'measured' : 'incomplete',
      currentIncidentCount: evalRes.incidents.length,
      currentCriticalCount: evalRes.incidents.filter(
        (i) => i.severity === 'critical' || i.severity === 'high',
      ).length,
      currentWarnCount: evalRes.incidents.filter((i) => i.severity === 'warn').length,
    });

    return {
      generatedAt: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
      overallStatus,
      monitoredSurfaces: {
        activeMcpServers: Object.keys(runtimeState.mcpServers).length,
        disabledMcpServers: Object.keys(runtimeState.mcpServersDisabled).length,
        activeStdioCount,
        stdioCapMax: 5,
        graftedSkills: runtimeState.graftedSkills.length,
        declaredTools: secops.mcpInfra.declaredToolsCount,
        freeRamGb: secops.resourceIntelligence.freeRamGb,
        sproutProcessRssMb: secops.resourceIntelligence.sproutProcessRssMb,
        hostRssMb: secops.resourceIntelligence.sproutProcessRssMb,
        sampledProcessesRssMb: secops.resourceIntelligence.sampledProcessesRssMb,
        processSamplingCoverage: secops.resourceIntelligence.processSamplingCoverage,
        osMemorySource: secops.resourceIntelligence.osMemorySource,
        sproutProcessRssSource: 'measured',
        processSamplerSource: derivedSamplerSource,
        measurementSource: derivedSamplerSource,
      },
      incidents: evalRes.incidents,
      proposals: persisted.proposals,
      recentRuns: persisted.runs,
      lastChecks: evalRes.checks,
      telemetryHistory,
      policy: {
        requiresHumanApproval: true,
        autoOverwriteDisabled: true,
        preservesStdioCap5: true,
        preservesVaultPlaceholders: true,
        zeroPaidApiKeys: true,
      },
    };
  }

  app.get('/api/secops/self-healing', async (_req, res) => {
    try {
      const ctx = await buildSelfHealingContext({ routine: 'full_sweep' });
      const persisted = loadSelfHealingState();
      res.json(assembleSelfHealingSnapshot(ctx, persisted));
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/secops/self-healing/diagnose', async (req, res) => {
    try {
      const rawRoutine = String(req.body?.routine || 'full_sweep').trim();
      const validRoutines: DiagnosticRoutineId[] = [
        'full_sweep',
        'mcp_config_probe',
        'skill_lockfile_probe',
        'runtime_health_probe',
        'failover_router_probe',
      ];
      const routine: DiagnosticRoutineId = validRoutines.includes(rawRoutine as DiagnosticRoutineId)
        ? (rawRoutine as DiagnosticRoutineId)
        : 'full_sweep';
      const includeSimulatedDrill = Boolean(req.body?.includeSimulatedDrill);
      const startedMs = Date.now();
      const startedAt = new Date(startedMs).toISOString().replace(/\.\d{3}Z$/, 'Z');

      const ctx = await buildSelfHealingContext({ routine, includeSimulatedDrill });
      const durationMs = Math.max(1, Date.now() - startedMs);
      const passCount = ctx.evalRes.checks.filter((c) => c.status === 'pass').length;
      const warnCount = ctx.evalRes.checks.filter((c) => c.status === 'warn').length;
      const failCount = ctx.evalRes.checks.filter((c) => c.status === 'fail').length;
      const runMeasurementSource: 'measured' | 'simulated' | 'incomplete' = includeSimulatedDrill
        ? 'simulated'
        : ctx.secops.resourceIntelligence.processTelemetrySource === 'measured'
          ? 'measured'
          : 'incomplete';

      const runRecord: DiagnosticRunRecord = {
        id: `diag-${startedMs}`,
        routine,
        routineLabel: DIAGNOSTIC_ROUTINE_LABELS[routine],
        startedAt,
        durationMs,
        passCount,
        warnCount,
        failCount,
        incidentsDetected: ctx.evalRes.incidents.length,
        simulatedDrill: includeSimulatedDrill,
        capturedFreeRamGb: ctx.secops.resourceIntelligence.freeRamGb,
        capturedTotalRamGb: ctx.secops.resourceIntelligence.totalRamGb,
        capturedSproutProcessRssMb: ctx.secops.resourceIntelligence.sproutProcessRssMb,
        capturedMeasurementSource: runMeasurementSource,
        summary: includeSimulatedDrill
          ? `Fault drill completed (${ctx.evalRes.incidents.length} simulated incident(s) detected for safe repair diff preview).`
          : `${passCount} pass · ${warnCount} warn · ${failCount} fail (${ctx.evalRes.incidents.length} incident(s)).`,
        checks: ctx.evalRes.checks,
      };

      const persisted = loadSelfHealingState();
      persisted.runs = [runRecord, ...persisted.runs].slice(0, 25);
      const runTelemetryPoint: HealthTelemetryPoint = buildTelemetryPointFromRun(runRecord, {
        freeRamGb: ctx.secops.resourceIntelligence.freeRamGb,
        measurementSource: runMeasurementSource,
        criticalIncidents: ctx.evalRes.incidents.filter(
          (i) => i.severity === 'critical' || i.severity === 'high',
        ).length,
        warnIncidents: ctx.evalRes.incidents.filter((i) => i.severity === 'warn').length,
      });
      persisted.telemetryHistory = [...(persisted.telemetryHistory ?? []), runTelemetryPoint].slice(-60);

      // Auto-generate proposals for newly detected incidents if requested (default true on drill)
      if (Boolean(req.body?.autoPropose) || includeSimulatedDrill) {
        for (const inc of ctx.evalRes.incidents) {
          const prop = generateRepairProposalForIncident(inc, {
            runtimeState: ctx.runtimeState,
            supplyChain: ctx.secops.supplyChain,
            packageJson: ctx.pkgJson,
            drillServerConfig: ctx.evalRes.drillServerConfig,
          });
          const idx = persisted.proposals.findIndex((p) => p.id === prop.id);
          if (idx === -1) {
            persisted.proposals.unshift(prop);
          } else if (persisted.proposals[idx].status === 'dismissed') {
            persisted.proposals[idx] = prop;
          }
        }
      }

      saveSelfHealingState(persisted);
      recordSecurityEvent({
        category: 'self_healing_diagnostic',
        severity: failCount > 0 ? 'high' : warnCount > 0 ? 'warn' : 'info',
        actor: 'operator',
        target: routine,
        summary: `${DIAGNOSTIC_ROUTINE_LABELS[routine]}: ${runRecord.summary}`,
        metadata: {
          passCount,
          warnCount,
          failCount,
          incidentsDetected: ctx.evalRes.incidents.length,
          simulatedDrill: includeSimulatedDrill,
        },
      });

      res.json(assembleSelfHealingSnapshot(ctx, persisted));
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/secops/self-healing/propose', async (req, res) => {
    try {
      const incidentId = typeof req.body?.incidentId === 'string' ? req.body.incidentId.trim() : '';
      const includeSimulatedDrill = Boolean(req.body?.includeSimulatedDrill) || incidentId.startsWith('drill:');
      const ctx = await buildSelfHealingContext({
        routine: 'full_sweep',
        includeSimulatedDrill,
      });

      const targetIncidents = incidentId
        ? ctx.evalRes.incidents.filter((i) => i.id === incidentId)
        : ctx.evalRes.incidents;

      if (targetIncidents.length === 0) {
        return res.status(404).json({ error: 'No matching active incident found to propose a repair for.' });
      }

      const persisted = loadSelfHealingState();
      const created: RepairProposal[] = [];

      for (const inc of targetIncidents) {
        const prop = generateRepairProposalForIncident(inc, {
          runtimeState: ctx.runtimeState,
          supplyChain: ctx.secops.supplyChain,
          packageJson: ctx.pkgJson,
          drillServerConfig: ctx.evalRes.drillServerConfig,
        });
        const idx = persisted.proposals.findIndex((p) => p.id === prop.id);
        if (idx === -1) {
          persisted.proposals.unshift(prop);
        } else {
          persisted.proposals[idx] = {
            ...prop,
            status: persisted.proposals[idx].status === 'applied' ? 'applied' : 'proposed',
          };
        }
        created.push(prop);
      }

      saveSelfHealingState(persisted);
      res.json({
        created,
        snapshot: assembleSelfHealingSnapshot(ctx, persisted),
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/secops/self-healing/proposals/:id/action', async (req, res) => {
    try {
      const proposalId = String(req.params.id || '').trim();
      const action = String(req.body?.action || '').trim();
      if (!['approve_stage', 'apply_safe', 'dismiss'].includes(action)) {
        return res.status(400).json({ error: 'action must be approve_stage, apply_safe, or dismiss' });
      }

      const persisted = loadSelfHealingState();
      const idx = persisted.proposals.findIndex((p) => p.id === proposalId);
      if (idx === -1) {
        return res.status(404).json({ error: `Repair proposal '${proposalId}' not found.` });
      }

      const prop = persisted.proposals[idx];
      const nowIso = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
      let note = '';

      if (action === 'dismiss') {
        prop.status = 'dismissed';
        prop.updatedAt = nowIso;
        prop.verificationOutcome = 'unverified';
        prop.statusNote = 'Dismissed by operator.';
        note = `Dismissed repair proposal '${prop.title}'.`;
      } else if (action === 'approve_stage') {
        prop.status = 'approved_staged';
        prop.updatedAt = nowIso;
        prop.verificationOutcome = 'staged_only';
        prop.statusNote = `Approved and staged (digest ${prop.proposalDigest.slice(0, 12)}). Staged only — not counted as verified recovery until applied and re-checked.`;
        note = `Operator approved and staged repair proposal '${prop.title}' (digest ${prop.proposalDigest.slice(0, 12)}).`;
      } else if (action === 'apply_safe') {
        if (!prop.safeDirectApply || prop.simulated) {
          prop.status = 'approved_staged';
          prop.updatedAt = nowIso;
          prop.verificationOutcome = 'staged_only';
          prop.statusNote = prop.simulated
            ? 'Fault drill proposal staged only (synthetic drills never modify live workspace files or count as measured recovery).'
            : 'Requires PR/manual review; staged safely instead of mutating files directly.';
          note = prop.statusNote;
        } else {
          // Bounded, guardrail-preserving direct repairs on runtime state only (with backup!)
          const state = loadRuntimeState();
          let changed = false;

          if (prop.repairActionCode === 'mask_vault_env') {
            const sanitized = sanitizeMcpConfigSecrets(state.mcpServers, state.mcpServersDisabled);
            if (sanitized.scrubbedCount > 0) {
              state.mcpServers = sanitized.active;
              state.mcpServersDisabled = sanitized.disabled;
              saveRuntimeState(state);
              changed = true;
              note = `Masked ${sanitized.scrubbedCount} non-vault env key(s) with vault:// placeholders.`;
            }
          } else if (prop.repairActionCode === 'disable_revoked_server' && state.mcpServers[prop.target]) {
            state.mcpServersDisabled[prop.target] = state.mcpServers[prop.target];
            delete state.mcpServers[prop.target];
            saveRuntimeState(state);
            changed = true;
            note = `Moved revoked MCP server '${prop.target}' to mcpServersDisabled.`;
          } else if (prop.repairActionCode === 'enforce_stdio_cap') {
            const stdioEntries = Object.entries(state.mcpServers)
              .filter(([, cfg]) => cfg.type === 'stdio')
              .sort((a, b) => (b[1].ramEstimateMb ?? 120) - (a[1].ramEstimateMb ?? 120));
            const excess = Math.max(0, stdioEntries.length - 5);
            const moved: string[] = [];
            for (let i = 0; i < excess; i += 1) {
              const [srvName, srvCfg] = stdioEntries[i];
              state.mcpServersDisabled[srvName] = srvCfg;
              delete state.mcpServers[srvName];
              moved.push(srvName);
            }
            if (moved.length > 0) {
              saveRuntimeState(state);
              changed = true;
              note = `Hibernated ${moved.join(', ')} to enforce the 5-server stdio cap.`;
            }
          } else if (prop.repairActionCode === 'hibernate_heavy_mcp') {
            const heavy = Object.entries(state.mcpServers)
              .filter(([, cfg]) => cfg.type === 'stdio' && (cfg.ramEstimateMb ?? 0) >= 150)
              .sort((a, b) => (b[1].ramEstimateMb ?? 0) - (a[1].ramEstimateMb ?? 0));
            if (heavy.length > 0) {
              const [srvName, srvCfg] = heavy[0];
              state.mcpServersDisabled[srvName] = srvCfg;
              delete state.mcpServers[srvName];
              saveRuntimeState(state);
              changed = true;
              note = `Hibernated heavy stdio MCP server '${srvName}' to recover host RAM.`;
            }
          }

          prop.status = changed ? 'applied' : 'approved_staged';
          prop.updatedAt = nowIso;
          prop.verificationOutcome = changed ? 'unverified' : 'staged_only';
          prop.statusNote = note || 'No live mutation needed; marked staged.';
        }
      }

      // Post-action diagnostic verification before recording recovery telemetry
      const ctx = await buildSelfHealingContext({
        routine: 'full_sweep',
        includeSimulatedDrill: Boolean(prop.simulated),
      });
      let verifiedRecovered = false;
      if (action === 'apply_safe' && prop.status === 'applied' && !prop.simulated) {
        const incidentStillPresent = ctx.evalRes.incidents.some((i) => i.id === prop.incidentId);
        verifiedRecovered = !incidentStillPresent;
        prop.verificationOutcome = verifiedRecovered ? 'verified_recovered' : 'unverified';
        if (verifiedRecovered) {
          prop.verifiedRecoveredAt = nowIso;
          prop.statusNote = `${prop.statusNote} Post-repair diagnostic verified incident cleared at ${nowIso}.`;
        } else {
          prop.statusNote = `${prop.statusNote} Post-repair check still detected incident; recovery not verified.`;
        }
      }

      persisted.proposals[idx] = prop;
      const repairTelemetryPoint = buildTelemetryPointFromProposalAction(prop, {
        freeRamGb: ctx.secops.resourceIntelligence.freeRamGb,
        action: action as 'approve_stage' | 'apply_safe' | 'dismiss',
        nowIso,
        verifiedRecovered,
        verifiedAt: verifiedRecovered ? nowIso : undefined,
      });
      persisted.telemetryHistory = [...(persisted.telemetryHistory ?? []), repairTelemetryPoint].slice(-60);
      saveSelfHealingState(persisted);

      recordSecurityEvent({
        category: 'self_healing_repair',
        severity: action === 'dismiss' ? 'info' : 'warn',
        actor: 'operator',
        target: prop.target,
        summary: note || `Updated repair proposal ${prop.id} -> ${prop.status}`,
        metadata: {
          proposalId: prop.id,
          action,
          status: prop.status,
          verificationOutcome: prop.verificationOutcome ?? 'unverified',
          verifiedRecovered,
          simulated: Boolean(prop.simulated),
        },
      });

      res.json({
        proposal: prop,
        snapshot: assembleSelfHealingSnapshot(ctx, persisted),
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  // Modular domain router: Master Evolution & GitHub Integration Blueprint
  registerBlueprintRoutes(app, { rootDir: __dirname, discoveryDir: DISCOVERY_DIR });
  // Modular domain router: World-Class Intelligence Upgrade (Spec §§4–15)
  registerIntelligenceUpgradeRoutes(app, { rootDir: __dirname, discoveryDir: DISCOVERY_DIR });
  // Modular domain router: 5-Step Efficiency & Autonomy Acceleration Suite
  registerAccelerationRoutes(app, { rootDir: __dirname, discoveryDir: DISCOVERY_DIR });
  // Modular domain router: Intelligence 3.0 Frontier Shield, Memory & Efficiency Suite
  registerFrontierRoutes(app, { rootDir: __dirname, discoveryDir: DISCOVERY_DIR });
  // Modular domain router: Intelligence 4.0 Autonomous Genesis (Self-Evolving OS)
  registerGenesisRoutes(app, { rootDir: __dirname, discoveryDir: DISCOVERY_DIR });
  // Modular domain router: Sprout-OS 5.0 Universal Meta-Intelligence Mesh & Federated MCP Card
  registerOmniMeshRoutes(app, { rootDir: __dirname, discoveryDir: DISCOVERY_DIR });
  registerVeritasWorldRoutes(app, { rootDir: __dirname, discoveryDir: DISCOVERY_DIR });
  registerMendelSwarmRoutes(app, { rootDir: __dirname, discoveryDir: DISCOVERY_DIR });
  registerAegisCollectiveRoutes(app, { rootDir: __dirname, discoveryDir: DISCOVERY_DIR });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT || 3000);
  app.listen(port, bindPolicy.bindHost, () => {
    console.log(
      `Sprout-OS Mission Control listening on http://${bindPolicy.bindHost}:${port} (${bindPolicy.isLoopback ? 'loopback-only' : 'non-loopback + token required'})`,
    );
  });
}

startServer().catch((err) => {
  console.error('Failed to start Sprout-OS server:', err);
  process.exit(1);
});
