/**
 * Express Router: Sprout-OS Intelligence 3.0 — Frontier Shield, Memory & Efficiency Suite
 *
 * Mounts:
 *   GET  /api/frontier/overview
 *   POST /api/frontier/firewall/scan-tools
 *   POST /api/frontier/firewall/check-packages
 *   POST /api/frontier/memory/record
 *   POST /api/frontier/tokenfold/compress
 *   POST /api/frontier/hardware/evaluate-mx130
 *   POST /api/frontier/funnel/run
 *   POST /api/frontier/blast-radius/evaluate
 */
import type { Express, Request, Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import type { TreeFile } from '../lib/types';
import { VIRTUAL_MCP_META_TOOLS } from '../lib/accelerationEngine';
import {
  auditPackageHallucination,
  buildByteLockedPrefixFingerprint,
  buildCrossPlatformTerminatePlan,
  buildFunnelCandidatesFromTree,
  computeToolSchemaPin,
  createEmptyExperienceState,
  evaluateMx130InferenceProfile,
  evaluatePreActionBlastRadius,
  foldSub4KbOutput,
  recordEpisodicExperience,
  runSuccessiveHalvingFunnel,
  scanMcpToolMetadataPoisoning,
  verifyExperienceMemoryChain,
  verifySchemaPinDrift,
  type ExperienceMemoryState,
  type ForensicBlastDecision,
  type McpToolDefinitionLike,
  type PackageAuditResult,
  type PackageRegistryKind,
  type SchemaPinRecord,
  type SchemaPinVerification,
  type SuccessiveHalvingResult,
  type TokenFoldResult,
  type ToolMetadataScanReport,
} from '../lib/frontierShieldEngine';

export interface FrontierRouteDeps {
  rootDir: string;
  discoveryDir: string;
}

interface PersistedFrontierState {
  schema_version: 1;
  updatedAt: string;
  schemaPins: SchemaPinRecord[];
  lastToolScan: ToolMetadataScanReport | null;
  lastRugPullCheck: SchemaPinVerification | null;
  packageAudits: PackageAuditResult[];
  experience: ExperienceMemoryState;
  lastTokenFold: TokenFoldResult | null;
  lastFunnelRun: SuccessiveHalvingResult | null;
  forensicLog: ForensicBlastDecision[];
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

function buildSeededFrontierState(nowIso: string): PersistedFrontierState {
  const baselinePin = computeToolSchemaPin(
    'chikkom-mission-control',
    VIRTUAL_MCP_META_TOOLS.map((t) => ({
      name: t.name,
      description: t.description,
      inputSchema: t.inputSchema as unknown as Record<string, unknown>,
    })),
    nowIso,
  );

  let exp = createEmptyExperienceState(nowIso);
  // Seed two passing episodic traces so the user can see 1 more promotes to Tier B, or record 3 failures for Tier C
  const seeded1 = recordEpisodicExperience(exp, {
    sessionId: 'boot-seed-1',
    outcome: 'success',
    toolSequence: ['sprout_search_tools', 'get_chikkom_status', 'ctx_search'],
    rawTranscript:
      'Verified 5-slot stdio cap intact (3/5 slots), SQLite FTS5 sandbox cut 14KB host log by 99.1%, 0 security anomalies.',
    nowIso,
  });
  exp = seeded1.state;

  const seededForensic = evaluatePreActionBlastRadius({
    actorTool: 'chikkom-mission-control',
    actionKind: 'file_read',
    target: 'docs/discovery/tree.json',
    tokenAudience: 'mcp://sprout-os/local',
    expectedResourceUri: 'mcp://sprout-os/local',
    nowIso,
  });

  return {
    schema_version: 1,
    updatedAt: nowIso,
    schemaPins: [baselinePin],
    lastToolScan: scanMcpToolMetadataPoisoning(
      VIRTUAL_MCP_META_TOOLS.map((t) => ({
        name: t.name,
        description: t.description,
        inputSchema: t.inputSchema as unknown as Record<string, unknown>,
      })),
      'Sprout-OS local lazy-dispatch MCP sidecar (read-only meta-tools).',
      nowIso,
    ),
    lastRugPullCheck: null,
    packageAudits: [],
    experience: exp,
    lastTokenFold: null,
    lastFunnelRun: null,
    forensicLog: [seededForensic],
  };
}

export function registerFrontierRoutes(app: Express, deps: FrontierRouteDeps): void {
  const statePath = path.join(deps.discoveryDir, 'frontier_state.json');
  const treePath = path.join(deps.discoveryDir, 'tree.json');
  const seenFoldBlocks = new Set<string>();

  function loadState(): PersistedFrontierState {
    const nowIso = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
    const loaded = readJsonSafe<PersistedFrontierState | null>(statePath, null);
    if (
      loaded &&
      loaded.schema_version === 1 &&
      Array.isArray(loaded.schemaPins) &&
      loaded.experience &&
      Array.isArray(loaded.forensicLog)
    ) {
      return loaded;
    }
    const seeded = buildSeededFrontierState(nowIso);
    writeJsonAtomic(statePath, seeded);
    return seeded;
  }

  function buildOverviewPayload() {
    const state = loadState();
    const prefixLock = buildByteLockedPrefixFingerprint(
      'Sprout-OS deterministic local-first AI control plane (8 GB RAM / 2 GB MX130 VRAM / 5-stdio-MCP budget).',
      VIRTUAL_MCP_META_TOOLS as unknown as ReadonlyArray<Record<string, unknown>>,
    );
    const mx130Audit = evaluateMx130InferenceProfile({
      systemRamGb: 8,
      vramGb: 2,
      separateDraftModelEnabled: false,
      kvCacheQuantization: 'q8_0',
      contextLength: 8192,
      metaToolSchemasSorted: true,
    });
    const windowsLruPlan = buildCrossPlatformTerminatePlan(4242, 'win32');

    return {
      generatedAt: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
      firewall: {
        schemaPins: state.schemaPins.slice(0, 20),
        lastToolScan: state.lastToolScan,
        lastRugPullCheck: state.lastRugPullCheck,
        packageAudits: state.packageAudits.slice(0, 20),
      },
      experience: {
        state: state.experience,
        chainVerification: verifyExperienceMemoryChain(state.experience),
      },
      tokenFolder: {
        lastFold: state.lastTokenFold,
        cachedBlockRefs: seenFoldBlocks.size,
      },
      hardwarePrefix: {
        prefixLock,
        mx130Audit,
        windowsLruPlan,
      },
      funnel: {
        lastRun: state.lastFunnelRun,
      },
      forensicGate: {
        recentDecisions: state.forensicLog.slice(0, 20),
      },
    };
  }

  app.get('/api/frontier/overview', (_req: Request, res: Response) => {
    try {
      res.json(buildOverviewPayload());
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/frontier/firewall/scan-tools', (req: Request, res: Response) => {
    try {
      const serverId = String(req.body?.serverId ?? 'candidate-mcp').trim() || 'candidate-mcp';
      const tools = Array.isArray(req.body?.tools) ? (req.body.tools as McpToolDefinitionLike[]) : [];
      const serverInstructions = typeof req.body?.serverInstructions === 'string' ? req.body.serverInstructions : '';
      const mode = String(req.body?.mode ?? 'scan_and_verify');

      if (tools.length === 0) {
        res.status(400).json({ error: 'At least one MCP tool definition is required to scan.' });
        return;
      }

      const scan = scanMcpToolMetadataPoisoning(tools, serverInstructions);
      const state = loadState();
      state.lastToolScan = scan;

      let rugPullCheck: SchemaPinVerification | null = null;
      const existingPin = state.schemaPins.find((p) => p.serverId === serverId);

      if (mode === 'pin' && scan.status === 'CLEAN') {
        const pin = computeToolSchemaPin(serverId, tools);
        state.schemaPins = [pin, ...state.schemaPins.filter((p) => p.serverId !== serverId)].slice(0, 30);
        rugPullCheck = verifySchemaPinDrift(pin, tools);
      } else if (existingPin) {
        rugPullCheck = verifySchemaPinDrift(existingPin, tools);
      } else if (scan.status === 'CLEAN') {
        const pin = computeToolSchemaPin(serverId, tools);
        state.schemaPins = [pin, ...state.schemaPins].slice(0, 30);
        rugPullCheck = verifySchemaPinDrift(pin, tools);
      }

      state.lastRugPullCheck = rugPullCheck;
      state.updatedAt = scan.scannedAt;
      writeJsonAtomic(statePath, state);

      res.json({ scan, rugPullCheck, overview: buildOverviewPayload() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/frontier/firewall/check-packages', async (req: Request, res: Response) => {
    try {
      const rawPackages = Array.isArray(req.body?.packages) ? req.body.packages : [];
      const packages: Array<{ name: string; registry: PackageRegistryKind }> = rawPackages
        .map((p: unknown) => {
          if (typeof p === 'string') return { name: p, registry: 'npm' as const };
          if (p && typeof p === 'object') {
            const o = p as Record<string, unknown>;
            return {
              name: String(o.name ?? ''),
              registry: o.registry === 'pypi' ? ('pypi' as const) : ('npm' as const),
            };
          }
          return null;
        })
        .filter((x: { name: string; registry: PackageRegistryKind } | null): x is { name: string; registry: PackageRegistryKind } => Boolean(x && x.name.trim()));

      if (packages.length === 0) {
        res.status(400).json({ error: 'Provide at least one package name to verify.' });
        return;
      }

      const onlineLookup = req.body?.onlineLookup !== false;
      const audits = await auditPackageHallucination(packages.slice(0, 12), { onlineLookup });

      const state = loadState();
      state.packageAudits = [...audits, ...state.packageAudits].slice(0, 30);
      state.updatedAt = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
      writeJsonAtomic(statePath, state);

      res.json({ audits, overview: buildOverviewPayload() });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/frontier/memory/record', (req: Request, res: Response) => {
    try {
      const sessionId = String(req.body?.sessionId ?? `session-${Date.now()}`).trim();
      const outcome = req.body?.outcome === 'failure' ? 'failure' : 'success';
      const toolSequence = Array.isArray(req.body?.toolSequence)
        ? (req.body.toolSequence as unknown[]).map((t) => String(t)).filter(Boolean)
        : [];
      const rawTranscript = String(req.body?.rawTranscript ?? '').trim();
      const rootCauseSignature =
        typeof req.body?.rootCauseSignature === 'string' && req.body.rootCauseSignature.trim()
          ? req.body.rootCauseSignature.trim()
          : null;
      const repeatCount = Math.max(1, Math.min(3, Number(req.body?.repeatCount) || 1));

      const state = loadState();
      let expState = state.experience;
      let lastOutcome: ReturnType<typeof recordEpisodicExperience> | null = null;

      for (let i = 0; i < repeatCount; i += 1) {
        lastOutcome = recordEpisodicExperience(expState, {
          sessionId: repeatCount > 1 ? `${sessionId}-${i + 1}` : sessionId,
          outcome,
          toolSequence,
          rawTranscript,
          rootCauseSignature,
        });
        expState = lastOutcome.state;
        if (!lastOutcome.ok) break;
      }

      state.experience = expState;
      state.updatedAt = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
      writeJsonAtomic(statePath, state);

      if (!lastOutcome || !lastOutcome.ok) {
        res.status(400).json({
          error: lastOutcome?.error || 'Failed to record episodic trace.',
          overview: buildOverviewPayload(),
        });
        return;
      }

      res.json({
        trace: lastOutcome.trace,
        promotedSkill: lastOutcome.promotedSkill,
        promotedRule: lastOutcome.promotedRule,
        chainVerification: verifyExperienceMemoryChain(state.experience),
        overview: buildOverviewPayload(),
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/frontier/tokenfold/compress', (req: Request, res: Response) => {
    try {
      const rawText = String(req.body?.content ?? '');
      if (!rawText.trim()) {
        res.status(400).json({ error: 'Content is required for Sub-4 KB Token Folding.' });
        return;
      }
      if (req.body?.resetBlockCache === true) {
        seenFoldBlocks.clear();
      }
      const folded = foldSub4KbOutput(rawText, { seenBlockHashes: seenFoldBlocks });
      const state = loadState();
      state.lastTokenFold = folded;
      state.updatedAt = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
      writeJsonAtomic(statePath, state);

      res.json({ folded, overview: buildOverviewPayload() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/frontier/hardware/evaluate-mx130', (req: Request, res: Response) => {
    try {
      const audit = evaluateMx130InferenceProfile({
        systemRamGb: Number(req.body?.systemRamGb ?? 8),
        vramGb: Number(req.body?.vramGb ?? 2),
        separateDraftModelEnabled: Boolean(req.body?.separateDraftModelEnabled),
        kvCacheQuantization:
          req.body?.kvCacheQuantization === 'f16' || req.body?.kvCacheQuantization === 'q4_0'
            ? req.body.kvCacheQuantization
            : 'q8_0',
        contextLength: Number(req.body?.contextLength ?? 8192),
        metaToolSchemasSorted: req.body?.metaToolSchemasSorted !== false,
      });
      res.json({ audit });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/frontier/funnel/run', (_req: Request, res: Response) => {
    try {
      const tree = readJsonSafe<TreeFile | null>(treePath, null);
      const candidates = buildFunnelCandidatesFromTree(tree);
      const funnel = runSuccessiveHalvingFunnel(candidates);

      const state = loadState();
      state.lastFunnelRun = funnel;
      state.updatedAt = funnel.generatedAt;
      writeJsonAtomic(statePath, state);

      res.json({ funnel, overview: buildOverviewPayload() });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/frontier/blast-radius/evaluate', (req: Request, res: Response) => {
    try {
      const actorTool = String(req.body?.actorTool ?? 'staged-mcp-tool').trim();
      const actionKind = (
        ['file_read', 'file_write', 'shell_exec', 'network_egress', 'mcp_config_mutate'].includes(
          String(req.body?.actionKind),
        )
          ? req.body.actionKind
          : 'file_write'
      ) as 'file_read' | 'file_write' | 'shell_exec' | 'network_egress' | 'mcp_config_mutate';
      const target = String(req.body?.target ?? '').trim();
      if (!target) {
        res.status(400).json({ error: 'Target path, URL, or command is required for blast-radius evaluation.' });
        return;
      }

      const decision = evaluatePreActionBlastRadius({
        actorTool,
        actionKind,
        target,
        workspaceRoot: deps.rootDir,
        tokenAudience: typeof req.body?.tokenAudience === 'string' ? req.body.tokenAudience : undefined,
        expectedResourceUri:
          typeof req.body?.expectedResourceUri === 'string' ? req.body.expectedResourceUri : undefined,
        parentActionId: typeof req.body?.parentActionId === 'string' ? req.body.parentActionId : null,
      });

      const state = loadState();
      state.forensicLog = [decision, ...state.forensicLog].slice(0, 40);
      state.updatedAt = decision.timestamp;
      writeJsonAtomic(statePath, state);

      res.json({ decision, overview: buildOverviewPayload() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });
}
