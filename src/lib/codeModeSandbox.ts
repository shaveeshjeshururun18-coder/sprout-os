import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { promisify } from 'node:util';
import type { McpServerConfig } from './types';

const execFileAsync = promisify(execFile);

export interface CodeModeSandboxPolicy {
  permissionModelFlag: '--permission' | '--experimental-permission';
  osResourceLimits: 'prlimit' | 'node_limits_only';
  fsAccess: 'denied';
  childProcess: 'denied';
  workerThreads: 'denied';
  networkAccess: 'denied';
  nativeAddons: 'denied';
  maxHeapMb: number;
  cpuLimitSec: number;
  timeoutMs: number;
  maxOutputBytes: number;
  failClosed: true;
  platform: NodeJS.Platform;
}

export interface CodeModeExecutionOptions {
  timeoutMs?: number;
  maxHeapMb?: number;
  maxOutputBytes?: number;
  cpuLimitSec?: number;
  /**
   * Override for testing fail-closed behavior when a host Node binary lacks Permission Model support.
   */
  nodeExecPath?: string;
  /**
   * Override permission flag detection (for unit tests verifying fail-closed behavior).
   */
  permissionFlagOverride?: '--permission' | '--experimental-permission' | null;
  /**
   * Internal test hook: bypasses the defense-in-depth regex filter so tests can prove
   * that OS + Node Permission Model + worker lockdown block escape attempts on their own.
   */
  bypassSyntaxGuardForTest?: boolean;
}

export interface CodeModeRunResult {
  ok: boolean;
  summary: string;
  itemsProcessed: number;
  rawPayloadTokensEstimate: number;
  summaryTokensEstimate: number;
  tokensSavedEstimate: number;
  tokenMeasurementSource: 'heuristic_estimated';
  isolationMode: 'isolated_child_process';
  sandboxPolicy?: CodeModeSandboxPolicy;
  durationMs: number;
  error?: string;
}

const DEFAULT_TIMEOUT_MS = 1500;
const DEFAULT_MAX_HEAP_MB = 32;
const DEFAULT_MAX_OUTPUT_BYTES = 64 * 1024;
const DEFAULT_CPU_LIMIT_SEC = 2;

let cachedPermissionFlag: '--permission' | '--experimental-permission' | null | undefined;
let cachedPrlimitPath: string | null | undefined;

/**
 * Detects whether the host Node.js runtime supports the built-in Permission Model.
 * Fails closed (returns null) if neither `--permission` nor `--experimental-permission` works.
 */
export async function detectNodePermissionFlag(
  nodeExecPath = process.execPath,
): Promise<'--permission' | '--experimental-permission' | null> {
  if (nodeExecPath === process.execPath && cachedPermissionFlag !== undefined) {
    return cachedPermissionFlag;
  }

  for (const flag of ['--permission', '--experimental-permission'] as const) {
    try {
      const { stdout } = await execFileAsync(
        nodeExecPath,
        [
          flag,
          '--no-addons',
          '-e',
          'process.stdout.write(JSON.stringify({ok:Boolean(process.permission)&&!process.permission.has("fs.read")&&!process.permission.has("child")&&!process.permission.has("worker")}))',
        ],
        { env: {}, timeout: 2000, maxBuffer: 8 * 1024 },
      );
      const parsed = JSON.parse(String(stdout || '{}')) as { ok?: boolean };
      if (parsed.ok) {
        if (nodeExecPath === process.execPath) cachedPermissionFlag = flag;
        return flag;
      }
    } catch {
      // Try next flag or fail closed
    }
  }

  if (nodeExecPath === process.execPath) cachedPermissionFlag = null;
  return null;
}

function detectPrlimitPath(): string | null {
  if (cachedPrlimitPath !== undefined) return cachedPrlimitPath;
  if (process.platform !== 'linux') {
    cachedPrlimitPath = null;
    return null;
  }
  for (const candidate of ['/usr/bin/prlimit', '/bin/prlimit']) {
    try {
      fs.accessSync(candidate, fs.constants.X_OK);
      cachedPrlimitPath = candidate;
      return candidate;
    } catch {
      // continue
    }
  }
  cachedPrlimitPath = null;
  return null;
}

/**
 * Worker bootstrap executed inside a permission-restricted Node.js child process:
 * 1. Fails closed immediately if Node Permission Model is inactive or permits fs/child/worker.
 * 2. Locks down Module._load and network/socket primitives before any untrusted code runs.
 * 3. Strips ambient globals (`fetch`, `WebSocket`, `XMLHttpRequest`, etc.).
 * 4. Runs untrusted code inside a frozen, isolated `node:vm` context with a tight timeout
 *    so it has zero access to `process`, `require`, `globalThis` host references, or network APIs.
 */
