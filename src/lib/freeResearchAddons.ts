import type { ProjectEntry } from './types';

export interface FreeResearchAddonSpec {
  id: string;
  owner: string;
  repo: string;
  name: string;
  url: string;
  category:
    | 'Web Research MCP'
    | 'YouTube Research MCP'
    | 'Free LLM API Keys'
    | 'Docs & Scraping'
    | 'Obsidian MCP & Vault'
    | 'Free AI Agents';
  branch: string;
  integrationType: 'remote_mcp' | 'skill' | 'cli_wrapper' | 'mcp_stdio';
  ramMb: number;
  license: string;
  keyRequirement: 'Zero API key' | 'Free tier (no card)';
  summary: string;
  hostedEndpoint?: string;
  entryTemplate: Omit<ProjectEntry, 'canonical_id'>;
}

export const FREE_RESEARCH_ADDONS: readonly FreeResearchAddonSpec[] = [
  {
    id: 'awesome-freellm-apis',
    owner: 'open-free-llm-api',
    repo: 'awesome-freellm-apis',
    name: 'open-free-llm-api/awesome-freellm-apis',
    url: 'https://github.com/open-free-llm-api/awesome-freellm-apis',
    category: 'Free LLM API Keys',
    branch: 'models_router',
    integrationType: 'skill',
    ramMb: 0,
    license: 'MIT',
    keyRequirement: 'Free tier (no card)',
    summary: '134+ free LLM APIs & AI API keys across 40+ providers (Gemini, Groq, OpenRouter, NVIDIA NIM, Cerebras).',
    entryTemplate: {
      name: 'open-free-llm-api/awesome-freellm-apis',
      url: 'https://github.com/open-free-llm-api/awesome-freellm-apis',
      category: 'Free LLM API Keys',
      branch: 'models_router',
      integration_type: 'skill',
      ram_footprint_mb: 0,
      ram_min_gb: 0,
      age_label: 'evergreen/established',
      integration_path: 'Zero-RAM SKILL.md reference for free failover router providers',
      license: 'MIT',
      total_score: 91,
      action: 'Integrate soon',
      source_stream: 'GitHub Evergreen',
      notes: 'Curated index of 134+ free LLM API endpoints & no-card quotas for Failover Router.',
      graft: {
        kind: 'github_skill',
        slug: 'free-llm-api-index',
        repo_url: 'https://github.com/open-free-llm-api/awesome-freellm-apis',
        skill_md: `---\nname: sprout/free-llm-api-index\ndescription: Lookup verified free-tier LLM API providers, OpenAI-compatible base URLs, and rate limits for Sprout-OS Failover Router.\n---\n\n# Free LLM API Index\n\nUse this reference when adding zero-cost failover backends (Gemini, Groq, Cerebras, OpenRouter free models, NVIDIA NIM) without burning paid quota.\n\n- Source: https://github.com/open-free-llm-api/awesome-freellm-apis\n- Always store keys in Windows DPAPI via \`vault://PROVIDER_API_KEY\` placeholders.\n`,
      },
    },
  },
  {
    id: 'free-llm-directory',
    owner: 'nejib1',
    repo: 'Free-LLM',
    name: 'nejib1/Free-LLM',
    url: 'https://github.com/nejib1/Free-LLM',
    category: 'Free LLM API Keys',
    branch: 'models_router',
    integrationType: 'skill',
    ramMb: 0,
    license: 'MIT',
    keyRequirement: 'Free tier (no card)',
    summary: '78 free LLM API providers & 460+ free models with live rate-limit tables and no-card signup notes.',
    entryTemplate: {
      name: 'nejib1/Free-LLM',
      url: 'https://github.com/nejib1/Free-LLM',
      category: 'Free LLM API Keys',
      branch: 'models_router',
      integration_type: 'skill',
      ram_footprint_mb: 0,
      ram_min_gb: 0,
      age_label: 'recently updated',
      integration_path: 'Zero-RAM SKILL.md free model quota matrix',
      license: 'MIT',
      total_score: 88,
      action: 'Integrate soon',
      source_stream: 'GitHub Fresh',
      notes: '460+ free models across 78 providers with explicit rate-limit caps.',
      graft: {
        kind: 'github_skill',
        slug: 'free-llm-quotas',
        repo_url: 'https://github.com/nejib1/Free-LLM',
        skill_md: `---\nname: sprout/free-llm-quotas\ndescription: Compare free-tier model rate limits and context windows across 78 no-card LLM providers.\n---\n\n# Free LLM Provider Matrix\n\n- Source: https://github.com/nejib1/Free-LLM\n- Prefer high-RPM free cloud providers for mechanical extraction before touching local Ollama on 8 GB RAM.\n`,
      },
    },
  },
  {
    id: 'duckduckgo-mcp-server',
    owner: 'nickclyde',
    repo: 'duckduckgo-mcp-server',
    name: 'nickclyde/duckduckgo-mcp-server',
    url: 'https://github.com/nickclyde/duckduckgo-mcp-server',
    category: 'Web Research MCP',
    branch: 'docs',
    integrationType: 'cli_wrapper',
    ramMb: 0,
    license: 'MIT',
    keyRequirement: 'Zero API key',
    summary: 'Zero-API-key DuckDuckGo web search & readable page-fetch MCP server (uvx on-demand).',
    entryTemplate: {
      name: 'nickclyde/duckduckgo-mcp-server',
      url: 'https://github.com/nickclyde/duckduckgo-mcp-server',
      category: 'Web Research MCP',
      branch: 'docs',
      integration_type: 'cli_wrapper',
      ram_footprint_mb: 0,
      ram_min_gb: 0,
      age_label: 'evergreen/established',
      integration_path: 'On-demand zero-key DuckDuckGo MCP skill wrapper (uvx duckduckgo-mcp-server)',
      license: 'MIT',
      total_score: 92,
      action: 'Integrate soon',
      source_stream: 'GitHub Evergreen',
      notes: 'Completely free DuckDuckGo web search & content fetch without API keys.',
      graft: {
        kind: 'cli_wrapper',
        slug: 'duckduckgo-free-search',
        repo_url: 'https://github.com/nickclyde/duckduckgo-mcp-server',
        skill_md: `---\nname: sprout/duckduckgo-free-search\ndescription: Run zero-API-key web search and clean page fetches via DuckDuckGo MCP or Sprout-OS free research endpoint.\n---\n\n# DuckDuckGo Free Web Research\n\n- Repo: https://github.com/nickclyde/duckduckgo-mcp-server\n- On-demand command: \`uvx duckduckgo-mcp-server\`\n- Zero API keys required; stage as stdio only when actively researching to preserve 8 GB RAM.\n`,
      },
    },
  },
  {
    id: 'mcp-youtube-transcript',
    owner: 'jkawamoto',
    repo: 'mcp-youtube-transcript',
    name: 'jkawamoto/mcp-youtube-transcript',
    url: 'https://github.com/jkawamoto/mcp-youtube-transcript',
    category: 'YouTube Research MCP',
    branch: 'docs',
    integrationType: 'cli_wrapper',
    ramMb: 0,
    license: 'MIT',
    keyRequirement: 'Zero API key',
    summary: 'Zero-API-key MCP server for pulling full YouTube video & Shorts captions/transcripts on demand.',
    entryTemplate: {
      name: 'jkawamoto/mcp-youtube-transcript',
      url: 'https://github.com/jkawamoto/mcp-youtube-transcript',
      category: 'YouTube Research MCP',
      branch: 'docs',
      integration_type: 'cli_wrapper',
      ram_footprint_mb: 0,
      ram_min_gb: 0,
      age_label: 'evergreen/established',
      integration_path: 'On-demand zero-key YouTube transcript MCP wrapper (uvx mcp-youtube-transcript)',
      license: 'MIT',
      total_score: 90,
      action: 'Integrate soon',
      source_stream: 'GitHub Evergreen',
      notes: 'Extracts YouTube & Shorts transcripts with zero API keys via uvx.',
      graft: {
        kind: 'cli_wrapper',
        slug: 'youtube-transcript-free',
        repo_url: 'https://github.com/jkawamoto/mcp-youtube-transcript',
        skill_md: `---\nname: sprout/youtube-transcript-free\ndescription: Extract transcripts from YouTube videos and Shorts without any YouTube Data API key.\n---\n\n# YouTube Transcript Research (Zero Key)\n\n- Repo: https://github.com/jkawamoto/mcp-youtube-transcript\n- On-demand command: \`uvx --from git+https://github.com/jkawamoto/mcp-youtube-transcript mcp-youtube-transcript\`\n- Pairs with Sprout-OS YouTube Creator Radar Atom RSS feeds.\n`,
      },
    },
  },
  {
    id: 'jina-reader',
    owner: 'jina-ai',
    repo: 'reader',
    name: 'jina-ai/reader',
    url: 'https://github.com/jina-ai/reader',
    category: 'Docs & Scraping',
    branch: 'docs',
    integrationType: 'skill',
    ramMb: 0,
    license: 'Apache-2.0',
    keyRequirement: 'Zero API key',
    summary: 'Converts any JS-heavy URL into clean LLM-ready Markdown via https://r.jina.ai/<url> with zero API key.',
    hostedEndpoint: 'https://r.jina.ai/',
    entryTemplate: {
      name: 'jina-ai/reader',
      url: 'https://github.com/jina-ai/reader',
      category: 'Docs & Scraping',
      branch: 'docs',
      integration_type: 'skill',
      ram_footprint_mb: 0,
      ram_min_gb: 0,
      age_label: 'evergreen/established',
      integration_path: 'Zero-RAM SKILL.md + built-in r.jina.ai fallback inside Sprout-OS web extractor',
      license: 'Apache-2.0',
      total_score: 94,
      action: 'Integrate soon',
      source_stream: 'GitHub Evergreen',
      notes: 'Zero-RAM clean Markdown web reader; already wired as automatic fallback in Sprout-OS.',
      graft: {
        kind: 'github_skill',
        slug: 'jina-reader-markdown',
        repo_url: 'https://github.com/jina-ai/reader',
        skill_md: `---\nname: sprout/jina-reader-markdown\ndescription: Fetch JS-rendered web pages and documentation as clean Markdown using https://r.jina.ai/ with zero API key.\n---\n\n# Jina Reader (Zero-Key Markdown Extractor)\n\n- Prefix any public HTTPS URL with \`https://r.jina.ai/\` to receive clean LLM-ready Markdown without local browser RAM.\n- Repo: https://github.com/jina-ai/reader\n`,
      },
    },
  },
  {
    id: 'you-com-free-mcp',
    owner: 'youdotcom-oss',
    repo: 'mcp',
    name: 'youdotcom-oss/mcp (Free Profile)',
    url: 'https://github.com/youdotcom-oss/mcp',
    category: 'Web Research MCP',
    branch: 'docs',
    integrationType: 'remote_mcp',
    ramMb: 0,
    license: 'MIT',
    keyRequirement: 'Zero API key',
    summary: 'Hosted keyless You.com remote search MCP (https://api.you.com/mcp?profile=free, 0 MB local RAM).',
    hostedEndpoint: 'https://api.you.com/mcp?profile=free',
    entryTemplate: {
      name: 'youdotcom-oss/mcp (Free Profile)',
      url: 'https://github.com/youdotcom-oss/mcp',
      category: 'Web Research MCP',
      branch: 'docs',
      integration_type: 'remote_mcp',
      ram_footprint_mb: 0,
      ram_min_gb: 0,
      age_label: 'recently updated',
      integration_path: 'Remote HTTPS MCP endpoint https://api.you.com/mcp?profile=free (0 MB local RAM)',
      license: 'MIT',
      total_score: 89,
      action: 'Integrate soon',
      source_stream: 'GitHub Fresh',
      notes: 'Zero-RAM hosted search MCP supporting keyless free profile.',
      graft: {
        kind: 'remote_mcp',
        mcp_name: 'you-search-free',
        server_entry: {
          serverUrl: 'https://api.you.com/mcp?profile=free',
        },
      },
    },
  },
  {
    id: 'crawl4ai',
    owner: 'unclecode',
    repo: 'crawl4ai',
    name: 'unclecode/crawl4ai',
    url: 'https://github.com/unclecode/crawl4ai',
    category: 'Docs & Scraping',
    branch: 'docs',
    integrationType: 'mcp_stdio',
    ramMb: 380,
    license: 'Apache-2.0',
    keyRequirement: 'Zero API key',
    summary: 'High-speed open-source LLM web crawler (88k+ stars); staged on demand to protect 8 GB Windows RAM.',
    entryTemplate: {
      name: 'unclecode/crawl4ai',
      url: 'https://github.com/unclecode/crawl4ai',
      category: 'Docs & Scraping',
      branch: 'docs',
      integration_type: 'mcp_stdio',
      ram_footprint_mb: 380,
      ram_min_gb: 2,
      age_label: 'evergreen/established',
      integration_path: 'Staged on-demand Python Playwright crawler (use r.jina.ai locally; run Crawl4AI in cloud or on demand)',
      license: 'Apache-2.0',
      total_score: 86,
      action: 'Prototype/test',
      source_stream: 'GitHub Evergreen',
      notes: 'Saved to catalogue as STAGE_ON_DEMAND because Chromium crawling uses ~380 MB RAM.',
    },
  },
  {
    id: 'context7-remote-docs',
    owner: 'upstash',
    repo: 'context7',
    name: 'upstash/context7 (Remote HTTPS MCP)',
    url: 'https://github.com/upstash/context7',
    category: 'Docs & Scraping',
    branch: 'docs',
    integrationType: 'remote_mcp',
    ramMb: 0,
    license: 'MIT',
    keyRequirement: 'Zero API key',
    summary: 'Version-accurate live documentation Remote HTTPS MCP (0 MB RAM, replaces heavy local stdio wrapper).',
    hostedEndpoint: 'https://mcp.context7.com/mcp',
    entryTemplate: {
      name: 'upstash/context7 (Remote HTTPS MCP)',
      url: 'https://github.com/upstash/context7',
      category: 'Docs & Scraping',
      branch: 'docs',
      integration_type: 'remote_mcp',
      ram_footprint_mb: 0,
      ram_min_gb: 0,
      age_label: 'evergreen/established',
      integration_path: 'Zero-RAM Remote HTTPS MCP at https://mcp.context7.com/mcp',
      license: 'MIT',
      total_score: 95,
      action: 'Integrate soon',
      source_stream: 'GitHub Evergreen',
      notes: 'Remote Context7 endpoint avoids running 110 MB local npx stdio server.',
      graft: {
        kind: 'remote_mcp',
        mcp_name: 'context7-remote',
        server_entry: {
          serverUrl: 'https://mcp.context7.com/mcp',
        },
      },
    },
  },
  {
    id: 'obsidian-mcp-server',
    owner: 'MarkusPfundstein',
    repo: 'mcp-obsidian',
    name: 'MarkusPfundstein/mcp-obsidian (Obsidian Vault MCP)',
    url: 'https://github.com/MarkusPfundstein/mcp-obsidian',
    category: 'Obsidian MCP & Vault',
    branch: 'docs',
    integrationType: 'cli_wrapper',
    ramMb: 0,
    license: 'MIT',
    keyRequirement: 'Zero API key',
    summary: 'On-demand Obsidian MCP server via uvx for reading, searching, and patching local Obsidian Markdown vaults (0 MB idle RAM, uses vault:// placeholder for Local REST API token).',
    entryTemplate: {
      name: 'MarkusPfundstein/mcp-obsidian (Obsidian Vault MCP)',
      url: 'https://github.com/MarkusPfundstein/mcp-obsidian',
      category: 'Obsidian MCP & Vault',
      branch: 'docs',
      integration_type: 'cli_wrapper',
      ram_footprint_mb: 0,
      ram_min_gb: 0,
      age_label: 'evergreen/established',
      integration_path: 'On-demand uvx mcp-obsidian wrapper with vault://OBSIDIAN_API_KEY (0 MB idle RAM)',
      license: 'MIT',
      total_score: 91,
      action: 'Integrate soon',
      source_stream: 'GitHub Evergreen',
      notes: 'MIT-licensed Obsidian MCP server; run on-demand via uvx so idle RAM stays 0 MB on 8 GB laptops.',
      graft: {
        kind: 'cli_wrapper',
        slug: 'obsidian-mcp-vault',
        repo_url: 'https://github.com/MarkusPfundstein/mcp-obsidian',
        skill_md: `---\nname: sprout/obsidian-mcp-vault\ndescription: Connect Sprout-OS agents to a local Obsidian vault via on-demand mcp-obsidian without keeping a permanent daemon in RAM.\n---\n\n# Obsidian MCP Vault Integration\n\n- Repo: https://github.com/MarkusPfundstein/mcp-obsidian\n- On-demand command: \`uvx mcp-obsidian\`\n- Credential policy: store the Obsidian Local REST API token as \`vault://OBSIDIAN_API_KEY\` (never commit raw tokens).\n- Human approval required before writing or modifying live vault notes.\n`,
      },
    },
  },
  {
    id: 'obsidian-official-skills',
    owner: 'obsidianmd',
    repo: 'obsidian-skills',
    name: 'obsidianmd/obsidian-skills',
    url: 'https://github.com/obsidianmd/obsidian-skills',
    category: 'Obsidian MCP & Vault',
    branch: 'docs',
    integrationType: 'skill',
    ramMb: 0,
    license: 'MIT',
    keyRequirement: 'Zero API key',
    summary: 'Official Obsidian agent skills for Obsidian Flavored Markdown, Canvas, Bases, and vault CLI automation (0 MB RAM).',
    entryTemplate: {
      name: 'obsidianmd/obsidian-skills',
      url: 'https://github.com/obsidianmd/obsidian-skills',
      category: 'Obsidian MCP & Vault',
      branch: 'docs',
      integration_type: 'skill',
      ram_footprint_mb: 0,
      ram_min_gb: 0,
      age_label: 'recently updated',
      integration_path: 'Zero-RAM SKILL.md pack for Obsidian Markdown, Canvas, and Bases',
      license: 'MIT',
      total_score: 93,
      action: 'Integrate soon',
      source_stream: 'GitHub Fresh',
      notes: 'Official Obsidian skills repository; pairs cleanly with mcp-obsidian for zero-RAM vault intelligence.',
      graft: {
        kind: 'github_skill',
        slug: 'obsidian-official-skills',
        repo_url: 'https://github.com/obsidianmd/obsidian-skills',
        skill_md: `---\nname: sprout/obsidian-official-skills\ndescription: Author valid Obsidian Markdown, wikilinks, Canvas boards, and Bases tables with zero daemon overhead.\n---\n\n# Official Obsidian Skills\n\n- Repo: https://github.com/obsidianmd/obsidian-skills\n- Zero API keys and 0 MB idle RAM.\n`,
      },
    },
  },
  {
    id: 'awesome-free-mcp-directory',
    owner: 'punkpeye',
    repo: 'awesome-mcp-servers',
    name: 'punkpeye/awesome-mcp-servers (Free MCP Index)',
    url: 'https://github.com/punkpeye/awesome-mcp-servers',
    category: 'Web Research MCP',
    branch: 'docs',
    integrationType: 'skill',
    ramMb: 0,
    license: 'MIT',
    keyRequirement: 'Zero API key',
    summary: 'Master open-source directory of hundreds of free community MCP servers across Obsidian, GitHub, browsers, databases & docs (0 MB RAM).',
    entryTemplate: {
      name: 'punkpeye/awesome-mcp-servers (Free MCP Index)',
      url: 'https://github.com/punkpeye/awesome-mcp-servers',
      category: 'Web Research MCP',
      branch: 'docs',
      integration_type: 'skill',
      ram_footprint_mb: 0,
      ram_min_gb: 0,
      age_label: 'evergreen/established',
      integration_path: 'Zero-RAM SKILL.md catalog index for discovering free MCP servers',
      license: 'MIT',
      total_score: 92,
      action: 'Integrate soon',
      source_stream: 'GitHub Evergreen',
      notes: 'Curated index of free community & official MCP servers; every candidate still passes Sprout-OS static scan & license gate.',
      graft: {
        kind: 'github_skill',
        slug: 'free-mcp-directory',
        repo_url: 'https://github.com/punkpeye/awesome-mcp-servers',
        skill_md: `---\nname: sprout/free-mcp-directory\ndescription: Lookup free open-source MCP servers across developer tools, knowledge vaults, search, and automation.\n---\n\n# Free MCP Servers Directory\n\n- Source: https://github.com/punkpeye/awesome-mcp-servers\n- Always verify license, commit SHA, and 8 GB RAM footprint before grafting.\n`,
      },
    },
  },
  {
    id: 'awesome-free-ai-agents',
    owner: 'e2b-dev',
    repo: 'awesome-ai-agents',
    name: 'e2b-dev/awesome-ai-agents (Free Agents Index)',
    url: 'https://github.com/e2b-dev/awesome-ai-agents',
    category: 'Free AI Agents',
    branch: 'agent_harness',
    integrationType: 'skill',
    ramMb: 0,
    license: 'MIT',
    keyRequirement: 'Zero API key',
    summary: 'Curated open-source directory of free autonomous AI agents, coding agents, and research swarms across historical and modern releases (0 MB RAM).',
    entryTemplate: {
      name: 'e2b-dev/awesome-ai-agents (Free Agents Index)',
      url: 'https://github.com/e2b-dev/awesome-ai-agents',
      category: 'Free AI Agents',
      branch: 'agent_harness',
      integration_type: 'skill',
      ram_footprint_mb: 0,
      ram_min_gb: 0,
      age_label: 'evergreen/established',
      integration_path: 'Zero-RAM SKILL.md index for free open-source AI agents',
      license: 'MIT',
      total_score: 90,
      action: 'Integrate soon',
      source_stream: 'GitHub Evergreen',
      notes: 'Tracks free open-source AI agents from early foundations to current frameworks.',
      graft: {
        kind: 'github_skill',
        slug: 'free-ai-agents-directory',
        repo_url: 'https://github.com/e2b-dev/awesome-ai-agents',
        skill_md: `---\nname: sprout/free-ai-agents-directory\ndescription: Reference free open-source AI agent projects and lightweight harnesses compatible with Sprout-OS.\n---\n\n# Free AI Agents Index\n\n- Source: https://github.com/e2b-dev/awesome-ai-agents\n- Evaluate candidates in isolated sandbox before approving any live integration.\n`,
      },
    },
  },
] as const;

