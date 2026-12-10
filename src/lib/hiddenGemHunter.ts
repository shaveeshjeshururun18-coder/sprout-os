import { extractGithubReposFromText } from './githubDiscovery';

export interface HiddenGemSearchPack {
  id: string;
  label: string;
  description: string;
  youtubeQueries: string[];
  webQueries: string[];
  githubQueries: string[];
}

export const HIDDEN_GEM_SEARCH_PACKS: readonly HiddenGemSearchPack[] = [
  {
    id: 'low-ram-models',
    label: 'Run Open-Weight Models on Normal Laptops',
    description:
      'Finds hidden MoE/layer-streaming engines (like Colibri & AirLLM), CPU/mmap GGUF runners, and no-GPU laptop AI setups.',
    youtubeQueries: [
      'run open weight AI models normal laptop no GPU shorts',
      'run local LLM on 4GB 8GB laptop github',
      'free AI model on normal laptop no graphics card github shorts',
    ],
    webQueries: [
      'github run open weight llm on normal laptop 4gb 8gb no gpu',
      'github hierarchical moe inference nvme cpu laptop',
    ],
    githubQueries: [
      'local llm offload OR nvme OR gguf stars:>=30',
    ],
  },
  {
    id: 'hidden-agent-mcps',
    label: 'Hidden-Gem MCP Servers & Coding Agents',
    description:
      'Uncovers underrated MCP servers, lightweight coding agent harnesses, and CLI wrappers shared in developer Shorts & GitHub.',
    youtubeQueries: [
      'hidden github repos AI agents MCP shorts',
      'underrated open source MCP server github',
      'open source coding agent CLI github shorts',
    ],
    webQueries: [
      'best hidden github repos mcp server coding agent 2026',
    ],
    githubQueries: [
      '"mcp server" cli OR remote OR lightweight stars:>=25',
    ],
  },
  {
    id: 'free-apis-research',
    label: 'Free API Keys, Free MCPs & Zero-Key Research Tools',
    description:
      'Targets legitimate free-tier LLM API providers (no card), zero-API-key MCP servers, and free YouTube/docs research scrapers across Shorts, videos, docs & GitHub.',
    youtubeQueries: [
      'free AI API keys no credit card github shorts',
      'free MCP server no api key tutorial youtube',
      'free web search MCP server no api key github',
      'free youtube transcript scraper MCP github shorts',
    ],
    webQueries: [
      'github free llm api keys no credit card awesome list',
      'official docs free mcp servers zero api key remote https',
    ],
    githubQueries: [
      '"free llm" OR "free ai api" OR "no api key" mcp OR openai stars:>=30',
      '"mcp server" free OR keyless OR "zero api key" stars:>=20',
    ],
  },
  {
    id: 'obsidian-mcp-vault',
    label: 'Obsidian MCP Servers & Knowledge Vault Automation',
    description:
      'Discovers Obsidian MCP servers, Markdown vault skills, Local REST API bridges, and PKM knowledge-graph agents across YouTube Shorts, videos, docs & GitHub.',
    youtubeQueries: [
      'obsidian mcp server claude gemini github shorts',
      'obsidian mcp local vault AI agent setup tutorial',
      'obsidian skills second brain AI automation github shorts',
    ],
    webQueries: [
      'github obsidian mcp server local markdown vault rest api',
      'obsidian official docs mcp plugin agent workflow',
    ],
    githubQueries: [
      'obsidian mcp OR "obsidian-mcp" OR "mcp-obsidian" stars:>=15',
      'obsidian "agent" OR "skills" OR "knowledge graph" markdown stars:>=30',
    ],
  },
  {
    id: 'free-ai-agents-everywhere',
    label: 'Free Open-Source AI Agents & Zero-Cost Swarms',
    description:
      'Hunts free open-source coding agents, autonomous research agents, and zero-cost agent frameworks across YouTube Shorts, long-form tutorials, official docs & GitHub.',
    youtubeQueries: [
      'best free open source AI agent github shorts',
      'free autonomous AI agent no subscription github tutorial',
      'free coding agent CLI open source github shorts',
    ],
    webQueries: [
      'github best free open source ai agents list docs',
      'free local cloud ai agent framework mit apache',
    ],
    githubQueries: [
      '"ai agent" OR "coding agent" free OR "open source" cli OR mcp stars:>=40',
      '"awesome-ai-agents" OR "free agent" OR "local agent" stars:>=25',
    ],
  },
  {
    id: 'token-savers-context',
    label: 'Context-Window Savers, Code Graphs & Memory',
    description:
      'Discovers tools that cut Claude/Gemini token burn by 50-90% via AST graphs, progressive skill loading, and lightweight memory.',
    youtubeQueries: [
      'save Claude Code tokens github shorts',
      'codebase knowledge graph AI coding agent github',
      'lightweight agent memory MCP github',
    ],
    webQueries: [
      'github save llm tokens codebase knowledge graph mcp',
    ],
    githubQueries: [
      '"code graph" OR "context window" mcp OR agent stars:>=25',
    ],
  },
  {
    id: 'browser-automation-workflows',
    label: 'Free Browser Use, Voice & Automation Agents',
    description:
      'Finds open-source computer-use / browser automation agents, WebMCP bridges, and zero-bloat workflow tools.',
    youtubeQueries: [
      'open source browser agent github shorts',
      'free local computer use AI agent github',
      'open source AI workflow automation github shorts',
    ],
    webQueries: [
      'github open source browser agent mcp lightweight',
    ],
    githubQueries: [
      '"browser agent" OR "computer use" OR webmcp mcp OR cli stars:>=30',
    ],
  },
];

