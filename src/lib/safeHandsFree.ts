import type { AutonomousUpgradeProposal } from './evolutionEngine';
import type { ProjectEntry, WorkspaceRuntimeState } from './types';

export const SAFE_HANDS_FREE_MAX_RAM_CEILING_MB = 128;
export const SAFE_HANDS_FREE_MIN_FREE_RAM_GB = 0.45;

export const DEFAULT_SAFE_HANDS_FREE_LICENSES: readonly string[] = [
  'MIT',
  'Apache-2.0',
  'BSD-3-Clause',
  'BSD-2-Clause',
  'ISC',
  'CC0-1.0',
  'Unlicense',
] as const;

export interface SafeHandsFreeLockedBoundaries {
  vaultSecretsRequireHuman: true;
  securityPolicyEditsRequireHuman: true;
  liveHostConfigSyncRequiresHuman: true;
  prMergeRequiresHuman: true;
  highRiskOrUnverifiedRequireHuman: true;
}

export const SAFE_HANDS_FREE_LOCKED_BOUNDARIES: SafeHandsFreeLockedBoundaries = {
  vaultSecretsRequireHuman: true,
  securityPolicyEditsRequireHuman: true,
  liveHostConfigSyncRequiresHuman: true,
  prMergeRequiresHuman: true,
  highRiskOrUnverifiedRequireHuman: true,
};

export interface SafeHandsFreeConfig {
  schema_version: 1;
  enabled: boolean;
  maxRamDeltaMb: number;
  allowedLicenses: string[];
  autoApplyZeroRamSkillsAndMcps: boolean;
  autoApplyBenchmarkPassedSwaps: boolean;
  autoRollbackOnHealthFailure: true;
  lockedBoundaries: SafeHandsFreeLockedBoundaries;
  updatedAt: string;
  lastAutoApplyAt: string | null;
  totals: {
    autoAppliedCount: number;
    autoRolledBackCount: number;
    heldForHumanCount: number;
  };
}

export interface SafeHandsFreeEligibilityContext {
  killSwitchActive?: boolean;
  freeRamGb?: number;
  hasSecurityFindings?: boolean;
  requiresVaultSecrets?: boolean;
  touchesLiveHostConfig?: boolean;
  touchesSecurityPolicy?: boolean;
  staticScanPassed?: boolean;
  benchmarkPassed?: boolean;
}

export interface SafeHandsFreeEligibilityDecision {
  proposalId: string;
  targetName: string;
  eligible: boolean;
  decision: 'auto_apply' | 'hold_for_human';
  blockedByHardLock: boolean;
  reasons: string[];
  checksPassed: string[];
}

export interface PostApplyHealthResult {
  healthy: boolean;
  checksPassed: string[];
  failureReason?: string;
}

export function buildDefaultSafeHandsFreeConfig(nowIso?: string): SafeHandsFreeConfig {
  const ts = nowIso ?? new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  return {
    schema_version: 1,
    enabled: true,
    maxRamDeltaMb: 0,
    allowedLicenses: [...DEFAULT_SAFE_HANDS_FREE_LICENSES],
    autoApplyZeroRamSkillsAndMcps: true,
    autoApplyBenchmarkPassedSwaps: true,
    autoRollbackOnHealthFailure: true,
    lockedBoundaries: { ...SAFE_HANDS_FREE_LOCKED_BOUNDARIES },
    updatedAt: ts,
    lastAutoApplyAt: null,
    totals: {
      autoAppliedCount: 0,
      autoRolledBackCount: 0,
      heldForHumanCount: 0,
    },
  };
}

export function normalizeSafeHandsFreeConfig(
  raw: Partial<SafeHandsFreeConfig> | null | undefined,
  nowIso?: string,
): SafeHandsFreeConfig {
  const base = buildDefaultSafeHandsFreeConfig(nowIso);
  if (!raw || typeof raw !== 'object') return base;

  const rawRam = Number(raw.maxRamDeltaMb);
  const clampedRam = Number.isFinite(rawRam)
    ? Math.max(0, Math.min(SAFE_HANDS_FREE_MAX_RAM_CEILING_MB, Math.round(rawRam)))
    : base.maxRamDeltaMb;

  const allowedLicenses = Array.isArray(raw.allowedLicenses) && raw.allowedLicenses.length > 0
    ? raw.allowedLicenses
        .map((l) => String(l).trim())
        .filter((l) =>
          DEFAULT_SAFE_HANDS_FREE_LICENSES.some((allowed) => allowed.toLowerCase() === l.toLowerCase()),
        )
    : base.allowedLicenses;

  return {
    schema_version: 1,
    enabled: typeof raw.enabled === 'boolean' ? raw.enabled : base.enabled,
    maxRamDeltaMb: clampedRam,
    allowedLicenses: allowedLicenses.length > 0 ? allowedLicenses : base.allowedLicenses,
    autoApplyZeroRamSkillsAndMcps:
      typeof raw.autoApplyZeroRamSkillsAndMcps === 'boolean'
        ? raw.autoApplyZeroRamSkillsAndMcps
        : base.autoApplyZeroRamSkillsAndMcps,
    autoApplyBenchmarkPassedSwaps:
      typeof raw.autoApplyBenchmarkPassedSwaps === 'boolean'
        ? raw.autoApplyBenchmarkPassedSwaps
        : base.autoApplyBenchmarkPassedSwaps,
    // Always enforced — cannot be disabled by API callers
    autoRollbackOnHealthFailure: true,
    lockedBoundaries: { ...SAFE_HANDS_FREE_LOCKED_BOUNDARIES },
    updatedAt: typeof raw.updatedAt === 'string' && raw.updatedAt ? raw.updatedAt : base.updatedAt,
    lastAutoApplyAt: typeof raw.lastAutoApplyAt === 'string' ? raw.lastAutoApplyAt : null,
    totals: {
      autoAppliedCount: Math.max(0, Math.floor(Number(raw.totals?.autoAppliedCount ?? 0) || 0)),
      autoRolledBackCount: Math.max(0, Math.floor(Number(raw.totals?.autoRolledBackCount ?? 0) || 0)),
      heldForHumanCount: Math.max(0, Math.floor(Number(raw.totals?.heldForHumanCount ?? 0) || 0)),
    },
  };
}

