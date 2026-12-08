export type Verdict =
  | 'ALREADY_LIVE'
  | 'REPLACE_CANDIDATE'
  | 'AUTO_GRAFT'
  | 'STAGE_ON_DEMAND'
  | 'SKIP_OVERLAP'
  | 'REJECT_HW_OR_RISK';

export type FreshnessLabel =
  | 'newly released'
  | 'recently updated'
  | 'newly trending'
  | 'older but newly relevant'
  | 'evergreen/established'
  | 'mature/stable'
  | 'legacy/abandoned';

export type ActionLabel =
  | 'Integrate soon'
  | 'Prototype/test'
  | 'Study'
  | 'Watch'
  | 'Skip/high risk';

export type VideoAccessLevel =
  | 'Watched/visually inspected'
  | 'Captions/transcript available'
  | 'Description only'
  | 'Metadata only';

export type VideoMatchStatus =
  | 'Verified link'
  | 'Likely match'
  | 'Mentioned - not verified'
  | 'No repository link found';

export type SourceStream =
  | 'GitHub Fresh'
  | 'GitHub Evergreen'
  | 'Official Docs'
  | 'Developer Communities'
  | 'Papers / Models / Datasets'
  | 'Visual / Design Systems'
  | 'YouTube Long-Form'
  | 'YouTube Shorts';

export interface RubricScores {
  agent_relevance: number;
  capability_impact: number;
  integration_feasibility: number;
  reliability_maintenance: number;
  documentation_examples: number;
  security_privacy: number;
  license_cost_fit: number;
}

export interface GraftSpec {
  kind: 'cli_wrapper' | 'github_skill' | 'remote_mcp' | 'ollama_dir';
  slug?: string;
  skill_md?: string;
  repo_url?: string;
  subpath?: string;
  commit_sha?: string;
  mcp_name?: string;
  path?: string;
  server_entry?: {
    serverUrl: string;
    headers?: Record<string, string>;
  };
  extra_files?: string[];
}

export interface VideoSourceMeta {
  stream: 'YouTube Long-Form' | 'YouTube Shorts';
  title: string;
  creator: string;
  upload_date: string;
  video_url: string;
  access_level: VideoAccessLevel;
  match_status: VideoMatchStatus;
  takeaway: string;
}

export interface ProjectEntry {
  canonical_id: string;
  name: string;
  url: string;
  category: string;
  branch: string;
  integration_type: string;
  ram_footprint_mb: number;
  ram_min_gb?: number;
  age_label?: FreshnessLabel | string;
  integration_path?: string;
  license: string;
  total_score: number;
  scores?: RubricScores;
  action?: ActionLabel | string;
  notes?: string;
  source_stream?: SourceStream | string;
  video_source?: VideoSourceMeta;
  first_discovered?: string;
  last_verified?: string;
  evidence_confidence?: 'High' | 'Medium' | 'Low';
  github_stars?: number;
  github_stars_date?: string;
  github_pushed_at?: string;
  github_created_at?: string;
  pinned_commit_sha?: string;
  openssf_score?: number;
  security_flags?: string[];
  plugin_id?: string;
  skill_slug?: string;
  mcp_name?: string;
  live_port?: number;
  local_path?: string;
  require_live_path?: boolean;
  status_live?: boolean;
  overlaps_plugin?: string;
  overlaps_tool?: string;
  replaces_id?: string;
  replaces_name?: string;
  replaces_score?: number;
  replaces_ram_mb?: number;
  saas_only?: boolean;
  risk_flag?: boolean;
  risk_reason?: string;
  human_approved_diff?: boolean;
  quarantine_verified?: boolean;
  graft?: GraftSpec | null;
}

export interface CatalogueFile {
  schema_version: number;
  updated_at: string;
  projects: Record<string, ProjectEntry>;
}

export interface WatchlistTriggerRule {
  kind: 'max_ram_gb' | 'remote_mcp_available';
  thresholdGb?: number;
  promotedAt?: string;
  promotedToId?: string;
}

export interface WatchlistItem {
  canonical_id: string;
  name: string;
  url: string;
  status: 'mentioned-not-verified' | 'watch' | 'verified' | 'archived' | 'promoted' | string;
  reason: string;
  source_stream?: string;
  access_level?: VideoAccessLevel | string;
  first_seen?: string;
  last_checked?: string;
  trigger?: WatchlistTriggerRule;
}

export interface WatchlistFile {
  schema_version: number;
  updated_at: string;
  items: Record<string, WatchlistItem>;
}

export interface CapabilityEnv {
  total_ram_gb: number;
  free_ram_gb: number;
  vram_gb: number;
  disk_e_free_gb: number;
  installed_plugins: Set<string>;
  installed_skills: Set<string>;
  active_mcps: Set<string>;
  disabled_mcps: Set<string>;
  live_ports: Set<number>;
  existing_paths?: Set<string>;
}

export interface TreeNode {
  canonical_id: string;
  name: string;
  url: string;
  branch: string;
  integration_type: string;
  ram_footprint_mb: number;
  total_score: number;
  license: string;
  verdict: Verdict;
  verdict_reason: string;
  action_hint: string;
  graft: GraftSpec | null;
  api_key_policy?: 'zero_key' | 'necessary_key' | 'unnecessary_key';
  api_key_reason?: string;
  api_key_env?: string;
  zero_key_alternative?: string;
  replaces_id?: string;
  replaces_name?: string;
  replaces_score?: number;
  replaces_ram_mb?: number;
}

