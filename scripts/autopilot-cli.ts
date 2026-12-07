#!/usr/bin/env tsx
/**
 * Sprout-OS Headless Zero-RAM Autopilot CLI
 *
 * Used by:
 *   1. GitHub Actions Free Cron (.github/workflows/sprout-autopilot.yml) — runs while your PC is OFF
 *   2. Windows Task Scheduler (scripts/install-windows-autopilot.ps1) — wakes up, runs 1 gentle tick, exits to 0 MB RAM
 *
 * Usage:
 *   npx tsx scripts/autopilot-cli.ts --ticks=1 --mode=trickle
 *   npx tsx scripts/autopilot-cli.ts --ticks=5 --mode=boom
 */
import { spawn } from 'node:child_process';

function parseArg(name: string, fallback: string): string {
  const prefix = `--${name}=`;
  const hit = process.argv.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : fallback;
}

const ticks = Math.max(1, Math.min(20, Number(parseArg('ticks', '1')) || 1));
const mode = parseArg('mode', 'trickle');
const port = Number(parseArg('port', '3000')) || 3000;
const baseUrl = `http://127.0.0.1:${port}`;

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

  try {
    if (mode === 'boom') {
      const boomRes = await fetch(`${activeUrl}/api/autopilot/start-boom`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ runNow: false }),
      });
      if (!boomRes.ok) {
        throw new Error(`Failed to queue Initial Boom: HTTP ${boomRes.status}`);
      }
    }

    for (let i = 0; i < ticks; i++) {
      const res = await fetch(`${activeUrl}/api/autopilot/tick`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ manual: true }),
      });
      const data = (await res.json()) as {
        tick?: {
          phase: string;
          jobLabel: string;
          status: string;
          summary: string;
          reposSaved: number;
          videosArchived: number;
        };
        autopilot?: {
          phase: string;
          initialBoomQueue: unknown[];
        };
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || `Tick ${i + 1} failed with HTTP ${res.status}`);
      }
      console.log(
        `[Autopilot ${i + 1}/${ticks}] phase=${data.tick?.phase} status=${data.tick?.status} job="${data.tick?.jobLabel}" — ${data.tick?.summary}`,
      );
      if (mode === 'boom' && data.autopilot?.phase === 'SLOW_TRICKLE') {
        console.log('[Autopilot] Initial Boom complete! Switched automatically to SLOW_TRICKLE mode.');
        break;
      }
    }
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
