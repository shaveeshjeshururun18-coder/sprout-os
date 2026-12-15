import type {
  A2aAgentCardSummary,
  CatalogueFile,
  ClippedBatch,
  CoverageCell,
  GraftReceipt,
  MacroRecipe,
  McpServerConfig,
  PipelineCheckpoint,
  ProjectEntry,
  ReportSummary,
  SecretsAuditResult,
  ShadowMcpAudit,
  SweepDigest,
  TaskComplexity,
  TreeFile,
  WatchlistFile,
  WatchlistItem,
  WorkspaceRuntimeState,
} from './lib/types';
import type {
  AutonomyPolicyEnforcement,
  EvolutionHistoryEvent,
  GovernanceRuleItem,
  MegaOmniSweepCoverage,
} from './lib/evolutionHistory';
import type {
  SafeHandsFreeConfig,
  SafeHandsFreeEligibilityDecision,
} from './lib/safeHandsFree';
import type { ApiKeyHygieneSummary } from './lib/apiKeyHygiene';
import type {
  EfficiencyReport,
  RealMeasurementSummary,
  ServerMeasurementRow,
  SkillPruningCandidate,
  SkillPruningReport,
} from './lib/efficiencyEngine';
import type {
  LockfileVerificationSummary,
  PendingApprovalRecord,
  ToolCallPolicyEvaluation,
} from './lib/runtimePolicyEngine';
export type {
  EfficiencyReport,
  LockfileVerificationSummary,
  PendingApprovalRecord,
  RealMeasurementSummary,
  ServerMeasurementRow,
  SkillPruningCandidate,
  SkillPruningReport,
  ToolCallPolicyEvaluation,
};
import type {
  RevocationEntry,
  RevocationStore,
  RevocationTargetType,
  SecretLeakScanResult,
  SecurityEventRecord,
  SecurityEventStore,
  ServerSandboxProfile,
  SupplyChainReport,
} from './lib/securityOpsEngine';
import type {
  ArchitectureDoctorReport,
  McpServerHealthRow,
  ResourceIntelligenceReport,
} from './lib/resourceAndMcpInfra';
import type { ArchitectureManifest } from './lib/selfInspection';
import type {
  ArtifactSecretScanReport,
  CycloneDxSbom,
  LicenseGateResult,
} from './lib/supplyChainGate';
import type {
  McpConformanceReport,
  SproutOtelTracer,
  VerificationEvalReport,
} from './lib/verificationLab';
import type {
  BlueprintRepositoryEntry,
  ExperimentMemoryRecord,
  ExperimentMemoryStore,
  IntegrationFactoryBundle,
  SafeCliWrapperPlan,
  SpecialistWorkflowRun,
} from './lib/integrationFactory';

import type {
  BatchStressTestReport,
  NodeStressTestResult,
  StressTestConfig,
} from './lib/batchCapabilityStressTest';
import type {
  AdaptiveHardwareTelemetrySnapshot,
  AdaptiveResourceDecisionResult,
  AdaptiveResourceEvaluationInput,
  AuditChainVerificationResult,
  CompetitiveTargetRecord,
  ControlledEvolutionProposal,
  ControlledEvolutionStore,
  DefinitionOfDoneCheck,
  EvidenceRepositoryScoreResult,
  EvidenceScoringInput,
  ParameterPolicyDecision,
  ReferenceLibraryItem,
  ResearchIntakeInput,
  ResearchPipelineResult,
  ResearchVaultStore,
  SafeIntakeToolReadiness,
  TamperEvidentAuditStore,
  TypedCapabilityGraphReport,
} from './lib/intelligenceUpgrade';
import type {
  AcademicCitationEnrichment,
  CloudRamProfileRecord,
  CrystallizedSkillRecord,
  ToolTraceStep,
  VirtualMcpPoolSnapshot,
  VirtualToolDescriptor,
} from './lib/accelerationEngine';
import type {
  ContextSandboxIngestResult,
  ContextSandboxStats,
  ContextSearchHit,
} from './lib/contextSandbox';
import type {
  ExperienceMemoryState,
  ForensicBlastDecision,
  McpToolDefinitionLike,
  Mx130InferenceAuditInput,
  Mx130InferenceAuditResult,
  PackageAuditResult,
  PackageRegistryKind,
  SchemaPinRecord,
  SchemaPinVerification,
  SuccessiveHalvingResult,
  TokenFoldResult,
  ToolMetadataScanReport,
} from './lib/frontierShieldEngine';
import type {
  BanditArmStats,
  BranchFailureTelemetry,
  CdseEvolutionDiff,
  CdseFailureEvent,
  CdseSkillPackage,
  CuriosityGapHuntResult,
  EvoMapEvaluationResult,
  FrozenBenchmarkBaseline,
  GenesisEvolutionState,
  MetabolicPruningReport,
  SelfHealingRepairReceipt,
  SynthesizedSkillArtifact,
} from './lib/genesisEvolutionEngine';
import type {
  CompiledVideoWorkflow,
  DgmEvolutionEvent,
  FederatedSkillPatchReceipt,
  MapElitesGridResult,
  OmniHarnessBundleResult,
  OmniMeshState,
  PlanetaryFirehoseScanResult,
  SAMPLE_VIDEO_PRESETS,
} from './lib/omniMeshEngine';
import type {
  CausalDiscoveryReport,
  EpistemicGateDecision,
  NeurosymbolicPlanResult,
  ProofCarryingAuditResult,
  VeritasWorldState,
  WasmMicroIsolateResult,
  WorldForesightPrediction,
  WorldMismatchRevisionResult,
} from './lib/veritasWorldEngine';
import type {
  CrossCliHandoffReceipt,
  FailureBanditArm,
  HybridMemoryDocument,
  HybridMemorySearchResult,
  LineageParent,
  MendelHybridizationResult,
  MendelSwarmState,
  RsiDualSpeedPassResult,
  RuleEvolveEvent,
  SupportedCliAgent,
  SynthesizedCurriculumChallenge,
} from './lib/mendelSwarmEngine';
import type {
  A2aAgentCardDocument,
  A2aPeerTaskRecord,
  AegisCollectiveState,
  BiTemporalIngestResult,
  BiTemporalQueryResult,
  InTotoProvenanceEnvelope,
  InTotoVerificationReport,
  SlsaVerificationTier,
  TestTimeComputeDecision,
  WasiCompositionResult,
} from './lib/aegisCollectiveEngine';

export type OtelTracerSnapshot = ReturnType<SproutOtelTracer['getSnapshot']>;
export type {
  ArchitectureDoctorReport,
  BatchStressTestReport,
  McpServerHealthRow,
  NodeStressTestResult,
  ResourceIntelligenceReport,
  RevocationEntry,
  RevocationStore,
  RevocationTargetType,
  SecretLeakScanResult,
  SecurityEventRecord,
  SecurityEventStore,
  ServerSandboxProfile,
  StressTestConfig,
  SupplyChainReport,
};

export interface SecOpsOverviewResponse {
  generatedAt: string;
  supplyChain: SupplyChainReport;
  revocations: RevocationStore;
  securityEvents: SecurityEventStore;
  sandboxProfiles: ServerSandboxProfile[];
  resourceIntelligence: ResourceIntelligenceReport;
  mcpInfra: {
    rateLimiter: {
      activeTrackedTools: number;
      totalThrottled: number;
      tierLimits: Record<string, number>;
    };
    deduplicator: {
      windowMs: number;
      dedupedHits: number;
      activeKeys: number;
    };
    cacheStats: EfficiencyReport['cacheStats'];
    serverHealth: McpServerHealthRow[];
    declaredToolsCount: number;
    pendingApprovalsCount: number;
  };
  architectureDoctor: ArchitectureDoctorReport;
  healthTelemetryHistory: HealthTelemetryPointResponse[];
}
import type {
  RejectionReasonTag,
  SecretRefAudit,
  TasteProfile,
  TelemetryStore,
} from './lib/governance';
import type { BackendName, HealthSnapshot } from './lib/routerEngine';
import type { DuplicateCheckResult } from './lib/discoveryStore';
import type {
  DiscoveredGithubCandidate,
  DiscoveryTrack,
  ExtractedResource,
  SecurityFinding,
} from './lib/githubDiscovery';
import type { AiModelDiscoveryItem, WebDiscoveryItem } from './lib/webDiscovery';
import type { HostSyncPlan } from './lib/hostSync';
import type { RuntimeOutputScanResult } from './lib/securityScanner';
import type {
  ArchivedYoutubeVideo,
  TrackedYoutubeChannel,
  YoutubeChannelsStore,
} from './lib/youtubeChannels';
import type { HiddenGemSearchPack } from './lib/hiddenGemHunter';
import type { AutopilotState, AutopilotTickLog } from './lib/autopilot';
import type {
  HistoricalHarvestPack,
  KnowledgeVaultStore,
  VaultAssetItem,
} from './lib/historicalVault';
import type { DailySyncStatus } from './lib/syncScheduler';
import type {
  CapabilityGenomeEntry,
  GlobalKnowledgeGraph,
  GraphNodeKind,
  KnowledgeGraphEdge,
  KnowledgeGraphNode,
} from './lib/knowledgeGraph';
import type { RepoIntelligenceReport } from './lib/repoIntelligence';
import type {
  AutonomousUpgradeProposal,
  DiscoveryMemoryStore,
  TechnologyEvolutionShift,
} from './lib/evolutionEngine';
import type {
  QuarantineQueueStore,
  QuarantineRecord,
  RamAndTokenServerRow,
  ServerCardEntry,
  UnifiedIntakeLockEntry,
  UnifiedLockfileStore,
} from './lib/safeIntake';

export interface QuarantineOverviewResponse {
  policy: {
    neverExecuteOfflineScan: boolean;
    autoGraftDisabled: boolean;
    starsForksScorePoints: number;
    originValidationActive: boolean;
    controlTokenConfigured: boolean;
    mcpProtocolVersion: string;
    statelessRoutingHeaders: string[];
    serverCardPath: string;
  };
  counts: {
    quarantined: number;
    blocked: number;
    approved: number;
    lockedTotal: number;
    serverCards: number;
    verifiedMcpSkills: number;
  };
  queue: QuarantineQueueStore;
  lockfile: UnifiedLockfileStore;
  serverCards: ServerCardEntry[];
  ramTokenReport: {
    totalActiveRamMb: number;
    totalActivePromptTokens: number;
    rows: RamAndTokenServerRow[];
  };
}

export interface IntelligenceOverviewResponse {
  generatedAt: string;
  graph: {
    stats: GlobalKnowledgeGraph['stats'];
    genome: CapabilityGenomeEntry[];
    sample: {
      nodes: KnowledgeGraphNode[];
      edges: KnowledgeGraphEdge[];
    };
  };
  evolutions: TechnologyEvolutionShift[];
  proposals: AutonomousUpgradeProposal[];
  discoveryMemory: DiscoveryMemoryStore & { topQueries: string[] };
  systemAudit: Array<{ pillar: string; status: 'live'; evidence: string }>;
}

