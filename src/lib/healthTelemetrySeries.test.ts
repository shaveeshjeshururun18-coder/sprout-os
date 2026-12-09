import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildHealthTelemetryHistory,
  buildTelemetryPointFromProposalAction,
  buildTelemetryPointFromRun,
  computeTelemetrySummary,
  filterHealthTelemetrySeries,
  type HealthTelemetryPoint,
} from './healthTelemetrySeries.ts';
import type { DiagnosticRunRecord, RepairProposal } from './selfHealingEngine.ts';

test('buildHealthTelemetryHistory combines real measured runs with labeled baseline replay and separates provenance', () => {
  const nowIso = '2026-12-09T12:00:00Z';
  const run: DiagnosticRunRecord = {
    id: 'diag-100',
    routine: 'full_sweep',
    routineLabel: 'Full Self-Healing Sweep',
    startedAt: '2026-12-09T11:55:00Z',
    durationMs: 285,
    passCount: 6,
    warnCount: 1,
    failCount: 2,
    incidentsDetected: 3,
    simulatedDrill: false,
    summary: '6 pass · 1 warn · 2 fail (3 incident(s)).',
    checks: [],
  };

  const history = buildHealthTelemetryHistory({
    runs: [run],
    proposals: [],
    currentFreeRamGb: 4.5,
    nowIso,
  });

  assert.ok(history.length >= 12, 'should include deterministic baseline replay plus measured run');
  const measuredRun = history.find((p) => p.id === 'run:diag-100');
  assert.ok(measuredRun, 'real diagnostic run should be present');
  assert.equal(measuredRun.source, 'measured');
  assert.equal(measuredRun.criticalFailures, 2);
  assert.equal(measuredRun.warnFailures, 1);
  assert.equal(measuredRun.healthFailures, 3);
  assert.equal(measuredRun.recoveryLatencyMs, 285);

  const baselinePts = history.filter((p) => p.source === 'baseline_replay');
  assert.ok(baselinePts.length > 0, 'baseline points should be explicitly tagged baseline_replay');
});

test('filterHealthTelemetrySeries respects 24h/7d/all time windows and drill toggle in chronological order', () => {
  const nowIso = '2026-12-09T12:00:00Z';
  const nowMs = Date.parse(nowIso);
  const points: HealthTelemetryPoint[] = [
    {
      id: 'old-6d',
      timestamp: '2026-12-03T12:00:00Z',
      label: '',
      healthFailures: 2,
      criticalFailures: 1,
      warnFailures: 1,
      recoveryLatencyMs: 600,
      recoveredCount: 1,
      stagedCount: 0,
      freeRamGb: 4.1,
      simulatedDrill: false,
      source: 'baseline_replay',
      eventSummary: '6d old',
    },
    {
      id: 'drill-1h',
      timestamp: '2026-12-09T11:00:00Z',
      label: '',
      healthFailures: 2,
      criticalFailures: 2,
      warnFailures: 0,
      recoveryLatencyMs: 42,
      recoveredCount: 0,
      stagedCount: 0,
      freeRamGb: 4.4,
      simulatedDrill: true,
      source: 'simulated',
      eventSummary: 'drill',
    },
    {
      id: 'live-10m',
      timestamp: '2026-12-09T11:50:00Z',
      label: '',
      healthFailures: 1,
      criticalFailures: 0,
      warnFailures: 1,
      recoveryLatencyMs: 120,
      recoveredCount: 1,
      stagedCount: 0,
      freeRamGb: 4.6,
      simulatedDrill: false,
      source: 'measured',
      eventSummary: 'live',
    },
  ];

  const only24hWithDrills = filterHealthTelemetrySeries(points, {
    window: '24h',
    includeDrills: true,
    nowMs,
  });
  assert.deepEqual(
    only24hWithDrills.map((p) => p.id),
    ['drill-1h', 'live-10m'],
  );

  const only24hNoDrills = filterHealthTelemetrySeries(points, {
    window: '24h',
    includeDrills: false,
    nowMs,
  });
  assert.deepEqual(
    only24hNoDrills.map((p) => p.id),
    ['live-10m'],
  );

  const window7d = filterHealthTelemetrySeries(points, {
    window: '7d',
    includeDrills: true,
    nowMs,
  });
  assert.deepEqual(
    window7d.map((p) => p.id),
    ['old-6d', 'drill-1h', 'live-10m'],
  );
});

test('computeTelemetrySummary and proposal-action recovery latency compute accurate aggregate stats', () => {
  const proposal: RepairProposal = {
    id: 'heal-abc123',
    incidentId: 'raw-secret:github',
    proposalDigest: 'deadbeef',
    title: 'Mask raw env key',
    severity: 'critical',
    targetFile: 'mcp_config.json',
    target: 'github',
    repairActionCode: 'mask_vault_env',
    summary: 'Masks raw token',
    rationale: 'Secret hygiene',
    beforeSnippet: '{}',
    afterSnippet: '{}',
    riskTier: 'low_safe_config',
    safeDirectApply: true,
    requiresHumanApproval: true,
    preservesGuardrails: {
      stdioCapPreserved: true,
      vaultPlaceholdersPreserved: true,
      zeroPaidKeysPreserved: true,
      backupBeforeApply: true,
    },
    validationSteps: [],
    rollbackPlan: 'restore backup',
    status: 'applied',
    createdAt: '2026-12-09T11:50:00Z',
    updatedAt: '2026-12-09T11:50:01Z',
  };

  const repairPoint = buildTelemetryPointFromProposalAction(proposal, {
    freeRamGb: 4.5,
    action: 'apply_safe',
    nowIso: '2026-12-09T11:50:01Z',
    verifiedRecovered: true,
    verifiedAt: '2026-12-09T11:50:01Z',
  });
  assert.equal(repairPoint.recoveryLatencyMs, 1000);
  assert.equal(repairPoint.recoveredCount, 1);
  assert.equal(repairPoint.stagedCount, 0);
  assert.equal(repairPoint.source, 'measured');

  const runPoint = buildTelemetryPointFromRun(
    {
      id: 'diag-200',
      routine: 'mcp_config_probe',
      routineLabel: 'MCP Config & Transport Probe',
      startedAt: '2026-12-09T11:49:00Z',
      durationMs: 200,
      passCount: 2,
      warnCount: 1,
      failCount: 1,
      incidentsDetected: 2,
      simulatedDrill: false,
      summary: '2 pass · 1 warn · 1 fail',
      checks: [],
    },
    { freeRamGb: 4.4 },
  );

  const summary = computeTelemetrySummary([runPoint, repairPoint]);
  assert.equal(summary.totalPoints, 2);
  assert.equal(summary.measuredPoints, 2);
  assert.equal(summary.simulatedPoints, 0);
  assert.equal(summary.baselinePoints, 0);
  assert.equal(summary.totalFailures, 2);
  assert.equal(summary.measuredFailures, 2);
  assert.equal(summary.simulatedFailures, 0);
  assert.equal(summary.criticalFailures, 1);
  assert.equal(summary.warnFailures, 1);
  assert.equal(summary.totalFailures, summary.criticalFailures + summary.warnFailures);
  assert.equal(summary.totalRecovered, 1);
  assert.equal(summary.totalStaged, 0);
  assert.equal(summary.avgRecoveryLatencyMs, 600);
  assert.equal(summary.minRecoveryLatencyMs, 200);
  assert.equal(summary.maxRecoveryLatencyMs, 1000);
  assert.equal(summary.peakFailuresInWindow, 2);
});
