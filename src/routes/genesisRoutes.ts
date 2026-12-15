import type { Express, Request, Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import type { TreeFile } from '../lib/types.ts';
import {
  attributeFailureAndEvolveCdse,
  createSeedGenesisState,
  DEFAULT_FROZEN_BENCHMARK_BASELINE,
  detectCapabilityGaps,
  evaluateEvoMapCapsule,
  FROZEN_IMMUTABLE_FILES,
  rankToolsWithThompsonBandit,
  recordBanditObservation,
  runMetabolicTreePruner,
  runSelfHealingRepairTicket,
  synthesizeSkillFromContract,
  type BranchFailureTelemetry,
  type CdseFailureEvent,
  type GenesisEvolutionState,
} from '../lib/genesisEvolutionEngine.ts';

export interface GenesisRouteContext {
  rootDir: string;
  discoveryDir: string;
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

export function registerGenesisRoutes(app: Express, ctx: GenesisRouteContext): void {
  const genesisPath = path.join(ctx.discoveryDir, 'genesis_state.json');
  const treePath = path.join(ctx.discoveryDir, 'tree.json');

  function loadTree(): TreeFile | null {
    return readJsonSafe<TreeFile>(treePath);
  }

  function loadState(): GenesisEvolutionState {
    const existing = readJsonSafe<GenesisEvolutionState>(genesisPath);
    if (existing && existing.schema_version === 1 && Array.isArray(existing.cdseSkills) && existing.bandit) {
      return existing;
    }
    const seeded = createSeedGenesisState(loadTree());
    writeJsonSafe(genesisPath, seeded);
    return seeded;
  }

  function saveState(state: GenesisEvolutionState): void {
    state.updatedAt = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
    writeJsonSafe(genesisPath, state);
  }

  function buildOverview(state: GenesisEvolutionState) {
    const rankedSecurity = rankToolsWithThompsonBandit(state.bandit, 'security_scan', { seed: 4219 });
    const allContexts = Array.from(new Set(state.bandit.arms.map((a) => a.contextKey)));
    const rankingsByContext: Record<string, ReturnType<typeof rankToolsWithThompsonBandit>> = {};
    for (const c of allContexts) {
      rankingsByContext[c] = rankToolsWithThompsonBandit(state.bandit, c, { seed: 4219 });
    }
    return {
      ok: true,
      generatedAt: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
      state,
      rankingsByContext,
      rankedDefault: rankedSecurity,
      frozenBenchmarkBaseline: DEFAULT_FROZEN_BENCHMARK_BASELINE,
      frozenImmutableFiles: [...FROZEN_IMMUTABLE_FILES],
    };
  }

  app.get('/api/genesis/overview', (_req: Request, res: Response) => {
    try {
      const state = loadState();
      res.json(buildOverview(state));
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load Genesis 4.0 state.' });
    }
  });

  app.post('/api/genesis/gaps/hunt', (req: Request, res: Response) => {
    try {
      const state = loadState();
      const body = (req.body ?? {}) as {
        failureTelemetry?: BranchFailureTelemetry[];
        minLivePerBranch?: number;
      };
      const defaultTelemetry: BranchFailureTelemetry[] = [
        { branch: 'windows_automation', totalRuns: 10, failedRuns: 4, sampleError: 'Unquoted space in PowerShell path' },
        { branch: 'pdf_table_extraction', totalRuns: 8, failedRuns: 3, sampleError: 'Multi-column table layout dropped' },
      ];
      const gapHunt = detectCapabilityGaps(loadTree(), {
        failureTelemetry: Array.isArray(body.failureTelemetry) && body.failureTelemetry.length > 0
          ? body.failureTelemetry
          : defaultTelemetry,
        minLivePerBranch: typeof body.minLivePerBranch === 'number' ? body.minLivePerBranch : 3,
      });
      state.lastGapHunt = gapHunt;
      saveState(state);
      res.json({ ok: true, gapHunt, overview: buildOverview(state) });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Curiosity gap hunt failed.' });
    }
  });

  app.post('/api/genesis/gaps/synthesize', (req: Request, res: Response) => {
    try {
      const state = loadState();
      const body = (req.body ?? {}) as {
        branch?: string;
        skillName?: string;
        docSpecExcerpt?: string;
        expectedInputs?: string[];
        expectedOutputKeys?: string[];
      };
      const branch = String(body.branch || 'pdf_table_extraction').trim();
      const skillName = String(body.skillName || `${branch}_zero_dep_adapter`).trim();
      const artifact = synthesizeSkillFromContract({
        branch,
        skillName,
        docSpecExcerpt: String(
          body.docSpecExcerpt ||
            `Official local CLI/API specification for ${branch}: deterministic zero-dependency parser under 48 MB RAM.`,
        ),
        expectedInputs: Array.isArray(body.expectedInputs) ? body.expectedInputs : ['targetPath', 'format'],
        expectedOutputKeys: Array.isArray(body.expectedOutputKeys) ? body.expectedOutputKeys : ['ok', 'rows', 'sha256'],
      });

      state.synthesizedSkills = [artifact, ...state.synthesizedSkills.filter((s) => s.id !== artifact.id)].slice(0, 20);
      if (artifact.status === 'SYNTHESIZED_PR_READY' && artifact.cdseSkill) {
        const idx = state.cdseSkills.findIndex((s) => s.id === artifact.cdseSkill!.id);
        if (idx >= 0) {
          state.cdseSkills[idx] = artifact.cdseSkill;
        } else {
          state.cdseSkills = [artifact.cdseSkill, ...state.cdseSkills].slice(0, 20);
        }
      }
      saveState(state);
      res.json({ ok: true, artifact, overview: buildOverview(state) });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'SkillFoundry synthesis failed.' });
    }
  });

  app.post('/api/genesis/cdse/evolve', (req: Request, res: Response) => {
    try {
      const state = loadState();
      const body = (req.body ?? {}) as {
        skillId?: string;
        category?: CdseFailureEvent['category'];
        stderr?: string;
        contextNote?: string;
      };
      const targetId = String(body.skillId || state.cdseSkills[0]?.id || '');
      const idx = state.cdseSkills.findIndex((s) => s.id === targetId);
      if (idx < 0) {
        res.status(404).json({ error: `CDSE skill '${targetId}' not found.` });
        return;
      }
      const evolved = attributeFailureAndEvolveCdse(state.cdseSkills[idx], {
        category: body.category || 'windows_path_quirk',
        stderr: String(body.stderr || 'PowerShell path parsing failed on target containing spaces.'),
        contextNote: body.contextNote,
      });
      state.cdseSkills[idx] = evolved.updatedSkill;
      saveState(state);
      res.json({ ok: true, skill: evolved.updatedSkill, diff: evolved.diff, overview: buildOverview(state) });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'CDSE evolution failed.' });
    }
  });

  app.post('/api/genesis/cdse/heal', (req: Request, res: Response) => {
    try {
      const state = loadState();
      const body = (req.body ?? {}) as {
        skillId?: string;
        stderr?: string;
        upstreamDiff?: string;
        proposedPatchCode?: string;
        simulateBrokenPatch?: boolean;
      };
      const targetId = String(body.skillId || state.cdseSkills[0]?.id || '');
      const idx = state.cdseSkills.findIndex((s) => s.id === targetId);
      if (idx < 0) {
        res.status(404).json({ error: `CDSE skill '${targetId}' not found.` });
        return;
      }
      const healed = runSelfHealingRepairTicket(state.cdseSkills[idx], {
        skillId: targetId,
        stderr: String(body.stderr || 'CLI error: unknown flag --json-out; upstream renamed to --format=json'),
        upstreamDiff: String(body.upstreamDiff || 'flag --json-out -> --format=json'),
        proposedPatchCode: body.proposedPatchCode,
        simulateBrokenPatch: Boolean(body.simulateBrokenPatch),
      });
      state.cdseSkills[idx] = healed.skill;
      state.repairReceipts = [healed.receipt, ...state.repairReceipts].slice(0, 30);
      saveState(state);
      res.json({ ok: true, receipt: healed.receipt, overview: buildOverview(state) });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Self-healing repair ticket failed.' });
    }
  });

  app.post('/api/genesis/bandit/feedback', (req: Request, res: Response) => {
    try {
      const state = loadState();
      const body = (req.body ?? {}) as {
        contextKey?: string;
        toolId?: string;
        taskSuccess?: boolean;
        latencyMs?: number;
        peakRamMb?: number;
        tokensUsed?: number;
      };
      if (!body.toolId || !String(body.toolId).trim()) {
        res.status(400).json({ error: 'toolId is required.' });
        return;
      }
      const result = recordBanditObservation(state.bandit, {
        contextKey: String(body.contextKey || 'security_scan'),
        toolId: String(body.toolId).trim(),
        taskSuccess: Boolean(body.taskSuccess ?? true),
        latencyMs: Number(body.latencyMs ?? 220),
        peakRamMb: Number(body.peakRamMb ?? 48),
        tokensUsed: Number(body.tokensUsed ?? 350),
      });
      state.bandit = result.state;
      saveState(state);
      res.json({ ok: true, arm: result.arm, reward: result.reward, overview: buildOverview(state) });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Bandit feedback recording failed.' });
    }
  });

  app.post('/api/genesis/pruner/run', (req: Request, res: Response) => {
    try {
      const state = loadState();
      const usageCounts: Record<string, number> = {};
      for (const arm of state.bandit.arms) {
        usageCounts[arm.toolId] = (usageCounts[arm.toolId] ?? 0) + arm.pulls;
      }
      const body = (req.body ?? {}) as { usageCounts?: Record<string, number> };
      const report = runMetabolicTreePruner(loadTree(), { ...usageCounts, ...(body.usageCounts ?? {}) });
      state.lastPruneReport = report;
      saveState(state);
      res.json({ ok: true, report, overview: buildOverview(state) });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Metabolic tree pruner failed.' });
    }
  });

  app.post('/api/genesis/evomap/evaluate', (req: Request, res: Response) => {
    try {
      const state = loadState();
      const body = (req.body ?? {}) as {
        geneId?: string;
        title?: string;
        targetFiles?: string[];
        promptDiffSummary?: string;
        measuredAccuracyPct?: number;
        measuredAvgTokens?: number;
        measuredPeakRamMb?: number;
      };
      const evaluation = evaluateEvoMapCapsule({
        geneId: String(body.geneId || `gene-${Date.now().toString(36)}`),
        title: String(body.title || 'Router prompt compression capsule'),
        targetFiles: Array.isArray(body.targetFiles) ? body.targetFiles : ['gateway/router_prompts.json'],
        promptDiffSummary: String(body.promptDiffSummary || 'Compact tool-selection system header (-180 tokens)'),
        measuredAccuracyPct: Number(body.measuredAccuracyPct ?? 90.0),
        measuredAvgTokens: Number(body.measuredAvgTokens ?? 1210),
        measuredPeakRamMb: Number(body.measuredPeakRamMb ?? 108),
      });
      state.evoMapCapsules = [evaluation, ...state.evoMapCapsules].slice(0, 25);
      saveState(state);
      res.json({ ok: true, evaluation, overview: buildOverview(state) });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'EvoMap capsule evaluation failed.' });
    }
  });
}
