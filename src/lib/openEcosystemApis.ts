/**
 * Zero-API-Key Public Ecosystem Intelligence & Supply-Chain Hardening
 *
 * Integrates verified unauthenticated free APIs:
 *   1. Official Model Context Protocol Registry (https://registry.modelcontextprotocol.io/v0.1/servers)
 *   2. Google Open Source Insights / deps.dev v3 (https://api.deps.dev/v3/projects/... & /systems/...)
 *      including live OpenSSF Scorecard ratings, SPDX licenses, GHSA/OSV advisory keys, and SLSA provenance
 *   3. Dependency Confusion & Typosquatting Detector (Levenshtein + scope-impersonation + internal-prefix rules)
 *   4. Malformed / Oversized JSON & YAML Frontmatter Safe Parser (depth, byte-cap, prototype-pollution, alias-bomb guard)
 */

const ALLOWED_ECOSYSTEM_HOSTS = new Set([
  'registry.modelcontextprotocol.io',
  'api.deps.dev',
  'registry.npmjs.org',
  'pypi.org',
]);

export type FetchLike = (
  input: string | URL,
  init?: RequestInit,
) => Promise<{ ok: boolean; status: number; json(): Promise<unknown>; text(): Promise<string> }>;

function assertAllowedEcosystemUrl(rawUrl: string): URL {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'https:') {
    throw new Error(`Disallowed protocol '${parsed.protocol}' for ecosystem API request.`);
  }
  if (!ALLOWED_ECOSYSTEM_HOSTS.has(parsed.hostname.toLowerCase())) {
    throw new Error(`Disallowed host '${parsed.hostname}' outside Sprout-OS ecosystem API allowlist.`);
  }
  return parsed;
}

// ── 1. Dependency Confusion & Typosquatting Detector ──

export interface TyposquatFinding {
  code:
    | 'typosquat_near_match'
    | 'scoped_impersonation_unscoped'
    | 'dependency_confusion_internal_prefix'
    | 'homoglyph_or_non_ascii_package';
  severity: 'warn' | 'high' | 'critical';
  packageName: string;
  impersonatedTarget?: string;
  editDistance?: number;
  reason: string;
}

export interface TyposquatScanResult {
  packageName: string;
  ecosystem: 'npm' | 'pypi' | 'oci' | 'unknown';
  clean: boolean;
  findings: TyposquatFinding[];
}

const CANONICAL_PROTECTED_PACKAGES: ReadonlyArray<{
  name: string;
  ecosystem: 'npm' | 'pypi';
}> = [
  { name: '@modelcontextprotocol/server-github', ecosystem: 'npm' },
  { name: '@modelcontextprotocol/server-filesystem', ecosystem: 'npm' },
  { name: '@modelcontextprotocol/server-git', ecosystem: 'npm' },
  { name: '@modelcontextprotocol/server-memory', ecosystem: 'npm' },
  { name: '@modelcontextprotocol/server-postgres', ecosystem: 'npm' },
  { name: '@modelcontextprotocol/server-fetch', ecosystem: 'npm' },
  { name: '@modelcontextprotocol/sdk', ecosystem: 'npm' },
  { name: '@playwright/mcp', ecosystem: 'npm' },
  { name: '@anthropic-ai/sandbox-runtime', ecosystem: 'npm' },
  { name: '@anthropic-ai/sdk', ecosystem: 'npm' },
  { name: '@upstash/context7-mcp', ecosystem: 'npm' },
  { name: 'gpt-tokenizer', ecosystem: 'npm' },
  { name: 'express', ecosystem: 'npm' },
  { name: 'fastmcp', ecosystem: 'pypi' },
  { name: 'mcp', ecosystem: 'pypi' },
  { name: 'langchain', ecosystem: 'pypi' },
  { name: 'openai', ecosystem: 'pypi' },
  { name: 'anthropic', ecosystem: 'pypi' },
  { name: 'chromadb', ecosystem: 'pypi' },
  { name: 'tiktoken', ecosystem: 'pypi' },
];

const INTERNAL_CONFUSION_PREFIX_RE = /^(?:sprout-(?:internal|private|corp)|chikkom-(?:internal|private)|internal-|private-|corp-internal-)/i;

