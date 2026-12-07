import type {
  McpServerConfig,
  ProjectEntry,
  TreeFile,
  TreeNode,
  WorkspaceRuntimeState,
} from './types';

export type ApiKeyPolicy = 'zero_key' | 'necessary_key' | 'unnecessary_key';

export interface ApiKeyAssessment {
  policy: ApiKeyPolicy;
  label: string;
  reason: string;
  keyEnvHint?: string;
  zeroKeyAlternative?: string;
}

export interface ActiveMcpKeyAuditRow {
  serverName: string;
  transport: 'stdio' | 'remote';
  ramEstimateMb: number;
  policy: ApiKeyPolicy;
  label: string;
  reason: string;
  keyEnvHint?: string;
  zeroKeyAlternative?: string;
}

export interface ApiKeyHygieneSummary {
  zeroKeyCount: number;
  necessaryKeyCount: number;
  unnecessaryKeyCount: number;
  activeMcpRows: ActiveMcpKeyAuditRow[];
  activeUnnecessaryServers: string[];
  activeNecessaryServers: string[];
  activeZeroKeyServers: string[];
}

const KNOWN_ZERO_KEY_SERVERS = new Set([
  'git',
  'memory',
  'sequential-thinking',
  'context7',
  'playwright',
  'ruflo',
  'serena',
  'filesystem',
  'fetch',
  'sqlite',
  'api-anything',
  'ollama',
  'jcode-bridge',
]);

const KNOWN_NECESSARY_KEY_SERVERS: Record<string, { env: string; reason: string }> = {
  github: {
    env: 'GITHUB_TOKEN',
    reason: 'Necessary only for private repos, PRs, and higher GitHub API rate limits (use vault://GITHUB_TOKEN).',
  },
  '21st': {
    env: 'TWENTYFIRST_API_KEY',
    reason: 'Necessary when invoking the remote 21st.dev Magic UI generator endpoint (0 MB local RAM).',
  },
  slack: {
    env: 'SLACK_BOT_TOKEN',
    reason: 'Necessary for authenticated workspace messaging.',
  },
  notion: {
    env: 'NOTION_API_KEY',
    reason: 'Necessary for private Notion workspace access.',
  },
  linear: {
    env: 'LINEAR_API_KEY',
    reason: 'Necessary for private Linear issue sync.',
  },
};

const KNOWN_UNNECESSARY_KEY_SERVERS: Record<
  string,
  { env: string; reason: string; alternative: string }
> = {
  firecrawl: {
    env: 'FIRECRAWL_API_KEY',
    reason: 'Paid cloud scraping API key is unnecessary for standard docs & markdown fetching.',
    alternative: 'Use zero-key markitdown-cli (uvx markitdown), local fetch, or crawl4ai.',
  },
  'web-search': {
    env: 'SEARCH_API_KEY',
    reason: 'Metered search API key is unnecessary when keyless RSS/GitHub/DuckDuckGo/arXiv discovery suffices.',
    alternative: 'Use zero-key Sprout-OS Free Research feeds or local api-anything CLI.',
  },
  tavily: {
    env: 'TAVILY_API_KEY',
    reason: 'Paid search API key is redundant with zero-key web/docs fetchers.',
    alternative: 'Use zero-key context7 + markitdown-cli + built-in RSS/arXiv feeds.',
  },
  exa: {
    env: 'EXA_API_KEY',
    reason: 'Paid semantic search key is optional and replaceable for daily coding.',
    alternative: 'Use zero-key GitHub search + context7 docs + local Knowledge Graph.',
  },
  perplexity: {
    env: 'PERPLEXITY_API_KEY',
    reason: 'Paid wrapper API key duplicates free local research + keyless docs.',
    alternative: 'Use local Ollama + zero-key Free Research Addons.',
  },
  browserbase: {
    env: 'BROWSERBASE_API_KEY',
    reason: 'Paid cloud browser key is unnecessary when local Playwright runs free.',
    alternative: 'Use local Playwright CLI / chrome-devtools on demand.',
  },
  e2b: {
    env: 'E2B_API_KEY',
    reason: 'Paid remote sandbox key is unnecessary for local code-mode evaluation.',
    alternative: 'Use zero-key local Code Mode sandbox or srt sandbox runtime.',
  },
};

