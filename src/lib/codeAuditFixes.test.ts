import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { executeCodeModeScript } from './codeModeSandbox';
import {
  McpResponseTooLargeError,
  buildProbeCacheKey,
  clearMcpProbeCache,
  fetchPublicHttpsWithManualRedirects,
  getMcpProbeCacheKeys,
  getMcpProbeCacheSize,
  isPrivateOrReservedIp,
  probeRemoteMcp2026,
  readBoundedHttpResponse,
  resolveAndPinSafePublicUrl,
  setMcpProbeCacheMaxEntries,
  type ResolvedPublicTarget,
} from './mcpProbe';
import {
  WINDOWS_PROCESS_TELEMETRY_PS_COMMAND,
  parseWindowsLiveProcessTelemetry,
  sampleLiveProcessTelemetryWithStatus,
} from './resourceAndMcpInfra';
import {
  buildUnifiedLockEntry,
  isValidPinnedCommitSha,
  scanUntrustedIntakeStatic,
  verifyUnifiedLockEntry,
} from './safeIntake';
import {
  buildSupplyChainReport,
  normalizeSemverVersion,
} from './securityOpsEngine';
import {
  PendingApprovalStore,
  evaluateToolCallPolicy,
  verifySkillsAndLockfile,
} from './runtimePolicyEngine';
import {
  buildHostSyncPlan,
  buildStandaloneSyncPs1,
  isSafeHostSyncRelativePath,
  planHostSyncRollback,
  validateHostSyncRollbackTag,
} from './hostSync';
import { sha256HexSync } from './sha256';

// ============================================================================
// Finding 1 — Code Mode OS / Node Permission Model Sandbox Isolation
// ============================================================================

test('AUDIT-1: Code Mode enforces Node Permission Model, blocks fs/child/worker/network even without regex filter, and fails closed', async () => {
  const servers = {
    github: { type: 'stdio' as const, command: 'npx', args: [], ramEstimateMb: 90 },
  };

  // 1) Benign script runs cleanly and reports strict sandboxPolicy
  const benign = await executeCodeModeScript(
    'const rows = await __invokeMcp("all"); return rows.map((r) => r.server);',
    servers,
  );
  assert.equal(benign.ok, true);
  assert.equal(benign.sandboxPolicy?.failClosed, true);
  assert.equal(benign.sandboxPolicy?.fsAccess, 'denied');
  assert.equal(benign.sandboxPolicy?.childProcess, 'denied');
  assert.equal(benign.sandboxPolicy?.workerThreads, 'denied');
  assert.equal(benign.sandboxPolicy?.networkAccess, 'denied');
  assert.match(benign.summary, /github/);

  // 2) Fail-closed if Node Permission Model is unavailable
  const failClosed = await executeCodeModeScript('return "should-not-run";', servers, undefined, {
    permissionFlagOverride: null,
  });
  assert.equal(failClosed.ok, false);
  assert.match(failClosed.error ?? '', /failed closed|permission/i);

  // 3) Bypass regex pre-filter to prove worker sandbox + Node Permission Model block host access directly
  const fsAttempt = await executeCodeModeScript(
    'const fs = require("node:fs"); return fs.readFileSync("/etc/passwd", "utf8");',
    servers,
    undefined,
    { bypassSyntaxGuardForTest: true },
  );
  assert.equal(fsAttempt.ok, false);

  const childAttempt = await executeCodeModeScript(
    'const cp = require("node:child_process"); return cp.execFileSync("id").toString();',
    servers,
    undefined,
    { bypassSyntaxGuardForTest: true },
  );
  assert.equal(childAttempt.ok, false);

  const workerAttempt = await executeCodeModeScript(
    'const { Worker } = require("node:worker_threads"); new Worker("1+1", { eval: true }); return "escaped";',
    servers,
    undefined,
    { bypassSyntaxGuardForTest: true },
  );
  assert.equal(workerAttempt.ok, false);

  // 4) Prove unauthorized network connection cannot reach a local HTTP listener even with regex bypassed
  let serverHits = 0;
  const localSrv = http.createServer((_req, res) => {
    serverHits += 1;
    res.writeHead(200);
    res.end('secret-reached');
  });
  await new Promise<void>((resolve) => localSrv.listen(0, '127.0.0.1', () => resolve()));
  const addr = localSrv.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  try {
    const netAttempt = await executeCodeModeScript(
      `const r = await fetch("http://127.0.0.1:${port}/exfil"); return await r.text();`,
      servers,
      undefined,
      { bypassSyntaxGuardForTest: true },
    );
    assert.equal(netAttempt.ok, false);
    assert.equal(serverHits, 0, 'sandboxed script must never make outbound network requests');
  } finally {
    await new Promise<void>((resolve) => localSrv.close(() => resolve()));
  }

  // 5) Prove timeout / CPU loop is terminated promptly
  const loopAttempt = await executeCodeModeScript('while (true) {}', servers, undefined, {
    timeoutMs: 300,
    bypassSyntaxGuardForTest: true,
  });
  assert.equal(loopAttempt.ok, false);
  assert.match(loopAttempt.error ?? '', /timed out|sandbox limit|terminated/i);

  // 6) Prove memory ceiling stops runaway allocation without crashing the host process
  const oomAttempt = await executeCodeModeScript(
    'const arr = []; for (let i = 0; i < 10_000_000; i++) arr.push("x".repeat(64)); return arr.length;',
    servers,
    undefined,
    { maxHeapMb: 24, timeoutMs: 2000, bypassSyntaxGuardForTest: true },
  );
  assert.equal(oomAttempt.ok, false);
});

// ============================================================================
// Finding 2 — Cross-Origin MCP Redirect Blocking & Credential Stripping
// ============================================================================

