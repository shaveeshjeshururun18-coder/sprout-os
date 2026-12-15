/**
 * Sprout-OS 8.0 — Aegis & Temporal Collective Cloud Worker
 * Runs inside the 6-hour GitHub Actions autopilot loop (0 MB local laptop RAM):
 *   1. Refreshes Bi-Temporal Knowledge Graph current-truth query (<3 MB RAM)
 *   2. Verifies latest cryptographic in-toto / SLSA v1 provenance envelopes (<1 ms)
 *   3. Verifies typed WASI Component-Model WIT pipeline (0 OS child processes)
 *   4. Writes docs/discovery/aegis_collective_state.json for clean PR staging
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  composeWasiWitPipeline,
  createSeedAegisCollectiveState,
  queryBiTemporalGraph,
  verifyInTotoProvenanceEnvelope,
  type AegisCollectiveState,
} from '../src/lib/aegisCollectiveEngine.ts';

const ROOT_DIR = path.resolve(process.cwd());
const DISCOVERY_DIR = path.join(ROOT_DIR, 'docs', 'discovery');
const STATE_PATH = path.join(DISCOVERY_DIR, 'aegis_collective_state.json');

function loadOrSeed(): AegisCollectiveState {
  try {
    if (fs.existsSync(STATE_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(STATE_PATH, 'utf8')) as AegisCollectiveState;
      if (parsed && parsed.schema_version === 1 && Array.isArray(parsed.temporalEdges)) {
        return parsed;
      }
    }
  } catch {
    // Fall through to deterministic seed
  }
  return createSeedAegisCollectiveState();
}

function main(): void {
  const nowIso = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const state = loadOrSeed();

  state.lastTemporalQuery = queryBiTemporalGraph(state.temporalEdges, {
    query: 'mcp transport spec',
    includeHistorical: false,
  });

  if (state.provenanceEnvelopes.length > 0) {
    state.lastProvenanceCheck = verifyInTotoProvenanceEnvelope(state.provenanceEnvelopes[0]);
  }

  state.lastWasiComposition = composeWasiWitPipeline(
    state.wasiComponents,
    ['wit-sanitize', 'wit-temporal-index', 'wit-slsa-attest'],
    nowIso,
  );

  state.updatedAt = nowIso;
  fs.mkdirSync(DISCOVERY_DIR, { recursive: true });
  fs.writeFileSync(STATE_PATH, JSON.stringify(state, null, 2) + '\n', 'utf8');

  console.log(
    `[aegis-collective-worker] Updated ${path.relative(ROOT_DIR, STATE_PATH)}: ` +
      `edges=${state.temporalEdges.length} (${state.lastTemporalQuery.estimatedGraphRamKb} KB), ` +
      `slsa=${state.lastProvenanceCheck?.verdict ?? 'NONE'} (${state.lastProvenanceCheck?.latencyUs ?? 0} us), ` +
      `wasi=${state.lastWasiComposition.verdict} (${state.lastWasiComposition.totalRamKb} KB).`,
  );
}

main();
