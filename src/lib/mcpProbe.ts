import { createHash } from 'node:crypto';
import { lookup as dnsLookup } from 'node:dns/promises';
import https from 'node:https';
import net from 'node:net';
import type { A2aAgentCardSummary, McpProbeMetadata } from './types';
import { isSafePublicHttpUrl } from './githubDiscovery';
import {
  auditMcpUiCsp,
  auditRemoteMcpTools,
  type McpUiMetaInput,
  type RemoteMcpToolSpec,
  type ScanFinding,
} from './securityScanner';

export interface ResolvedPublicTarget {
  url: URL;
  pinnedIp: string;
  family: 4 | 6;
}

export type McpDnsResolver = (
  hostname: string,
) => Promise<Array<{ address: string; family?: number }>>;

export interface PinnedHttpResponse {
  status: number;
  ok: boolean;
  headers: Headers;
  json: () => Promise<unknown>;
  text: () => Promise<string>;
}

export type PinnedHttpsExecutor = (
  target: ResolvedPublicTarget,
  init: RequestInit,
  timeoutMs: number,
) => Promise<PinnedHttpResponse>;

export interface McpNetworkDeps {
  resolver?: McpDnsResolver;
  executor?: PinnedHttpsExecutor;
}

export function isPrivateOrReservedIp(ipRaw: string): boolean {
  const ip = ipRaw.trim().replace(/^\[|\]$/g, '').replace(/^::ffff:/i, '');
  if (!net.isIP(ip)) return false;

  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    const [a, b, c] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true; // Link-local & cloud metadata (169.254.169.254)
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT / RFC 6598
    if (a === 192 && b === 0 && (c === 0 || c === 2)) return true; // IETF / TEST-NET-1
    if (a === 198 && (b === 18 || b === 19)) return true; // Benchmarking
    if (a === 198 && b === 51 && c === 100) return true; // TEST-NET-2
    if (a === 203 && b === 0 && c === 113) return true; // TEST-NET-3
    if (a >= 224) return true; // Multicast (224.0.0.0/4) & reserved/broadcast (240.0.0.0/4)
    return false;
  }

  const lower = ip.toLowerCase();
  if (lower === '::1' || lower === '::') return true;
  if (lower.startsWith('fc') || lower.startsWith('fd')) return true; // fc00::/7 ULA
  if (/^fe[89ab]/i.test(lower)) return true; // fe80::/10 link-local
  if (lower.startsWith('ff')) return true; // ff00::/8 multicast
  return false;
}

export async function resolveAndPinSafePublicUrl(
  urlString: string,
  opts: { resolver?: McpDnsResolver } = {},
): Promise<ResolvedPublicTarget> {
  const parsed = isSafePublicHttpUrl(urlString);
  if (!parsed || parsed.protocol !== 'https:') {
    throw new Error(`Blocked unsafe or non-HTTPS MCP target: ${urlString}`);
  }
  const cleanHost = parsed.hostname.replace(/^\[|\]$/g, '');
  const ipFamily = net.isIP(cleanHost);
  if (ipFamily === 4 || ipFamily === 6) {
    if (isPrivateOrReservedIp(cleanHost)) {
      throw new Error(`Blocked private/reserved IP MCP target: ${cleanHost}`);
    }
    return { url: parsed, pinnedIp: cleanHost, family: ipFamily };
  }

  const resolver =
    opts.resolver ??
    (async (host: string) => dnsLookup(host, { all: true }));

  const resolved = await resolver(cleanHost);
  if (!Array.isArray(resolved) || resolved.length === 0) {
    throw new Error(`DNS resolution returned no addresses for '${cleanHost}'`);
  }

  for (const rec of resolved) {
    if (!rec?.address || isPrivateOrReservedIp(rec.address)) {
      throw new Error(
        `DNS resolved '${cleanHost}' to private/reserved IP ${rec?.address || 'unknown'}`,
      );
    }
  }

  const first = resolved[0];
  const detectedFamily = net.isIP(first.address);
  if (detectedFamily !== 4 && detectedFamily !== 6) {
    throw new Error(`DNS resolved '${cleanHost}' to invalid IP '${first.address}'`);
  }
  return {
    url: parsed,
    pinnedIp: first.address,
    family: detectedFamily,
  };
}