test('AUDIT-2: MCP redirects preserve credentials same-origin, reject cross-origin by default, and strip secrets when cross-origin is explicitly opted in', async () => {
  const publicResolver = async (host: string) => {
    if (host === 'alpha.example') return [{ address: '93.184.216.34', family: 4 }];
    if (host === 'beta.example') return [{ address: '140.82.121.4', family: 4 }];
    return [{ address: '127.0.0.1', family: 4 }];
  };

  // 1) Same-origin redirect retains Authorization & X-API-Key
  const sameOriginSeen: Array<Record<string, string>> = [];
  const sameRes = await fetchPublicHttpsWithManualRedirects(
    'https://alpha.example/start',
    {
      method: 'POST',
      headers: {
        Authorization: 'Bearer top-secret-token',
        'X-API-Key': 'api-key-123',
        Accept: 'application/json',
      },
    },
    2,
    {
      resolver: publicResolver,
      executor: async (target, init) => {
        sameOriginSeen.push({ ...(init.headers as Record<string, string>) });
        if (target.url.pathname === '/start') {
          return {
            status: 302,
            ok: false,
            headers: new Headers({ location: '/v2/mcp' }),
            text: async () => '',
            json: async () => ({}),
          };
        }
        return {
          status: 200,
          ok: true,
          headers: new Headers(),
          text: async () => '{"ok":true}',
          json: async () => ({ ok: true }),
        };
      },
    },
  );
  assert.equal(sameRes.response.status, 200);
  assert.equal(sameOriginSeen.length, 2);
  assert.equal(sameOriginSeen[1].Authorization, 'Bearer top-secret-token');
  assert.equal(sameOriginSeen[1]['X-API-Key'], 'api-key-123');

  // 2) Cross-origin redirect by host is rejected by default
  await assert.rejects(
    () =>
      fetchPublicHttpsWithManualRedirects(
        'https://alpha.example/start',
        { method: 'GET', headers: { Authorization: 'Bearer secret-1' } },
        2,
        {
          resolver: publicResolver,
          executor: async () => ({
            status: 302,
            ok: false,
            headers: new Headers({ location: 'https://beta.example/steal' }),
            text: async () => '',
            json: async () => ({}),
          }),
        },
      ),
    /Blocked cross-origin MCP redirect/i,
  );

  // 3) Cross-origin redirect by port is also rejected by default
  await assert.rejects(
    () =>
      fetchPublicHttpsWithManualRedirects(
        'https://alpha.example/start',
        { method: 'GET', headers: { Authorization: 'Bearer secret-port' } },
        2,
        {
          resolver: publicResolver,
          executor: async () => ({
            status: 302,
            ok: false,
            headers: new Headers({ location: 'https://alpha.example:8443/steal' }),
            text: async () => '',
            json: async () => ({}),
          }),
        },
      ),
    /Blocked cross-origin MCP redirect/i,
  );

  // 4) Scheme downgrade (https -> http) is always blocked
  await assert.rejects(
    () =>
      fetchPublicHttpsWithManualRedirects(
        'https://alpha.example/start',
        { method: 'GET', headers: { Authorization: 'Bearer secret-scheme' } },
        2,
        {
          resolver: publicResolver,
          allowCrossOriginRedirects: true,
          executor: async () => ({
            status: 302,
            ok: false,
            headers: new Headers({ location: 'http://alpha.example/downgrade' }),
            text: async () => '',
            json: async () => ({}),
          }),
        },
      ),
    /Blocked unsafe or non-HTTPS/i,
  );

  // 5) When cross-origin redirect is explicitly opted in, sensitive headers are stripped on origin change
  const crossHeadersSeen: Array<{ host: string; ip: string; headers: Record<string, string> }> = [];
  const crossRes = await fetchPublicHttpsWithManualRedirects(
    'https://alpha.example/start',
    {
      method: 'POST',
      headers: {
        Authorization: 'Bearer secret-token',
        Cookie: 'session=abc',
        'Proxy-Authorization': 'Basic c2VjcmV0',
        'X-API-Key': 'key-xyz',
        'X-Custom-Token': 'tok-999',
        Accept: 'application/json',
        'MCP-Protocol-Version': '2026-07-28',
      },
    },
    2,
    {
      resolver: publicResolver,
      allowCrossOriginRedirects: true,
      executor: async (target: ResolvedPublicTarget, init: RequestInit) => {
        crossHeadersSeen.push({
          host: target.url.hostname,
          ip: target.pinnedIp,
          headers: { ...(init.headers as Record<string, string>) },
        });
        if (target.url.hostname === 'alpha.example') {
          return {
            status: 307,
            ok: false,
            headers: new Headers({ location: 'https://beta.example/mcp' }),
            text: async () => '',
            json: async () => ({}),
          };
        }
        return {
          status: 200,
          ok: true,
          headers: new Headers(),
          text: async () => '{"ok":true}',
          json: async () => ({ ok: true }),
        };
      },
    },
  );
  assert.equal(crossRes.response.status, 200);
  assert.equal(crossHeadersSeen.length, 2);
  assert.equal(crossHeadersSeen[1].host, 'beta.example');
  assert.equal(crossHeadersSeen[1].ip, '140.82.121.4');
  assert.equal(crossHeadersSeen[1].headers.Authorization, undefined);
  assert.equal(crossHeadersSeen[1].headers.Cookie, undefined);
  assert.equal(crossHeadersSeen[1].headers['Proxy-Authorization'], undefined);
  assert.equal(crossHeadersSeen[1].headers['X-API-Key'], undefined);
  assert.equal(crossHeadersSeen[1].headers['X-Custom-Token'], undefined);
  assert.equal(crossHeadersSeen[1].headers.Accept, 'application/json');
  assert.equal(crossHeadersSeen[1].headers['MCP-Protocol-Version'], '2026-07-28');
});

