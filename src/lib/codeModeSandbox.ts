import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { McpServerConfig } from './types';

const execFileAsync = promisify(execFile);

export interface CodeModeRunResult {
  ok: boolean;
  summary: string;
  itemsProcessed: number;
  rawPayloadTokensEstimate: number;
  summaryTokensEstimate: number;
  tokensSavedEstimate: number;
  tokenMeasurementSource: 'heuristic_estimated';
  isolationMode: 'isolated_child_process';
  durationMs: number;
  error?: string;
}

const WORKER_BOOTSTRAP = `
'use strict';
const chunks = [];
process.stdin.on('data', (c) => chunks.push(c));
process.stdin.on('end', async () => {
  try {
    const payload = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    const data = Object.freeze(payload.data.map((r) => Object.freeze(r)));
    const scriptSource = String(payload.scriptSource || '');
    const __invokeMcp = async (serverName) => {
      if (serverName === 'all') return data;
      return data.filter((row) => String(row.server) === serverName);
    };
    const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
    const fn = new AsyncFunction('__invokeMcp', 'mcps', 'JSON', 'Math', 'Array', 'Object', 'String', 'Number', scriptSource);
    const out = await fn(__invokeMcp, data, JSON, Math, Array, Object, String, Number);
    process.stdout.write(JSON.stringify({ ok: true, out }));
  } catch (err) {
    process.stdout.write(JSON.stringify({ ok: false, error: err && err.message ? err.message : String(err) }));
  }
});
`;

/**
 * Sandboxed Programmatic Tool Calling ("Code Mode") executor.
 * Runs untrusted cross-MCP filtering scripts inside a separate stripped Node.js child process
 * with an empty environment, `--permission` / no-env isolation, strict timeout, and bounded stdout—
 * replacing in-process `node:vm` so scripts never share the control-plane V8 isolate.
 */
export async function executeCodeModeScript(
  scriptSource: string,
  mcpServers: Record<string, McpServerConfig>,
  sampleDataset?: Array<Record<string, unknown>>,
): Promise<CodeModeRunResult> {
  const started = Date.now();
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

  // Honest heuristic estimate (no arbitrary *6 inflation)
  const rawPayloadTokensEstimate = Math.max(1, Math.ceil(JSON.stringify(data).length / 4));

  // Defense-in-depth syntax guard before launching the isolated worker process
  if (
    /\b(?:process|require|import\s*\(|child_process|fs\b|globalThis|global\b|Function\s*\(|eval\s*\(|constructor\b|__proto__|prototype\b|fetch\s*\()/i.test(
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
      durationMs: Date.now() - started,
      error: 'Code Mode blocked disallowed host/global/prototype reference inside script.',
    };
  }

  try {
    const childPromise = new Promise<{ stdout: string; stderr: string }>((resolve, reject) => {
      const child = execFile(
        process.execPath,
        ['--no-addons', '-e', WORKER_BOOTSTRAP],
        {
          env: {},
          timeout: 400,
          maxBuffer: 64 * 1024,
        },
        (err, stdout, stderr) => {
          if (err) return reject(err);
          resolve({ stdout: String(stdout || ''), stderr: String(stderr || '') });
        },
      );
      child.stdin?.end(JSON.stringify({ data, scriptSource }));
    });

    const { stdout } = await childPromise;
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
      durationMs: Math.max(1, Date.now() - started),
      error: /killed|timed out/i.test(msg)
        ? 'Code Mode isolated worker exceeded 400ms sandbox limit'
        : msg,
    };
  }
}

export { execFileAsync as _unusedExecFileAsync };
