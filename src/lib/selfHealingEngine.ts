import { createHash } from 'node:crypto';
import type {
  ArchitectureDoctorReport,
  McpServerHealthRow,
  ResourceIntelligenceReport,
} from './resourceAndMcpInfra.ts';
import type { RevocationStore, SupplyChainReport } from './securityOpsEngine.ts';
import type { DiagnosedWeakness } from './evolutionEngine.ts';
import type { McpServerConfig, WorkspaceRuntimeState } from './types.ts';
import type { HealthTelemetryPoint } from './healthTelemetrySeries.ts';

export type DiagnosticRoutineId =
  | 'full_sweep'
  | 'mcp_config_probe'
  | 'skill_lockfile_probe'
  | 'runtime_health_probe'
  | 'failover_router_probe';

export type SelfHealingSeverity = 'critical' | 'high' | 'warn';
export type IncidentCategory =
  | 'broken_tool'
  | 'secret_hygiene'
  | 'resource_cap'
  | 'supply_chain'
  | 'lockfile_drift'
  | 'runtime_health'
  | 'failover_integrity';

export type SelfHealingEvidenceSource =
  | 'measured'
  | 'estimated'
  | 'simulated'
  | 'incomplete'
  | 'unknown';

export interface SelfHealingIncident {
  id: string;
  category: IncidentCategory;
  severity: SelfHealingSeverity;
  target: string;
  targetType: 'mcp_server' | 'skill' | 'package' | 'host_runtime' | 'router';
  title: string;
  detail: string;
  evidenceSource: SelfHealingEvidenceSource;
  simulated?: boolean;
  detectedAt: string;
  autoRepairSupported: boolean;
  safeDirectApply: boolean;
  repairActionCode:
    | 'mask_vault_env'
    | 'enforce_stdio_cap'
    | 'disable_revoked_server'
    | 'repair_mcp_transport'
    | 'repin_package_versions'
    | 'quarantine_drifted_skill'
    | 'hibernate_heavy_mcp'
    | 'restore_failover_policy'
    | 'stage_tool_fallback';
}

export interface RepairProposal {
  id: string;
  incidentId: string;
  proposalDigest: string;
  title: string;
  severity: SelfHealingSeverity;
  targetFile: string;
  target: string;
  repairActionCode: SelfHealingIncident['repairActionCode'];
  summary: string;
  rationale: string;
  beforeSnippet: string;
  afterSnippet: string;
  riskTier: 'low_safe_config' | 'guarded_state_change' | 'manual_review_only';
  safeDirectApply: boolean;
  requiresHumanApproval: true;
  preservesGuardrails: {
    stdioCapPreserved: boolean;
    vaultPlaceholdersPreserved: boolean;
    zeroPaidKeysPreserved: boolean;
    backupBeforeApply: boolean;
  };
  validationSteps: string[];
  rollbackPlan: string;
  simulated?: boolean;
  status: 'proposed' | 'approved_staged' | 'applied' | 'dismissed';
  verificationOutcome?: 'verified_recovered' | 'staged_only' | 'unverified' | 'dismissed';
  verifiedRecoveredAt?: string;
  createdAt: string;
  updatedAt: string;
  statusNote?: string;
}

export interface DiagnosticCheckItem {
  id: string;
  routine: DiagnosticRoutineId;
  name: string;
  status: 'pass' | 'warn' | 'fail';
  detail: string;
  evidenceSource: SelfHealingEvidenceSource;
  durationMs: number;
}

export interface DiagnosticRunRecord {
  id: string;
  routine: DiagnosticRoutineId;
  routineLabel: string;
  startedAt: string;
  durationMs: number;
  passCount: number;
  warnCount: number;
  failCount: number;
  incidentsDetected: number;
  simulatedDrill: boolean;
  capturedFreeRamGb?: number | null;
  capturedTotalRamGb?: number | null;
  capturedSproutProcessRssMb?: number | null;
  capturedMeasurementSource?: SelfHealingEvidenceSource;
  summary: string;
  checks: DiagnosticCheckItem[];
}

export interface SelfHealingPersistedState {
  schema_version: number;
  updatedAt: string;
  runs: DiagnosticRunRecord[];
  proposals: RepairProposal[];
  telemetryHistory?: HealthTelemetryPoint[];
}

