import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateSelfHealingDiagnostics,
  generateRepairProposalForIncident,
  type EvaluateSelfHealingInput,
} from './selfHealingEngine.ts';
import type { WorkspaceRuntimeState } from './types.ts';

function makeBaseInput(overrides: Partial<EvaluateSelfHealingInput> = {}): EvaluateSelfHealingInput {
  const runtimeState: WorkspaceRuntimeState = {
    planGate: { active: false, approved: true, plan_file: '' },
    activeProfile: 'core',
    mcpServers: {
      'filesystem-mcp': {
        type: 'stdio',
        command: 'npx',
        args: ['-y', '@modelcontextprotocol/server-filesystem'],
        ramEstimateMb: 85,
      },
      'github-mcp': {
        type: 'stdio',
        command: 'npx',
        args: ['-y', '@modelcontextprotocol/server-github'],
        env: { GITHUB_PERSONAL_ACCESS_TOKEN: 'vault://GITHUB_READ_ONLY_PAT' },
        ramEstimateMb: 110,
      },
    },
    mcpServersDisabled: {},
    graftedSkills: ['sprout/clean-skill'],
    approvedIds: [],
  };

  return {
    runtimeState,
    serverHealth: [],
    architectureDoctor: {
      checkedAt: '2026-12-08T00:00:00Z',
      score: 100,
      passCount: 8,
      warnCount: 0,
      failCount: 0,
      checks: [],
    },
    resourceIntelligence: {
      sampledAt: '2026-12-08T00:00:00Z',
      freeRamGb: 4.5,
      totalRamGb: 8.0,
      osMemorySource: 'measured',
      sproutProcessRssMb: 140,
      sproutProcessRssSource: 'measured',
      hostProcessRssMb: 140,
      hostProcessRssSource: 'measured',
      sampledProcessesRssMb: 280,
      processSamplingCoverage: 'complete',
      ramPressureLevel: 'nominal',
      adaptiveConcurrencyLimit: 4,
      recommendedModelTier: {
        tier: 'local_7b_q4_eligible',
        label: 'Estimated up to 7B Q4 (unbenchmarked)',
        reason: 'Heuristic estimate only',
        status: 'estimated_not_benchmarked',
        confidence: 'medium',
        assumptions: ['4K context', 'No measured launch test'],
      },
      processTelemetrySource: 'measured',
      history: [],
      topProcesses: [],
      anomalies: [],
      launchPredictions: [],
    },
    supplyChain: {
      generatedAt: '2026-12-08T00:00:00Z',
      osvMode: 'offline_static',
      osvNote: 'clean',
      summary: {
        totalPackages: 10,
        exactPinnedPackages: 10,
        floatingRangePackages: 0,
        vulnerablePackages: 0,
        copyleftOrUnknownLicenses: 0,
        lockedSkillsCount: 1,
        upstreamPinnedSkillsCount: 1,
        activeMcpServersCount: 2,
      },
      packages: [],
      edges: [],
    },
    revocations: { schema_version: 1, updated_at: '2026-12-08T00:00:00Z', entries: [] },
    lockfileDriftedCount: 0,
    flaggedSkillsCount: 0,
    pythonFailoverPolicyExists: true,
    weaknesses: [],
    declaredToolsCount: 12,
    nowIso: '2026-12-08T16:45:00Z',
    ...overrides,
  };
}

test('SELF-HEALING: clean workspace reports 0 incidents and all checks pass', () => {
  const res = evaluateSelfHealingDiagnostics(makeBaseInput(), 'full_sweep');
  assert.equal(res.incidents.length, 0);
  assert.ok(res.checks.length >= 6);
  assert.ok(res.checks.every((c) => c.status === 'pass'));
});