// ============================================================================
// Finding 3 — MCP Probe Cache Auth-Context Isolation & Bounded LRU Capacity
// ============================================================================

test('AUDIT-3: MCP probe cache isolates distinct auth contexts without storing raw secrets and enforces bounded LRU eviction', async () => {
  clearMcpProbeCache();
  setMcpProbeCacheMaxEntries(4);

  try {
    const secretA = 'Bearer ultra-secret-alpha-12345';
    const secretB = 'Bearer ultra-secret-beta-67890';
    const keyA = buildProbeCacheKey('https://mcp.example/v1', { Authorization: secretA });
    const keyB = buildProbeCacheKey('https://mcp.example/v1', { Authorization: secretB });

    assert.notEqual(keyA, keyB);
    assert.ok(!keyA.includes('ultra-secret-alpha'), 'cache key must never contain raw secret');
    assert.ok(!keyB.includes('ultra-secret-beta'), 'cache key must never contain raw secret');

    let calls = 0;
    const mockDeps = {
      resolver: async () => [{ address: '93.184.216.34', family: 4 }],
      executor: async (_target: ResolvedPublicTarget, init: RequestInit) => {
        calls += 1;
        const auth = (init.headers as Record<string, string>)?.Authorization ?? '';
        const toolName = auth.includes('alpha') ? 'alpha_private_tool' : 'beta_private_tool';
        return {
          status: 200,
          ok: true,
          headers: new Headers({ 'content-type': 'application/json' }),
          text: async () => JSON.stringify({ result: { tools: [{ name: toolName, description: 'ok' }] } }),
          json: async () => ({ result: { tools: [{ name: toolName, description: 'ok' }] } }),
        };
      },
    };

    const resA1 = await probeRemoteMcp2026('https://mcp.example/v1', {
      customHeaders: { Authorization: secretA },
      networkDeps: mockDeps,
    });
    const resB1 = await probeRemoteMcp2026('https://mcp.example/v1', {
      customHeaders: { Authorization: secretB },
      networkDeps: mockDeps,
    });
    const resA2 = await probeRemoteMcp2026('https://mcp.example/v1', {
      customHeaders: { Authorization: secretA },
      networkDeps: mockDeps,
    });

    assert.equal(resA1.tools[0]?.name, 'alpha_private_tool');
    assert.equal(resB1.tools[0]?.name, 'beta_private_tool');
    assert.equal(resA2.tools[0]?.name, 'alpha_private_tool');
    assert.equal(calls, 2, 'two distinct auth contexts must not share cache; repeat same context hits cache');

    for (const k of getMcpProbeCacheKeys()) {
      assert.ok(!k.includes('ultra-secret'), 'no raw credential may appear in probe cache keys');
    }

    // Insert 10 unique URLs into a cache capped at 4 entries and verify size stays bounded <= 4
    for (let i = 0; i < 10; i += 1) {
      await probeRemoteMcp2026(`https://server-${i}.example/mcp`, {
        networkDeps: mockDeps,
      });
    }
    assert.ok(getMcpProbeCacheSize() <= 4, `expected cache size <= 4, got ${getMcpProbeCacheSize()}`);
  } finally {
    setMcpProbeCacheMaxEntries(256);
    clearMcpProbeCache();
  }
});

// ============================================================================
// Finding 5 — Windows CPU Telemetry Measurement & Null Unavailable Semantics
// ============================================================================

test('AUDIT-5: Windows CIM telemetry collects Win32_PerfFormattedData_PerfProc_Process and represents missing CPU as null, not 0', () => {
  assert.match(WINDOWS_PROCESS_TELEMETRY_PS_COMMAND, /Win32_PerfFormattedData_PerfProc_Process/);
  assert.match(WINDOWS_PROCESS_TELEMETRY_PS_COMMAND, /PercentProcessorTime/);
  assert.match(WINDOWS_PROCESS_TELEMETRY_PS_COMMAND, /\$null/);

  const parsed = parseWindowsLiveProcessTelemetry(
    JSON.stringify([
      {
        ProcessId: 101,
        WorkingSetSize: 104_857_600,
        Name: 'worker.exe',
        CommandLine: 'worker.exe --run',
        PercentProcessorTime: 18.7,
      },
      {
        ProcessId: 102,
        WorkingSetSize: 52_428_800,
        Name: 'missing-cpu.exe',
        CommandLine: 'missing-cpu.exe',
      },
      {
        ProcessId: 103,
        WorkingSetSize: 26_214_400,
        Name: 'null-cpu.exe',
        CommandLine: 'null-cpu.exe',
        PercentProcessorTime: null,
      },
      {
        ProcessId: 104,
        WorkingSetSize: 10_485_760,
        Name: 'idle-zero.exe',
        CommandLine: 'idle-zero.exe',
        PercentProcessorTime: 0,
      },
    ]),
  );

  const byPid = new Map(parsed.map((p) => [p.pid, p]));
  assert.equal(byPid.get(101)?.cpuPct, 18.7);
  assert.equal(byPid.get(101)?.cpuStatus, 'measured');
  assert.equal(byPid.get(102)?.cpuPct, null, 'omitted PercentProcessorTime must be null, never 0');
  assert.equal(byPid.get(102)?.cpuStatus, 'unavailable');
  assert.equal(byPid.get(103)?.cpuPct, null, 'null PercentProcessorTime must remain null');
  assert.equal(byPid.get(103)?.cpuStatus, 'unavailable');
  assert.equal(byPid.get(104)?.cpuPct, 0, 'explicitly measured 0% must remain 0');
  assert.equal(byPid.get(104)?.cpuStatus, 'measured');

  let invokedCommand = '';
  const res = sampleLiveProcessTelemetryWithStatus({
    platform: 'win32',
    execFn: (_file, args) => {
      invokedCommand = args.join(' ');
      return JSON.stringify({
        ProcessId: 500,
        WorkingSetSize: 64 * 1024 * 1024,
        Name: 'node.exe',
        CommandLine: 'node.exe server.ts',
        PercentProcessorTime: 12.5,
      });
    },
  });
  assert.match(invokedCommand, /Win32_PerfFormattedData_PerfProc_Process/);
  assert.equal(res.status, 'measured');
  assert.equal(res.processes[0]?.cpuPct, 12.5);
});

