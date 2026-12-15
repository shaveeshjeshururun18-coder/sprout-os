/**
 * Express Router: Sprout-OS 5-Step Efficiency & Autonomy Acceleration Suite
 *
 * Mounts:
 *   GET  /api/acceleration/overview
 *   POST /api/acceleration/virtual-mcp/search
 *   POST /api/acceleration/virtual-mcp/inspect
 *   POST /api/acceleration/virtual-mcp/dispatch
 *   POST /api/acceleration/virtual-mcp/hibernate
 *   POST /api/acceleration/context-sandbox/ingest
 *   POST /api/acceleration/context-sandbox/search
 *   POST /api/acceleration/openalex/enrich
 *   POST /api/acceleration/profiler/evaluate
 *   POST /api/acceleration/crystallizer/create
 */
import type { Express, Request, Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import type { TreeFile } from '../lib/types';
import {
  SqliteFtsContextSandbox,
  DEFAULT_CONTEXT_THRESHOLD_BYTES,
} from '../lib/contextSandbox';
import {
  FROZEN_EVALUATOR_SHA256,
  FROZEN_EVALUATOR_SPEC,
  VIRTUAL_MCP_META_TOOLS,
  VirtualMcpRouterPool,
  buildVirtualCatalogFromTree,
  crystallizeToolSequence,
  evaluateFrozenRamMeasurement,
  fetchOpenAlexAndArxivResearch,
  type AcademicCitationEnrichment,
  type CloudRamProfileRecord,
  type CrystallizedSkillRecord,
  type ToolTraceStep,
} from '../lib/accelerationEngine';

export interface AccelerationRouteDeps {
  rootDir: string;
  discoveryDir: string;
}

interface PersistedAccelerationState {
  schema_version: 1;
  updatedAt: string;
  academicEnrichments: AcademicCitationEnrichment[];
  cloudRamProfiles: CloudRamProfileRecord[];
  crystallizedSkills: CrystallizedSkillRecord[];
}

function readJsonSafe<T>(filePath: string, fallback: T): T {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    const raw = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJsonAtomic(filePath: string, payload: unknown): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(payload, null, 2) + '\n', 'utf8');
  fs.renameSync(tmp, filePath);
}

function buildSeededAccelerationState(nowIso: string): PersistedAccelerationState {
  const baselineCrystallized = crystallizeToolSequence({
    name: 'Verified Host Doctor & Drift Sweep',
    description:
      'Deterministic 3-step host health, capability tree evaluation, and MCP contract verification loop (0 LLM tokens on replay).',
    language: 'typescript',
    steps: [
      {
        toolId: 'sprout_search_tools',
        arguments: { query: 'security' },
        succeeded: true,
        durationMs: 14,
      },
      {
        toolId: 'get_chikkom_status',
        arguments: {},
        succeeded: true,
        durationMs: 28,
      },
      {
        toolId: 'skills_find_relevant',
        arguments: { query: 'audit', limit: 5 },
        succeeded: true,
        durationMs: 19,
      },
    ],
    nowIso,
  });

  const baselineProfiles: CloudRamProfileRecord[] = [
    evaluateFrozenRamMeasurement({
      candidateId: 'github.com/modelcontextprotocol/servers',
      repo: 'modelcontextprotocol/servers',
      image: 'node:22-alpine',
      coldStartMs: 420,
      peakRssMb: 46.5,
      exitCode: 0,
      isolationMode: 'docker_network_none',
      nowIso,
    }),
    evaluateFrozenRamMeasurement({
      candidateId: 'github.com/microsoft/markitdown',
      repo: 'microsoft/markitdown',
      image: 'python:3.12-slim',
      coldStartMs: 680,
      peakRssMb: 74.2,
      exitCode: 0,
      isolationMode: 'docker_network_none',
      nowIso,
    }),
  ];

  return {
    schema_version: 1,
    updatedAt: nowIso,
    academicEnrichments: [],
    cloudRamProfiles: baselineProfiles,
    crystallizedSkills: baselineCrystallized.record ? [baselineCrystallized.record] : [],
  };
}

