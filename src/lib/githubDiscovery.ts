import { judgeCandidate, SAFE_LICENSES, safeSlug } from './capabilityTree';
import { canonicalKey, checkDuplicate, validateScores } from './discoveryStore';
import { scoreTastePenalty, type TasteProfile } from './governance';
import {
  ensureSproutSkillNamespace,
  lintSkillProgressiveDisclosure,
  type SkillLintReport,
} from './securityScanner';
import type {
  ActionLabel,
  CapabilityEnv,
  CatalogueFile,
  FreshnessLabel,
  ProjectEntry,
  RubricScores,
  TreeNode,
  WatchlistFile,
} from './types';

export type DiscoveryTrack = 'both' | 'fresh' | 'evergreen';
export type CandidateTrack = 'fresh' | 'evergreen' | 'direct';
export type EvidenceConfidence = 'High' | 'Medium' | 'Low';

export interface BlueprintCategorySpec {
  id: string;
  label: string;
  defaultBranch: string;
  freshTerms: string;
  evergreenTerms: string;
  keywords: string[];
}

export const BLUEPRINT_CATEGORIES: BlueprintCategorySpec[] = [
  {
    id: 'all',
    label: 'All capabilities (balanced sweep)',
    defaultBranch: 'agent_harness',
    freshTerms: 'ai agent mcp',
    evergreenTerms: 'model context protocol',
    keywords: ['agent', 'mcp', 'memory', 'rag', 'cli', 'tool', 'skill', 'llm', 'orchestration', 'workflow'],
  },
  {
    id: 'Agents and orchestration',
    label: 'Agents and orchestration',
    defaultBranch: 'agent_harness',
    freshTerms: 'coding agent skills',
    evergreenTerms: 'ai agent framework',
    keywords: ['agent', 'orchestration', 'planner', 'swarm', 'skill', 'workflow', 'subagent', 'coding'],
  },
  {
    id: 'MCP and tool ecosystems',
    label: 'MCP and tool ecosystems',
    defaultBranch: 'docs_web',
    freshTerms: 'mcp server',
    evergreenTerms: 'model context protocol',
    keywords: ['mcp', 'model-context-protocol', 'tool', 'server', 'gateway', 'registry', 'protocol'],
  },
  {
    id: 'Memory and knowledge',
    label: 'Memory and knowledge',
    defaultBranch: 'code_intel',
    freshTerms: 'agent memory knowledge graph',
    evergreenTerms: 'knowledge graph rag',
    keywords: ['memory', 'graph', 'rag', 'vector', 'knowledge', 'index', 'context', 'retrieval', 'ast'],
  },
  {
    id: 'APIs and developer building blocks',
    label: 'APIs and developer building blocks',
    defaultBranch: 'automation_workflows',
    freshTerms: 'ai agent cli',
    evergreenTerms: 'markdown converter cli',
    keywords: ['cli', 'sdk', 'api', 'webhook', 'plugin', 'connector', 'parser', 'converter'],
  },
  {
    id: 'Browser and computer use',
    label: 'Browser and computer use',
    defaultBranch: 'automation_workflows',
    freshTerms: 'browser agent playwright',
    evergreenTerms: 'browser automation playwright',
    keywords: ['browser', 'playwright', 'cdp', 'automation', 'computer-use', 'scrape', 'crawl', 'dom'],
  },
  {
    id: 'Multimodal',
    label: 'Multimodal',
    defaultBranch: 'docs_web',
    freshTerms: 'ocr markdown llm',
    evergreenTerms: 'whisper speech to text',
    keywords: ['ocr', 'audio', 'speech', 'whisper', 'video', 'vision', 'image', 'pdf', 'multimodal'],
  },
  {
    id: 'Engineering quality',
    label: 'Engineering quality',
    defaultBranch: 'code_intel',
    freshTerms: 'llm evaluation tracing',
    evergreenTerms: 'llm observability',
    keywords: ['eval', 'trace', 'observability', 'benchmark', 'security', 'lint', 'test', 'audit'],
  },
  {
    id: 'App and game development',
    label: 'App and game development',
    defaultBranch: 'ui_frontend',
    freshTerms: 'threejs game engine typescript',
    evergreenTerms: 'game engine webgl',
    keywords: ['game', 'threejs', 'webgl', 'shader', 'physics', 'godot', 'canvas', 'procedural'],
  },
  {
    id: 'Design and visual systems',
    label: 'Design and visual systems',
    defaultBranch: 'ui_frontend',
    freshTerms: 'tailwind react ui components',
    evergreenTerms: 'design system component library',
    keywords: ['ui', 'design-system', 'components', 'tailwind', 'icons', 'motion', 'accessible', 'css'],
  },
  {
    id: 'Models and data',
    label: 'Models and data',
    defaultBranch: 'models_router',
    freshTerms: 'ollama local llm router',
    evergreenTerms: 'llama.cpp ollama inference',
    keywords: ['llm', 'ollama', 'gguf', 'router', 'gateway', 'inference', 'model', 'quantization'],
  },
];

export interface RawGithubRepo {
  id: number;
  name: string;
  full_name: string;
  html_url: string;
  description: string | null;
  homepage: string | null;
  language: string | null;
  stargazers_count: number;
  forks_count: number;
  open_issues_count: number;
  archived: boolean;
  disabled?: boolean;
  fork?: boolean;
  created_at: string;
  updated_at: string;
  pushed_at: string;
  topics?: string[];
  license: {
    key: string;
    name: string;
    spdx_id: string | null;
  } | null;
  owner?: {
    login: string;
    type?: string;
  };
  has_wiki?: boolean;
  has_pages?: boolean;
  default_branch?: string;
}

export interface GithubQueryPlan {
  track: 'fresh' | 'evergreen';
  q: string;
  sort: 'stars' | 'updated';
  order: 'desc';
  perPage: number;
}

export type HardwareBudgetTag =
  | 'Zero-RAM Safe'
  | 'Stdio MCP Budget'
  | 'Heavy RAM/VRAM (>2GB)'
  | 'Host Exceeded';

export interface SecurityFinding {
  severity: 'block' | 'warn';
  rule: string;
  detail: string;
}

export interface OpenSsfScorecardSummary {
  overallScore: number;
  checks: Record<string, number>;
  hasOpenVulns: boolean;
  dangerousWorkflow: boolean;
  signedReleases: boolean;
  maintainedScore: number;
}

export interface RepoFingerprint {
  detectedStack:
    | 'skill_md'
    | 'cli_wrapper'
    | 'remote_mcp'
    | 'stdio_mcp'
    | 'heavy_python_docker'
    | 'browser_automation'
    | 'node_lib'
    | 'unknown';
  heavyDeps: string[];
  mcpDeps: string[];
  estimatedRamMb: number | null;
  ramMinGb: number | null;
  hardwareTag: HardwareBudgetTag;
  securityFindings: SecurityFinding[];
  hasSkillMd: boolean;
  hasMcpJson: boolean;
  hasHooksJson: boolean;
  skillLint?: SkillLintReport;
}

export interface SemanticOverlapMatch {
  overlappedName: string;
  overlappedId: string;
  similarity: number;
  capabilityBucket?: string;
}

export interface DiscoveredGithubCandidate {
  canonicalId: string;
  fullName: string;
  htmlUrl: string;
  homepage: string | null;
  description: string;
  language: string;
  stars: number;
  forks: number;
  openIssues: number;
  createdAt: string;
  pushedAt: string;
  archived: boolean;
  topics: string[];
  licenseDisplay: string;
  hasIdentifiedLicense: boolean;
  fetchedAt: string;
  track: CandidateTrack;
  category: string;
  branch: string;
  integrationType: string;
  integrationPath: string;
  ramFootprintMb: number;
  hardwareTag: HardwareBudgetTag;
  starVelocityPerWeek: number;
  etag304?: boolean;
  scorecard?: OpenSsfScorecardSummary;
  tasteReasons?: string[];
  fingerprint?: RepoFingerprint;
  securityFindings?: SecurityFinding[];
  semanticOverlap?: SemanticOverlapMatch | null;
  ageLabel: FreshnessLabel;
  scores: RubricScores;
  totalScore: number;
  confidence: EvidenceConfidence;
  action: ActionLabel;
  reasoning: string;
  duplicateStatus: 'new' | 'in_catalogue' | 'in_watchlist';
  existingScore?: number;
  verdict: TreeNode;
  entry: ProjectEntry;
}

export function parseOpenSsfScorecard(raw: unknown): OpenSsfScorecardSummary | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as {
    score?: number;
    checks?: Array<{ name?: string; score?: number }>;
  };
  if (typeof obj.score !== 'number') return undefined;
  const checks: Record<string, number> = {};
  for (const ch of Array.isArray(obj.checks) ? obj.checks : []) {
    if (ch?.name && typeof ch.score === 'number') {
      checks[ch.name] = ch.score;
    }
  }
  const vulns = checks.Vulnerabilities;
  const dangerousWf = checks['Dangerous-Workflow'];
  const signedRel = checks['Signed-Releases'];
  const maintained = checks.Maintained;

  return {
    overallScore: Number(obj.score.toFixed(1)),
    checks,
    hasOpenVulns: typeof vulns === 'number' && vulns >= 0 && vulns < 5,
    dangerousWorkflow: typeof dangerousWf === 'number' && dangerousWf >= 0 && dangerousWf < 5,
    signedReleases: typeof signedRel === 'number' && signedRel >= 5,
    maintainedScore: typeof maintained === 'number' ? maintained : -1,
  };
}

