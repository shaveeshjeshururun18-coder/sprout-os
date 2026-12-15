#!/usr/bin/env npx tsx
/**
 * Sprout-OS 7.0 Cloud Worker — Mendel & Swarm Continuum
 *
 * Runs zero-local-RAM cross-lineage Mendel hybridization + Bradley-Terry pruning,
 * ActiveSaddler failure-bandit curriculum synthesis, RSIAgent Broad->Deep exploration,
 * RuleEvolve pruning, and hybrid BM25+Vector memory verification inside GitHub Actions.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createSeedMendelSwarmState,
  evolveDeclarativeRule,
  runMendelHybridization,
  runRsiDualSpeedExploration,
  SAMPLE_MENDEL_PARENTS,
  searchHybridBm25VectorMemory,
  synthesizeFailureBanditChallenge,
  type MendelSwarmState,
} from '../src/lib/mendelSwarmEngine.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DISCOVERY_DIR = path.join(ROOT_DIR, 'docs', 'discovery');
const MENDEL_PATH = path.join(DISCOVERY_DIR, 'mendel_swarm_state.json');

function main() {
  const nowIso = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  let state: MendelSwarmState;
  if (fs.existsSync(MENDEL_PATH)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(MENDEL_PATH, 'utf8')) as MendelSwarmState;
      state = parsed.schema_version === 1 && Array.isArray(parsed.codingRules) ? parsed : createSeedMendelSwarmState(nowIso);
    } catch {
      state = createSeedMendelSwarmState(nowIso);
    }
  } else {
    state = createSeedMendelSwarmState(nowIso);
  }

  const mendelRun = runMendelHybridization({
    parentA: SAMPLE_MENDEL_PARENTS.parentA,
    parentB: SAMPLE_MENDEL_PARENTS.parentB,
    variantCount: 8,
    nowIso,
  });
  state.mendelRuns = [mendelRun, ...state.mendelRuns].slice(0, 12);

  const banditOut = synthesizeFailureBanditChallenge(state.failureBanditArms, { nowIso });
  state.failureBanditArms = banditOut.updatedArms;
  state.synthesizedChallenges = [banditOut.challenge, ...state.synthesizedChallenges].slice(0, 20);

  const rsiPass = runRsiDualSpeedExploration({
    domain: 'mendel_swarm_continuum',
    nowIso,
  });
  state.rsiDualSpeedPasses = [rsiPass, ...state.rsiDualSpeedPasses].slice(0, 12);

  const ruleOut = evolveDeclarativeRule(state.codingRules, { nowIso });
  state.codingRules = ruleOut.rules;
  state.ruleEvolveEvents = [ruleOut.event, ...state.ruleEvolveEvents].slice(0, 20);

  state.lastMemorySearch = searchHybridBm25VectorMemory(state.hybridMemoryDocs, 'MX130 kv cache rollback wasm', 5);
  state.updatedAt = nowIso;

  fs.mkdirSync(DISCOVERY_DIR, { recursive: true });
  fs.writeFileSync(MENDEL_PATH, JSON.stringify(state, null, 2) + '\n', 'utf8');

  console.log(
    `[mendel-swarm-worker] OK: ${mendelRun.finalistsCount}/${mendelRun.totalVariantsGenerated} BT finalists (${mendelRun.ciComputeSavedPct}% CI saved), challenge=${banditOut.challenge.challengeId}, rule=${ruleOut.event.verdict}, hybridSearch=${state.lastMemorySearch.latencyUs}us (${state.lastMemorySearch.estimatedIndexRamKb} KB).`,
  );
}

main();
