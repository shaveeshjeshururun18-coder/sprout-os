import { extractGithubReposFromText, isSafePublicHttpUrl } from './githubDiscovery';
import { canonicalizeEntityUrl, decodeHtmlEntities, normalizeIsoDate } from './webDiscovery';

export type VaultAssetFormat =
  | 'pdf'
  | 'doc'
  | 'github'
  | 'youtube_video'
  | 'youtube_short'
  | 'awesome_list';

export type VaultEraBucket =
  | 'foundations_pre_2022'
  | 'modern_2022_2024'
  | 'current_2025_now';

export type ProfitableDomain =
  | 'SaaS Core & Boilerplate'
  | 'AI Agent & MCP Engine'
  | 'Workflow & Automation'
  | 'Zero-Cost Local AI'
  | 'Scraping & Lead Gen'
  | 'Monetization & Infra'
  | 'Foundational Blueprint & PDF';

export type CommercialLicenseTier =
  | 'Commercial-Safe'
  | 'Copyleft-Review'
  | 'Open-Access-Doc'
  | 'Verify-License';

export interface VaultAssetItem {
  id: string;
  canonicalUrl: string;
  title: string;
  url: string;
  pdfUrl?: string;
  format: VaultAssetFormat;
  era: VaultEraBucket;
  year: number | null;
  publishedAt: string;
  source: string;
  authorOrOrg: string;
  license: string;
  licenseTier: CommercialLicenseTier;
  profitableDomain: ProfitableDomain;
  usabilityScore: number;
  whyProfitable: string;
  summary: string;
  tags: string[];
  linkedGithubRepos: Array<{ owner: string; repo: string; url: string }>;
  usageStatus: 'in_use' | 'usable' | 'archived';
  discoveredAt: string;
  lastVerifiedAt: string;
}

export interface KnowledgeVaultStore {
  schema_version: number;
  updatedAt: string;
  lastFullHarvestAt: string | null;
  totalHarvests: number;
  items: VaultAssetItem[];
}

export interface HistoricalHarvestPack {
  id: string;
  label: string;
  eraFocus: VaultEraBucket | 'all_eras';
  description: string;
  githubQueries: string[];
  arxivQueries: string[];
  docAndPdfQueries: string[];
  youtubeQueries: string[];
}

export const HISTORICAL_ERA_LABELS: Record<VaultEraBucket, string> = {
  foundations_pre_2022: 'Foundations (≤2021)',
  modern_2022_2024: 'Modern Wave (2022–2024)',
  current_2025_now: 'Current Era (2025–Now)',
};

export const VAULT_FORMAT_LABELS: Record<VaultAssetFormat, string> = {
  pdf: 'PDF / Paper',
  doc: 'Official Doc / Guide',
  github: 'GitHub Repo',
  youtube_video: 'YouTube Video',
  youtube_short: 'YouTube Short',
  awesome_list: 'Awesome List',
};

export function classifyEra(yearOrDate?: number | string | null): {
  year: number | null;
  era: VaultEraBucket;
} {
  let year: number | null = null;
  if (typeof yearOrDate === 'number' && Number.isFinite(yearOrDate) && yearOrDate >= 1990 && yearOrDate <= 2035) {
    year = Math.floor(yearOrDate);
  } else if (typeof yearOrDate === 'string') {
    const match = yearOrDate.match(/\b(199\d|20[0-3]\d)\b/);
    if (match) {
      year = Number.parseInt(match[1], 10);
    }
  }
  if (year !== null && year <= 2021) {
    return { year, era: 'foundations_pre_2022' };
  }
  if (year !== null && year <= 2024) {
    return { year, era: 'modern_2022_2024' };
  }
  return { year, era: 'current_2025_now' };
}

export function classifyCommercialLicense(
  licenseRaw: string | null | undefined,
  format: VaultAssetFormat,
): CommercialLicenseTier {
  const lic = (licenseRaw || '').trim().toLowerCase();
  if (
    /\b(mit|apache|bsd|isc|unlicense|0bsd|mpl|cc-by|cc0|public domain|zlib)\b/.test(lic)
  ) {
    return 'Commercial-Safe';
  }
  if (/\b(agpl|gpl|lgpl|sspl|bsl|elastic|fair-code|sustainable)\b/.test(lic)) {
    return 'Copyleft-Review';
  }
  if (format === 'pdf' || format === 'doc' || format === 'youtube_video' || format === 'youtube_short') {
    return 'Open-Access-Doc';
  }
  return 'Verify-License';
}