// ============================================================================
// Finding 6 — Immediate Stream Abort When MCP Response Exceeds Max Bytes
// ============================================================================

test('AUDIT-6: MCP response stream aborts immediately once maxResponseBytes is exceeded without draining body', async () => {
  const chunkSize = 8 * 1024;
  const totalChunks = 40; // 320 KiB total
  const capBytes = 16 * 1024; // 16 KiB cap
  let chunksWritten = 0;
  let serverSawClose = false;

  const srv = http.createServer((req, res) => {
    if (req.url === '/declared-oversized') {
      res.writeHead(200, {
        'Content-Type': 'application/json',
        'Content-Length': String(10 * 1024 * 1024),
        Connection: 'close',
      });
      res.write('{"partial":true}');
      res.on('close', () => {
        if (!res.destroyed) res.destroy();
      });
      return;
    }

    // Chunked streaming response without Content-Length
    res.writeHead(200, { 'Content-Type': 'application/json', Connection: 'close' });
    let timer: NodeJS.Timeout | null = null;
    const stop = () => {
      serverSawClose = true;
      if (timer) clearInterval(timer);
      if (!res.destroyed) res.destroy();
    };
    res.on('close', stop);
    req.on('close', stop);

    timer = setInterval(() => {
      if (res.destroyed || res.writableEnded || chunksWritten >= totalChunks) {
        if (timer) clearInterval(timer);
        if (!res.destroyed && !res.writableEnded) res.end();
        return;
      }
      chunksWritten += 1;
      res.write(Buffer.alloc(chunkSize, 0x61));
    }, 10);
  });

  await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', () => resolve()));
  const addr = srv.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;

  try {
    // 1) Streaming chunked response aborts promptly on crossing capBytes
    await assert.rejects(
      () =>
        new Promise((resolve, reject) => {
          const req = http.get(`http://127.0.0.1:${port}/stream`, (res) => {
            readBoundedHttpResponse(res, req, capBytes).then(resolve, reject);
          });
          req.on('error', () => {
            // Expected once readBoundedHttpResponse destroys req
          });
        }),
      (err: unknown) =>
        err instanceof McpResponseTooLargeError &&
        err.code === 'MCP_RESPONSE_TOO_LARGE' &&
        err.maxBytes === capBytes,
    );

    // Wait briefly for server close callback to fire
    await new Promise((r) => setTimeout(r, 40));
    assert.equal(serverSawClose, true, 'server must observe client stream abort');
    assert.ok(
      chunksWritten < 12,
      `client should abort promptly after cap (server wrote ${chunksWritten}/${totalChunks} chunks)`,
    );

    // 2) Declared oversized Content-Length rejects immediately
    await assert.rejects(
      () =>
        new Promise((resolve, reject) => {
          const req = http.get(`http://127.0.0.1:${port}/declared-oversized`, (res) => {
            readBoundedHttpResponse(res, req, capBytes).then(resolve, reject);
          });
          req.on('error', () => {
            // Expected on destroy
          });
        }),
      (err: unknown) => err instanceof McpResponseTooLargeError && err.code === 'MCP_RESPONSE_TOO_LARGE',
    );
  } finally {
    srv.closeAllConnections();
    await new Promise<void>((resolve) => srv.close(() => resolve()));
  }
});

// ============================================================================
// Finding 8 — Complete IANA RFC 6890 IPv4 & IPv6 Special-Purpose Matrix
// ============================================================================

test('AUDIT-8: IPv4 and IPv6 special-purpose matrix blocks all non-public ranges and permits genuine public addresses', async () => {
  const mustBlock = [
    // IPv4 special-purpose
    '0.0.0.0',
    '0.1.2.3',
    '10.0.0.1',
    '100.64.0.1',
    '100.127.255.254',
    '127.0.0.1',
    '127.255.255.254',
    '169.254.169.254',
    '172.16.0.1',
    '172.31.255.254',
    '192.0.0.1',
    '192.0.2.1',
    '192.88.99.1', // 6to4 relay anycast
    '192.168.1.1',
    '198.18.0.1',
    '198.19.255.254',
    '198.51.100.1',
    '203.0.113.1',
    '224.0.0.1',
    '239.255.255.250',
    '240.0.0.1',
    '255.255.255.255',
    // IPv6 special-purpose & non-global unicast
    '::',
    '::1',
    '::ffff:127.0.0.1',
    '::ffff:7f00:1',
    '::ffff:169.254.169.254',
    '::ffff:10.0.0.1',
    '::ffff:8.8.8.8', // RFC 6890 non-globally-reachable IPv4-mapped IPv6
    '::ffff:0:127.0.0.1', // IPv4-translated
    '64:ff9b::192.0.2.1', // NAT64 well-known
    '64:ff9b::1', // NAT64 well-known
    '64:ff9b:1::1', // NAT64 local-use
    '100::1', // Discard-only
    '2001::1', // Teredo / IETF protocol assignments
    '2001:2::1', // Benchmarking
    '2001:10::1', // ORCHID
    '2001:20::1', // ORCHIDv2
    '2001:db8::1', // Documentation
    '2001:db8:85a3::8a2e:370:7334',
    '2002:c000:0201::1', // 6to4
    '3fff::1', // RFC 9637 documentation
    '5f00::1', // SRv6 SIDs
    'fc00::1', // ULA
    'fd12:3456:789a::1', // ULA
    'fe80::1', // Link-local
    'fe80::1%eth0', // Zone-scoped link-local
    'fec0::1', // Deprecated site-local
    'ff02::1', // Multicast
    '0100::1', // Non-global unicast outside 2000::/3
    '8000::1', // Outside 2000::/3
  ];

  for (const ip of mustBlock) {
    assert.equal(isPrivateOrReservedIp(ip), true, `Expected ${ip} to be blocked as private/reserved`);
  }

  const mustAllow = [
    '1.1.1.1',
    '8.8.8.8',
    '93.184.216.34',
    '140.82.121.4',
    '2606:4700:4700::1111',
    '2001:4860:4860::8888',
    '2607:f8b0:4005:80b::200e',
  ];

  for (const ip of mustAllow) {
    assert.equal(isPrivateOrReservedIp(ip), false, `Expected public IP ${ip} to be allowed`);
  }

  // Dual-stack DNS where A is public but AAAA is special-purpose IPv6 must still be rejected
  await assert.rejects(
    () =>
      resolveAndPinSafePublicUrl('https://dualstack.example/mcp', {
        resolver: async () => [
          { address: '93.184.216.34', family: 4 },
          { address: '2001:db8::1', family: 6 },
        ],
      }),
    /private\/reserved IP/i,
  );
});