export function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;

  const prev = new Array<number>(b.length + 1);
  const curr = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j += 1) prev[j] = j;

  for (let i = 1; i <= a.length; i += 1) {
    curr[0] = i;
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= b.length; j += 1) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= b.length; j += 1) prev[j] = curr[j];
  }
  return prev[b.length];
}

export function detectDependencyConfusionAndTyposquatting(
  rawPackageName: string,
  ecosystem: 'npm' | 'pypi' | 'oci' | 'unknown' = 'npm',
): TyposquatScanResult {
  const cleaned = String(rawPackageName || '')
    .trim()
    .replace(/@[0-9][^/]*$/, '');
  const lower = cleaned.toLowerCase();
  const findings: TyposquatFinding[] = [];

  if (!cleaned) {
    return { packageName: cleaned, ecosystem, clean: true, findings };
  }

  // 1) Non-ASCII / homoglyph / invisible character package name attack
  if (/[^\x20-\x7e]/.test(cleaned) || /xn--/i.test(cleaned)) {
    findings.push({
      code: 'homoglyph_or_non_ascii_package',
      severity: 'critical',
      packageName: cleaned,
      reason: `Package name '${cleaned}' contains non-ASCII or Punycode confusable characters.`,
    });
  }

  // 2) Unscoped internal/private namespace confusion attack
  if (!cleaned.startsWith('@') && INTERNAL_CONFUSION_PREFIX_RE.test(lower)) {
    findings.push({
      code: 'dependency_confusion_internal_prefix',
      severity: 'high',
      packageName: cleaned,
      reason: `Unscoped package '${cleaned}' matches an internal/private naming prefix vulnerable to dependency confusion.`,
    });
  }

  // Check exact match against canonical allowlist first
  const exactCanonical = CANONICAL_PROTECTED_PACKAGES.some((p) => p.name.toLowerCase() === lower);
  if (!exactCanonical) {
    for (const canonical of CANONICAL_PROTECTED_PACKAGES) {
      if (ecosystem !== 'unknown' && ecosystem !== 'oci' && canonical.ecosystem !== ecosystem) {
        continue;
      }
      const targetLower = canonical.name.toLowerCase();

      // 3) Unscoped impersonation of a scoped official package (e.g. "modelcontextprotocol-server-github" or "server-github")
      if (targetLower.startsWith('@')) {
        const stripped = targetLower.slice(1); // e.g. modelcontextprotocol/server-github
        const hyphenated = stripped.replace('/', '-');
        const barePkg = stripped.split('/')[1] || '';
        if (
          !lower.startsWith('@') &&
          (lower === hyphenated ||
            (barePkg.length >= 8 && lower === barePkg) ||
            levenshteinDistance(lower, hyphenated) <= 2)
        ) {
          findings.push({
            code: 'scoped_impersonation_unscoped',
            severity: 'critical',
            packageName: cleaned,
            impersonatedTarget: canonical.name,
            reason: `Unscoped package '${cleaned}' impersonates official scoped package '${canonical.name}'.`,
          });
          break;
        }
      }

      // 4) Close Levenshtein typosquat match (distance 1-2 on names >= 6 chars, or distance 1 on 4-5 chars)
      const dist = levenshteinDistance(lower, targetLower);
      const maxDist = targetLower.length >= 7 ? 2 : targetLower.length >= 4 ? 1 : 0;
      if (dist > 0 && dist <= maxDist) {
        findings.push({
          code: 'typosquat_near_match',
          severity: 'high',
          packageName: cleaned,
          impersonatedTarget: canonical.name,
          editDistance: dist,
          reason: `Package '${cleaned}' is edit distance ${dist} from official package '${canonical.name}' (suspected typosquat).`,
        });
        break;
      }
    }
  }

  return {
    packageName: cleaned,
    ecosystem,
    clean: findings.length === 0,
    findings,
  };
}

// ── 2. Malformed & Oversized JSON / YAML Frontmatter Guard ──

export type StructuredParseErrorCode =
  | 'payload_too_large'
  | 'malformed_json'
  | 'malformed_yaml'
  | 'max_depth_exceeded'
  | 'max_keys_exceeded'
  | 'prototype_pollution_key'
  | 'yaml_alias_bomb';

export type SafeStructuredParseResult<T = unknown> =
  | { ok: true; value: T; bytes: number; maxObservedDepth: number }
  | { ok: false; code: StructuredParseErrorCode; error: string; bytes: number };