const EXPLICIT_ZERO_KEY_TEXT_RE =
  /\b(?:no\s+api\s+keys?|zero[\s-]+(?:api\s+)?key|no\s+cloud|keyless|100%\s+local|offline|free[\s-]+forever|no\s+key\s+needed)\b/i;

const UNNECESSARY_PAID_KEY_RE =
  /\b(?:firecrawl|tavily|exa[\s.-]?api|perplexity[\s_-]?api|serper|serpapi|browserbase|apify|brightdata|scrapingbee|openai[\s_-]?api[\s_-]?key\s+required|paid\s+api\s+only|subscription\s+required|credit\s+card\s+required)\b|(?<!\bno\s)\bcommercial\s+saas\b/i;

const NECESSARY_AUTH_KEY_RE =
  /\b(?:github[_\s-]?token|oauth|private\s+repo|personal\s+access\s+token|slack[_\s-]?token|notion[_\s-]?api|linear[_\s-]?api|jira[_\s-]?token|21st\.dev|stripe[_\s-]?key|aws[_\s-]?access|supabase[_\s-]?key)\b/i;

const GENERIC_API_KEY_MENTION_RE =
  /\b(?:api[\s_-]?key|bearer\s+token|secret\s+key|paid\s+tier|metered\s+api)\b/i;

export function assessMcpServerApiKey(
  serverName: string,
  cfg?: Partial<McpServerConfig>,
): ActiveMcpKeyAuditRow {
  const key = serverName.trim().toLowerCase();
  const transport: 'stdio' | 'remote' = cfg?.type === 'remote' ? 'remote' : 'stdio';
  const ramEstimateMb = Math.max(0, Math.trunc(Number(cfg?.ramEstimateMb ?? 0)));
  const combined = `${key} ${cfg?.serverUrl ?? ''} ${(cfg?.args ?? []).join(' ')}`.toLowerCase();

  if (KNOWN_UNNECESSARY_KEY_SERVERS[key]) {
    const meta = KNOWN_UNNECESSARY_KEY_SERVERS[key];
    return {
      serverName,
      transport,
      ramEstimateMb,
      policy: 'unnecessary_key',
      label: 'Unneeded Key',
      reason: meta.reason,
      keyEnvHint: meta.env,
      zeroKeyAlternative: meta.alternative,
    };
  }

  if (KNOWN_NECESSARY_KEY_SERVERS[key]) {
    const meta = KNOWN_NECESSARY_KEY_SERVERS[key];
    return {
      serverName,
      transport,
      ramEstimateMb,
      policy: 'necessary_key',
      label: 'Necessary Key',
      reason: meta.reason,
      keyEnvHint: meta.env,
    };
  }

  if (KNOWN_ZERO_KEY_SERVERS.has(key)) {
    return {
      serverName,
      transport,
      ramEstimateMb,
      policy: 'zero_key',
      label: 'Zero Key',
      reason: 'Runs locally or via public keyless endpoint with zero API keys.',
    };
  }

  if (UNNECESSARY_PAID_KEY_RE.test(combined)) {
    return {
      serverName,
      transport,
      ramEstimateMb,
      policy: 'unnecessary_key',
      label: 'Unneeded Key',
      reason: 'Uses a metered third-party API key that has free local/zero-key equivalents.',
      zeroKeyAlternative: 'Replace with a zero-key local CLI skill or open-source MCP.',
    };
  }

  if (NECESSARY_AUTH_KEY_RE.test(combined)) {
    return {
      serverName,
      transport,
      ramEstimateMb,
      policy: 'necessary_key',
      label: 'Necessary Key',
      reason: 'Requires personal service credentials via vault:// when explicitly enabled.',
    };
  }

  return {
    serverName,
    transport,
    ramEstimateMb,
    policy: 'zero_key',
    label: 'Zero Key',
    reason: 'No paid or external API key required.',
  };
}

