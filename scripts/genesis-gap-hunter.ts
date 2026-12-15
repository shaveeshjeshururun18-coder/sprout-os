#!/usr/bin/env node
/**
 * Sprout-OS Offline Autopilot — Curiosity Gap-Hunter & Metabolic Tree Pruner CLI
 * Runs in GitHub Actions CI (0 MB local laptop RAM) to detect weak capability branches,
 * generate targeted Boom jobs, and identify redundant tree nodes for cold-storage pruning.
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  createSeedGenesisState,
  detectCapabilityGaps,
  runMetabolicTreePruner,
  type GenesisEvolutionState,
} from '../src/lib/genesisEvolutionEngine.ts';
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
  const genesisPath = path.join(discoveryDir, 'genesis_state.json');

  const tree = readJsonSafe<TreeFile>(treePath);
  const existing = readJsonSafe<GenesisEvolutionState>(genesisPath);
  const state = existing ?? createSeedGenesisState(tree);

  const nowIso = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const gapHunt = detectCapabilityGaps(tree, { nowIso });
  const pruneReport = runMetabolicTreePruner(tree, {}, { nowIso });

  const nextState: GenesisEvolutionState = {
    ...state,
    updatedAt: nowIso,
    lastGapHunt: gapHunt,
    lastPruneReport: pruneReport,
  };

  fs.mkdirSync(discoveryDir, { recursive: true });
  fs.writeFileSync(genesisPath, JSON.stringify(nextState, null, 2) + '\n', 'utf8');
  console.log(
    `[genesis-gap-hunter] Scanned ${gapHunt.scannedNodeCount} nodes -> ${gapHunt.weakBranchCount} weak branches (${gapHunt.generatedBoomJobs.length} Boom jobs generated), ${pruneReport.archiveCandidates.length} archive + ${pruneReport.mergeCandidates.length} merge candidates.`,
  );
}

main();