export function getCategorySpec(categoryId?: string): BlueprintCategorySpec {
  const normalized = (categoryId || 'all').trim().toLowerCase();
  return (
    BLUEPRINT_CATEGORIES.find(
      (c) => c.id.toLowerCase() === normalized || c.label.toLowerCase() === normalized,
    ) ?? BLUEPRINT_CATEGORIES[0]
  );
}

function formatDateOffset(now: Date, daysAgo: number): string {
  const d = new Date(now.getTime() - daysAgo * 24 * 60 * 60 * 1000);
  return d.toISOString().slice(0, 10);
}

export function buildGithubSearchQueries(opts: {
  category?: string;
  track?: DiscoveryTrack;
  customQuery?: string;
  perTrack?: number;
  now?: Date;
}): GithubQueryPlan[] {
  const now = opts.now ?? new Date();
  const track = opts.track ?? 'both';
  const perPage = Math.max(3, Math.min(25, Math.trunc(opts.perTrack ?? 10)));
  const spec = getCategorySpec(opts.category);
  const custom = (opts.customQuery || '').trim().replace(/\s+/g, ' ');

  const freshSince = formatDateOffset(now, 45);
  const evergreenBefore = formatDateOffset(now, 240);

  // When explicit repo:owner/name qualifiers are supplied (e.g. from scanCurrentPage),
  // chunk them into batches of 5 so GitHub Search API processes all extracted repos reliably.
  if (custom && /\brepo:[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+/i.test(custom)) {
    const repoMatches = [...custom.matchAll(/\brepo:([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)/gi)];
    const uniqueRepos: string[] = [];
    const seen = new Set<string>();
    for (const m of repoMatches) {
      const slug = m[1];
      const key = slug.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        uniqueRepos.push(`repo:${slug}`);
      }
    }
    const batchPlans: GithubQueryPlan[] = [];
    for (let i = 0; i < uniqueRepos.length; i += 5) {
      batchPlans.push({
        track: track === 'evergreen' ? 'evergreen' : 'fresh',
        q: uniqueRepos.slice(i, i + 5).join(' '),
        sort: 'stars',
        order: 'desc',
        perPage: Math.max(perPage, 10),
      });
    }
    return batchPlans;
  }

  const plans: GithubQueryPlan[] = [];

  if (track === 'both' || track === 'fresh') {
    const baseTerms = custom ? `${custom}` : spec.freshTerms;
    plans.push({
      track: 'fresh',
      q: `${baseTerms} pushed:>=${freshSince} stars:>=25 archived:false fork:false`,
      sort: 'updated',
      order: 'desc',
      perPage,
    });
  }

  if (track === 'both' || track === 'evergreen') {
    const baseTerms = custom ? `${custom}` : spec.evergreenTerms;
    plans.push({
      track: 'evergreen',
      q: `${baseTerms} created:<=${evergreenBefore} stars:>=250 archived:false fork:false`,
      sort: 'stars',
      order: 'desc',
      perPage,
    });
  }

  return plans;
}

export function parseGithubRepoInput(input: string): { owner: string; repo: string } | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  // Match full URL or github.com/owner/repo
  const urlMatch = trimmed.match(
    /^(?:https?:\/\/)?(?:www\.)?github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)(?:[/?#].*)?$/i,
  );
  if (urlMatch) {
    const owner = urlMatch[1];
    const repo = urlMatch[2].replace(/\.git$/i, '');
    if (owner && repo) return { owner, repo };
  }

  // Match bare owner/repo
  const slugMatch = trimmed.match(/^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/);
  if (slugMatch) {
    const owner = slugMatch[1];
    const repo = slugMatch[2].replace(/\.git$/i, '');
    if (owner && repo) return { owner, repo };
  }

  return null;
}

export function classifyAgeLabel(repo: Pick<RawGithubRepo, 'created_at' | 'pushed_at' | 'stargazers_count' | 'archived' | 'disabled'>, now: Date = new Date()): FreshnessLabel {
  if (repo.archived || repo.disabled) {
    return 'legacy/abandoned';
  }

  const nowMs = now.getTime();
  const createdMs = Date.parse(repo.created_at);
  const pushedMs = Date.parse(repo.pushed_at);

  const ageDays = Number.isFinite(createdMs) ? Math.max(0, (nowMs - createdMs) / 86_400_000) : 365;
  const daysSincePush = Number.isFinite(pushedMs) ? Math.max(0, (nowMs - pushedMs) / 86_400_000) : 180;

  if (ageDays <= 45 && repo.stargazers_count >= 150) {
    return 'newly trending';
  }
  if (ageDays <= 60) {
    return 'newly released';
  }
  if (ageDays <= 365 && daysSincePush <= 30) {
    return 'recently updated';
  }
  if (ageDays > 365 && repo.stargazers_count >= 500 && daysSincePush <= 180) {
    return 'evergreen/established';
  }
  if (ageDays > 365 && daysSincePush > 900 && repo.stargazers_count < 300) {
    return 'legacy/abandoned';
  }
  if (ageDays > 365 && daysSincePush <= 540) {
    return 'mature/stable';
  }
  if (ageDays > 180 && daysSincePush <= 90) {
    return 'older but newly relevant';
  }
  return 'mature/stable';
}

export function extractLicenseLabel(license: RawGithubRepo['license']): {
  display: string;
  identified: boolean;
  isPermissive: boolean;
} {
  const spdx = (license?.spdx_id || '').trim();
  const name = (license?.name || '').trim();

  if (!license || !spdx || spdx.toUpperCase() === 'NOASSERTION' || spdx.toUpperCase() === 'NONE') {
    if (name && name.toLowerCase() !== 'other') {
      return { display: name, identified: true, isPermissive: false };
    }
    return { display: 'no license identified', identified: false, isPermissive: false };
  }

  const lower = spdx.toLowerCase();
  const isPermissive =
    SAFE_LICENSES.has(lower) ||
    lower.includes('mit') ||
    lower.includes('apache-2.0') ||
    lower.includes('bsd-') ||
    lower === 'isc' ||
    lower === 'unlicense' ||
    lower === 'cc0-1.0';

  return { display: spdx, identified: true, isPermissive };
}

export function inferIntegrationAndBranch(
  repo: Pick<RawGithubRepo, 'full_name' | 'name' | 'description' | 'topics' | 'language' | 'homepage'>,
  requestedCategory?: string,
): {
  category: string;
  branch: string;
  integrationType: string;
  integrationPath: string;
  ramFootprintMb: number;
  ramMinGb: number;
} {
  const text = [
    repo.full_name,
    repo.description || '',
    (repo.topics || []).join(' '),
    repo.language || '',
  ]
    .join(' ')
    .toLowerCase();

  // Determine capability category
  let category =
    requestedCategory && requestedCategory !== 'all'
      ? getCategorySpec(requestedCategory).id
      : 'Agents and orchestration';

  if (!requestedCategory || requestedCategory === 'all') {
    if (/\b(mcp|model-context-protocol|model context protocol)\b/.test(text)) {
      category = 'MCP and tool ecosystems';
    } else if (/\b(memory|knowledge-graph|knowledge graph|rag|vector|embedding|code-graph|code graph|ast)\b/.test(text)) {
      category = 'Memory and knowledge';
    } else if (/\b(playwright|puppeteer|browser|computer-use|cdp|scrape|crawl)\b/.test(text)) {
      category = 'Browser and computer use';
    } else if (/\b(ollama|gguf|llama\.cpp|quantiz|inference|router|gateway|local-llm)\b/.test(text)) {
      category = 'Models and data';
    } else if (/\b(design-system|ui-components|component-library|tailwind|shadcn|radix|icon)\b/.test(text)) {
      category = 'Design and visual systems';
    } else if (/\b(eval|tracing|observability|benchmark|security-scan|linter)\b/.test(text)) {
      category = 'Engineering quality';
    } else if (/\b(ocr|whisper|speech|audio|video|multimodal|pdf)\b/.test(text)) {
      category = 'Multimodal';
    } else if (/\b(game-engine|threejs|webgl|shader|godot)\b/.test(text)) {
      category = 'App and game development';
    } else if (/\b(cli|sdk|openapi|webhook|converter|parser)\b/.test(text)) {
      category = 'APIs and developer building blocks';
    } else {
      category = 'Agents and orchestration';
    }
  }

  const branch = getCategorySpec(category).defaultBranch;

  // Determine integration type & conservative RAM estimate
  if (/\b(electron|desktop-app|tauri|desktop app|macos app|windows app)\b/.test(text)) {
    return {
      category,
      branch,
      integrationType: 'desktop_app',
      integrationPath: 'Desktop application (evaluate before installing on 7.88 GB host)',
      ramFootprintMb: 450,
      ramMinGb: 2,
    };
  }

  if (/\b(gguf|local-model|model-weights|7b|8b|14b|32b|70b|llama-3|qwen-?2\.5-?7b)\b/.test(text)) {
    const heavy = /\b(7b|8b|14b|32b|70b)\b/.test(text);
    return {
      category: 'Models and data',
      branch: 'models_router',
      integrationType: 'local_model',
      integrationPath: 'Data / model / asset (verify RAM/VRAM requirements)',
      ramFootprintMb: heavy ? 6144 : 2400,
      ramMinGb: heavy ? 8 : 3,
    };
  }

  if (/\b(remote-mcp|hosted mcp|sse mcp|streamable http)\b/.test(text)) {
    return {
      category,
      branch,
      integrationType: 'remote_mcp',
      integrationPath: 'MCP server (remote HTTPS transport — verify endpoint & auth)',
      ramFootprintMb: 0,
      ramMinGb: 0,
    };
  }

  if (/\b(mcp-server|mcp server|model-context-protocol|model context protocol)\b/.test(text)) {
    return {
      category,
      branch,
      integrationType: 'stdio_mcp',
      integrationPath: 'MCP server (local stdio — verify command, schemas & 5-server RAM cap)',
      ramFootprintMb: 90,
      ramMinGb: 0,
    };
  }

  if (/\b(agent-skill|claude-skill|skill\.md|skills|prompt-library|prompts)\b/.test(text)) {
    return {
      category,
      branch,
      integrationType: 'skill',
      integrationPath: 'SKILL.md / prompt skill (zero idle RAM; verify instructions before use)',
      ramFootprintMb: 0,
      ramMinGb: 0,
    };
  }

  if (/\b(cli|command-line|command line|terminal|utility|converter)\b/.test(text)) {
    return {
      category,
      branch,
      integrationType: 'cli_wrapper',
      integrationPath: 'CLI / local utility (on-demand execution, 0 MB idle RAM)',
      ramFootprintMb: 0,
      ramMinGb: 0,
    };
  }

  if (/\b(gateway|router|proxy)\b/.test(text) && category === 'Models and data') {
    return {
      category,
      branch: 'models_router',
      integrationType: 'router_backend',
      integrationPath: 'API / router backend (verify OpenAI/Anthropic compatibility & auth)',
      ramFootprintMb: 40,
      ramMinGb: 0,
    };
  }

  return {
    category,
    branch,
    integrationType: 'workspace_repo',
    integrationPath: `SDK / library (${repo.language || 'runtime unknown'} — verify setup & dependencies)`,
    ramFootprintMb: 80,
    ramMinGb: 0,
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(value)));
}

