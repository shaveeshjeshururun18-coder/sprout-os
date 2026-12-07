import {
  auditSecurityRisks,
  extractGithubReposFromText,
  isSafePublicHttpUrl,
  type HardwareBudgetTag,
  type SecurityFinding,
} from './githubDiscovery';

export type WebDiscoverySource =
  | 'Hacker News'
  | 'Web News'
  | 'Dev.to'
  | 'HF Paper'
  | 'MCP Registry'
  | 'GitHub Trending'
  | 'Reddit';

export interface WebDiscoveryItem {
  id: string;
  source: WebDiscoverySource;
  sources?: WebDiscoverySource[];
  mentionsCount?: number;
  socialProofScore?: number;
  canonicalEntityId?: string;
  stream: 'Official Docs' | 'Developer Communities' | 'Papers / Models / Datasets';
  title: string;
  url: string;
  discussionUrl?: string;
  publisher: string;
  publishedAt: string;
  summary: string;
  scoreMetric?: string;
  dnsVerified?: boolean;
  securityFindings?: SecurityFinding[];
  linkedGithubRepos: Array<{ owner: string; repo: string; url: string }>;
}

export interface AiModelDiscoveryItem {
  id: string;
  modelId: string;
  name: string;
  author: string;
  url: string;
  pipelineTag: string;
  license: string;
  likes: number;
  downloads: number;
  updatedAt: string;
  parameterHint: string | null;
  quantHint?: string | null;
  estimatedRamGb: number | null;
  fitsLocalHost: boolean;
  hardwareTag: HardwareBudgetTag;
  tags: string[];
  linkedGithubRepos: Array<{ owner: string; repo: string; url: string }>;
}

export function decodeHtmlEntities(input: string): string {
  if (!input) return '';
  return input
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/gi, "'")
    .replace(/&#x2F;/gi, '/')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeIsoDate(raw?: string | null): string {
  if (!raw) return 'unknown';
  const trimmed = raw.trim();
  if (!trimmed) return 'unknown';
  if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) return trimmed.slice(0, 10);
  const parsed = Date.parse(trimmed);
  if (Number.isFinite(parsed)) {
    return new Date(parsed).toISOString().slice(0, 10);
  }
  return trimmed;
}

export function isRelevantAgenticContent(text: string): boolean {
  const lower = text.toLowerCase();
  return /\b(ai|llm|agent|agentic|mcp|model context protocol|model|models|openai|anthropic|claude|gemini|deepseek|qwen|llama|mistral|ollama|rag|coding|copilot|openclaw|hugging\s*face|multimodal|reasoning|swarm|tool\s*use|cli)\b/i.test(
    lower,
  );
}

export function parseGoogleNewsRss(xml: string, maxItems = 8): WebDiscoveryItem[] {
  if (!xml) return [];
  const items: WebDiscoveryItem[] = [];
  const seen = new Set<string>();
  const itemMatches = xml.matchAll(/<item>([\s\S]*?)<\/item>/gi);

  for (const m of itemMatches) {
    const block = m[1];
    const titleRaw = block.match(/<title>([\s\S]*?)<\/title>/i)?.[1] || '';
    const linkRaw = block.match(/<link>([\s\S]*?)<\/link>/i)?.[1]?.trim() || '';
    const pubRaw = block.match(/<pubDate>([\s\S]*?)<\/pubDate>/i)?.[1] || '';
    const sourceRaw = block.match(/<source[^>]*>([\s\S]*?)<\/source>/i)?.[1] || '';
    const descRaw = block.match(/<description>([\s\S]*?)<\/description>/i)?.[1] || '';

    const fullTitle = decodeHtmlEntities(titleRaw);
    const publisher = decodeHtmlEntities(sourceRaw) || 'Web News';
    const title =
      sourceRaw && fullTitle.endsWith(` - ${publisher}`)
        ? fullTitle.slice(0, -(` - ${publisher}`).length).trim()
        : fullTitle;
    const safeUrl = isSafePublicHttpUrl(linkRaw);
    if (!title || !safeUrl) continue;

    const canonicalUrl = safeUrl.toString();
    if (seen.has(canonicalUrl.toLowerCase())) continue;
    seen.add(canonicalUrl.toLowerCase());

    const summary = decodeHtmlEntities(descRaw).slice(0, 220);
    items.push({
      id: `gnews:${canonicalUrl}`,
      source: 'Web News',
      stream: 'Official Docs',
      title,
      url: canonicalUrl,
      publisher,
      publishedAt: normalizeIsoDate(pubRaw),
      summary: summary || `Reported by ${publisher}.`,
      linkedGithubRepos: [],
    });
    if (items.length >= maxItems) break;
  }

  return items;
}