export function registerAccelerationRoutes(app: Express, deps: AccelerationRouteDeps): void {
  const statePath = path.join(deps.discoveryDir, 'acceleration_state.json');
  const treePath = path.join(deps.discoveryDir, 'tree.json');
  const sandboxDbPath = path.join(deps.discoveryDir, 'context_sandbox.db');

  const sandbox = new SqliteFtsContextSandbox(sandboxDbPath, {
    thresholdBytes: DEFAULT_CONTEXT_THRESHOLD_BYTES,
  });
  const pool = new VirtualMcpRouterPool();

  function refreshCatalogFromDisk(): void {
    const tree = readJsonSafe<TreeFile | null>(treePath, null);
    pool.syncCatalog(buildVirtualCatalogFromTree(tree));
  }

  function loadState(): PersistedAccelerationState {
    const nowIso = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
    const loaded = readJsonSafe<PersistedAccelerationState | null>(statePath, null);
    if (
      loaded &&
      loaded.schema_version === 1 &&
      Array.isArray(loaded.academicEnrichments) &&
      Array.isArray(loaded.cloudRamProfiles) &&
      Array.isArray(loaded.crystallizedSkills)
    ) {
      return loaded;
    }
    const seeded = buildSeededAccelerationState(nowIso);
    writeJsonAtomic(statePath, seeded);
    return seeded;
  }

  function buildOverviewPayload() {
    refreshCatalogFromDisk();
    const state = loadState();
    return {
      generatedAt: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
      virtualMcp: {
        metaTools: VIRTUAL_MCP_META_TOOLS,
        pool: pool.getSnapshot(),
      },
      contextSandbox: sandbox.getStats(15),
      academicResearch: {
        politePoolEnabled: true,
        allowlistedHosts: ['api.openalex.org', 'export.arxiv.org'],
        enrichments: state.academicEnrichments.slice(0, 20),
      },
      frozenProfiler: {
        spec: FROZEN_EVALUATOR_SPEC,
        evaluatorSha256: FROZEN_EVALUATOR_SHA256,
        profiles: state.cloudRamProfiles.slice(0, 25),
      },
      crystallizer: {
        totalSkills: state.crystallizedSkills.length,
        totalTokensSavedPerCycle: state.crystallizedSkills.reduce(
          (sum, s) => sum + s.estimatedTokensSavedPerRun,
          0,
        ),
        skills: state.crystallizedSkills.slice(0, 25),
      },
    };
  }

  app.get('/api/acceleration/overview', (_req: Request, res: Response) => {
    try {
      res.json(buildOverviewPayload());
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/acceleration/virtual-mcp/search', (req: Request, res: Response) => {
    try {
      refreshCatalogFromDisk();
      const query = String(req.body?.query ?? '');
      const branch = typeof req.body?.branch === 'string' ? req.body.branch : undefined;
      const limit = typeof req.body?.limit === 'number' ? req.body.limit : 10;
      const results = pool.searchTools(query, { branch, limit });
      res.json({ ...results, pool: pool.getSnapshot() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/acceleration/virtual-mcp/inspect', (req: Request, res: Response) => {
    try {
      refreshCatalogFromDisk();
      const toolId = String(req.body?.toolId ?? '').trim();
      const schema = pool.inspectSchema(toolId);
      if (!schema) {
        res.status(404).json({ error: `Virtual tool '${toolId}' not found.` });
        return;
      }
      res.json({ schema });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/acceleration/virtual-mcp/dispatch', (req: Request, res: Response) => {
    try {
      refreshCatalogFromDisk();
      const toolId = String(req.body?.toolId ?? req.body?.serverId ?? '').trim();
      const args =
        req.body?.arguments && typeof req.body.arguments === 'object'
          ? (req.body.arguments as Record<string, unknown>)
          : {};
      const outcome = pool.dispatchTool(toolId, args);
      if (!outcome.ok) {
        res.status(404).json({ error: outcome.error, pool: pool.getSnapshot() });
        return;
      }
      res.json({ outcome, pool: pool.getSnapshot() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/acceleration/virtual-mcp/hibernate', (req: Request, res: Response) => {
    try {
      refreshCatalogFromDisk();
      const mode = String(req.body?.mode ?? 'lru');
      const serverId = typeof req.body?.serverId === 'string' ? req.body.serverId.trim() : undefined;
      const result = mode === 'sweep_idle' ? pool.sweepIdle() : pool.hibernateServer(serverId);
      res.json({ ...result, pool: pool.getSnapshot() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/acceleration/context-sandbox/ingest', (req: Request, res: Response) => {
    try {
      const sourceTool = String(req.body?.sourceTool ?? 'terminal_output').trim();
      const content = String(req.body?.content ?? '');
      if (!content.trim()) {
        res.status(400).json({ error: 'Content is required to ingest into SQLite FTS5 Context Sandbox.' });
        return;
      }
      const contentType =
        req.body?.contentType === 'json' ||
        req.body?.contentType === 'log' ||
        req.body?.contentType === 'markdown' ||
        req.body?.contentType === 'text'
          ? req.body.contentType
          : undefined;
      const thresholdBytes =
        typeof req.body?.thresholdBytes === 'number' && Number.isFinite(req.body.thresholdBytes)
          ? req.body.thresholdBytes
          : undefined;

      const result = sandbox.ingest({ sourceTool, content, contentType, thresholdBytes });
      res.json({ result, stats: sandbox.getStats(15) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/acceleration/context-sandbox/search', (req: Request, res: Response) => {
    try {
      const query = String(req.body?.query ?? '').trim();
      const handle = typeof req.body?.handle === 'string' ? req.body.handle.trim() : undefined;
      const limit = typeof req.body?.limit === 'number' ? req.body.limit : 6;
      const hits = sandbox.search(query, { handle, limit });
      res.json({ query, handle: handle || null, hits, stats: sandbox.getStats(15) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/acceleration/openalex/enrich', async (req: Request, res: Response) => {
    try {
      const query = String(req.body?.query ?? '').trim();
      if (!query) {
        res.status(400).json({ error: 'Search query is required for OpenAlex + arXiv enrichment.' });
        return;
      }
      const limit = typeof req.body?.limit === 'number' ? req.body.limit : 5;
      const mailto =
        typeof req.body?.mailto === 'string' && req.body.mailto.includes('@')
          ? req.body.mailto.trim()
          : 'sprout-os-research@example.org';

      const fetched = await fetchOpenAlexAndArxivResearch(query, { limit, mailto });
      const state = loadState();
      const byId = new Map(state.academicEnrichments.map((e) => [e.workId, e]));
      for (const item of fetched.enrichments) {
        byId.set(item.workId, item);
      }
      state.academicEnrichments = Array.from(byId.values())
        .sort((a, b) => b.evidenceConfidenceBoost - a.evidenceConfidenceBoost || b.citedByCount - a.citedByCount)
        .slice(0, 60);
      state.updatedAt = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
      writeJsonAtomic(statePath, state);

      res.json({
        ...fetched,
        storedCount: state.academicEnrichments.length,
        overview: buildOverviewPayload(),
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/acceleration/profiler/evaluate', (req: Request, res: Response) => {
    try {
      const repo = String(req.body?.repo ?? '').trim();
      if (!repo) {
        res.status(400).json({ error: 'Repository identifier (owner/repo) is required.' });
        return;
      }
      const coldStartMs = Number(req.body?.coldStartMs ?? 450);
      const peakRssMb = Number(req.body?.peakRssMb ?? 64);
      const exitCode = Number(req.body?.exitCode ?? 0);
      const image = typeof req.body?.image === 'string' && req.body.image.trim() ? req.body.image.trim() : 'node:22-alpine';

      const profile = evaluateFrozenRamMeasurement({
        candidateId: `github.com/${repo.toLowerCase()}`,
        repo,
        image,
        coldStartMs,
        peakRssMb,
        exitCode,
      });

      const state = loadState();
      state.cloudRamProfiles = [
        profile,
        ...state.cloudRamProfiles.filter((p) => p.repo.toLowerCase() !== repo.toLowerCase()),
      ].slice(0, 50);
      state.updatedAt = profile.measuredAt;
      writeJsonAtomic(statePath, state);

      res.json({ profile, overview: buildOverviewPayload() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/acceleration/crystallizer/create', (req: Request, res: Response) => {
    try {
      const name = String(req.body?.name ?? '').trim();
      const description = typeof req.body?.description === 'string' ? req.body.description : undefined;
      const language = req.body?.language === 'python' ? 'python' : 'typescript';
      const steps = Array.isArray(req.body?.steps) ? (req.body.steps as ToolTraceStep[]) : [];

      const created = crystallizeToolSequence({ name, description, language, steps });
      if (!created.ok || !created.record) {
        res.status(400).json({ error: created.error || 'Skill crystallization rejected.' });
        return;
      }

      const state = loadState();
      state.crystallizedSkills = [
        created.record,
        ...state.crystallizedSkills.filter((s) => s.skillId !== created.record!.skillId),
      ].slice(0, 40);
      state.updatedAt = created.record.createdAt;
      writeJsonAtomic(statePath, state);

      res.json({ skill: created.record, overview: buildOverviewPayload() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });
}