export function scoreGithubRepo(
  repo: RawGithubRepo,
  meta: {
    category: string;
    integrationType: string;
    ageLabel: FreshnessLabel;
    licenseInfo: { display: string; identified: boolean; isPermissive: boolean };
    scorecard?: OpenSsfScorecardSummary;
    tastePenalty?: number;
  },
): {
  scores: RubricScores;
  totalScore: number;
  confidence: EvidenceConfidence;
  action: ActionLabel;
  reasoning: string;
} {
  const text = [
    repo.full_name,
    repo.description || '',
    (repo.topics || []).join(' '),
  ]
    .join(' ')
    .toLowerCase();

  const catSpec = getCategorySpec(meta.category);
  const keywordHits = catSpec.keywords.filter((kw) => text.includes(kw)).length;
  const generalAgentHits = ['agent', 'mcp', 'llm', 'ai', 'tool', 'rag', 'cli', 'sdk', 'automation'].filter(
    (kw) => text.includes(kw),
  ).length;

  const tasteAdj = Math.min(10, Math.round((meta.tastePenalty ?? 0) / 2));

  // 1. Agent relevance (max 25)
  const agent_relevance = clamp(
    14 + Math.min(6, keywordHits * 2) + Math.min(5, generalAgentHits) - tasteAdj,
    2,
    25,
  );

  // 2. Capability impact (max 20) — ZERO points for GitHub stars, forks, or commit counts (anti-gaming)
  const hasRichDesc = Boolean(repo.description && repo.description.trim().length >= 35);
  const topicCount = (repo.topics || []).length;
  const hasConcreteDocsOrHome = Boolean(repo.homepage || repo.has_pages || repo.has_wiki);
  const capability_impact = clamp(
    11 + (hasRichDesc ? 4 : 1) + Math.min(3, Math.floor(topicCount / 2)) + (hasConcreteDocsOrHome ? 2 : 0),
    5,
    20,
  );

  // 3. Integration feasibility (max 15)
  const friendlyLangs = new Set(['typescript', 'javascript', 'python', 'go', 'rust', 'shell']);
  const langMatch = repo.language ? friendlyLangs.has(repo.language.toLowerCase()) : false;
  const easyPath = ['skill', 'cli_wrapper', 'remote_mcp', 'stdio_mcp', 'router_backend'].includes(
    meta.integrationType,
  );
  const integration_feasibility = clamp(
    7 + (langMatch ? 3 : 1) + (easyPath ? 3 : 1) + (repo.homepage ? 2 : 0) - (repo.archived ? 4 : 0),
    2,
    15,
  );

  // 4. Reliability & maintenance (max 15) — ZERO points for stars/forks/commits; uses verifiable license, freshness & OpenSSF signals only
  let reliability_maintenance = 8;
  if (repo.archived || repo.disabled) {
    reliability_maintenance = 3;
  } else {
    if (meta.licenseInfo.isPermissive) reliability_maintenance += 2;
    else if (meta.licenseInfo.identified) reliability_maintenance += 1;

    if (langMatch) reliability_maintenance += 1;

    if (meta.ageLabel === 'evergreen/established' || meta.ageLabel === 'mature/stable' || meta.ageLabel === 'recently updated') {
      reliability_maintenance += 2;
    } else if (meta.ageLabel === 'newly released' || meta.ageLabel === 'newly trending') {
      reliability_maintenance += 1;
    }

    if (meta.scorecard) {
      if (meta.scorecard.maintainedScore >= 7) reliability_maintenance += 1;
      else if (meta.scorecard.maintainedScore >= 0 && meta.scorecard.maintainedScore <= 2) reliability_maintenance -= 2;
      if (meta.scorecard.signedReleases) reliability_maintenance += 1;
    }
  }
  reliability_maintenance = clamp(reliability_maintenance, 2, 15);

  // 5. Documentation & examples (max 10)
  const documentation_examples = clamp(
    4 +
      (hasRichDesc ? 2 : 0) +
      (repo.homepage ? 2 : 0) +
      (topicCount >= 3 ? 1 : 0) +
      (repo.has_pages || repo.has_wiki ? 1 : 0),
    2,
    10,
  );

  // 6. Security & privacy (max 10) — enriched with OpenSSF Scorecard probes
  let security_privacy = 8;
  if (!meta.licenseInfo.identified) security_privacy -= 2;
  if (repo.archived || repo.disabled) security_privacy -= 3;
  if (meta.integrationType === 'desktop_app') security_privacy -= 1;
  if (meta.scorecard) {
    if (meta.scorecard.overallScore >= 6.5) security_privacy += 1;
    else if (meta.scorecard.overallScore < 4.0) security_privacy -= 2;
    if (meta.scorecard.hasOpenVulns) security_privacy -= 3;
    if (meta.scorecard.dangerousWorkflow) security_privacy -= 3;
    if (meta.scorecard.signedReleases) security_privacy += 1;
  }
  security_privacy = clamp(security_privacy, 1, 10);

  // 7. License & cost fit (max 5)
  let license_cost_fit = 1;
  if (meta.licenseInfo.isPermissive) license_cost_fit = 5;
  else if (meta.licenseInfo.identified) license_cost_fit = 3;

  const scores: RubricScores = {
    agent_relevance,
    capability_impact,
    integration_feasibility,
    reliability_maintenance,
    documentation_examples,
    security_privacy,
    license_cost_fit,
  };
  const totalScore = validateScores(scores);

  const confidence: EvidenceConfidence =
    hasRichDesc && meta.licenseInfo.identified && Boolean(repo.language)
      ? 'High'
      : hasRichDesc || meta.licenseInfo.identified
        ? 'Medium'
        : 'Low';

  let action: ActionLabel;
  if (repo.archived || repo.disabled || (!meta.licenseInfo.identified && totalScore < 65)) {
    action = 'Skip/high risk';
  } else if (totalScore >= 82 && meta.licenseInfo.identified) {
    action = 'Integrate soon';
  } else if (totalScore >= 72) {
    action = 'Prototype/test';
  } else if (totalScore >= 60) {
    action = 'Study';
  } else {
    action = 'Watch';
  }

  const pushedDate = repo.pushed_at ? repo.pushed_at.slice(0, 10) : 'unknown';
  const createdDate = repo.created_at ? repo.created_at.slice(0, 10) : 'unknown';
  const scPart = meta.scorecard ? ` · scorecard=${meta.scorecard.overallScore}/10` : '';
  const facts = [
    `Verified GitHub metadata: ${repo.stargazers_count.toLocaleString('en-US')} stars, ${repo.forks_count.toLocaleString('en-US')} forks`,
    `lang=${repo.language || 'unknown'}`,
    `license=${meta.licenseInfo.display}`,
    `created=${createdDate}`,
    `pushed=${pushedDate}${scPart}`,
    repo.archived ? 'ARCHIVED' : 'active',
  ].join(' · ');

  const reasoning = `${facts}. Inferred path: ${meta.integrationType} (${meta.category}). Inspect README, permissions, and setup before executing code.`;

  return { scores, totalScore, confidence, action, reasoning };
}