export interface RawHnHit {
  objectID?: string;
  title?: string;
  url?: string | null;
  story_text?: string | null;
  author?: string;
  points?: number | null;
  num_comments?: number | null;
  created_at?: string;
}

export function normalizeHnHits(hits: RawHnHit[], maxItems = 8): WebDiscoveryItem[] {
  const results: WebDiscoveryItem[] = [];
  const seen = new Set<string>();

  for (const hit of hits) {
    const title = (hit.title || '').trim();
    if (!title) continue;
    const discussionUrl = hit.objectID
      ? `https://news.ycombinator.com/item?id=${hit.objectID}`
      : undefined;
    const rawUrl = (hit.url || '').trim() || discussionUrl || '';
    const safeUrl = isSafePublicHttpUrl(rawUrl);
    if (!safeUrl) continue;

    const url = safeUrl.toString();
    if (seen.has(url.toLowerCase())) continue;
    seen.add(url.toLowerCase());

    const combined = `${title} ${hit.story_text || ''}`;
    if (!isRelevantAgenticContent(combined)) continue;

    let publisher = safeUrl.hostname.replace(/^www\./, '');
    if (publisher === 'news.ycombinator.com' && hit.author) {
      publisher = `HN (${hit.author})`;
    }

    const pts = typeof hit.points === 'number' ? hit.points : 0;
    const comments = typeof hit.num_comments === 'number' ? hit.num_comments : 0;

    results.push({
      id: `hn:${hit.objectID || url}`,
      source: 'Hacker News',
      stream: 'Developer Communities',
      title,
      url,
      discussionUrl,
      publisher,
      publishedAt: normalizeIsoDate(hit.created_at),
      summary: decodeHtmlEntities(hit.story_text || '').slice(0, 220) || `HN discussion (${pts} pts, ${comments} comments)`,
      scoreMetric: `${pts} pts · ${comments} comments`,
      linkedGithubRepos: [],
    });
    if (results.length >= maxItems) break;
  }

  return results;
}

export interface RawDevtoArticle {
  id?: number;
  title?: string;
  description?: string;
  url?: string;
  published_at?: string;
  readable_publish_date?: string;
  positive_reactions_count?: number;
  comments_count?: number;
  tag_list?: string[];
  user?: { name?: string; username?: string };
}

export function normalizeDevtoArticles(
  articles: RawDevtoArticle[],
  maxItems = 6,
): WebDiscoveryItem[] {
  const results: WebDiscoveryItem[] = [];
  const seen = new Set<string>();

  for (const art of articles) {
    const title = (art.title || '').trim();
    const safeUrl = isSafePublicHttpUrl(art.url || '');
    if (!title || !safeUrl) continue;
    const url = safeUrl.toString();
    if (seen.has(url.toLowerCase())) continue;
    seen.add(url.toLowerCase());

    const tags = Array.isArray(art.tag_list) ? art.tag_list.join(' ') : '';
    if (!isRelevantAgenticContent(`${title} ${art.description || ''} ${tags}`)) continue;

    const reactions = typeof art.positive_reactions_count === 'number' ? art.positive_reactions_count : 0;
    const author = art.user?.name || art.user?.username || 'Dev.to';
    results.push({
      id: `devto:${art.id ?? url}`,
      source: 'Dev.to',
      stream: 'Developer Communities',
      title,
      url,
      publisher: `Dev.to (${author})`,
      publishedAt: normalizeIsoDate(art.published_at),
      summary: (art.description || '').trim().slice(0, 220) || `Published on Dev.to by ${author}`,
      scoreMetric: `${reactions} reactions`,
      linkedGithubRepos: [],
    });
    if (results.length >= maxItems) break;
  }

  return results;
}

