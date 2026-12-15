#!/usr/bin/env node
/**
 * Sprout-OS 5.0 Offline Autopilot — Planetary Omni-Mesh Cloud Worker
 * Runs in GitHub Actions (0 MB local laptop RAM):
 *   - Rebuilds the 3D MAP-Elites QD niche grid (Domain x RAM Footprint x Speed) from docs/discovery/tree.json
 *   - Emits universal Omni-Harness export manifests & .well-known/mcp-server-card.json
 *   - Runs GH Archive NDJSON stream parser with Starsift botnet filtering & early breakout prediction
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  buildMapElitesGrid,
  compileInsideVideoWorkflow,
  compileOmniHarnessExports,
  createSeedOmniMeshState,
  parseGhArchiveNdjsonStream,
  SAMPLE_GH_ARCHIVE_NDJSON,
  SAMPLE_VIDEO_WORKFLOW_INPUT,
  type OmniMeshState,
} from '../src/lib/omniMeshEngine.ts';
import type { TreeFile } from '../src/lib/types.ts';

function readJsonSafe<T>(filePath: string): T | null {
  try {
    if (!fs.existsSync(filePath)) return null;
    return JSON.parse(fs.readFileSync(filePath, 'utf8')) as T;
  } catch {
    return null;
  }
}

function main() {
  const rootDir = process.cwd();
  const discoveryDir = path.join(rootDir, 'docs', 'discovery');
  const treePath = path.join(discoveryDir, 'tree.json');
  const meshPath = path.join(discoveryDir, 'omni_mesh_state.json');
  const cardPath = path.join(discoveryDir, 'federated_mcp_card.json');

  const tree = readJsonSafe<TreeFile>(treePath);
  const existing = readJsonSafe<OmniMeshState>(meshPath);
  const base = existing ?? createSeedOmniMeshState(tree);
  const nowIso = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');

  const mapElitesGrid = buildMapElitesGrid(tree, { nowIso });
  const lastHarnessBundle = compileOmniHarnessExports(mapElitesGrid.elites, { nowIso });
  const lastFirehoseScan = parseGhArchiveNdjsonStream(SAMPLE_GH_ARCHIVE_NDJSON, { nowIso });
  const sampleVideo = compileInsideVideoWorkflow({ ...SAMPLE_VIDEO_WORKFLOW_INPUT, nowIso });
  const compiledVideos = [
    sampleVideo,
    ...(Array.isArray(base.compiledVideos) ? base.compiledVideos.filter((v) => v.recipeId !== sampleVideo.recipeId) : []),
  ].slice(0, 20);

  const nextState: OmniMeshState = {
    ...base,
    updatedAt: nowIso,
    lastFirehoseScan,
    compiledVideos,
    mapElitesGrid,
    lastHarnessBundle,
  };

  fs.mkdirSync(discoveryDir, { recursive: true });
  fs.writeFileSync(meshPath, JSON.stringify(nextState, null, 2) + '\n', 'utf8');
  fs.writeFileSync(cardPath, JSON.stringify(lastHarnessBundle.federatedServerCard, null, 2) + '\n', 'utf8');

  console.log(
    `[omni-mesh-worker] Built ${mapElitesGrid.populatedNiches}/${mapElitesGrid.totalPossibleNiches} MAP-Elites QD niches (QD-Score=${mapElitesGrid.qdScore}, ${mapElitesGrid.ultraLiteChampions} <50MB), parsed ${lastFirehoseScan.parsedEventsCount} GH Archive NDJSON events (breakouts=${lastFirehoseScan.breakoutCount}, fake-star blocked=${lastFirehoseScan.fakeStarBlockedCount}), extracted ${sampleVideo.extractedCommands.length} CLI cmd(s) & ${sampleVideo.extractedCodeSnippets.length} code snippet(s).`,
  );
}

main();