export interface VaultHarvestResponse {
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
}

export interface HiddenGemHuntResponse {
  huntedAt: string;
  packsUsed: string[];
  customQuery: string | null;
  youtubeQueriesRun: number;
  videosInspected: number;
  qualityVideosArchived: number;
  newlyTrackedCreators: Array<{ channelId: string; name: string; handle: string }>;
  followedMoves: Array<{ from: string; to: string }>;
  reposFound: number;
  savedToCatalogueCount: number;
  savedToWatchlistCount: number;
  graftedCount: number;
  candidates: DiscoveredGithubCandidate[];
  videos: ArchivedYoutubeVideo[];
  warnings: string[];
  youtubeChannels: YoutubeChannelsStore;
  tree: TreeFile;
  catalogue: CatalogueFile;
  watchlist: WatchlistFile;
  receipts: GraftReceipt[];
  runtimeState: WorkspaceRuntimeState;
}

export interface FreeResearchAddonSummary {
  id: string;
  owner: string;
  repo: string;
  name: string;
  url: string;
  category: 'Web Research MCP' | 'YouTube Research MCP' | 'Free LLM API Keys' | 'Docs & Scraping';
  branch: string;
  integrationType: 'remote_mcp' | 'skill' | 'cli_wrapper' | 'mcp_stdio';
  ramMb: number;
  license: string;
  keyRequirement: 'Zero API key' | 'Free tier (no card)';
  summary: string;
  hostedEndpoint?: string;
  installedInCatalogue: boolean;
}

export interface YoutubeChannelsSweepResponse {
  sweptAt: string;
  channelsChecked: number;
  totalFeedEntriesRead: number;
  qualityVideosCaptured: number;
  skippedLowSignal: number;
  skippedAlreadySeen: number;
  reposExtracted: number;
  savedToCatalogueCount: number;
  savedToWatchlistCount: number;
  graftedCount: number;
  candidates: DiscoveredGithubCandidate[];
  videos: ArchivedYoutubeVideo[];
  warnings: string[];
  youtubeChannels: YoutubeChannelsStore;
  tree: TreeFile;
  catalogue: CatalogueFile;
  watchlist: WatchlistFile;
  receipts: GraftReceipt[];
  runtimeState: WorkspaceRuntimeState;
}

export interface FreeWebResearchResponse {
  query: string;
  engine: string;
  fetchedAt: string;
  results: Array<{ title: string; url: string; snippet: string }>;
  extractedRepos: Array<{ owner: string; repo: string; url: string }>;
  extractedResources: ExtractedResource[];
  savedCount: number;
  warnings: string[];
}

export interface GithubRateLimitInfo {
  limit: number | null;
  remaining: number | null;
  resetAt: string | null;
  authenticated: boolean;
  cached?: boolean;
  etag304?: boolean;
}

export interface GithubRateLimitBucket {
  limit: number;
  remaining: number;
  used: number;
  resetAt: string;
}

export interface GithubLiveRateLimitResponse {
  ok: boolean;
  authenticated: boolean;
  tokenConfigured: boolean;
  tokenValid: boolean | null;
  checkedAt: string;
  search: GithubRateLimitBucket | null;
  core: GithubRateLimitBucket | null;
  etag304Hits?: number;
  cacheStats?: { entries: number; backend: 'sqlite' | 'json' };
  error?: string;
}

export interface GithubDiscoverResponse {
  fetchedAt: string;
  track: DiscoveryTrack;
  category: string;
  queriesUsed: Array<{ track: 'fresh' | 'evergreen'; q: string }>;
  candidates: DiscoveredGithubCandidate[];
  summary: {
    total: number;
    newCount: number;
    inCatalogueCount: number;
    inWatchlistCount: number;
    freshCount: number;
    evergreenCount: number;
    preFilteredCount?: number;
    etag304Count?: number;
    securityBlockedCount?: number;
    youtubeCount?: number;
    webCount?: number;
    modelCount?: number;
    savedCount: number;
    watchSavedCount?: number;
    graftedCount?: number;
  };
  videoDiscoveries?: Array<{
    videoId: string;
    stream: 'YouTube Shorts' | 'YouTube Long-Form';
    title: string;
    creator: string;
    uploadDate: string;
    videoUrl: string;
    accessLevel: 'Captions/transcript available' | 'Description only' | 'Metadata only';
    matchStatus: 'Verified link' | 'Likely match' | 'No repository link found';
    repoCount: number;
  }>;
  webNews?: WebDiscoveryItem[];
  aiModels?: AiModelDiscoveryItem[];
  extractedResources?: ExtractedResource[];
  reportFilename?: string;
  rateLimit: GithubRateLimitInfo;
  warnings: string[];
  catalogue?: CatalogueFile;
  watchlist?: WatchlistFile;
  tree?: TreeFile;
  treeMd?: string;
  grafted?: GraftReceipt[];
  receipts?: GraftReceipt[];
  reports?: ReportSummary[];
  runtimeState?: WorkspaceRuntimeState;
}

export interface OverviewResponse {
  tree: TreeFile;
  treeMd: string;
  catalogue: CatalogueFile;
  watchlist: WatchlistFile;
  receipts: GraftReceipt[];
  reports: ReportSummary[];
  runtimeState: WorkspaceRuntimeState;
  mcpProfiles: Record<string, string[]>;
  router: {
    router: string;
    order: BackendName[];
    backends: Record<BackendName, HealthSnapshot>;
    models: Array<{ id: string; object: string; owned_by: BackendName }>;
  };
  mcpStatus: {
    timestamp: string;
    system: {
      platform: string;
      nodeVersion: string;
      totalMemGb: number;
      freeMemGb: number;
    };
    pluginsCount: number;
    plugins: Array<{
      dir: string;
      name: string;
      version: string;
      hasHooks: boolean;
      hasMcp: boolean;
      hasSidecar: boolean;
    }>;
  };
  digest?: SweepDigest;
  checkpoint?: PipelineCheckpoint | null;
  tasteProfile?: TasteProfile;
  telemetry?: TelemetryStore;
  staleIds?: string[];
  vaultRefs?: Array<string | SecretRefAudit>;
  codeModeWrappers?: Array<{ server: string; transport: string; wrapperTs: string }>;
  shadowMcpAudit?: ShadowMcpAudit;
  coverageMap?: CoverageCell[];
  recipes?: MacroRecipe[];
  clipToken?: string;
  lastClippedBatch?: ClippedBatch | null;
  secretsAudit?: SecretsAuditResult;
  sqliteCache?: { entries: number; backend: 'sqlite' | 'json' };
  sessionEtag304Hits?: number;
  youtubeChannels?: YoutubeChannelsStore;
  freeResearchAddons?: FreeResearchAddonSummary[];
  hiddenGemPacks?: readonly HiddenGemSearchPack[];
  autopilot?: AutopilotState;
  knowledgeVault?: KnowledgeVaultStore;
  historicalEraPacks?: HistoricalHarvestPack[];
  dailySync?: DailySyncStatus;
  apiKeyAudit?: ApiKeyHygieneSummary;
  efficiencyReport?: EfficiencyReport;
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    ...init,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `HTTP ${res.status}`);
  }
  return data as T;
}