export function isPermissiveLicenseAllowed(license: string, allowedLicenses: readonly string[]): boolean {
  const normalized = (license || '').trim().toLowerCase();
  if (!normalized || normalized === 'unknown' || normalized === 'none' || normalized === 'proprietary') {
    return false;
  }
  return allowedLicenses.some((allowed) => allowed.toLowerCase() === normalized);
}

export function detectProposalHardLocks(
  entry: ProjectEntry | null | undefined,
  proposal: AutonomousUpgradeProposal,
): Pick<
  SafeHandsFreeEligibilityContext,
  'hasSecurityFindings' | 'requiresVaultSecrets' | 'touchesLiveHostConfig' | 'touchesSecurityPolicy'
> {
  const securityFlags = Array.isArray(entry?.security_flags) ? entry.security_flags : [];
  const hasSecurityFindings = Boolean(entry?.risk_flag) || securityFlags.length > 0;

  const skillText = entry?.graft?.skill_md ?? '';
  const headerValues = entry?.graft?.server_entry?.headers
    ? Object.values(entry.graft.server_entry.headers).join(' ')
    : '';
  const notesText = `${entry?.notes ?? ''} ${proposal.title} ${proposal.evidence.join(' ')}`;

  const requiresVaultSecrets =
    /vault:\/\//i.test(skillText) ||
    /vault:\/\//i.test(headerValues) ||
    /\b(api[_\s-]?key|secret|token)\s+required\b/i.test(notesText);

  const touchesLiveHostConfig =
    /\b(sync-host\.ps1|host\s+config|windows\s+registry|live\s+host\s+sync)\b/i.test(notesText) ||
    entry?.graft?.kind === 'ollama_dir';

  const touchesSecurityPolicy =
    /\b(security\s+policy|policy\s+override|disable\s+firewall|bypass\s+quarantine)\b/i.test(notesText);

  return {
    hasSecurityFindings,
    requiresVaultSecrets,
    touchesLiveHostConfig,
    touchesSecurityPolicy,
  };
}

