import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Express, Request, Response } from 'express';
import {
  buildInitialBoomQueue,
  type AutopilotState,
  type AutopilotTickLog,
} from '../lib/autopilot.ts';
import {
  detectTechnologyEvolutions,
  generateAutonomousUpgradeProposals,
  type AutonomousUpgradeProposal,
  type UpgradeProposalsStore,
} from '../lib/evolutionEngine.ts';
import { computeCapabilityCoverageMap } from '../lib/governance.ts';
import {
  appendEvolutionHistoryRecord,
  buildAutonomyPolicyForHandsFree,
  buildEmptyEvolutionHistoryStore,
  buildEvolutionHistoryTimeline,
  buildGovernanceRulesForHandsFree,
  buildMegaOmniSweepCoverage,
  type EvolutionHistoryEvent,
  type EvolutionHistoryStore,
} from '../lib/evolutionHistory.ts';
import {
  buildDefaultSafeHandsFreeConfig,
  detectProposalHardLocks,
  evaluateSafeHandsFreeEligibility,
  normalizeSafeHandsFreeConfig,
  verifyPostApplyHealth,
  type SafeHandsFreeConfig,
  type SafeHandsFreeEligibilityDecision,
} from '../lib/safeHandsFree.ts';
import { HIDDEN_GEM_SEARCH_PACKS } from '../lib/hiddenGemHunter.ts';
import {
  buildSeededKnowledgeVault,
  type KnowledgeVaultStore,
} from '../lib/historicalVault.ts';
import {
  INTEGRATION_BLUEPRINT_REGISTRY,
  buildEmptyExperimentMemory,
  buildIntegrationFactoryBundle,
  buildMarkItDownCliPlan,
  hasPriorFailedExperiment,
  recordExperimentOutcome,
  runBoundedSpecialistReview,
  type ExperimentMemoryStore,
} from '../lib/integrationFactory.ts';
import { DECLARED_TOOL_TIERS } from '../lib/runtimePolicyEngine.ts';
import { buildArchitectureManifest } from '../lib/selfInspection.ts';
import {
  evaluateLicenseGate,
  generateCycloneDxSbom,
  scanArtifactsForSecrets,
} from '../lib/supplyChainGate.ts';
import type { CatalogueFile, GraftReceipt, TreeFile, WorkspaceRuntimeState } from '../lib/types.ts';
import {
  SproutOtelTracer,
  runMcpConformanceSuite,
  runVerificationEvalSuite,
} from '../lib/verificationLab.ts';
import {
  buildDefaultYoutubeChannelsStore,
  type YoutubeChannelsStore,
} from '../lib/youtubeChannels.ts';

export interface BlueprintRouterDeps {
  rootDir: string;
  discoveryDir: string;
}

function loadExperimentMemory(filePath: string): ExperimentMemoryStore {
  try {
    if (fs.existsSync(filePath)) {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8')) as Partial<ExperimentMemoryStore>;
      if (Array.isArray(parsed.experiments)) {
        return {
          schema_version: 1,
          updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
          experiments: parsed.experiments,
        };
      }
    }
  } catch {
    // Fall back to clean empty store on corrupted JSON
  }
  return buildEmptyExperimentMemory();
}