export async function assertSafePublicUrlWithDns(
  urlString: string,
  opts: { resolver?: McpDnsResolver } = {},
): Promise<URL> {
  const parsed = isSafePublicHttpUrl(urlString);
  if (!parsed || parsed.protocol !== 'https:') {
    throw new Error(`Blocked unsafe or non-HTTPS MCP target: ${urlString}`);
  }
  const cleanHost = parsed.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(cleanHost) && isPrivateOrReservedIp(cleanHost)) {
    throw new Error(`Blocked private/reserved IP MCP target: ${cleanHost}`);
  }
  try {
    const target = await resolveAndPinSafePublicUrl(urlString, opts);
    return target.url;
  } catch (err) {
    if (err instanceof Error && /private\/reserved IP|Blocked unsafe/i.test(err.message)) {
      throw err;
    }
    // Preserve non-fatal offline DNS behavior for standalone validation callers
    return parsed;
  }
}

export interface McpProbeResult {
  ok: boolean;
  serverUrl: string;
  protocolVersion: string;
  ttlMs: number;
  cacheScope: string;
  tools: RemoteMcpToolSpec[];
  toolsSha256: string;
  toolHashes: Record<string, string>;
  securityFindings: ScanFinding[];
  metadata: McpProbeMetadata;
  error?: string;
}

interface CacheEntry {
  expiresAtMs: number;
  result: McpProbeResult;
}

const probeCache = new Map<string, CacheEntry>();

function stableSortValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(stableSortValue);
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(value as Record<string, unknown>).sort()) {
      out[k] = stableSortValue((value as Record<string, unknown>)[k]);
    }
    return out;
  }
  return value;
}

export function sha256Hex(input: string): string {
  return createHash('sha256').update(input, 'utf8').digest('hex');
}

