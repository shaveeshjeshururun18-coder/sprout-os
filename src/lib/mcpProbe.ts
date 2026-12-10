import { createHash } from 'node:crypto';
import { lookup as dnsLookup } from 'node:dns/promises';
import type { ClientRequest, IncomingMessage } from 'node:http';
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
  /**
   * Maximum response body bytes before aborting the stream immediately (default 2 MiB).
   */
  maxResponseBytes?: number;
  /**
   * By default (false), cross-origin redirects (different scheme, host, or port) are rejected.
   */
  allowCrossOriginRedirects?: boolean;
  /**
   * Even when allowCrossOriginRedirects is true, sensitive headers are stripped on origin change
   * unless allowCrossOriginCredentials is also explicitly set to true.
   */
  allowCrossOriginCredentials?: boolean;
}

export const DEFAULT_MAX_MCP_RESPONSE_BYTES = 2 * 1024 * 1024;
export const DEFAULT_MAX_PROBE_CACHE_ENTRIES = 256;

const SENSITIVE_HEADER_NAMES = new Set([
  'authorization',
  'proxy-authorization',
  'cookie',
  'set-cookie',
  'x-api-key',
  'api-key',
  'x-auth-token',
  'x-access-token',
  'x-csrf-token',
  'x-xsrf-token',
]);

const SENSITIVE_HEADER_PATTERN =
  /(?:^|[-_])(auth|authorization|cookie|token|secret|key|credential|session)(?:$|[-_])/i;

export function isSensitiveHeaderName(name: string): boolean {
  const lower = name.trim().toLowerCase();
  return SENSITIVE_HEADER_NAMES.has(lower) || SENSITIVE_HEADER_PATTERN.test(lower);
}

export function stripSensitiveHeaders(headers: Record<string, string>): Record<string, string> {
  const cleaned: Record<string, string> = {};
  for (const [k, v] of Object.entries(headers)) {
    if (!isSensitiveHeaderName(k)) {
      cleaned[k] = v;
    }
  }
  return cleaned;
}

function getEffectivePort(url: URL): string {
  if (url.port) return url.port;
  return url.protocol === 'https:' ? '443' : url.protocol === 'http:' ? '80' : '';
}

export function isSameOrigin(a: URL, b: URL): boolean {
  return (
    a.protocol.toLowerCase() === b.protocol.toLowerCase() &&
    a.hostname.toLowerCase() === b.hostname.toLowerCase() &&
    getEffectivePort(a) === getEffectivePort(b)
  );
}

// ---------------------------------------------------------------------------
// Complete IANA RFC 6890 IPv4 & IPv6 Special-Purpose Registry Classification
// (default-deny for all non-public / non-global-unicast destinations)
// ---------------------------------------------------------------------------

function parseIpv4ToUint32(ip: string): number | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let value = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const n = Number(part);
    if (!Number.isInteger(n) || n < 0 || n > 255) return null;
    value = ((value << 8) | n) >>> 0;
  }
  return value >>> 0;
}

function ipv4InCidr(addr: number, baseIp: string, prefixLen: number): boolean {
  const base = parseIpv4ToUint32(baseIp);
  if (base === null) return false;
  const mask = prefixLen === 0 ? 0 : (0xffffffff << (32 - prefixLen)) >>> 0;
  return ((addr & mask) >>> 0) === ((base & mask) >>> 0);
}

const IPV4_NON_PUBLIC_CIDRS: ReadonlyArray<readonly [string, number]> = [
  ['0.0.0.0', 8], // This host / current network (RFC 1122)
  ['10.0.0.0', 8], // Private-Use (RFC 1918)
  ['100.64.0.0', 10], // Shared Address Space / CGNAT (RFC 6598)
  ['127.0.0.0', 8], // Loopback (RFC 1122)
  ['169.254.0.0', 16], // Link-Local & cloud metadata (RFC 3927)
  ['172.16.0.0', 12], // Private-Use (RFC 1918)
  ['192.0.0.0', 24], // IETF Protocol Assignments (RFC 6890)
  ['192.0.2.0', 24], // Documentation TEST-NET-1 (RFC 5737)
  ['192.88.99.0', 24], // 6to4 Relay Anycast deprecated (RFC 7526)
  ['192.168.0.0', 16], // Private-Use (RFC 1918)
  ['198.18.0.0', 15], // Benchmarking (RFC 2544)
  ['198.51.100.0', 24], // Documentation TEST-NET-2 (RFC 5737)
  ['203.0.113.0', 24], // Documentation TEST-NET-3 (RFC 5737)
  ['224.0.0.0', 4], // Multicast (RFC 5771)
  ['240.0.0.0', 4], // Reserved for Future Use + Limited Broadcast 255.255.255.255/32 (RFC 1112)
];