export interface RawHfModel {
  id?: string;
  modelId?: string;
  likes?: number;
  downloads?: number;
  pipeline_tag?: string | null;
  tags?: string[];
  lastModified?: string;
  createdAt?: string;
  private?: boolean;
  gated?: boolean | string;
}

export function estimateModelSize(modelId: string, tags: string[] = []): {
  parameterHint: string | null;
  quantHint: string | null;
  estimatedRamGb: number | null;
  fitsLocalHost: boolean;
  hardwareTag: HardwareBudgetTag;
} {
  const haystack = `${modelId} ${tags.join(' ')}`;
  const paramMatch = haystack.match(/(\d+(?:\.\d+)?)\s*([bBmM])(?:\b|[-_])/);
  const quantMatch = haystack.match(/\b(Q[2-8]_[A-Z0-9_]+|Q[2-8]|FP16|BF16|FP32|INT4|INT8|GGUF)\b/i);
  const quantHint = quantMatch ? quantMatch[1].toUpperCase() : null;

  if (!paramMatch) {
    return {
      parameterHint: null,
      quantHint,
      estimatedRamGb: null,
      fitsLocalHost: false,
      hardwareTag: 'Heavy RAM/VRAM (>2GB)',
    };
  }
  const value = Number.parseFloat(paramMatch[1]);
  const unit = paramMatch[2].toUpperCase();
  if (!Number.isFinite(value) || value <= 0) {
    return {
      parameterHint: null,
      quantHint,
      estimatedRamGb: null,
      fitsLocalHost: false,
      hardwareTag: 'Heavy RAM/VRAM (>2GB)',
    };
  }
  const billions = unit === 'M' ? value / 1000 : value;
  const parameterHint = `${value}${unit}`;
  const multiplier =
    quantHint && (quantHint === 'FP16' || quantHint === 'BF16')
      ? 2.0
      : quantHint === 'Q8_0' || quantHint === 'INT8'
        ? 1.15
        : 0.75;
  const estimatedRamGb = Number(Math.max(0.4, billions * multiplier + 0.5).toFixed(1));
  const fitsLocalHost = billions <= 4.0 && estimatedRamGb <= 4.5;
  const hardwareTag: HardwareBudgetTag =
    estimatedRamGb > 7.88 ? 'Host Exceeded' : estimatedRamGb > 2.0 ? 'Heavy RAM/VRAM (>2GB)' : 'Stdio MCP Budget';
  return { parameterHint, quantHint, estimatedRamGb, fitsLocalHost, hardwareTag };
}

export function normalizeHfModels(
  models: RawHfModel[],
  maxItems = 8,
): AiModelDiscoveryItem[] {
  const results: AiModelDiscoveryItem[] = [];
  const seen = new Set<string>();

  for (const m of models) {
    if (m.private) continue;
    const modelId = (m.id || m.modelId || '').trim();
    if (!modelId || !modelId.includes('/')) continue;
    if (seen.has(modelId.toLowerCase())) continue;
    seen.add(modelId.toLowerCase());

    const tags = Array.isArray(m.tags) ? m.tags : [];
    const licenseTag = tags.find((t) => t.toLowerCase().startsWith('license:'));
    const license = licenseTag ? licenseTag.slice('license:'.length) : 'unknown';
    const [author, ...rest] = modelId.split('/');
    const name = rest.join('/') || modelId;
    const sizeInfo = estimateModelSize(modelId, tags);

    results.push({
      id: `hf:${modelId}`,
      modelId,
      name,
      author,
      url: `https://huggingface.co/${modelId}`,
      pipelineTag: (m.pipeline_tag || 'text-generation').trim(),
      license,
      likes: typeof m.likes === 'number' ? m.likes : 0,
      downloads: typeof m.downloads === 'number' ? m.downloads : 0,
      updatedAt: normalizeIsoDate(m.lastModified || m.createdAt),
      parameterHint: sizeInfo.parameterHint,
      quantHint: sizeInfo.quantHint,
      estimatedRamGb: sizeInfo.estimatedRamGb,
      fitsLocalHost: sizeInfo.fitsLocalHost,
      hardwareTag: sizeInfo.hardwareTag,
      tags: tags.filter((t) => !t.startsWith('license:') && !t.startsWith('arxiv:')).slice(0, 6),
      linkedGithubRepos: [],
    });
    if (results.length >= maxItems) break;
  }

  return results;
}

