import type { Express, Request, Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import {
  ALLOWED_A2A_RPC_METHODS,
  buildSproutA2aAgentCard,
  composeWasiWitPipeline,
  createA2aDelegationTask,
  createSeedAegisCollectiveState,
  ingestBiTemporalFact,
  mintInTotoProvenanceEnvelope,
  queryBiTemporalGraph,
  routeTestTimeCompute,
  verifyInTotoProvenanceEnvelope,
  type AegisCollectiveState,
  type InTotoProvenanceEnvelope,
  type SlsaVerificationTier,
} from '../lib/aegisCollectiveEngine.ts';
import {
  generateCapabilityAtlasBundle,
  type FederatedMcpCardLike,
} from '../lib/capabilityAtlasGenerator.ts';
import type { MapElitesCell, OmniMeshState } from '../lib/omniMeshEngine.ts';

export interface AegisCollectiveRouteContext {
  rootDir: string;
  discoveryDir: string;
}

const VALID_SLSA_TIERS: ReadonlySet<string> = new Set([
  'TEST_GATED',
  'PROPERTY_CHECKED',
  'PROOF_CERTIFIED',
]);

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

function safeBaseUrlFromReq(req: Request): string {
  const proto = req.protocol === 'https' ? 'https' : 'http';
  const rawHost = String(req.get('host') || '127.0.0.1:3000').trim();
  const safeHost = /^[a-zA-Z0-9._:-]+$/.test(rawHost) ? rawHost : '127.0.0.1:3000';
  return `${proto}://${safeHost}`;
}

export function registerAegisCollectiveRoutes(app: Express, ctx: AegisCollectiveRouteContext): void {
  const aegisPath = resolveConfinedPath(ctx.discoveryDir, 'aegis_collective_state.json');

  function loadState(): AegisCollectiveState {
    const existing = readJsonSafe<AegisCollectiveState>(aegisPath);
    if (
      existing &&
      existing.schema_version === 1 &&
      Array.isArray(existing.temporalEdges) &&
      Array.isArray(existing.provenanceEnvelopes) &&
      Array.isArray(existing.wasiComponents)
    ) {
      return existing;
    }
    const seeded = createSeedAegisCollectiveState();
    writeJsonSafe(aegisPath, seeded);
    return seeded;
  }

  function saveState(state: AegisCollectiveState): void {
    state.updatedAt = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
    writeJsonSafe(aegisPath, state);
  }

  function buildOverview(req: Request, state: AegisCollectiveState) {
    return {
      ok: true,
      generatedAt: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
      agentCard: buildSproutA2aAgentCard(safeBaseUrlFromReq(req)),
      state,
    };
  }

  // ==========================================================================
  // OPEN AGENT-TO-AGENT (A2A) PROTOCOL ENDPOINTS
  // ==========================================================================

  app.get('/.well-known/agent.json', (req: Request, res: Response) => {
    try {
      const card = buildSproutA2aAgentCard(safeBaseUrlFromReq(req));
      res.setHeader('Cache-Control', 'public, max-age=60');
      res.json(card);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to build A2A Agent Card.' });
    }
  });

  app.post('/a2a/rpc', (req: Request, res: Response) => {
    const body = (req.body ?? {}) as {
      jsonrpc?: unknown;
      id?: string | number | null;
      method?: unknown;
      params?: Record<string, unknown>;
    };
    const rpcId = typeof body.id === 'string' || typeof body.id === 'number' ? body.id : null;

    if (body.jsonrpc !== '2.0' || typeof body.method !== 'string') {
      res.status(400).json({
        jsonrpc: '2.0',
        id: rpcId,
        error: { code: -32600, message: 'Invalid JSON-RPC 2.0 request envelope.' },
      });
      return;
    }

    if (!ALLOWED_A2A_RPC_METHODS.has(body.method)) {
      res.status(400).json({
        jsonrpc: '2.0',
        id: rpcId,
        error: {
          code: -32601,
          message: `Method '${body.method}' is not in Sprout-OS A2A allowlist (${Array.from(ALLOWED_A2A_RPC_METHODS).join(', ')}).`,
        },
      });
      return;
    }

    try {
      const state = loadState();
      const params = (body.params && typeof body.params === 'object' ? body.params : {}) as Record<string, unknown>;

      if (body.method === 'agent/authenticatedExtendedCard') {
        res.json({
          jsonrpc: '2.0',
          id: rpcId,
          result: buildSproutA2aAgentCard(safeBaseUrlFromReq(req)),
        });
        return;
      }

      if (body.method === 'tasks/get') {
        const taskId = typeof params.id === 'string' ? params.id : '';
        const found = state.a2aTasks.find((t) => t.taskId === taskId);
        if (!found) {
          res.status(404).json({
            jsonrpc: '2.0',
            id: rpcId,
            error: { code: -32001, message: `A2A task '${taskId}' not found.` },
          });
          return;
        }
        res.json({ jsonrpc: '2.0', id: rpcId, result: found });
        return;
      }

      if (body.method === 'tasks/cancel') {
        const taskId = typeof params.id === 'string' ? params.id : '';
        const found = state.a2aTasks.find((t) => t.taskId === taskId);
        if (!found) {
          res.status(404).json({
            jsonrpc: '2.0',
            id: rpcId,
            error: { code: -32001, message: `A2A task '${taskId}' not found.` },
          });
          return;
        }
        found.status = 'canceled';
        found.updatedAt = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
        saveState(state);
        res.json({ jsonrpc: '2.0', id: rpcId, result: found });
        return;
      }

      // tasks/send — Inbound peer delegation into Sprout-OS 8.0
      const messageText =
        typeof params.prompt === 'string'
          ? params.prompt
          : typeof (params.message as { parts?: Array<{ text?: string }> } | undefined)?.parts?.[0]?.text === 'string'
            ? String((params.message as { parts: Array<{ text?: string }> }).parts[0].text)
            : '';
      const peerAgentName =
        typeof params.peerAgentName === 'string' && params.peerAgentName.trim()
          ? params.peerAgentName.trim()
          : 'external-a2a-client';
      const skillId =
        typeof params.skillId === 'string' && params.skillId.trim()
          ? params.skillId.trim()
          : 'temporal_capability_research';

      const created = createA2aDelegationTask(state.a2aTasks, {
        direction: 'inbound_peer_to_sprout',
        peerAgentName,
        peerEndpointUrl: 'https://inbound.a2a.client/rpc',
        skillId,
        promptSummary: messageText || 'Query current bi-temporal capability truth via A2A tasks/send.',
      });
      state.a2aTasks = created.tasks;
      saveState(state);

      res.json({
        jsonrpc: '2.0',
        id: rpcId,
        result: {
          id: created.task.taskId,
          status: { state: created.task.status, timestamp: created.task.updatedAt },
          task: created.task,
          artifacts: [
            {
              name: 'sprout-a2a-receipt.json',
              sha256: created.task.artifactReceiptSha256,
            },
          ],
        },
      });
    } catch (err) {
      res.status(400).json({
        jsonrpc: '2.0',
        id: rpcId,
        error: { code: -32602, message: err instanceof Error ? err.message : 'A2A RPC execution failed.' },
      });
    }
  });

  // ==========================================================================
  // SPROUT-OS 8.0 AEGIS MISSION CONTROL API ROUTES
  // ==========================================================================

  app.get('/api/aegis/overview', (req: Request, res: Response) => {
    try {
      const state = loadState();
      res.json(buildOverview(req, state));
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load Sprout-OS 8.0 Aegis state.' });
    }
  });

  app.post('/api/aegis/temporal/ingest', (req: Request, res: Response) => {
    try {
      const state = loadState();
      const body = (req.body ?? {}) as {
        subject?: string;
        predicate?: string;
        objectValue?: string;
        sourceRef?: string;
        eventTime?: string;
        confidence?: number;
      };
      const result = ingestBiTemporalFact(state.temporalEdges, {
        subject: String(body.subject ?? ''),
        predicate: String(body.predicate ?? ''),
        objectValue: String(body.objectValue ?? ''),
        sourceRef: typeof body.sourceRef === 'string' ? body.sourceRef : 'aegis_mission_control',
        eventTime: typeof body.eventTime === 'string' && body.eventTime.trim() ? body.eventTime.trim() : undefined,
        confidence: typeof body.confidence === 'number' ? body.confidence : 0.96,
      });
      state.temporalEdges = result.edges;
      state.lastTemporalQuery = queryBiTemporalGraph(state.temporalEdges, {
        query: `${result.insertedEdge.subject} ${result.insertedEdge.predicate}`,
        includeHistorical: false,
      });
      saveState(state);
      res.json({
        ok: true,
        ingest: result,
        overview: buildOverview(req, state),
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Bi-temporal ingestion failed.' });
    }
  });

  app.post('/api/aegis/temporal/query', (req: Request, res: Response) => {
    try {
      const state = loadState();
      const body = (req.body ?? {}) as {
        query?: string;
        asOfEventTime?: string | null;
        includeHistorical?: boolean;
        limit?: number;
      };
      const result = queryBiTemporalGraph(state.temporalEdges, {
        query: String(body.query ?? ''),
        asOfEventTime: typeof body.asOfEventTime === 'string' && body.asOfEventTime.trim() ? body.asOfEventTime.trim() : null,
        includeHistorical: Boolean(body.includeHistorical),
        limit: typeof body.limit === 'number' ? body.limit : 10,
      });
      state.lastTemporalQuery = result;
      saveState(state);
      res.json({
        ok: true,
        result,
        overview: buildOverview(req, state),
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Bi-temporal query failed.' });
    }
  });

  app.post('/api/aegis/provenance/mint', (req: Request, res: Response) => {
    try {
      const state = loadState();
      const body = (req.body ?? {}) as {
        skillName?: string;
        artifactContent?: string;
        sourceRepo?: string;
        verificationTier?: string;
        testsPassed?: number;
        testsTotal?: number;
        maxRamMbMeasured?: number;
      };
      const tier: SlsaVerificationTier = VALID_SLSA_TIERS.has(String(body.verificationTier))
        ? (body.verificationTier as SlsaVerificationTier)
        : 'PROOF_CERTIFIED';
      const skillName =
        typeof body.skillName === 'string' && body.skillName.trim()
          ? body.skillName.trim()
          : `aegis-verified-skill-${state.provenanceEnvelopes.length + 1}`;
      const envelope = mintInTotoProvenanceEnvelope({
        skillName,
        artifactContent:
          typeof body.artifactContent === 'string' && body.artifactContent.trim()
            ? body.artifactContent
            : `export const SKILL = "${skillName}"; // zero-trust SLSA v1 attested`,
        sourceRepo:
          typeof body.sourceRepo === 'string' && body.sourceRepo.trim()
            ? body.sourceRepo.trim()
            : 'shaveeshjeshururun18-coder/sprout-os',
        verificationTier: tier,
        testsPassed: typeof body.testsPassed === 'number' ? body.testsPassed : 32,
        testsTotal: typeof body.testsTotal === 'number' ? body.testsTotal : 32,
        maxRamMbMeasured: typeof body.maxRamMbMeasured === 'number' ? body.maxRamMbMeasured : 24,
      });
      const report = verifyInTotoProvenanceEnvelope(envelope);
      state.provenanceEnvelopes = [envelope, ...state.provenanceEnvelopes].slice(0, 20);
      state.lastProvenanceCheck = report;
      saveState(state);
      res.json({
        ok: true,
        envelope,
        report,
        overview: buildOverview(req, state),
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'SLSA provenance minting failed.' });
    }
  });

  app.post('/api/aegis/provenance/verify', (req: Request, res: Response) => {
    try {
      const state = loadState();
      const body = (req.body ?? {}) as {
        envelopeId?: string;
        simulateTamper?: boolean;
        maxAllowedRamMb?: number;
      };
      const target =
        (typeof body.envelopeId === 'string' && body.envelopeId.trim()
          ? state.provenanceEnvelopes.find((e) => e.envelopeId === body.envelopeId)
          : state.provenanceEnvelopes[0]) ?? state.provenanceEnvelopes[0];
      if (!target) {
        res.status(404).json({ error: 'No in-toto / SLSA provenance envelopes found.' });
        return;
      }

      // Clone target before optional tamper simulation so persisted signed envelope remains intact
      const candidate: InTotoProvenanceEnvelope = JSON.parse(JSON.stringify(target)) as InTotoProvenanceEnvelope;
      if (body.simulateTamper) {
        candidate.predicate.runDetails.metadata.testsPassed = 0;
        candidate.predicate.runDetails.metadata.maxRamMbMeasured = 999;
      }

      const report = verifyInTotoProvenanceEnvelope(candidate, {
        maxAllowedRamMb: typeof body.maxAllowedRamMb === 'number' ? body.maxAllowedRamMb : 250,
      });
      state.lastProvenanceCheck = report;
      saveState(state);
      res.json({
        ok: true,
        simulatedTamper: Boolean(body.simulateTamper),
        report,
        overview: buildOverview(req, state),
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'SLSA provenance verification failed.' });
    }
  });

  app.post('/api/aegis/a2a/delegate', (req: Request, res: Response) => {
    try {
      const state = loadState();
      const body = (req.body ?? {}) as {
        direction?: 'inbound_peer_to_sprout' | 'outbound_sprout_to_peer';
        peerAgentName?: string;
        peerEndpointUrl?: string;
        skillId?: string;
        promptSummary?: string;
        localFreeRamGb?: number;
      };
      const direction =
        body.direction === 'inbound_peer_to_sprout' ? 'inbound_peer_to_sprout' : 'outbound_sprout_to_peer';
      const created = createA2aDelegationTask(state.a2aTasks, {
        direction,
        peerAgentName: String(body.peerAgentName || 'remote-prover.a2a'),
        peerEndpointUrl: String(body.peerEndpointUrl || 'https://prover.sprout-mesh.example/a2a/rpc'),
        skillId: String(body.skillId || 'formal_equivalence_verify'),
        promptSummary: String(body.promptSummary || ''),
        localFreeRamGb: typeof body.localFreeRamGb === 'number' ? body.localFreeRamGb : 1.15,
      });
      state.a2aTasks = created.tasks;
      saveState(state);
      res.json({
        ok: true,
        task: created.task,
        overview: buildOverview(req, state),
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'A2A peer delegation blocked.' });
    }
  });

  app.post('/api/aegis/compute/route', (req: Request, res: Response) => {
    try {
      const state = loadState();
      const body = (req.body ?? {}) as {
        query?: string;
        uncertaintyScore?: number;
        touchedSystemsCount?: number;
        cachedSkillAvailable?: boolean;
      };
      const decision = routeTestTimeCompute({
        query: String(body.query ?? ''),
        uncertaintyScore: typeof body.uncertaintyScore === 'number' ? body.uncertaintyScore : undefined,
        touchedSystemsCount: typeof body.touchedSystemsCount === 'number' ? body.touchedSystemsCount : undefined,
        cachedSkillAvailable: Boolean(body.cachedSkillAvailable),
      });
      state.testTimeDecisions = [decision, ...state.testTimeDecisions].slice(0, 16);
      saveState(state);
      res.json({
        ok: true,
        decision,
        overview: buildOverview(req, state),
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Test-Time Compute routing failed.' });
    }
  });

  app.post('/api/aegis/wasi/compose', (req: Request, res: Response) => {
    try {
      const state = loadState();
      const body = (req.body ?? {}) as { componentIds?: string[] };
      const ids =
        Array.isArray(body.componentIds) && body.componentIds.length >= 2
          ? body.componentIds.map((x) => String(x))
          : ['wit-sanitize', 'wit-temporal-index', 'wit-slsa-attest'];
      const result = composeWasiWitPipeline(state.wasiComponents, ids);
      state.lastWasiComposition = result;
      saveState(state);
      res.json({
        ok: true,
        result,
        overview: buildOverview(req, state),
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'WASI WIT pipeline composition failed.' });
    }
  });

  // ==========================================================================
  // LIVE STATIC CAPABILITY ATLAS PREVIEW ($0 GITHUB PAGES OUTPUT)
  // ==========================================================================

  function buildLiveAtlas(req: Request) {
    const aegisState = loadState();
    const treePath = resolveConfinedPath(ctx.discoveryDir, 'tree.json');
    const omniPath = resolveConfinedPath(ctx.discoveryDir, 'omni_mesh_state.json');
    const mcpCardPath = resolveConfinedPath(ctx.discoveryDir, 'federated_mcp_card.json');

    const treeDoc = readJsonSafe<{ nodes?: unknown[]; total_nodes?: number }>(treePath);
    const treeNodeCount =
      typeof treeDoc?.total_nodes === 'number'
        ? treeDoc.total_nodes
        : Array.isArray(treeDoc?.nodes)
          ? treeDoc.nodes.length
          : 0;

    const omniDoc = readJsonSafe<OmniMeshState>(omniPath);
    const mapElites: MapElitesCell[] = Array.isArray(omniDoc?.mapElitesGrid?.elites)
      ? omniDoc.mapElitesGrid.elites
      : [];

    const baseUrl = safeBaseUrlFromReq(req);
    const mcpCard = readJsonSafe<FederatedMcpCardLike>(mcpCardPath) ?? {
      schema_version: '2026-07-28',
      name: 'sprout-os-omni-mesh',
      description: 'Universal Meta-Intelligence Mesh & Verified Capability Registry (8 GB RAM safe)',
      endpoint: `${baseUrl}/mcp`,
      wellKnownPath: '/.well-known/mcp-server-card.json',
      transport: 'stdio+streamable-http',
      eliteCount: mapElites.length,
    };

    return generateCapabilityAtlasBundle({
      baseUrl,
      treeNodeCount,
      mapElites,
      aegisState,
      mcpCard,
    });
  }

  app.get('/atlas', (req: Request, res: Response) => {
    try {
      const bundle = buildLiveAtlas(req);
      const htmlFile = bundle.files.find((f) => f.relativePath === 'index.html');
      res.setHeader(
        'Content-Security-Policy',
        "default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; base-uri 'none'; form-action 'none'",
      );
      res.type('text/html; charset=utf-8').send(htmlFile?.content ?? '');
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to render Capability Atlas.' });
    }
  });

  app.get(['/atlas/atlas-manifest.json', '/atlas-manifest.json'], (req: Request, res: Response) => {
    try {
      const bundle = buildLiveAtlas(req);
      res.json(bundle.manifest);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to build Atlas manifest.' });
    }
  });

  app.get('/api/aegis/atlas/manifest', (req: Request, res: Response) => {
    try {
      const bundle = buildLiveAtlas(req);
      res.json({
        ok: true,
        previewUrl: '/atlas',
        manifest: bundle.manifest,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to build Atlas manifest.' });
    }
  });
}