const WORKER_BOOTSTRAP = `
'use strict';
(function () {
  // 1. Fail-closed verification of Node Permission Model
  if (
    !process.permission ||
    typeof process.permission.has !== 'function' ||
    process.permission.has('fs.read') ||
    process.permission.has('fs.write') ||
    process.permission.has('child') ||
    process.permission.has('worker')
  ) {
    process.stdout.write(JSON.stringify({
      ok: false,
      error: 'Sandbox fail-closed: Node Permission Model is not strictly enforced.',
    }));
    process.exit(1);
  }

  const vm = require('node:vm');
  const Module = require('node:module');
  const net = require('node:net');
  const tls = require('node:tls');
  const http = require('node:http');
  const https = require('node:https');
  const dgram = require('node:dgram');
  const dns = require('node:dns');

  const deny = (label) => {
    const err = new Error('Code Mode sandbox denied: ' + label);
    err.code = 'ERR_SANDBOX_DENIED';
    throw err;
  };

  // 2. Hard-block outbound/inbound network sockets inside the worker process
  try {
    net.connect = net.createConnection = () => deny('network socket (net)');
    net.Socket.prototype.connect = function () { return deny('network socket (net.Socket)'); };
    net.createServer = () => deny('network server (net)');
    tls.connect = () => deny('network socket (tls)');
    http.request = http.get = () => deny('network request (http)');
    https.request = https.get = () => deny('network request (https)');
    dgram.createSocket = () => deny('network socket (dgram)');
    dns.lookup = dns.resolve = () => deny('DNS lookup');
  } catch {
    // non-configurable properties still guarded by Module._load below
  }

  // 3. Strip ambient network globals
  for (const key of ['fetch', 'WebSocket', 'EventSource', 'XMLHttpRequest', 'Request', 'Response', 'Headers']) {
    try {
      Object.defineProperty(globalThis, key, {
        value: undefined,
        writable: false,
        configurable: false,
      });
    } catch {
      try { delete globalThis[key]; } catch {}
    }
  }

  // 4. Block all subsequent module loading after bootstrap finishes capturing vm
  Module._load = function (request) {
    return deny('module load (' + String(request) + ')');
  };

  const chunks = [];
  let stdinBytes = 0;
  const maxStdinBytes = 512 * 1024;

  process.stdin.on('data', (c) => {
    stdinBytes += c.length;
    if (stdinBytes > maxStdinBytes) {
      process.stdout.write(JSON.stringify({ ok: false, error: 'Code Mode input payload exceeded maximum size.' }));
      process.exit(1);
    }
    chunks.push(c);
  });

  process.stdin.on('end', async () => {
    try {
      const payload = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      const rawData = Array.isArray(payload.data) ? payload.data : [];
      const data = Object.freeze(rawData.map((r) => Object.freeze({ ...r })));
      const scriptSource = String(payload.scriptSource || '');
      const vmTimeoutMs = Math.max(50, Math.min(Number(payload.vmTimeoutMs) || 400, 3000));

      const __invokeMcp = async (serverName) => {
        if (serverName === 'all') return data;
        return data.filter((row) => String(row.server) === String(serverName));
      };

      // Isolated V8 context with no access to process, require, host Function, or network globals
      const sandbox = Object.create(null);
      sandbox.__invokeMcp = __invokeMcp;
      sandbox.mcps = data;
      const ctx = vm.createContext(sandbox, {
        codeGeneration: { strings: false, wasm: false },
      });

      const wrapped = '(async function (__invokeMcp, mcps) {\\n"use strict";\\n' + scriptSource + '\\n})';
      const compiled = new vm.Script(wrapped, { filename: 'code-mode-sandbox.js' });
      const runner = compiled.runInContext(ctx, { timeout: vmTimeoutMs });
      const out = await runner(__invokeMcp, data);
      process.stdout.write(JSON.stringify({ ok: true, out }));
    } catch (err) {
      process.stdout.write(JSON.stringify({
        ok: false,
        error: err && err.message ? err.message : String(err),
      }));
    }
  });
})();
`;