export interface RawHfDailyPaper {
  publishedAt?: string;
  paper?: {
    id?: string;
    title?: string;
    summary?: string;
    upvotes?: number;
    publishedAt?: string;
    githubRepo?: string | null;
    ai_summary?: string | null;
  };
}

export function normalizeHfDailyPapers(
  entries: RawHfDailyPaper[],
  maxItems = 6,
): WebDiscoveryItem[] {
  const results: WebDiscoveryItem[] = [];
  const seen = new Set<string>();

  for (const entry of entries) {
    const p = entry.paper;
    if (!p?.id || !p.title) continue;
    const paperUrl = `https://huggingface.co/papers/${p.id}`;
    if (seen.has(paperUrl.toLowerCase())) continue;
    seen.add(paperUrl.toLowerCase());

    const text = `${p.title} ${p.summary || ''} ${p.ai_summary || ''}`;
    if (!isRelevantAgenticContent(text)) continue;

    const linkedGithubRepos: Array<{ owner: string; repo: string; url: string }> = [];
    if (p.githubRepo) {
      const ghMatch = p.githubRepo.match(
        /github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)/i,
      );
      if (ghMatch) {
        linkedGithubRepos.push({
          owner: ghMatch[1],
          repo: ghMatch[2].replace(/\.git$/i, ''),
          url: `https://github.com/${ghMatch[1]}/${ghMatch[2].replace(/\.git$/i, '')}`,
        });
      }
    }

    const upvotes = typeof p.upvotes === 'number' ? p.upvotes : 0;
    results.push({
      id: `hfpaper:${p.id}`,
      source: 'HF Paper',
      stream: 'Papers / Models / Datasets',
      title: p.title.replace(/\s+/g, ' ').trim(),
      url: paperUrl,
      publisher: 'Hugging Face Daily Papers',
      publishedAt: normalizeIsoDate(p.publishedAt || entry.publishedAt),
      summary: (p.ai_summary || p.summary || '').replace(/\s+/g, ' ').trim().slice(0, 220),
      scoreMetric: `${upvotes} upvotes`,
      linkedGithubRepos,
    });
    if (results.length >= maxItems) break;
  }

  return results;
}