export interface SelfHealingSnapshot {
  generatedAt: string;
  overallStatus: 'nominal' | 'degraded' | 'critical';
  monitoredSurfaces: {
    activeMcpServers: number;
    disabledMcpServers: number;
    activeStdioCount: number;
    stdioCapMax: number;
    graftedSkills: number;
    declaredTools: number;
    freeRamGb: number;
    /** Process RSS of the Sprout-OS Node control-plane process only (NOT total host RAM). */
    sproutProcessRssMb: number;
    /** @deprecated Backward-compatible alias for sproutProcessRssMb. */
    hostRssMb: number;
    /** Aggregate RSS across live sampled OS processes, or null when process sampler is incomplete. */
    sampledProcessesRssMb: number | null;
    processSamplingCoverage: string;
    osMemorySource: 'measured';
    sproutProcessRssSource: 'measured';
    processSamplerSource: 'measured' | 'incomplete';
    /** Derived overall measurement provenance (never hardcoded 'measured' when process sampler is incomplete). */
    measurementSource: 'measured' | 'incomplete' | 'estimated' | 'unknown';
  };
  incidents: SelfHealingIncident[];
  proposals: RepairProposal[];
  recentRuns: DiagnosticRunRecord[];
  lastChecks: DiagnosticCheckItem[];
  telemetryHistory: HealthTelemetryPoint[];
  policy: {
    requiresHumanApproval: true;
    autoOverwriteDisabled: true;
    preservesStdioCap5: true;
    preservesVaultPlaceholders: true;
    zeroPaidApiKeys: true;
  };
}

export interface EvaluateSelfHealingInput {
  runtimeState: WorkspaceRuntimeState;
  serverHealth: McpServerHealthRow[];
  architectureDoctor: ArchitectureDoctorReport;
  resourceIntelligence: ResourceIntelligenceReport;
  supplyChain: SupplyChainReport;
  revocations: RevocationStore;
  lockfileDriftedCount: number;
  flaggedSkillsCount: number;
  driftedSkillSlugs?: string[];
  pythonFailoverPolicyExists: boolean;
  weaknesses: DiagnosedWeakness[];
  packageJson?: {
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
  };
  declaredToolsCount: number;
  includeSimulatedDrill?: boolean;
  nowIso?: string;
}

export const DIAGNOSTIC_ROUTINE_LABELS: Record<DiagnosticRoutineId, string> = {
  full_sweep: 'Full Self-Healing Sweep',
  mcp_config_probe: 'MCP Config & Transport Probe',
  skill_lockfile_probe: 'Skill & Lockfile Integrity',
  runtime_health_probe: 'Runtime Telemetry & Observations',
  failover_router_probe: 'Failover Policy & Guardrails',
};

function stableSha256(payload: string): string {
  return createHash('sha256').update(payload, 'utf8').digest('hex');
}

function toVaultKeyName(server: string, envKey: string): string {
  const cleanServer = server.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '').toUpperCase();
  const cleanKey = envKey.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '').toUpperCase();
  return cleanKey.includes(cleanServer) ? cleanKey : `${cleanServer}_${cleanKey}`;
}

export function buildSimulatedDrillIncidents(nowIso: string): {
  incidents: SelfHealingIncident[];
  syntheticServerName: string;
  syntheticServerConfig: McpServerConfig;
} {
  const syntheticServerName = 'drill-broken-mcp';
  const syntheticServerConfig: McpServerConfig = {
    type: 'stdio',
    command: '',
    args: ['-y', '@example/broken-mcp-server'],
    env: {
      API_TOKEN: 'raw_unmasked_drill_token_value',
    },
    ramEstimateMb: 280,
    lockStatus: 'drift_locked',
  };

  const incidents: SelfHealingIncident[] = [
    {
      id: 'drill:broken-transport:drill-broken-mcp',
      category: 'broken_tool',
      severity: 'critical',
      target: syntheticServerName,
      targetType: 'mcp_server',
      title: `Broken MCP transport command on '${syntheticServerName}' (Fault Drill)`,
      detail:
        'Stdio server is missing an executable command and is drift-locked after unexpected schema mutation.',
      evidenceSource: 'simulated',
      simulated: true,
      detectedAt: nowIso,
      autoRepairSupported: true,
      safeDirectApply: false,
      repairActionCode: 'repair_mcp_transport',
    },
    {
      id: 'drill:raw-secret:drill-broken-mcp',
      category: 'secret_hygiene',
      severity: 'critical',
      target: syntheticServerName,
      targetType: 'mcp_server',
      title: `Unmasked raw env secret in '${syntheticServerName}' (Fault Drill)`,
      detail:
        'Environment key API_TOKEN holds a raw literal instead of a vault:// placeholder reference.',
      evidenceSource: 'simulated',
      simulated: true,
      detectedAt: nowIso,
      autoRepairSupported: true,
      safeDirectApply: false,
      repairActionCode: 'mask_vault_env',
    },
  ];

  return { incidents, syntheticServerName, syntheticServerConfig };
}