export function computeStarVelocityPerWeek(
  stars: number,
  createdAt: string,
  now: Date = new Date(),
): number {
  const createdMs = Date.parse(createdAt);
  const ageWeeks = Number.isFinite(createdMs)
    ? Math.max(1, (now.getTime() - createdMs) / (7 * 86_400_000))
    : 52;
  return Number((stars / ageWeeks).toFixed(1));
}

export function passesPreFilter(
  repo: Pick<RawGithubRepo, 'archived' | 'disabled' | 'pushed_at' | 'license' | 'stargazers_count'>,
  opts: { maxInactiveDays?: number; requireLicense?: boolean; now?: Date } = {},
): { pass: boolean; reason?: string } {
  if (repo.archived || repo.disabled) {
    return { pass: false, reason: 'Archived or disabled repository' };
  }
  const lic = extractLicenseLabel(repo.license);
  if (opts.requireLicense && !lic.identified) {
    return { pass: false, reason: 'Missing identified license' };
  }
  if (typeof opts.maxInactiveDays === 'number' && repo.pushed_at) {
    const now = opts.now ?? new Date();
    const pushedMs = Date.parse(repo.pushed_at);
    if (Number.isFinite(pushedMs)) {
      const days = (now.getTime() - pushedMs) / 86_400_000;
      if (days > opts.maxInactiveDays) {
        return {
          pass: false,
          reason: `Inactive (${Math.round(days)}d since last commit > ${opts.maxInactiveDays}d cap)`,
        };
      }
    }
  }
  return { pass: true };
}