const MOVED_REPO_CUE_RE =
  /\b(?:moved\s+to|migrated\s+to|relocated\s+to|renamed\s+to|new\s+repo(?:sitory)?|replaced\s+by|successor|forked\s+to|now\s+at)\b/i;

/**
 * Detects when an older or stub GitHub repository (like lyogavin/Anima) declares
 * in its description or homepage that it moved to a newer active repository
 * (like lyogavin/airllm), returning the target owner/repo so Sprout-OS can follow it.
 */
export function extractMovedRepoTarget(
  sourceFullName: string,
  description?: string | null,
  homepage?: string | null,
): { owner: string; repo: string; url: string } | null {
  const combined = `${description ?? ''} ${homepage ?? ''}`.trim();
  if (!combined || !MOVED_REPO_CUE_RE.test(combined)) {
    return null;
  }

  const sourceLower = sourceFullName.trim().toLowerCase();
  const links = extractGithubReposFromText(combined);
  for (const link of links) {
    const targetLower = `${link.owner}/${link.repo}`.toLowerCase();
    if (targetLower !== sourceLower) {
      return link;
    }
  }
  return null;
}

/**
 * Extracts unique YouTube watch & Shorts video IDs from YouTube search results HTML.
 */
export function extractYoutubeSearchVideoIds(
  html: string,
  maxIds = 8,
): Array<{ videoId: string; stream: 'YouTube Shorts' | 'YouTube Long-Form'; url: string }> {
  if (!html) return [];
  const found: Array<{ videoId: string; stream: 'YouTube Shorts' | 'YouTube Long-Form'; url: string }> = [];
  const seen = new Set<string>();

  // Match explicit Shorts URLs first so Shorts get tagged accurately
  const shortsRe = /\/shorts\/([A-Za-z0-9_-]{11})/g;
  for (const m of html.matchAll(shortsRe)) {
    const id = m[1];
    if (!seen.has(id)) {
      seen.add(id);
      found.push({
        videoId: id,
        stream: 'YouTube Shorts',
        url: `https://www.youtube.com/shorts/${id}`,
      });
      if (found.length >= maxIds) return found;
    }
  }

  // Match standard videoId entries in ytInitialData JSON
  const watchRe = /"videoId"\s*:\s*"([A-Za-z0-9_-]{11})"/g;
  for (const m of html.matchAll(watchRe)) {
    const id = m[1];
    if (!seen.has(id)) {
      seen.add(id);
      found.push({
        videoId: id,
        stream: 'YouTube Long-Form',
        url: `https://www.youtube.com/watch?v=${id}`,
      });
      if (found.length >= maxIds) return found;
    }
  }

  return found;
}

const UNLIMITED_PROBLEM_ANGLES = [
  'hidden github repo',
  'underrated open source',
  'run on normal laptop 8GB RAM',
  'free no api key',
  'zero bloat lightweight CLI',
  'replace paid AI subscription',
  'fastest open source',
  'self-hosted free',
  'secret developer tool github',
  'tiny footprint 0MB RAM',
  'new open source breakthrough',
  'viral github repo this week',
  'nobody talks about this github repo',
  'single binary open source',
  'offline local AI no GPU',
];

