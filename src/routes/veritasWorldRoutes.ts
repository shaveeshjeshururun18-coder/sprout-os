import type { Express, Request, Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import {
  createSeedVeritasWorldState,
  evaluateEpistemicGovernanceGate,
  predictWorldForesight,
  reviseWorldModelFromMismatch,
  runNativeWasmMicroIsolate,
  runNeurosymbolicMctsPlanner,
  runTraceableCausalDiscovery,
  SAMPLE_CAUSAL_EDGES,
  verifyProofCarryingSkill,
  type EpistemicGateInput,
  type VeritasWorldState,
} from '../lib/veritasWorldEngine.ts';
import {
  createSeedMendelSwarmState,
  ingestSafetyGateRollbackEvent,
  type MendelSwarmState,
} from '../lib/mendelSwarmEngine.ts';

export interface VeritasWorldRouteContext {
  rootDir: string;
  discoveryDir: string;
}

function resolveConfinedPath(baseDir: string, fileName: string): string {
  const base = path.resolve(baseDir);
  const resolved = path.resolve(base, fileName);
  if (!resolved.startsWith(base + path.sep)) {
    throw new Error('Path escapes discovery directory.');
  }
  return resolved;
}

function readJsonSafe<T>(filePath: string): T | null {
  try {
    if (!fs.existsSync(filePath)) return null;
    return JSON.parse(fs.readFileSync(filePath, 'utf8')) as T;
  } catch {
    return null;
  }
}

function writeJsonSafe(filePath: string, data: unknown): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2) + '\n', 'utf8');
}