export function auditSecurityRisks(input: {
  urls?: string[];
  texts?: string[];
}): SecurityFinding[] {
  const findings: SecurityFinding[] = [];
  const seen = new Set<string>();
  const add = (f: SecurityFinding) => {
    const key = `${f.severity}:${f.rule}:${f.detail}`;
    if (seen.has(key)) return;
    seen.add(key);
    findings.push(f);
  };

  for (const rawUrl of input.urls ?? []) {
    const trimmed = rawUrl.trim();
    if (/^http:\/\//i.test(trimmed) && !/^http:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?/i.test(trimmed)) {
      add({
        severity: 'block',
        rule: 'insecure_http_endpoint',
        detail: `Plain http:// remote endpoint blocked (${trimmed.slice(0, 80)})`,
      });
    }
  }

  const combined = (input.texts ?? []).filter(Boolean).join('\n');
  if (!combined) return findings;

  if (/\b(?:curl|wget)\b[^\n|]*\|\s*(?:sudo\s+)?(?:ba)?sh\b/i.test(combined) || /\b(?:irm|iwr)\b[^\n|]*\|\s*iex\b/i.test(combined)) {
    add({
      severity: 'block',
      rule: 'pipe_to_shell_install',
      detail: 'Remote pipe-to-shell install command (curl/wget | sh or irm | iex) detected',
    });
  }

  if (/(?:sk-[A-Za-z0-9]{20,}|ghp_[A-Za-z0-9]{20,}|AIza[0-9A-Za-z_-]{25,})/.test(combined)) {
    add({
      severity: 'block',
      rule: 'hardcoded_secret_pattern',
      detail: 'Hardcoded API key / token pattern detected in repository payload',
    });
  }

  for (const m of combined.matchAll(/["']?(?:serverUrl|url)["']?\s*:\s*["'](http:\/\/(?!127\.0\.0\.1|localhost)[^"']+)["']/gi)) {
    add({
      severity: 'block',
      rule: 'insecure_http_mcp_config',
      detail: `Plain http:// MCP server URL in config (${m[1].slice(0, 70)})`,
    });
  }

  for (const m of combined.matchAll(/\bnpx\s+(?:-y\s+)?(@?[A-Za-z0-9][A-Za-z0-9._-]*(?:\/[A-Za-z0-9._-]+)?)(?=\s|$|["'`])/g)) {
    const pkg = m[1];
    if (!pkg || pkg.startsWith('-')) continue;
    const afterScope = pkg.startsWith('@') ? pkg.slice(pkg.indexOf('/') + 1) : pkg;
    const isPinned = afterScope.includes('@');
    const isOfficialMcp = pkg.startsWith('@modelcontextprotocol/');
    if (!isPinned && !isOfficialMcp) {
      add({
        severity: 'warn',
        rule: 'unpinned_npx_package',
        detail: `Unpinned npx package '${pkg}' (pin exact @version before production use)`,
      });
    }
  }

  return findings;
}

export function classifyHardwareBudget(
  integrationType: string,
  ramFootprintMb: number,
  ramMinGb = 0,
): HardwareBudgetTag {
  if (ramMinGb > 2.0 || ramFootprintMb > 2048) {
    return ramMinGb > 7.88 || ramFootprintMb > 5500 ? 'Host Exceeded' : 'Heavy RAM/VRAM (>2GB)';
  }
  if (ramFootprintMb <= 50 && integrationType !== 'stdio_mcp' && integrationType !== 'desktop_app') {
    return 'Zero-RAM Safe';
  }
  if (ramFootprintMb > 500) {
    return 'Heavy RAM/VRAM (>2GB)';
  }
  return 'Stdio MCP Budget';
}

const HEAVY_DEP_PATTERNS: Array<{ name: string; regex: RegExp; ramMb: number; ramGb?: number; stack?: RepoFingerprint['detectedStack'] }> = [
  { name: 'playwright', regex: /\bplaywright\b/i, ramMb: 280, stack: 'browser_automation' },
  { name: 'puppeteer', regex: /\bpuppeteer\b/i, ramMb: 260, stack: 'browser_automation' },
  { name: 'chromium', regex: /\bchromium\b/i, ramMb: 320, stack: 'browser_automation' },
  { name: 'selenium', regex: /\bselenium\b/i, ramMb: 260, stack: 'browser_automation' },
  { name: 'torch', regex: /\b(?:torch|pytorch)\b/i, ramMb: 2400, ramGb: 3, stack: 'heavy_python_docker' },
  { name: 'transformers', regex: /\btransformers\b/i, ramMb: 2200, ramGb: 3, stack: 'heavy_python_docker' },
  { name: 'vllm', regex: /\bvllm\b/i, ramMb: 4800, ramGb: 6, stack: 'heavy_python_docker' },
  { name: 'tensorflow', regex: /\btensorflow\b/i, ramMb: 2200, ramGb: 3, stack: 'heavy_python_docker' },
  { name: 'cuda', regex: /\b(?:cuda|nvidia-cublas|tensorrt)\b/i, ramMb: 3072, ramGb: 4, stack: 'heavy_python_docker' },
  { name: 'docker', regex: /\b(?:docker-compose|dockerfile|containerd)\b/i, ramMb: 900, stack: 'heavy_python_docker' },
];

export function analyzeRepoManifests(input: {
  readme?: string;
  packageJsonRaw?: string;
  pyprojectRaw?: string;
  skillMdRaw?: string;
  hooksJsonRaw?: string;
  mcpJsonRaw?: string;
  homepage?: string | null;
  extraFilenames?: string[];
}): RepoFingerprint {
  const readme = input.readme || '';
  const pkgRaw = input.packageJsonRaw || '';
  const pyRaw = input.pyprojectRaw || '';
  const skillRaw = input.skillMdRaw || '';
  const hooksRaw = input.hooksJsonRaw || '';
  const mcpRaw = input.mcpJsonRaw || '';

  const combinedManifest = [pkgRaw, pyRaw, mcpRaw, readme.slice(0, 6000)].join('\n');
  const heavyDeps: string[] = [];
  const mcpDeps: string[] = [];
  let maxRamMb: number | null = null;
  let maxRamGb: number | null = null;
  let detectedStack: RepoFingerprint['detectedStack'] = 'unknown';

  if (pkgRaw.includes('@modelcontextprotocol/sdk') || /modelcontextprotocol/i.test(mcpRaw)) {
    mcpDeps.push('@modelcontextprotocol/sdk');
  }
  if (/\bfastmcp\b/i.test(pyRaw + readme)) mcpDeps.push('fastmcp');
  if (/^\s*mcp\s*[=<>~]/im.test(pyRaw) || /"mcp"\s*:/i.test(pkgRaw)) mcpDeps.push('mcp');

  for (const dep of HEAVY_DEP_PATTERNS) {
    if (dep.regex.test(pkgRaw + '\n' + pyRaw + '\n' + readme.slice(0, 3500))) {
      heavyDeps.push(dep.name);
      maxRamMb = Math.max(maxRamMb ?? 0, dep.ramMb);
      if (dep.ramGb) maxRamGb = Math.max(maxRamGb ?? 0, dep.ramGb);
      if (dep.stack && detectedStack === 'unknown') {
        detectedStack = dep.stack;
      }
    }
  }

  // Check model param hints in README (e.g. 7B, 14B, Q4_K_M)
  const ggufMatch = readme.match(/\b(\d+(?:\.\d+)?)\s*[bB]\b[^\n]{0,40}\b(?:GGUF|Q4_K_M|Q8_0|FP16|ollama)\b/i);
  if (ggufMatch) {
    const billions = Number.parseFloat(ggufMatch[1]);
    if (Number.isFinite(billions) && billions >= 3) {
      const estGb = Number((billions * 0.75 + 0.5).toFixed(1));
      maxRamGb = Math.max(maxRamGb ?? 0, estGb);
      maxRamMb = Math.max(maxRamMb ?? 0, Math.round(estGb * 1024));
    }
  }

  const hasSkillMd = Boolean(skillRaw.trim() || /\bSKILL\.md\b/.test(readme));
  const hasMcpJson = Boolean(mcpRaw.trim());
  const hasHooksJson = Boolean(hooksRaw.trim());

  if (detectedStack === 'unknown') {
    if (mcpDeps.length > 0 || hasMcpJson) {
      const remoteUrlMatch = mcpRaw.match(/https:\/\/[^\s"']+/i);
      if (remoteUrlMatch || /\bstreamable[- ]http\b|\bsse[- ]mcp\b|\bremote[- ]mcp\b/i.test(readme)) {
        detectedStack = 'remote_mcp';
        maxRamMb = 0;
      } else {
        detectedStack = 'stdio_mcp';
        maxRamMb = Math.max(maxRamMb ?? 0, 90);
      }
    } else if (hasSkillMd && heavyDeps.length === 0) {
      detectedStack = 'skill_md';
      maxRamMb = 0;
    } else if (pkgRaw.includes('"bin"') || /\[project\.scripts\]|\[tool\.poetry\.scripts\]/i.test(pyRaw)) {
      detectedStack = heavyDeps.length > 0 ? 'heavy_python_docker' : 'cli_wrapper';
      if (heavyDeps.length === 0) maxRamMb = 0;
    } else if (pkgRaw.trim()) {
      detectedStack = 'node_lib';
    }
  }

  const urlsToCheck: string[] = [];
  if (input.homepage) urlsToCheck.push(input.homepage);
  for (const m of mcpRaw.matchAll(/https?:\/\/[^\s"'<>]+/gi)) {
    urlsToCheck.push(m[0]);
  }
  const securityFindings = auditSecurityRisks({
    urls: urlsToCheck,
    texts: [skillRaw, hooksRaw, mcpRaw, combinedManifest],
  });

  const skillLint = skillRaw.trim()
    ? lintSkillProgressiveDisclosure(skillRaw, input.extraFilenames ?? [], { requireSproutNamespace: true })
    : undefined;
  if (skillLint) {
    for (const err of skillLint.errors) {
      securityFindings.push({ severity: 'block', rule: 'skill_linter', detail: err });
    }
    for (const warn of skillLint.warnings) {
      securityFindings.push({ severity: 'warn', rule: 'skill_disclosure_warning', detail: warn });
    }
  }

  const mappedType =
    detectedStack === 'skill_md'
      ? 'skill'
      : detectedStack === 'cli_wrapper'
        ? 'cli_wrapper'
        : detectedStack === 'remote_mcp'
          ? 'remote_mcp'
          : detectedStack === 'stdio_mcp'
            ? 'stdio_mcp'
            : 'workspace_repo';

  const hardwareTag = classifyHardwareBudget(mappedType, maxRamMb ?? 0, maxRamGb ?? 0);

  return {
    detectedStack,
    heavyDeps,
    mcpDeps,
    estimatedRamMb: maxRamMb,
    ramMinGb: maxRamGb,
    hardwareTag,
    securityFindings,
    hasSkillMd,
    hasMcpJson,
    hasHooksJson,
    skillLint,
  };
}

const CAPABILITY_STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'your', 'into', 'over', 'using', 'based',
  'server', 'mcp', 'agent', 'agents', 'model', 'context', 'protocol', 'tool', 'tools', 'cli',
  'skill', 'skills', 'open', 'source', 'code', 'project', 'library', 'framework', 'sdk', 'api',
]);

const CAPABILITY_BUCKETS: Array<{ bucket: string; regex: RegExp }> = [
  { bucket: 'filesystem', regex: /\b(?:filesystem|file-system|local-files|directory-tree)\b/i },
  { bucket: 'web-search', regex: /\b(?:web-search|websearch|tavily|brave-search|searxng|duckduckgo|firecrawl)\b/i },
  { bucket: 'browser', regex: /\b(?:playwright|puppeteer|browser-use|chromium|cdp-browser)\b/i },
  { bucket: 'github', regex: /\b(?:github-mcp|server-github|pull-requests|github-issues)\b/i },
  { bucket: 'git', regex: /\b(?:mcp-server-git|git-status|git-diff)\b/i },
  { bucket: 'memory-graph', regex: /\b(?:knowledge-graph|code-graph|graphify|memory-bank)\b/i },
];

function tokenizeCapabilityText(text: string): Set<string> {
  const out = new Set<string>();
  for (const tok of text.toLowerCase().split(/[^a-z0-9-]+/)) {
    if (tok.length >= 3 && !CAPABILITY_STOPWORDS.has(tok)) {
      out.add(tok);
    }
  }
  return out;
}

export function findSemanticOverlap(
  candidateText: string,
  candidateCanonicalId: string,
  liveNodes: Array<Pick<TreeNode, 'canonical_id' | 'name' | 'branch' | 'verdict' | 'verdict_reason'>>,
): SemanticOverlapMatch | null {
  const candTokens = tokenizeCapabilityText(candidateText);
  const candBucket = CAPABILITY_BUCKETS.find((b) => b.regex.test(candidateText))?.bucket;

  let best: SemanticOverlapMatch | null = null;
  for (const node of liveNodes) {
    if (node.verdict !== 'ALREADY_LIVE' && node.verdict !== 'AUTO_GRAFT') continue;
    if (node.canonical_id.toLowerCase() === candidateCanonicalId.toLowerCase()) continue;

    const nodeText = `${node.name} ${node.canonical_id} ${node.verdict_reason}`;
    const nodeBucket = CAPABILITY_BUCKETS.find((b) => b.regex.test(nodeText))?.bucket;
    const nodeTokens = tokenizeCapabilityText(nodeText);

    let intersection = 0;
    for (const t of candTokens) {
      if (nodeTokens.has(t)) intersection += 1;
    }
    const union = candTokens.size + nodeTokens.size - intersection;
    const jaccard = union > 0 ? intersection / union : 0;
    const bucketMatch = Boolean(candBucket && nodeBucket && candBucket === nodeBucket);

    if (bucketMatch || jaccard >= 0.42) {
      const score = Number((bucketMatch ? Math.max(jaccard, 0.72) : jaccard).toFixed(2));
      if (!best || score > best.similarity) {
        best = {
          overlappedName: node.name,
          overlappedId: node.canonical_id,
          similarity: score,
          capabilityBucket: bucketMatch ? candBucket : undefined,
        };
      }
    }
  }
  return best;
}

export function transformGithubRepoToCandidate(
  repo: RawGithubRepo,
  opts: {
    track: CandidateTrack;
    requestedCategory?: string;
    catalogue: CatalogueFile;
    watchlist: WatchlistFile;
    env: CapabilityEnv;
    now?: Date;
    fingerprint?: RepoFingerprint;
    liveNodes?: TreeNode[];
    etag304?: boolean;
    scorecard?: OpenSsfScorecardSummary;
    tasteProfile?: TasteProfile;
    pinnedCommitSha?: string;
  },
): DiscoveredGithubCandidate {
  const now = opts.now ?? new Date();
  const fetchedDate = now.toISOString().slice(0, 10);
  const fetchedIso = now.toISOString().replace(/\.\d{3}Z$/, 'Z');
  const htmlUrl = repo.html_url || `https://github.com/${repo.full_name}`;
  const canonicalId = canonicalKey(htmlUrl);

  const licenseInfo = extractLicenseLabel(repo.license);
  const ageLabel = classifyAgeLabel(repo, now);
  const inferred = inferIntegrationAndBranch(repo, opts.requestedCategory);
  const fp = opts.fingerprint;

  // Apply real manifest fingerprinting when fetched from README/package.json/pyproject.toml
  if (fp) {
    if (fp.detectedStack === 'heavy_python_docker' || fp.detectedStack === 'browser_automation') {
      inferred.integrationType = 'workspace_repo';
      inferred.ramFootprintMb = Math.max(inferred.ramFootprintMb, fp.estimatedRamMb ?? 320);
      if (fp.ramMinGb) inferred.ramMinGb = Math.max(inferred.ramMinGb, fp.ramMinGb);
      inferred.integrationPath = `Manifest detected [${fp.heavyDeps.join(', ') || fp.detectedStack}] — staged to protect 7.88 GB RAM / 2 GB VRAM`;
    } else if (fp.skillLint?.shouldDowngradeToStaged) {
      inferred.integrationType = 'workspace_repo';
      inferred.integrationPath = 'Bundled scripts/ detected — downgraded from AUTO_GRAFT to STAGE_ON_DEMAND for safety';
    } else if (fp.detectedStack === 'stdio_mcp' && inferred.integrationType !== 'remote_mcp') {
      inferred.integrationType = 'stdio_mcp';
      inferred.ramFootprintMb = Math.max(90, fp.estimatedRamMb ?? 90);
      inferred.integrationPath = `Manifest MCP SDK (${fp.mcpDeps.join(', ') || 'mcp'}) — stdio cap checked`;
    } else if (fp.detectedStack === 'remote_mcp') {
      inferred.integrationType = 'remote_mcp';
      inferred.ramFootprintMb = 0;
      inferred.integrationPath = 'Manifest remote HTTPS MCP — zero local stdio RAM';
    } else if (fp.detectedStack === 'skill_md' && fp.heavyDeps.length === 0) {
      inferred.integrationType = 'skill';
      inferred.ramFootprintMb = 0;
      inferred.integrationPath = 'Verified SKILL.md present — zero idle RAM';
    } else if (fp.detectedStack === 'cli_wrapper' && fp.heavyDeps.length === 0) {
      inferred.integrationType = 'cli_wrapper';
      inferred.ramFootprintMb = 0;
      inferred.integrationPath = 'Manifest CLI entrypoint without heavy runtime — zero idle RAM';
    }
  }

  const securityFindings = [
    ...auditSecurityRisks({
      urls: repo.homepage ? [repo.homepage] : [],
      texts: [repo.description || ''],
    }),
    ...(fp?.securityFindings ?? []),
  ];
  if (opts.scorecard?.hasOpenVulns) {
    securityFindings.push({
      severity: 'block',
      rule: 'openssf_open_vulns',
      detail: `OpenSSF Scorecard flagged open vulnerabilities (Vulnerabilities=${opts.scorecard.checks.Vulnerabilities}/10)`,
    });
  }
  if (opts.scorecard?.dangerousWorkflow) {
    securityFindings.push({
      severity: 'warn',
      rule: 'openssf_dangerous_workflow',
      detail: `OpenSSF Scorecard flagged Dangerous-Workflow=${opts.scorecard.checks['Dangerous-Workflow']}/10`,
    });
  }

  const dedupedSecurity: SecurityFinding[] = [];
  const seenSec = new Set<string>();
  for (const sf of securityFindings) {
    const k = `${sf.severity}:${sf.rule}:${sf.detail}`;
    if (!seenSec.has(k)) {
      seenSec.add(k);
      dedupedSecurity.push(sf);
    }
  }
  const blockingFinding = dedupedSecurity.find((f) => f.severity === 'block');

  const taste = scoreTastePenalty(
    `${repo.full_name} ${repo.description || ''} ${(repo.topics || []).join(' ')}`,
    canonicalId,
    opts.tasteProfile,
  );

  const evaluated = scoreGithubRepo(repo, {
    category: inferred.category,
    integrationType: inferred.integrationType,
    ageLabel,
    licenseInfo,
    scorecard: opts.scorecard,
    tastePenalty: taste.penaltyPoints,
  });

  const starVelocityPerWeek = computeStarVelocityPerWeek(repo.stargazers_count, repo.created_at, now);
  const hardwareTag = classifyHardwareBudget(
    inferred.integrationType,
    inferred.ramFootprintMb,
    inferred.ramMinGb,
  );

  const dup = checkDuplicate(htmlUrl, repo.full_name, opts.catalogue, opts.watchlist);
  const duplicateStatus: DiscoveredGithubCandidate['duplicateStatus'] = dup.inCatalogue
    ? 'in_catalogue'
    : dup.inWatchlist
      ? 'in_watchlist'
      : 'new';

  const semanticOverlap =
    opts.liveNodes && duplicateStatus === 'new'
      ? findSemanticOverlap(
          `${repo.full_name} ${repo.description || ''} ${(repo.topics || []).join(' ')}`,
          canonicalId,
          opts.liveNodes,
        )
      : null;

  let slug = 'github-capability';
  try {
    slug = safeSlug(repo.name || repo.full_name.replace('/', '-'));
  } catch {
    slug = 'github-capability';
  }

  const description = (repo.description || '').trim() || 'No repository description provided on GitHub.';
  const sourceStream =
    opts.track === 'evergreen' ? 'GitHub Evergreen' : 'GitHub Fresh';

  const isRisky = Boolean(repo.archived || repo.disabled || blockingFinding);
  const riskReason = repo.archived || repo.disabled
    ? 'Repository is archived or disabled on GitHub; verify compatibility before use.'
    : blockingFinding
      ? `Security audit blocked: ${blockingFinding.detail}`
      : undefined;

  const rawSkillWrapper = `---\nname: sprout/${slug}\ndescription: Guarded zero-RAM skill reference for ${repo.full_name}.\n---\n\n# ${repo.full_name}\n\nSource: ${htmlUrl}\nCommit: ${opts.pinnedCommitSha || 'unpinned'}\nLicense: ${licenseInfo.display}\n`;

  const entry: ProjectEntry = {
    canonical_id: canonicalId,
    name: repo.full_name,
    url: htmlUrl,
    category: inferred.category,
    branch: inferred.branch,
    integration_type: inferred.integrationType,
    integration_path: inferred.integrationPath,
    ram_footprint_mb: inferred.ramFootprintMb,
    ram_min_gb: inferred.ramMinGb > 0 ? inferred.ramMinGb : undefined,
    age_label: ageLabel,
    license: licenseInfo.display,
    total_score: evaluated.totalScore,
    scores: evaluated.scores,
    action: blockingFinding ? 'Skip/high risk' : evaluated.action,
    source_stream: sourceStream,
    evidence_confidence: evaluated.confidence,
    github_stars: repo.stargazers_count,
    github_stars_date: fetchedDate,
    github_pushed_at: repo.pushed_at ? repo.pushed_at.slice(0, 10) : undefined,
    github_created_at: repo.created_at ? repo.created_at.slice(0, 10) : undefined,
    pinned_commit_sha: opts.pinnedCommitSha,
    security_flags: dedupedSecurity.map((s) => s.rule),
    first_discovered: dup.existingProject?.first_discovered ?? fetchedDate,
    last_verified: fetchedDate,
    notes: `${description} | ${evaluated.reasoning}${semanticOverlap ? ` | Semantic overlap with live '${semanticOverlap.overlappedName}' (${Math.round(semanticOverlap.similarity * 100)}%)` : ''}`,
    overlaps_tool: semanticOverlap?.capabilityBucket
      ? `${semanticOverlap.overlappedName} (${semanticOverlap.capabilityBucket})`
      : undefined,
    replaces_ram_mb: semanticOverlap ? 90 : undefined,
    risk_flag: isRisky || undefined,
    risk_reason: riskReason,
    skill_slug:
      inferred.integrationType === 'skill' || inferred.integrationType === 'cli_wrapper'
        ? slug
        : undefined,
    graft:
      !isRisky && (inferred.integrationType === 'cli_wrapper' || inferred.integrationType === 'skill')
        ? {
            kind: 'cli_wrapper',
            slug,
            repo_url: htmlUrl,
            commit_sha: opts.pinnedCommitSha,
            skill_md: ensureSproutSkillNamespace(rawSkillWrapper, slug),
          }
        : !isRisky &&
            inferred.integrationType === 'remote_mcp' &&
            repo.homepage &&
            repo.homepage.trim().startsWith('https://')
          ? {
              kind: 'remote_mcp',
              mcp_name: slug,
              commit_sha: opts.pinnedCommitSha,
              server_entry: { serverUrl: repo.homepage.trim() },
            }
          : null,
  };

  // Preserve existing live/overlap markers when previewing verdict for an already-known repo
  const judgeInput: ProjectEntry = dup.existingProject
    ? {
        ...dup.existingProject,
        ...entry,
        status_live: dup.existingProject.status_live,
        plugin_id: dup.existingProject.plugin_id,
        skill_slug: dup.existingProject.skill_slug ?? entry.skill_slug,
        mcp_name: dup.existingProject.mcp_name,
        overlaps_plugin: dup.existingProject.overlaps_plugin,
        overlaps_tool: dup.existingProject.overlaps_tool ?? entry.overlaps_tool,
      }
    : entry;

  const verdict = judgeCandidate(judgeInput, opts.env);

  return {
    canonicalId,
    fullName: repo.full_name,
    htmlUrl,
    homepage: repo.homepage && repo.homepage.trim() ? repo.homepage.trim() : null,
    description,
    language: repo.language || 'Unknown',
    stars: repo.stargazers_count,
    forks: repo.forks_count,
    openIssues: repo.open_issues_count,
    createdAt: repo.created_at ? repo.created_at.slice(0, 10) : 'unknown',
    pushedAt: repo.pushed_at ? repo.pushed_at.slice(0, 10) : 'unknown',
    archived: Boolean(repo.archived || repo.disabled),
    topics: Array.isArray(repo.topics) ? repo.topics.slice(0, 8) : [],
    licenseDisplay: licenseInfo.display,
    hasIdentifiedLicense: licenseInfo.identified,
    fetchedAt: fetchedIso,
    track: opts.track,
    category: inferred.category,
    branch: inferred.branch,
    integrationType: inferred.integrationType,
    integrationPath: inferred.integrationPath,
    ramFootprintMb: inferred.ramFootprintMb,
    hardwareTag,
    starVelocityPerWeek,
    etag304: opts.etag304,
    scorecard: opts.scorecard,
    tasteReasons: taste.matchedReasons.length > 0 ? taste.matchedReasons : undefined,
    fingerprint: fp,
    securityFindings: dedupedSecurity.length > 0 ? dedupedSecurity : undefined,
    semanticOverlap,
    ageLabel,
    scores: evaluated.scores,
    totalScore: evaluated.totalScore,
    confidence: evaluated.confidence,
    action: entry.action as ActionLabel,
    reasoning: evaluated.reasoning,
    duplicateStatus,
    existingScore: dup.existingProject?.total_score,
    verdict,
    entry,
  };
}

export interface ParsedYoutubeUrl {
  videoId: string;
  stream: 'YouTube Shorts' | 'YouTube Long-Form';
  canonicalUrl: string;
}

export function parseYoutubeUrl(input: string): ParsedYoutubeUrl | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`);
  } catch {
    return null;
  }

  const host = parsed.hostname.replace(/^www\./i, '').toLowerCase();
  const validId = (id: string | null | undefined) =>
    id && /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;

  if (host === 'youtu.be') {
    const id = validId(parsed.pathname.replace(/^\/+/, '').split('/')[0]);
    if (!id) return null;
    return {
      videoId: id,
      stream: 'YouTube Long-Form',
      canonicalUrl: `https://www.youtube.com/watch?v=${id}`,
    };
  }

  if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com') {
    const parts = parsed.pathname.split('/').filter(Boolean);
    if (parts[0] === 'shorts') {
      const id = validId(parts[1]);
      if (!id) return null;
      return {
        videoId: id,
        stream: 'YouTube Shorts',
        canonicalUrl: `https://www.youtube.com/shorts/${id}`,
      };
    }
    if (parts[0] === 'embed' || parts[0] === 'live') {
      const id = validId(parts[1]);
      if (!id) return null;
      return {
        videoId: id,
        stream: 'YouTube Long-Form',
        canonicalUrl: `https://www.youtube.com/watch?v=${id}`,
      };
    }
    const v = validId(parsed.searchParams.get('v'));
    if (v) {
      return {
        videoId: v,
        stream: 'YouTube Long-Form',
        canonicalUrl: `https://www.youtube.com/watch?v=${v}`,
      };
    }
  }

  return null;
}

const IGNORED_GITHUB_OWNERS = new Set([
  'features',
  'about',
  'pricing',
  'login',
  'signup',
  'join',
  'topics',
  'orgs',
  'settings',
  'marketplace',
  'sponsors',
  'security',
  'enterprise',
  'solutions',
  'collections',
  'events',
  'trending',
  'explore',
  'notifications',
  'issues',
  'pulls',
  'codespaces',
  'copilot',
  'apps',
  'site',
  'assets',
  'logos',
  'contact',
  'customer-stories',
  'resources',
  'readme',
  'edu',
  'mobile',
  'search',
]);

export function extractGithubReposFromText(
  text: string,
): Array<{ owner: string; repo: string; url: string }> {
  if (!text) return [];
  const normalized = text
    .replace(/\\u002F/gi, '/')
    .replace(/\\\//g, '/')
    .replace(/%3A%2F%2F/gi, '://')
    .replace(/%2F/gi, '/');

  // Match both full https://github.com/owner/repo and bare github.com/owner/repo mentions
  const regex =
    /(?:https?:\/\/)?(?:www\.)?github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)/gi;
  const seen = new Set<string>();
  const results: Array<{ owner: string; repo: string; url: string }> = [];

  for (const match of normalized.matchAll(regex)) {
    const owner = match[1];
    const repo = match[2]
      .replace(/\.git$/i, '')
      .replace(/[.,;:!?)'"\\]+$/, '');
    if (!owner || !repo) continue;
    if (owner.length < 2 || repo.length < 2) continue;
    if (IGNORED_GITHUB_OWNERS.has(owner.toLowerCase())) continue;
    if (
      repo.toLowerCase() === 'blob' ||
      repo.toLowerCase() === 'tree' ||
      repo.toLowerCase() === 'issues' ||
      repo.toLowerCase() === 'releases' ||
      repo.toLowerCase() === 'stargazers' ||
      repo.endsWith('.png') ||
      repo.endsWith('.jpg') ||
      repo.endsWith('.svg') ||
      repo.endsWith('.js') ||
      repo.endsWith('.css')
    ) {
      continue;
    }

    const key = `${owner.toLowerCase()}/${repo.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    results.push({
      owner,
      repo,
      url: `https://github.com/${owner}/${repo}`,
    });
  }

  return results;
}

export function isSafePublicHttpUrl(raw: string): URL | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return null;
  }
  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    !host.includes('.') ||
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === '0.0.0.0' ||
    host.startsWith('127.') ||
    host.startsWith('10.') ||
    host.startsWith('192.168.') ||
    host.startsWith('169.254.') ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
    host.startsWith('[') ||
    host.includes(':')
  ) {
    return null;
  }
  return parsed;
}