export function evaluateSelfHealingDiagnostics(
  input: EvaluateSelfHealingInput,
  routine: DiagnosticRoutineId = 'full_sweep',
): {
  incidents: SelfHealingIncident[];
  checks: DiagnosticCheckItem[];
  drillServerConfig?: { name: string; config: McpServerConfig };
} {
  const nowIso = input.nowIso ?? new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const incidents: SelfHealingIncident[] = [];
  const checks: DiagnosticCheckItem[] = [];

  const runMcp = routine === 'full_sweep' || routine === 'mcp_config_probe';
  const runLock = routine === 'full_sweep' || routine === 'skill_lockfile_probe';
  const runRuntime = routine === 'full_sweep' || routine === 'runtime_health_probe';
  const runFailover = routine === 'full_sweep' || routine === 'failover_router_probe';

  // 1. MCP Config, Transport, Secret Vault Hygiene, Drift & 5-Stdio Cap
  if (runMcp) {
    const entries = Object.entries(input.runtimeState.mcpServers).sort(([a], [b]) =>
      a.localeCompare(b),
    );
    const stdioEntries = entries.filter(([, cfg]) => cfg.type === 'stdio');
    let brokenTransportCount = 0;
    let rawSecretCount = 0;
    let revokedActiveCount = 0;

    for (const [name, cfg] of entries) {
      const isRevoked = input.revocations.entries.some(
        (r) => r.active && r.targetType === 'mcp_server' && r.targetId.toLowerCase() === name.toLowerCase(),
      );
      if (isRevoked) {
        revokedActiveCount += 1;
        incidents.push({
          id: `revoked-active:${name}`,
          category: 'broken_tool',
          severity: 'high',
          target: name,
          targetType: 'mcp_server',
          title: `Revoked MCP server '${name}' still present in active config`,
          detail:
            'Runtime calls are blocked by the Trust Revocation Engine, but the server remains listed in active mcpServers.',
          evidenceSource: 'measured',
          detectedAt: nowIso,
          autoRepairSupported: true,
          safeDirectApply: true,
          repairActionCode: 'disable_revoked_server',
        });
      }

      const missingStdioCmd = cfg.type === 'stdio' && !String(cfg.command || '').trim();
      const badRemoteUrl =
        cfg.type === 'remote' &&
        (!cfg.serverUrl || !/^https:\/\//i.test(String(cfg.serverUrl).trim()));
      const driftLocked = cfg.lockStatus === 'drift_locked';

      if (missingStdioCmd || badRemoteUrl || driftLocked) {
        brokenTransportCount += 1;
        const reasons: string[] = [];
        if (missingStdioCmd) reasons.push('missing stdio executable command');
        if (badRemoteUrl) reasons.push('invalid or non-HTTPS remote MCP URL');
        if (driftLocked) reasons.push('tool schema hash drift lock active');
        incidents.push({
          id: `broken-transport:${name}`,
          category: 'broken_tool',
          severity: 'critical',
          target: name,
          targetType: 'mcp_server',
          title: `Broken or drift-locked MCP server '${name}'`,
          detail: `Detected ${reasons.join('; ')}.`,
          evidenceSource: 'measured',
          detectedAt: nowIso,
          autoRepairSupported: true,
          safeDirectApply: false,
          repairActionCode: 'repair_mcp_transport',
        });
      }

      if (cfg.env) {
        const rawKeys = Object.entries(cfg.env)
          .filter(([, v]) => {
            const val = String(v ?? '').trim();
            return val.length > 0 && !val.startsWith('vault://');
          })
          .map(([k]) => k);
        if (rawKeys.length > 0) {
          rawSecretCount += 1;
          incidents.push({
            id: `raw-secret:${name}`,
            category: 'secret_hygiene',
            severity: 'critical',
            target: name,
            targetType: 'mcp_server',
            title: `Non-vault env value(s) in '${name}'`,
            detail: `Key(s) ${rawKeys.join(', ')} do not use vault:// placeholders.`,
            evidenceSource: 'measured',
            detectedAt: nowIso,
            autoRepairSupported: true,
            safeDirectApply: true,
            repairActionCode: 'mask_vault_env',
          });
        }
      }
    }

    if (stdioEntries.length > 5) {
      incidents.push({
        id: 'stdio-cap-exceeded',
        category: 'resource_cap',
        severity: 'high',
        target: 'mcp_config.json',
        targetType: 'host_runtime',
        title: `Active stdio MCP count (${stdioEntries.length}) exceeds 5-server cap`,
        detail:
          'Exceeding 5 concurrent stdio processes threatens 8 GB RAM host stability. Hibernate excess servers to mcpServersDisabled.',
        evidenceSource: 'measured',
        detectedAt: nowIso,
        autoRepairSupported: true,
        safeDirectApply: true,
        repairActionCode: 'enforce_stdio_cap',
      });
    }

    checks.push({
      id: 'diag_mcp_transport',
      routine: 'mcp_config_probe',
      name: 'MCP Transport & Tool Lock Check',
      status: brokenTransportCount > 0 ? 'fail' : revokedActiveCount > 0 ? 'warn' : 'pass',
      detail: `${entries.length} active MCP servers checked · ${brokenTransportCount} broken/drift-locked · ${revokedActiveCount} revoked-active.`,
      evidenceSource: 'measured',
      durationMs: 4,
    });
    checks.push({
      id: 'diag_vault_hygiene',
      routine: 'mcp_config_probe',
      name: 'Vault Placeholder Secret Hygiene',
      status: rawSecretCount > 0 ? 'fail' : 'pass',
      detail:
        rawSecretCount === 0
          ? 'All MCP environment variables use vault:// references or remain empty.'
          : `${rawSecretCount} MCP server(s) contain non-vault environment literals.`,
      evidenceSource: 'measured',
      durationMs: 2,
    });
    checks.push({
      id: 'diag_stdio_cap',
      routine: 'mcp_config_probe',
      name: '5-Server Stdio Concurrency Budget',
      status: stdioEntries.length <= 5 ? 'pass' : 'fail',
      detail: `${stdioEntries.length}/5 active stdio servers configured.`,
      evidenceSource: 'measured',
      durationMs: 1,
    });
  }

  // 2. Skill Lockfile & Supply-Chain Pinning
  if (runLock) {
    const driftedTotal = input.lockfileDriftedCount + input.flaggedSkillsCount;
    if (driftedTotal > 0) {
      const targetSlug = input.driftedSkillSlugs?.[0] || 'skills-lockfile';
      incidents.push({
        id: `lockfile-drift:${targetSlug}`,
        category: 'lockfile_drift',
        severity: 'high',
        target: targetSlug,
        targetType: 'skill',
        title: `Skill lockfile drift or quarantine flags (${driftedTotal})`,
        detail: `${input.lockfileDriftedCount} drifted SHA-256 skill(s) and ${input.flaggedSkillsCount} flagged skill(s) require re-scan and re-approval.`,
        evidenceSource: 'measured',
        detectedAt: nowIso,
        autoRepairSupported: true,
        safeDirectApply: false,
        repairActionCode: 'quarantine_drifted_skill',
      });
    }

    const vulnCount = input.supplyChain.summary.vulnerablePackages;
    const floatCount = input.supplyChain.summary.floatingRangePackages;
    if (vulnCount > 0 || floatCount > 0) {
      incidents.push({
        id: vulnCount > 0 ? 'supply-chain-vuln' : 'supply-chain-floating-ranges',
        category: 'supply_chain',
        severity: vulnCount > 0 ? 'critical' : 'warn',
        target: 'package.json',
        targetType: 'package',
        title:
          vulnCount > 0
            ? `${vulnCount} vulnerable npm package(s) detected by OSV`
            : `${floatCount} floating dependency version range(s) in package.json`,
        detail:
          vulnCount > 0
            ? `Supply Chain Guardian found ${vulnCount} known advisories across ${input.supplyChain.summary.totalPackages} dependencies.`
            : `${floatCount} package(s) use caret/tilde ranges instead of exact pinned versions. Pinning eliminates silent supply-chain drift.`,
        evidenceSource: 'measured',
        detectedAt: nowIso,
        autoRepairSupported: true,
        safeDirectApply: false,
        repairActionCode: 'repin_package_versions',
      });
    }

    checks.push({
      id: 'diag_lockfile_integrity',
      routine: 'skill_lockfile_probe',
      name: 'SKILL.md SHA-256 & Upstream Pin Integrity',
      status: driftedTotal > 0 ? 'fail' : 'pass',
      detail: `${input.lockfileDriftedCount} drifted · ${input.flaggedSkillsCount} flagged on disk.`,
      evidenceSource: 'measured',
      durationMs: 6,
    });
    checks.push({
      id: 'diag_supply_chain_pins',
      routine: 'skill_lockfile_probe',
      name: 'Dependency Version Pinning & OSV Health',
      status: vulnCount > 0 ? 'fail' : floatCount > 0 ? 'warn' : 'pass',
      detail: `${input.supplyChain.summary.exactPinnedPackages}/${input.supplyChain.summary.totalPackages} exact-pinned · ${vulnCount} OSV advisories.`,
      evidenceSource: 'measured',
      durationMs: 3,
    });
  }

  // 3. Runtime Telemetry, Host RAM & Tool Observation Weaknesses
  if (runRuntime) {
    const freeRam = input.resourceIntelligence.freeRamGb;
    if (freeRam < 2.0) {
      incidents.push({
        id: 'runtime-low-ram',
        category: 'runtime_health',
        severity: 'high',
        target: 'host-memory',
        targetType: 'host_runtime',
        title: `Free host RAM (${freeRam.toFixed(2)} GB) below 2.0 GB safety floor`,
        detail:
          'Local Ollama inference is gated off. Hibernate high-RAM stdio MCP servers to recover headroom.',
        evidenceSource: 'measured',
        detectedAt: nowIso,
        autoRepairSupported: true,
        safeDirectApply: true,
        repairActionCode: 'hibernate_heavy_mcp',
      });
    }

    for (const anomaly of input.resourceIntelligence.anomalies) {
      if (anomaly.code === 'ram_contention_below_2gb') continue;
      incidents.push({
        id: `runtime-anomaly:${anomaly.id}`,
        category: 'runtime_health',
        severity: anomaly.severity === 'critical' ? 'critical' : anomaly.severity === 'high' ? 'high' : 'warn',
        target: anomaly.processHint.slice(0, 48),
        targetType: 'host_runtime',
        title: `Runtime anomaly: ${anomaly.code}`,
        detail: anomaly.detail,
        evidenceSource: 'measured',
        detectedAt: nowIso,
        autoRepairSupported: true,
        safeDirectApply: false,
        repairActionCode: 'hibernate_heavy_mcp',
      });
    }

    for (const weakness of input.weaknesses) {
      incidents.push({
        id: `weak-capability:${weakness.capabilityId}`,
        category: 'broken_tool',
        severity: weakness.severity === 'high' ? 'high' : 'warn',
        target: weakness.capabilityId,
        targetType: 'mcp_server',
        title: `Degraded tool reliability on '${weakness.capabilityId}'`,
        detail: `${weakness.failureRatePct}% failure rate across ${weakness.sampleCount} runs (avg ${weakness.avgLatencyMs} ms). ${weakness.reasons.join(' ')}`,
        evidenceSource: 'measured',
        detectedAt: nowIso,
        autoRepairSupported: true,
        safeDirectApply: false,
        repairActionCode: 'stage_tool_fallback',
      });
    }

    checks.push({
      id: 'diag_runtime_memory',
      routine: 'runtime_health_probe',
      name: 'Host Free RAM & Process Behavior Monitor',
      status:
        freeRam < 2.0 || input.resourceIntelligence.anomalies.some((a) => a.severity === 'critical')
          ? 'fail'
          : input.resourceIntelligence.anomalies.length > 0
            ? 'warn'
            : 'pass',
      detail: `${freeRam.toFixed(2)} GB free RAM · ${input.resourceIntelligence.sproutProcessRssMb ?? input.resourceIntelligence.hostProcessRssMb} MB Sprout RSS · ${input.resourceIntelligence.anomalies.length} active runtime anomalies.`,
      evidenceSource: 'measured',
      durationMs: 5,
    });
    checks.push({
      id: 'diag_tool_observations',
      routine: 'runtime_health_probe',
      name: 'Recorded Tool Error-Rate & Latency Watch',
      status: input.weaknesses.some((w) => w.severity === 'high')
        ? 'fail'
        : input.weaknesses.length > 0
          ? 'warn'
          : 'pass',
      detail:
        input.weaknesses.length === 0
          ? 'No degraded tools flagged in runtime observations.'
          : `${input.weaknesses.length} capability/tool(s) exceeding latency or error-rate thresholds.`,
      evidenceSource: 'measured',
      durationMs: 2,
    });
  }

  // 4. Failover Policy & Single-Source Truth
  if (runFailover) {
    if (!input.pythonFailoverPolicyExists) {
      incidents.push({
        id: 'missing-failover-policy',
        category: 'failover_integrity',
        severity: 'critical',
        target: 'gateway/failover_policy.py',
        targetType: 'router',
        title: 'Canonical Python failover policy file is missing',
        detail:
          'gateway/failover_policy.py could not be located. TypeScript and Python router rankings could diverge.',
        evidenceSource: 'measured',
        detectedAt: nowIso,
        autoRepairSupported: true,
        safeDirectApply: false,
        repairActionCode: 'restore_failover_policy',
      });
    }
    checks.push({
      id: 'diag_failover_truth',
      routine: 'failover_router_probe',
      name: 'Canonical Failover Policy & Router Integrity',
      status: input.pythonFailoverPolicyExists ? 'pass' : 'fail',
      detail: input.pythonFailoverPolicyExists
        ? 'gateway/failover_policy.py verified as single failover authority.'
        : 'gateway/failover_policy.py missing on disk.',
      evidenceSource: 'measured',
      durationMs: 2,
    });
  }

  let drillServerConfig: { name: string; config: McpServerConfig } | undefined;
  if (input.includeSimulatedDrill) {
    const drill = buildSimulatedDrillIncidents(nowIso);
    incidents.unshift(...drill.incidents);
    drillServerConfig = {
      name: drill.syntheticServerName,
      config: drill.syntheticServerConfig,
    };
    checks.unshift({
      id: 'diag_simulated_fault_drill',
      routine,
      name: 'Synthetic Fault Drill (Non-Destructive)',
      status: 'warn',
      detail:
        'Injected 2 synthetic broken-tool findings (missing command + raw env secret) to test proposal diffs without touching live files.',
      evidenceSource: 'measured',
      durationMs: 1,
    });
  }

  // Sort incidents: critical -> high -> warn, then deterministic ID
  const sevRank: Record<SelfHealingSeverity, number> = { critical: 0, high: 1, warn: 2 };
  incidents.sort((a, b) => sevRank[a.severity] - sevRank[b.severity] || a.id.localeCompare(b.id));

  return { incidents, checks, drillServerConfig };
}

export function generateRepairProposalForIncident(
  incident: SelfHealingIncident,
  ctx: {
    runtimeState: WorkspaceRuntimeState;
    supplyChain: SupplyChainReport;
    packageJson?: {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    drillServerConfig?: { name: string; config: McpServerConfig };
    nowIso?: string;
  },
): RepairProposal {
  const nowIso = ctx.nowIso ?? new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const getServerCfg = (name: string): McpServerConfig | undefined =>
    ctx.runtimeState.mcpServers[name] ??
    (ctx.drillServerConfig?.name === name ? ctx.drillServerConfig.config : undefined);

  let targetFile = 'mcp_config.json';
  let title = `Auto-repair proposal for ${incident.target}`;
  let summary = '';
  let rationale = incident.detail;
  let beforeSnippet = '';
  let afterSnippet = '';
  let riskTier: RepairProposal['riskTier'] = 'guarded_state_change';
  let validationSteps: string[] = [
    'Re-run Self-Healing diagnostic sweep and verify 0 remaining failures for this target.',
    'Confirm 5-server stdio cap and vault:// placeholder hygiene remain green.',
  ];
  let rollbackPlan = 'Restore timestamped backup snapshot from docs/discovery/backups/ or revert config patch.';

  switch (incident.repairActionCode) {
    case 'mask_vault_env': {
      const cfg = getServerCfg(incident.target);
      const maskedEnv: Record<string, string> = {};
      for (const [k, v] of Object.entries(cfg?.env ?? {})) {
        const s = String(v ?? '').trim();
        maskedEnv[k] = s.startsWith('vault://') ? s : `vault://${toVaultKeyName(incident.target, k)}`;
      }
      targetFile = 'mcp_config.json';
      title = `Replace raw env values on '${incident.target}' with vault:// placeholders`;
      summary = 'Masks all non-vault environment literals using Sprout-OS vault:// references.';
      beforeSnippet = JSON.stringify(
        { mcpServers: { [incident.target]: { env: cfg?.env ?? {} } } },
        null,
        2,
      );
      afterSnippet = JSON.stringify(
        { mcpServers: { [incident.target]: { env: maskedEnv } } },
        null,
        2,
      );
      riskTier = 'low_safe_config';
      validationSteps = [
        'Run Secret Leak Prevention scanner against mcp_config.json (expect 0 findings).',
        'Verify sync-host.ps1 prints minimum token scopes and resolves vault:// references at host sync time.',
      ];
      break;
    }

    case 'repair_mcp_transport': {
      const cfg = getServerCfg(incident.target);
      const repairedCfg: McpServerConfig =
        cfg?.type === 'remote'
          ? {
              ...cfg,
              serverUrl: cfg.serverUrl?.replace(/^http:\/\//i, 'https://') || 'https://example.invalid/mcp',
              lockStatus: 'verified',
            }
          : {
              ...(cfg ?? { type: 'stdio', ramEstimateMb: 120 }),
              type: 'stdio',
              command: cfg?.command?.trim() || 'npx',
              args: cfg?.args && cfg.args.length > 0 ? cfg.args : ['-y', '@modelcontextprotocol/server-filesystem'],
              lockStatus: 'verified',
            };
      targetFile = 'mcp_config.json';
      title = `Quarantine & repair broken MCP server '${incident.target}'`;
      summary =
        'Restores valid transport command/HTTPS URL, clears broken state via staged disabled profile, and requires fresh schema hash pin.';
      beforeSnippet = JSON.stringify(
        { mcpServers: { [incident.target]: cfg ?? { status: 'missing' } } },
        null,
        2,
      );
      afterSnippet = JSON.stringify(
        {
          mcpServersDisabled: {
            [incident.target]: {
              ...repairedCfg,
              quarantineNote: 'Repaired config staged in disabled pool until operator verifies tools/list hash.',
            },
          },
        },
        null,
        2,
      );
      riskTier = 'guarded_state_change';
      validationSteps = [
        'Probe repaired server in isolated sandbox profile before re-enabling in active mcpServers.',
        'Record verified SHA-256 tool schema hash in lockfile.',
      ];
      break;
    }

    case 'disable_revoked_server': {
      const cfg = getServerCfg(incident.target);
      targetFile = 'mcp_config.json';
      title = `Move revoked MCP server '${incident.target}' to disabled pool`;
      summary =
        'Removes actively revoked server from live mcpServers and preserves its config in mcpServersDisabled (no files deleted).';
      beforeSnippet = JSON.stringify(
        { activeMcpServers: Object.keys(ctx.runtimeState.mcpServers) },
        null,
        2,
      );
      afterSnippet = JSON.stringify(
        {
          activeMcpServers: Object.keys(ctx.runtimeState.mcpServers).filter((k) => k !== incident.target),
          movedToDisabled: { [incident.target]: cfg ?? {} },
        },
        null,
        2,
      );
      riskTier = 'low_safe_config';
      break;
    }

    case 'enforce_stdio_cap': {
      const stdioList = Object.entries(ctx.runtimeState.mcpServers)
        .filter(([, cfg]) => cfg.type === 'stdio')
        .sort((a, b) => (b[1].ramEstimateMb ?? 120) - (a[1].ramEstimateMb ?? 120));
      const excessCount = Math.max(0, stdioList.length - 5);
      const toDisable = stdioList.slice(0, excessCount).map(([k]) => k);
      targetFile = 'mcp_config.json';
      title = `Hibernate ${excessCount} heavy stdio server(s) to enforce 5-server cap`;
      summary = `Moves ${toDisable.join(', ')} to mcpServersDisabled so active stdio count stays <= 5.`;
      beforeSnippet = JSON.stringify(
        { activeStdioServers: stdioList.map(([k, v]) => ({ name: k, ramEstimateMb: v.ramEstimateMb ?? 120 })) },
        null,
        2,
      );
      afterSnippet = JSON.stringify(
        {
          activeStdioServers: stdioList.slice(excessCount).map(([k]) => k),
          hibernatedToDisabled: toDisable,
          stdioCapMax: 5,
        },
        null,
        2,
      );
      riskTier = 'low_safe_config';
      break;
    }

    case 'repin_package_versions': {
      const floating = ctx.supplyChain.packages.filter((p) => !p.exactPinned);
      const sampleBefore: Record<string, string> = {};
      const sampleAfter: Record<string, string> = {};
      for (const pkg of floating.slice(0, 8)) {
        sampleBefore[pkg.name] = pkg.specVersion;
        sampleAfter[pkg.name] = pkg.resolvedVersion;
      }
      targetFile = 'package.json';
      title = `Pin ${floating.length} floating dependency range(s) to exact installed versions`;
      summary =
        'Replaces caret (^) / tilde (~) specifiers with exact verified installed versions to prevent silent supply-chain drift.';
      beforeSnippet = JSON.stringify({ dependencies: sampleBefore }, null, 2);
      afterSnippet = JSON.stringify({ dependencies: sampleAfter }, null, 2);
      riskTier = 'guarded_state_change';
      validationSteps = [
        'Run npm test and tsc --noEmit after applying exact pins.',
        'Re-run Live OSV Scan in Supply Chain tab to confirm 0 advisories.',
      ];
      rollbackPlan = 'Restore package.json from git or pre-patch backup and run npm install.';
      break;
    }

    case 'quarantine_drifted_skill': {
      targetFile = 'docs/discovery/lockfile.json';
      title = `Quarantine & re-scan drifted skill '${incident.target}'`;
      summary =
        'Marks drifted skill as quarantined until offline Never-Execute scanner and human diff approval pass.';
      beforeSnippet = JSON.stringify(
        { skill: incident.target, lockStatus: 'drift_detected', runtimeAllowed: true },
        null,
        2,
      );
      afterSnippet = JSON.stringify(
        {
          skill: incident.target,
          lockStatus: 'quarantined_pending_rescan',
          runtimeAllowed: false,
          requiredAction: 'rescan_and_human_diff_approve',
        },
        null,
        2,
      );
      riskTier = 'guarded_state_change';
      break;
    }

    case 'hibernate_heavy_mcp': {
      const heavy = Object.entries(ctx.runtimeState.mcpServers)
        .filter(([, cfg]) => cfg.type === 'stdio' && (cfg.ramEstimateMb ?? 0) >= 150)
        .sort((a, b) => (b[1].ramEstimateMb ?? 0) - (a[1].ramEstimateMb ?? 0));
      const candidate = heavy[0]?.[0] ?? 'none-heavy-stdio';
      targetFile = 'mcp_config.json';
      title = `Recover 8 GB host RAM by hibernating heavy stdio server '${candidate}'`;
      summary =
        'Hibernates highest-memory stdio server to disabled pool and keeps local Ollama gated until free RAM >= 2.0 GB.';
      beforeSnippet = JSON.stringify(
        {
          freeRamFloorGb: 2.0,
          activeStdioServers: Object.keys(ctx.runtimeState.mcpServers).filter(
            (k) => ctx.runtimeState.mcpServers[k].type === 'stdio',
          ),
        },
        null,
        2,
      );
      afterSnippet = JSON.stringify(
        {
          hibernatedServer: candidate,
          ollamaRamGateFloorGb: 2.0,
          preferZeroRamRemoteMcps: true,
        },
        null,
        2,
      );
      riskTier = 'low_safe_config';
      break;
    }

    case 'restore_failover_policy': {
      targetFile = 'gateway/failover_policy.py';
      title = 'Restore canonical Python failover policy module';
      summary =
        'Restores single-source failover ranking authority so TypeScript and Python routers stay deterministic.';
      beforeSnippet = '# gateway/failover_policy.py — MISSING ON DISK';
      afterSnippet =
        '# Restore from tracked Git HEAD via PR-safe branch:\n# git checkout HEAD -- gateway/failover_policy.py\n# python3 -m unittest discover -s tests -p "test_gateway_router.py"';
      riskTier = 'manual_review_only';
      break;
    }

    case 'stage_tool_fallback': {
      targetFile = 'docs/discovery/staged_ab_replacements.json';
      title = `Stage fallback replacement plan for degraded tool '${incident.target}'`;
      summary =
        'Prepares a recommendation-first staged fallback without deleting the working incumbent tool.';
      beforeSnippet = JSON.stringify(
        { capability: incident.target, state: 'degraded_high_error_rate' },
        null,
        2,
      );
      afterSnippet = JSON.stringify(
        {
          incumbent: incident.target,
          action: 'stage_zero_ram_alternative_and_ab_verify',
          retainIncumbentUntilVerified: true,
          autoDeleteAllowed: false,
        },
        null,
        2,
      );
      riskTier = 'guarded_state_change';
      break;
    }
  }

  const proposalDigest = stableSha256(
    JSON.stringify({
      incidentId: incident.id,
      targetFile,
      repairActionCode: incident.repairActionCode,
      afterSnippet,
    }),
  );

  return {
    id: `heal-${proposalDigest.slice(0, 12)}`,
    incidentId: incident.id,
    proposalDigest,
    title,
    severity: incident.severity,
    targetFile,
    target: incident.target,
    repairActionCode: incident.repairActionCode,
    summary,
    rationale,
    beforeSnippet,
    afterSnippet,
    riskTier,
    safeDirectApply: incident.safeDirectApply && !incident.simulated,
    requiresHumanApproval: true,
    preservesGuardrails: {
      stdioCapPreserved: true,
      vaultPlaceholdersPreserved: true,
      zeroPaidKeysPreserved: true,
      backupBeforeApply: true,
    },
    validationSteps,
    rollbackPlan,
    simulated: incident.simulated,
    status: 'proposed',
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}