/**
 * Sandboxed Programmatic Tool Calling ("Code Mode") executor.
 *
 * Isolation posture:
 * - Launches a dedicated Node.js child process with mandatory Node Permission Model
 *   (`--permission` / `--experimental-permission`, no fs/child/worker grants), `--no-addons`,
 *   `--max-old-space-size`, empty `env: {}`, bounded stdout/stderr, and hard wall-clock `SIGKILL`.
 * - On Linux, additionally wraps execution with `prlimit` (`--cpu`, `--nofile`, `--fsize=0`).
 * - Inside the worker, verifies Permission Model invariants (fail-closed), disables all network
 *   socket primitives & `Module._load`, and executes untrusted code in a `node:vm` context with
 *   `codeGeneration: { strings: false, wasm: false }`.
 * - Fails closed if the host Node runtime does not support the Permission Model.
 */
export async function executeCodeModeScript(
  scriptSource: string,
  mcpServers: Record<string, McpServerConfig>,
  sampleDataset?: Array<Record<string, unknown>>,
  options: CodeModeExecutionOptions = {},
): Promise<CodeModeRunResult> {
  const started = Date.now();
  const timeoutMs = Math.max(100, Math.min(options.timeoutMs ?? DEFAULT_TIMEOUT_MS, 5000));
  const maxHeapMb = Math.max(16, Math.min(options.maxHeapMb ?? DEFAULT_MAX_HEAP_MB, 128));
  const maxOutputBytes = Math.max(4096, Math.min(options.maxOutputBytes ?? DEFAULT_MAX_OUTPUT_BYTES, 256 * 1024));
  const cpuLimitSec = Math.max(1, Math.min(options.cpuLimitSec ?? DEFAULT_CPU_LIMIT_SEC, 10));
  const nodeExecPath = options.nodeExecPath ?? process.execPath;

  const data =
    sampleDataset && sampleDataset.length > 0
      ? sampleDataset
      : Object.entries(mcpServers).map(([name, cfg], i) => ({
          id: i + 1,
          server: name,
          type: cfg.type,
          ramMb: cfg.ramEstimateMb,
          lockStatus: cfg.lockStatus || 'verified',
        }));

  const rawPayloadTokensEstimate = Math.max(1, Math.ceil(JSON.stringify(data).length / 4));

  // Fail closed if the host runtime cannot establish Node Permission Model isolation
  const permissionFlag =
    options.permissionFlagOverride !== undefined
      ? options.permissionFlagOverride
      : await detectNodePermissionFlag(nodeExecPath);

  if (!permissionFlag) {
    return {
      ok: false,
      summary: '',
      itemsProcessed: 0,
      rawPayloadTokensEstimate,
      summaryTokensEstimate: 0,
      tokensSavedEstimate: 0,
      tokenMeasurementSource: 'heuristic_estimated',
      isolationMode: 'isolated_child_process',
      durationMs: Math.max(1, Date.now() - started),
      error:
        'Code Mode failed closed: host Node runtime does not enforce the Node Permission Model (--permission).',
    };
  }

  const prlimitPath = detectPrlimitPath();
  const sandboxPolicy: CodeModeSandboxPolicy = {
    permissionModelFlag: permissionFlag,
    osResourceLimits: prlimitPath ? 'prlimit' : 'node_limits_only',
    fsAccess: 'denied',
    childProcess: 'denied',
    workerThreads: 'denied',
    networkAccess: 'denied',
    nativeAddons: 'denied',
    maxHeapMb,
    cpuLimitSec,
    timeoutMs,
    maxOutputBytes,
    failClosed: true,
    platform: process.platform,
  };

  // Defense-in-depth static pre-filter (NOT the sole boundary; OS/permission sandbox enforces isolation even if bypassed)
  if (
    !options.bypassSyntaxGuardForTest &&
    /\b(?:process|require|import\s*\(|child_process|fs\b|globalThis|global\b|Function\s*\(|eval\s*\(|constructor\b|__proto__|prototype\b|fetch\s*\(|WebSocket|XMLHttpRequest)\b/i.test(
      scriptSource,
    )
  ) {
    return {
      ok: false,
      summary: '',
      itemsProcessed: 0,
      rawPayloadTokensEstimate,
      summaryTokensEstimate: 0,
      tokensSavedEstimate: 0,
      tokenMeasurementSource: 'heuristic_estimated',
      isolationMode: 'isolated_child_process',
      sandboxPolicy,
      durationMs: Math.max(1, Date.now() - started),
      error: 'Code Mode blocked disallowed host/global/prototype reference inside script.',
    };
  }

  const nodeArgs = [
    permissionFlag,
    '--no-addons',
    `--max-old-space-size=${maxHeapMb}`,
    '-e',
    WORKER_BOOTSTRAP,
  ];

  const spawnCmd = prlimitPath ?? nodeExecPath;
  const spawnArgs = prlimitPath
    ? [
        `--cpu=${cpuLimitSec}`,
        '--nofile=64',
        '--fsize=0',
        '--',
        nodeExecPath,
        ...nodeArgs,
      ]
    : nodeArgs;

  try {
    const { stdout } = await new Promise<{ stdout: string; stderr: string }>((resolve, reject) => {
      const child = spawn(spawnCmd, spawnArgs, {
        env: {},
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
      });

      const outChunks: Buffer[] = [];
      const errChunks: Buffer[] = [];
      let outBytes = 0;
      let errBytes = 0;
      let settled = false;

      const finish = (err: Error | null, res?: { stdout: string; stderr: string }) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (err) reject(err);
        else resolve(res ?? { stdout: '', stderr: '' });
      };

      const timer = setTimeout(() => {
        try {
          child.kill('SIGKILL');
        } catch {
          // ignore
        }
        finish(new Error(`Code Mode isolated worker exceeded ${timeoutMs}ms sandbox limit`));
      }, timeoutMs);

      child.stdout?.on('data', (chunk: Buffer) => {
        outBytes += chunk.length;
        if (outBytes > maxOutputBytes) {
          try {
            child.kill('SIGKILL');
          } catch {
            // ignore
          }
          finish(new Error(`Code Mode worker output exceeded ${maxOutputBytes} byte limit`));
          return;
        }
        outChunks.push(chunk);
      });

      child.stderr?.on('data', (chunk: Buffer) => {
        errBytes += chunk.length;
        if (errBytes <= 16 * 1024) {
          errChunks.push(chunk);
        }
      });

      child.on('error', (err) => finish(err));

      child.on('close', (code, signal) => {
        const stdoutText = Buffer.concat(outChunks).toString('utf8');
        const stderrText = Buffer.concat(errChunks).toString('utf8');
        if (signal === 'SIGKILL' || signal === 'SIGXCPU' || signal === 'SIGABRT') {
          finish(
            new Error(
              `Code Mode sandbox terminated worker (${signal}) due to resource or memory limit.`,
            ),
          );
          return;
        }
        if (code !== 0 && !stdoutText.trim()) {
          const heapOom = /heap out of memory|allocation failed|ERR_WORKER_OUT_OF_MEMORY/i.test(
            stderrText,
          );
          finish(
            new Error(
              heapOom
                ? `Code Mode sandbox enforced ${maxHeapMb}MB memory limit (OOM terminated).`
                : `Code Mode sandbox worker exited with code ${code}: ${stderrText.slice(0, 200)}`,
            ),
          );
          return;
        }
        finish(null, { stdout: stdoutText, stderr: stderrText });
      });

      child.stdin?.on('error', () => {
        // Child may exit early on resource/permission failure before consuming stdin
      });
      child.stdin?.end(
        JSON.stringify({
          data,
          scriptSource,
          vmTimeoutMs: Math.max(100, timeoutMs - 200),
        }),
      );
    });

    const parsed = JSON.parse(stdout || '{}') as { ok?: boolean; out?: unknown; error?: string };
    if (!parsed.ok) {
      throw new Error(parsed.error || 'Code Mode worker failed');
    }

    const rawOut = parsed.out;
    const summary =
      typeof rawOut === 'string'
        ? rawOut.slice(0, 400)
        : JSON.stringify(rawOut ?? '').slice(0, 400);
    const summaryTokensEstimate = Math.max(1, Math.ceil(summary.length / 4));

    return {
      ok: true,
      summary,
      itemsProcessed: data.length,
      rawPayloadTokensEstimate,
      summaryTokensEstimate,
      tokensSavedEstimate: Math.max(0, rawPayloadTokensEstimate - summaryTokensEstimate),
      tokenMeasurementSource: 'heuristic_estimated',
      isolationMode: 'isolated_child_process',
      sandboxPolicy,
      durationMs: Math.max(1, Date.now() - started),
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      summary: '',
      itemsProcessed: data.length,
      rawPayloadTokensEstimate,
      summaryTokensEstimate: 0,
      tokensSavedEstimate: 0,
      tokenMeasurementSource: 'heuristic_estimated',
      isolationMode: 'isolated_child_process',
      sandboxPolicy,
      durationMs: Math.max(1, Date.now() - started),
      error: /killed|timed out|sandbox limit/i.test(msg)
        ? `Code Mode isolated worker exceeded ${timeoutMs}ms sandbox limit`
        : msg,
    };
  }
}

export { execFileAsync as _unusedExecFileAsync, createRequire as _unusedCreateRequire };
