#!/usr/bin/env tsx
/**
 * Sprout-OS Headless Zero-RAM Autopilot CLI
 *
 * Used by:
 *   1. GitHub Actions Free Cron (.github/workflows/sprout-autopilot.yml) — runs while your PC is OFF
 *   2. Windows Task Scheduler (scripts/install-windows-autopilot.ps1) — wakes up, runs 1 gentle tick, exits to 0 MB RAM
 *
 * Security & Resource Safety:
 *   - Defaults to `--source=scheduled`, which strictly enforces `minFreeRamGb` and `enabled === true`
 *     (never bypasses RAM floor with `manual: true`).
 *   - Attaches stable `--run-id` for run+job idempotency so retries never replay completed jobs.
 *
 * Usage:
 *   npx tsx scripts/autopilot-cli.ts --ticks=1 --mode=trickle --source=scheduled
 *   npx tsx scripts/autopilot-cli.ts --ticks=5 --mode=boom --source=operator_interactive
 */
import { spawn } from 'node:child_process';

function parseArg(name: string, fallback: string): string {
  const prefix = `--${name}=`;
  const hit = process.argv.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : fallback;
}

const ticks = Math.max(1, Math.min(20, Number(parseArg('ticks', '1')) || 1));
const mode = parseArg('mode', 'trickle');
const rawSource = parseArg('source', 'scheduled');
const source: 'scheduled' | 'operator_interactive' =
  rawSource === 'operator_interactive' ? 'operator_interactive' : 'scheduled';
const allowDisabledOverride =
  parseArg('allow-disabled-override', 'false') === 'true' ||
  process.env.SPROUT_ALLOW_DISABLED_OVERRIDE === '1';
const runId =
  parseArg('run-id', '') ||
  process.env.GITHUB_RUN_ID ||
  `local-${new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14)}`;
const port = Number(parseArg('port', '3000')) || 3000;
const baseUrl = `http://127.0.0.1:${port}`;
const controlToken = String(process.env.SPROUT_CONTROL_TOKEN || '').trim();

function buildHeaders(): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (controlToken) {
    headers.Authorization = `Bearer ${controlToken}`;
  }
  return headers;
}

async function isServerAlive(url: string): Promise<boolean> {
  try {
    const res = await fetch(`${url}/api/autopilot/status`, {
      signal: AbortSignal.timeout(2000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

async function run() {
  let spawnedChild: ReturnType<typeof spawn> | null = null;
  let activeUrl = baseUrl;

  const alreadyUp = await isServerAlive(baseUrl);
  if (!alreadyUp) {
    const headlessPort = 3471;
    activeUrl = `http://127.0.0.1:${headlessPort}`;
    spawnedChild = spawn(process.execPath, ['--import', 'tsx', 'server.ts'], {
      env: {
        ...process.env,
        PORT: String(headlessPort),
        SPROUT_BIND_HOST: '127.0.0.1',
        NODE_ENV: 'production',
        SPROUT_HEADLESS: '1',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    // Wait up to 20s for headless server boot
    let ready = false;
    for (let i = 0; i < 40; i++) {
      if (await isServerAlive(activeUrl)) {
        ready = true;
        break;
      }
      await new Promise((r) => setTimeout(r, 500));
    }
    if (!ready) {
      spawnedChild.kill('SIGTERM');
      throw new Error(`Headless Sprout-OS server did not become ready on ${activeUrl}`);
    }
  }

  let completed = 0;
  let skipped = 0;
  let failed = 0;

  try {
    if (mode === 'boom') {
      const boomRes = await fetch(`${activeUrl}/api/autopilot/start-boom`, {
        method: 'POST',
        headers: buildHeaders(),
        body: JSON.stringify({ runNow: false, source }),
      });
      if (!boomRes.ok) {
        throw new Error(`Failed to queue Initial Boom: HTTP ${boomRes.status}`);
      }
    }

    for (let i = 0; i < ticks; i++) {
      const res = await fetch(`${activeUrl}/api/autopilot/tick`, {
        method: 'POST',
        headers: buildHeaders(),
        body: JSON.stringify({
          source,
          force: false,
          runId,
          allowDisabledOverride: source === 'scheduled' ? allowDisabledOverride : true,
        }),
      });
      const data = (await res.json()) as {
        tick?: {
          phase: string;
          jobLabel: string;
          status: string;
          summary: string;
          reposSaved: number;
          videosArchived: number;
          idempotencyKey?: string;
        };
        autopilot?: {
          phase: string;
          initialBoomQueue: unknown[];
        };
        error?: string;
      };
      if (!res.ok) {
        failed += 1;
        throw new Error(data.error || `Tick ${i + 1} failed with HTTP ${res.status}`);
      }
      const st = data.tick?.status || 'unknown';
      if (st === 'ok') completed += 1;
      else if (st.startsWith('skipped_')) skipped += 1;
      else failed += 1;

      console.log(
        `[Autopilot ${i + 1}/${ticks}] source=${source} runId=${runId} phase=${data.tick?.phase} status=${st} job="${data.tick?.jobLabel}" — ${data.tick?.summary}`,
      );

      if (st === 'skipped_disabled' || st === 'skipped_ram') {
        console.log(`[Autopilot] Stopping remaining ticks cleanly due to guard status '${st}'.`);
        break;
      }
      if (mode === 'boom' && data.autopilot?.phase === 'SLOW_TRICKLE') {
        console.log('[Autopilot] Initial Boom complete! Switched automatically to SLOW_TRICKLE mode.');
        break;
      }
    }

    console.log(
      `[Autopilot Summary] runId=${runId} source=${source} completed=${completed} skipped=${skipped} failed=${failed}`,
    );
  } finally {
    if (spawnedChild) {
      spawnedChild.kill('SIGTERM');
    }
  }
}

run().catch((err) => {
  console.error('[Sprout-OS Autopilot CLI Error]', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