function saveJsonAtomic(filePath: string, payload: unknown): void {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const tmp = `${filePath}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  fs.renameSync(tmp, filePath);
}

function readJsonOrNull<T>(filePath: string): T | null {
  try {
    if (!fs.existsSync(filePath)) return null;
    return JSON.parse(fs.readFileSync(filePath, 'utf8')) as T;
  } catch {
    return null;
  }
}

function saveExperimentMemory(filePath: string, store: ExperimentMemoryStore): void {
  saveJsonAtomic(filePath, store);
}

function loadEvolutionHistoryStore(filePath: string): EvolutionHistoryStore {
  const parsed = readJsonOrNull<Partial<EvolutionHistoryStore>>(filePath);
  if (parsed && Array.isArray(parsed.records)) {
    return {
      schema_version: 1,
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
      records: parsed.records,
    };
  }
  return buildEmptyEvolutionHistoryStore();
}

function listPersistedReceipts(receiptsDir: string): GraftReceipt[] {
  try {
    if (!fs.existsSync(receiptsDir)) return [];
    const files = fs.readdirSync(receiptsDir).filter((f) => f.endsWith('.json'));
    const out: GraftReceipt[] = [];
    for (const file of files) {
      const parsed = readJsonOrNull<GraftReceipt>(path.join(receiptsDir, file));
      if (parsed && parsed.receipt_id) out.push(parsed);
    }
    return out;
  } catch {
    return [];
  }
}

/**
 * Modular domain router for Sprout-OS Master Evolution & GitHub Integration Blueprint
 * (first domain extraction from server.ts per audit §7).
 */
export function registerBlueprintRoutes(app: Express, deps: BlueprintRouterDeps): void {
  const tracer = new SproutOtelTracer({ enabled: false, maxSpans: 150 });
  const experimentMemoryPath = path.resolve(deps.discoveryDir, 'experiment_memory.json');

  app.get('/api/blueprint/overview', (_req: Request, res: Response) => {
    const t0 = Date.now();
    try {
      const manifest = buildArchitectureManifest(deps.rootDir);
      const sbom = generateCycloneDxSbom({ rootDir: deps.rootDir });
      const experiments = loadExperimentMemory(experimentMemoryPath);

      tracer.recordSpan({
        name: 'blueprint.overview',
        kind: 'SERVER',
        durationMs: Date.now() - t0,
        attributes: {
          modules: manifest.totals.modules,
          routes: manifest.totals.apiRoutes,
          sbomComponents: sbom.components.length,
        },
      });

      res.json({
        generatedAt: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
        manifest,
        registry: INTEGRATION_BLUEPRINT_REGISTRY,
        sbomSummary: {
          bomFormat: sbom.bomFormat,
          specVersion: sbom.specVersion,
          componentCount: sbom.components.length,
          manifestSha256: sbom.manifestSha256,
          timestamp: sbom.metadata.timestamp,
        },
        otel: tracer.getSnapshot(),
        experiments,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.get('/api/blueprint/sbom', (_req: Request, res: Response) => {
    try {
      const sbom = generateCycloneDxSbom({ rootDir: deps.rootDir });
      res.json(sbom);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/blueprint/verify', (_req: Request, res: Response) => {
    const t0 = Date.now();
    try {
      const evalReport = runVerificationEvalSuite();
      const mcpConformance = runMcpConformanceSuite({
        declaredTools: Object.keys(DECLARED_TOOL_TIERS),
      });
      const secretScan = scanArtifactsForSecrets([
        { name: 'eval_report', content: JSON.stringify(evalReport) },
        { name: 'mcp_conformance', content: JSON.stringify(mcpConformance) },
      ]);

      tracer.recordSpan({
        name: 'blueprint.verification_lab',
        kind: 'INTERNAL',
        durationMs: Date.now() - t0,
        status: evalReport.gateVerdict === 'PASS' && mcpConformance.gateVerdict === 'PASS' ? 'OK' : 'ERROR',
        attributes: {
          evalPassed: evalReport.passedCount,
          evalTotal: evalReport.totalFixtures,
          mcpPassed: mcpConformance.passedCount,
          secretScanClean: secretScan.clean,
        },
      });

      res.json({
        evalReport,
        mcpConformance,
        secretScan,
        otel: tracer.getSnapshot(),
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/blueprint/otel/toggle', (req: Request, res: Response) => {
    try {
      const enabled = Boolean(req.body?.enabled);
      const emitRedactionProbe = Boolean(req.body?.emitRedactionProbe);
      tracer.setEnabled(enabled);

      if (enabled && emitRedactionProbe) {
        tracer.recordSpan({
          name: 'otel.redaction.verification_probe',
          kind: 'INTERNAL',
          durationMs: 2,
          attributes: {
            route: '/api/blueprint/otel/toggle',
            api_key: 'synthetic-redaction-check-key',
            prompt: 'synthetic prompt payload that must be redacted',
            safe_metric: 'ok',
          },
        });
      }

      res.json({ otel: tracer.getSnapshot() });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/blueprint/factory/plan', (req: Request, res: Response) => {
    const t0 = Date.now();
    try {
      const repoId = String(req.body?.repoId || req.body?.repo || '01').trim();
      const bundle = buildIntegrationFactoryBundle(repoId, { rootDir: deps.rootDir });
      let cliPreview: ReturnType<typeof buildMarkItDownCliPlan> | null = null;
      if (bundle.repo === 'microsoft/markitdown') {
        cliPreview = buildMarkItDownCliPlan({
          workspaceRoot: deps.rootDir,
          relativeInputPath: 'README.md',
        });
      }

      tracer.recordSpan({
        name: 'blueprint.integration_factory.plan',
        kind: 'INTERNAL',
        durationMs: Date.now() - t0,
        attributes: {
          repo: bundle.repo,
          licenseVerdict: bundle.licenseGate.verdict,
          featureFlag: bundle.featureFlag.name,
        },
      });

      res.json({ bundle, cliPreview, otel: tracer.getSnapshot() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/blueprint/specialist-review', (req: Request, res: Response) => {
    const t0 = Date.now();
    try {
      const repoId = String(req.body?.repoId || req.body?.repo || '01').trim();
      const benchmarkBeatsBaseline = Boolean(req.body?.benchmarkBeatsBaseline);
      const windowsCompatible =
        req.body?.windowsCompatible === true
          ? true
          : req.body?.windowsCompatible === false
            ? false
            : 'unknown';
      const measuredRamMb =
        typeof req.body?.measuredRamMb === 'number' && Number.isFinite(req.body.measuredRamMb)
          ? req.body.measuredRamMb
          : null;
      const persistMemory = req.body?.persistMemory !== false;

      const store = loadExperimentMemory(experimentMemoryPath);
      const run = runBoundedSpecialistReview({
        repoIdOrSlug: repoId,
        benchmarkBeatsBaseline,
        windowsCompatible,
        measuredRamMb,
      });

      const priorFailure = hasPriorFailedExperiment(store, run.candidateRepo);

      let nextStore = store;
      if (persistMemory) {
        nextStore = recordExperimentOutcome(store, {
          candidateRepo: run.candidateRepo,
          hypothesis: `Evaluate ${run.candidateRepo} via 7-role bounded specialist workflow`,
          outcome:
            run.finalSupervisorDecision === 'PROPOSE_DRAFT_PR'
              ? 'adopted_draft_pr'
              : run.finalSupervisorDecision === 'HOLD_FOR_HUMAN_REVIEW'
                ? 'held_for_review'
                : 'rejected_noop',
          failureClass:
            run.finalSupervisorDecision === 'PROPOSE_DRAFT_PR'
              ? 'none'
              : run.admissionDecision === 'HARD_REJECT' || run.admissionDecision === 'HOLD_FOR_REVIEW'
                ? 'security_or_license_gate'
                : windowsCompatible === false
                  ? 'windows_incompatibility'
                  : 'no_baseline_improvement',
          environment: `${process.platform}-node-${process.version}`,
          measuredRamDeltaMb: measuredRamMb,
          measuredLatencyDeltaMs: null,
          lessons: run.roles[run.roles.length - 1]?.summary ?? 'Supervisor gate completed.',
          nextHypothesis:
            run.finalSupervisorDecision === 'NO_OP_REJECTED'
              ? 'Run empirical baseline-vs-candidate benchmark in isolated worktree before re-proposing.'
              : 'Request human review on isolated draft PR with SBOM and rollback receipt.',
        });
        saveExperimentMemory(experimentMemoryPath, nextStore);
      }

      tracer.recordSpan({
        name: 'blueprint.specialist_review',
        kind: 'INTERNAL',
        durationMs: Date.now() - t0,
        attributes: {
          repo: run.candidateRepo,
          supervisorDecision: run.finalSupervisorDecision,
          noOpApplied: run.noOpDisciplineApplied,
        },
      });

      res.json({
        run,
        priorFailure,
        experiments: nextStore,
        otel: tracer.getSnapshot(),
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/blueprint/license-check', (req: Request, res: Response) => {
    const spdx = typeof req.body?.spdx === 'string' ? req.body.spdx : '';
    const result = evaluateLicenseGate(spdx);
    res.json({ result });
  });

  // ── Unified Evolution History Timeline, Safe Hands-Free & Mega Omni-Sweep Routes ──
  const evolutionHistoryPath = path.resolve(deps.discoveryDir, 'evolution_history.json');
  const safeHandsFreePath = path.resolve(deps.discoveryDir, 'safe_hands_free.json');
  const autopilotStatePath = path.resolve(deps.discoveryDir, 'autopilot_state.json');
  const proposalsPath = path.resolve(deps.discoveryDir, 'upgrade_proposals.json');
  const knowledgeVaultPath = path.resolve(deps.discoveryDir, 'knowledge_vault.json');
  const youtubeChannelsPath = path.resolve(deps.discoveryDir, 'youtube_channels.json');
  const cataloguePath = path.resolve(deps.discoveryDir, 'catalogue.json');
  const treePath = path.resolve(deps.discoveryDir, 'tree.json');
  const runtimeStatePath = path.resolve(deps.discoveryDir, 'runtime_state.json');
  const receiptsDir = path.resolve(deps.discoveryDir, 'receipts');

  function loadSafeHandsFreeConfig(nowIso?: string): SafeHandsFreeConfig {
    const raw = readJsonOrNull<Partial<SafeHandsFreeConfig>>(safeHandsFreePath);
    if (!raw) {
      const defaults = buildDefaultSafeHandsFreeConfig(nowIso);
      saveJsonAtomic(safeHandsFreePath, defaults);
      return defaults;
    }
    return normalizeSafeHandsFreeConfig(raw, nowIso);
  }

  function loadCurrentProposals(nowIso: string): {
    proposals: AutonomousUpgradeProposal[];
    decisionsStore: UpgradeProposalsStore;
    catalogue: CatalogueFile | null;
  } {
    const proposalsRaw = readJsonOrNull<
      UpgradeProposalsStore | { proposals?: AutonomousUpgradeProposal[] } | AutonomousUpgradeProposal[]
    >(proposalsPath);
    const catalogue = readJsonOrNull<CatalogueFile>(cataloguePath);
    const decisionsStore: UpgradeProposalsStore =
      proposalsRaw && !Array.isArray(proposalsRaw) && 'decisions' in proposalsRaw && proposalsRaw.decisions && typeof proposalsRaw.decisions === 'object'
        ? (proposalsRaw as UpgradeProposalsStore)
        : { schema_version: 1, updatedAt: nowIso, decisions: {} };

    let proposals: AutonomousUpgradeProposal[] = [];
    if (Array.isArray(proposalsRaw)) {
      proposals = proposalsRaw;
    } else if (proposalsRaw && 'proposals' in proposalsRaw && Array.isArray(proposalsRaw.proposals)) {
      proposals = proposalsRaw.proposals;
    } else {
      const tree = readJsonOrNull<TreeFile>(treePath);
      if (tree && Array.isArray(tree.nodes) && catalogue && catalogue.projects) {
        const coverageMap = computeCapabilityCoverageMap(tree);
        const evolutions = detectTechnologyEvolutions(tree);
        proposals = generateAutonomousUpgradeProposals({
          tree,
          catalogue,
          coverageMap,
          evolutions,
          decisionsStore,
        });
      }
    }

    return { proposals, decisionsStore, catalogue };
  }

  function assembleEvolutionHistoryResponse() {
    const nowIso = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
    const safeHandsFree = loadSafeHandsFreeConfig(nowIso);
    const autopilot = readJsonOrNull<AutopilotState>(autopilotStatePath);
    const autopilotHistory: AutopilotTickLog[] = Array.isArray(autopilot?.history)
      ? autopilot.history
      : [];
    const receipts = listPersistedReceipts(receiptsDir);
    const { proposals, catalogue } = loadCurrentProposals(nowIso);
    const experiments = loadExperimentMemory(experimentMemoryPath).experiments;
    const vaultStore = readJsonOrNull<KnowledgeVaultStore>(knowledgeVaultPath);
    const vaultItems =
      vaultStore && Array.isArray(vaultStore.items) && vaultStore.items.length > 0
        ? vaultStore.items
        : buildSeededKnowledgeVault(nowIso).items;
    const customStore = loadEvolutionHistoryStore(evolutionHistoryPath);

    const freeRamGb = Number((os.freemem() / (1024 ** 3)).toFixed(2));
    const pendingProposals = proposals.filter((p) => p.status === 'pending');
    const decisions: SafeHandsFreeEligibilityDecision[] = pendingProposals.map((proposal) => {
      const entry = catalogue?.projects?.[proposal.targetCanonicalId];
      const locks = detectProposalHardLocks(entry, proposal);
      return evaluateSafeHandsFreeEligibility(proposal, safeHandsFree, {
        freeRamGb,
        ...locks,
        staticScanPassed: !locks.hasSecurityFindings,
        benchmarkPassed: false,
      });
    });

    const safeHandsFreePreview = {
      eligibleCount: decisions.filter((d) => d.eligible).length,
      heldCount: decisions.filter((d) => !d.eligible).length,
      hardLockedCount: decisions.filter((d) => d.blockedByHardLock).length,
      freeRamGb,
      decisions,
    };

    const events = buildEvolutionHistoryTimeline({
      autopilotHistory,
      receipts,
      proposals,
      experiments,
      vaultItems,
      customRecords: customStore.records,
      nowIso,
    });

    const totals = {
      totalEvents: events.length,
      autonomousCount: events.filter((e) => e.autonomyTier === 'autonomous_safe').length,
      awaitingHumanApprovalCount: events.filter((e) => e.autonomyTier === 'human_approval_required').length,
      humanApprovedCount: events.filter((e) => e.autonomyTier === 'human_approved').length,
      rolledBackCount: events.filter((e) => e.autonomyTier === 'rolled_back').length,
    };

    return {
      generatedAt: nowIso,
      policy: buildAutonomyPolicyForHandsFree(safeHandsFree),
      governanceRules: buildGovernanceRulesForHandsFree(safeHandsFree),
      safeHandsFree,
      safeHandsFreePreview,
      megaCoverage: buildMegaOmniSweepCoverage(),
      events,
      totals,
    };
  }

  app.get('/api/evolution/history', (_req: Request, res: Response) => {
    try {
      res.json(assembleEvolutionHistoryResponse());
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/evolution/safe-hands-free', (req: Request, res: Response) => {
    try {
      const nowIso = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
      const current = loadSafeHandsFreeConfig(nowIso);
      const patch = req.body && typeof req.body === 'object' ? (req.body as Partial<SafeHandsFreeConfig>) : {};
      const next = normalizeSafeHandsFreeConfig(
        {
          ...current,
          enabled: typeof patch.enabled === 'boolean' ? patch.enabled : current.enabled,
          maxRamDeltaMb: patch.maxRamDeltaMb !== undefined ? patch.maxRamDeltaMb : current.maxRamDeltaMb,
          autoApplyZeroRamSkillsAndMcps:
            typeof patch.autoApplyZeroRamSkillsAndMcps === 'boolean'
              ? patch.autoApplyZeroRamSkillsAndMcps
              : current.autoApplyZeroRamSkillsAndMcps,
          autoApplyBenchmarkPassedSwaps:
            typeof patch.autoApplyBenchmarkPassedSwaps === 'boolean'
              ? patch.autoApplyBenchmarkPassedSwaps
              : current.autoApplyBenchmarkPassedSwaps,
          updatedAt: nowIso,
        },
        nowIso,
      );
      saveJsonAtomic(safeHandsFreePath, next);

      const milestone: EvolutionHistoryEvent = {
        id: `safe-hands-free-config:${Date.now()}`,
        timestamp: nowIso,
        category: 'governance_milestone',
        autonomyTier: 'human_approved',
        title: next.enabled
          ? `Safe Hands-Free Mode Enabled (≤${next.maxRamDeltaMb} MB · Auto-Rollback Armed)`
          : 'Safe Hands-Free Mode Paused (Manual Approval Required)',
        summary: next.enabled
          ? `Verified permissive-license skills, free MCPs, and benchmark-passed swaps within ≤${next.maxRamDeltaMb} MB auto-apply with automatic post-apply health verification and rollback. Hard locks remain active for vault:// secrets, security policy edits, live host sync, PR merges, and high-risk repos.`
          : 'All upgrade proposals now require explicit manual human approval before applying.',
        source: 'Governance Policy',
        metrics: [
          `Mode: ${next.enabled ? 'SAFE_HANDS_FREE_ON' : 'MANUAL_ONLY'}`,
          `RAM cap: ${next.maxRamDeltaMb} MB`,
          'Hard locks: ENFORCED',
          'Auto-rollback: ARMED',
        ],
      };
      const prevHistory = loadEvolutionHistoryStore(evolutionHistoryPath);
      saveJsonAtomic(evolutionHistoryPath, appendEvolutionHistoryRecord(prevHistory, milestone, nowIso));

      res.json({
        config: next,
        history: assembleEvolutionHistoryResponse(),
        message: next.enabled
          ? `Safe Hands-Free Mode is active (≤${next.maxRamDeltaMb} MB permissive-license upgrades auto-apply with auto-rollback; secrets, security policy & live host sync remain hard-locked).`
          : 'Safe Hands-Free Mode paused — all upgrades require manual human approval.',
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/evolution/safe-hands-free/run', (req: Request, res: Response) => {
    const t0 = Date.now();
    try {
      const nowIso = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
      const config = loadSafeHandsFreeConfig(nowIso);
      if (!config.enabled) {
        res.status(409).json({
          error: 'Safe Hands-Free Mode is currently paused. Enable it first to run hands-free safe auto-apply.',
        });
        return;
      }

      const simulateRollbackDrill = Boolean(req.body?.simulateRollbackDrill);
      const { proposals, decisionsStore, catalogue } = loadCurrentProposals(nowIso);
      const pendingProposals = proposals.filter((p) => p.status === 'pending');
      const freeRamGb = Number((os.freemem() / (1024 ** 3)).toFixed(2));
      const runtimeState =
        readJsonOrNull<WorkspaceRuntimeState>(runtimeStatePath) ?? {
          planGate: { active: false, approved: false, plan_file: '' },
          activeProfile: 'default',
          mcpServers: {},
          mcpServersDisabled: {},
          graftedSkills: [],
          approvedIds: [],
        };

      const applied: Array<{ proposalId: string; targetName: string; receiptId: string; checksPassed: string[] }> = [];
      const rolledBack: Array<{ proposalId: string; targetName: string; receiptId: string; reason: string }> = [];
      const held: SafeHandsFreeEligibilityDecision[] = [];

      let historyStore = loadEvolutionHistoryStore(evolutionHistoryPath);
      let decisionsChanged = false;
      let runtimeChanged = false;

      for (const proposal of pendingProposals) {
        const entry = catalogue?.projects?.[proposal.targetCanonicalId];
        const locks = detectProposalHardLocks(entry, proposal);
        const decision = evaluateSafeHandsFreeEligibility(proposal, config, {
          freeRamGb,
          ...locks,
          staticScanPassed: !locks.hasSecurityFindings,
          benchmarkPassed: false,
        });

        if (!decision.eligible) {
          held.push(decision);
          continue;
        }

        // Snapshot runtime state for instant automatic rollback if post-apply health check fails
        const prevApprovedIds = [...runtimeState.approvedIds];
        const prevGraftedSkills = [...runtimeState.graftedSkills];

        if (!runtimeState.approvedIds.includes(proposal.targetCanonicalId)) {
          runtimeState.approvedIds.push(proposal.targetCanonicalId);
        }
        if (entry?.skill_slug && !runtimeState.graftedSkills.includes(entry.skill_slug)) {
          runtimeState.graftedSkills.push(entry.skill_slug);
        }

        const slugSafe = proposal.targetName.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 28);
        const compactTs = nowIso.replace(/[-:]/g, '');
        const receiptId = `${compactTs}-handsfree-${slugSafe}`;
        const receiptPath = path.join(receiptsDir, `${receiptId}.json`);

        const health = verifyPostApplyHealth({
          targetCanonicalId: proposal.targetCanonicalId,
          runtimeState,
          entry,
          simulateFailure: simulateRollbackDrill,
        });

        if (health.healthy) {
          runtimeChanged = true;
          decisionsChanged = true;
          decisionsStore.updatedAt = nowIso;
          decisionsStore.decisions[proposal.id] = {
            status: 'approved',
            decidedAt: nowIso,
          };

          const receipt: GraftReceipt = {
            receipt_id: receiptId,
            timestamp: nowIso,
            receipt_path: receiptPath,
            canonical_id: proposal.targetCanonicalId,
            action: 'safe_hands_free_auto_apply',
            source_url: entry?.url || proposal.targetUrl,
            installed_paths: [],
            backups: {
              runtime_approved_count: String(prevApprovedIds.length),
            },
            checks_passed: [...decision.checksPassed, ...health.checksPassed],
            pinned_commit_sha: entry?.pinned_commit_sha,
            status: 'applied',
          };
          saveJsonAtomic(receiptPath, receipt);

          applied.push({
            proposalId: proposal.id,
            targetName: proposal.targetName,
            receiptId,
            checksPassed: receipt.checks_passed,
          });

          historyStore = appendEvolutionHistoryRecord(
            historyStore,
            {
              id: `handsfree-apply:${receiptId}`,
              timestamp: nowIso,
              category: 'graft_rollback',
              autonomyTier: 'autonomous_safe',
              title: `Safe Hands-Free Auto-Applied: ${proposal.targetName}`,
              summary: `Passed permissive license (${proposal.license}), ≤${config.maxRamDeltaMb} MB RAM cap, hard-lock checks, and post-apply health verification. Instant rollback receipt saved.`,
              source: 'Safe Hands-Free Engine',
              targetUrl: proposal.targetUrl,
              metrics: [
                `${proposal.license}`,
                `${proposal.ramDeltaMb} MB RAM`,
                'Health verified',
                'Auto-rollback armed',
              ],
            },
            nowIso,
          );
        } else {
          // Automatic rollback on post-apply health failure
          runtimeState.approvedIds = prevApprovedIds;
          runtimeState.graftedSkills = prevGraftedSkills;

          const rollbackReceipt: GraftReceipt = {
            receipt_id: receiptId,
            timestamp: nowIso,
            receipt_path: receiptPath,
            canonical_id: proposal.targetCanonicalId,
            action: 'safe_hands_free_auto_apply',
            source_url: entry?.url || proposal.targetUrl,
            installed_paths: [],
            backups: {
              runtime_approved_count: String(prevApprovedIds.length),
            },
            checks_passed: decision.checksPassed,
            status: 'rolled_back',
            rolled_back_at: nowIso,
          };
          saveJsonAtomic(receiptPath, rollbackReceipt);

          rolledBack.push({
            proposalId: proposal.id,
            targetName: proposal.targetName,
            receiptId,
            reason: health.failureReason || 'Post-apply health verification failed.',
          });

          historyStore = appendEvolutionHistoryRecord(
            historyStore,
            {
              id: `handsfree-rollback:${receiptId}`,
              timestamp: nowIso,
              category: 'graft_rollback',
              autonomyTier: 'rolled_back',
              title: `Auto-Rolled Back: ${proposal.targetName}`,
              summary: `Post-apply health check failed (${health.failureReason || 'unknown error'}). Prior runtime state was restored automatically.`,
              source: 'Safe Hands-Free Engine',
              targetUrl: proposal.targetUrl,
              metrics: ['Auto-rollback executed', 'Runtime state restored'],
            },
            nowIso,
          );
        }
      }

      if (runtimeChanged) {
        saveJsonAtomic(runtimeStatePath, runtimeState);
      }
      if (decisionsChanged) {
        saveJsonAtomic(proposalsPath, decisionsStore);
      }
      if (applied.length > 0 || rolledBack.length > 0) {
        saveJsonAtomic(evolutionHistoryPath, historyStore);
      }

      const nextConfig: SafeHandsFreeConfig = {
        ...config,
        updatedAt: nowIso,
        lastAutoApplyAt: applied.length > 0 ? nowIso : config.lastAutoApplyAt,
        totals: {
          autoAppliedCount: config.totals.autoAppliedCount + applied.length,
          autoRolledBackCount: config.totals.autoRolledBackCount + rolledBack.length,
          heldForHumanCount: held.length,
        },
      };
      saveJsonAtomic(safeHandsFreePath, nextConfig);

      tracer.recordSpan({
        name: 'evolution.safe_hands_free.run',
        kind: 'INTERNAL',
        durationMs: Date.now() - t0,
        attributes: {
          applied: applied.length,
          rolledBack: rolledBack.length,
          held: held.length,
          maxRamDeltaMb: config.maxRamDeltaMb,
        },
      });

      const summaryParts: string[] = [];
      if (applied.length > 0) summaryParts.push(`Auto-applied ${applied.length} verified upgrade(s) with rollback receipts`);
      if (rolledBack.length > 0) summaryParts.push(`Auto-rolled back ${rolledBack.length} upgrade(s) after health check`);
      if (held.length > 0) {
        summaryParts.push(`Held ${held.length} proposal(s) for human approval (RAM cap / license / hard-lock policy)`);
      }
      if (summaryParts.length === 0) {
        summaryParts.push('No pending upgrade proposals needed action right now');
      }

      res.json({
        applied,
        rolledBack,
        held,
        config: nextConfig,
        history: assembleEvolutionHistoryResponse(),
        message: `${summaryParts.join('. ')}.`,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/evolution/mega-omni-sweep', (req: Request, res: Response) => {
    const t0 = Date.now();
    try {
      const nowIso = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
      const ytStore = readJsonOrNull<YoutubeChannelsStore>(youtubeChannelsPath) ?? buildDefaultYoutubeChannelsStore(nowIso);
      const catalogue = readJsonOrNull<CatalogueFile>(cataloguePath);
      const catalogueCount = catalogue?.projects ? Object.keys(catalogue.projects).length : 0;
      const enabledChannels = ytStore.channels.filter((c) => c.enabled).map((c) => c.channelId);

      const queue = buildInitialBoomQueue({
        channelIds: enabledChannels,
        packIds: HIDDEN_GEM_SEARCH_PACKS.map((p) => p.id),
        catalogueCount,
      });

      const prevAutopilot = readJsonOrNull<AutopilotState>(autopilotStatePath);
      const nextAutopilot: AutopilotState = {
        schema_version: 1,
        enabled: true,
        phase: 'INITIAL_BOOM',
        tickIntervalMinutes: prevAutopilot?.tickIntervalMinutes ?? 15,
        boomIntervalMinutes: prevAutopilot?.boomIntervalMinutes ?? 3,
        minFreeRamGb: prevAutopilot?.minFreeRamGb ?? 0.45,
        running: false,
        consecutiveFailures: 0,
        backoffUntil: null,
        lastTickAt: prevAutopilot?.lastTickAt ?? null,
        nextTickAt: nowIso,
        boomCompletedAt: null,
        boomTotalJobs: queue.length,
        boomCompletedJobs: 0,
        initialBoomQueue: queue,
        trickleCursor: prevAutopilot?.trickleCursor ?? 0,
        dynamicQueryCursor: prevAutopilot?.dynamicQueryCursor ?? 0,
        customHuntQueries: prevAutopilot?.customHuntQueries ?? [],
        completedJobKeys: prevAutopilot?.completedJobKeys ?? [],
        lastCheckpoint: prevAutopilot?.lastCheckpoint ?? null,
        totals: prevAutopilot?.totals ?? {
          ticksRun: 0,
          reposSaved: 0,
          videosArchived: 0,
          watchlistAdded: 0,
          grafted: 0,
          etag304Hits: 0,
        },
        history: prevAutopilot?.history ?? [],
      };
      saveJsonAtomic(autopilotStatePath, nextAutopilot);

      const customNote = typeof req.body?.focus === 'string' ? req.body.focus.trim().slice(0, 140) : '';
      const coverage = buildMegaOmniSweepCoverage();
      const event: EvolutionHistoryEvent = {
        id: `mega-omni-sweep:${Date.now()}`,
        timestamp: nowIso,
        category: 'discovery_sweep',
        autonomyTier: 'autonomous_safe',
        title: 'Queued Mega Omni-Sweep (Obsidian MCP, Free APIs, Free MCPs & Free Agents)',
        summary:
          `Queued ${queue.length} guarded jobs spanning ${coverage.totalSearchPacks} Hidden-Gem packs (incl. Obsidian MCP, Free API tiers, Free MCPs & Free AI Agents), ${coverage.totalHistoricalPacks} historical-to-current eras, and ${enabledChannels.length} YouTube channels (Shorts + Long-Form). Live host changes still require explicit human approval.` +
          (customNote ? ` Focus: ${customNote}` : ''),
        source: 'Mega Mode Omni-Sweep',
        metrics: [
          `${queue.length} jobs queued`,
          `${coverage.totalSearchPacks} search packs`,
          `${coverage.totalZeroKeyAddons} zero-key addons`,
          'Human approval preserved',
        ],
      };

      const prevHistory = loadEvolutionHistoryStore(evolutionHistoryPath);
      const nextHistory = appendEvolutionHistoryRecord(prevHistory, event, nowIso);
      saveJsonAtomic(evolutionHistoryPath, nextHistory);

      tracer.recordSpan({
        name: 'evolution.mega_omni_sweep',
        kind: 'INTERNAL',
        durationMs: Date.now() - t0,
        attributes: {
          queuedJobs: queue.length,
          searchPacks: coverage.totalSearchPacks,
          channels: enabledChannels.length,
        },
      });

      res.json({
        queuedJobsCount: queue.length,
        event,
        autopilot: nextAutopilot,
        history: assembleEvolutionHistoryResponse(),
        message: `Queued ${queue.length} Mega Omni-Sweep jobs covering Obsidian MCP, free LLM API tiers, free MCP servers, and free AI agents across YouTube Shorts, videos, docs, and historical/fresh GitHub repos.`,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });
}