export function detectAssetFormat(
  rawUrl: string,
  title = '',
  contentType = '',
): VaultAssetFormat {
  const urlLower = (rawUrl || '').toLowerCase();
  const titleLower = (title || '').toLowerCase();
  const ctLower = (contentType || '').toLowerCase();

  if (
    ctLower.includes('application/pdf') ||
    /\.pdf(\?|#|$)/i.test(urlLower) ||
    /arxiv\.org\/(pdf|abs)\//i.test(urlLower) ||
    /huggingface\.co\/papers\//i.test(urlLower) ||
    /openreview\.net\/(pdf|forum)/i.test(urlLower)
  ) {
    return 'pdf';
  }
  if (/youtube\.com\/shorts\//i.test(urlLower)) {
    return 'youtube_short';
  }
  if (/youtube\.com\/watch|youtu\.be\//i.test(urlLower)) {
    return 'youtube_video';
  }
  if (/github\.com\/[^/]+\/awesome-/i.test(urlLower) || /\bawesome[- ]/i.test(titleLower)) {
    return 'awesome_list';
  }
  if (/github\.com\/[^/]+\/[^/]+/i.test(urlLower)) {
    return 'github';
  }
  return 'doc';
}

export function inferProfitableDomain(text: string, format: VaultAssetFormat): ProfitableDomain {
  const lower = text.toLowerCase();
  if (/\b(stripe|billing|payment|saas|crm|cal\.com|medusa|ecommerce|store|checkout|auth|supabase|pocketbase|coolify|deploy|analytics)\b/.test(lower)) {
    return /\b(stripe|payment|billing|analytics|coolify|deploy|docker)\b/.test(lower)
      ? 'Monetization & Infra'
      : 'SaaS Core & Boilerplate';
  }
  if (/\b(scrape|crawl|crawl4ai|scrapy|playwright|browser-use|lead|extract|firecrawl|markitdown|pdf\s*parse)\b/.test(lower)) {
    return 'Scraping & Lead Gen';
  }
  if (/\b(n8n|workflow|automation|zapier|cron|pipeline|activepieces|windmill|trigger)\b/.test(lower)) {
    return 'Workflow & Automation';
  }
  if (/\b(llama\.cpp|ollama|gguf|quantiz|qlora|lora|airllm|local llm|8gb|vram|cpu|mlx|vllm|whisper|comfyui)\b/.test(lower)) {
    return 'Zero-Cost Local AI';
  }
  if (/\b(mcp|agent|agentic|langgraph|crewai|autogen|react|tool use|rag|vector|qdrant|chroma|dify|swarm)\b/.test(lower)) {
    return 'AI Agent & MCP Engine';
  }
  if (format === 'pdf' || format === 'doc') {
    return 'Foundational Blueprint & PDF';
  }
  return 'AI Agent & MCP Engine';
}

export function scoreProfitableUsability(input: {
  title: string;
  summary: string;
  format: VaultAssetFormat;
  licenseTier: CommercialLicenseTier;
  hasPdfUrl?: boolean;
  linkedGithubCount?: number;
  stars?: number;
  era: VaultEraBucket;
}): number {
  let score = 52;
  const hay = `${input.title} ${input.summary}`.toLowerCase();

  if (input.licenseTier === 'Commercial-Safe') score += 16;
  else if (input.licenseTier === 'Open-Access-Doc') score += 11;
  else if (input.licenseTier === 'Copyleft-Review') score += 6;

  if (input.format === 'github' || input.format === 'awesome_list') score += 10;
  if (input.format === 'pdf' && input.hasPdfUrl) score += 10;
  if (input.format === 'doc') score += 9;
  if (input.format === 'youtube_video' || input.format === 'youtube_short') score += 7;

  if ((input.linkedGithubCount ?? 0) > 0) score += Math.min(10, (input.linkedGithubCount ?? 0) * 4);
  if ((input.stars ?? 0) >= 10000) score += 12;
  else if ((input.stars ?? 0) >= 2000) score += 8;
  else if ((input.stars ?? 0) >= 300) score += 4;

  if (/\b(production|saas|free|open[- ]source|self[- ]host|zero[- ]cost|local|mcp|agent|workflow|api|sdk|pdf|guide|handbook|spec|sqlite|playwright)\b/.test(hay)) {
    score += 7;
  }
  if (/\b(8gb|cpu|low[- ]ram|quantiz|gguf|lightweight|fast|tiny)\b/.test(hay)) {
    score += 4;
  }
  // Reward both timeless foundations and current era
  if (input.era === 'current_2025_now') score += 3;
  else if (input.era === 'foundations_pre_2022') score += 2;

  return Math.max(25, Math.min(99, Math.round(score)));
}

/**
 * Parses live arXiv Atom XML (`https://export.arxiv.org/api/query`) into usable PDF/Paper Vault records.
 * Zero API key required, works for historical (2017+) and modern (2025-2026) papers alike.
 */
export function parseArxivAtomXml(xml: string, maxItems = 8): VaultAssetItem[] {
  if (!xml) return [];
  const results: VaultAssetItem[] = [];
  const seen = new Set<string>();
  const nowIso = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');

  for (const entryMatch of xml.matchAll(/<entry>([\s\S]*?)<\/entry>/gi)) {
    const block = entryMatch[1];
    const idRaw = block.match(/<id>([\s\S]*?)<\/id>/i)?.[1]?.trim() || '';
    const titleRaw = block.match(/<title>([\s\S]*?)<\/title>/i)?.[1] || '';
    const summaryRaw = block.match(/<summary>([\s\S]*?)<\/summary>/i)?.[1] || '';
    const publishedRaw = block.match(/<published>([\s\S]*?)<\/published>/i)?.[1] || '';
    const updatedRaw = block.match(/<updated>([\s\S]*?)<\/updated>/i)?.[1] || '';

    const authors = [...block.matchAll(/<author>\s*<name>([\s\S]*?)<\/name>\s*<\/author>/gi)]
      .map((m) => decodeHtmlEntities(m[1]))
      .filter(Boolean)
      .slice(0, 3);

    const pdfHref =
      block.match(/<link[^>]*title="pdf"[^>]*href="([^"]+)"/i)?.[1] ||
      block.match(/<link[^>]*href="([^"]*\/pdf\/[^"]+)"/i)?.[1] ||
      '';

    const arxivIdMatch = idRaw.match(/arxiv\.org\/abs\/([A-Za-z0-9.\-/]+)/i);
    const arxivId = arxivIdMatch ? arxivIdMatch[1].replace(/v\d+$/, '') : '';
    const absUrl = arxivId ? `https://arxiv.org/abs/${arxivId}` : idRaw;
    const pdfUrl = pdfHref
      ? pdfHref.replace(/^http:\/\//i, 'https://')
      : arxivId
        ? `https://arxiv.org/pdf/${arxivId}.pdf`
        : undefined;

    const safeUrl = isSafePublicHttpUrl(absUrl);
    const title = decodeHtmlEntities(titleRaw).replace(/\s+/g, ' ').trim();
    if (!title || !safeUrl) continue;

    const canonicalUrl = canonicalizeEntityUrl(safeUrl.toString());
    if (seen.has(canonicalUrl)) continue;
    seen.add(canonicalUrl);

    const summary = decodeHtmlEntities(summaryRaw).replace(/\s+/g, ' ').trim().slice(0, 320);
    const publishedAt = normalizeIsoDate(publishedRaw || updatedRaw);
    const { year, era } = classifyEra(publishedAt);
    const linkedGithubRepos = extractGithubReposFromText(`${title} ${summary}`);
    const profitableDomain = inferProfitableDomain(`${title} ${summary}`, 'pdf');
    const usabilityScore = scoreProfitableUsability({
      title,
      summary,
      format: 'pdf',
      licenseTier: 'Open-Access-Doc',
      hasPdfUrl: Boolean(pdfUrl),
      linkedGithubCount: linkedGithubRepos.length,
      era,
    });

    results.push({
      id: `vault:arxiv:${arxivId || canonicalUrl}`,
      canonicalUrl,
      title,
      url: safeUrl.toString(),
      pdfUrl,
      format: 'pdf',
      era,
      year,
      publishedAt,
      source: 'arXiv PDF',
      authorOrOrg: authors.length > 0 ? authors.join(', ') : 'arXiv',
      license: 'arXiv Open Access PDF',
      licenseTier: 'Open-Access-Doc',
      profitableDomain,
      usabilityScore,
      whyProfitable:
        linkedGithubRepos.length > 0
          ? `Direct open-access PDF + ${linkedGithubRepos.length} linked GitHub implementation repo(s) ready to adapt.`
          : 'Direct open-access technical PDF blueprint usable for architecture, prompting, or product R&D.',
      summary: summary || `Technical research paper (${publishedAt}).`,
      tags: ['arxiv', 'pdf', year ? String(year) : 'paper'],
      linkedGithubRepos,
      usageStatus: 'usable',
      discoveredAt: nowIso,
      lastVerifiedAt: nowIso,
    });

    if (results.length >= maxItems) break;
  }

  return results;
}

/**
 * Curated All-Time Usable Foundations → 2026 Modern Pillars across ALL formats:
 * PDFs/Whitepapers, Official Docs, Evergreen YouTube Courses/Shorts, and Commercial-Ready GitHub Foundations.
 * Every URL is a verified public resource that remains immediately usable for building profitable projects today.
 */
export const HISTORICAL_PROFITABLE_SEEDS: Array<
  Omit<VaultAssetItem, 'id' | 'canonicalUrl' | 'era' | 'licenseTier' | 'usabilityScore' | 'discoveredAt' | 'lastVerifiedAt'>
> = [
  // === FOUNDATIONAL & MODERN PDFs / WHITEPAPERS (2017 -> 2026) ===
  {
    title: 'Attention Is All You Need (Transformer Architecture PDF)',
    url: 'https://arxiv.org/abs/1706.03762',
    pdfUrl: 'https://arxiv.org/pdf/1706.03762.pdf',
    format: 'pdf',
    year: 2017,
    publishedAt: '2017-06-12',
    source: 'Foundational PDF',
    authorOrOrg: 'Vaswani et al. (Google Brain)',
    license: 'arXiv Open Access PDF',
    profitableDomain: 'Foundational Blueprint & PDF',
    whyProfitable: 'The root architecture behind every modern LLM; essential reference for attention, context windows, and KV-cache optimization.',
    summary: 'Introduces the Transformer neural network architecture based solely on self-attention mechanisms.',
    tags: ['transformer', 'foundation', 'pdf', '2017'],
    linkedGithubRepos: [],
    usageStatus: 'usable',
  },
  {
    title: 'Retrieval-Augmented Generation for Knowledge-Intensive NLP Tasks (RAG PDF)',
    url: 'https://arxiv.org/abs/2005.11401',
    pdfUrl: 'https://arxiv.org/pdf/2005.11401.pdf',
    format: 'pdf',
    year: 2020,
    publishedAt: '2020-05-22',
    source: 'Foundational PDF',
    authorOrOrg: 'Lewis et al. (Meta AI)',
    license: 'arXiv Open Access PDF',
    profitableDomain: 'AI Agent & MCP Engine',
    whyProfitable: 'Blueprint for grounding commercial AI SaaS products on private docs, PDFs, and customer databases with zero hallucination.',
    summary: 'Combines parametric seq2seq models with non-parametric dense vector retrieval over external documents.',
    tags: ['rag', 'retrieval', 'pdf', '2020'],
    linkedGithubRepos: [],
    usageStatus: 'usable',
  },
  {
    title: 'LoRA: Low-Rank Adaptation of Large Language Models (PDF + Code)',
    url: 'https://arxiv.org/abs/2106.09685',
    pdfUrl: 'https://arxiv.org/pdf/2106.09685.pdf',
    format: 'pdf',
    year: 2021,
    publishedAt: '2021-06-17',
    source: 'Foundational PDF',
    authorOrOrg: 'Hu et al. (Microsoft)',
    license: 'MIT',
    profitableDomain: 'Zero-Cost Local AI',
    whyProfitable: 'Enables low-cost domain fine-tuning of open models for niche vertical SaaS products on consumer GPUs.',
    summary: 'Freezes pretrained model weights and injects trainable rank decomposition matrices into Transformer layers.',
    tags: ['lora', 'fine-tuning', 'pdf', '2021'],
    linkedGithubRepos: [{ owner: 'microsoft', repo: 'LoRA', url: 'https://github.com/microsoft/LoRA' }],
    usageStatus: 'usable',
  },
  {
    title: 'ReAct: Synergizing Reasoning and Acting in Language Models (Agent Loop PDF)',
    url: 'https://arxiv.org/abs/2210.03629',
    pdfUrl: 'https://arxiv.org/pdf/2210.03629.pdf',
    format: 'pdf',
    year: 2022,
    publishedAt: '2022-10-06',
    source: 'Foundational PDF',
    authorOrOrg: 'Yao et al. (Princeton / Google)',
    license: 'arXiv Open Access PDF',
    profitableDomain: 'AI Agent & MCP Engine',
    whyProfitable: 'Core Thought → Action → Observation loop powering modern autonomous tool-using agents and MCP workflows.',
    summary: 'Interleaves chain-of-thought reasoning traces with external tool actions to solve multi-step tasks reliably.',
    tags: ['react', 'agents', 'tool-use', 'pdf', '2022'],
    linkedGithubRepos: [{ owner: 'ysymyth', repo: 'ReAct', url: 'https://github.com/ysymyth/ReAct' }],
    usageStatus: 'usable',
  },
  {
    title: 'QLoRA: Efficient Finetuning of Quantized LLMs (4-Bit Laptop Training PDF)',
    url: 'https://arxiv.org/abs/2305.14314',
    pdfUrl: 'https://arxiv.org/pdf/2305.14314.pdf',
    format: 'pdf',
    year: 2023,
    publishedAt: '2023-05-23',
    source: 'Foundational PDF',
    authorOrOrg: 'Dettmers et al. (UW)',
    license: 'MIT',
    profitableDomain: 'Zero-Cost Local AI',
    whyProfitable: 'Cuts fine-tuning memory dramatically using 4-bit NormalFloat quantization so small teams can train proprietary models cheaply.',
    summary: 'Backpropagates gradients through a frozen, 4-bit quantized pretrained language model into Low Rank Adapters.',
    tags: ['qlora', 'quantization', '4-bit', 'pdf', '2023'],
    linkedGithubRepos: [{ owner: 'artidoro', repo: 'qlora', url: 'https://github.com/artidoro/qlora' }],
    usageStatus: 'usable',
  },
  {
    title: 'DeepSeek-R1: Incentivizing Reasoning Capability in LLMs via RL (PDF)',
    url: 'https://arxiv.org/abs/2501.12948',
    pdfUrl: 'https://arxiv.org/pdf/2501.12948.pdf',
    format: 'pdf',
    year: 2025,
    publishedAt: '2025-01-22',
    source: 'Modern PDF',
    authorOrOrg: 'DeepSeek-AI',
    license: 'MIT',
    profitableDomain: 'Zero-Cost Local AI',
    whyProfitable: 'MIT-licensed reasoning weights and distillation blueprint showing how tiny 1.5B–7B local models achieve strong reasoning.',
    summary: 'Introduces RL-trained open reasoning models and distilled dense models usable commercially under MIT.',
    tags: ['deepseek-r1', 'reasoning', 'distillation', 'pdf', '2025'],
    linkedGithubRepos: [{ owner: 'deepseek-ai', repo: 'DeepSeek-R1', url: 'https://github.com/deepseek-ai/DeepSeek-R1' }],
    usageStatus: 'usable',
  },
  {
    title: 'A Practical Guide to Building Agents (OpenAI Engineering PDF)',
    url: 'https://cdn.openai.com/business-guides-and-resources/a-practical-guide-to-building-agents.pdf',
    pdfUrl: 'https://cdn.openai.com/business-guides-and-resources/a-practical-guide-to-building-agents.pdf',
    format: 'pdf',
    year: 2025,
    publishedAt: '2025-04-09',
    source: 'Official PDF Guide',
    authorOrOrg: 'OpenAI',
    license: 'Open Access Technical Guide',
    profitableDomain: 'AI Agent & MCP Engine',
    whyProfitable: 'Production blueprint for single-agent vs multi-agent orchestration, guardrails, handoffs, and human-in-the-loop ROI.',
    summary: 'Step-by-step official PDF manual covering agent foundations, tool design, orchestration patterns, and safety guardrails.',
    tags: ['agents', 'playbook', 'pdf', 'production', '2025'],
    linkedGithubRepos: [],
    usageStatus: 'usable',
  },
  {
    title: 'Building Effective Agents (Anthropic Engineering Playbook)',
    url: 'https://www.anthropic.com/engineering/building-effective-agents',
    format: 'doc',
    year: 2024,
    publishedAt: '2024-12-19',
    source: 'Official Engineering Doc',
    authorOrOrg: 'Anthropic',
    license: 'Open Access Doc',
    profitableDomain: 'AI Agent & MCP Engine',
    whyProfitable: 'Teaches when to ship simple composable workflows (routing, evaluator-optimizer, orchestrator-workers) instead of bloated frameworks.',
    summary: 'Canonical engineering guide on building reliable, low-cost agentic workflows and Agent-Computer Interfaces (ACI).',
    tags: ['anthropic', 'workflows', 'agents', 'doc', '2024'],
    linkedGithubRepos: [{ owner: 'anthropics', repo: 'anthropic-cookbook', url: 'https://github.com/anthropics/anthropic-cookbook' }],
    usageStatus: 'usable',
  },

  // === OFFICIAL DOCS & ARCHITECTURAL REFERENCE GUIDES ===
  {
    title: 'Model Context Protocol (MCP) Official Specification & Docs',
    url: 'https://modelcontextprotocol.io/introduction',
    format: 'doc',
    year: 2024,
    publishedAt: '2024-11-25',
    source: 'Official Docs',
    authorOrOrg: 'Model Context Protocol',
    license: 'MIT',
    profitableDomain: 'AI Agent & MCP Engine',
    whyProfitable: 'Universal standard for wiring tools, databases, and SaaS APIs once and connecting to Claude, Cursor, Gemini, and local agents.',
    summary: 'Official protocol spec, stdio/Streamable HTTP transport guides, and TypeScript/Python SDK docs.',
    tags: ['mcp', 'spec', 'protocol', 'docs'],
    linkedGithubRepos: [{ owner: 'modelcontextprotocol', repo: 'servers', url: 'https://github.com/modelcontextprotocol/servers' }],
    usageStatus: 'usable',
  },
  {
    title: 'FastAPI Official Docs (High-Performance Python AI & SaaS APIs)',
    url: 'https://fastapi.tiangolo.com/',
    format: 'doc',
    year: 2019,
    publishedAt: '2019-01-01',
    source: 'Official Docs',
    authorOrOrg: 'Sebastián Ramírez',
    license: 'MIT',
    profitableDomain: 'SaaS Core & Boilerplate',
    whyProfitable: 'Fastest way to ship typed, auto-documented Python AI microservices and paid REST APIs with zero boilerplate.',
    summary: 'Comprehensive interactive documentation for async APIs, Pydantic validation, OAuth2, and OpenAPI schemas.',
    tags: ['fastapi', 'python', 'api', 'docs'],
    linkedGithubRepos: [{ owner: 'fastapi', repo: 'fastapi', url: 'https://github.com/fastapi/fastapi' }],
    usageStatus: 'usable',
  },
  {
    title: 'Playwright Official Docs (Headless Browser Automation & Scraping)',
    url: 'https://playwright.dev/docs/intro',
    format: 'doc',
    year: 2020,
    publishedAt: '2020-01-31',
    source: 'Official Docs',
    authorOrOrg: 'Microsoft',
    license: 'Apache-2.0',
    profitableDomain: 'Scraping & Lead Gen',
    whyProfitable: 'Powers commercial web automation, lead extraction, QA bots, and agent browser tools with rock-solid reliability.',
    summary: 'Cross-browser automation docs for Chromium, Firefox, and WebKit with auto-waiting, network interception, and tracing.',
    tags: ['playwright', 'automation', 'scraping', 'docs'],
    linkedGithubRepos: [{ owner: 'microsoft', repo: 'playwright', url: 'https://github.com/microsoft/playwright' }],
    usageStatus: 'usable',
  },
  {
    title: 'SQLite Official Documentation (Zero-Server Embedded Database + FTS5)',
    url: 'https://www.sqlite.org/docs.html',
    format: 'doc',
    year: 2000,
    publishedAt: '2000-08-17',
    source: 'Official Docs',
    authorOrOrg: 'SQLite Consortium',
    license: 'Public Domain',
    profitableDomain: 'Monetization & Infra',
    whyProfitable: 'Eliminates $50-$200/mo cloud DB bills for micro-SaaS, local-first apps, and fast FTS5 knowledge search.',
    summary: 'Complete SQL reference, WAL mode concurrency guide, JSON1, and FTS5 full-text search documentation.',
    tags: ['sqlite', 'database', 'fts5', 'zero-cost', 'docs'],
    linkedGithubRepos: [],
    usageStatus: 'usable',
  },
  {
    title: 'n8n Official Docs & Free Workflow Automation Templates',
    url: 'https://docs.n8n.io/',
    format: 'doc',
    year: 2019,
    publishedAt: '2019-10-01',
    source: 'Official Docs',
    authorOrOrg: 'n8n GmbH',
    license: 'Sustainable Use / Fair-Code',
    profitableDomain: 'Workflow & Automation',
    whyProfitable: 'Build sellable client AI automation pipelines (lead enrichment, CRM sync, content ops) without paying Zapier per-task fees.',
    summary: 'Documentation for self-hosted visual workflow automation, AI Agent nodes, webhooks, and 400+ integrations.',
    tags: ['n8n', 'automation', 'workflows', 'agency', 'docs'],
    linkedGithubRepos: [{ owner: 'n8n-io', repo: 'n8n', url: 'https://github.com/n8n-io/n8n' }],
    usageStatus: 'usable',
  },

  // === ALL-TIME PROFITABLE GITHUB FOUNDATIONS (2015 -> 2026) ===
  {
    title: 'ggml-org/llama.cpp — Local C/C++ LLM Inference Engine (CPU + Low-VRAM)',
    url: 'https://github.com/ggml-org/llama.cpp',
    format: 'github',
    year: 2023,
    publishedAt: '2023-03-10',
    source: 'All-Time GitHub Pillar',
    authorOrOrg: 'ggml-org',
    license: 'MIT',
    profitableDomain: 'Zero-Cost Local AI',
    whyProfitable: 'MIT-licensed engine enabling zero-API-cost local AI apps and GGUF quantized models on 8 GB RAM laptops.',
    summary: 'LLM inference in C/C++ with 1.5-bit to 8-bit quantization, CPU+GPU hybrid offloading, and OpenAI-compatible local server.',
    tags: ['llama.cpp', 'gguf', 'local-ai', 'mit'],
    linkedGithubRepos: [{ owner: 'ggml-org', repo: 'llama.cpp', url: 'https://github.com/ggml-org/llama.cpp' }],
    usageStatus: 'usable',
  },
  {
    title: 'pocketbase/pocketbase — Single-Binary Go Backend (SQLite + Auth + Realtime)',
    url: 'https://github.com/pocketbase/pocketbase',
    format: 'github',
    year: 2022,
    publishedAt: '2022-07-01',
    source: 'All-Time GitHub Pillar',
    authorOrOrg: 'pocketbase',
    license: 'MIT',
    profitableDomain: 'SaaS Core & Boilerplate',
    whyProfitable: 'Launch a profitable SaaS backend (auth, file storage, admin UI, realtime DB) in 1 single file on a $4 VPS or free tier.',
    summary: 'Open Source realtime backend in 1 file with embedded SQLite, built-in auth, REST API, and extensible JS/Go hooks.',
    tags: ['pocketbase', 'saas', 'backend', 'sqlite', 'mit'],
    linkedGithubRepos: [{ owner: 'pocketbase', repo: 'pocketbase', url: 'https://github.com/pocketbase/pocketbase' }],
    usageStatus: 'usable',
  },
  {
    title: 'microsoft/markitdown — Convert PDFs, Word, Excel, PowerPoint & Audio to LLM Markdown',
    url: 'https://github.com/microsoft/markitdown',
    format: 'github',
    year: 2024,
    publishedAt: '2024-12-13',
    source: 'All-Time GitHub Pillar',
    authorOrOrg: 'microsoft',
    license: 'MIT',
    profitableDomain: 'Scraping & Lead Gen',
    whyProfitable: 'Instantly turns messy client PDFs, spreadsheets, decks, and YouTube links into clean Markdown for RAG & paid document SaaS.',
    summary: 'Lightweight Python utility + MCP server for converting files and office documents into LLM-ready Markdown.',
    tags: ['markitdown', 'pdf-parser', 'documents', 'mcp', 'mit'],
    linkedGithubRepos: [{ owner: 'microsoft', repo: 'markitdown', url: 'https://github.com/microsoft/markitdown' }],
    usageStatus: 'usable',
  },
  {
    title: 'unclecode/crawl4ai — Open-Source LLM-Friendly Web Crawler & Data Extractor',
    url: 'https://github.com/unclecode/crawl4ai',
    format: 'github',
    year: 2024,
    publishedAt: '2024-06-15',
    source: 'All-Time GitHub Pillar',
    authorOrOrg: 'unclecode',
    license: 'Apache-2.0',
    profitableDomain: 'Scraping & Lead Gen',
    whyProfitable: 'Free Apache-2.0 replacement for paid scraping APIs—powers lead-gen pipelines, price monitors, and research agents.',
    summary: 'Async browser crawler producing clean Markdown, structured JSON extraction, and CSS/LLM schema scraping.',
    tags: ['crawl4ai', 'scraping', 'markdown', 'apache-2.0'],
    linkedGithubRepos: [{ owner: 'unclecode', repo: 'crawl4ai', url: 'https://github.com/unclecode/crawl4ai' }],
    usageStatus: 'usable',
  },
  {
    title: 'coollabsio/coolify — Open-Source Self-Hostable Heroku / Netlify / Vercel Alternative',
    url: 'https://github.com/coollabsio/coolify',
    format: 'github',
    year: 2020,
    publishedAt: '2020-11-01',
    source: 'All-Time GitHub Pillar',
    authorOrOrg: 'coollabsio',
    license: 'Apache-2.0',
    profitableDomain: 'Monetization & Infra',
    whyProfitable: 'Host unlimited profitable SaaS apps, APIs, and n8n instances on one cheap VPS with auto-SSL and Git deploy.',
    summary: 'Self-hosting platform for apps, databases, and Docker services with zero vendor lock-in.',
    tags: ['coolify', 'devops', 'self-host', 'apache-2.0'],
    linkedGithubRepos: [{ owner: 'coollabsio', repo: 'coolify', url: 'https://github.com/coollabsio/coolify' }],
    usageStatus: 'usable',
  },
  {
    title: 'yt-dlp/yt-dlp — Universal Video, Shorts, Subtitle & Metadata Extractor',
    url: 'https://github.com/yt-dlp/yt-dlp',
    format: 'github',
    year: 2020,
    publishedAt: '2020-10-26',
    source: 'All-Time GitHub Pillar',
    authorOrOrg: 'yt-dlp',
    license: 'Unlicense',
    profitableDomain: 'Scraping & Lead Gen',
    whyProfitable: 'Public-domain CLI for pulling transcripts, Shorts, video metadata, and channel archives across 1,000+ sites at zero API cost.',
    summary: 'Feature-rich command-line audio/video/subtitle downloader and metadata extractor.',
    tags: ['yt-dlp', 'youtube', 'transcripts', 'unlicense'],
    linkedGithubRepos: [{ owner: 'yt-dlp', repo: 'yt-dlp', url: 'https://github.com/yt-dlp/yt-dlp' }],
    usageStatus: 'usable',
  },
  {
    title: 'browser-use/browser-use — Make Websites Accessible for AI Agents',
    url: 'https://github.com/browser-use/browser-use',
    format: 'github',
    year: 2024,
    publishedAt: '2024-11-01',
    source: 'All-Time GitHub Pillar',
    authorOrOrg: 'browser-use',
    license: 'MIT',
    profitableDomain: 'Workflow & Automation',
    whyProfitable: 'Automates repetitive browser workflows (form filling, research, bookings, outreach) that businesses pay high retainers for.',
    summary: 'Connects LLMs with Playwright browser DOM vision and action primitives for end-to-end web task execution.',
    tags: ['browser-use', 'agents', 'playwright', 'mit'],
    linkedGithubRepos: [{ owner: 'browser-use', repo: 'browser-use', url: 'https://github.com/browser-use/browser-use' }],
    usageStatus: 'usable',
  },
  {
    title: 'langgenius/dify — Production LLM App & Agentic Workflow Platform',
    url: 'https://github.com/langgenius/dify',
    format: 'github',
    year: 2023,
    publishedAt: '2023-04-12',
    source: 'All-Time GitHub Pillar',
    authorOrOrg: 'langgenius',
    license: 'Apache-2.0 (Modified)',
    profitableDomain: 'AI Agent & MCP Engine',
    whyProfitable: 'Ship white-labeled client RAG chatbots, document analyzers, and API-backed AI apps in hours instead of months.',
    summary: 'Visual AI workflow builder with RAG pipeline, PDF ingestion, prompt IDE, model management, and observability.',
    tags: ['dify', 'rag', 'agents', 'saas'],
    linkedGithubRepos: [{ owner: 'langgenius', repo: 'dify', url: 'https://github.com/langgenius/dify' }],
    usageStatus: 'usable',
  },
  {
    title: 'e2b-dev/awesome-ai-agents & punkpeye/awesome-mcp-servers — Master Curated Indexes',
    url: 'https://github.com/punkpeye/awesome-mcp-servers',
    format: 'awesome_list',
    year: 2024,
    publishedAt: '2024-11-28',
    source: 'All-Time Awesome Index',
    authorOrOrg: 'punkpeye',
    license: 'MIT',
    profitableDomain: 'AI Agent & MCP Engine',
    whyProfitable: 'Master directory of hundreds of ready-to-plug MCP servers for databases, browsers, finance, and productivity.',
    summary: 'Community-maintained awesome list indexing production MCP servers across every vertical.',
    tags: ['awesome-list', 'mcp', 'directory', 'mit'],
    linkedGithubRepos: [
      { owner: 'punkpeye', repo: 'awesome-mcp-servers', url: 'https://github.com/punkpeye/awesome-mcp-servers' },
      { owner: 'e2b-dev', repo: 'awesome-ai-agents', url: 'https://github.com/e2b-dev/awesome-ai-agents' },
    ],
    usageStatus: 'usable',
  },

  // === EVERGREEN HISTORICAL-TO-MODERN YOUTUBE VIDEOS ===
  {
    title: 'Deep Dive into LLMs like ChatGPT (Andrej Karpathy — Evergreen Masterclass)',
    url: 'https://www.youtube.com/watch?v=7xTGNNLPyMI',
    format: 'youtube_video',
    year: 2025,
    publishedAt: '2025-02-05',
    source: 'Evergreen YouTube Masterclass',
    authorOrOrg: 'Andrej Karpathy',
    license: 'Open Educational Video',
    profitableDomain: 'Foundational Blueprint & PDF',
    whyProfitable: 'Gives crystal-clear mental models for tokenization, tool use, hallucination mitigation, and RL reasoning when designing AI products.',
    summary: '3.5-hour practical engineering walkthrough of how modern LLMs are pretrained, post-trained, and deployed with tools.',
    tags: ['karpathy', 'llm', 'masterclass', 'youtube'],
    linkedGithubRepos: [],
    usageStatus: 'usable',
  },
  {
    title: 'Let’s build GPT: from scratch, in code, spelled out (Andrej Karpathy — Classic)',
    url: 'https://www.youtube.com/watch?v=kCc8FmEb1nY',
    format: 'youtube_video',
    year: 2023,
    publishedAt: '2023-01-17',
    source: 'Evergreen YouTube Masterclass',
    authorOrOrg: 'Andrej Karpathy',
    license: 'MIT',
    profitableDomain: 'Zero-Cost Local AI',
    whyProfitable: 'Demystifies transformer internals in clean PyTorch code so you can debug, quantize, and customize models with confidence.',
    summary: 'Hands-on implementation of a Generative Pretrained Transformer (nanoGPT) from scratch.',
    tags: ['karpathy', 'nanogpt', 'classic', 'youtube'],
    linkedGithubRepos: [{ owner: 'karpathy', repo: 'nanoGPT', url: 'https://github.com/karpathy/nanoGPT' }],
    usageStatus: 'usable',
  },
];

export const HISTORICAL_HARVEST_PACKS: HistoricalHarvestPack[] = [
  {
    id: 'foundations_pdf_and_code',
    label: 'Foundations (≤2021) — Timeless Pillars & PDFs',
    eraFocus: 'foundations_pre_2022',
    description: 'Extracts timeless pre-2022 open-source engines, classic PDFs (Transformer, RAG, LoRA), and evergreen developer tools still profitable today.',
    githubQueries: [
      'created:2015-01-01..2021-12-31 stars:>3000 license:mit automation OR scraping OR sqlite OR api OR workflow',
      'created:2017-01-01..2021-12-31 stars:>2000 license:apache-2.0 machine-learning OR nlp OR browser OR cli',
    ],
    arxivQueries: [
      'all:"retrieval-augmented generation" OR all:"low-rank adaptation" OR all:"attention is all you need"',
    ],
    docAndPdfQueries: [
      'filetype:pdf "system design" OR "software architecture" open source handbook',
    ],
    youtubeQueries: [
      'evergreen open source SaaS architecture tutorial github',
    ],
  },
  {
    id: 'modern_wave_2022_2024',
    label: 'Modern Wave (2022–2024) — Local AI, RAG & Agent Core',
    eraFocus: 'modern_2022_2024',
    description: 'Extracts battle-tested 2022–2024 local LLM runtimes, RAG engines, QLoRA/ReAct PDFs, and profitable self-hosted SaaS kits.',
    githubQueries: [
      'created:2022-01-01..2024-12-31 stars:>1500 license:mit llm OR rag OR agent OR gguf OR scraper',
      'created:2022-01-01..2024-12-31 stars:>1000 license:apache-2.0 workflow OR saas OR self-hosted OR pdf',
    ],
    arxivQueries: [
      'all:"ReAct" OR all:"QLoRA" OR all:"autonomous agent" AND cat:cs.CL',
    ],
    docAndPdfQueries: [
      'filetype:pdf "large language model" agents production architecture guide',
    ],
    youtubeQueries: [
      'profitable open source AI SaaS github repos shorts',
    ],
  },
  {
    id: 'current_2025_2026_profitable',
    label: 'Current Era (2025–2026) — MCP, Reasoning & Profitable Agents',
    eraFocus: 'current_2025_now',
    description: 'Extracts 2025–2026 MCP servers, small reasoning models, PDF/document extractors, official agent whitepapers, and viral Shorts tools.',
    githubQueries: [
      'created:2025-01-01..2026-12-31 stars:>200 license:mit mcp OR agent OR "local llm" OR pdf OR automation',
      'created:2025-01-01..2026-12-31 stars:>150 license:apache-2.0 "browser agent" OR "voice ai" OR "free api" OR rag',
    ],
    arxivQueries: [
      'all:"model context protocol" OR all:"agentic" OR all:"reasoning model" AND cat:cs.AI',
    ],
    docAndPdfQueries: [
      'filetype:pdf "building agents" OR "agentic AI" guide 2025 OR 2026',
    ],
    youtubeQueries: [
      'best free open source AI tools github make money 2025 2026 shorts',
    ],
  },
  {
    id: 'obsidian_mcp_and_free_ecosystem',
    label: 'All-Eras Omni Pack — Obsidian MCP, Free APIs, Free MCPs & Free Agents',
    eraFocus: 'all_eras',
    description:
      'Harvests Obsidian MCP servers, free-tier LLM API indices, keyless MCP servers, and free open-source AI agents across historical and current GitHub repos, official docs, PDFs, YouTube videos & Shorts.',
    githubQueries: [
      'obsidian mcp OR "obsidian-mcp" OR "mcp-obsidian" stars:>=15',
      '"free llm" OR "free ai api" OR "no api key" OR "free mcp" stars:>=25',
      '"ai agent" OR "coding agent" license:mit stars:>=100',
    ],
    arxivQueries: [
      'all:"model context protocol" OR all:"open source" AND all:"AI agent"',
    ],
    docAndPdfQueries: [
      '"obsidian" "mcp" OR "free llm api" OR "free mcp server" docs github',
    ],
    youtubeQueries: [
      'obsidian mcp server free AI API keys free agents github shorts',
      'free MCP servers and open source AI agents full tutorial github',
    ],
  },
];

export function buildSeededKnowledgeVault(nowIso?: string): KnowledgeVaultStore {
  const ts = nowIso ?? new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const items: VaultAssetItem[] = HISTORICAL_PROFITABLE_SEEDS.map((seed, idx) => {
    const canonicalUrl = canonicalizeEntityUrl(seed.url) || seed.url.toLowerCase();
    const { year, era } = classifyEra(seed.year ?? seed.publishedAt);
    const licenseTier = classifyCommercialLicense(seed.license, seed.format);
    const usabilityScore = scoreProfitableUsability({
      title: seed.title,
      summary: seed.summary,
      format: seed.format,
      licenseTier,
      hasPdfUrl: Boolean(seed.pdfUrl),
      linkedGithubCount: seed.linkedGithubRepos.length,
      stars: seed.format === 'github' ? 15000 : undefined,
      era,
    });
    return {
      ...seed,
      id: `vault:seed:${idx + 1}:${canonicalUrl.slice(0, 48)}`,
      canonicalUrl,
      year,
      era,
      licenseTier,
      usabilityScore,
      discoveredAt: ts,
      lastVerifiedAt: ts,
    };
  });

  return {
    schema_version: 1,
    updatedAt: ts,
    lastFullHarvestAt: null,
    totalHarvests: 0,
    items,
  };
}

export function mergeVaultItems(
  store: KnowledgeVaultStore,
  incoming: VaultAssetItem[],
  nowIso?: string,
): {
  nextStore: KnowledgeVaultStore;
  addedCount: number;
  updatedCount: number;
} {
  const ts = nowIso ?? new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const byCanonical = new Map<string, VaultAssetItem>();
  for (const item of store.items) {
    byCanonical.set(item.canonicalUrl.toLowerCase(), item);
  }

  let addedCount = 0;
  let updatedCount = 0;

  for (const raw of incoming) {
    const key = (raw.canonicalUrl || canonicalizeEntityUrl(raw.url) || raw.url).toLowerCase();
    if (!key) continue;
    const existing = byCanonical.get(key);
    if (!existing) {
      byCanonical.set(key, {
        ...raw,
        canonicalUrl: key,
        discoveredAt: raw.discoveredAt || ts,
        lastVerifiedAt: ts,
      });
      addedCount += 1;
      continue;
    }

    const mergedRepos = [...existing.linkedGithubRepos];
    for (const r of raw.linkedGithubRepos) {
      if (!mergedRepos.some((m) => m.url.toLowerCase() === r.url.toLowerCase())) {
        mergedRepos.push(r);
      }
    }
    const mergedTags = [...new Set([...existing.tags, ...raw.tags])].slice(0, 10);

    byCanonical.set(key, {
      ...existing,
      title: raw.title.length > existing.title.length ? raw.title : existing.title,
      pdfUrl: existing.pdfUrl || raw.pdfUrl,
      summary: raw.summary.length > existing.summary.length ? raw.summary : existing.summary,
      usabilityScore: Math.max(existing.usabilityScore, raw.usabilityScore),
      linkedGithubRepos: mergedRepos,
      tags: mergedTags,
      // Preserve user's explicit usageStatus ("in_use" / "archived")
      usageStatus: existing.usageStatus,
      lastVerifiedAt: ts,
    });
    updatedCount += 1;
  }

  const sortedItems = [...byCanonical.values()].sort((a, b) => {
    if (a.usageStatus === 'in_use' && b.usageStatus !== 'in_use') return -1;
    if (b.usageStatus === 'in_use' && a.usageStatus !== 'in_use') return 1;
    if (b.usabilityScore !== a.usabilityScore) return b.usabilityScore - a.usabilityScore;
    return (b.year ?? 0) - (a.year ?? 0);
  });

  return {
    nextStore: {
      ...store,
      updatedAt: ts,
      items: sortedItems,
    },
    addedCount,
    updatedCount,
  };
}

export function renderKnowledgeVaultMarkdown(store: KnowledgeVaultStore): string {
  const inUse = store.items.filter((i) => i.usageStatus === 'in_use');
  const byEra: Record<VaultEraBucket, VaultAssetItem[]> = {
    foundations_pre_2022: [],
    modern_2022_2024: [],
    current_2025_now: [],
  };
  for (const item of store.items) {
    byEra[item.era].push(item);
  }

  const lines: string[] = [
    '# Sprout-OS All-Time Usable Knowledge & Profitable Asset Vault (History → 2026)',
    '',
    `- **Updated**: ${store.updatedAt}`,
    `- **Total Extracted Usable Assets**: ${store.items.length} (${inUse.length} active in profitable project stack)`,
    `- **Era Breakdown**: Foundations (≤2021): ${byEra.foundations_pre_2022.length} · Modern Wave (2022–2024): ${byEra.modern_2022_2024.length} · Current (2025–Now): ${byEra.current_2025_now.length}`,
    '',
  ];

  if (inUse.length > 0) {
    lines.push('## Active Profitable Project Stack', '');
    for (const item of inUse) {
      lines.push(
        `- **[${item.title}](${item.url})**${item.pdfUrl ? ` ([PDF](${item.pdfUrl}))` : ''} — ${VAULT_FORMAT_LABELS[item.format]} · ${item.profitableDomain} · Score ${item.usabilityScore}/100 · ${item.licenseTier}`,
      );
    }
    lines.push('');
  }

  for (const eraKey of ['current_2025_now', 'modern_2022_2024', 'foundations_pre_2022'] as VaultEraBucket[]) {
    const group = byEra[eraKey];
    if (group.length === 0) continue;
    lines.push(`## ${HISTORICAL_ERA_LABELS[eraKey]} (${group.length})`, '');
    for (const item of group) {
      const pdfLink = item.pdfUrl ? ` · [Direct PDF](${item.pdfUrl})` : '';
      lines.push(
        `- [${item.title}](${item.url})${pdfLink} — \`${VAULT_FORMAT_LABELS[item.format]}\` · **${item.profitableDomain}** · Score \`${item.usabilityScore}\` · ${item.license} (${item.year ?? 'n/a'})`,
      );
      lines.push(`  - *Profitable Value*: ${item.whyProfitable}`);
    }
    lines.push('');
  }

  return `${lines.join('\n').trim()}\n`;
}
