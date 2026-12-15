import type { Express, Request, Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import {
  addHybridMemoryDocument,
  ALLOWED_CLI_AGENTS,
  createSeedMendelSwarmState,
  evolveDeclarativeRule,
  extractLineageParentsFromMapElites,
  handoffBlackboardWorktree,
  ingestSafetyGateRollbackEvent,
  runMendelHybridization,
  runRsiDualSpeedExploration,
  SAMPLE_MENDEL_PARENTS,
  searchHybridBm25VectorMemory,
  synthesizeFailureBanditChallenge,
  verifySynthesizedChallenge,
  type HybridMemoryDocument,
  type LineageParent,
  type MendelSwarmState,
  type SupportedCliAgent,
} from '../lib/mendelSwarmEngine.ts';
import {
  createSeedVeritasWorldState,
  evaluateEpistemicGovernanceGate,
  type EpistemicGateInput,
  type VeritasWorldState,
} from '../lib/veritasWorldEngine.ts';

export interface MendelSwarmRouteContext {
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

export function registerMendelSwarmRoutes(app: Express, ctx: MendelSwarmRouteContext): void {
  const mendelPath = resolveConfinedPath(ctx.discoveryDir, 'mendel_swarm_state.json');
  const omniPath = resolveConfinedPath(ctx.discoveryDir, 'omni_mesh_state.json');
  const veritasPath = resolveConfinedPath(ctx.discoveryDir, 'veritas_world_state.json');

  function loadLineagePool(): LineageParent[] {
    const omni = readJsonSafe<unknown>(omniPath);
    return extractLineageParentsFromMapElites(omni);
  }

  function loadState(): MendelSwarmState {
    const existing = readJsonSafe<MendelSwarmState>(mendelPath);
    if (existing && existing.schema_version === 1 && Array.isArray(existing.codingRules) && existing.blackboard) {
      return existing;
    }
    const seeded = createSeedMendelSwarmState();
    writeJsonSafe(mendelPath, seeded);
    return seeded;
  }

  function saveState(state: MendelSwarmState): void {
    state.updatedAt = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
    writeJsonSafe(mendelPath, state);
  }

  function buildOverview(state: MendelSwarmState) {
    return {
      ok: true,
      generatedAt: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
      state,
      lineagePool: loadLineagePool(),
    };
  }

  app.get('/api/mendel/overview', (_req: Request, res: Response) => {
    try {
      const state = loadState();
      res.json(buildOverview(state));
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load Sprout-OS 7.0 Mendel state.' });
    }
  });

  app.post('/api/mendel/hybridize', (req: Request, res: Response) => {
    try {
      const state = loadState();
      const pool = loadLineagePool();
      const body = (req.body ?? {}) as {
        parentAId?: string;
        parentBId?: string;
        variantCount?: number;
        topKFinalists?: number;
        ramBudgetMb?: number;
      };
      const parentA =
        (typeof body.parentAId === 'string' && body.parentAId.trim()
          ? pool.find((p) => p.id === body.parentAId)
          : undefined) ?? SAMPLE_MENDEL_PARENTS.parentA;
      const parentB =
        (typeof body.parentBId === 'string' && body.parentBId.trim()
          ? pool.find((p) => p.id === body.parentBId)
          : undefined) ?? SAMPLE_MENDEL_PARENTS.parentB;

      if (parentA.id === parentB.id) {
        res.status(400).json({ error: 'Select two distinct parent lineages for Mendel cross-lineage hybridization.' });
        return;
      }

      const variantCount = typeof body.variantCount === 'number' ? body.variantCount : 8;
      const topKFinalists = typeof body.topKFinalists === 'number' ? body.topKFinalists : 2;
      const ramBudgetMb = typeof body.ramBudgetMb === 'number' ? body.ramBudgetMb : 250;

      const run = runMendelHybridization({
        parentA,
        parentB,
        variantCount,
        topKFinalists,
        ramBudgetMb,
      });
      state.mendelRuns = [run, ...state.mendelRuns].slice(0, 12);
      saveState(state);
      res.json({ ok: true, run, overview: buildOverview(state) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Mendel hybridization failed.' });
    }
  });

  app.post('/api/mendel/curriculum/synthesize', (req: Request, res: Response) => {
    try {
      const state = loadState();
      const body = (req.body ?? {}) as { armId?: string };
      const out = synthesizeFailureBanditChallenge(state.failureBanditArms, {
        preferredArmId: typeof body.armId === 'string' ? body.armId : undefined,
      });
      state.failureBanditArms = out.updatedArms;
      state.synthesizedChallenges = [out.challenge, ...state.synthesizedChallenges].slice(0, 20);
      saveState(state);
      res.json({
        ok: true,
        selectedArm: out.selectedArm,
        challenge: out.challenge,
        overview: buildOverview(state),
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'ActiveSaddler challenge synthesis failed.' });
    }
  });

  app.post('/api/mendel/curriculum/rollback-trigger', (req: Request, res: Response) => {
    try {
      const state = loadState();
      const body = (req.body ?? {}) as {
        scenario?: 'auto_rollback' | 'degrade' | 'deny';
        actionName?: string;
      };
      const scenario =
        body.scenario === 'degrade' || body.scenario === 'deny' ? body.scenario : 'auto_rollback';

      const gateInput: EpistemicGateInput =
        scenario === 'deny'
          ? {
              actionName: String(body.actionName || 'mcp_tool_schema_update').slice(0, 64),
              verificationTier: 'UNVERIFIED',
              worldModelConfidence: 0.9,
              structuralFidelityF1: 0.94,
              freeRamGb: 2.1,
              activeStdioMcps: 3,
              rugPullOrPoisonDetected: true,
              rfc8707AudienceValid: false,
            }
          : scenario === 'degrade'
            ? {
                actionName: String(body.actionName || 'heavy_multi_agent_crawl').slice(0, 64),
                verificationTier: 'PROPERTY_CHECKED',
                worldModelConfidence: 0.87,
                structuralFidelityF1: 0.9,
                freeRamGb: 0.78,
                activeStdioMcps: 5,
              }
            : {
                actionName: String(body.actionName || 'autonomous_workspace_refactor').slice(0, 64),
                verificationTier: 'PROPERTY_CHECKED',
                worldModelConfidence: 0.84,
                structuralFidelityF1: 0.41,
                freeRamGb: 2.3,
                activeStdioMcps: 2,
                ambiguousDestructiveAction: true,
              };

      const decision = evaluateEpistemicGovernanceGate(gateInput);

      // Persist gate decision into Veritas 6.0 audit history as well so both layers stay synced
      const existingVeritas = readJsonSafe<VeritasWorldState>(veritasPath);
      const veritasState =
        existingVeritas && existingVeritas.schema_version === 1 && Array.isArray(existingVeritas.worldRules)
          ? existingVeritas
          : createSeedVeritasWorldState();
      veritasState.epistemicDecisions = [decision, ...veritasState.epistemicDecisions].slice(0, 20);
      veritasState.updatedAt = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
      writeJsonSafe(veritasPath, veritasState);

      const gateState: 'AUTO_ROLLBACK' | 'DEGRADE' | 'DENY' =
        decision.state === 'ALLOW' ? 'AUTO_ROLLBACK' : decision.state;

      const ingested = ingestSafetyGateRollbackEvent(state, {
        gateState,
        actionName: decision.actionName,
        reason: decision.reasons.join('; ') || decision.autonomousRecoveryPlan,
        decisionId: decision.decisionId,
        freeRamGb: gateInput.freeRamGb,
        structuralFidelityF1: gateInput.structuralFidelityF1,
        rugPullOrPoisonDetected: gateInput.rugPullOrPoisonDetected,
      });

      saveState(ingested.updatedState);
      res.json({
        ok: true,
        decision,
        selectedArm: ingested.selectedArm,
        challenge: ingested.challenge,
        createdNewArm: ingested.createdNewArm,
        summary: ingested.summary,
        overview: buildOverview(ingested.updatedState),
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Safety-gate rollback trigger failed.' });
    }
  });

  app.post('/api/mendel/curriculum/verify', (req: Request, res: Response) => {
    try {
      const state = loadState();
      const body = (req.body ?? {}) as { challengeId?: string; passed?: boolean; measuredRamMb?: number };
      const challengeId = String(body.challengeId || '').trim();
      if (!challengeId) {
        res.status(400).json({ error: 'challengeId is required to verify a curriculum challenge.' });
        return;
      }
      const out = verifySynthesizedChallenge(state, {
        challengeId,
        passed: body.passed !== false,
        measuredRamMb: typeof body.measuredRamMb === 'number' ? body.measuredRamMb : undefined,
      });
      saveState(out.updatedState);
      res.json({
        ok: true,
        challenge: out.challenge,
        arm: out.arm,
        escalatedChallenge: out.escalatedChallenge,
        summary: out.summary,
        overview: buildOverview(out.updatedState),
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Curriculum challenge verification failed.' });
    }
  });

  app.post('/api/mendel/curriculum/explore', (req: Request, res: Response) => {
    try {
      const state = loadState();
      const body = (req.body ?? {}) as { domain?: string };
      const pass = runRsiDualSpeedExploration({
        domain: typeof body.domain === 'string' && body.domain.trim() ? body.domain.trim() : 'cross_cli_swarm_memory',
      });
      state.rsiDualSpeedPasses = [pass, ...state.rsiDualSpeedPasses].slice(0, 12);
      saveState(state);
      res.json({ ok: true, pass, overview: buildOverview(state) });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'RSIAgent dual-speed exploration failed.' });
    }
  });

  app.post('/api/mendel/rules/evolve', (req: Request, res: Response) => {
    try {
      const state = loadState();
      const body = (req.body ?? {}) as { ruleId?: string; simulateBloatedRegression?: boolean };
      const out = evolveDeclarativeRule(state.codingRules, {
        ruleId: typeof body.ruleId === 'string' ? body.ruleId : undefined,
        simulateBloatedRegression: Boolean(body.simulateBloatedRegression),
      });
      state.codingRules = out.rules;
      state.ruleEvolveEvents = [out.event, ...state.ruleEvolveEvents].slice(0, 20);
      saveState(state);
      res.json({ ok: true, event: out.event, overview: buildOverview(state) });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'RuleEvolve mutation failed.' });
    }
  });

  app.post('/api/mendel/blackboard/handoff', (req: Request, res: Response) => {
    try {
      const state = loadState();
      const body = (req.body ?? {}) as {
        toCli?: string;
        worktreeBranch?: string;
        contextNote?: string;
        newAgendaTitle?: string;
        newAgendaPriority?: 'P0' | 'P1' | 'P2';
      };
      const targetCli = (body.toCli || 'claude_code') as SupportedCliAgent;
      if (!ALLOWED_CLI_AGENTS.has(targetCli)) {
        res.status(400).json({ error: 'Unsupported CLI agent target.' });
        return;
      }
      const priority = body.newAgendaPriority === 'P0' || body.newAgendaPriority === 'P2' ? body.newAgendaPriority : 'P1';
      const out = handoffBlackboardWorktree(state.blackboard, {
        toCli: targetCli,
        worktreeBranch: typeof body.worktreeBranch === 'string' && body.worktreeBranch.trim() ? body.worktreeBranch : undefined,
        contextNote: typeof body.contextNote === 'string' ? body.contextNote : undefined,
        newAgendaTitle: typeof body.newAgendaTitle === 'string' ? body.newAgendaTitle : undefined,
        newAgendaPriority: priority,
      });
      state.blackboard = out.board;
      saveState(state);
      res.json({ ok: true, receipt: out.receipt, overview: buildOverview(state) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Cross-CLI blackboard handoff failed.' });
    }
  });

  app.post('/api/mendel/memory/search', (req: Request, res: Response) => {
    try {
      const state = loadState();
      const body = (req.body ?? {}) as { query?: string; limit?: number };
      const query = String(body.query || '').trim();
      if (!query) {
        res.status(400).json({ error: 'Query is required for hybrid BM25 + vector search.' });
        return;
      }
      const result = searchHybridBm25VectorMemory(
        state.hybridMemoryDocs,
        query,
        typeof body.limit === 'number' ? body.limit : 5,
      );
      state.lastMemorySearch = result;
      saveState(state);
      res.json({ ok: true, result, overview: buildOverview(state) });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Hybrid memory search failed.' });
    }
  });

  app.post('/api/mendel/memory/index', (req: Request, res: Response) => {
    try {
      const state = loadState();
      const body = (req.body ?? {}) as {
        sourceKind?: HybridMemoryDocument['sourceKind'];
        title?: string;
        body?: string;
      };
      const allowedKinds = new Set<HybridMemoryDocument['sourceKind']>(['code', 'log', 'jsonl', 'pdf_note', 'rule']);
      const sourceKind: HybridMemoryDocument['sourceKind'] =
        body.sourceKind && allowedKinds.has(body.sourceKind) ? body.sourceKind : 'code';

      const out = addHybridMemoryDocument(state.hybridMemoryDocs, {
        sourceKind,
        title: String(body.title || ''),
        body: String(body.body || ''),
      });
      state.hybridMemoryDocs = out.docs;
      state.lastMemorySearch = searchHybridBm25VectorMemory(state.hybridMemoryDocs, out.doc.title, 5);
      saveState(state);
      res.json({ ok: true, doc: out.doc, overview: buildOverview(state) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Hybrid memory index write failed.' });
    }
  });
}