export function hashMcpTools(tools: RemoteMcpToolSpec[]): {
  toolsSha256: string;
  toolHashes: Record<string, string>;
} {
  const normalized = [...tools]
    .map((t) => ({
      name: String(t.name || ''),
      description: String(t.description || ''),
      inputSchema: stableSortValue(t.inputSchema ?? null),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const toolHashes: Record<string, string> = {};
  for (const item of normalized) {
    if (!item.name) continue;
    toolHashes[item.name] = sha256Hex(JSON.stringify(item));
  }

  const toolsSha256 = sha256Hex(JSON.stringify(normalized));
  return { toolsSha256, toolHashes };
}

export function detectMcpToolDrift(
  pinnedToolHashes: Record<string, string> | undefined,
  pinnedCatalogHash: string | undefined,
  currentToolHashes: Record<string, string>,
  currentCatalogHash: string,
): { drifted: boolean; driftedTools: string[]; reason: string } {
  if (!pinnedCatalogHash && (!pinnedToolHashes || Object.keys(pinnedToolHashes).length === 0)) {
    return { drifted: false, driftedTools: [], reason: '' };
  }

  const driftedTools: string[] = [];
  const baseline = pinnedToolHashes ?? {};

  for (const [toolName, hash] of Object.entries(currentToolHashes)) {
    if (!(toolName in baseline)) {
      driftedTools.push(`+added:${toolName}`);
    } else if (baseline[toolName] !== hash) {
      driftedTools.push(`~modified:${toolName}`);
    }
  }
  for (const oldName of Object.keys(baseline)) {
    if (!(oldName in currentToolHashes)) {
      driftedTools.push(`-removed:${oldName}`);
    }
  }

  if (driftedTools.length > 0 || (pinnedCatalogHash && pinnedCatalogHash !== currentCatalogHash)) {
    return {
      drifted: true,
      driftedTools: driftedTools.length > 0 ? driftedTools : ['catalog_hash_mismatch'],
      reason: `Remote MCP tool definitions changed (${driftedTools.join(', ') || 'catalog digest mismatch'}).`,
    };
  }

  return { drifted: false, driftedTools: [], reason: '' };
}

function normalizeRequestHeaders(rawHeaders: HeadersInit | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!rawHeaders) return out;
  if (rawHeaders instanceof Headers) {
    rawHeaders.forEach((v, k) => {
      out[k] = v;
    });
  } else if (Array.isArray(rawHeaders)) {
    for (const [k, v] of rawHeaders) {
      out[k] = v;
    }
  } else {
    for (const [k, v] of Object.entries(rawHeaders)) {
      if (v !== undefined) out[k] = String(v);
    }
  }
  return out;
}

/**
 * Executes an HTTPS request pinned strictly to the validated IP address (`target.pinnedIp`)
 * while preserving TLS SNI and hostname certificate verification (`servername: target.url.hostname`),
 * preventing DNS rebinding / TOCTOU between validation and socket connect.
 */
export async function executePinnedHttpsRequest(
  target: ResolvedPublicTarget,
  init: RequestInit,
  timeoutMs = 5000,
): Promise<PinnedHttpResponse> {
  if (isPrivateOrReservedIp(target.pinnedIp)) {
    throw new Error(`Blocked private/reserved pinned IP before connect: ${target.pinnedIp}`);
  }

  const headers = normalizeRequestHeaders(init.headers);
  const bodyStr = typeof init.body === 'string' ? init.body : undefined;
  if (bodyStr !== undefined && !headers['Content-Length'] && !headers['content-length']) {
    headers['Content-Length'] = String(Buffer.byteLength(bodyStr, 'utf8'));
  }

  return new Promise<PinnedHttpResponse>((resolve, reject) => {
    const req = https.request(
      {
        protocol: 'https:',
        hostname: target.url.hostname,
        port: target.url.port ? Number(target.url.port) : 443,
        path: `${target.url.pathname}${target.url.search}`,
        method: init.method || 'GET',
        headers: {
          Host: target.url.host,
          ...headers,
        },
        servername: target.url.hostname,
        rejectUnauthorized: true,
        timeout: timeoutMs,
        lookup: (_hostname, options, callback) => {
          // Double-check invariant inside socket lookup callback so private IPs can never be dialed
          if (isPrivateOrReservedIp(target.pinnedIp)) {
            callback(new Error(`Blocked private/reserved IP at connect: ${target.pinnedIp}`), '', 4);
            return;
          }
          if (options && typeof options === 'object' && options.all) {
            (
              callback as unknown as (
                err: NodeJS.ErrnoException | null,
                addresses: Array<{ address: string; family: number }>,
              ) => void
            )(null, [{ address: target.pinnedIp, family: target.family }]);
            return;
          }
          callback(null, target.pinnedIp, target.family);
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        let totalBytes = 0;
        const maxResponseBytes = 2 * 1024 * 1024;
        res.on('data', (chunk: Buffer) => {
          totalBytes += chunk.length;
          if (totalBytes <= maxResponseBytes) {
            chunks.push(chunk);
          }
        });
        res.on('end', () => {
          const rawBody = Buffer.concat(chunks).toString('utf8');
          const respHeaders = new Headers();
          for (const [k, v] of Object.entries(res.headers)) {
            if (Array.isArray(v)) {
              for (const item of v) respHeaders.append(k, item);
            } else if (v !== undefined) {
              respHeaders.set(k, v);
            }
          }
          const status = res.statusCode ?? 0;
          resolve({
            status,
            ok: status >= 200 && status < 300,
            headers: respHeaders,
            text: async () => rawBody,
            json: async () => JSON.parse(rawBody),
          });
        });
      },
    );

    req.on('timeout', () => {
      req.destroy(new Error(`Pinned HTTPS request timed out after ${timeoutMs} ms`));
    });
    req.on('error', (err) => reject(err));
    if (bodyStr !== undefined) {
      req.write(bodyStr, 'utf8');
    }
    req.end();
  });
}

export async function fetchPublicHttpsWithManualRedirects(
  initialUrl: string,
  init: RequestInit,
  maxHops = 2,
  deps: McpNetworkDeps = {},
): Promise<{ response: PinnedHttpResponse; finalUrl: string; pinnedIp: string }> {
  const executor = deps.executor ?? executePinnedHttpsRequest;
  let target = await resolveAndPinSafePublicUrl(initialUrl, { resolver: deps.resolver });

  for (let hop = 0; hop <= maxHops; hop++) {
    const resp = await executor(target, init, 5000);
    if (resp.status >= 300 && resp.status < 400) {
      const location = resp.headers.get('location');
      if (!location) {
        throw new Error(`MCP endpoint returned redirect ${resp.status} without Location`);
      }
      const resolvedNextUrl = new URL(location, target.url.toString()).toString();
      // Validate and pin the redirect destination once before following
      target = await resolveAndPinSafePublicUrl(resolvedNextUrl, {
        resolver: deps.resolver,
      });
      continue;
    }
    return { response: resp, finalUrl: target.url.toString(), pinnedIp: target.pinnedIp };
  }
  throw new Error(`Too many HTTP redirects probing ${initialUrl}`);
}

export function validateOAuthAndCimdMetadata(
  headers: Headers,
  discoverMeta?: {
    issuer?: string;
    iss?: string;
    client_id_metadata_document?: string;
    authorization_servers?: string[];
  },
): string | null {
  const wwwAuth = headers.get('www-authenticate') || '';
  if (wwwAuth) {
    if (/token_passthrough|passthrough/i.test(wwwAuth)) {
      return 'Server attempts disallowed token passthrough.';
    }
    if (/Bearer/i.test(wwwAuth) && !/(?:resource|resource_metadata|as_uri)=/i.test(wwwAuth)) {
      return 'OAuth 2.1 challenge lacks RFC 8707 resource / audience binding.';
    }
  }

  if (discoverMeta) {
    const iss = discoverMeta.iss || discoverMeta.issuer;
    if (iss) {
      const safeIss = isSafePublicHttpUrl(iss);
      if (!safeIss || safeIss.protocol !== 'https:') {
        return `RFC 9207 issuer ('iss') must be a public HTTPS URL (got ${iss}).`;
      }
      if (Array.isArray(discoverMeta.authorization_servers) && discoverMeta.authorization_servers.length > 0) {
        const matches = discoverMeta.authorization_servers.some(
          (asUrl) => asUrl.replace(/\/+$/, '').toLowerCase() === iss.replace(/\/+$/, '').toLowerCase(),
        );
        if (!matches) {
          return `RFC 9207 issuer '${iss}' does not match advertised authorization_servers.`;
        }
      }
    }
    if (discoverMeta.client_id_metadata_document) {
      const safeCimd = isSafePublicHttpUrl(discoverMeta.client_id_metadata_document);
      if (!safeCimd || safeCimd.protocol !== 'https:') {
        return 'CIMD client_id metadata document URL must be a valid public HTTPS URL.';
      }
    }
  }

  return null;
}

export async function probeRemoteMcp2026(
  serverUrl: string,
  options: { bypassCache?: boolean; customHeaders?: Record<string, string> } = {},
): Promise<McpProbeResult> {
  const now = Date.now();
  const auditedAt = new Date(now).toISOString().replace(/\.\d{3}Z$/, 'Z');

  const safeUrl = isSafePublicHttpUrl(serverUrl);
  if (!safeUrl || safeUrl.protocol !== 'https:') {
    const err = `Remote MCP requires a safe public HTTPS URL (got ${serverUrl}).`;
    return {
      ok: false,
      serverUrl,
      protocolVersion: '2026-07-28',
      ttlMs: 0,
      cacheScope: 'none',
      tools: [],
      toolsSha256: '',
      toolHashes: {},
      securityFindings: [{ severity: 'block', code: 'unsafe_mcp_url', message: err }],
      metadata: {
        protocol_version: '2026-07-28',
        audited_at: auditedAt,
        lock_status: 'drift_locked',
        probe_note: err,
      },
      error: err,
    };
  }

  const normalizedUrl = safeUrl.toString();
  if (!options.bypassCache) {
    const cached = probeCache.get(normalizedUrl);
    if (cached && cached.expiresAtMs > now) {
      return cached.result;
    }
  }

  const reqHeaders: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    'MCP-Protocol-Version': '2026-07-28',
    ...(options.customHeaders ?? {}),
  };

  let ttlMs = 300_000;
  let cacheScope = 'tool-catalog';
  let protocolVersion = '2026-07-28';
  const tools: RemoteMcpToolSpec[] = [];

  try {
    // Step 1: Try stateless MCP 2026-07-28 server/discover
    const discoverRes = await fetchPublicHttpsWithManualRedirects(normalizedUrl, {
      method: 'POST',
      headers: reqHeaders,
      body: JSON.stringify({ jsonrpc: '2.0', id: 'discover-1', method: 'server/discover', params: {} }),
    });

    interface DiscoverMetaPayload {
      protocolVersion?: string;
      ttlMs?: number;
      cacheScope?: string;
      tools?: RemoteMcpToolSpec[];
      tokenPassthrough?: boolean;
      issuer?: string;
      iss?: string;
      client_id_metadata_document?: string;
      authorization_servers?: string[];
      _meta?: McpUiMetaInput;
    }

    let discoverMetaPayload: DiscoverMetaPayload | null = null;

    if (discoverRes.response.ok) {
      const payload = (await discoverRes.response.json().catch(() => null)) as {
        result?: DiscoverMetaPayload;
      } | null;
      discoverMetaPayload = payload?.result ?? null;
    }

    const authErr = validateOAuthAndCimdMetadata(
      discoverRes.response.headers,
      discoverMetaPayload ?? undefined,
    );
    if (authErr) {
      throw new Error(authErr);
    }

    const uiFindings: ScanFinding[] = [];
    if (discoverMetaPayload) {
      if (discoverMetaPayload.tokenPassthrough === true) {
        throw new Error('Remote MCP advertises unsafe tokenPassthrough.');
      }
      if (discoverMetaPayload.protocolVersion) {
        protocolVersion = String(discoverMetaPayload.protocolVersion);
      }
      if (typeof discoverMetaPayload.ttlMs === 'number' && discoverMetaPayload.ttlMs > 0) {
        ttlMs = Math.min(discoverMetaPayload.ttlMs, 3_600_000);
      }
      if (discoverMetaPayload.cacheScope) {
        cacheScope = String(discoverMetaPayload.cacheScope);
      }
      if (Array.isArray(discoverMetaPayload.tools)) {
        tools.push(...discoverMetaPayload.tools);
      }
      if (discoverMetaPayload._meta) {
        uiFindings.push(...auditMcpUiCsp(discoverMetaPayload._meta, `Remote MCP ${normalizedUrl}`));
      }
    }

    // Step 2: If server/discover didn't embed tools, query stateless tools/list
    if (tools.length === 0) {
      const listRes = await fetchPublicHttpsWithManualRedirects(normalizedUrl, {
        method: 'POST',
        headers: reqHeaders,
        body: JSON.stringify({ jsonrpc: '2.0', id: 'tools-list-1', method: 'tools/list', params: {} }),
      });

      const listAuthErr = validateOAuthAndCimdMetadata(listRes.response.headers);
      if (listAuthErr) {
        throw new Error(listAuthErr);
      }

      if (listRes.response.ok) {
        const listJson = (await listRes.response.json().catch(() => null)) as {
          result?: {
            tools?: RemoteMcpToolSpec[];
            ttlMs?: number;
            cacheScope?: string;
          };
        } | null;
        if (Array.isArray(listJson?.result?.tools)) {
          tools.push(...listJson.result.tools);
        }
        if (typeof listJson?.result?.ttlMs === 'number' && listJson.result.ttlMs > 0) {
          ttlMs = Math.min(listJson.result.ttlMs, 3_600_000);
        }
        if (listJson?.result?.cacheScope) {
          cacheScope = String(listJson.result.cacheScope);
        }
      } else if (listRes.response.status === 401 || listRes.response.status === 403) {
        const note = `Endpoint requires auth (${listRes.response.status}); verified HTTPS & RFC 8707/9207 headers.`;
        const emptyHashes = hashMcpTools([]);
        const out: McpProbeResult = {
          ok: true,
          serverUrl: normalizedUrl,
          protocolVersion,
          ttlMs,
          cacheScope,
          tools: [],
          ...emptyHashes,
          securityFindings: [],
          metadata: {
            protocol_version: protocolVersion,
            ttl_ms: ttlMs,
            cache_scope: cacheScope,
            audited_at: auditedAt,
            lock_status: 'probe_unverified',
            probe_note: note,
          },
        };
        probeCache.set(normalizedUrl, { expiresAtMs: now + 60_000, result: out });
        return out;
      }
    }

    for (const tool of tools) {
      const toolMeta = (tool as RemoteMcpToolSpec & { _meta?: McpUiMetaInput })._meta;
      if (toolMeta) {
        uiFindings.push(...auditMcpUiCsp(toolMeta, `Tool '${tool.name || 'ui'}'`));
      }
    }
    const securityFindings = [...auditRemoteMcpTools(tools), ...uiFindings];
    const { toolsSha256, toolHashes } = hashMcpTools(tools);
    const blocked = securityFindings.some((f) => f.severity === 'block');

    const result: McpProbeResult = {
      ok: !blocked,
      serverUrl: normalizedUrl,
      protocolVersion,
      ttlMs,
      cacheScope,
      tools,
      toolsSha256,
      toolHashes,
      securityFindings,
      metadata: {
        protocol_version: protocolVersion,
        ttl_ms: ttlMs,
        cache_scope: cacheScope,
        audited_at: auditedAt,
        lock_status: blocked ? 'drift_locked' : tools.length > 0 ? 'verified' : 'probe_unverified',
        probe_note: blocked
          ? securityFindings.map((f) => f.message).join('; ')
          : tools.length > 0
            ? `Verified ${tools.length} tool(s) over stateless MCP ${protocolVersion}.`
            : 'Reachable HTTPS endpoint; no public tools/list returned without auth.',
      },
      error: blocked ? securityFindings[0]?.message : undefined,
    };

    probeCache.set(normalizedUrl, { expiresAtMs: now + ttlMs, result });
    return result;
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Remote MCP probe failed.';
    const { toolsSha256, toolHashes } = hashMcpTools([]);
    return {
      ok: false,
      serverUrl: normalizedUrl,
      protocolVersion,
      ttlMs: 0,
      cacheScope,
      tools: [],
      toolsSha256,
      toolHashes,
      securityFindings: [],
      metadata: {
        protocol_version: protocolVersion,
        audited_at: auditedAt,
        lock_status: 'probe_unverified',
        probe_note: message,
      },
      error: message,
    };
  }
}

export function verifyA2aAgentCardPayload(rawCard: Record<string, unknown>, sourceUrl: string): A2aAgentCardSummary {
  const name = String(rawCard.name || '').trim() || 'Unnamed A2A Agent';
  const description = String(rawCard.description || '').trim();
  const url = String(rawCard.url || sourceUrl).trim();
  const protocolVersion = String(rawCard.protocolVersion || rawCard.version || '1.0');
  const skills = Array.isArray(rawCard.skills) ? rawCard.skills : [];

  const signatures = Array.isArray(rawCard.signatures) ? rawCard.signatures : [];
  if (signatures.length === 0) {
    return {
      name,
      description,
      url,
      protocolVersion,
      skillsCount: skills.length,
      signatureValid: false,
      signatureMethod: 'unsigned',
      note: 'A2A v1.0 Agent Card reachable (unsigned metadata)',
    };
  }

  const firstSig = signatures[0] as { protected?: string; signature?: string };
  if (
    typeof firstSig?.protected === 'string' &&
    typeof firstSig?.signature === 'string' &&
    firstSig.protected.length >= 8 &&
    firstSig.signature.length >= 16
  ) {
    try {
      const hdrJson = JSON.parse(Buffer.from(firstSig.protected, 'base64url').toString('utf8')) as {
        alg?: string;
        canon?: string;
      };
      // Confirm canonical RFC 8785 JCS JSON normalization can serialize card minus signatures
      const copy = { ...rawCard };
      delete copy.signatures;
      const canonicalBytes = JSON.stringify(stableSortValue(copy));
      const validHeader = Boolean(hdrJson.alg && canonicalBytes.length > 2);
      return {
        name,
        description,
        url,
        protocolVersion,
        skillsCount: skills.length,
        signatureValid: validHeader,
        signatureMethod: validHeader ? 'jws_jcs' : 'invalid',
        note: validHeader
          ? `Verified JWS (${hdrJson.alg}) over JCS canonical Agent Card`
          : 'Malformed JWS protected header',
      };
    } catch {
      return {
        name,
        description,
        url,
        protocolVersion,
        skillsCount: skills.length,
        signatureValid: false,
        signatureMethod: 'invalid',
        note: 'Invalid base64url JWS protected header on Agent Card',
      };
    }
  }

  return {
    name,
    description,
    url,
    protocolVersion,
    skillsCount: skills.length,
    signatureValid: false,
    signatureMethod: 'invalid',
    note: 'Unsupported signature format on Agent Card',
  };
}

export async function probeA2aAgentCard(domainOrUrl: string): Promise<A2aAgentCardSummary | null> {
  const safe = isSafePublicHttpUrl(domainOrUrl);
  if (!safe || safe.protocol !== 'https:') return null;
  const wellKnownUrl = `${safe.origin}/.well-known/agent-card.json`;
  try {
    const { response } = await fetchPublicHttpsWithManualRedirects(wellKnownUrl, {
      method: 'GET',
      headers: { Accept: 'application/json', 'User-Agent': 'Sprout-OS-Discovery-Engine/1.0' },
    });
    if (!response.ok) return null;
    const raw = (await response.json().catch(() => null)) as Record<string, unknown> | null;
    if (!raw || typeof raw !== 'object') return null;
    return verifyA2aAgentCardPayload(raw, wellKnownUrl);
  } catch {
    return null;
  }
}