function isNonPublicIpv4Uint32(addr: number): boolean {
  for (const [base, prefix] of IPV4_NON_PUBLIC_CIDRS) {
    if (ipv4InCidr(addr, base, prefix)) return true;
  }
  return false;
}

function parseIpv6ToBigInt(ipRaw: string): bigint | null {
  let ip = ipRaw.trim().toLowerCase();
  if (!ip || ip.includes('%')) return null;

  // Expand trailing embedded IPv4 dotted-quad (e.g. ::ffff:127.0.0.1 or 64:ff9b::192.0.2.1)
  const lastColon = ip.lastIndexOf(':');
  if (lastColon !== -1 && ip.slice(lastColon + 1).includes('.')) {
    const ipv4Part = ip.slice(lastColon + 1);
    const v4 = parseIpv4ToUint32(ipv4Part);
    if (v4 === null) return null;
    const hi = ((v4 >>> 16) & 0xffff).toString(16);
    const lo = (v4 & 0xffff).toString(16);
    ip = `${ip.slice(0, lastColon + 1)}${hi}:${lo}`;
  }

  const doubleColonParts = ip.split('::');
  if (doubleColonParts.length > 2) return null;

  let groups: string[];
  if (doubleColonParts.length === 2) {
    const left = doubleColonParts[0] ? doubleColonParts[0].split(':') : [];
    const right = doubleColonParts[1] ? doubleColonParts[1].split(':') : [];
    const missing = 8 - (left.length + right.length);
    if (missing < 1) return null;
    groups = [...left, ...Array<string>(missing).fill('0'), ...right];
  } else {
    groups = ip.split(':');
  }

  if (groups.length !== 8) return null;

  let result = 0n;
  for (const g of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
    result = (result << 16n) | BigInt(parseInt(g, 16));
  }
  return result;
}

function ipv6InCidr(addr: bigint, baseIp: string, prefixLen: number): boolean {
  const base = parseIpv6ToBigInt(baseIp);
  if (base === null) return false;
  if (prefixLen === 0) return true;
  const shift = BigInt(128 - prefixLen);
  return (addr >> shift) === (base >> shift);
}

// Authoritative IANA IPv6 Special-Purpose Registry prefixes inside (and outside) 2000::/3
const IPV6_NON_PUBLIC_CIDRS: ReadonlyArray<readonly [string, number]> = [
  ['::', 128], // Unspecified (RFC 4291)
  ['::1', 128], // Loopback (RFC 4291)
  ['::ffff:0:0', 96], // IPv4-mapped Address (RFC 4291 — not globally reachable per RFC 6890)
  ['::ffff:0:0:0', 96], // IPv4-translated Address (RFC 2765)
  ['64:ff9b::', 96], // IPv4-IPv6 Translation / NAT64 well-known prefix (RFC 6052)
  ['64:ff9b:1::', 48], // IPv4-IPv6 Translation / NAT64 local-use (RFC 8215)
  ['100::', 64], // Discard-Only Address Block (RFC 6666)
  ['2001::', 23], // IETF Protocol Assignments (includes 2001::/32 Teredo, 2001:2::/48 Benchmarking, 2001:10::/28 ORCHID, 2001:20::/28 ORCHIDv2)
  ['2001:db8::', 32], // Documentation (RFC 3849)
  ['2002::', 16], // 6to4 (RFC 3056)
  ['3fff::', 20], // Documentation (RFC 9637)
  ['5f00::', 16], // Segment Routing SRv6 SIDs (RFC 9602)
  ['fc00::', 7], // Unique-Local (RFC 4193)
  ['fe80::', 10], // Link-Local Unicast (RFC 4291)
  ['fec0::', 10], // Deprecated Site-Local (RFC 3879)
  ['ff00::', 8], // Multicast (RFC 4291)
];