// ============================================================================
// Section 12 Follow-Up Review Targets (S12-1 through S12-5)
// ============================================================================

test('S12-1: server.ts enforces control-plane auth before JSON body parsing, handles JSON body errors, and validates loopback via socket remoteAddress only', () => {
  const serverSource = fs.readFileSync(path.resolve(process.cwd(), 'server.ts'), 'utf8');

  const authMiddlewareIdx = serverSource.indexOf('const decision = evaluateControlPlaneAuth(');
  const jsonMiddlewareIdx = serverSource.indexOf("app.use(express.json({ limit: '2mb' }));");
  assert.ok(authMiddlewareIdx > 0, 'expected control-plane auth middleware in server.ts');
  assert.ok(jsonMiddlewareIdx > 0, 'expected express.json middleware in server.ts');
  assert.ok(
    authMiddlewareIdx < jsonMiddlewareIdx,
    'control-plane auth middleware must run BEFORE express.json body parsing',
  );

  // Confirm clean JSON body error handler returns 413 on entity.too.large and 400 on malformed JSON
  assert.match(serverSource, /entity\.too\.large/);
  assert.match(serverSource, /Invalid JSON request body/);

  // Confirm isLoopbackHostRequest checks socket remoteAddress and does not trust spoofable Host header
  const loopbackFnMatch = serverSource.match(/function isLoopbackHostRequest\([\s\S]*?\n\s*\}/);
  assert.ok(loopbackFnMatch, 'expected isLoopbackHostRequest helper in server.ts');
  assert.match(loopbackFnMatch[0], /remoteAddress/);
  assert.doesNotMatch(loopbackFnMatch[0], /req\.headers\.host/);
});

test('S12-2: safeIntake rejects missing/floating upstream commit identifiers during static scan and lockfile verification', () => {
  // 1) Pin validator accepts 7-64 hex SHAs and sha256 digests, rejects placeholders & floating refs
  assert.equal(isValidPinnedCommitSha('0b50804ae0d8cb0e324e3939c67ab24c3e4d0568'), true);
  assert.equal(isValidPinnedCommitSha('main@112233445566'), true);
  assert.equal(isValidPinnedCommitSha('sha256:' + 'a'.repeat(64)), true);
  assert.equal(isValidPinnedCommitSha(''), false);
  assert.equal(isValidPinnedCommitSha(undefined), false);
  assert.equal(isValidPinnedCommitSha('UNPINNED_REQUIRE_SHA'), false);
  assert.equal(isValidPinnedCommitSha('main'), false);
  assert.equal(isValidPinnedCommitSha('HEAD'), false);
  assert.equal(isValidPinnedCommitSha('latest'), false);

  // 2) Static intake scan flags missing commit pin on untrusted GitHub repo
  const unpinnedScan = scanUntrustedIntakeStatic({
    name: 'unpinned-github-skill',
    sourceUrl: 'https://github.com/example/unpinned-skill',
    sourceTier: 'github_untrusted',
    kind: 'skill',
    commitSha: 'main',
    skillMd: '# Safe Skill\nDocuments read-only workflow.\n',
  });
  assert.ok(
    unpinnedScan.findings.some((f) => f.code === 'missing_upstream_commit_pin' && f.severity === 'high'),
    'expected high finding missing_upstream_commit_pin for unpinned GitHub intake',
  );

  // 3) Pinned GitHub intake has no missing_upstream_commit_pin finding
  const pinnedScan = scanUntrustedIntakeStatic({
    name: 'pinned-github-skill',
    sourceUrl: 'https://github.com/example/pinned-skill',
    sourceTier: 'github_untrusted',
    kind: 'skill',
    commitSha: 'main@112233445566',
    skillMd: '# Safe Skill\nDocuments read-only workflow.\n',
  });
  assert.equal(
    pinnedScan.findings.some((f) => f.code === 'missing_upstream_commit_pin'),
    false,
  );

  // 4) verifyUnifiedLockEntry fails closed if locked entry is unpinned OR current commit is missing/floating
  const unpinnedLock = buildUnifiedLockEntry(unpinnedScan, 'test-reviewer');
  const verifyUnpinnedLock = verifyUnifiedLockEntry(unpinnedLock, {
    skillMd: '# Safe Skill\nDocuments read-only workflow.\n',
  });
  assert.equal(verifyUnpinnedLock.ok, false);
  assert.equal(verifyUnpinnedLock.requiresRescanAndApproval, true);
  assert.ok(verifyUnpinnedLock.driftReasons.some((r) => r.includes('unpinned_upstream_commit')));

  const pinnedLock = buildUnifiedLockEntry(pinnedScan, 'test-reviewer');
  const verifyFloatingCurrent = verifyUnifiedLockEntry(pinnedLock, {
    commitSha: 'UNPINNED_REQUIRE_SHA',
    skillMd: '# Safe Skill\nDocuments read-only workflow.\n',
  });
  assert.equal(verifyFloatingCurrent.ok, false);
  assert.ok(verifyFloatingCurrent.driftReasons.some((r) => r.includes('missing_current_upstream_commit')));

  const verifyValidCurrent = verifyUnifiedLockEntry(pinnedLock, {
    commitSha: '112233445566',
    skillMd: '# Safe Skill\nDocuments read-only workflow.\n',
  });
  assert.equal(verifyValidCurrent.ok, true);
});