export function assessCandidateApiKeyPolicy(
  entry: Pick<
    ProjectEntry,
    | 'canonical_id'
    | 'name'
    | 'url'
    | 'integration_type'
    | 'mcp_name'
    | 'license'
    | 'saas_only'
    | 'notes'
    | 'integration_path'
    | 'graft'
  >,
): ApiKeyAssessment {
  const itype = String(entry.integration_type || '').toLowerCase();
  const mcpKey = String(entry.mcp_name || '').trim().toLowerCase();
  const idLower = String(entry.canonical_id || '').toLowerCase();
  const nameLower = String(entry.name || '').toLowerCase();
  const textBlob = [
    entry.name,
    entry.canonical_id,
    entry.url,
    entry.notes,
    entry.integration_path,
    entry.graft?.skill_md,
  ]
    .filter(Boolean)
    .join(' ');

  if (entry.saas_only === true || itype === 'saas') {
    return {
      policy: 'unnecessary_key',
      label: 'Unneeded Key',
      reason: 'Commercial SaaS account/API key is unnecessary for local-first Sprout-OS workflows.',
      zeroKeyAlternative: 'Prefer open-source local skills, CLI wrappers, or Ollama.',
    };
  }

  if (mcpKey && KNOWN_UNNECESSARY_KEY_SERVERS[mcpKey]) {
    const meta = KNOWN_UNNECESSARY_KEY_SERVERS[mcpKey];
    return {
      policy: 'unnecessary_key',
      label: 'Unneeded Key',
      reason: meta.reason,
      keyEnvHint: meta.env,
      zeroKeyAlternative: meta.alternative,
    };
  }

  if (mcpKey && KNOWN_NECESSARY_KEY_SERVERS[mcpKey]) {
    const meta = KNOWN_NECESSARY_KEY_SERVERS[mcpKey];
    return {
      policy: 'necessary_key',
      label: 'Necessary Key',
      reason: meta.reason,
      keyEnvHint: meta.env,
    };
  }

  if (EXPLICIT_ZERO_KEY_TEXT_RE.test(textBlob)) {
    return {
      policy: 'zero_key',
      label: 'Zero Key',
      reason: 'Explicitly runs locally or keyless with zero API keys required.',
    };
  }

  if (
    UNNECESSARY_PAID_KEY_RE.test(textBlob) ||
    idLower.includes('firecrawl') ||
    nameLower.includes('firecrawl')
  ) {
    return {
      policy: 'unnecessary_key',
      label: 'Unneeded Key',
      reason: 'Depends on a paid/metered third-party API key that can be replaced by zero-key tools.',
      zeroKeyAlternative: 'Use markitdown-cli, local Playwright/fetch, or local Ollama.',
    };
  }

  if (
    itype === 'skill' ||
    itype === 'skill_md' ||
    itype === 'cli_wrapper' ||
    itype === 'local_model' ||
    itype === 'plugin' ||
    itype === 'router_backend'
  ) {
    if (NECESSARY_AUTH_KEY_RE.test(textBlob) && !textBlob.toLowerCase().includes('free')) {
      return {
        policy: 'necessary_key',
        label: 'Necessary Key',
        reason: 'Optional personal account token only when talking to a private remote service.',
      };
    }
    return {
      policy: 'zero_key',
      label: 'Zero Key',
      reason: 'Local skill, CLI wrapper, plugin, or model runs with zero API keys.',
    };
  }

  if (NECESSARY_AUTH_KEY_RE.test(textBlob)) {
    return {
      policy: 'necessary_key',
      label: 'Necessary Key',
      reason: 'Requires an authenticated token only for private/personal account operations (store via vault://).',
    };
  }

  if (
    GENERIC_API_KEY_MENTION_RE.test(textBlob) &&
    (itype === 'remote_mcp' || itype === 'stdio_mcp' || itype === 'gateway')
  ) {
    if (/free[\s-]+tier|no\s+card|openrouter\s+free|ollama|local/i.test(textBlob)) {
      return {
        policy: 'necessary_key',
        label: 'Necessary Key',
        reason: 'Free-tier provider token used only when explicitly routed (zero paid spend).',
      };
    }
    return {
      policy: 'unnecessary_key',
      label: 'Unneeded Key',
      reason: 'Requests an external API key without confirmed local necessity — review before enabling.',
      zeroKeyAlternative: 'Check if a zero-key local CLI or SKILL.md handles the same task.',
    };
  }

  return {
    policy: 'zero_key',
    label: 'Zero Key',
    reason: 'No external API key required.',
  };
}