export function canonicalizeEntityUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  let parsed: URL;
  try {
    parsed = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`);
  } catch {
    return trimmed.toLowerCase();
  }

  const host = parsed.hostname.replace(/^www\./i, '').toLowerCase();
  const segments = parsed.pathname.split('/').filter(Boolean);

  if ((host === 'github.com' || host === 'raw.githubusercontent.com') && segments.length >= 2) {
    const owner = segments[0].toLowerCase();
    const repo = segments[1].replace(/\.git$/i, '').toLowerCase();
    return `github.com/${owner}/${repo}`;
  }

  if (host === 'npmjs.com' && segments[0] === 'package' && segments[1]) {
    const pkg = segments[1].startsWith('@') && segments[2]
      ? `${segments[1]}/${segments[2]}`
      : segments[1];
    return `npm/${pkg.toLowerCase()}`;
  }

  if (host === 'pypi.org' && segments[0] === 'project' && segments[1]) {
    return `pypi/${segments[1].toLowerCase()}`;
  }

  for (const key of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'ref', 'si']) {
    parsed.searchParams.delete(key);
  }
  const cleanPath = parsed.pathname.replace(/\/+$/, '');
  const cleanSearch = parsed.searchParams.toString();
  return `${host}${cleanPath}${cleanSearch ? `?${cleanSearch}` : ''}`.toLowerCase();
}

export interface RawMcpRegistryRecord {
  server?: {
    name?: string;
    title?: string;
    description?: string;
    version?: string;
    websiteUrl?: string;
    repository?: { url?: string };
    remotes?: Array<{ type?: string; url?: string }>;
    packages?: Array<{ registryType?: string; identifier?: string }>;
  };
  _meta?: {
    'io.modelcontextprotocol.registry/official'?: {
      status?: string;
      updatedAt?: string;
      publishedAt?: string;
      isLatest?: boolean;
    };
  };
}

export function normalizeMcpRegistryServers(
  payload: { servers?: RawMcpRegistryRecord[] },
  maxItems = 8,
): WebDiscoveryItem[] {
  const rows = Array.isArray(payload?.servers) ? payload.servers : [];
  const results: WebDiscoveryItem[] = [];
  const seenNames = new Set<string>();

  for (const row of rows) {
    const srv = row.server;
    if (!srv?.name) continue;
    const meta = row._meta?.['io.modelcontextprotocol.registry/official'];
    if (meta?.status && meta.status !== 'active') continue;
    const nameKey = srv.name.toLowerCase();
    if (seenNames.has(nameKey)) continue;
    seenNames.add(nameKey);

    const repoUrl = srv.repository?.url || '';
    const remoteUrl = srv.remotes?.find((r) => r.url)?.url || '';
    const targetUrl = repoUrl || remoteUrl || srv.websiteUrl || '';
    const safeUrl = isSafePublicHttpUrl(targetUrl);
    if (!safeUrl) continue;

    const linkedGithubRepos = extractGithubReposFromText(`${repoUrl} ${srv.websiteUrl || ''} ${srv.description || ''}`);
    const securityFindings = auditSecurityRisks({
      urls: [remoteUrl, targetUrl].filter(Boolean),
      texts: [srv.description || ''],
    });
    const transportTag = remoteUrl
      ? `remote (${srv.remotes?.[0]?.type || 'http'})`
      : srv.packages?.[0]?.registryType
        ? `package (${srv.packages[0].registryType})`
        : 'registry';

    results.push({
      id: `mcpreg:${srv.name}`,
      source: 'MCP Registry',
      stream: 'Official Docs',
      title: srv.title || srv.name,
      url: safeUrl.toString(),
      publisher: 'Official MCP Registry (DNS-verified)',
      publishedAt: normalizeIsoDate(meta?.updatedAt || meta?.publishedAt),
      summary: (srv.description || '').trim().slice(0, 220) || `Registered MCP server ${srv.name}`,
      scoreMetric: `DNS-verified · v${srv.version || '1.0'} · ${transportTag}`,
      dnsVerified: true,
      securityFindings: securityFindings.length > 0 ? securityFindings : undefined,
      linkedGithubRepos,
    });
    if (results.length >= maxItems) break;
  }

  return results;
}

export function parseGithubTrendingHtml(html: string, maxItems = 8): WebDiscoveryItem[] {
  if (!html) return [];
  const results: WebDiscoveryItem[] = [];
  const seen = new Set<string>();
  const today = new Date().toISOString().slice(0, 10);

  for (const artMatch of html.matchAll(/<article[^>]*class="[^"]*Box-row[^"]*"[^>]*>([\s\S]*?)<\/article>/gi)) {
    const block = artMatch[1];
    const h2Match = block.match(/<h2[^>]*>([\s\S]*?)<\/h2>/i);
    const hrefMatch = h2Match?.[1]?.match(/href="\/([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)"/i);
    if (!hrefMatch) continue;
    const slug = hrefMatch[1];
    const [owner, repo] = slug.split('/');
    if (!owner || !repo) continue;
    const repoUrl = `https://github.com/${owner}/${repo}`;
    if (seen.has(slug.toLowerCase())) continue;

    const descRaw = block.match(/<p[^>]*>([\s\S]*?)<\/p>/i)?.[1] || '';
    const desc = decodeHtmlEntities(descRaw);
    if (!isRelevantAgenticContent(`${slug} ${desc}`)) continue;

    const langRaw = block.match(/itemprop="programmingLanguage"[^>]*>([\s\S]*?)<\/span>/i)?.[1] || '';
    const starsTodayMatch = block.match(/([\d,]+)\s+stars\s+today/i);
    const starsToday = starsTodayMatch ? `${starsTodayMatch[1]} stars today` : 'trending today';

    seen.add(slug.toLowerCase());
    results.push({
      id: `ghtrend:${slug.toLowerCase()}`,
      source: 'GitHub Trending',
      stream: 'Developer Communities',
      title: slug,
      url: repoUrl,
      publisher: langRaw ? `GitHub Trending (${decodeHtmlEntities(langRaw)})` : 'GitHub Trending',
      publishedAt: today,
      summary: desc.slice(0, 220) || `Trending repository ${slug} on GitHub today.`,
      scoreMetric: starsToday,
      linkedGithubRepos: [{ owner, repo, url: repoUrl }],
    });
    if (results.length >= maxItems) break;
  }

  return results;
}

