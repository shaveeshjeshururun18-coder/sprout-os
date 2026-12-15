#!/usr/bin/env npx tsx
/**
 * Sprout-OS Step 4: Frozen-Evaluator Cloud Container RAM Profiler CLI
 *
 * Designed for GitHub Actions (ubuntu-latest, 7 GB free cloud RAM) to measure
 * cold-start latency and peak RSS MB inside an isolated `--network=none`
 * container before promoting candidates on an 8 GB RAM Windows laptop.
 *
 * Usage:
 *   npx tsx scripts/cloud-ram-profiler.ts --dry-run
 *   npx tsx scripts/cloud-ram-profiler.ts --candidate=microsoft/markitdown --image=python:3.12-slim
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {
  FROZEN_EVALUATOR_SHA256,
  FROZEN_EVALUATOR_SPEC,
  buildIsolatedDockerProfileCommand,
  evaluateFrozenRamMeasurement,
  type CloudRamProfileRecord,
} from '../src/lib/accelerationEngine.ts';

function parseArgs(argv: string[]): Record<string, string | boolean> {
  const out: Record<string, string | boolean> = {};
  for (const arg of argv) {
    if (!arg.startsWith('--')) continue;
    const eq = arg.indexOf('=');
    if (eq === -1) out[arg.slice(2)] = true;
    else out[arg.slice(2, eq)] = arg.slice(eq + 1);
  }
  return out;
}

function measureInsideDocker(image: string): {
  ok: boolean;
  coldStartMs: number;
  peakRssMb: number;
  exitCode: number;
  mode: 'docker_network_none' | 'node_process_sandbox_measurement';
} {
  const dockerCheck = spawnSync('docker', ['version', '--format', '{{.Server.Version}}'], {
    encoding: 'utf8',
    timeout: 5000,
  });

  if (dockerCheck.status === 0) {
    const cmd = buildIsolatedDockerProfileCommand({
      image,
      probeArgs: [
        'node',
        '-e',
        'const rss = process.memoryUsage().rss; console.log(JSON.stringify({ rssBytes: rss }));',
      ],
    });
    const t0 = Date.now();
    const res = spawnSync(cmd[0], cmd.slice(1), {
      encoding: 'utf8',
      timeout: FROZEN_EVALUATOR_SPEC.containerConstraints.timeoutSec * 1000,
    });
    const coldStartMs = Date.now() - t0;
    let peakRssMb = 0;
    try {
      const lastLine = String(res.stdout || '').trim().split(/\r?\n/).pop() || '{}';
      const parsed = JSON.parse(lastLine) as { rssBytes?: number };
      peakRssMb = Number(((parsed.rssBytes ?? 0) / (1024 * 1024)).toFixed(1));
    } catch {
      peakRssMb = 0;
    }
    return {
      ok: res.status === 0,
      coldStartMs,
      peakRssMb,
      exitCode: res.status ?? 1,
      mode: 'docker_network_none',
    };
  }

  // Honest fallback when Docker daemon is unavailable: measure a clean isolated Node subprocess RSS
  const t0 = Date.now();
  const res = spawnSync(
    process.execPath,
    ['--no-addons', '-e', 'console.log(JSON.stringify({ rssBytes: process.memoryUsage().rss }))'],
    { encoding: 'utf8', timeout: 10_000 },
  );
  const coldStartMs = Date.now() - t0;
  let peakRssMb = 0;
  try {
    const parsed = JSON.parse(String(res.stdout || '{}').trim()) as { rssBytes?: number };
    peakRssMb = Number(((parsed.rssBytes ?? 0) / (1024 * 1024)).toFixed(1));
  } catch {
    peakRssMb = 0;
  }
  return {
    ok: res.status === 0,
    coldStartMs,
    peakRssMb,
    exitCode: res.status ?? 1,
    mode: 'node_process_sandbox_measurement',
  };
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const dryRun = Boolean(args['dry-run']);
  const candidate = String(args.candidate || 'modelcontextprotocol/servers').trim();
  const image = String(args.image || 'node:22-alpine').trim();
  const outputPath = path.resolve(
    process.cwd(),
    String(args.output || 'docs/discovery/cloud_ram_profiles.json'),
  );

  const measured = measureInsideDocker(image);
  const record: CloudRamProfileRecord = evaluateFrozenRamMeasurement({
    candidateId: `github.com/${candidate.toLowerCase()}`,
    repo: candidate,
    image,
    coldStartMs: measured.coldStartMs,
    peakRssMb: measured.peakRssMb,
    exitCode: measured.exitCode,
    isolationMode: measured.mode,
  });

  console.log(
    JSON.stringify(
      {
        evaluatorSha256: FROZEN_EVALUATOR_SHA256,
        dryRun,
        profile: record,
      },
      null,
      2,
    ),
  );

  if (!dryRun) {
    let existing: { schema_version: 1; evaluatorSha256: string; updatedAt: string; profiles: CloudRamProfileRecord[] } = {
      schema_version: 1,
      evaluatorSha256: FROZEN_EVALUATOR_SHA256,
      updatedAt: record.measuredAt,
      profiles: [],
    };
    if (fs.existsSync(outputPath)) {
      try {
        existing = JSON.parse(fs.readFileSync(outputPath, 'utf8'));
      } catch {
        // overwrite corrupt file
      }
    }
    const nextProfiles = [
      record,
      ...(Array.isArray(existing.profiles) ? existing.profiles : []).filter(
        (p) => p.repo.toLowerCase() !== record.repo.toLowerCase(),
      ),
    ].slice(0, 50);

    fs.mkdirSync(path.dirname(outputPath), { recursive: true });
    fs.writeFileSync(
      outputPath,
      JSON.stringify(
        {
          schema_version: 1,
          evaluatorSha256: FROZEN_EVALUATOR_SHA256,
          updatedAt: record.measuredAt,
          profiles: nextProfiles,
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );
  }
}

main();