export function buildApiKeyHygieneSummary(
  tree: Pick<TreeFile, 'nodes'>,
  runtimeState: Pick<WorkspaceRuntimeState, 'mcpServers'>,
): ApiKeyHygieneSummary {
  let zeroKeyCount = 0;
  let necessaryKeyCount = 0;
  let unnecessaryKeyCount = 0;

  for (const node of tree.nodes) {
    const policy = node.api_key_policy ?? 'zero_key';
    if (policy === 'zero_key') zeroKeyCount += 1;
    else if (policy === 'necessary_key') necessaryKeyCount += 1;
    else unnecessaryKeyCount += 1;
  }

  const activeMcpRows = Object.entries(runtimeState.mcpServers)
    .map(([name, cfg]) => assessMcpServerApiKey(name, cfg))
    .sort((a, b) => {
      const order: Record<ApiKeyPolicy, number> = {
        unnecessary_key: 0,
        necessary_key: 1,
        zero_key: 2,
      };
      return order[a.policy] - order[b.policy] || a.serverName.localeCompare(b.serverName);
    });

  return {
    zeroKeyCount,
    necessaryKeyCount,
    unnecessaryKeyCount,
    activeMcpRows,
    activeUnnecessaryServers: activeMcpRows
      .filter((r) => r.policy === 'unnecessary_key')
      .map((r) => r.serverName),
    activeNecessaryServers: activeMcpRows
      .filter((r) => r.policy === 'necessary_key')
      .map((r) => r.serverName),
    activeZeroKeyServers: activeMcpRows
      .filter((r) => r.policy === 'zero_key')
      .map((r) => r.serverName),
  };
}

export function pruneUnnecessaryKeyMcps(
  state: WorkspaceRuntimeState,
  nowMs = Date.now(),
): {
  nextState: WorkspaceRuntimeState;
  pruned: string[];
  freedRamMb: number;
} {
  const nowIso = new Date(nowMs).toISOString().replace(/\.\d{3}Z$/, 'Z');
  const nextActive: Record<string, McpServerConfig> = {};
  const nextDisabled: Record<string, McpServerConfig> = { ...state.mcpServersDisabled };
  const pruned: string[] = [];
  let freedRamMb = 0;

  for (const [name, cfg] of Object.entries(state.mcpServers)) {
    const assessment = assessMcpServerApiKey(name, cfg);
    if (assessment.policy === 'unnecessary_key') {
      nextDisabled[name] = {
        ...cfg,
        hibernatedAt: nowIso,
      };
      pruned.push(name);
      freedRamMb += cfg.ramEstimateMb || 0;
    } else {
      nextActive[name] = cfg;
    }
  }

  return {
    pruned,
    freedRamMb,
    nextState: {
      ...state,
      mcpServers: nextActive,
      mcpServersDisabled: nextDisabled,
    },
  };
}

export function getTreeNodeKeyPolicy(node: TreeNode): ApiKeyPolicy {
  return node.api_key_policy ?? 'zero_key';
}