test('SELF-HEALING: detects broken MCP transport, raw secrets, stdio cap breach, revoked active server, and lockfile drift', () => {
  const base = makeBaseInput();
  base.runtimeState.mcpServers = {
    'broken-stdio': {
      type: 'stdio',
      command: '',
      args: ['-y', 'broken-pkg'],
      env: { API_KEY: 'sk-raw-secret-literal' },
      ramEstimateMb: 260,
    },
    's2': { type: 'stdio', command: 'npx', args: [], ramEstimateMb: 90 },
    's3': { type: 'stdio', command: 'npx', args: [], ramEstimateMb: 90 },
    's4': { type: 'stdio', command: 'npx', args: [], ramEstimateMb: 90 },
    's5': { type: 'stdio', command: 'npx', args: [], ramEstimateMb: 90 },
    's6-revoked': { type: 'stdio', command: 'npx', args: [], ramEstimateMb: 190 },
  };
  base.revocations.entries.push({
    id: 'rev-1',
    targetType: 'mcp_server',
    targetId: 's6-revoked',
    reason: 'Compromised',
    revokedBy: 'operator',
    revokedAt: '2026-12-08T16:00:00Z',
    restoredAt: null,
    active: true,
  });
  base.lockfileDriftedCount = 1;
  base.driftedSkillSlugs = ['rogue-skill'];

  const res = evaluateSelfHealingDiagnostics(base, 'full_sweep');
  const codes = new Set(res.incidents.map((i) => i.repairActionCode));
  assert.ok(codes.has('repair_mcp_transport'), 'must detect broken transport');
  assert.ok(codes.has('mask_vault_env'), 'must detect raw secret literal');
  assert.ok(codes.has('enforce_stdio_cap'), 'must detect >5 stdio server cap breach');
  assert.ok(codes.has('disable_revoked_server'), 'must detect active revoked server');
  assert.ok(codes.has('quarantine_drifted_skill'), 'must detect lockfile drift');

  // Verify auto-repair proposals preserve vault:// and 5-server cap with deterministic digest
  const secretIncident = res.incidents.find((i) => i.repairActionCode === 'mask_vault_env')!;
  const secretProp = generateRepairProposalForIncident(secretIncident, {
    runtimeState: base.runtimeState,
    supplyChain: base.supplyChain,
    nowIso: '2026-12-08T16:45:00Z',
  });
  assert.equal(secretProp.requiresHumanApproval, true);
  assert.ok(secretProp.afterSnippet.includes('vault://'), 'must propose vault:// replacement');
  assert.equal(secretProp.preservesGuardrails.vaultPlaceholdersPreserved, true);
  assert.equal(secretProp.proposalDigest.length, 64);

  const capIncident = res.incidents.find((i) => i.repairActionCode === 'enforce_stdio_cap')!;
  const capProp = generateRepairProposalForIncident(capIncident, {
    runtimeState: base.runtimeState,
    supplyChain: base.supplyChain,
    nowIso: '2026-12-08T16:45:00Z',
  });
  assert.equal(capProp.preservesGuardrails.stdioCapPreserved, true);
  assert.ok(capProp.afterSnippet.includes('"stdioCapMax": 5'));
});

test('SELF-HEALING: fault drill injects non-destructive incidents and generates reviewable repair diffs', () => {
  const base = makeBaseInput({ includeSimulatedDrill: true });
  const res = evaluateSelfHealingDiagnostics(base, 'full_sweep');
  assert.equal(res.incidents.length, 2);
  assert.ok(res.incidents.every((i) => i.simulated === true));
  assert.ok(res.incidents.every((i) => i.evidenceSource === 'simulated'));
  assert.ok(res.drillServerConfig);

  const proposal = generateRepairProposalForIncident(res.incidents[0], {
    runtimeState: base.runtimeState,
    supplyChain: base.supplyChain,
    drillServerConfig: res.drillServerConfig,
    nowIso: '2026-12-08T16:45:00Z',
  });
  assert.equal(proposal.simulated, true);
  assert.equal(proposal.safeDirectApply, false, 'simulated drills must never directly mutate live config');
  assert.ok(proposal.beforeSnippet.length > 0 && proposal.afterSnippet.length > 0);
});