const DANGEROUS_OBJECT_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export function safeParseStructuredPayload<T = unknown>(
  rawText: string,
  format: 'json' | 'yaml_frontmatter' = 'json',
  limits: { maxBytes?: number; maxDepth?: number; maxKeys?: number } = {},
): SafeStructuredParseResult<T> {
  const maxBytes = Math.max(256, limits.maxBytes ?? 256 * 1024);
  const maxDepth = Math.max(2, limits.maxDepth ?? 12);
  const maxKeys = Math.max(10, limits.maxKeys ?? 2000);
  const src = String(rawText ?? '');
  const bytes = Buffer.byteLength(src, 'utf8');

  if (bytes > maxBytes) {
    return {
      ok: false,
      code: 'payload_too_large',
      error: `Payload size ${bytes} bytes exceeds safe limit of ${maxBytes} bytes.`,
      bytes,
    };
  }

  if (format === 'yaml_frontmatter') {
    const anchorMatches = src.match(/(?:^|[\s:,\[\{])[&*][A-Za-z0-9_-]+/gm) ?? [];
    if (anchorMatches.length > 8) {
      return {
        ok: false,
        code: 'yaml_alias_bomb',
        error: `YAML frontmatter contains ${anchorMatches.length} anchors/aliases (potential billion-laughs expansion).`,
        bytes,
      };
    }

    const lines = src.split(/\r?\n/);
    const out: Record<string, string> = {};
    let keyCount = 0;

    for (const rawLine of lines) {
      if (rawLine.length > 8192) {
        return {
          ok: false,
          code: 'payload_too_large',
          error: 'Single YAML frontmatter line exceeds 8192-character safety cap.',
          bytes,
        };
      }
      const trimmed = rawLine.trim();
      if (!trimmed || trimmed.startsWith('#') || trimmed === '---') continue;
      if (/^-\s+/.test(trimmed)) continue; // simple list continuation line
      const colonIdx = trimmed.indexOf(':');
      if (colonIdx <= 0) {
        return {
          ok: false,
          code: 'malformed_yaml',
          error: `Malformed YAML frontmatter line: '${trimmed.slice(0, 60)}'`,
          bytes,
        };
      }
      const key = trimmed.slice(0, colonIdx).trim();
      const val = trimmed.slice(colonIdx + 1).trim().replace(/^["']|["']$/g, '');
      if (DANGEROUS_OBJECT_KEYS.has(key)) {
        return {
          ok: false,
          code: 'prototype_pollution_key',
          error: `Rejected disallowed prototype-pollution key '${key}' in YAML frontmatter.`,
          bytes,
        };
      }
      keyCount += 1;
      if (keyCount > maxKeys) {
        return {
          ok: false,
          code: 'max_keys_exceeded',
          error: `YAML frontmatter exceeded ${maxKeys} keys.`,
          bytes,
        };
      }
      out[key] = val;
    }

    return { ok: true, value: out as T, bytes, maxObservedDepth: 1 };
  }

  // JSON path: detect raw dangerous keys before JS object creation drops __proto__
  if (/"(?:__proto__|constructor|prototype)"\s*:/i.test(src)) {
    return {
      ok: false,
      code: 'prototype_pollution_key',
      error: 'Rejected disallowed prototype-pollution key inside JSON payload.',
      bytes,
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(src);
  } catch (err) {
    return {
      ok: false,
      code: 'malformed_json',
      error: err instanceof Error ? `Malformed JSON: ${err.message}` : 'Malformed JSON payload.',
      bytes,
    };
  }

  let maxObservedDepth = 0;
  let totalKeys = 0;

  const inspect = (node: unknown, depth: number): SafeStructuredParseResult<T> | null => {
    if (depth > maxObservedDepth) maxObservedDepth = depth;
    if (depth > maxDepth) {
      return {
        ok: false,
        code: 'max_depth_exceeded',
        error: `JSON nesting depth exceeded safe limit of ${maxDepth}.`,
        bytes,
      };
    }
    if (Array.isArray(node)) {
      if (node.length > maxKeys) {
        return {
          ok: false,
          code: 'max_keys_exceeded',
          error: `JSON array length ${node.length} exceeded safe limit of ${maxKeys}.`,
          bytes,
        };
      }
      for (const item of node) {
        const err = inspect(item, depth + 1);
        if (err) return err;
      }
      return null;
    }
    if (node && typeof node === 'object') {
      const entries = Object.entries(node as Record<string, unknown>);
      totalKeys += entries.length;
      if (totalKeys > maxKeys) {
        return {
          ok: false,
          code: 'max_keys_exceeded',
          error: `JSON total key count exceeded safe limit of ${maxKeys}.`,
          bytes,
        };
      }
      for (const [k, v] of entries) {
        if (DANGEROUS_OBJECT_KEYS.has(k)) {
          return {
            ok: false,
            code: 'prototype_pollution_key',
            error: `Rejected disallowed key '${k}' in JSON payload.`,
            bytes,
          };
        }
        const err = inspect(v, depth + 1);
        if (err) return err;
      }
    }
    return null;
  };

  const violation = inspect(parsed, 0);
  if (violation) return violation;

  return { ok: true, value: parsed as T, bytes, maxObservedDepth };
}

// ── 3. Official MCP Registry Live Client (registry.modelcontextprotocol.io/v0.1) ──

export interface OfficialMcpRegistryServer {
  name: string;
  title: string;
  description: string;
  version: string;
  repositoryUrl: string | null;
  packages: Array<{
    registryType: string;
    identifier: string;
    version: string;
    transportType: string;
  }>;
  remotes: Array<{
    type: string;
    url: string;
  }>;
  estimatedRamMb: number;
  hardwareFit: 'zero_ram_remote' | 'fit_local_stdio' | 'stage_heavy_oci';
  typosquatFindings: TyposquatFinding[];
  updatedAt: string | null;
}

export interface OfficialMcpRegistryResponse {
  source: 'registry.modelcontextprotocol.io/v0.1';
  fetchedAt: string;
  query: string;
  count: number;
  nextCursor: string | null;
  servers: OfficialMcpRegistryServer[];
  error?: string;
}

export async function fetchOfficialMcpRegistry(
  opts: { search?: string; limit?: number; cursor?: string; fetchImpl?: FetchLike } = {},
): Promise<OfficialMcpRegistryResponse> {
  const fetchFn: FetchLike = opts.fetchImpl ?? (globalThis.fetch as unknown as FetchLike);
  const query = String(opts.search || '').trim();
  const limit = Math.max(1, Math.min(30, Math.round(opts.limit ?? 15)));
  const fetchedAt = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');

  const url = new URL('https://registry.modelcontextprotocol.io/v0.1/servers');
  url.searchParams.set('limit', String(limit));
  if (query) url.searchParams.set('search', query);
  if (opts.cursor) url.searchParams.set('cursor', opts.cursor);
  assertAllowedEcosystemUrl(url.toString());

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    const res = await fetchFn(url.toString(), {
      method: 'GET',
      headers: { Accept: 'application/json', 'User-Agent': 'Sprout-OS/1.0' },
      signal: controller.signal,
    }).finally(() => clearTimeout(timer));

    if (!res.ok) {
      return {
        source: 'registry.modelcontextprotocol.io/v0.1',
        fetchedAt,
        query,
        count: 0,
        nextCursor: null,
        servers: [],
        error: `Official MCP Registry returned HTTP ${res.status}`,
      };
    }

    const rawText = await res.text();
    const safe = safeParseStructuredPayload<{
      servers?: Array<{ server?: Record<string, unknown>; _meta?: Record<string, unknown> }>;
      metadata?: { nextCursor?: string };
    }>(rawText, 'json', { maxBytes: 1024 * 1024, maxDepth: 16, maxKeys: 12_000 });

    if (!safe.ok) {
      return {
        source: 'registry.modelcontextprotocol.io/v0.1',
        fetchedAt,
        query,
        count: 0,
        nextCursor: null,
        servers: [],
        error: `Registry payload rejected: ${safe.error}`,
      };
    }

    const rawList = Array.isArray(safe.value.servers) ? safe.value.servers : [];
    const servers: OfficialMcpRegistryServer[] = [];

    for (const entry of rawList) {
      const s = (entry?.server ?? entry) as Record<string, unknown> | undefined;
      if (!s || typeof s !== 'object') continue;
      const name = String(s.name || '').trim();
      if (!name) continue;
      const title = String(s.title || name).trim();
      const description = String(s.description || '').trim();
      const version = String(s.version || 'latest').trim();
      const repoObj = s.repository as { url?: string } | undefined;
      const repositoryUrl = repoObj?.url ? String(repoObj.url).trim() : null;

      const rawPackages = Array.isArray(s.packages) ? (s.packages as Array<Record<string, unknown>>) : [];
      const packages = rawPackages.map((p) => ({
        registryType: String(p.registryType || p.registry_type || 'unknown').toLowerCase(),
        identifier: String(p.identifier || p.name || '').trim(),
        version: String(p.version || 'latest').trim(),
        transportType: String(
          (p.transport as { type?: string } | undefined)?.type || 'stdio',
        ).toLowerCase(),
      }));

      const rawRemotes = Array.isArray(s.remotes) ? (s.remotes as Array<Record<string, unknown>>) : [];
      const remotes = rawRemotes
        .map((r) => ({
          type: String(r.type || 'streamable-http').toLowerCase(),
          url: String(r.url || '').trim(),
        }))
        .filter((r) => r.url.startsWith('https://'));

      const hasRemote = remotes.length > 0;
      const hasOciOnly =
        !hasRemote &&
        packages.length > 0 &&
        packages.every((p) => p.registryType === 'oci' || p.registryType === 'docker');
      const estimatedRamMb = hasRemote ? 0 : hasOciOnly ? 260 : 85;
      const hardwareFit: OfficialMcpRegistryServer['hardwareFit'] = hasRemote
        ? 'zero_ram_remote'
        : hasOciOnly
          ? 'stage_heavy_oci'
          : 'fit_local_stdio';

      const typosquatFindings: TyposquatFinding[] = [];
      for (const pkg of packages) {
        if (!pkg.identifier) continue;
        const eco =
          pkg.registryType === 'npm'
            ? 'npm'
            : pkg.registryType === 'pypi'
              ? 'pypi'
              : pkg.registryType === 'oci'
                ? 'oci'
                : 'unknown';
        const scan = detectDependencyConfusionAndTyposquatting(pkg.identifier, eco);
        typosquatFindings.push(...scan.findings);
      }

      const meta = entry?._meta as Record<string, unknown> | undefined;
      const officialMeta = (meta?.['io.modelcontextprotocol.registry/official'] ?? meta) as
        | { updatedAt?: string }
        | undefined;

      servers.push({
        name,
        title,
        description,
        version,
        repositoryUrl,
        packages,
        remotes,
        estimatedRamMb,
        hardwareFit,
        typosquatFindings,
        updatedAt: officialMeta?.updatedAt ? String(officialMeta.updatedAt) : null,
      });
    }

    // Deterministic sort: zero-RAM remotes first, then alphabetical name
    servers.sort(
      (a, b) =>
        a.estimatedRamMb - b.estimatedRamMb || a.name.localeCompare(b.name),
    );

    return {
      source: 'registry.modelcontextprotocol.io/v0.1',
      fetchedAt,
      query,
      count: servers.length,
      nextCursor: safe.value.metadata?.nextCursor ? String(safe.value.metadata.nextCursor) : null,
      servers,
    };
  } catch (err) {
    return {
      source: 'registry.modelcontextprotocol.io/v0.1',
      fetchedAt,
      query,
      count: 0,
      nextCursor: null,
      servers: [],
      error: err instanceof Error ? err.message : 'Official MCP Registry unreachable.',
    };
  }
}

// ── 4. Google deps.dev v3 OpenSSF Scorecard + Package License/SLSA Intelligence ──

export interface OpenSsfScorecardCheck {
  name: string;
  score: number;
  reason: string;
}

export interface OpenSsfScorecardReport {
  repo: string;
  source: 'api.deps.dev/v3';
  available: boolean;
  overallScore: number | null;
  date: string | null;
  checks: OpenSsfScorecardCheck[];
  riskVerdict: 'strong' | 'moderate' | 'weak' | 'unavailable';
  error?: string;
}

export interface DepsDevPackageReport {
  ecosystem: 'npm' | 'pypi';
  packageName: string;
  version: string | null;
  source: 'api.deps.dev/v3';
  available: boolean;
  licenses: string[];
  advisoryIds: string[];
  slsaProvenanceCount: number;
  publishedAt: string | null;
  typosquatFindings: TyposquatFinding[];
  error?: string;
}

export function normalizeGithubRepoSlug(input: string): string | null {
  const cleaned = String(input || '')
    .trim()
    .replace(/^https?:\/\/github\.com\//i, '')
    .replace(/^github\.com\//i, '')
    .replace(/\.git$/i, '')
    .replace(/\/+$/, '');
  const parts = cleaned.split('/').filter(Boolean);
  if (parts.length < 2) return null;
  const owner = parts[0];
  const repo = parts[1];
  if (!/^[A-Za-z0-9_.-]+$/.test(owner) || !/^[A-Za-z0-9_.-]+$/.test(repo)) return null;
  return `${owner}/${repo}`;
}

export async function fetchDepsDevProjectScorecard(
  repoInput: string,
  fetchImpl?: FetchLike,
): Promise<OpenSsfScorecardReport> {
  const fetchFn: FetchLike = fetchImpl ?? (globalThis.fetch as unknown as FetchLike);
  const slug = normalizeGithubRepoSlug(repoInput);
  if (!slug) {
    return {
      repo: String(repoInput || ''),
      source: 'api.deps.dev/v3',
      available: false,
      overallScore: null,
      date: null,
      checks: [],
      riskVerdict: 'unavailable',
      error: 'Invalid GitHub owner/repo slug.',
    };
  }

  const projectKey = encodeURIComponent(`github.com/${slug}`);
  const url = `https://api.deps.dev/v3/projects/${projectKey}`;
  assertAllowedEcosystemUrl(url);

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    const res = await fetchFn(url, {
      method: 'GET',
      headers: { Accept: 'application/json', 'User-Agent': 'Sprout-OS/1.0' },
      signal: controller.signal,
    }).finally(() => clearTimeout(timer));

    if (!res.ok) {
      return {
        repo: slug,
        source: 'api.deps.dev/v3',
        available: false,
        overallScore: null,
        date: null,
        checks: [],
        riskVerdict: 'unavailable',
        error: `deps.dev returned HTTP ${res.status}`,
      };
    }

    const raw = (await res.json()) as {
      scorecard?: {
        date?: string;
        overallScore?: number;
        checks?: Array<{ name?: string; score?: number; reason?: string }>;
      };
    };
    const sc = raw?.scorecard;
    if (!sc || typeof sc.overallScore !== 'number') {
      return {
        repo: slug,
        source: 'api.deps.dev/v3',
        available: false,
        overallScore: null,
        date: null,
        checks: [],
        riskVerdict: 'unavailable',
        error: 'No OpenSSF Scorecard published for this repository yet.',
      };
    }

    const overallScore = Number(sc.overallScore.toFixed(1));
    const checks: OpenSsfScorecardCheck[] = (Array.isArray(sc.checks) ? sc.checks : [])
      .map((c) => ({
        name: String(c.name || ''),
        score: typeof c.score === 'number' ? c.score : -1,
        reason: String(c.reason || ''),
      }))
      .filter((c) => c.name);

    const riskVerdict: OpenSsfScorecardReport['riskVerdict'] =
      overallScore >= 7 ? 'strong' : overallScore >= 5 ? 'moderate' : 'weak';

    return {
      repo: slug,
      source: 'api.deps.dev/v3',
      available: true,
      overallScore,
      date: sc.date ? String(sc.date) : null,
      checks,
      riskVerdict,
    };
  } catch (err) {
    return {
      repo: slug,
      source: 'api.deps.dev/v3',
      available: false,
      overallScore: null,
      date: null,
      checks: [],
      riskVerdict: 'unavailable',
      error: err instanceof Error ? err.message : 'deps.dev request failed.',
    };
  }
}

export async function fetchDepsDevPackageIntel(
  ecosystem: 'npm' | 'pypi',
  packageName: string,
  version?: string,
  fetchImpl?: FetchLike,
): Promise<DepsDevPackageReport> {
  const fetchFn: FetchLike = fetchImpl ?? (globalThis.fetch as unknown as FetchLike);
  const cleanPkg = String(packageName || '').trim();
  const typosquat = detectDependencyConfusionAndTyposquatting(cleanPkg, ecosystem);

  if (!cleanPkg) {
    return {
      ecosystem,
      packageName: cleanPkg,
      version: null,
      source: 'api.deps.dev/v3',
      available: false,
      licenses: [],
      advisoryIds: [],
      slsaProvenanceCount: 0,
      publishedAt: null,
      typosquatFindings: typosquat.findings,
      error: 'Empty package name.',
    };
  }

  try {
    let resolvedVersion = version ? String(version).trim().replace(/^[\^~>=<]+/, '') : '';
    const encodedPkg = encodeURIComponent(cleanPkg);

    if (!resolvedVersion || resolvedVersion === 'latest') {
      const pkgUrl = `https://api.deps.dev/v3/systems/${ecosystem}/packages/${encodedPkg}`;
      assertAllowedEcosystemUrl(pkgUrl);
      const c1 = new AbortController();
      const t1 = setTimeout(() => c1.abort(), 5500);
      const pkgRes = await fetchFn(pkgUrl, {
        method: 'GET',
        headers: { Accept: 'application/json', 'User-Agent': 'Sprout-OS/1.0' },
        signal: c1.signal,
      }).finally(() => clearTimeout(t1));

      if (!pkgRes.ok) {
        return {
          ecosystem,
          packageName: cleanPkg,
          version: null,
          source: 'api.deps.dev/v3',
          available: false,
          licenses: [],
          advisoryIds: [],
          slsaProvenanceCount: 0,
          publishedAt: null,
          typosquatFindings: typosquat.findings,
          error: `deps.dev package lookup returned HTTP ${pkgRes.status}`,
        };
      }
      const pkgJson = (await pkgRes.json()) as {
        versions?: Array<{ versionKey?: { version?: string }; isDefault?: boolean }>;
      };
      const versions = Array.isArray(pkgJson.versions) ? pkgJson.versions : [];
      const def = versions.find((v) => v.isDefault) ?? versions[versions.length - 1];
      resolvedVersion = String(def?.versionKey?.version || '').trim();
    }

    if (!resolvedVersion) {
      return {
        ecosystem,
        packageName: cleanPkg,
        version: null,
        source: 'api.deps.dev/v3',
        available: false,
        licenses: [],
        advisoryIds: [],
        slsaProvenanceCount: 0,
        publishedAt: null,
        typosquatFindings: typosquat.findings,
        error: 'Could not resolve package version from deps.dev.',
      };
    }

    const verUrl = `https://api.deps.dev/v3/systems/${ecosystem}/packages/${encodedPkg}/versions/${encodeURIComponent(resolvedVersion)}`;
    assertAllowedEcosystemUrl(verUrl);
    const c2 = new AbortController();
    const t2 = setTimeout(() => c2.abort(), 5500);
    const verRes = await fetchFn(verUrl, {
      method: 'GET',
      headers: { Accept: 'application/json', 'User-Agent': 'Sprout-OS/1.0' },
      signal: c2.signal,
    }).finally(() => clearTimeout(t2));

    if (!verRes.ok) {
      return {
        ecosystem,
        packageName: cleanPkg,
        version: resolvedVersion,
        source: 'api.deps.dev/v3',
        available: false,
        licenses: [],
        advisoryIds: [],
        slsaProvenanceCount: 0,
        publishedAt: null,
        typosquatFindings: typosquat.findings,
        error: `deps.dev version lookup returned HTTP ${verRes.status}`,
      };
    }

    const verJson = (await verRes.json()) as {
      licenses?: string[];
      advisoryKeys?: Array<{ id?: string }>;
      slsaProvenances?: unknown[];
      publishedAt?: string;
    };

    return {
      ecosystem,
      packageName: cleanPkg,
      version: resolvedVersion,
      source: 'api.deps.dev/v3',
      available: true,
      licenses: Array.isArray(verJson.licenses) ? verJson.licenses.map(String) : [],
      advisoryIds: Array.isArray(verJson.advisoryKeys)
        ? verJson.advisoryKeys.map((a) => String(a?.id || '')).filter(Boolean)
        : [],
      slsaProvenanceCount: Array.isArray(verJson.slsaProvenances) ? verJson.slsaProvenances.length : 0,
      publishedAt: verJson.publishedAt ? String(verJson.publishedAt) : null,
      typosquatFindings: typosquat.findings,
    };
  } catch (err) {
    return {
      ecosystem,
      packageName: cleanPkg,
      version: version ?? null,
      source: 'api.deps.dev/v3',
      available: false,
      licenses: [],
      advisoryIds: [],
      slsaProvenanceCount: 0,
      publishedAt: null,
      typosquatFindings: typosquat.findings,
      error: err instanceof Error ? err.message : 'deps.dev request failed.',
    };
  }
}