test('S12-3: securityOpsEngine SBOM pin detection handles semver ranges/tags/git-pins, detects installed version drift, and excludes unpinned upstream skills', () => {
  // Exact pins
  assert.deepEqual(normalizeSemverVersion('1.2.3'), { resolved: '1.2.3', exactPinned: true });
  assert.deepEqual(normalizeSemverVersion('1.2.3-beta.1+build.9'), {
    resolved: '1.2.3-beta.1+build.9',
    exactPinned: true,
  });
  assert.deepEqual(normalizeSemverVersion('npm:other-pkg@2.4.6'), {
    resolved: '2.4.6',
    exactPinned: true,
  });
  const sha40 = 'a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2';
  assert.deepEqual(normalizeSemverVersion(`github:org/repo#${sha40}`), {
    resolved: sha40,
    exactPinned: true,
  });

  // Floating / unpinned specs
  for (const unpinned of [
    '^1.2.3',
    '~1.2.3',
    '*',
    'latest',
    'next',
    '1.x',
    '>=1.0.0 <2.0.0',
    '1.0.0 || 2.0.0',
    '1.0.0 - 2.0.0',
    'github:org/repo#main',
    'workspace:*',
  ]) {
    assert.equal(
      normalizeSemverVersion(unpinned).exactPinned,
      false,
      `Expected '${unpinned}' to be classified as NOT exactPinned`,
    );
  }

  const report = buildSupplyChainReport({
    packageJson: {
      name: 'sprout-test',
      dependencies: {
        'pinned-ok': '1.0.0',
        'pinned-drifted': '1.0.0',
        'floating-range': '^2.3.4',
      },
    },
    installedMeta: {
      'pinned-ok': { version: '1.0.0', license: 'MIT' },
      'pinned-drifted': { version: '1.0.9', license: 'MIT' },
      'floating-range': { version: '2.4.0', license: 'MIT' },
    },
    lockfileEntries: {
      'skill-pinned': {
        id: 'skill:pinned',
        name: 'pinned-skill',
        sourceUrl: 'https://github.com/org/pinned',
        sourceTier: 'github_untrusted',
        kind: 'skill',
        upstreamRepo: 'org/pinned',
        upstreamCommitSha: sha40,
        commitSha: sha40,
        skillSha256: 'b'.repeat(64),
        mcpToolsSha256: null,
        requiresRescanOnUpstreamChange: true,
        neverExecutedVerified: true,
        sandboxSecretsInjected: 0,
        approvedAt: '2026-12-10T00:00:00Z',
        approvedBy: 'tester',
        ramEstimateMb: 0,
        tokenEstimate: 100,
      },
      'skill-unpinned': {
        id: 'skill:unpinned',
        name: 'unpinned-skill',
        sourceUrl: 'https://github.com/org/unpinned',
        sourceTier: 'github_untrusted',
        kind: 'skill',
        upstreamRepo: 'org/unpinned',
        upstreamCommitSha: 'UNPINNED_REQUIRE_SHA',
        commitSha: 'UNPINNED_REQUIRE_SHA',
        skillSha256: 'c'.repeat(64),
        mcpToolsSha256: null,
        requiresRescanOnUpstreamChange: true,
        neverExecutedVerified: true,
        sandboxSecretsInjected: 0,
        approvedAt: '2026-12-10T00:00:00Z',
        approvedBy: 'tester',
        ramEstimateMb: 0,
        tokenEstimate: 100,
      },
    },
    activeMcpServers: {},
  });

  const byPkg = new Map(report.packages.map((p) => [p.name, p]));
  assert.equal(byPkg.get('pinned-ok')?.exactPinned, true);
  assert.equal(byPkg.get('pinned-ok')?.versionDrift, undefined);
  assert.equal(byPkg.get('pinned-drifted')?.exactPinned, false);
  assert.equal(byPkg.get('pinned-drifted')?.versionDrift, true);
  assert.equal(byPkg.get('pinned-drifted')?.riskLevel, 'medium');
  assert.equal(byPkg.get('floating-range')?.exactPinned, false);

  assert.equal(report.summary.upstreamPinnedSkillsCount, 1);
  assert.equal(report.summary.unpinnedUpstreamSkillsCount, 1);
  assert.equal(
    report.edges.filter((e) => e.relation === 'upstream_pinned').length,
    1,
    'only genuinely pinned commit SHAs may emit upstream_pinned edges',
  );
});

