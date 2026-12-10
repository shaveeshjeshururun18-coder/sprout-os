import {
  extractGithubReposFromText,
  extractResourcesFromText,
  type ExtractedResource,
} from './githubDiscovery';

export interface TrackedYoutubeChannel {
  channelId: string;
  handle: string;
  name: string;
  focus: string;
  enabled: boolean;
  addedAt: string;
  lastCheckedAt: string | null;
  lastVideoCount: number;
  qualityVideosSaved: number;
  reposFoundTotal: number;
}

export interface ArchivedYoutubeVideo {
  videoId: string;
  channelId: string;
  channelName: string;
  title: string;
  videoUrl: string;
  stream: 'YouTube Shorts' | 'YouTube Long-Form';
  publishedAt: string;
  qualityScore: number;
  qualityVerdict: 'keep' | 'low_signal';
  qualityReasons: string[];
  extractedRepos: Array<{ owner: string; repo: string; url: string }>;
  savedToCatalogueIds: string[];
  savedToWatchlistId: string | null;
  capturedAt: string;
}

export interface YoutubeChannelsStore {
  schema_version: number;
  updatedAt: string;
  lastSweepAt: string | null;
  unlimitedQualityMode: boolean;
  saveUnusableToCatalogue: boolean;
  channels: TrackedYoutubeChannel[];
  seenVideoIds: string[];
  recentVideos: ArchivedYoutubeVideo[];
}

export interface ParsedYoutubeFeedEntry {
  videoId: string;
  channelId: string;
  channelName: string;
  title: string;
  videoUrl: string;
  stream: 'YouTube Shorts' | 'YouTube Long-Form';
  publishedAt: string;
  description: string;
  extractedRepos: Array<{ owner: string; repo: string; url: string }>;
  extractedResources: ExtractedResource[];
}

export interface YoutubeVideoQualityEvaluation {
  score: number;
  verdict: 'keep' | 'low_signal';
  reasons: string[];
}

export const SEED_YOUTUBE_CHANNELS: readonly Omit<
  TrackedYoutubeChannel,
  'addedAt' | 'lastCheckedAt' | 'lastVideoCount' | 'qualityVideosSaved' | 'reposFoundTotal'
>[] = [
  {
    channelId: 'UCMwVTLZIRRUyyVrkjDpn4pA',
    handle: '@ColeMedin',
    name: 'Cole Medin',
    focus: 'Agentic AI workflows, MCP servers, local Ollama & GitHub blueprints',
    enabled: true,
  },
  {
    channelId: 'UC_x36zCEGilGpB1m-V4gmjg',
    handle: '@indydevdan',
    name: 'IndyDevDan',
    focus: 'Agentic coding harnesses, MCP engineering & Claude/Gemini CLI workflows',
    enabled: true,
  },
  {
    channelId: 'UC2WmuBuFq6gL08QYG-JjXKw',
    handle: '@intheworldofai',
    name: 'WorldofAI',
    focus: 'Daily open-source GitHub repo walkthroughs, AI agents & Shorts',
    enabled: true,
  },
  {
    channelId: 'UC55ODQSvARtgSyc8ThfiepQ',
    handle: '@samwitteveenai',
    name: 'Sam Witteveen',
    focus: 'Deep agent architectures, LangGraph, MCP & open-source notebooks',
    enabled: true,
  },
  {
    channelId: 'UCawZsQWqfGSbCI5yjkdVkTA',
    handle: '@matthew_berman',
    name: 'Matthew Berman',
    focus: 'Open-source model drops, agentic tools & GitHub repo demos',
    enabled: true,
  },
  {
    channelId: 'UCrXSVX9a1mj8l0CMLwKgMVw',
    handle: '@AIJasonZ',
    name: 'AI Jason',
    focus: 'Practical AI agent stacks, MCP workflows & coding automation',
    enabled: true,
  },
  {
    channelId: 'UCn8ujwUInbJkBhffxqAPBVQ',
    handle: '@daveebbelaar',
    name: 'Dave Ebbelaar',
    focus: 'Production Python AI engineering, agents & structured GitHub templates',
    enabled: true,
  },
  {
    channelId: 'UCHaF9kM2wn8C3CLRwLkC2GQ',
    handle: '@technovangelist',
    name: 'Matt Williams',
    focus: 'Local Ollama, lightweight edge models & self-hosted AI developer tools',
    enabled: true,
  },
  {
    channelId: 'UCNJ1Ymd5yFuUPtn21xtRbbw',
    handle: '@aiexplained-official',
    name: 'AI Explained',
    focus: 'High-signal AI research papers, reasoning models & benchmark audits',
    enabled: true,
  },
  {
    channelId: 'UCsBjURrPoezykLs9EqgamOA',
    handle: '@Fireship',
    name: 'Fireship',
    focus: 'High-density developer Shorts, breakout GitHub repos & AI tooling',
    enabled: true,
  },
] as const;

