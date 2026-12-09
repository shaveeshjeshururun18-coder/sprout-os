import { timingSafeEqual } from 'node:crypto';
import net from 'node:net';

export interface ControlPlaneBindPolicy {
  bindHost: string;
  isLoopback: boolean;
  tokenConfigured: boolean;
  requireTokenOnMutations: boolean;
  startupWarning: string | null;
}

export interface ControlPlaneAuthRequest {
  method: string;
  path: string;
  headers: Record<string, string | string[] | undefined>;
  remoteAddress?: string;
}

export interface ControlPlaneAuthDecision {
  allowed: boolean;
  statusCode?: 401 | 403;
  reason?: string;
}

/**
 * Audited exception list for mutating API routes.
 * - `/api/intake/clip`: Browser bookmarklet/extension clip intake endpoint that only writes
 *   untrusted metadata into the offline never-execute quarantine queue (never grafts or executes).
 *   When the server is exposed on a non-loopback bind or SPROUT_CONTROL_TOKEN is configured,
 *   even `/api/intake/clip` requires the control token.
 */
export const AUDITED_ORIGIN_ONLY_MUTATION_EXCEPTIONS = ['/api/intake/clip'] as const;

export function isLoopbackHost(hostRaw: string): boolean {
  const host = String(hostRaw || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (host === 'localhost' || host === '::1' || host === '::ffff:127.0.0.1') {
    return true;
  }
  if (net.isIPv4(host)) {
    return host.startsWith('127.');
  }
  return false;
}

export function isLoopbackRemoteAddress(addrRaw: string | undefined): boolean {
  const addr = String(addrRaw || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!addr) return false;
  if (addr === '::1' || addr === '127.0.0.1' || addr === '::ffff:127.0.0.1') return true;
  if (addr.startsWith('::ffff:127.')) return true;
  if (net.isIPv4(addr) && addr.startsWith('127.')) return true;
  return false;
}

/**
 * Resolves the safe bind host and mandatory token policy for the Express control plane.
 * - Defaults to `127.0.0.1` (loopback-only).
 * - If a non-loopback bind is explicitly requested via SPROUT_BIND_HOST, refuses startup unless
 *   SPROUT_CONTROL_TOKEN is set to a non-empty secret.
 */
export function resolveControlPlaneBindPolicy(
  env: Record<string, string | undefined> = process.env,
): ControlPlaneBindPolicy {
  const requestedHost = String(env.SPROUT_BIND_HOST || '').trim();
  const bindHost = requestedHost || '127.0.0.1';
  const isLoopback = isLoopbackHost(bindHost);
  const controlToken = String(env.SPROUT_CONTROL_TOKEN || '').trim();
  const tokenConfigured = controlToken.length > 0;

  if (!isLoopback && !tokenConfigured) {
    throw new Error(
      `Refusing to bind Sprout-OS control plane to non-loopback interface '${bindHost}' without SPROUT_CONTROL_TOKEN. ` +
        `Either omit SPROUT_BIND_HOST to use safe loopback default (127.0.0.1), or set a strong SPROUT_CONTROL_TOKEN (e.g. 32+ random bytes).`,
    );
  }

  let startupWarning: string | null = null;
  if (!isLoopback) {
    startupWarning =
      controlToken.length < 16
        ? `WARNING: Control plane bound to non-loopback '${bindHost}' with a short SPROUT_CONTROL_TOKEN (<16 chars). Use a 32+ character random token.`
        : `NOTICE: Control plane bound to non-loopback '${bindHost}' with mandatory SPROUT_CONTROL_TOKEN authentication enabled.`;
  }

  return {
    bindHost,
    isLoopback,
    tokenConfigured,
    requireTokenOnMutations: !isLoopback || tokenConfigured,
    startupWarning,
  };
}

function getHeader(headers: Record<string, string | string[] | undefined>, key: string): string {
  const val = headers[key] ?? headers[key.toLowerCase()];
  if (Array.isArray(val)) return String(val[0] || '').trim();
  return String(val || '').trim();
}

export function isTimingSafeTokenMatch(candidate: string, configured: string): boolean {
  if (!candidate || !configured) return false;
  const a = Buffer.from(candidate, 'utf8');
  const b = Buffer.from(configured, 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}

export function extractControlToken(headers: Record<string, string | string[] | undefined>): string {
  const authHeader = getHeader(headers, 'authorization');
  const bearer = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
  const custom = getHeader(headers, 'x-sprout-control-token');
  return bearer || custom;
}

export function isAllowedControlPlaneOriginHeader(
  headers: Record<string, string | string[] | undefined>,
  opts: { trustProxy?: boolean; allowMissingOrigin?: boolean } = {},
): boolean {
  const originHeader = getHeader(headers, 'origin');
  if (!originHeader) {
    return opts.allowMissingOrigin !== false;
  }
  try {
    const parsedOrigin = new URL(originHeader);
    const originHost = parsedOrigin.host.toLowerCase();
    const rawHost = opts.trustProxy
      ? getHeader(headers, 'x-forwarded-host') || getHeader(headers, 'host')
      : getHeader(headers, 'host');
    const reqHost = rawHost.split(',')[0].trim().toLowerCase();
    if (reqHost && originHost === reqHost) return true;
    if (/^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(originHost)) return true;
    return false;
  } catch {
    return false;
  }
}

export function evaluateControlPlaneAuth(
  req: ControlPlaneAuthRequest,
  policy: ControlPlaneBindPolicy,
  env: Record<string, string | undefined> = process.env,
): ControlPlaneAuthDecision {
  const method = req.method.toUpperCase();
  const isMutatingMethod = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method);
  const isApiRoute = req.path.startsWith('/api/');
  const isMcpEndpoint = req.path === '/mcp';
  const isOriginOnlyException = (AUDITED_ORIGIN_ONLY_MUTATION_EXCEPTIONS as readonly string[]).includes(
    req.path,
  );

  const protectedRoute = (isApiRoute && isMutatingMethod) || isMcpEndpoint;
  if (!protectedRoute) {
    return { allowed: true };
  }

  const trustProxy = env.SPROUT_TRUST_PROXY === '1';
  const configuredToken = String(env.SPROUT_CONTROL_TOKEN || '').trim();

  // Origin check applies to all mutating APIs except audited bookmarklet clip intake when on loopback without token
  if (!isOriginOnlyException || policy.requireTokenOnMutations) {
    const allowMissingOrigin = policy.isLoopback && !policy.requireTokenOnMutations;
    // Note: when token is required (non-loopback or token configured), missing Origin is still allowed ONLY IF valid token is presented below!
    if (!isAllowedControlPlaneOriginHeader(req.headers, { trustProxy, allowMissingOrigin: true })) {
      return {
        allowed: false,
        statusCode: 403,
        reason: 'Control-plane origin validation rejected cross-origin request.',
      };
    }
    if (!allowMissingOrigin && !getHeader(req.headers, 'origin') && !configuredToken) {
      return {
        allowed: false,
        statusCode: 401,
        reason: 'Missing authentication for non-loopback control-plane request.',
      };
    }
  }

  // Enforce mandatory timing-safe token when non-loopback OR when SPROUT_CONTROL_TOKEN is configured
  if (policy.requireTokenOnMutations) {
    const candidate = extractControlToken(req.headers);
    if (!configuredToken || !isTimingSafeTokenMatch(candidate, configuredToken)) {
      return {
        allowed: false,
        statusCode: 401,
        reason: 'Missing or invalid control-plane bearer token (SPROUT_CONTROL_TOKEN).',
      };
    }
  } else if (req.remoteAddress && !isLoopbackRemoteAddress(req.remoteAddress)) {
    // Defense-in-depth: even if routed through a proxy onto loopback, block non-loopback peers without token
    return {
      allowed: false,
      statusCode: 401,
      reason: 'Unauthenticated non-loopback control-plane request denied.',
    };
  }

  return { allowed: true };
}