export const api = {
  getOverview: () => requestJson<OverviewResponse>('/api/overview'),

  evaluateTree: () =>
    requestJson<{ tree: TreeFile; treeMd: string }>('/api/tree/evaluate', {
      method: 'POST',
    }),

  getLatestBatchStressTest: () =>
    requestJson<{ report: BatchStressTestReport | null }>('/api/tree/stress-test/latest'),

  runBatchCapabilityStressTest: (
    opts: Partial<StressTestConfig> & { mergeIntoLatest?: boolean } = {},
  ) =>
    requestJson<{ report: BatchStressTestReport }>('/api/tree/stress-test', {
      method: 'POST',
      body: JSON.stringify(opts),
    }),

  growTree: (opts: { dryRun?: boolean; onlyId?: string } = {}) =>
    requestJson<{
      planned: Array<{ canonical_id: string; name: string; kind: string }>;
      grafted: GraftReceipt[];
      skipped: Array<{ canonical_id: string; reason: string }>;
      errors: Array<{ canonical_id: string; error: string }>;
      tree: TreeFile;
      treeMd: string;
      receipts: GraftReceipt[];
      runtimeState: WorkspaceRuntimeState;
    }>('/api/tree/grow', {
      method: 'POST',
      body: JSON.stringify(opts),
    }),

  approveStaged: (canonicalId: string) =>
    requestJson<{
      receipt: GraftReceipt;
      tree: TreeFile;
      treeMd: string;
      receipts: GraftReceipt[];
      runtimeState: WorkspaceRuntimeState;
    }>('/api/tree/approve', {
      method: 'POST',
      body: JSON.stringify({ canonicalId }),
    }),

  swapCandidate: (canonicalId: string) =>
    requestJson<{
      receipt: GraftReceipt;
      tree: TreeFile;
      treeMd: string;
      receipts: GraftReceipt[];
      runtimeState: WorkspaceRuntimeState;
    }>('/api/tree/swap', {
      method: 'POST',
      body: JSON.stringify({ canonicalId }),
    }),

  rollbackReceipt: (receiptId: string) =>
    requestJson<{
      receipt: GraftReceipt;
      tree: TreeFile;
      treeMd: string;
      receipts: GraftReceipt[];
      runtimeState: WorkspaceRuntimeState;
    }>(`/api/receipts/${encodeURIComponent(receiptId)}/rollback`, {
      method: 'POST',
    }),

  previewHostSync: (targetDir?: string, targetIds?: string[]) =>
    requestJson<HostSyncPlan>('/api/host-sync/preview', {
      method: 'POST',
      body: JSON.stringify({ targetDir, targetIds }),
    }),

  getHostSyncScript: (targetPath?: string, targetIds?: string[]) => {
    const params = new URLSearchParams();
    if (targetPath) params.set('targetPath', targetPath);
    if (targetIds && targetIds.length > 0) params.set('targets', targetIds.join(','));
    const qs = params.toString();
    return requestJson<{
      filename: string;
      targetDir: string;
      targets?: string[];
      workspacePath: string;
      script: string;
    }>(`/api/host-sync/script${qs ? `?${qs}` : ''}`);
  },

  maskHostSecrets: () =>
    requestJson<{
      ok: boolean;
      scrubbedCount: number;
      secretsClean: boolean;
      flaggedPaths: string[];
    }>('/api/host-sync/mask-secrets', {
      method: 'POST',
    }),

  verifyMcpDrift: () =>
    requestJson<{
      checkedAt: string;
      results: Array<{
        server: string;
        status: 'verified' | 'drift_locked' | 'probe_unverified';
        driftedTools: string[];
        note: string;
      }>;
      runtimeState: WorkspaceRuntimeState;
      receipts: GraftReceipt[];
    }>('/api/mcp/verify-drift', {
      method: 'POST',
    }),

  reapproveMcpDrift: (server: string) =>
    requestJson<{
      receipt: GraftReceipt;
      runtimeState: WorkspaceRuntimeState;
      receipts: GraftReceipt[];
    }>('/api/mcp/reapprove-drift', {
      method: 'POST',
      body: JSON.stringify({ server }),
    }),

  hibernateMcps: (opts: { idleMinutes?: number; name?: string } = {}) =>
    requestJson<{
      hibernated: string[];
      freedRamMb: number;
      runtimeState: WorkspaceRuntimeState;
      tree: TreeFile;
      receipts: GraftReceipt[];
    }>('/api/mcp/hibernate', {
      method: 'POST',
      body: JSON.stringify(opts),
    }),

  pruneUnneededKeyMcps: () =>
    requestJson<{
      pruned: string[];
      freedRamMb: number;
      runtimeState: WorkspaceRuntimeState;
      tree: TreeFile;
      apiKeyAudit: ApiKeyHygieneSummary;
      receipts: GraftReceipt[];
    }>('/api/mcp/prune-unneeded-keys', {
      method: 'POST',
    }),

  triggerKillSwitch: () =>
    requestJson<{
      killed: string[];
      freedRamMb: number;
      runtimeState: WorkspaceRuntimeState;
      tree: TreeFile;
      receipts: GraftReceipt[];
    }>('/api/mcp/kill-switch', {
      method: 'POST',
    }),

  updatePlanGate: (patch: Partial<WorkspaceRuntimeState['planGate']>) =>
    requestJson<{ planGate: WorkspaceRuntimeState['planGate']; runtimeState: WorkspaceRuntimeState }>(
      '/api/plan-gate',
      {
        method: 'POST',
        body: JSON.stringify(patch),
      },
    ),

  switchMcpProfile: (profile: string) =>
    requestJson<{
      receipt: GraftReceipt;
      tree: TreeFile;
      receipts: GraftReceipt[];
      runtimeState: WorkspaceRuntimeState;
      switched: {
        profile: string;
        activeNames: string[];
        stdioCount: number;
        nextActive: Record<string, McpServerConfig>;
      };
    }>('/api/mcp-profile', {
      method: 'POST',
      body: JSON.stringify({ profile }),
    }),

  checkDuplicate: (url: string, name: string) =>
    requestJson<DuplicateCheckResult>('/api/catalogue/check-duplicate', {
      method: 'POST',
      body: JSON.stringify({ url, name }),
    }),

  upsertCatalogueProject: (entry: Omit<ProjectEntry, 'canonical_id'> & { canonical_id?: string }) =>
    requestJson<{
      saved: ProjectEntry;
      catalogue: CatalogueFile;
      tree: TreeFile;
      treeMd: string;
      grafted?: GraftReceipt[];
      receipts?: GraftReceipt[];
      runtimeState?: WorkspaceRuntimeState;
    }>('/api/catalogue', {
      method: 'POST',
      body: JSON.stringify(entry),
    }),

  bulkUpsertCatalogue: (entries: ProjectEntry[]) =>
    requestJson<{
      addedCount: number;
      updatedCount: number;
      savedIds: string[];
      catalogue: CatalogueFile;
      tree: TreeFile;
      treeMd: string;
      grafted?: GraftReceipt[];
      receipts?: GraftReceipt[];
      runtimeState?: WorkspaceRuntimeState;
    }>('/api/catalogue/bulk', {
      method: 'POST',
      body: JSON.stringify({ entries }),
    }),

  discoverGithubRepos: (opts: {
    category?: string;
    track?: DiscoveryTrack;
    query?: string;
    perTrack?: number;
    autoSave?: boolean;
    forceRefresh?: boolean;
  }) =>
    requestJson<GithubDiscoverResponse>('/api/github/discover', {
      method: 'POST',
      body: JSON.stringify(opts),
    }),

  inspectGithubRepo: (repoOrUrl: string) =>
    requestJson<{
      candidate: DiscoveredGithubCandidate;
      rateLimit: GithubRateLimitInfo;
    }>('/api/github/inspect', {
      method: 'POST',
      body: JSON.stringify({ repoOrUrl }),
    }),

  crawlAwesomeLists: (opts: { category?: string; autoSave?: boolean }) =>
    requestJson<GithubDiscoverResponse>('/api/github/awesome', {
      method: 'POST',
      body: JSON.stringify(opts),
    }),

  extractYoutubeRepos: (url: string, autoSave = false, forceRefresh = false) =>
    requestJson<{
      video: {
        videoId: string;
        stream: 'YouTube Shorts' | 'YouTube Long-Form' | 'Official Docs';
        title: string;
        creator: string;
        creatorUrl: string | null;
        uploadDate: string;
        videoUrl: string;
        accessLevel:
          | 'Captions/transcript available'
          | 'Description only'
          | 'Metadata only'
          | 'llms.txt / Markdown'
          | 'Web page HTML';
        matchStatus: 'Verified link' | 'Likely match' | 'No repository link found';
        descriptionSnippet: string;
        transcriptSnippet?: string;
      };
      extractedLinks: Array<{ owner: string; repo: string; url: string }>;
      extractedResources?: ExtractedResource[];
      securityFindings?: SecurityFinding[];
      candidates: DiscoveredGithubCandidate[];
      savedCount: number;
      watchSavedCount?: number;
      graftedCount?: number;
      cached24h?: boolean;
      warnings: string[];
      rateLimit: GithubRateLimitInfo;
      catalogue?: CatalogueFile;
      watchlist?: WatchlistFile;
      tree?: TreeFile;
      treeMd?: string;
      receipts?: GraftReceipt[];
      runtimeState?: WorkspaceRuntimeState;
    }>('/api/youtube/extract', {
      method: 'POST',
      body: JSON.stringify({ url, autoSave, forceRefresh }),
    }),

  runFullPipeline: (opts: {
    category?: string;
    query?: string;
    includeYoutube?: boolean;
    includeWeb?: boolean;
    autoIntegrate?: boolean;
    resume?: boolean;
  }) =>
    requestJson<GithubDiscoverResponse>('/api/pipeline/run', {
      method: 'POST',
      body: JSON.stringify(opts),
    }),

  discoverWebAndModels: (opts: {
    category?: string;
    query?: string;
    autoSave?: boolean;
  }) =>
    requestJson<GithubDiscoverResponse>('/api/web/discover', {
      method: 'POST',
      body: JSON.stringify(opts),
    }),

  fetchMcpRegistry: (search?: string) =>
    requestJson<{
      fetchedAt: string;
      query: string;
      count: number;
      items: WebDiscoveryItem[];
    }>('/api/web/registry', {
      method: 'POST',
      body: JSON.stringify({ search }),
    }),

  probeA2a: (url: string, autoSave = false) =>
    requestJson<{
      card: A2aAgentCardSummary;
      savedEntry?: ProjectEntry;
    }>('/api/a2a/probe', {
      method: 'POST',
      body: JSON.stringify({ url, autoSave }),
    }),

  getGithubRateLimit: () =>
    requestJson<GithubLiveRateLimitResponse>('/api/github/rate-limit'),

  upsertWatchlistItem: (item: Omit<WatchlistItem, 'canonical_id'> & { canonical_id?: string }) =>
    requestJson<{ saved: WatchlistItem; watchlist: WatchlistFile }>('/api/watchlist', {
      method: 'POST',
      body: JSON.stringify(item),
    }),

  deleteWatchlistItem: (id: string) =>
    requestJson<{ watchlist: WatchlistFile }>(`/api/watchlist/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  evaluateWatchlistTriggers: () =>
    requestJson<{
      promoted: Array<{ canonical_id: string; name: string; reason: string }>;
      watchlist: WatchlistFile;
    }>('/api/watchlist/evaluate-triggers', {
      method: 'POST',
    }),

  rejectTasteCandidate: (body: {
    canonicalId: string;
    name: string;
    reasonTag: RejectionReasonTag;
    keywords?: string[];
  }) =>
    requestJson<{ tasteProfile: TasteProfile }>('/api/taste/reject', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  deleteTasteTerm: (term: string) =>
    requestJson<{ tasteProfile: TasteProfile }>(
      `/api/taste/term/${encodeURIComponent(term)}`,
      {
        method: 'DELETE',
      },
    ),

  evalSkill: (slug: string) =>
    requestJson<{
      slug: string;
      lint: {
        valid: boolean;
        frontmatterTokens: number;
        bodyTokens: number;
        shouldDowngradeToStaged: boolean;
        warnings: string[];
        errors: string[];
      };
      evalResult: {
        passRateWithSkill: number;
        passRateWithoutSkill: number;
        deltaPct: number;
        promptCount: number;
        summary: string;
      };
      telemetry: TelemetryStore;
    }>('/api/skills/eval', {
      method: 'POST',
      body: JSON.stringify({ slug }),
    }),

  pruneCapability: (id: string) =>
    requestJson<{
      receipt: GraftReceipt;
      tree: TreeFile;
      runtimeState: WorkspaceRuntimeState;
      telemetry: TelemetryStore;
      receipts: GraftReceipt[];
    }>('/api/skills/prune', {
      method: 'POST',
      body: JSON.stringify({ id }),
    }),

  runCodeMode: (script: string) =>
    requestJson<{
      ok: boolean;
      summary: string;
      rawBytes: number;
      summaryBytes: number;
      estimatedTokensSaved: number;
      durationMs: number;
      error?: string;
      wrappers: Array<{ server: string; transport: string; wrapperTs: string }>;
    }>('/api/code-mode/run', {
      method: 'POST',
      body: JSON.stringify({ script }),
    }),

  runRecipe: (id: string, approvedGate = false) =>
    requestJson<{
      recipe: MacroRecipe;
      pausedAtGate: string | null;
      executedSteps: Array<{ label: string; status: 'completed' | 'paused_for_gate' }>;
      recipes: MacroRecipe[];
      receipts: GraftReceipt[];
    }>(`/api/recipes/${encodeURIComponent(id)}/run`, {
      method: 'POST',
      body: JSON.stringify({ approvedGate }),
    }),

  getReport: (filename: string) =>
    requestJson<{ filename: string; content: string }>(
      `/api/reports/${encodeURIComponent(filename)}`,
    ),

  generateReport: (date?: string) =>
    requestJson<{ filename: string; content: string; reports: ReportSummary[] }>(
      '/api/reports/generate',
      {
        method: 'POST',
        body: JSON.stringify({ date }),
      },
    ),

  routerAction: (body: Record<string, unknown>) =>
    requestJson<{
      router?: OverviewResponse['router'];
      translated?: Record<string, unknown>;
      chain?: Array<[BackendName, string]>;
      tiered?: {
        complexity: TaskComplexity;
        selectedBackend: BackendName | null;
        selectedModel: string | null;
        ollamaGatedByRam: boolean;
        reason: string;
        chain: Array<[BackendName, string]>;
      };
      freeRamGb?: number;
      trace?: { traceparent: string; tracestate: string };
    }>('/api/router/action', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  mcpRpc: (rpcPayload: Record<string, unknown>) =>
    requestJson<Record<string, unknown>>('/api/mcp-rpc', {
      method: 'POST',
      body: JSON.stringify(rpcPayload),
    }),

  scanMcpOutput: (toolName: string, output: unknown) =>
    requestJson<RuntimeOutputScanResult>('/api/mcp/scan-output', {
      method: 'POST',
      body: JSON.stringify({ toolName, output }),
    }),

  getYoutubeChannels: () =>
    requestJson<YoutubeChannelsStore>('/api/youtube/channels'),

  addYoutubeChannel: (channel: string, focus?: string) =>
    requestJson<{
      channel: TrackedYoutubeChannel;
      youtubeChannels: YoutubeChannelsStore;
      alreadyTracked: boolean;
    }>('/api/youtube/channels', {
      method: 'POST',
      body: JSON.stringify({ channel, focus }),
    }),

  toggleYoutubeChannel: (channelId: string, enabled: boolean) =>
    requestJson<{
      channel: TrackedYoutubeChannel;
      youtubeChannels: YoutubeChannelsStore;
    }>(`/api/youtube/channels/${encodeURIComponent(channelId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ enabled }),
    }),

  deleteYoutubeChannel: (channelId: string) =>
    requestJson<{ ok: boolean; youtubeChannels: YoutubeChannelsStore }>(
      `/api/youtube/channels/${encodeURIComponent(channelId)}`,
      {
        method: 'DELETE',
      },
    ),

  sweepYoutubeChannels: (opts: {
    channelId?: string;
    forceRescan?: boolean;
    saveAllQuality?: boolean;
    autoGraftSafe?: boolean;
  } = {}) =>
    requestJson<YoutubeChannelsSweepResponse>('/api/youtube/channels/sweep', {
      method: 'POST',
      body: JSON.stringify(opts),
    }),

  runFreeWebResearch: (query: string, autoSave = false) =>
    requestJson<FreeWebResearchResponse>('/api/web/free-research', {
      method: 'POST',
      body: JSON.stringify({ query, autoSave }),
    }),

  installFreeResearchPack: (opts: { addonIds?: string[]; autoGraft?: boolean } = {}) =>
    requestJson<{
      installedCount: number;
      savedIds: string[];
      graftedCount: number;
      grafted: GraftReceipt[];
      tree: TreeFile;
      catalogue: CatalogueFile;
      receipts: GraftReceipt[];
      runtimeState: WorkspaceRuntimeState;
    }>('/api/addons/free-research-pack', {
      method: 'POST',
      body: JSON.stringify(opts),
    }),

  huntHiddenGems: (opts: {
    packIds?: string[];
    customQuery?: string;
    unlimitedDynamic?: boolean;
    saveAllQuality?: boolean;
    autoTrackCreators?: boolean;
    autoGraftSafe?: boolean;
  } = {}) =>
    requestJson<HiddenGemHuntResponse>('/api/discovery/hidden-gems', {
      method: 'POST',
      body: JSON.stringify(opts),
    }),

  getAutopilotStatus: () =>
    requestJson<{ autopilot: AutopilotState; freeRamGb: number }>('/api/autopilot/status'),

  updateAutopilotConfig: (patch: {
    enabled?: boolean;
    tickIntervalMinutes?: number;
    boomIntervalMinutes?: number;
    minFreeRamGb?: number;
    addCustomQuery?: string;
    removeCustomQuery?: string;
  }) =>
    requestJson<{ autopilot: AutopilotState }>('/api/autopilot/config', {
      method: 'POST',
      body: JSON.stringify(patch),
    }),

  startAutopilotBoom: (runNow = true) =>
    requestJson<{ tick?: AutopilotTickLog; autopilot: AutopilotState }>('/api/autopilot/start-boom', {
      method: 'POST',
      body: JSON.stringify({ runNow }),
    }),

  runAutopilotTick: (manual = true) =>
    requestJson<{ tick: AutopilotTickLog; autopilot: AutopilotState }>('/api/autopilot/tick', {
      method: 'POST',
      body: JSON.stringify({ manual }),
    }),

  getKnowledgeVault: () =>
    requestJson<{ vault: KnowledgeVaultStore; eraPacks: HistoricalHarvestPack[] }>('/api/vault'),

  harvestHistoricalVault: (opts: {
    eraPackId?: string;
    customTopic?: string;
    saveReposToCatalogue?: boolean;
  } = {}) =>
    requestJson<VaultHarvestResponse>('/api/vault/harvest', {
      method: 'POST',
      body: JSON.stringify(opts),
    }),

  extractVaultUrl: (url: string, title?: string) =>
    requestJson<{ item: VaultAssetItem; savedReposToCatalogue: number; vault: KnowledgeVaultStore }>(
      '/api/vault/extract-url',
      {
        method: 'POST',
        body: JSON.stringify({ url, title }),
      },
    ),

  setVaultItemStatus: (id: string, usageStatus: VaultAssetItem['usageStatus']) =>
    requestJson<{ vault: KnowledgeVaultStore }>('/api/vault/status', {
      method: 'POST',
      body: JSON.stringify({ id, usageStatus }),
    }),

  getDailySyncStatus: () =>
    requestJson<{ dailySync: DailySyncStatus }>('/api/sync/status'),

  runDailySyncNow: () =>
    requestJson<{ dailySync: DailySyncStatus; skipped?: boolean; summary?: Record<string, unknown> }>(
      '/api/sync/run',
      { method: 'POST' },
    ),

  getIntelligenceOverview: () =>
    requestJson<IntelligenceOverviewResponse>('/api/intelligence/overview'),

  queryKnowledgeGraph: (opts: { query?: string; kind?: GraphNodeKind | 'all'; limit?: number }) =>
    requestJson<{
      stats: GlobalKnowledgeGraph['stats'];
      nodes: KnowledgeGraphNode[];
      edges: KnowledgeGraphEdge[];
    }>('/api/intelligence/graph/query', {
      method: 'POST',
      body: JSON.stringify(opts),
    }),

  analyzeRepoLab: (repo: string) =>
    requestJson<{ report: RepoIntelligenceReport }>('/api/intelligence/repo-lab', {
      method: 'POST',
      body: JSON.stringify({ repo }),
    }),

  decideUpgradeProposal: (
    proposalId: string,
    action: 'approve' | 'dismiss',
    targetCanonicalId?: string,
  ) =>
    requestJson<{
      proposalId: string;
      status: 'approved' | 'dismissed';
      receipt: GraftReceipt | null;
      intelligence: IntelligenceOverviewResponse;
    }>('/api/intelligence/proposals/decide', {
      method: 'POST',
      body: JSON.stringify({ proposalId, action, targetCanonicalId }),
    }),

  getQuarantineOverview: () =>
    requestJson<QuarantineOverviewResponse>('/api/quarantine/overview'),

  scanQuarantineIntake: (opts: {
    input: string;
    mode?: 'auto' | 'skill_paste';
    name?: string;
    kind?: 'skill' | 'remote_mcp' | 'stdio_mcp';
  }) =>
    requestJson<{
      neverExecuted: boolean;
      scannedCount: number;
      records: QuarantineRecord[];
      overview: QuarantineOverviewResponse;
    }>('/api/quarantine/scan', {
      method: 'POST',
      body: JSON.stringify(opts),
    }),

  probeServerCard: (url: string) =>
    requestJson<{
      ok: boolean;
      discovered: number;
      cards: ServerCardEntry[];
      overview: QuarantineOverviewResponse;
    }>('/api/quarantine/server-card', {
      method: 'POST',
      body: JSON.stringify({ url }),
    }),

  decideQuarantineRecord: (id: string, action: 'approve' | 'reject') =>
    requestJson<{
      ok: boolean;
      record: QuarantineRecord;
      lockEntry: UnifiedIntakeLockEntry | null;
      overview: QuarantineOverviewResponse;
    }>('/api/quarantine/decide', {
      method: 'POST',
      body: JSON.stringify({ id, action }),
    }),

  callStatelessMcp: async (method: string, name?: string, body: Record<string, unknown> = {}) => {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'Mcp-Method': method,
    };
    if (name) headers['Mcp-Name'] = name;
    const res = await fetch('/mcp', {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.error || `HTTP ${res.status}`);
    return data as Record<string, unknown>;
  },

  getEfficiencyReport: () => requestJson<EfficiencyReport>('/api/efficiency/report'),

  verifySkillsAndLockfile: (observedUpstreamShas?: Record<string, string>) =>
    requestJson<LockfileVerificationSummary>('/api/efficiency/verify-lockfile', {
      method: 'POST',
      body: JSON.stringify(observedUpstreamShas ? { observedUpstreamShas } : {}),
    }),

  evaluateToolCall: (opts: {
    toolName: string;
    args?: unknown;
    planGateApproved?: boolean;
    enqueueIfHitl?: boolean;
  }) =>
    requestJson<ToolCallPolicyEvaluation & { approvalRecord?: PendingApprovalRecord | null }>(
      '/api/efficiency/evaluate-tool-call',
      {
        method: 'POST',
        body: JSON.stringify(opts),
      },
    ),

  getToolApprovals: () =>
    requestJson<{ declaredToolsCount: number; approvals: PendingApprovalRecord[] }>(
      '/api/efficiency/approvals',
    ),

  decideToolApproval: (id: string, action: 'approve' | 'deny') =>
    requestJson<{ record: PendingApprovalRecord; approvals: PendingApprovalRecord[] }>(
      `/api/efficiency/approvals/${encodeURIComponent(id)}/decide`,
      {
        method: 'POST',
        body: JSON.stringify({ action }),
      },
    ),

  getSkillPruning: (days = 30) =>
    requestJson<SkillPruningReport>(`/api/efficiency/pruning?days=${encodeURIComponent(String(days))}`),

  demoteUnusedSkill: (slug: string, inactiveDays = 30) =>
    requestJson<{
      ok: boolean;
      demoted: string;
      keptOnDisk: boolean;
      pruning: SkillPruningReport;
      report: EfficiencyReport;
    }>('/api/efficiency/demote-skill', {
      method: 'POST',
      body: JSON.stringify({ slug, inactiveDays }),
    }),

  getSecOpsOverview: () => requestJson<SecOpsOverviewResponse>('/api/secops/overview'),

  runOsvSupplyChainScan: () =>
    requestJson<SecOpsOverviewResponse>('/api/secops/supply-chain/scan', {
      method: 'POST',
    }),

  revokeTrustTarget: (opts: {
    targetType: RevocationTargetType;
    targetId: string;
    reason: string;
  }) =>
    requestJson<{ ok: boolean; entry: RevocationEntry; overview: SecOpsOverviewResponse }>(
      '/api/secops/revocations',
      {
        method: 'POST',
        body: JSON.stringify(opts),
      },
    ),

  restoreTrustTarget: (id: string) =>
    requestJson<{ ok: boolean; entry: RevocationEntry; overview: SecOpsOverviewResponse }>(
      `/api/secops/revocations/${encodeURIComponent(id)}/restore`,
      {
        method: 'POST',
      },
    ),

  scanSecretLeaks: (payload: string, location = 'manual_probe') =>
    requestJson<{ result: SecretLeakScanResult; securityEvents: SecurityEventStore }>(
      '/api/secops/scan-secrets',
      {
        method: 'POST',
        body: JSON.stringify({ payload, location }),
      },
    ),

  getAuditBundle: () =>
    requestJson<Record<string, unknown>>('/api/secops/audit-bundle'),

  runEcosystemIntel: (opts: { repo?: string; packageName?: string; ecosystem?: 'npm' | 'pypi' } = {}) =>
    requestJson<{
      fetchedAt: string;
      source: string;
      zeroApiKey: boolean;
      scorecards: Array<{
        repo: string;
        source: string;
        available: boolean;
        overallScore: number | null;
        date: string | null;
        checks: Array<{ name: string; score: number; reason: string }>;
        riskVerdict: 'strong' | 'moderate' | 'weak' | 'unavailable';
        error?: string;
      }>;
      packages: Array<{
        ecosystem: 'npm' | 'pypi';
        packageName: string;
        version: string | null;
        source: string;
        available: boolean;
        licenses: string[];
        advisoryIds: string[];
        slsaProvenanceCount: number;
        publishedAt: string | null;
        typosquatFindings: Array<{ code: string; severity: string; reason: string; impersonatedTarget?: string }>;
        error?: string;
      }>;
    }>('/api/secops/ecosystem-intel', {
      method: 'POST',
      body: JSON.stringify(opts),
    }),

  queryOfficialMcpRegistry: (search = '', limit = 12) =>
    requestJson<{
      source: string;
      fetchedAt: string;
      query: string;
      count: number;
      nextCursor: string | null;
      servers: Array<{
        name: string;
        title: string;
        description: string;
        version: string;
        repositoryUrl: string | null;
        packages: Array<{ registryType: string; identifier: string; version: string; transportType: string }>;
        remotes: Array<{ type: string; url: string }>;
        estimatedRamMb: number;
        hardwareFit: 'zero_ram_remote' | 'fit_local_stdio' | 'stage_heavy_oci';
        typosquatFindings: Array<{ code: string; severity: string; reason: string }>;
        updatedAt: string | null;
      }>;
      error?: string;
    }>(`/api/discovery/mcp-registry?search=${encodeURIComponent(search)}&limit=${encodeURIComponent(String(limit))}`),

  getEvolutionLifecycle: () =>
    requestJson<{
      updatedAt: string;
      observations: {
        schema_version: number;
        updatedAt: string;
        observations: Array<{
          capabilityId: string;
          ok: boolean;
          latencyMs: number;
          ramMb?: number;
          errorCode?: string;
          recordedAt: string;
        }>;
      };
      weaknesses: Array<{
        capabilityId: string;
        sampleCount: number;
        failureRatePct: number;
        avgLatencyMs: number;
        peakRamMb: number;
        severity: 'warn' | 'high';
        reasons: string[];
      }>;
      abPlans: Array<{
        incumbentId: string;
        challengerId: string;
        stage: string;
        retainIncumbentUntilVerified: true;
        autoDeleteAllowed: false;
        verificationSteps: string[];
        rollbackTrigger: string;
        ramDeltaMb: number;
        scoreDelta: number;
      }>;
      policy: {
        retainIncumbentUntilVerified: boolean;
        autoDeleteAllowed: boolean;
        directMainPushAllowed: boolean;
        requiresHumanApproval: boolean;
      };
    }>('/api/evolution/lifecycle'),

  recordEvolutionObservation: (obs: {
    capabilityId: string;
    ok: boolean;
    latencyMs: number;
    ramMb?: number;
    errorCode?: string;
  }) =>
    requestJson<{
      updatedAt: string;
      observations: {
        schema_version: number;
        updatedAt: string;
        observations: Array<{
          capabilityId: string;
          ok: boolean;
          latencyMs: number;
          ramMb?: number;
          errorCode?: string;
          recordedAt: string;
        }>;
      };
      weaknesses: Array<{
        capabilityId: string;
        sampleCount: number;
        failureRatePct: number;
        avgLatencyMs: number;
        peakRamMb: number;
        severity: 'warn' | 'high';
        reasons: string[];
      }>;
      abPlans: Array<{
        incumbentId: string;
        challengerId: string;
        stage: string;
        retainIncumbentUntilVerified: true;
        autoDeleteAllowed: false;
        verificationSteps: string[];
        rollbackTrigger: string;
        ramDeltaMb: number;
        scoreDelta: number;
      }>;
      policy: {
        retainIncumbentUntilVerified: boolean;
        autoDeleteAllowed: boolean;
        directMainPushAllowed: boolean;
        requiresHumanApproval: boolean;
      };
    }>('/api/evolution/observe', {
      method: 'POST',
      body: JSON.stringify(obs),
    }),

  createEvolutionPrProposal: (input: {
    slug: string;
    title: string;
    rationale: string;
    targetFiles: string[];
  }) =>
    requestJson<{
      proposal: {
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
      };
    }>('/api/evolution/pr-proposal', {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  getSelfHealingStatus: () =>
    requestJson<SelfHealingSnapshotResponse>('/api/secops/self-healing'),

  runSelfHealingDiagnostic: (opts: {
    routine?: DiagnosticRoutineId;
    includeSimulatedDrill?: boolean;
    autoPropose?: boolean;
  } = {}) =>
    requestJson<SelfHealingSnapshotResponse>('/api/secops/self-healing/diagnose', {
      method: 'POST',
      body: JSON.stringify(opts),
    }),

  proposeSelfHealingRepair: (opts: {
    incidentId?: string;
    includeSimulatedDrill?: boolean;
  } = {}) =>
    requestJson<{
      created: RepairProposalItem[];
      snapshot: SelfHealingSnapshotResponse;
    }>('/api/secops/self-healing/propose', {
      method: 'POST',
      body: JSON.stringify(opts),
    }),

  actOnRepairProposal: (
    proposalId: string,
    action: 'approve_stage' | 'apply_safe' | 'dismiss',
  ) =>
    requestJson<{
      proposal: RepairProposalItem;
      snapshot: SelfHealingSnapshotResponse;
    }>(`/api/secops/self-healing/proposals/${encodeURIComponent(proposalId)}/action`, {
      method: 'POST',
      body: JSON.stringify({ action }),
    }),

  getBlueprintOverview: () =>
    requestJson<BlueprintOverviewResponse>('/api/blueprint/overview'),

  getBlueprintSbom: () =>
    requestJson<CycloneDxSbom>('/api/blueprint/sbom'),

  runBlueprintVerification: () =>
    requestJson<BlueprintVerifyResponse>('/api/blueprint/verify', {
      method: 'POST',
    }),

  toggleBlueprintOtel: (enabled: boolean, emitRedactionProbe = false) =>
    requestJson<{ otel: OtelTracerSnapshot }>('/api/blueprint/otel/toggle', {
      method: 'POST',
      body: JSON.stringify({ enabled, emitRedactionProbe }),
    }),

  buildBlueprintFactoryPlan: (repoId: string) =>
    requestJson<BlueprintFactoryPlanResponse>('/api/blueprint/factory/plan', {
      method: 'POST',
      body: JSON.stringify({ repoId }),
    }),

  runBlueprintSpecialistReview: (opts: {
    repoId: string;
    benchmarkBeatsBaseline?: boolean;
    windowsCompatible?: boolean | 'unknown';
    measuredRamMb?: number | null;
    persistMemory?: boolean;
  }) =>
    requestJson<BlueprintSpecialistReviewResponse>('/api/blueprint/specialist-review', {
      method: 'POST',
      body: JSON.stringify(opts),
    }),

  checkBlueprintLicense: (spdx: string) =>
    requestJson<{ result: LicenseGateResult }>('/api/blueprint/license-check', {
      method: 'POST',
      body: JSON.stringify({ spdx }),
    }),

  getEvolutionHistory: () =>
    requestJson<EvolutionHistoryResponse>('/api/evolution/history'),

  queueMegaOmniSweep: (focus?: string) =>
    requestJson<MegaOmniSweepResponse>('/api/evolution/mega-omni-sweep', {
      method: 'POST',
      body: JSON.stringify({ focus: focus ?? '' }),
    }),

  updateSafeHandsFreeConfig: (patch: {
    enabled?: boolean;
    maxRamDeltaMb?: number;
    autoApplyZeroRamSkillsAndMcps?: boolean;
    autoApplyBenchmarkPassedSwaps?: boolean;
  }) =>
    requestJson<SafeHandsFreeUpdateResponse>('/api/evolution/safe-hands-free', {
      method: 'POST',
      body: JSON.stringify(patch),
    }),

  runSafeHandsFreeAutoApply: (opts?: { simulateRollbackDrill?: boolean }) =>
    requestJson<SafeHandsFreeRunResponse>('/api/evolution/safe-hands-free/run', {
      method: 'POST',
      body: JSON.stringify(opts ?? {}),
    }),

  getIntelligenceUpgradeOverview: () =>
    requestJson<IntelligenceUpgradeOverviewResponse>('/api/intelligence-upgrade/overview'),

  ingestResearchSource: (payload: Omit<ResearchIntakeInput, 'nowIso'>) =>
    requestJson<{
      result: ResearchPipelineResult;
      overview: IntelligenceUpgradeOverviewResponse;
    }>('/api/intelligence-upgrade/ingest', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  scoreRepoEvidence: (payload: EvidenceScoringInput) =>
    requestJson<{ score: EvidenceRepositoryScoreResult }>('/api/intelligence-upgrade/score-repo', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  evaluateHardwareDecision: (payload: Omit<AdaptiveResourceEvaluationInput, 'telemetry'>) =>
    requestJson<{
      decision: AdaptiveResourceDecisionResult;
      telemetry: AdaptiveHardwareTelemetrySnapshot;
    }>('/api/intelligence-upgrade/hardware-decide', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  actOnControlledProposal: (
    proposalId: string,
    action: 'verify_rollback' | 'approve' | 'reject' | 'merge',
    actor = 'operator',
  ) =>
    requestJson<{
      ok: boolean;
      reason: string;
      proposal: ControlledEvolutionProposal;
      overview: IntelligenceUpgradeOverviewResponse;
    }>(`/api/intelligence-upgrade/proposals/${encodeURIComponent(proposalId)}/action`, {
      method: 'POST',
      body: JSON.stringify({ action, actor }),
    }),

  verifyTamperEvidentAudit: (simulateTamperDrill = false) =>
    requestJson<IntelligenceUpgradeAuditVerifyResponse>('/api/intelligence-upgrade/audit/verify', {
      method: 'POST',
      body: JSON.stringify({ simulateTamperDrill }),
    }),

  getAccelerationOverview: () =>
    requestJson<AccelerationOverviewResponse>('/api/acceleration/overview'),

  searchVirtualMcpTools: (payload: { query?: string; branch?: string; limit?: number }) =>
    requestJson<{
      query: string;
      totalMatches: number;
      results: Array<{
        toolId: string;
        serverId: string;
        serverName: string;
        branch: string;
        verdict: string;
        score: number;
        estimatedRamMb: number;
        isWarm: boolean;
        description: string;
      }>;
      pool: VirtualMcpPoolSnapshot;
    }>('/api/acceleration/virtual-mcp/search', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  inspectVirtualMcpSchema: (toolId: string) =>
    requestJson<{ schema: VirtualToolDescriptor }>('/api/acceleration/virtual-mcp/inspect', {
      method: 'POST',
      body: JSON.stringify({ toolId }),
    }),

  dispatchVirtualMcpTool: (toolId: string, args: Record<string, unknown> = {}) =>
    requestJson<{
      outcome: {
        ok: boolean;
        toolId: string;
        serverId: string;
        spawned: boolean;
        evictedServerId: string | null;
        output: string;
      };
      pool: VirtualMcpPoolSnapshot;
    }>('/api/acceleration/virtual-mcp/dispatch', {
      method: 'POST',
      body: JSON.stringify({ toolId, arguments: args }),
    }),

  hibernateVirtualMcpSlot: (payload: { mode?: 'lru' | 'sweep_idle'; serverId?: string } = {}) =>
    requestJson<{
      hibernated: string[];
      reclaimedRamMb: number;
      pool: VirtualMcpPoolSnapshot;
    }>('/api/acceleration/virtual-mcp/hibernate', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  ingestContextSandbox: (payload: {
    sourceTool: string;
    content: string;
    contentType?: 'text' | 'json' | 'log' | 'markdown';
    thresholdBytes?: number;
  }) =>
    requestJson<{
      result: ContextSandboxIngestResult;
      stats: ContextSandboxStats;
    }>('/api/acceleration/context-sandbox/ingest', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  searchContextSandbox: (payload: { query: string; handle?: string; limit?: number }) =>
    requestJson<{
      query: string;
      handle: string | null;
      hits: ContextSearchHit[];
      stats: ContextSandboxStats;
    }>('/api/acceleration/context-sandbox/search', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  enrichOpenAlexResearch: (payload: { query: string; limit?: number; mailto?: string }) =>
    requestJson<{
      query: string;
      politePoolActive: boolean;
      enrichments: AcademicCitationEnrichment[];
      linkedRepos: string[];
      errors: string[];
      storedCount: number;
      overview: AccelerationOverviewResponse;
    }>('/api/acceleration/openalex/enrich', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  evaluateFrozenRamProfile: (payload: {
    repo: string;
    image?: string;
    coldStartMs: number;
    peakRssMb: number;
    exitCode?: number;
  }) =>
    requestJson<{
      profile: CloudRamProfileRecord;
      overview: AccelerationOverviewResponse;
    }>('/api/acceleration/profiler/evaluate', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  crystallizeSkillWorkflow: (payload: {
    name: string;
    description?: string;
    language?: 'typescript' | 'python';
    steps: ToolTraceStep[];
  }) =>
    requestJson<{
      skill: CrystallizedSkillRecord;
      overview: AccelerationOverviewResponse;
    }>('/api/acceleration/crystallizer/create', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getFrontierOverview: () => requestJson<FrontierOverviewResponse>('/api/frontier/overview'),

  scanFrontierMcpTools: (payload: {
    serverId: string;
    tools: McpToolDefinitionLike[];
    serverInstructions?: string;
    mode?: 'scan_and_verify' | 'pin';
  }) =>
    requestJson<{
      scan: ToolMetadataScanReport;
      rugPullCheck: SchemaPinVerification | null;
      overview: FrontierOverviewResponse;
    }>('/api/frontier/firewall/scan-tools', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  checkFrontierPackages: (payload: {
    packages: Array<{ name: string; registry: PackageRegistryKind }>;
    onlineLookup?: boolean;
  }) =>
    requestJson<{
      audits: PackageAuditResult[];
      overview: FrontierOverviewResponse;
    }>('/api/frontier/firewall/check-packages', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  recordFrontierExperience: (payload: {
    sessionId?: string;
    outcome: 'success' | 'failure';
    toolSequence: string[];
    rawTranscript: string;
    rootCauseSignature?: string | null;
    repeatCount?: number;
  }) =>
    requestJson<{
      trace?: unknown;
      promotedSkill?: unknown;
      promotedRule?: unknown;
      overview: FrontierOverviewResponse;
    }>('/api/frontier/memory/record', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  compressFrontierTokenFold: (payload: { content: string; resetBlockCache?: boolean }) =>
    requestJson<{
      folded: TokenFoldResult;
      overview: FrontierOverviewResponse;
    }>('/api/frontier/tokenfold/compress', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  evaluateFrontierMx130: (payload: Mx130InferenceAuditInput) =>
    requestJson<{ audit: Mx130InferenceAuditResult }>('/api/frontier/hardware/evaluate-mx130', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  runFrontierSuccessiveHalving: () =>
    requestJson<{
      funnel: SuccessiveHalvingResult;
      overview: FrontierOverviewResponse;
    }>('/api/frontier/funnel/run', {
      method: 'POST',
      body: JSON.stringify({}),
    }),

  evaluateFrontierBlastRadius: (payload: {
    actorTool: string;
    actionKind: 'file_read' | 'file_write' | 'shell_exec' | 'network_egress' | 'mcp_config_mutate';
    target: string;
    tokenAudience?: string;
    expectedResourceUri?: string;
  }) =>
    requestJson<{
      decision: ForensicBlastDecision;
      overview: FrontierOverviewResponse;
    }>('/api/frontier/blast-radius/evaluate', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Intelligence 4.0 — Autonomous Genesis (Self-Evolving OS)
  getGenesisOverview: () => requestJson<GenesisOverviewResponse>('/api/genesis/overview'),

  huntGenesisGaps: (payload?: { failureTelemetry?: BranchFailureTelemetry[]; minLivePerBranch?: number }) =>
    requestJson<{ gapHunt: CuriosityGapHuntResult; overview: GenesisOverviewResponse }>('/api/genesis/gaps/hunt', {
      method: 'POST',
      body: JSON.stringify(payload ?? {}),
    }),

  synthesizeGenesisSkill: (payload: {
    branch: string;
    skillName: string;
    docSpecExcerpt?: string;
    expectedInputs?: string[];
    expectedOutputKeys?: string[];
  }) =>
    requestJson<{ artifact: SynthesizedSkillArtifact; overview: GenesisOverviewResponse }>(
      '/api/genesis/gaps/synthesize',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),

  evolveGenesisCdseSkill: (payload: {
    skillId?: string;
    category: CdseFailureEvent['category'];
    stderr: string;
    contextNote?: string;
  }) =>
    requestJson<{ skill: CdseSkillPackage; diff: CdseEvolutionDiff; overview: GenesisOverviewResponse }>(
      '/api/genesis/cdse/evolve',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),

  healGenesisCdseSkill: (payload: {
    skillId?: string;
    stderr: string;
    upstreamDiff: string;
    proposedPatchCode?: string;
    simulateBrokenPatch?: boolean;
  }) =>
    requestJson<{ receipt: SelfHealingRepairReceipt; overview: GenesisOverviewResponse }>('/api/genesis/cdse/heal', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  recordGenesisBanditFeedback: (payload: {
    contextKey: string;
    toolId: string;
    taskSuccess: boolean;
    latencyMs: number;
    peakRamMb: number;
    tokensUsed: number;
  }) =>
    requestJson<{ arm: BanditArmStats; reward: number; overview: GenesisOverviewResponse }>(
      '/api/genesis/bandit/feedback',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),

  runGenesisMetabolicPruner: () =>
    requestJson<{ report: MetabolicPruningReport; overview: GenesisOverviewResponse }>('/api/genesis/pruner/run', {
      method: 'POST',
      body: JSON.stringify({}),
    }),

  evaluateGenesisEvoMapCapsule: (payload: {
    geneId?: string;
    title: string;
    targetFiles: string[];
    promptDiffSummary: string;
    measuredAccuracyPct: number;
    measuredAvgTokens: number;
    measuredPeakRamMb: number;
  }) =>
    requestJson<{ evaluation: EvoMapEvaluationResult; overview: GenesisOverviewResponse }>(
      '/api/genesis/evomap/evaluate',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),

  // Sprout-OS 5.0 — Universal Meta-Intelligence Mesh
  getOmniMeshOverview: () => requestJson<OmniMeshOverviewResponse>('/api/mesh/overview'),

  scanOmniMeshFirehose: (payload?: { ndjson?: string; mode?: 'ndjson' | 'aggregated' }) =>
    requestJson<{ scan: PlanetaryFirehoseScanResult; overview: OmniMeshOverviewResponse }>('/api/mesh/firehose/scan', {
      method: 'POST',
      body: JSON.stringify(payload ?? {}),
    }),

  compileOmniMeshVideo: (payload?: {
    simulatePoisoned?: boolean;
    preset?: keyof typeof SAMPLE_VIDEO_PRESETS;
    videoUrl?: string;
    title?: string;
    channel?: string;
    rawTranscript?: string;
    rawKeyframeOcr?: string;
  }) =>
    requestJson<{ workflow: CompiledVideoWorkflow; overview: OmniMeshOverviewResponse }>('/api/mesh/video/compile', {
      method: 'POST',
      body: JSON.stringify(payload ?? {}),
    }),

  buildOmniMeshMapElites: () =>
    requestJson<{ grid: MapElitesGridResult; overview: OmniMeshOverviewResponse }>('/api/mesh/map-elites/build', {
      method: 'POST',
      body: JSON.stringify({}),
    }),

  mutateOmniMeshDgm: (payload?: { parentNicheKey?: string; simulateRegression?: boolean }) =>
    requestJson<{ event: DgmEvolutionEvent; overview: OmniMeshOverviewResponse }>('/api/mesh/dgm/mutate', {
      method: 'POST',
      body: JSON.stringify(payload ?? {}),
    }),

  exportOmniMeshHarness: () =>
    requestJson<{ bundle: OmniHarnessBundleResult; overview: OmniMeshOverviewResponse }>('/api/mesh/harness/export', {
      method: 'POST',
      body: JSON.stringify({}),
    }),

  publishOmniMeshFederationPatch: (payload?: {
    contributorAlias?: string;
    skillName?: string;
    semanticDiffSummary?: string;
    simulatePrivateLeak?: boolean;
  }) =>
    requestJson<{ patch: FederatedSkillPatchReceipt; overview: OmniMeshOverviewResponse }>(
      '/api/mesh/federation/publish',
      {
        method: 'POST',
        body: JSON.stringify(payload ?? {}),
      },
    ),

  // Sprout-OS 6.0 — Veritas & World-Model Engine
  getVeritasOverview: () => requestJson<VeritasOverviewResponse>('/api/veritas/overview'),

  predictVeritasForesight: (payload?: {
    toolName?: string;
    currentState?: string;
    simulateLowConfidence?: boolean;
  }) =>
    requestJson<{ prediction: WorldForesightPrediction; overview: VeritasOverviewResponse }>(
      '/api/veritas/foresight/predict',
      {
        method: 'POST',
        body: JSON.stringify(payload ?? {}),
      },
    ),

  reviseVeritasWorldModel: (payload?: {
    toolName?: string;
    preState?: string;
    predictedOutcome?: string;
    actualOutcome?: string;
    errorSignature?: string;
  }) =>
    requestJson<{ revision: WorldMismatchRevisionResult; overview: VeritasOverviewResponse }>(
      '/api/veritas/foresight/revise',
      {
        method: 'POST',
        body: JSON.stringify(payload ?? {}),
      },
    ),

  verifyVeritasProof: (payload?: { mode?: 'certified' | 'property_only' | 'reward_hack' }) =>
    requestJson<{ audit: ProofCarryingAuditResult; overview: VeritasOverviewResponse }>('/api/veritas/proof/verify', {
      method: 'POST',
      body: JSON.stringify(payload ?? {}),
    }),

  runVeritasMctsPlanner: (payload?: { goalTitle?: string; simulateFidelityGap?: boolean }) =>
    requestJson<{ plan: NeurosymbolicPlanResult; overview: VeritasOverviewResponse }>('/api/veritas/planner/mcts', {
      method: 'POST',
      body: JSON.stringify(payload ?? {}),
    }),

  runVeritasCausalDiscovery: () =>
    requestJson<{ report: CausalDiscoveryReport; overview: VeritasOverviewResponse }>('/api/veritas/causal/discover', {
      method: 'POST',
      body: JSON.stringify({}),
    }),

  runVeritasWasmIsolate: (payload?: { usedRamMb?: number; deltaRamMb?: number; ramCapMb?: number }) =>
    requestJson<{ run: WasmMicroIsolateResult; overview: VeritasOverviewResponse }>('/api/veritas/wasm/run', {
      method: 'POST',
      body: JSON.stringify(payload ?? {}),
    }),

  evaluateVeritasEpistemicGate: (payload?: { scenario?: 'allow' | 'degrade' | 'deny' | 'auto_rollback' }) =>
    requestJson<{
      decision: EpistemicGateDecision;
      activeSaddlerTrigger?: {
        triggered: boolean;
        armId: string;
        failureSignature: string;
        ucb1Priority: number;
        challengeId: string;
        testTitle: string;
        difficulty: string;
        createdNewArm: boolean;
        summary: string;
      } | null;
      overview: VeritasOverviewResponse;
    }>('/api/veritas/epistemic/evaluate', {
      method: 'POST',
      body: JSON.stringify(payload ?? {}),
    }),

  // Sprout-OS 7.0 — Mendel & Swarm Continuum
  getMendelOverview: () => requestJson<MendelOverviewResponse>('/api/mendel/overview'),

  runMendelHybridize: (payload?: {
    parentAId?: string;
    parentBId?: string;
    variantCount?: number;
    topKFinalists?: number;
    ramBudgetMb?: number;
  }) =>
    requestJson<{ ok: boolean; run: MendelHybridizationResult; overview: MendelOverviewResponse }>(
      '/api/mendel/hybridize',
      {
        method: 'POST',
        body: JSON.stringify(payload ?? {}),
      },
    ),

  synthesizeMendelChallenge: (payload?: { armId?: string }) =>
    requestJson<{
      ok: boolean;
      selectedArm: FailureBanditArm;
      challenge: SynthesizedCurriculumChallenge;
      overview: MendelOverviewResponse;
    }>('/api/mendel/curriculum/synthesize', {
      method: 'POST',
      body: JSON.stringify(payload ?? {}),
    }),

  triggerMendelSafetyRollback: (payload?: {
    scenario?: 'auto_rollback' | 'degrade' | 'deny';
    actionName?: string;
  }) =>
    requestJson<{
      ok: boolean;
      decision: EpistemicGateDecision;
      selectedArm: FailureBanditArm;
      challenge: SynthesizedCurriculumChallenge;
      createdNewArm: boolean;
      summary: string;
      overview: MendelOverviewResponse;
    }>('/api/mendel/curriculum/rollback-trigger', {
      method: 'POST',
      body: JSON.stringify(payload ?? {}),
    }),

  verifyMendelChallenge: (payload: { challengeId: string; passed: boolean; measuredRamMb?: number }) =>
    requestJson<{
      ok: boolean;
      challenge: SynthesizedCurriculumChallenge;
      arm: FailureBanditArm;
      escalatedChallenge: SynthesizedCurriculumChallenge | null;
      summary: string;
      overview: MendelOverviewResponse;
    }>('/api/mendel/curriculum/verify', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  runMendelDualSpeedExplore: (payload?: { domain?: string }) =>
    requestJson<{ ok: boolean; pass: RsiDualSpeedPassResult; overview: MendelOverviewResponse }>(
      '/api/mendel/curriculum/explore',
      {
        method: 'POST',
        body: JSON.stringify(payload ?? {}),
      },
    ),

  evolveMendelRule: (payload?: { ruleId?: string; simulateBloatedRegression?: boolean }) =>
    requestJson<{ ok: boolean; event: RuleEvolveEvent; overview: MendelOverviewResponse }>(
      '/api/mendel/rules/evolve',
      {
        method: 'POST',
        body: JSON.stringify(payload ?? {}),
      },
    ),

  handoffMendelBlackboard: (payload: {
    toCli: SupportedCliAgent;
    worktreeBranch?: string;
    contextNote?: string;
    newAgendaTitle?: string;
    newAgendaPriority?: 'P0' | 'P1' | 'P2';
  }) =>
    requestJson<{ ok: boolean; receipt: CrossCliHandoffReceipt; overview: MendelOverviewResponse }>(
      '/api/mendel/blackboard/handoff',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),

  searchMendelHybridMemory: (payload: { query: string; limit?: number }) =>
    requestJson<{ ok: boolean; result: HybridMemorySearchResult; overview: MendelOverviewResponse }>(
      '/api/mendel/memory/search',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),

  indexMendelHybridMemory: (payload: {
    sourceKind: HybridMemoryDocument['sourceKind'];
    title: string;
    body: string;
  }) =>
    requestJson<{ ok: boolean; doc: HybridMemoryDocument; overview: MendelOverviewResponse }>(
      '/api/mendel/memory/index',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),

  // Sprout-OS 8.0 — Aegis & Temporal Collective
  getAegisOverview: () =>
    requestJson<AegisOverviewResponse>('/api/aegis/overview'),

  ingestAegisTemporalFact: (payload: {
    subject: string;
    predicate: string;
    objectValue: string;
    sourceRef?: string;
    eventTime?: string;
    confidence?: number;
  }) =>
    requestJson<{ ok: boolean; ingest: BiTemporalIngestResult; overview: AegisOverviewResponse }>(
      '/api/aegis/temporal/ingest',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),

  queryAegisTemporalGraph: (payload: {
    query: string;
    asOfEventTime?: string | null;
    includeHistorical?: boolean;
    limit?: number;
  }) =>
    requestJson<{ ok: boolean; result: BiTemporalQueryResult; overview: AegisOverviewResponse }>(
      '/api/aegis/temporal/query',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),

  mintAegisProvenance: (payload?: {
    skillName?: string;
    artifactContent?: string;
    sourceRepo?: string;
    verificationTier?: SlsaVerificationTier;
    testsPassed?: number;
    testsTotal?: number;
    maxRamMbMeasured?: number;
  }) =>
    requestJson<{
      ok: boolean;
      envelope: InTotoProvenanceEnvelope;
      report: InTotoVerificationReport;
      overview: AegisOverviewResponse;
    }>('/api/aegis/provenance/mint', {
      method: 'POST',
      body: JSON.stringify(payload ?? {}),
    }),

  verifyAegisProvenance: (payload?: {
    envelopeId?: string;
    simulateTamper?: boolean;
    maxAllowedRamMb?: number;
  }) =>
    requestJson<{
      ok: boolean;
      simulatedTamper: boolean;
      report: InTotoVerificationReport;
      overview: AegisOverviewResponse;
    }>('/api/aegis/provenance/verify', {
      method: 'POST',
      body: JSON.stringify(payload ?? {}),
    }),

  delegateAegisA2aTask: (payload: {
    direction?: 'inbound_peer_to_sprout' | 'outbound_sprout_to_peer';
    peerAgentName: string;
    peerEndpointUrl: string;
    skillId?: string;
    promptSummary: string;
    localFreeRamGb?: number;
  }) =>
    requestJson<{ ok: boolean; task: A2aPeerTaskRecord; overview: AegisOverviewResponse }>(
      '/api/aegis/a2a/delegate',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),

  routeAegisTestTimeCompute: (payload: {
    query: string;
    uncertaintyScore?: number;
    touchedSystemsCount?: number;
    cachedSkillAvailable?: boolean;
  }) =>
    requestJson<{ ok: boolean; decision: TestTimeComputeDecision; overview: AegisOverviewResponse }>(
      '/api/aegis/compute/route',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),

  composeAegisWasiPipeline: (payload?: { componentIds?: string[] }) =>
    requestJson<{ ok: boolean; result: WasiCompositionResult; overview: AegisOverviewResponse }>(
      '/api/aegis/wasi/compose',
      {
        method: 'POST',
        body: JSON.stringify(payload ?? {}),
      },
    ),
};

export interface AegisOverviewResponse {
  ok: boolean;
  generatedAt: string;
  agentCard: A2aAgentCardDocument;
  state: AegisCollectiveState;
}

export interface OmniMeshOverviewResponse {
  ok: boolean;
  generatedAt: string;
  state: OmniMeshState;
  sampleNdjsonPreview?: string;
  videoPresets?: typeof SAMPLE_VIDEO_PRESETS;
}

export interface VeritasOverviewResponse {
  ok: boolean;
  generatedAt: string;
  state: VeritasWorldState;
}

export interface MendelOverviewResponse {
  ok: boolean;
  generatedAt: string;
  state: MendelSwarmState;
  lineagePool?: LineageParent[];
}

export interface GenesisOverviewResponse {
  ok: boolean;
  generatedAt: string;
  state: GenesisEvolutionState;
  rankingsByContext: Record<string, Array<BanditArmStats & { thompsonScore: number; rank: number }>>;
  rankedDefault: Array<BanditArmStats & { thompsonScore: number; rank: number }>;
  frozenBenchmarkBaseline: FrozenBenchmarkBaseline;
  frozenImmutableFiles: string[];
}

export type DiagnosticRoutineId =
  | 'full_sweep'
  | 'mcp_config_probe'
  | 'skill_lockfile_probe'
  | 'runtime_health_probe'
  | 'failover_router_probe';

export type TelemetrySourceType =
  | 'measured'
  | 'estimated'
  | 'simulated'
  | 'baseline_replay'
  | 'incomplete'
  | 'stale'
  | 'unknown';

export interface SelfHealingIncidentItem {
  id: string;
  category: string;
  severity: 'critical' | 'high' | 'warn';
  target: string;
  targetType: 'mcp_server' | 'skill' | 'package' | 'host_runtime' | 'router';
  title: string;
  detail: string;
  evidenceSource: 'measured' | 'estimated' | 'simulated' | 'incomplete' | 'unknown';
  simulated?: boolean;
  detectedAt: string;
  autoRepairSupported: boolean;
  safeDirectApply: boolean;
  repairActionCode: string;
}

export interface RepairProposalItem {
  id: string;
  incidentId: string;
  proposalDigest: string;
  title: string;
  severity: 'critical' | 'high' | 'warn';
  targetFile: string;
  target: string;
  repairActionCode: string;
  summary: string;
  rationale: string;
  beforeSnippet: string;
  afterSnippet: string;
  riskTier: 'low_safe_config' | 'guarded_state_change' | 'manual_review_only';
  safeDirectApply: boolean;
  requiresHumanApproval: true;
  preservesGuardrails: {
    stdioCapPreserved: boolean;
    vaultPlaceholdersPreserved: boolean;
    zeroPaidKeysPreserved: boolean;
    backupBeforeApply: boolean;
  };
  validationSteps: string[];
  rollbackPlan: string;
  simulated?: boolean;
  status: 'proposed' | 'approved_staged' | 'applied' | 'dismissed';
  createdAt: string;
  updatedAt: string;
  statusNote?: string;
  verifiedRecoveredAt?: string;
  verificationOutcome?: 'verified_recovered' | 'staged_only' | 'unverified';
}

export interface DiagnosticCheckItemResponse {
  id: string;
  routine: DiagnosticRoutineId;
  name: string;
  status: 'pass' | 'warn' | 'fail';
  detail: string;
  evidenceSource: 'measured' | 'estimated' | 'simulated' | 'incomplete' | 'unknown';
  durationMs: number;
}

export interface DiagnosticRunRecordResponse {
  id: string;
  routine: DiagnosticRoutineId;
  routineLabel: string;
  startedAt: string;
  durationMs: number;
  passCount: number;
  warnCount: number;
  failCount: number;
  incidentsDetected: number;
  simulatedDrill: boolean;
  capturedFreeRamGb?: number | null;
  capturedTotalRamGb?: number | null;
  capturedSproutProcessRssMb?: number | null;
  capturedMeasurementSource?: 'measured' | 'estimated' | 'simulated' | 'incomplete' | 'unknown';
  summary: string;
  checks: DiagnosticCheckItemResponse[];
}

export interface HealthTelemetryPointResponse {
  id: string;
  timestamp: string;
  label: string;
  healthFailures: number;
  criticalFailures: number;
  warnFailures: number;
  recoveryLatencyMs: number;
  recoveredCount: number;
  stagedCount: number;
  verifiedRecovery?: boolean;
  verifiedAt?: string;
  freeRamGb: number | null;
  simulatedDrill: boolean;
  source: TelemetrySourceType;
  eventSummary: string;
}

export interface SelfHealingSnapshotResponse {
  generatedAt: string;
  overallStatus: 'nominal' | 'degraded' | 'critical';
  monitoredSurfaces: {
    activeMcpServers: number;
    disabledMcpServers: number;
    activeStdioCount: number;
    stdioCapMax: number;
    graftedSkills: number;
    declaredTools: number;
    freeRamGb: number;
    sproutProcessRssMb: number;
    hostRssMb: number;
    sampledProcessesRssMb: number | null;
    processSamplingCoverage: 'complete' | 'partial' | 'incomplete';
    osMemorySource: 'measured' | 'unknown';
    sproutProcessRssSource: 'measured';
    processSamplerSource: 'measured' | 'incomplete' | 'estimated';
    measurementSource: 'measured' | 'incomplete' | 'estimated' | 'unknown';
  };
  incidents: SelfHealingIncidentItem[];
  proposals: RepairProposalItem[];
  recentRuns: DiagnosticRunRecordResponse[];
  lastChecks: DiagnosticCheckItemResponse[];
  telemetryHistory: HealthTelemetryPointResponse[];
  policy: {
    requiresHumanApproval: true;
    autoOverwriteDisabled: true;
    preservesStdioCap5: true;
    preservesVaultPlaceholders: true;
    zeroPaidApiKeys: true;
  };
}

export interface BlueprintOverviewResponse {
  generatedAt: string;
  manifest: ArchitectureManifest;
  registry: BlueprintRepositoryEntry[];
  sbomSummary: {
    bomFormat: string;
    specVersion: string;
    componentCount: number;
    manifestSha256: string;
    timestamp: string;
  };
  otel: OtelTracerSnapshot;
  experiments: ExperimentMemoryStore;
}

export interface BlueprintVerifyResponse {
  evalReport: VerificationEvalReport;
  mcpConformance: McpConformanceReport;
  secretScan: ArtifactSecretScanReport;
  otel: OtelTracerSnapshot;
}

export interface BlueprintFactoryPlanResponse {
  bundle: IntegrationFactoryBundle;
  cliPreview: SafeCliWrapperPlan | null;
  otel: OtelTracerSnapshot;
}

export interface BlueprintSpecialistReviewResponse {
  run: SpecialistWorkflowRun;
  priorFailure: { repeated: boolean; lastFailure: ExperimentMemoryRecord | null };
  experiments: ExperimentMemoryStore;
  otel: OtelTracerSnapshot;
}

export interface SafeHandsFreePreview {
  eligibleCount: number;
  heldCount: number;
  hardLockedCount: number;
  freeRamGb: number;
  decisions: SafeHandsFreeEligibilityDecision[];
}

export interface EvolutionHistoryResponse {
  generatedAt: string;
  policy: AutonomyPolicyEnforcement;
  governanceRules: GovernanceRuleItem[];
  safeHandsFree: SafeHandsFreeConfig;
  safeHandsFreePreview: SafeHandsFreePreview;
  megaCoverage: MegaOmniSweepCoverage;
  events: EvolutionHistoryEvent[];
  totals: {
    totalEvents: number;
    autonomousCount: number;
    awaitingHumanApprovalCount: number;
    humanApprovedCount: number;
    rolledBackCount: number;
  };
}

export interface SafeHandsFreeUpdateResponse {
  config: SafeHandsFreeConfig;
  history: EvolutionHistoryResponse;
  message: string;
}

export interface SafeHandsFreeRunResponse {
  applied: Array<{ proposalId: string; targetName: string; receiptId: string; checksPassed: string[] }>;
  rolledBack: Array<{ proposalId: string; targetName: string; receiptId: string; reason: string }>;
  held: SafeHandsFreeEligibilityDecision[];
  config: SafeHandsFreeConfig;
  history: EvolutionHistoryResponse;
  message: string;
}

export interface MegaOmniSweepResponse {
  queuedJobsCount: number;
  event: EvolutionHistoryEvent;
  autopilot: AutopilotState;
  history: EvolutionHistoryResponse;
  message: string;
}

export interface IntelligenceUpgradeOverviewResponse {
  generatedAt: string;
  vault: ResearchVaultStore;
  statusCounts: Record<string, number>;
  competitiveMatrix: readonly CompetitiveTargetRecord[];
  referenceLibrary: readonly ReferenceLibraryItem[];
  evolutionStages: readonly string[];
  knowledgeGraph: TypedCapabilityGraphReport;
  auditStore: TamperEvidentAuditStore;
  auditVerification: AuditChainVerificationResult;
  safeIntakeReadiness: SafeIntakeToolReadiness[];
  hardwareTelemetry: AdaptiveHardwareTelemetrySnapshot;
  hardwareDecisions: AdaptiveResourceDecisionResult[];
  evolutionStore: ControlledEvolutionStore;
  definitionOfDone: DefinitionOfDoneCheck[];
  platformSummary: {
    currentPlatform: string;
    activeProfile: string;
  };
}

export interface IntelligenceUpgradeAuditVerifyResponse {
  verification: AuditChainVerificationResult;
  drillResult: AuditChainVerificationResult | null;
  policyProbe: ParameterPolicyDecision;
  checkedAt: string;
}

export interface AccelerationOverviewResponse {
  generatedAt: string;
  virtualMcp: {
    metaTools: ReadonlyArray<{
      name: string;
      description: string;
      inputSchema: Record<string, unknown>;
    }>;
    pool: VirtualMcpPoolSnapshot;
  };
  contextSandbox: ContextSandboxStats;
  academicResearch: {
    politePoolEnabled: boolean;
    allowlistedHosts: string[];
    enrichments: AcademicCitationEnrichment[];
  };
  frozenProfiler: {
    spec: {
      evaluatorVersion: string;
      allowedMutationBoundary: readonly string[];
      containerConstraints: {
        networkMode: 'none';
        memoryLimitMb: number;
        cpuQuota: number;
        pidsLimit: number;
        readOnlyRootFs: boolean;
        timeoutSec: number;
      };
      laptopSlotThresholds: {
        fitsSlotMaxRssMb: number;
        tightStageMaxRssMb: number;
        maxColdStartMs: number;
      };
    };
    evaluatorSha256: string;
    profiles: CloudRamProfileRecord[];
  };
  crystallizer: {
    totalSkills: number;
    totalTokensSavedPerCycle: number;
    skills: CrystallizedSkillRecord[];
  };
}

export interface FrontierOverviewResponse {
  generatedAt: string;
  firewall: {
    schemaPins: SchemaPinRecord[];
    lastToolScan: ToolMetadataScanReport | null;
    lastRugPullCheck: SchemaPinVerification | null;
    packageAudits: PackageAuditResult[];
  };
  experience: {
    state: ExperienceMemoryState;
    chainVerification: {
      valid: boolean;
      checkedCount: number;
      brokenAtId: string | null;
      reason: string;
    };
  };
  tokenFolder: {
    lastFold: TokenFoldResult | null;
    cachedBlockRefs: number;
  };
  hardwarePrefix: {
    prefixLock: {
      prefixSha256: string;
      byteLength: number;
      toolOrder: string[];
      deterministic: true;
    };
    mx130Audit: Mx130InferenceAuditResult;
    windowsLruPlan: {
      pid: number;
      platform: string;
      closeStdinFirst: true;
      gracefulMs: number;
      command: string[];
      signal: string;
    };
  };
  funnel: {
    lastRun: SuccessiveHalvingResult | null;
  };
  forensicGate: {
    recentDecisions: ForensicBlastDecision[];
  };
}