export function buildDefaultYoutubeChannelsStore(
  nowIso = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
): YoutubeChannelsStore {
  return {
    schema_version: 1,
    updatedAt: nowIso,
    lastSweepAt: null,
    unlimitedQualityMode: true,
    saveUnusableToCatalogue: true,
    channels: SEED_YOUTUBE_CHANNELS.map((c) => ({
      ...c,
      addedAt: nowIso,
      lastCheckedAt: null,
      lastVideoCount: 0,
      qualityVideosSaved: 0,
      reposFoundTotal: 0,
    })),
    seenVideoIds: [],
    recentVideos: [],
  };
}

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_m, h) => String.fromCharCode(parseInt(h, 16)));
}

function extractXmlTag(block: string, tagName: string): string {
  const escaped = tagName.replace(/:/g, '\\:');
  const re = new RegExp(`<${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${escaped}>`, 'i');
  const m = block.match(re);
  return m ? decodeXmlEntities(m[1].trim()) : '';
}

export function parseYoutubeChannelAtomFeed(
  xml: string,
  fallbackChannelId = '',
  fallbackChannelName = '',
): ParsedYoutubeFeedEntry[] {
  if (!xml || !xml.includes('<entry')) return [];

  const feedTitle = extractXmlTag(xml.split('<entry')[0] || '', 'title') || fallbackChannelName;
  const entries: ParsedYoutubeFeedEntry[] = [];
  const entryRegex = /<entry>([\s\S]*?)<\/entry>/gi;
  let match: RegExpExecArray | null;

  while ((match = entryRegex.exec(xml)) !== null) {
    const block = match[1];
    const videoId = extractXmlTag(block, 'yt:videoId').trim();
    if (!videoId || !/^[A-Za-z0-9_-]{6,20}$/.test(videoId)) continue;

    const channelId = extractXmlTag(block, 'yt:channelId').trim() || fallbackChannelId;
    const title = extractXmlTag(block, 'title') || extractXmlTag(block, 'media:title');
    const authorBlock = block.match(/<author>([\s\S]*?)<\/author>/i)?.[1] || '';
    const channelName = extractXmlTag(authorBlock, 'name') || feedTitle || fallbackChannelName || 'Unknown Creator';
    const publishedRaw = extractXmlTag(block, 'published');
    const publishedAt = publishedRaw ? publishedRaw.slice(0, 10) : new Date().toISOString().slice(0, 10);
    const description = extractXmlTag(block, 'media:description');
    const linkMatch = block.match(/<link[^>]+rel=["']alternate["'][^>]+href=["']([^"']+)["']/i);
    const rawHref = linkMatch ? decodeXmlEntities(linkMatch[1]) : `https://www.youtube.com/watch?v=${videoId}`;

    const isShort =
      /\/shorts\//i.test(rawHref) ||
      /#shorts\b/i.test(title) ||
      /#shorts\b/i.test(description);
    const stream: 'YouTube Shorts' | 'YouTube Long-Form' = isShort
      ? 'YouTube Shorts'
      : 'YouTube Long-Form';
    const videoUrl = isShort
      ? `https://www.youtube.com/shorts/${videoId}`
      : `https://www.youtube.com/watch?v=${videoId}`;

    const combinedText = `${title}\n${description}`;
    const extractedRepos = extractGithubReposFromText(combinedText);
    const extractedResources = extractResourcesFromText(combinedText);

    entries.push({
      videoId,
      channelId,
      channelName,
      title,
      videoUrl,
      stream,
      publishedAt,
      description,
      extractedRepos,
      extractedResources,
    });
  }

  return entries;
}

const HIGH_SIGNAL_AGENTIC_RE =
  /\b(?:mcp|model\s+context\s+protocol|obsidian|obsidian\s+mcp|knowledge\s+vault|free\s+api(?:\s+key)?s?|free\s+tier|zero-?key|no\s+api\s+key|free\s+mcp|free\s+(?:ai\s+)?agents?|agentic|ai\s+agent|coding\s+agent|multi-?agent|langgraph|crewai|autogen|pydantic\s*ai|claude\s+code|gemini\s+cli|codex|cursor|windsurf|open-?source|github|ollama|local\s+llm|rag|vector\s+db|skill\.md|tool\s+calling|workflow|a2a|cli|sdk|framework|reasoning\s+model|qwen|deepseek|llama|benchmark|evals?|context\s+window|prompt\s+injection|sandbox)\b/gi;

const ENGINEERING_DEPTH_RE =
  /\b(?:repo|repository|tutorial|architecture|build|install|self-?host|docker|typescript|python|rust|api|server|plugin|automation|pipeline|production|codebase)\b/gi;

const LOW_SIGNAL_FLUFF_RE =
  /\b(?:giveaway|merch|vlog|unboxing|sponsored\s+only|crypto\s+coin|meme\s+coin|millionaire\s+overnight|drama|podcast\s+clip)\b/i;

export function evaluateYoutubeVideoQuality(
  entry: Pick<
    ParsedYoutubeFeedEntry,
    'title' | 'description' | 'extractedRepos' | 'extractedResources'
  >,
): YoutubeVideoQualityEvaluation {
  let score = 0;
  const reasons: string[] = [];

  const repoCount = entry.extractedRepos.length;
  const resourceCount = entry.extractedResources.filter(
    (r) => r.kind !== 'docs',
  ).length;

  if (repoCount > 0) {
    score += 45;
    reasons.push(`Contains ${repoCount} verified GitHub repo link${repoCount === 1 ? '' : 's'}`);
  }
  if (resourceCount > 0) {
    score += 20;
    reasons.push(`Links ${resourceCount} package/Hugging Face/MCP resource${resourceCount === 1 ? '' : 's'}`);
  }

  const combined = `${entry.title}\n${entry.description.slice(0, 2000)}`;
  const agenticMatches = new Set(
    (combined.match(HIGH_SIGNAL_AGENTIC_RE) || []).map((m) => m.toLowerCase().trim()),
  );
  if (agenticMatches.size > 0) {
    const pts = Math.min(35, agenticMatches.size * 9);
    score += pts;
    reasons.push(`Agentic/AI engineering signals (${[...agenticMatches].slice(0, 4).join(', ')})`);
  }

  const engMatches = new Set(
    (combined.match(ENGINEERING_DEPTH_RE) || []).map((m) => m.toLowerCase().trim()),
  );
  if (engMatches.size >= 2) {
    score += 15;
    reasons.push('Hands-on technical build/codebase focus');
  }

  if (LOW_SIGNAL_FLUFF_RE.test(entry.title) && repoCount === 0 && agenticMatches.size === 0) {
    score -= 40;
    reasons.push('Low-signal / non-technical topic');
  }

  const clamped = Math.max(0, Math.min(100, score));
  const verdict: 'keep' | 'low_signal' =
    repoCount > 0 || resourceCount > 0 || clamped >= 30 ? 'keep' : 'low_signal';

  return {
    score: clamped,
    verdict,
    reasons: reasons.length > 0 ? reasons : ['General upload without engineering or repo signals'],
  };
}

export function normalizeYoutubeChannelInput(rawInput: string): {
  kind: 'channel_id' | 'handle' | 'url';
  channelId?: string;
  handle?: string;
  fetchUrl: string;
} | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  if (/^UC[A-Za-z0-9_-]{20,30}$/.test(trimmed)) {
    return {
      kind: 'channel_id',
      channelId: trimmed,
      fetchUrl: `https://www.youtube.com/channel/${trimmed}`,
    };
  }

  if (/^@[A-Za-z0-9._-]{2,60}$/.test(trimmed)) {
    return {
      kind: 'handle',
      handle: trimmed,
      fetchUrl: `https://www.youtube.com/${trimmed}`,
    };
  }

  let parsed: URL;
  try {
    const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://www.youtube.com/${trimmed.replace(/^\/+/, '')}`;
    parsed = new URL(withScheme);
  } catch {
    return null;
  }

  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
  if (!['youtube.com', 'm.youtube.com', 'youtu.be'].includes(host)) {
    return null;
  }

  const chanMatch = parsed.pathname.match(/^\/channel\/(UC[A-Za-z0-9_-]{20,30})/i);
  if (chanMatch) {
    return {
      kind: 'channel_id',
      channelId: chanMatch[1],
      fetchUrl: `https://www.youtube.com/channel/${chanMatch[1]}`,
    };
  }

  const handleMatch = parsed.pathname.match(/^\/(@[A-Za-z0-9._-]{2,60})/i);
  if (handleMatch) {
    return {
      kind: 'handle',
      handle: handleMatch[1],
      fetchUrl: `https://www.youtube.com/${handleMatch[1]}`,
    };
  }

  return {
    kind: 'url',
    fetchUrl: parsed.toString(),
  };
}

export function extractChannelMetaFromHtml(html: string): {
  channelId: string | null;
  name: string | null;
  handle: string | null;
} {
  if (!html) return { channelId: null, name: null, handle: null };

  const cidMatch =
    html.match(/<link\s+rel="canonical"\s+href="https:\/\/www\.youtube\.com\/channel\/(UC[A-Za-z0-9_-]{20,30})"/i) ||
    html.match(/<meta\s+itemprop="identifier"\s+content="(UC[A-Za-z0-9_-]{20,30})"/i) ||
    html.match(/"externalId"\s*:\s*"(UC[A-Za-z0-9_-]{20,30})"/) ||
    html.match(/"channelId"\s*:\s*"(UC[A-Za-z0-9_-]{20,30})"/);

  const titleMatch =
    html.match(/<meta\s+property="og:title"\s+content="([^"]+)"/i) ||
    html.match(/"author"\s*:\s*"([^"]+)"/);

  const handleMatch = html.match(/https:\/\/www\.youtube\.com\/(@[A-Za-z0-9._-]{2,60})/i);

  return {
    channelId: cidMatch ? cidMatch[1] : null,
    name: titleMatch ? decodeXmlEntities(titleMatch[1]).replace(/\s*-\s*YouTube$/i, '').trim() : null,
    handle: handleMatch ? handleMatch[1] : null,
  };
}