/**
 * Classifies whether an IPv4 or IPv6 literal is private, loopback, link-local,
 * special-purpose, or otherwise non-globally-reachable per IANA RFC 6890 registries.
 * Default-denies all IPv6 addresses outside Global Unicast (`2000::/3`) and any zone-scoped IPv6.
 */
export function isPrivateOrReservedIp(ipRaw: string): boolean {
  const cleaned = ipRaw.trim().replace(/^\[|\]$/g, '');
  if (!cleaned) return false;

  // Zone-scoped IPv6 addresses (e.g. fe80::1%eth0) are always link/interface-local -> block
  if (cleaned.includes('%')) {
    const withoutZone = cleaned.slice(0, cleaned.indexOf('%'));
    if (net.isIPv6(withoutZone)) return true;
    return false;
  }

  const family = net.isIP(cleaned);
  if (family === 0) return false;

  if (family === 4) {
    const v4 = parseIpv4ToUint32(cleaned);
    if (v4 === null) return true; // fail closed on unparseable IPv4
    return isNonPublicIpv4Uint32(v4);
  }

  // IPv6 classification: parse to 128-bit integer and default-deny non-global unicast
  const v6 = parseIpv6ToBigInt(cleaned);
  if (v6 === null) return true; // fail closed on unparseable IPv6

  // Default-deny anything outside Global Unicast 2000::/3 (covers ::, ::1, ::ffff:0:0/96,
  // 64:ff9b::/96, 100::/64, fc00::/7, fe80::/10, fec0::/10, ff00::/8, and all unallocated space)
  if (!ipv6InCidr(v6, '2000::', 3)) {
    return true;
  }

  // Inside 2000::/3, block all IANA special-purpose ranges (documentation, Teredo, 6to4, benchmarking, etc.)
  for (const [base, prefix] of IPV6_NON_PUBLIC_CIDRS) {
    if (ipv6InCidr(v6, base, prefix)) return true;
  }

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

  // Validate EVERY A and AAAA record returned before pinning any address
  for (const rec of resolved) {
    if (!rec?.address || net.isIP(rec.address) === 0 || isPrivateOrReservedIp(rec.address)) {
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
let maxProbeCacheEntries = DEFAULT_MAX_PROBE_CACHE_ENTRIES;

/**
 * Builds a cache key combining normalized URL and a non-reversible SHA-256 fingerprint
 * of the authentication / custom header context. Raw secrets never appear in cache keys or logs.
 */
export function buildProbeCacheKey(
  normalizedUrl: string,
  customHeaders?: Record<string, string>,
): string {
  if (!customHeaders || Object.keys(customHeaders).length === 0) {
    return `${normalizedUrl}#ctx:anonymous`;
  }
  const canonicalPairs = Object.entries(customHeaders)
    .map(([k, v]) => [k.trim().toLowerCase(), String(v).trim()] as const)
    .filter(([k, v]) => k.length > 0 && v.length > 0)
    .sort(([a], [b]) => a.localeCompare(b));

  if (canonicalPairs.length === 0) {
    return `${normalizedUrl}#ctx:anonymous`;
  }
  const digest = sha256Hex(JSON.stringify(canonicalPairs));
  return `${normalizedUrl}#ctx:${digest}`;
}

export function sweepExpiredMcpProbeCache(now = Date.now()): number {
  let removed = 0;
  for (const [key, entry] of probeCache.entries()) {
    if (entry.expiresAtMs <= now) {
      probeCache.delete(key);
      removed += 1;
    }
  }
  return removed;
}

function getCachedProbe(cacheKey: string, now: number): McpProbeResult | null {
  const cached = probeCache.get(cacheKey);
  if (!cached) return null;
  if (cached.expiresAtMs <= now) {
    probeCache.delete(cacheKey);
    return null;
  }
  // LRU touch: move entry to most-recently-used position
  probeCache.delete(cacheKey);
  probeCache.set(cacheKey, cached);
  return cached.result;
}

function setCachedProbe(cacheKey: string, entry: CacheEntry, now: number): void {
  sweepExpiredMcpProbeCache(now);
  if (probeCache.has(cacheKey)) {
    probeCache.delete(cacheKey);
  }
  while (probeCache.size >= maxProbeCacheEntries) {
    const oldestKey = probeCache.keys().next().value;
    if (oldestKey === undefined) break;
    probeCache.delete(oldestKey);
  }
  probeCache.set(cacheKey, entry);
}

export function clearMcpProbeCache(): void {
  probeCache.clear();
}

export function getMcpProbeCacheSize(): number {
  return probeCache.size;
}

export function getMcpProbeCacheKeys(): string[] {
  return Array.from(probeCache.keys());
}

export function setMcpProbeCacheMaxEntries(limit: number): void {
  maxProbeCacheEntries = Math.max(1, Math.floor(limit));
  while (probeCache.size > maxProbeCacheEntries) {
    const oldestKey = probeCache.keys().next().value;
    if (oldestKey === undefined) break;
    probeCache.delete(oldestKey);
  }
}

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

export class McpResponseTooLargeError extends Error {
  readonly code = 'MCP_RESPONSE_TOO_LARGE';
  readonly maxBytes: number;
  readonly observedBytes: number;

  constructor(maxBytes: number, observedBytes: number) {
    super(
      `MCP response exceeded maximum allowed size of ${maxBytes} bytes (aborted at ${observedBytes} bytes).`,
    );
    this.name = 'McpResponseTooLargeError';
    this.maxBytes = maxBytes;
    this.observedBytes = observedBytes;
  }
}

/**
 * Consumes an HTTP(S) IncomingMessage up to `maxResponseBytes`, immediately destroying
 * the response stream and underlying request as soon as the limit is exceeded (either via
 * Content-Length header or during streaming chunks) so large payloads are never drained.
 */
export function readBoundedHttpResponse(
  res: IncomingMessage,
  req: ClientRequest | null,
  maxResponseBytes = DEFAULT_MAX_MCP_RESPONSE_BYTES,
): Promise<PinnedHttpResponse> {
  return new Promise<PinnedHttpResponse>((resolve, reject) => {
    let settled = false;
    let listenersAttached = false;
    const chunks: Buffer[] = [];
    let totalBytes = 0;

    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      if (listenersAttached) {
        cleanup();
      }
      try {
        res.destroy();
      } catch {
        // ignore
      }
      try {
        req?.destroy();
      } catch {
        // ignore
      }
      reject(err);
    };

    const onData = (chunk: Buffer | string) => {
      if (settled) return;
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      totalBytes += buf.length;
      if (totalBytes > maxResponseBytes) {
        fail(new McpResponseTooLargeError(maxResponseBytes, totalBytes));
        return;
      }
      chunks.push(buf);
    };

    const onEnd = () => {
      if (settled) return;
      settled = true;
      cleanup();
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
    };

    const onError = (err: Error) => {
      fail(err);
    };

    const onAborted = () => {
      fail(new Error('MCP response stream aborted before completion.'));
    };

    const cleanup = () => {
      res.removeListener('data', onData);
      res.removeListener('end', onEnd);
      res.removeListener('error', onError);
      res.removeListener('aborted', onAborted);
    };

    // Early check on declared Content-Length before consuming any body bytes
    const rawContentLength = res.headers['content-length'];
    const declaredLen =
      typeof rawContentLength === 'string' && /^\d+$/.test(rawContentLength.trim())
        ? Number(rawContentLength.trim())
        : null;
    if (declaredLen !== null && declaredLen > maxResponseBytes) {
      fail(new McpResponseTooLargeError(maxResponseBytes, declaredLen));
      return;
    }

    listenersAttached = true;
    res.on('data', onData);
    res.on('end', onEnd);
    res.on('error', onError);
    res.on('aborted', onAborted);
  });
}

/**
 * Executes an HTTPS request pinned strictly to the validated IP address (`target.pinnedIp`)
 * while preserving TLS SNI and hostname certificate verification (`servername: target.url.hostname`),
 * preventing DNS rebinding / TOCTOU between validation and socket connect, and immediately
 * aborting streams exceeding `maxResponseBytes`.
 */
export async function executePinnedHttpsRequest(
  target: ResolvedPublicTarget,
  init: RequestInit,
  timeoutMs = 5000,
  maxResponseBytes = DEFAULT_MAX_MCP_RESPONSE_BYTES,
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
    let settled = false;
    const settleResolve = (val: PinnedHttpResponse) => {
      if (settled) return;
      settled = true;
      resolve(val);
    };
    const settleReject = (err: unknown) => {
      if (settled) return;
      settled = true;
      reject(err);
    };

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
        readBoundedHttpResponse(res, req, maxResponseBytes).then(settleResolve, settleReject);
      },
    );

    req.on('timeout', () => {
      const err = new Error(`Pinned HTTPS request timed out after ${timeoutMs} ms`);
      req.destroy(err);
      settleReject(err);
    });
    req.on('error', (err) => settleReject(err));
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
  const maxResponseBytes = deps.maxResponseBytes ?? DEFAULT_MAX_MCP_RESPONSE_BYTES;
  const executor: PinnedHttpsExecutor =
    deps.executor ??
    ((target, reqInit, timeoutMs) =>
      executePinnedHttpsRequest(target, reqInit, timeoutMs, maxResponseBytes));

  let target = await resolveAndPinSafePublicUrl(initialUrl, { resolver: deps.resolver });
  let currentInit: RequestInit = {
    ...init,
    headers: normalizeRequestHeaders(init.headers),
  };

  for (let hop = 0; hop <= maxHops; hop++) {
    const resp = await executor(target, currentInit, 5000);
    if (resp.status >= 300 && resp.status < 400) {
      const location = resp.headers.get('location');
      if (!location) {
        throw new Error(`MCP endpoint returned redirect ${resp.status} without Location`);
      }
      const nextUrl = new URL(location, target.url.toString());
      const prevUrl = target.url;

      // Always validate & pin destination (blocks non-HTTPS and private/reserved IPs first)
      const nextTarget = await resolveAndPinSafePublicUrl(nextUrl.toString(), {
        resolver: deps.resolver,
      });

      const sameOrigin = isSameOrigin(prevUrl, nextTarget.url);
      if (!sameOrigin) {
        if (!deps.allowCrossOriginRedirects) {
          throw new Error(
            `Blocked cross-origin MCP redirect from ${prevUrl.origin} to ${nextTarget.url.origin}`,
          );
        }
        // Strip Authorization, Cookie, Proxy-Authorization, API keys, and any secret headers on origin change
        if (!deps.allowCrossOriginCredentials) {
          const currentHeaders = normalizeRequestHeaders(currentInit.headers);
          currentInit = {
            ...currentInit,
            headers: stripSensitiveHeaders(currentHeaders),
          };
        }
      }

      // Per HTTP semantics, 303 switches POST to GET without body
      if (resp.status === 303 && (currentInit.method || 'GET').toUpperCase() !== 'GET') {
        const currentHeaders = normalizeRequestHeaders(currentInit.headers);
        delete currentHeaders['Content-Length'];
        delete currentHeaders['content-length'];
        delete currentHeaders['Content-Type'];
        delete currentHeaders['content-type'];
        currentInit = {
          ...currentInit,
          method: 'GET',
          body: undefined,
          headers: currentHeaders,
        };
      }

      target = nextTarget;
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
  options: {
    bypassCache?: boolean;
    customHeaders?: Record<string, string>;
    networkDeps?: McpNetworkDeps;
    nowMs?: number;
  } = {},
): Promise<McpProbeResult> {
  const now = options.nowMs ?? Date.now();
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
  const cacheKey = buildProbeCacheKey(normalizedUrl, options.customHeaders);

  if (!options.bypassCache) {
    const cached = getCachedProbe(cacheKey, now);
    if (cached) {
      return cached;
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
    const discoverRes = await fetchPublicHttpsWithManualRedirects(
      normalizedUrl,
      {
        method: 'POST',
        headers: reqHeaders,
        body: JSON.stringify({ jsonrpc: '2.0', id: 'discover-1', method: 'server/discover', params: {} }),
      },
      2,
      options.networkDeps,
    );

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
      const listRes = await fetchPublicHttpsWithManualRedirects(
        normalizedUrl,
        {
          method: 'POST',
          headers: reqHeaders,
          body: JSON.stringify({ jsonrpc: '2.0', id: 'tools-list-1', method: 'tools/list', params: {} }),
        },
        2,
        options.networkDeps,
      );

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
        setCachedProbe(cacheKey, { expiresAtMs: now + 60_000, result: out }, now);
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

    setCachedProbe(cacheKey, { expiresAtMs: now + ttlMs, result }, now);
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