export interface TreeFile {
  schema_version: number;
  updated_at: string;
  env: {
    total_ram_gb: number;
    free_ram_gb: number;
    vram_gb: number;
    disk_e_free_gb: number;
    active_mcps_count: number;
    installed_plugins_count: number;
    installed_skills_count: number;
  };
  counts: Record<Verdict, number>;
  nodes: TreeNode[];
}

export interface McpProbeMetadata {
  protocol_version: string;
  ttl_ms?: number;
  cache_scope?: string;
  audited_at: string;
  lock_status: 'verified' | 'drift_locked' | 'probe_unverified';
  drifted_tools?: string[];
  probe_note?: string;
}

export interface GraftReceipt {
  receipt_id: string;
  timestamp: string;
  receipt_path: string;
  canonical_id: string;
  action: string;
  source_url: string;
  installed_paths: string[];
  backups: Record<string, string>;
  checks_passed: string[];
  status: 'grafted' | 'applied' | 'rolled_back' | 'drift_locked' | string;
  rolled_back_at?: string;
  profile?: string;
  active?: string[];
  stdio_count?: number;
  pinned_commit_sha?: string;
  tools_sha256?: string;
  tool_hashes?: Record<string, string>;
  mcp_probe?: McpProbeMetadata;
  replaced_id?: string;
}

export interface ReportSummary {
  filename: string;
  date: string;
  sizeBytes: number;
}

export interface McpServerConfig {
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  serverUrl?: string;
  type: 'stdio' | 'remote';
  ramEstimateMb: number;
  lastUsedAt?: string;
  hibernatedAt?: string;
  lockStatus?: 'verified' | 'drift_locked' | 'probe_unverified';
  lockedTools?: string[];
  ttlMs?: number;
  cacheScope?: string;
}

export interface WorkspaceRuntimeState {
  planGate: {
    active: boolean;
    approved: boolean;
    plan_file: string;
  };
  clipToken?: string;
  activeProfile: string;
  mcpServers: Record<string, McpServerConfig>;
  mcpServersDisabled: Record<string, McpServerConfig>;
  graftedSkills: string[];
  approvedIds: string[];
}

export interface ClippedBatch {
  pageUrl: string;
  pageTitle: string;
  clippedAt: string;
  receivedCount: number;
  extractedRepos: Array<{ owner: string; repo: string; url: string }>;
  extractedLeads: Array<{ kind: string; label: string; url: string; installCommand?: string }>;
  skippedDuplicates: string[];
}

export interface SecretsAuditResult {
  secretsClean: boolean;
  flaggedPaths: string[];
}

export type SweepStageName =
  | 'github_fresh'
  | 'github_evergreen'
  | 'awesome_lists'
  | 'web_news'
  | 'youtube'
  | 'auto_graft';

export interface PipelineCheckpoint {
  sweep_id: string;
  runId?: string;
  category: string;
  query: string;
  started_at: string;
  updated_at: string;
  status: 'in_progress' | 'completed' | 'paused';
  completed_stages: SweepStageName[];
  pending_stages?: SweepStageName[];
  next_stage: SweepStageName | null;
  paused_reason?: string;
  lastError?: string;
  collectedIds?: string[];
  partial_counts: {
    github_repos: number;
    web_items: number;
    ai_models: number;
    youtube_videos: number;
    saved_entries: number;
    grafted: number;
  };
}

export interface SweepDigest {
  capturedAt: string;
  previousCapturedAt: string | null;
  newlyGrafted: Array<{ id: string; name: string; action: string }>;
  newlyStaged: Array<{ id: string; name: string; score: number }>;
  driftWarnings: Array<{ server: string; status: string; tools: string[] }>;
  watchlistPromotions: Array<{ id: string; name: string; reason: string }>;
}

export type TaskComplexity = 'mechanical' | 'standard' | 'deep';

export interface ShadowMcpAudit {
  checkedAt: string;
  hostConfigPath: string;
  hostConfigFound: boolean;
  unregisteredServers: Array<{ name: string; source: 'host_config' | 'plugin'; transport: string }>;
  syncedServersCount: number;
}

export interface CoverageCell {
  branch: string;
  liveCount: number;
  autoGraftCount: number;
  stagedCount: number;
  totalCount: number;
  blindSpot: boolean;
  suggestedSweepQuery: string;
}

export interface MacroRecipeStep {
  capabilityId: string;
  label: string;
  kind: 'skill' | 'remote_mcp' | 'stdio_mcp' | 'router';
  requiresHumanGate?: boolean;
}

export interface MacroRecipe {
  id: string;
  title: string;
  description: string;
  createdAt: string;
  lastRunAt?: string;
  steps: MacroRecipeStep[];
}

export interface A2aAgentCardSummary {
  name: string;
  description: string;
  url: string;
  protocolVersion: string;
  skillsCount: number;
  signatureValid: boolean;
  signatureMethod: 'jws_jcs' | 'unsigned' | 'invalid';
  note: string;
}