export function evaluateSafeHandsFreeEligibility(
  proposal: AutonomousUpgradeProposal,
  config: SafeHandsFreeConfig,
  context: SafeHandsFreeEligibilityContext = {},
): SafeHandsFreeEligibilityDecision {
  const reasons: string[] = [];
  const checksPassed: string[] = [];
  let blockedByHardLock = false;

  if (!config.enabled) {
    return {
      proposalId: proposal.id,
      targetName: proposal.targetName,
      eligible: false,
      decision: 'hold_for_human',
      blockedByHardLock: false,
      reasons: ['Safe Hands-Free Mode is paused; human approval required.'],
      checksPassed,
    };
  }

  if (proposal.status !== 'pending') {
    return {
      proposalId: proposal.id,
      targetName: proposal.targetName,
      eligible: false,
      decision: 'hold_for_human',
      blockedByHardLock: false,
      reasons: [`Proposal status is "${proposal.status}", not pending.`],
      checksPassed,
    };
  }

  if (context.killSwitchActive) {
    return {
      proposalId: proposal.id,
      targetName: proposal.targetName,
      eligible: false,
      decision: 'hold_for_human',
      blockedByHardLock: true,
      reasons: ['Kill Switch is active — all autonomous execution is halted.'],
      checksPassed,
    };
  }

  // Hard-locked boundaries (cannot be bypassed in Safe Hands-Free Mode)
  if (context.hasSecurityFindings) {
    blockedByHardLock = true;
    reasons.push('Hard Lock: security risk flag detected — requires explicit human review.');
  } else {
    checksPassed.push('security_clean');
  }

  if (context.requiresVaultSecrets) {
    blockedByHardLock = true;
    reasons.push('Hard Lock: candidate references vault:// credentials — requires explicit human approval.');
  } else {
    checksPassed.push('no_vault_secrets');
  }

  if (context.touchesLiveHostConfig) {
    blockedByHardLock = true;
    reasons.push('Hard Lock: touches live Windows host config — requires explicit human approval.');
  } else {
    checksPassed.push('no_live_host_config');
  }

  if (context.touchesSecurityPolicy) {
    blockedByHardLock = true;
    reasons.push('Hard Lock: modifies security policy — requires explicit human approval.');
  } else {
    checksPassed.push('no_security_policy_edit');
  }

  if (context.staticScanPassed === false) {
    blockedByHardLock = true;
    reasons.push('Hard Lock: static quarantine scan did not pass.');
  } else {
    checksPassed.push('static_scan_passed');
  }

  // License gate
  if (!isPermissiveLicenseAllowed(proposal.license, config.allowedLicenses)) {
    blockedByHardLock = true;
    reasons.push(
      `Hard Lock: license "${proposal.license || 'Unknown'}" is outside permissive allowlist (${config.allowedLicenses.join(', ')}).`,
    );
  } else {
    checksPassed.push(`license_${proposal.license.toLowerCase()}`);
  }

  // RAM budget gate
  if (typeof context.freeRamGb === 'number' && context.freeRamGb < SAFE_HANDS_FREE_MIN_FREE_RAM_GB) {
    reasons.push(
      `Host free RAM (${context.freeRamGb.toFixed(2)} GB) is below ${SAFE_HANDS_FREE_MIN_FREE_RAM_GB} GB safety floor.`,
    );
  } else {
    checksPassed.push('host_ram_floor_ok');
  }

  if (proposal.ramDeltaMb > config.maxRamDeltaMb) {
    reasons.push(
      `RAM delta (+${proposal.ramDeltaMb} MB) exceeds Safe Hands-Free cap (${config.maxRamDeltaMb} MB).`,
    );
  } else {
    checksPassed.push(`ram_delta_within_${config.maxRamDeltaMb}mb`);
  }

  // Proposal-type gate
  if (proposal.type === 'swap_upgrade') {
    if (!config.autoApplyBenchmarkPassedSwaps) {
      reasons.push('Auto-applying benchmark-passed swaps is disabled in Safe Hands-Free settings.');
    } else if (context.benchmarkPassed !== true) {
      reasons.push('Swap upgrade requires a passing empirical benchmark before Safe Hands-Free auto-apply.');
    } else {
      checksPassed.push('benchmark_passed');
    }
  } else {
    if (!config.autoApplyZeroRamSkillsAndMcps) {
      reasons.push('Auto-applying skills and free MCPs is disabled in Safe Hands-Free settings.');
    } else {
      checksPassed.push('safe_skill_or_mcp_type');
    }
  }

  const eligible = reasons.length === 0;
  return {
    proposalId: proposal.id,
    targetName: proposal.targetName,
    eligible,
    decision: eligible ? 'auto_apply' : 'hold_for_human',
    blockedByHardLock,
    reasons,
    checksPassed,
  };
}

export function verifyPostApplyHealth(input: {
  targetCanonicalId: string;
  runtimeState: WorkspaceRuntimeState;
  entry?: ProjectEntry | null;
  killSwitchActive?: boolean;
  maxActiveStdioMcps?: number;
  simulateFailure?: boolean;
}): PostApplyHealthResult {
  const checksPassed: string[] = [];

  if (input.simulateFailure) {
    return {
      healthy: false,
      checksPassed,
      failureReason: 'Post-apply health verification failed (rollback drill triggered).',
    };
  }

  if (input.killSwitchActive) {
    return {
      healthy: false,
      checksPassed,
      failureReason: 'Kill Switch became active during verification.',
    };
  }
  checksPassed.push('kill_switch_clear');

  if (!input.runtimeState.approvedIds.includes(input.targetCanonicalId)) {
    return {
      healthy: false,
      checksPassed,
      failureReason: `Applied capability "${input.targetCanonicalId}" not found in runtime approvedIds.`,
    };
  }
  checksPassed.push('runtime_state_recorded');

  const maxStdio = input.maxActiveStdioMcps ?? 5;
  const activeStdioCount = Object.values(input.runtimeState.mcpServers ?? {}).filter(
    (srv) => srv.type === 'stdio' && !srv.hibernatedAt,
  ).length;
  if (activeStdioCount > maxStdio) {
    return {
      healthy: false,
      checksPassed,
      failureReason: `Active stdio MCP count (${activeStdioCount}) exceeded cap (${maxStdio}).`,
    };
  }
  checksPassed.push(`stdio_cap_ok_${activeStdioCount}_of_${maxStdio}`);

  if (input.entry?.risk_flag || (input.entry?.security_flags?.length ?? 0) > 0) {
    return {
      healthy: false,
      checksPassed,
      failureReason: 'Security flag present on applied capability.',
    };
  }
  checksPassed.push('post_apply_security_clean');

  return {
    healthy: true,
    checksPassed,
  };
}