export function parseRedditRss(xml: string, subreddit: string, maxItems = 5): WebDiscoveryItem[] {
  if (!xml) return [];
  const results: WebDiscoveryItem[] = [];
  const seen = new Set<string>();

  for (const entryMatch of xml.matchAll(/<entry>([\s\S]*?)<\/entry>/gi)) {
    const block = entryMatch[1];
    const titleRaw = block.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '';
    const linkMatch = block.match(/<link[^>]*href="([^"]+)"/i)?.[1] || '';
    const updatedRaw = block.match(/<updated>([\s\S]*?)<\/updated>/i)?.[1] || '';
    const contentRaw = block.match(/<content[^>]*>([\s\S]*?)<\/content>/i)?.[1] || '';

    const title = decodeHtmlEntities(titleRaw);
    const safeUrl = isSafePublicHttpUrl(linkMatch);
    if (!title || !safeUrl) continue;
    if (!isRelevantAgenticContent(`${title} ${contentRaw}`)) continue;

    const url = safeUrl.toString();
    if (seen.has(url.toLowerCase())) continue;
    seen.add(url.toLowerCase());

    const summary = decodeHtmlEntities(contentRaw).slice(0, 220);
    const linkedGithubRepos = extractGithubReposFromText(decodeHtmlEntities(contentRaw));

    results.push({
      id: `reddit:${subreddit}:${url}`,
      source: 'Reddit',
      stream: 'Developer Communities',
      title,
      url,
      publisher: `r/${subreddit}`,
      publishedAt: normalizeIsoDate(updatedRaw),
      summary: summary || `Discussion in r/${subreddit}`,
      linkedGithubRepos,
    });
    if (results.length >= maxItems) break;
  }

  return results;
}

export function mergeCrossSourceDiscoveryItems(items: WebDiscoveryItem[]): WebDiscoveryItem[] {
  const byEntity = new Map<string, WebDiscoveryItem>();

  for (const item of items) {
    const primaryRepoUrl = item.linkedGithubRepos[0]?.url;
    const entityId =
      canonicalizeEntityUrl(primaryRepoUrl || item.url) || item.url.toLowerCase();

    const existing = byEntity.get(entityId);
    if (!existing) {
      byEntity.set(entityId, {
        ...item,
        canonicalEntityId: entityId,
        sources: [item.source],
        mentionsCount: 1,
        socialProofScore: 10,
      });
      continue;
    }

    const sources = [...new Set([...(existing.sources ?? [existing.source]), item.source])];
    const mentionsCount = (existing.mentionsCount ?? 1) + 1;
    const mergedRepos = [...existing.linkedGithubRepos];
    for (const r of item.linkedGithubRepos) {
      if (!mergedRepos.some((m) => m.url.toLowerCase() === r.url.toLowerCase())) {
        mergedRepos.push(r);
      }
    }
    const mergedSecurity = [...(existing.securityFindings ?? []), ...(item.securityFindings ?? [])];
    const socialProofScore = sources.length * 25 + (mentionsCount - 1) * 10;

    byEntity.set(entityId, {
      ...existing,
      sources,
      mentionsCount,
      socialProofScore,
      canonicalEntityId: entityId,
      linkedGithubRepos: mergedRepos,
      securityFindings: mergedSecurity.length > 0 ? mergedSecurity : undefined,
      discussionUrl: existing.discussionUrl || item.discussionUrl,
      scoreMetric:
        sources.length > 1
          ? `${sources.length} sources (${sources.join(', ')})${existing.scoreMetric ? ` · ${existing.scoreMetric}` : ''}`
          : existing.scoreMetric,
    });
  }

  return [...byEntity.values()];
}