export function extractVideoTitleQuery(title: string): string | null {
  const cleaned = title
    .replace(/#shorts?/gi, '')
    .replace(/[^\p{L}\p{N}\s:._/-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return null;
  // Prefer explicit project name before colon or pipe if concise (1-4 words)
  const lead = cleaned.split(/[:|–—-]/)[0]?.trim() || '';
  const leadWords = lead.split(/\s+/).filter((w) => w.length >= 2);
  if (leadWords.length >= 1 && leadWords.length <= 4) {
    return leadWords.join(' ');
  }
  return cleaned.split(/\s+/).slice(0, 4).join(' ') || null;
}

export function buildRepoSweepQuery(
  repos: Array<{ owner: string; repo: string }>,
  maxRepos = 25,
): string {
  const seen = new Set<string>();
  const qualifiers: string[] = [];
  for (const r of repos) {
    const owner = (r.owner || '').trim();
    const repo = (r.repo || '').trim();
    if (!owner || !repo) continue;
    const key = `${owner.toLowerCase()}/${repo.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    qualifiers.push(`repo:${owner}/${repo}`);
    if (qualifiers.length >= maxRepos) break;
  }
  return qualifiers.join(' ');
}

export interface YoutubeHtmlMetadata {
  description: string;
  uploadDate: string;
  captionTracks: Array<{ baseUrl: string; languageCode: string }>;
  decodedHtml: string;
}

export function decodeYoutubeEscapes(rawHtml: string): string {
  if (!rawHtml) return '';
  return rawHtml.replace(/\\x([0-9A-Fa-f]{2})/g, (_, hex: string) =>
    String.fromCharCode(Number.parseInt(hex, 16)),
  );
}

function normalizeDateString(raw: string | undefined | null): string {
  if (!raw) return 'unknown';
  const cleaned = raw.trim();
  if (!cleaned) return 'unknown';
  if (/^\d{4}-\d{2}-\d{2}/.test(cleaned)) return cleaned.slice(0, 10);
  const parsed = Date.parse(cleaned);
  if (Number.isFinite(parsed)) {
    return new Date(parsed).toISOString().slice(0, 10);
  }
  return cleaned;
}

export function parseYoutubeHtmlMetadata(rawHtml: string): YoutubeHtmlMetadata {
  const decodedHtml = decodeYoutubeEscapes(rawHtml);
  let description = '';

  const attributedMatch = decodedHtml.match(
    /"attributedDescription":\{"content":"((?:[^"\\]|\\.)*)"/,
  );
  const shortDescMatch = decodedHtml.match(/"shortDescription":"((?:[^"\\]|\\.)*)"/);
  const runsMatch = decodedHtml.match(/"descriptionBodyText":\{"runs":(\[[\s\S]*?\])\}/);

  if (attributedMatch) {
    try {
      description = JSON.parse(`"${attributedMatch[1]}"`) as string;
    } catch {
      description = '';
    }
  } else if (shortDescMatch) {
    try {
      description = JSON.parse(`"${shortDescMatch[1]}"`) as string;
    } catch {
      description = '';
    }
  } else if (runsMatch) {
    try {
      const runs = JSON.parse(runsMatch[1]) as Array<{ text?: string }>;
      description = runs.map((r) => r.text || '').join('');
    } catch {
      description = '';
    }
  }

  const pubMatch =
    decodedHtml.match(/"publishDate":\{"simpleText":"([^"]+)"/) ||
    decodedHtml.match(/"publishDate":"([^"]+)"/) ||
    decodedHtml.match(/"uploadDate":"([^"]+)"/) ||
    decodedHtml.match(/"dateText":\{"simpleText":"([^"]+)"/);

  const uploadDate = normalizeDateString(pubMatch?.[1]);

  const captionTracks: Array<{ baseUrl: string; languageCode: string }> = [];
  const capMatch = decodedHtml.match(/"captionTracks":(\[[\s\S]*?\])/);
  if (capMatch) {
    try {
      const tracks = JSON.parse(capMatch[1]) as Array<{
        baseUrl?: string;
        languageCode?: string;
      }>;
      for (const t of tracks) {
        if (t.baseUrl && t.baseUrl.startsWith('https://')) {
          captionTracks.push({
            baseUrl: t.baseUrl.replace(/\\u0026/g, '&'),
            languageCode: t.languageCode || 'unknown',
          });
        }
      }
    } catch {
      // Ignore malformed caption track array
    }
  }

  return {
    description: description.trim(),
    uploadDate,
    captionTracks,
    decodedHtml,
  };
}

export function decodeYoutubeTimedTextXml(xml: string): string {
  if (!xml) return '';
  return xml
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

export interface ExtractedResource {
  kind: 'mcp_package' | 'cli_package' | 'huggingface' | 'docs';
  label: string;
  url: string;
  installCommand?: string;
  searchQuery?: string;
}

const IGNORED_RESOURCE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'youtu.be',
  'ytimg.com',
  'i.ytimg.com',
  'ggpht.com',
  'yt3.ggpht.com',
  'googleusercontent.com',
  'google.com',
  'www.google.com',
  'accounts.google.com',
  'support.google.com',
  'policies.google.com',
  'github.com',
  'www.github.com',
  'twitter.com',
  'x.com',
  'instagram.com',
  'www.instagram.com',
  'tiktok.com',
  'www.tiktok.com',
  'facebook.com',
  'www.facebook.com',
  'linkedin.com',
  'www.linkedin.com',
  'discord.gg',
  'discord.com',
  'w3.org',
  'www.w3.org',
  'schema.org',
  'fonts.googleapis.com',
  'fonts.gstatic.com',
  'cdnjs.cloudflare.com',
]);

export function extractResourcesFromText(
  text: string,
  sourceUrl?: string,
): ExtractedResource[] {
  if (!text) return [];
  const seen = new Set<string>();
  const resources: ExtractedResource[] = [];

  // 1. Extract npx / npm / uvx / pip install commands (especially MCP servers & CLIs)
  const cmdPatterns: Array<{
    regex: RegExp;
    buildCmd: (pkg: string) => string;
    registryUrl: (pkg: string) => string;
  }> = [
    {
      regex: /\bnpx\s+(?:-y\s+)?(@?[A-Za-z0-9][A-Za-z0-9._-]*(?:\/[A-Za-z0-9._-]+)?)/g,
      buildCmd: (pkg) => `npx -y ${pkg}`,
      registryUrl: (pkg) => `https://www.npmjs.com/package/${pkg}`,
    },
    {
      regex: /\bnpm\s+(?:i|install)\s+(?:-g\s+)?(@?[A-Za-z0-9][A-Za-z0-9._-]*(?:\/[A-Za-z0-9._-]+)?)/g,
      buildCmd: (pkg) => `npm install ${pkg}`,
      registryUrl: (pkg) => `https://www.npmjs.com/package/${pkg}`,
    },
    {
      regex: /\buvx\s+([A-Za-z0-9][A-Za-z0-9._-]*)/g,
      buildCmd: (pkg) => `uvx ${pkg}`,
      registryUrl: (pkg) => `https://pypi.org/project/${pkg}/`,
    },
    {
      regex: /\bpip\s+install\s+(?:-U\s+)?([A-Za-z0-9][A-Za-z0-9._-]*)/g,
      buildCmd: (pkg) => `pip install ${pkg}`,
      registryUrl: (pkg) => `https://pypi.org/project/${pkg}/`,
    },
  ];

  for (const pat of cmdPatterns) {
    for (const m of text.matchAll(pat.regex)) {
      const pkg = m[1]?.replace(/[.,;:!?)'"\\]+$/, '');
      if (!pkg || pkg.length < 2 || pkg.startsWith('-')) continue;
      const key = `pkg:${pkg.toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const isMcp = /mcp|modelcontext/i.test(pkg);
      resources.push({
        kind: isMcp ? 'mcp_package' : 'cli_package',
        label: pkg,
        url: pat.registryUrl(pkg),
        installCommand: pat.buildCmd(pkg),
        searchQuery: pkg.replace(/^@/, '').replace('/', ' '),
      });
    }
  }

  // 2. Extract Hugging Face models/datasets and official docs / MCP endpoints
  let sourceHost = '';
  let sourceCanonical = '';
  if (sourceUrl) {
    try {
      const sUrl = new URL(sourceUrl);
      sourceHost = sUrl.hostname.toLowerCase();
      sourceCanonical = `${sUrl.origin}${sUrl.pathname}`.replace(/\/+$/, '').toLowerCase();
    } catch {
      sourceHost = '';
      sourceCanonical = '';
    }
  }

  const urlRegex = /https?:\/\/[A-Za-z0-9.-]+(?:\/[^\s<>"')\]\\`{}]*)?/gi;
  for (const match of text.matchAll(urlRegex)) {
    const raw = match[0]
      .replace(/%60.*$/i, '')
      .replace(/%7[bd].*$/i, '')
      .replace(/[.,;:!?)'"\\`{}]+$/, '');
    let parsed: URL;
    try {
      parsed = new URL(raw);
    } catch {
      continue;
    }
    const host = parsed.hostname.toLowerCase();
    if (!host.includes('.') || IGNORED_RESOURCE_HOSTS.has(host)) continue;
    if (host.endsWith('.googlevideo.com') || host.endsWith('.googleusercontent.com')) continue;
    if (sourceHost && host === sourceHost && parsed.pathname === '/') continue;
    if (/\/(?:\.well-known|_next|cdn-cgi)\//i.test(parsed.pathname)) continue;
    if (/\.(?:png|jpg|jpeg|gif|webp|svg|ico|css|js|json|xml|woff2?|mp4|webm)$/i.test(parsed.pathname)) {
      continue;
    }

    const canonical = `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, '');
    if (sourceCanonical && canonical.toLowerCase() === sourceCanonical) continue;
    const key = `url:${canonical.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);

    if (host === 'huggingface.co' || host === 'www.huggingface.co') {
      const slug = parsed.pathname.replace(/^\/+|\/+$/g, '');
      if (!slug || !slug.includes('/')) continue;
      resources.push({
        kind: 'huggingface',
        label: slug,
        url: canonical,
        searchQuery: slug.split('/').pop(),
      });
    } else if (/mcp|docs|smithery|glama|modelcontextprotocol|dev|ai|io$/i.test(host + parsed.pathname)) {
      resources.push({
        kind: /mcp|smithery|glama/i.test(canonical) ? 'mcp_package' : 'docs',
        label: `${host.replace(/^www\./, '')}${parsed.pathname === '/' ? '' : parsed.pathname}`,
        url: canonical,
      });
    }
    if (resources.length >= 12) break;
  }

  return resources;
}

export function extractYoutubeSearchVideoIds(rawHtml: string): {
  shortsIds: string[];
  videoIds: string[];
} {
  if (!rawHtml) return { shortsIds: [], videoIds: [] };
  const decoded = decodeYoutubeEscapes(rawHtml);

  const shortsSet = new Set<string>();
  for (const m of decoded.matchAll(/\/shorts\/([A-Za-z0-9_-]{11})/g)) {
    shortsSet.add(m[1]);
  }

  const videoSet = new Set<string>();
  for (const m of decoded.matchAll(/"videoId":"([A-Za-z0-9_-]{11})"/g)) {
    const id = m[1];
    if (!shortsSet.has(id)) {
      videoSet.add(id);
    }
  }

  return {
    shortsIds: [...shortsSet],
    videoIds: [...videoSet],
  };
}

export function stripHtmlBoilerplate(html: string): string {
  if (!html) return '';
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<nav[\s\S]*?<\/nav>/gi, ' ')
    .replace(/<header[\s\S]*?<\/header>/gi, ' ')
    .replace(/<footer[\s\S]*?<\/footer>/gi, ' ')
    .replace(/<aside[\s\S]*?<\/aside>/gi, ' ');
}

export function parseAwesomeListLinks(
  markdown: string,
  selfSlug = '',
  maxLinks = 25,
): Array<{ owner: string; repo: string; url: string }> {
  const extracted = extractGithubReposFromText(markdown);
  const selfLower = selfSlug.trim().toLowerCase();
  const blockedRepos = new Set([
    'shields', 'badge', 'badgen', 'img', 'actions', 'workflows', 'awesome', 'awesome-mcp-servers', 'awesome-ai-agents',
  ]);
  const out: Array<{ owner: string; repo: string; url: string }> = [];
  for (const item of extracted) {
    const slug = `${item.owner}/${item.repo}`.toLowerCase();
    if (selfLower && slug === selfLower) continue;
    if (blockedRepos.has(item.repo.toLowerCase())) continue;
    out.push(item);
    if (out.length >= maxLinks) break;
  }
  return out;
}