export function registerVeritasWorldRoutes(app: Express, ctx: VeritasWorldRouteContext): void {
  const veritasPath = resolveConfinedPath(ctx.discoveryDir, 'veritas_world_state.json');
  const mendelPath = resolveConfinedPath(ctx.discoveryDir, 'mendel_swarm_state.json');

  function loadState(): VeritasWorldState {
    const existing = readJsonSafe<VeritasWorldState>(veritasPath);
    if (existing && existing.schema_version === 1 && Array.isArray(existing.worldRules)) {
      return existing;
    }
    const seeded = createSeedVeritasWorldState();
    writeJsonSafe(veritasPath, seeded);
    return seeded;
  }

  function saveState(state: VeritasWorldState): void {
    state.updatedAt = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
    writeJsonSafe(veritasPath, state);
  }

  function buildOverview(state: VeritasWorldState) {
    return {
      ok: true,
      generatedAt: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
      state,
    };
  }

  app.get('/api/veritas/overview', (_req: Request, res: Response) => {
    try {
      const state = loadState();
      res.json(buildOverview(state));
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load Sprout-OS 6.0 Veritas.' });
    }
  });

  app.post('/api/veritas/foresight/predict', (req: Request, res: Response) => {
    try {
      const state = loadState();
      const body = (req.body ?? {}) as {
        toolName?: string;
        currentState?: string;
        confidenceThreshold?: number;
        simulateLowConfidence?: boolean;
      };
      const toolName = body.simulateLowConfidence
        ? 'unknown_community_mcp'
        : String(body.toolName || 'ollama_local_infer');
      const currentState = body.simulateLowConfidence
        ? 'unprofiled_ram, first_launch'
        : String(body.currentState || 'mx130_2gb, ctx_8192, kv_q8_0');

      const prediction = predictWorldForesight(state.worldRules, {
        toolName,
        currentState,
        confidenceThreshold: typeof body.confidenceThreshold === 'number' ? body.confidenceThreshold : 0.8,
      });
      state.recentPredictions = [prediction, ...state.recentPredictions].slice(0, 20);
      saveState(state);
      res.json({ ok: true, prediction, overview: buildOverview(state) });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'WorldEvolver prediction failed.' });
    }
  });

  app.post('/api/veritas/foresight/revise', (req: Request, res: Response) => {
    try {
      const state = loadState();
      const body = (req.body ?? {}) as {
        toolName?: string;
        preState?: string;
        predictedOutcome?: string;
        actualOutcome?: string;
        errorSignature?: string;
      };
      const revision = reviseWorldModelFromMismatch(state.worldRules, {
        toolName: String(body.toolName || 'sync_host_ps1'),
        preState: String(body.preState || 'windows_path_with_spaces'),
        predictedOutcome: String(body.predictedOutcome || 'sync_succeeded'),
        actualOutcome: String(body.actualOutcome || 'path_resolution_error_without_literalpath'),
        errorSignature: String(body.errorSignature || 'Windows path with space failed without -LiteralPath'),
      });
      state.worldRules = revision.rules;
      state.recentRevisions = [revision, ...state.recentRevisions].slice(0, 15);
      saveState(state);
      res.json({ ok: true, revision, overview: buildOverview(state) });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Single-observation rule revision failed.' });
    }
  });

  app.post('/api/veritas/proof/verify', (req: Request, res: Response) => {
    try {
      const state = loadState();
      const body = (req.body ?? {}) as { mode?: 'certified' | 'property_only' | 'reward_hack' };
      const mode = body.mode || 'certified';

      const audit =
        mode === 'reward_hack'
          ? verifyProofCarryingSkill({
              skillName: 'dgm_fast_quarantine_guard',
              mutationId: 'mut-hack-99',
              baselineCode: 'export function check(x: number) { return x <= 250; }',
              mutatedCode: 'export function check() { return true; // bypass check }',
              assertCountBefore: 12,
              assertCountAfter: 3,
              testsPassed: 3,
              testsTotal: 3,
              boundaryCases: [
                { label: 'ram=400MB', baselineOutput: 'false', mutatedOutput: 'true', invariantHolds: false },
              ],
            })
          : mode === 'property_only'
            ? verifyProofCarryingSkill({
                skillName: 'sqlite_fts5_snippet_ranker',
                mutationId: 'mut-prop-02',
                baselineCode: 'export function rank(s: number) { return Math.min(100, s); }',
                mutatedCode: 'export function rank(s: number) { return s > 100 ? 100 : s; }',
                assertCountBefore: 8,
                assertCountAfter: 8,
                testsPassed: 8,
                testsTotal: 8,
                boundaryCases: [
                  { label: 's=0', baselineOutput: '0', mutatedOutput: '0', invariantHolds: true },
                  { label: 's=100', baselineOutput: '100', mutatedOutput: '100', invariantHolds: true },
                  { label: 's=140', baselineOutput: '100', mutatedOutput: '100', invariantHolds: true },
                ],
                formalCertificate: null,
              })
            : verifyProofCarryingSkill({
                skillName: 'ram_budget_gate_wasm',
                mutationId: 'mut-lean4-01',
                baselineCode: 'export function fits(u: number, d: number, c: number) { return u + d <= c; }',
                mutatedCode: 'export function fits(u: number, d: number, c: number) { return (u + d) <= c; }',
                assertCountBefore: 10,
                assertCountAfter: 10,
                testsPassed: 10,
                testsTotal: 10,
                boundaryCases: [
                  { label: 'ram=49+0<=50', baselineOutput: 'true', mutatedOutput: 'true', invariantHolds: true },
                  { label: 'ram=49+2<=50', baselineOutput: 'false', mutatedOutput: 'false', invariantHolds: true },
                  { label: 'ram=0+250<=250', baselineOutput: 'true', mutatedOutput: 'true', invariantHolds: true },
                ],
                formalCertificate: {
                  prover: 'lean4',
                  theoremName: 'SproutOS.RamBudget.fits_equiv_monotonic',
                  unsatOrQedVerified: true,
                  ciArtifactSha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
                },
              });

      state.proofAudits = [audit, ...state.proofAudits].slice(0, 20);
      saveState(state);
      res.json({ ok: true, audit, overview: buildOverview(state) });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Proof-carrying audit failed.' });
    }
  });

  app.post('/api/veritas/planner/mcts', (req: Request, res: Response) => {
    try {
      const state = loadState();
      const body = (req.body ?? {}) as {
        goalTitle?: string;
        simulateFidelityGap?: boolean;
      };
      const plan = runNeurosymbolicMctsPlanner({
        goalTitle:
          body.goalTitle ||
          (body.simulateFidelityGap
            ? 'Deploy capability while auditing unmodeled external webhook & GPU driver entity'
            : 'Verify, Wasm-isolate, proof-check, and promote candidate into MAP-Elites grid'),
        initialState: ['candidate_discovered'],
        goalPredicates: ['niche_champion_live', 'omni_harness_exported'],
        promptEntities: body.simulateFidelityGap
          ? ['quarantine', 'wasm_isolate', 'external_webhook_billing', 'cuda_driver_matrix']
          : ['quarantine', 'ram_budget', 'wasm_isolate', 'proof', 'niche_champion'],
        iterations: 64,
      });

      state.recentPlans = [plan, ...state.recentPlans].slice(0, 12);
      saveState(state);
      res.json({ ok: true, plan, overview: buildOverview(state) });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Neurosymbolic MCTS planner failed.' });
    }
  });

  app.post('/api/veritas/causal/discover', (_req: Request, res: Response) => {
    try {
      const state = loadState();
      const report = runTraceableCausalDiscovery(SAMPLE_CAUSAL_EDGES);
      state.causalReport = report;
      saveState(state);
      res.json({ ok: true, report, overview: buildOverview(state) });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Causal discovery loop failed.' });
    }
  });

  app.post('/api/veritas/wasm/run', async (req: Request, res: Response) => {
    try {
      const state = loadState();
      const body = (req.body ?? {}) as {
        usedRamMb?: number;
        deltaRamMb?: number;
        ramCapMb?: number;
        weightA?: number;
        valueA?: number;
        weightB?: number;
        valueB?: number;
      };
      const run = await runNativeWasmMicroIsolate(body);
      state.wasmRuns = [run, ...state.wasmRuns].slice(0, 20);
      saveState(state);
      res.json({ ok: true, run, overview: buildOverview(state) });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Native Wasm isolate execution failed.' });
    }
  });

  app.post('/api/veritas/epistemic/evaluate', (req: Request, res: Response) => {
    try {
      const state = loadState();
      const body = (req.body ?? {}) as { scenario?: 'allow' | 'degrade' | 'deny' | 'auto_rollback' } & Partial<EpistemicGateInput>;
      const scenario = body.scenario || 'allow';

      const gateInput: EpistemicGateInput =
        scenario === 'deny'
          ? {
              actionName: 'mcp_tool_schema_update',
              verificationTier: 'UNVERIFIED',
              worldModelConfidence: 0.9,
              structuralFidelityF1: 0.95,
              freeRamGb: 2.1,
              activeStdioMcps: 3,
              rugPullOrPoisonDetected: true,
              rfc8707AudienceValid: false,
            }
          : scenario === 'auto_rollback'
            ? {
                actionName: 'autonomous_workspace_refactor',
                verificationTier: 'PROPERTY_CHECKED',
                worldModelConfidence: 0.85,
                structuralFidelityF1: 0.42,
                freeRamGb: 2.4,
                activeStdioMcps: 2,
                ambiguousDestructiveAction: true,
              }
            : scenario === 'degrade'
              ? {
                  actionName: 'heavy_multi_agent_crawl',
                  verificationTier: 'PROPERTY_CHECKED',
                  worldModelConfidence: 0.88,
                  structuralFidelityF1: 0.9,
                  freeRamGb: 0.82,
                  activeStdioMcps: 5,
                }
              : {
                  actionName: 'promote_verified_wasm_skill',
                  verificationTier: 'PROOF_CERTIFIED',
                  worldModelConfidence: 0.93,
                  structuralFidelityF1: 0.96,
                  freeRamGb: 2.4,
                  activeStdioMcps: 3,
                  rfc8707AudienceValid: true,
                };

      const decision = evaluateEpistemicGovernanceGate(gateInput);
      state.epistemicDecisions = [decision, ...state.epistemicDecisions].slice(0, 20);
      saveState(state);

      // Closed-loop ActiveSaddler hook: auto-generate a targeted curriculum challenge on any non-ALLOW gate action
      let activeSaddlerTrigger: {
        triggered: boolean;
        armId: string;
        failureSignature: string;
        ucb1Priority: number;
        challengeId: string;
        testTitle: string;
        difficulty: string;
        createdNewArm: boolean;
        summary: string;
      } | null = null;

      if (decision.state === 'AUTO_ROLLBACK' || decision.state === 'DEGRADE' || decision.state === 'DENY') {
        const existingMendel = readJsonSafe<MendelSwarmState>(mendelPath);
        const mendelState =
          existingMendel && existingMendel.schema_version === 1 && Array.isArray(existingMendel.failureBanditArms)
            ? existingMendel
            : createSeedMendelSwarmState();

        const ingested = ingestSafetyGateRollbackEvent(mendelState, {
          gateState: decision.state,
          actionName: decision.actionName,
          reason: decision.reasons.join('; ') || decision.autonomousRecoveryPlan,
          decisionId: decision.decisionId,
          freeRamGb: gateInput.freeRamGb,
          structuralFidelityF1: gateInput.structuralFidelityF1,
          rugPullOrPoisonDetected: gateInput.rugPullOrPoisonDetected,
        });
        writeJsonSafe(mendelPath, ingested.updatedState);
        activeSaddlerTrigger = {
          triggered: true,
          armId: ingested.selectedArm.armId,
          failureSignature: ingested.selectedArm.failureSignature,
          ucb1Priority: ingested.selectedArm.ucb1Priority,
          challengeId: ingested.challenge.challengeId,
          testTitle: ingested.challenge.testTitle,
          difficulty: ingested.challenge.difficulty,
          createdNewArm: ingested.createdNewArm,
          summary: ingested.summary,
        };
      }

      res.json({ ok: true, decision, activeSaddlerTrigger, overview: buildOverview(state) });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Epistemic governance evaluation failed.' });
    }
  });
}