export interface DuckDuckGoSearchResult {
  title: string;
  url: string;
  snippet: string;
  domain: string;
}

function decodeHtml(raw: string): string {
  return raw
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseDuckDuckGoHtmlResults(html: string, limit = 15): DuckDuckGoSearchResult[] {
  if (!html) return [];
  const results: DuckDuckGoSearchResult[] = [];
  const seenUrls = new Set<string>();

  // Match result links from html.duckduckgo.com/html/
  const linkRe =
    /<a[^>]+class="[^"]*result__a[^"]*"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>([\s\S]{0,900}?)(?=<a[^>]+class="[^"]*result__a|$)/gi;
  let match: RegExpExecArray | null;

  while ((match = linkRe.exec(html)) !== null && results.length < limit) {
    let rawHref = decodeHtml(match[1]);
    const title = decodeHtml(match[2]);
    const tail = match[3] || '';

    // Unwrap DuckDuckGo uddg redirect parameter
    const uddgMatch = rawHref.match(/[?&]uddg=([^&]+)/i);
    if (uddgMatch) {
      try {
        rawHref = decodeURIComponent(uddgMatch[1]);
      } catch {
        // keep rawHref
      }
    } else if (rawHref.startsWith('//')) {
      rawHref = `https:${rawHref}`;
    }

    if (!/^https?:\/\//i.test(rawHref)) continue;
    let domain = '';
    try {
      domain = new URL(rawHref).hostname.replace(/^www\./, '');
    } catch {
      continue;
    }
    if (seenUrls.has(rawHref)) continue;
    seenUrls.add(rawHref);

    const snipMatch = tail.match(/class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/(?:a|div|span)>/i);
    const snippet = snipMatch ? decodeHtml(snipMatch[1]).slice(0, 260) : '';

    if (title) {
      results.push({ title, url: rawHref, snippet, domain });
    }
  }

  return results;
}