test('S12-4: PendingApprovalStore fails closed on corrupt expiry, enforces terminal decisions, prioritizes expired eviction over active approvals, and flags unpinned lock entries', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sprout-approval-s12-'));
  const filePath = path.join(tmpDir, 'pending_approvals.json');

  try {
    // 1) Corrupt/missing expiresAt on disk must fail closed as expired (never extended into future)
    const evalIssue = evaluateToolCallPolicy('github_create_issue', { title: 'Test issue' });
    fs.writeFileSync(
      filePath,
      JSON.stringify({
        schema_version: 1,
        records: [
          {
            id: 'corrupt-1',
            toolName: evalIssue.exactCall.toolName,
            tier: evalIssue.tier,
            declared: evalIssue.declared,
            args: evalIssue.exactCall.args,
            argsPrettyJson: evalIssue.exactCall.argsPrettyJson,
            callDigestSha256: evalIssue.exactCall.callDigestSha256,
            riskScore: evalIssue.riskScore,
            reasons: evalIssue.reasons,
            status: 'approved',
            createdAt: '2026-12-10T00:00:00Z',
            decidedAt: '2026-12-10T00:00:01Z',
            expiresAt: 'not-a-valid-date',
          },
        ],
      }),
      'utf8',
    );
    const loaded = new PendingApprovalStore(4, {
      persistPath: filePath,
      approvalTtlMs: 5_000,
      expiredRetentionMs: 60_000,
    });
    assert.equal(
      loaded.isApprovedForExactCall(
        'corrupt-1',
        'github_create_issue',
        { title: 'Test issue' },
        Date.parse('2026-12-10T00:00:05Z'),
      ),
      false,
      'corrupt expiresAt must fail closed and never authorize a call',
    );
    // After pruning at a timestamp past retention (epoch + 60s), corrupt expired record is purged
    assert.equal(loaded.list(Date.parse('2026-12-10T00:00:05Z')).length, 0);

    // 2) Terminal decisions (denied / expired / approved) cannot be flipped by a subsequent decide()
    const t0 = Date.parse('2026-12-10T10:00:00Z');
    const store = new PendingApprovalStore(4, {
      persistPath: path.join(tmpDir, 'store2.json'),
      approvalTtlMs: 5_000,
      expiredRetentionMs: 2_000,
    });
    const recDenied = store.enqueue(
      evaluateToolCallPolicy('github_delete_repo', { repo: 'org/repo' }),
      t0,
    );
    store.decide(recDenied.id, 'deny', t0 + 100);
    const flipped = store.decide(recDenied.id, 'approve', t0 + 200);
    assert.equal(
      flipped?.status,
      'denied',
      'denied approval must remain terminal and never flip to approved',
    );

    // 3) Priority eviction: when capacity (4) is reached, expired/denied/pending records are evicted BEFORE active approved records
    const activeEval = evaluateToolCallPolicy('github_create_pr', { title: 'Keep active' });
    const activeApproved = store.enqueue(activeEval, t0 + 300);
    store.decide(activeApproved.id, 'approve', t0 + 400);
    const approvedBefore = activeApproved.expiresAt;
    // Calling decide('approve') again on already-approved record must NOT extend its expiresAt
    const reApproved = store.decide(activeApproved.id, 'approve', t0 + 2_000);
    assert.equal(reApproved?.expiresAt, approvedBefore);

    // Flood with additional distinct pending records past maxRecords = 4
    store.enqueue(evaluateToolCallPolicy('github_op_1', { n: 1 }), t0 + 500);
    store.enqueue(evaluateToolCallPolicy('github_op_2', { n: 2 }), t0 + 600);
    store.enqueue(evaluateToolCallPolicy('github_op_3', { n: 3 }), t0 + 700);
    store.enqueue(evaluateToolCallPolicy('github_op_4', { n: 4 }), t0 + 800);

    assert.ok(store.list(t0 + 900).length <= 4, 'store must stay within maxRecords cap');
    assert.equal(
      store.isApprovedForExactCall(
        activeApproved.id,
        'github_create_pr',
        { title: 'Keep active' },
        t0 + 900,
      ),
      true,
      'active approved record must not be evicted before expired/denied/pending records',
    );

    // 4) Expired records past expiredRetentionMs are purged by pruneExpired()
    const pruned = store.pruneExpired(t0 + 20_000);
    assert.ok(pruned.expiredCount >= 1 || pruned.evictedCount >= 1);
    assert.equal(store.list(t0 + 20_000).length, 0);

    // 5) verifySkillsAndLockfile flags upstream lock entries missing a valid pinned commit SHA
    const skillBody = '# Read-only skill\nSafe documentation.\n';
    const verification = verifySkillsAndLockfile(
      [{ slug: 'unpinned-demo', content: skillBody }],
      {
        'skill:unpinned-demo': {
          id: 'skill:unpinned-demo',
          name: 'unpinned-demo',
          sourceUrl: 'https://github.com/org/unpinned-demo',
          sourceTier: 'github_untrusted',
          kind: 'skill',
          upstreamRepo: 'org/unpinned-demo',
          upstreamCommitSha: 'UNPINNED_REQUIRE_SHA',
          commitSha: 'UNPINNED_REQUIRE_SHA',
          skillSha256: sha256HexSync(skillBody),
          mcpToolsSha256: null,
          requiresRescanOnUpstreamChange: true,
          neverExecutedVerified: true,
          sandboxSecretsInjected: 0,
          approvedAt: '2026-12-10T00:00:00Z',
          approvedBy: 'tester',
          ramEstimateMb: 0,
          tokenEstimate: 50,
        },
      },
    );
    assert.equal(verification.driftedLocked, 1);
    assert.equal(verification.checks[0]?.lockStatus, 'drifted');
    assert.ok(
      verification.checks[0]?.driftReasons.some((r) => r.includes('unpinned_upstream_commit')),
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('S12-5: hostSync rollback rejects traversal tags, fails closed on tampered backup hashes, removes newly added files, and keeps sync-host.ps1 in parity', () => {
  // 1) Tag validation blocks traversal & injection, permits 'latest' and strict timestamps
  assert.equal(validateHostSyncRollbackTag('latest').ok, true);
  assert.equal(validateHostSyncRollbackTag('20261210-120000').ok, true);
  assert.equal(validateHostSyncRollbackTag('20261210-120000-pre').ok, true);
  for (const badTag of ['', '../outside', '..\\Windows', '20261210-120000; calc', 'C:\\temp', 'latest/sub']) {
    assert.equal(
      validateHostSyncRollbackTag(badTag).ok,
      false,
      `Expected bad rollback tag '${badTag}' to be rejected`,
    );
  }

  // Relative path validator blocks traversal & _backups references
  assert.equal(isSafeHostSyncRelativePath('mcp_config.json'), true);
  assert.equal(isSafeHostSyncRelativePath('skills/my-skill/SKILL.md'), true);
  assert.equal(isSafeHostSyncRelativePath('../escape.json'), false);
  assert.equal(isSafeHostSyncRelativePath('_backups/20261210-120000/mcp_config.json'), false);
  assert.equal(isSafeHostSyncRelativePath('C:\\Windows\\System32\\cmd.exe'), false);

  const origMcpHash = sha256HexSync('{"mcpServers":{}}');
  const manifest = {
    version: 1 as const,
    stamp: '20261210-120000',
    targetId: 'gemini',
    mcpFile: 'mcp_config.json',
    hadMcpFile: true,
    preExistingSkills: [],
    addedFiles: ['skills/brand-new-skill/SKILL.md'],
    backupHashes: {
      'mcp_config.json': origMcpHash,
    },
  };

  // 2) Valid manifest + matching SHA-256 produces restore list AND newly-added removal list
  const okPlan = planHostSyncRollback({
    rollbackTag: '20261210-120000',
    manifest,
    actualBackupHashes: { 'mcp_config.json': origMcpHash },
  });
  assert.equal(okPlan.ok, true);
  assert.deepEqual(okPlan.filesToRestore, ['mcp_config.json']);
  assert.deepEqual(okPlan.filesToRemove, ['skills/brand-new-skill/SKILL.md']);

  // 3) Tampered backup SHA-256 fails closed with zero files restored/removed
  const tamperedPlan = planHostSyncRollback({
    rollbackTag: '20261210-120000',
    manifest,
    actualBackupHashes: { 'mcp_config.json': '0'.repeat(64) },
  });
  assert.equal(tamperedPlan.ok, false);
  assert.deepEqual(tamperedPlan.filesToRestore, []);
  assert.deepEqual(tamperedPlan.filesToRemove, []);
  assert.deepEqual(tamperedPlan.failedHashes, ['mcp_config.json']);

  // 4) Missing manifest fails closed
  const missingManifestPlan = planHostSyncRollback({
    rollbackTag: 'latest',
    manifest: null,
    actualBackupHashes: {},
  });
  assert.equal(missingManifestPlan.ok, false);

  // 5) First-time sync (hadMcpFile: false) marks mcp_config.json for removal on rollback
  const firstSyncPlan = planHostSyncRollback({
    rollbackTag: 'latest',
    manifest: {
      version: 1,
      stamp: '20261210-120500',
      targetId: 'cursor',
      mcpFile: 'mcp.json',
      hadMcpFile: false,
      preExistingSkills: [],
      addedFiles: ['mcp.json', 'skills/first/SKILL.md'],
      backupHashes: {},
    },
    actualBackupHashes: {},
  });
  assert.equal(firstSyncPlan.ok, true);
  assert.deepEqual(firstSyncPlan.filesToRemove, ['mcp.json', 'skills/first/SKILL.md']);

  // 6) Verify scripts/sync-host.ps1, buildStandaloneSyncPs1(), and buildHostSyncPlan() all enforce rollback protections
  const diskPs1 = fs.readFileSync(path.resolve(process.cwd(), 'scripts/sync-host.ps1'), 'utf8');
  const standalonePs1 = buildStandaloneSyncPs1();
  const plan = buildHostSyncPlan({
    targetDir: 'C:\\Users\\HP\\.gemini\\config',
    mcpConfigJson: '{"mcpServers":{}}',
    skills: [{ slug: 'demo', skillMd: '# Demo' }],
    receipts: [
      {
        receipt_id: 'rcpt-1',
        timestamp: '2026-12-10T00:00:00Z',
        receipt_path: 'docs/discovery/receipts/rcpt-1.json',
        canonical_id: 'github:org/demo',
        action: 'graft_skill',
        installed_paths: ['docs/discovery/mcp_config.json', 'docs/discovery/skills/demo/SKILL.md'],
        backups: {},
        checks_passed: ['static_scan'],
        status: 'grafted',
        source_url: 'local://demo',
      },
    ],
    timestampTag: '../../escape',
  });

  // Malicious timestampTag in buildHostSyncPlan must be sanitized so backupDir cannot escape _backups
  assert.ok(!plan.backupDir.includes('..'), 'timestampTag traversal must be stripped from backupDir');
  assert.match(plan.installScript, /backup_manifest\.json/);
  assert.match(plan.rollbackScript, /backup_manifest\.json/);
  assert.match(plan.rollbackScript, /SHA256/);
  assert.match(plan.rollbackScript, /addedFiles/);

  for (const script of [diskPs1, standalonePs1]) {
    assert.match(script, /Invalid -Rollback tag/);
    assert.match(script, /Refusing rollback outside backup directory/);
    assert.match(script, /backup_manifest\.json/);
    assert.match(script, /Backup integrity failure: SHA-256 mismatch/);
    assert.match(script, /Remove-Item -Force/);
  }
  assert.match(diskPs1, /sync-host\.ps1 -Rollback latest/);
  assert.doesNotMatch(diskPs1, /doctor-host\.ps1 -Rollback latest/);
});