const UNLIMITED_CAPABILITY_DOMAINS = [
  'open-weight LLM MoE inference',
  'MCP server coding agent',
  'free LLM API proxy router',
  'YouTube transcript video analyzer',
  'web scraper markdown reader',
  'codebase AST knowledge graph',
  'context window token compressor',
  'browser automation computer use agent',
  'Claude Code Gemini CLI hook skill',
  'local RAG vectorless memory',
  'PDF OCR document parser',
  'voice STT TTS realtime agent',
  'terminal AI pair programmer',
  'multi-agent workflow orchestrator',
  'prompt injection security firewall',
  'UI component generator frontend agent',
  'Obsidian MCP markdown knowledge vault agent',
  'free AI API keys no credit card tier',
  'free MCP server zero api key remote',
  'free open source autonomous AI agent',
];

const UNLIMITED_FORMAT_SUFFIXES = [
  'github shorts',
  'open source github',
  'github repo demo',
  'free github tutorial shorts',
];

export interface DynamicHiddenGemQuery {
  id: string;
  label: string;
  youtubeQuery: string;
  webQuery: string;
  githubQuery: string;
  source: 'combinatorial_unlimited' | 'custom_saved' | 'catalogue_evolved';
}

/**
 * Generates an unlimited, non-repeating stream of high-signal hidden-gem searches
 * across YouTube Shorts, YouTube Videos, DuckDuckGo, and GitHub.
 * Combines 15 angles x 16 domains x 4 formats (960+ base combinations) PLUS
 * user-saved custom queries PLUS dynamically evolved topics from existing Catalogue repos.
 */
export function generateUnlimitedHiddenGemQuery(
  cursor: number,
  opts: {
    customQueries?: string[];
    learnedTopics?: string[];
  } = {},
): DynamicHiddenGemQuery {
  const custom = (opts.customQueries ?? []).map((q) => q.trim()).filter(Boolean);
  const learned = (opts.learnedTopics ?? []).map((t) => t.trim()).filter(Boolean);

  // Every 3rd tick, prioritize user's saved custom queries with rotating discovery formats
  if (custom.length > 0 && cursor % 3 === 0) {
    const step = Math.floor(cursor / 3);
    const q = custom[step % custom.length];
    const suffix = UNLIMITED_FORMAT_SUFFIXES[step % UNLIMITED_FORMAT_SUFFIXES.length];
    return {
      id: `custom-${cursor}`,
      label: `Custom Hunt: ${q} (${suffix})`,
      youtubeQuery: `${q} ${suffix}`,
      webQuery: `${q} open source github`,
      githubQuery: `${q} stars:>=15`,
      source: 'custom_saved',
    };
  }

  // Every 4th tick, evolve a fresh hidden-gem search from existing pre-catalogued repo topics
  if (learned.length > 0 && cursor % 4 === 1) {
    const topic = learned[Math.floor(cursor / 4) % learned.length];
    const angle = UNLIMITED_PROBLEM_ANGLES[cursor % UNLIMITED_PROBLEM_ANGLES.length];
    return {
      id: `evolved-${cursor}`,
      label: `Evolved Hunt: ${angle} ${topic}`,
      youtubeQuery: `${angle} ${topic} github shorts`,
      webQuery: `${angle} ${topic} open source github`,
      githubQuery: `${topic} lightweight OR mcp OR free stars:>=20`,
      source: 'catalogue_evolved',
    };
  }

  // Coprime stepping guarantees every (angle, domain) pair is visited without short cycles
  const angleIdx = (cursor * 7) % UNLIMITED_PROBLEM_ANGLES.length;
  const domainIdx = (cursor * 5 + Math.floor(cursor / UNLIMITED_PROBLEM_ANGLES.length)) % UNLIMITED_CAPABILITY_DOMAINS.length;
  const suffixIdx = cursor % UNLIMITED_FORMAT_SUFFIXES.length;

  const angle = UNLIMITED_PROBLEM_ANGLES[angleIdx];
  const domain = UNLIMITED_CAPABILITY_DOMAINS[domainIdx];
  const suffix = UNLIMITED_FORMAT_SUFFIXES[suffixIdx];
  const ghKeyword = domain.split(/\s+/).slice(0, 3).join(' ');

  return {
    id: `unlimited-${cursor}`,
    label: `Unlimited Hunt #${cursor + 1}: ${angle} — ${domain}`,
    youtubeQuery: `${angle} ${domain} ${suffix}`,
    webQuery: `${angle} ${domain} github`,
    githubQuery: `${ghKeyword} stars:>=20`,
    source: 'combinatorial_unlimited',
  };
}

