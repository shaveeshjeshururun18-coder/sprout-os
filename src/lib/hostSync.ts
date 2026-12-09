import type { GraftReceipt } from './types';
import { auditSecretsInObject } from './governance';
import { sha256HexSync } from './sha256';

export type IdeSyncTargetId = 'gemini' | 'claude' | 'cursor' | 'vscode';

export interface IdeSyncTargetSpec {
  id: IdeSyncTargetId;
  label: string;
  targetDir: string;
  mcpFilename: string;
  skillsSubdir: string;
}

export const IDE_SYNC_TARGETS: readonly IdeSyncTargetSpec[] = [
  {
    id: 'gemini',
    label: 'Gemini CLI',
    targetDir: 'C:\\Users\\HP\\.gemini\\config',
    mcpFilename: 'mcp_config.json',
    skillsSubdir: 'skills',
  },
  {
    id: 'claude',
    label: 'Claude Code',
    targetDir: 'C:\\Users\\HP\\.claude',
    mcpFilename: 'mcp_config.json',
    skillsSubdir: 'skills',
  },
  {
    id: 'cursor',
    label: 'Cursor IDE',
    targetDir: 'C:\\Users\\HP\\.cursor',
    mcpFilename: 'mcp.json',
    skillsSubdir: 'skills',
  },
  {
    id: 'vscode',
    label: 'VS Code Copilot',
    targetDir: 'C:\\Users\\HP\\.vscode',
    mcpFilename: 'mcp.json',
    skillsSubdir: 'skills',
  },
] as const;

export interface HostSyncArtifact {
  relativePath: string;
  targetPath: string;
  content: string;
  kind: 'mcp_config' | 'skill';
  approved: boolean;
  receiptId: string | null;
  statusLabel: 'approved' | 'unapproved';
  diffStatus: 'added' | 'modified' | 'unchanged';
  digest: string;
  digestAlgorithm: 'sha256';
}

export interface LastHostSyncManifest {
  syncedAt: string;
  targetDir: string;
  files: Record<string, string>;
}

export interface HostSyncPlan {
  targetDir: string;
  backupDir: string;
  targets: Array<{ id: string; label: string; targetDir: string; mcpFilename: string }>;
  approvedCount: number;
  skippedUnapprovedCount: number;
  activeReceiptIds: string[];
  secretsClean: boolean;
  flaggedPaths: string[];
  artifacts: HostSyncArtifact[];
  installScript: string;
  rollbackScript: string;
  dryRunCommand: string;
  applyCommand: string;
  autoDetectCommand: string;
}

function escapePowerShellSingleQuoted(value: string): string {
  return value.replace(/'/g, "''");
}

function joinWindowsPath(base: string, rel: string): string {
  const cleanBase = base.replace(/[\\/]+$/, '');
  const cleanRel = rel.replace(/^[\\/]+/, '').replace(/\//g, '\\');
  return `${cleanBase}\\${cleanRel}`;
}

function computeArtifactSha256(str: string): string {
  return sha256HexSync(str);
}

export function resolveIdeSyncTargets(
  targetIds?: string[],
  primaryTargetDir?: string,
): Array<{ id: string; label: string; targetDir: string; mcpFilename: string }> {
  const cleanPrimary = (primaryTargetDir || '').trim() || IDE_SYNC_TARGETS[0].targetDir;
  const requested = Array.isArray(targetIds) && targetIds.length > 0 ? targetIds : ['gemini'];
  const seen = new Set<string>();
  const resolved: Array<{ id: string; label: string; targetDir: string; mcpFilename: string }> = [];

  for (const rawId of requested) {
    const id = String(rawId).trim().toLowerCase();
    if (!id || seen.has(id)) continue;
    const spec = IDE_SYNC_TARGETS.find((t) => t.id === id);
    if (!spec) continue;
    seen.add(id);
    resolved.push({
      id: spec.id,
      label: spec.label,
      targetDir: spec.id === 'gemini' ? cleanPrimary : spec.targetDir,
      mcpFilename: spec.mcpFilename,
    });
  }

  if (resolved.length === 0) {
    resolved.push({
      id: 'gemini',
      label: 'Gemini CLI',
      targetDir: cleanPrimary,
      mcpFilename: 'mcp_config.json',
    });
  }
  return resolved;
}

export function buildStandaloneSyncPs1(
  defaultTargetDir = 'C:\\Users\\HP\\.gemini\\config',
  defaultTargetIds: string[] = ['gemini'],
): string {
  const escapedTarget = escapePowerShellSingleQuoted(defaultTargetDir);
  const validDefaults = resolveIdeSyncTargets(defaultTargetIds, defaultTargetDir).map((t) => `'${t.id}'`);
  const targetsLiteral = `@(${validDefaults.join(', ')})`;

  return `<#
.SYNOPSIS
  Sprout-OS Multi-IDE Windows Host Sync Bridge (Approved Artifacts + DPAPI Vault Resolution)
.DESCRIPTION
  Safely syncs approved docs/discovery/skills/ and secret-free docs/discovery/mcp_config.json
  into one or more Windows IDE agent folders (Gemini CLI, Claude Code, Cursor IDE, VS Code)
  after creating a per-target timestamped backup under _backups/.
#>
param(
  [string]$WorkspaceDir = "",
  [string]$TargetDir = '${escapedTarget}',
  [string[]]$Targets = ${targetsLiteral},
  [switch]$AutoDetect,
  [switch]$DryRun,
  [switch]$ResolveVault,
  [string]$Rollback = ""
)

$ErrorActionPreference = 'Stop'
if (-not $WorkspaceDir) {
  $WorkspaceDir = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
}

$UserHome = $env:USERPROFILE
if (-not $UserHome) { $UserHome = "C:\\Users\\HP" }

$TargetProfiles = @{
  gemini = @{ Label = "Gemini CLI"; Dir = $TargetDir; McpFile = "mcp_config.json" }
  claude = @{ Label = "Claude Code"; Dir = (Join-Path $UserHome ".claude"); McpFile = "mcp_config.json" }
  cursor = @{ Label = "Cursor IDE"; Dir = (Join-Path $UserHome ".cursor"); McpFile = "mcp.json" }
  vscode = @{ Label = "VS Code Copilot"; Dir = (Join-Path $UserHome ".vscode"); McpFile = "mcp.json" }
}

$ActiveTargets = @()
if ($AutoDetect) {
  foreach ($k in @("gemini", "claude", "cursor", "vscode")) {
    $prof = $TargetProfiles[$k]
    if ($k -eq "gemini" -or (Test-Path $prof.Dir)) {
      $ActiveTargets += @{ Id = $k; Label = $prof.Label; Dir = $prof.Dir; McpFile = $prof.McpFile }
    }
  }
} else {
  foreach ($rawId in $Targets) {
    $k = "$rawId".Trim().ToLower()
    if ($TargetProfiles.ContainsKey($k)) {
      $prof = $TargetProfiles[$k]
      $ActiveTargets += @{ Id = $k; Label = $prof.Label; Dir = $prof.Dir; McpFile = $prof.McpFile }
    }
  }
}
if ($ActiveTargets.Count -eq 0) {
  $ActiveTargets += @{ Id = "gemini"; Label = "Gemini CLI"; Dir = $TargetDir; McpFile = "mcp_config.json" }
}

$DiscoveryDir = Join-Path $WorkspaceDir "docs\\discovery"

if ($Rollback) {
  foreach ($T in $ActiveTargets) {
    $BackupBase = Join-Path $T.Dir "_backups"
    if (!(Test-Path $BackupBase)) {
      Write-Host "Skipping $($T.Label): no backup directory found under $BackupBase"
      continue
    }
    $Chosen = if ($Rollback -eq "latest") {
      Get-ChildItem -Path $BackupBase -Directory | Sort-Object Name -Descending | Select-Object -First 1
    } else {
      Get-Item -Path (Join-Path $BackupBase $Rollback) -ErrorAction SilentlyContinue
    }
    if (-not $Chosen) {
      Write-Host "Skipping $($T.Label): matching backup '$Rollback' not found"
      continue
    }
    $bakMcp = Join-Path $Chosen.FullName $T.McpFile
    if (Test-Path $bakMcp) {
      Copy-Item -Force $bakMcp (Join-Path $T.Dir $T.McpFile)
    }
    $bakSkills = Join-Path $Chosen.FullName "skills"
    if (Test-Path $bakSkills) {
      $destSkills = Join-Path $T.Dir "skills"
      if (!(Test-Path $destSkills)) { New-Item -ItemType Directory -Force -Path $destSkills | Out-Null }
      Copy-Item -Recurse -Force (Join-Path $bakSkills "*") $destSkills
    }
    Write-Host "Rolled back $($T.Label) ($($T.Dir)) from backup $($Chosen.FullName)"
  }
  exit 0
}

$StatePath = Join-Path $DiscoveryDir "runtime_state.json"
if (!(Test-Path $StatePath)) { throw "Missing runtime_state.json at $StatePath" }
$RuntimeState = Get-Content -Raw -Encoding UTF8 $StatePath | ConvertFrom-Json
$ApprovedSkills = @($RuntimeState.graftedSkills)

$SrcMcp = Join-Path $DiscoveryDir "mcp_config.json"
$SrcSkillsDir = Join-Path $DiscoveryDir "skills"
$Stamp = Get-Date -Format "yyyyMMdd-HHmmss"

$Planned = @()
if (Test-Path $SrcMcp) { $Planned += "mcp_config.json" }
foreach ($slug in $ApprovedSkills) {
  $sf = Join-Path (Join-Path $SrcSkillsDir $slug) "SKILL.md"
  if (Test-Path $sf) { $Planned += "skills\\$slug\\SKILL.md" }
}

if ($DryRun) {
  foreach ($T in $ActiveTargets) {
    $BackupDir = Join-Path (Join-Path $T.Dir "_backups") $Stamp
    Write-Host "[DryRun] Target [$($T.Id)] $($T.Label): $($T.Dir) (MCP: $($T.McpFile))"
    Write-Host "[DryRun] BackupDir: $BackupDir"
    foreach ($p in $Planned) { Write-Host "[DryRun] Would sync: $p" }
  }
  exit 0
}

# Resolve vault:// placeholders once in memory if requested (never written back to workspace)
$ResolvedMcpContent = $null
if (Test-Path $SrcMcp) {
  $ResolvedMcpContent = Get-Content -Raw -Encoding UTF8 $SrcMcp
  if ($ResolveVault) {
    $VaultDir = Join-Path $env:LOCALAPPDATA "SproutOS"
    $VaultPath = Join-Path $VaultDir "vault.clixml"
    $VaultMap = @{}
    if (Test-Path $VaultPath) {
      try { $VaultMap = Import-Clixml -Path $VaultPath } catch { $VaultMap = @{} }
    }
    $Matches = [regex]::Matches($ResolvedMcpContent, 'vault://([A-Za-z0-9_]+)') | ForEach-Object { $_.Groups[1].Value } | Select-Object -Unique
    foreach ($KeyName in $Matches) {
      $ResolvedVal = [Environment]::GetEnvironmentVariable($KeyName, 'Process')
      if (-not $ResolvedVal) { $ResolvedVal = [Environment]::GetEnvironmentVariable($KeyName, 'User') }
      if (-not $ResolvedVal -and $VaultMap.ContainsKey($KeyName)) {
        $Bstr = [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($VaultMap[$KeyName])
        try { $ResolvedVal = [System.Runtime.InteropServices.Marshal]::PtrToStringAuto($Bstr) } finally { [System.Runtime.InteropServices.Marshal]::ZeroFreeBSTR($Bstr) }
      }
      if (-not $ResolvedVal) {
        $Sec = Read-Host -Prompt "Enter secret for vault://$KeyName" -AsSecureString
        if ($Sec.Length -gt 0) {
          if (!(Test-Path $VaultDir)) { New-Item -ItemType Directory -Force -Path $VaultDir | Out-Null }
          $VaultMap[$KeyName] = $Sec
          $VaultMap | Export-Clixml -Path $VaultPath
          $Bstr = [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($Sec)
          try { $ResolvedVal = [System.Runtime.InteropServices.Marshal]::PtrToStringAuto($Bstr) } finally { [System.Runtime.InteropServices.Marshal]::ZeroFreeBSTR($Bstr) }
        }
      }
      if ($ResolvedVal) {
        $ResolvedMcpContent = $ResolvedMcpContent.Replace("vault://$KeyName", $ResolvedVal)
      }
    }
  }
}

$ManifestFiles = @{}
$SyncedTargets = @()

foreach ($T in $ActiveTargets) {
  $BackupDir = Join-Path (Join-Path $T.Dir "_backups") $Stamp
  New-Item -ItemType Directory -Force -Path $T.Dir | Out-Null
  New-Item -ItemType Directory -Force -Path $BackupDir | Out-Null

  # Per-target timestamped backup before modifying host config
  $DestMcp = Join-Path $T.Dir $T.McpFile
  if (Test-Path $DestMcp) {
    Copy-Item -Force $DestMcp (Join-Path $BackupDir $T.McpFile)
  }
  $DestSkillsRoot = Join-Path $T.Dir "skills"
  if (Test-Path $DestSkillsRoot) {
    New-Item -ItemType Directory -Force -Path (Join-Path $BackupDir "skills") | Out-Null
    Copy-Item -Recurse -Force (Join-Path $DestSkillsRoot "*") (Join-Path $BackupDir "skills") -ErrorAction SilentlyContinue
  }

  if ($null -ne $ResolvedMcpContent) {
    Set-Content -Encoding UTF8 -Path $DestMcp -Value $ResolvedMcpContent
    $ManifestFiles["mcp_config.json"] = (Get-FileHash -Algorithm SHA256 $SrcMcp).Hash
  }

  foreach ($slug in $ApprovedSkills) {
    $srcSkill = Join-Path (Join-Path $SrcSkillsDir $slug) "SKILL.md"
    if (Test-Path $srcSkill) {
      $destSkillDir = Join-Path $DestSkillsRoot $slug
      New-Item -ItemType Directory -Force -Path $destSkillDir | Out-Null
      Copy-Item -Force $srcSkill (Join-Path $destSkillDir "SKILL.md")
      $ManifestFiles["skills/$slug/SKILL.md"] = (Get-FileHash -Algorithm SHA256 $srcSkill).Hash
    }
  }

  $SyncedTargets += @{ id = $T.Id; label = $T.Label; targetDir = $T.Dir; backupDir = $BackupDir }
  Write-Host "Synced $($Planned.Count) approved file(s) to $($T.Label) at $($T.Dir) (backup: $BackupDir)"
}

$SyncManifest = @{
  syncedAt = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
  targetDir = $ActiveTargets[0].Dir
  targets = $SyncedTargets
  files = $ManifestFiles
} | ConvertTo-Json -Depth 5
Set-Content -Encoding UTF8 -Path (Join-Path $DiscoveryDir "last_host_sync.json") -Value $SyncManifest
`;
}

export function buildHostSyncPlan(opts: {
  targetDir: string;
  targetIds?: string[];
  mcpConfigJson: string;
  skills: Array<{ slug: string; skillMd: string }>;
  receipts: GraftReceipt[];
  lastManifest?: LastHostSyncManifest | null;
  timestampTag?: string;
}): HostSyncPlan {
  const targetDir = opts.targetDir.trim() || 'C:\\Users\\HP\\.gemini\\config';
  const resolvedTargets = resolveIdeSyncTargets(opts.targetIds, targetDir);
  const primaryTarget = resolvedTargets[0];
  const tag =
    opts.timestampTag ||
    new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const backupDir = joinWindowsPath(primaryTarget.targetDir, `_backups\\${tag}`);

  const activeReceipts = opts.receipts.filter(
    (r) => r.status !== 'rolled_back' && r.status !== 'drift_locked',
  );

  let parsedMcp: unknown = {};
  try {
    parsedMcp = JSON.parse(opts.mcpConfigJson);
  } catch {
    parsedMcp = opts.mcpConfigJson;
  }
  const mcpSecretCheck = auditSecretsInObject(parsedMcp, 'mcp_config.json');
  const receiptSecretCheck = auditSecretsInObject(activeReceipts, 'receipts');
  const flaggedPaths = [...mcpSecretCheck.flaggedPaths, ...receiptSecretCheck.flaggedPaths];
  const secretsClean = flaggedPaths.length === 0;

  const mcpReceipt = activeReceipts.find((r) =>
    r.installed_paths.some((p) => p.includes('mcp_config.json')),
  );

  const prevFiles = opts.lastManifest?.files ?? {};
  const computeDiff = (relPath: string, digest: string): 'added' | 'modified' | 'unchanged' => {
    if (!(relPath in prevFiles)) return 'added';
    return String(prevFiles[relPath] || '').trim().toLowerCase() === digest.toLowerCase()
      ? 'unchanged'
      : 'modified';
  };

  const mcpDigest = computeArtifactSha256(opts.mcpConfigJson);
  const artifacts: HostSyncArtifact[] = [
    {
      relativePath: 'mcp_config.json',
      targetPath: joinWindowsPath(primaryTarget.targetDir, primaryTarget.mcpFilename),
      content: opts.mcpConfigJson,
      kind: 'mcp_config',
      approved: activeReceipts.length > 0 || Boolean(mcpReceipt),
      receiptId: mcpReceipt?.receipt_id ?? activeReceipts[0]?.receipt_id ?? null,
      statusLabel: activeReceipts.length > 0 || Boolean(mcpReceipt) ? 'approved' : 'unapproved',
      diffStatus: computeDiff('mcp_config.json', mcpDigest),
      digest: mcpDigest,
      digestAlgorithm: 'sha256',
    },
  ];

  for (const skill of opts.skills) {
    const receipt = activeReceipts.find((r) =>
      r.installed_paths.some((p) => p.includes(`skills/${skill.slug}/`)),
    );
    const relPath = `skills/${skill.slug}/SKILL.md`;
    const skillDigest = computeArtifactSha256(skill.skillMd);
    artifacts.push({
      relativePath: relPath,
      targetPath: joinWindowsPath(primaryTarget.targetDir, `skills\\${skill.slug}\\SKILL.md`),
      content: skill.skillMd,
      kind: 'skill',
      approved: Boolean(receipt),
      receiptId: receipt?.receipt_id ?? null,
      statusLabel: receipt ? 'approved' : 'unapproved',
      diffStatus: computeDiff(relPath, skillDigest),
      digest: skillDigest,
      digestAlgorithm: 'sha256',
    });
  }

  const approved = artifacts.filter((a) => a.approved);
  const psLines: string[] = [
    '# Sprout-OS Multi-IDE Windows Host Sync Script (Approved Receipts Only)',
    `$ErrorActionPreference = 'Stop'`,
    '',
  ];

  for (const tgt of resolvedTargets) {
    const tgtBackup = joinWindowsPath(tgt.targetDir, `_backups\\${tag}`);
    psLines.push(`# Target: ${tgt.label} (${tgt.id})`);
    psLines.push(`$TargetRoot = '${escapePowerShellSingleQuoted(tgt.targetDir)}'`);
    psLines.push(`$BackupRoot = '${escapePowerShellSingleQuoted(tgtBackup)}'`);
    psLines.push(`New-Item -ItemType Directory -Force -Path $TargetRoot | Out-Null`);
    psLines.push(`New-Item -ItemType Directory -Force -Path $BackupRoot | Out-Null`);
    for (const art of approved) {
      const relWin =
        art.kind === 'mcp_config' ? tgt.mcpFilename : art.relativePath.replace(/\//g, '\\');
      psLines.push(`# ${art.relativePath} -> ${relWin} (receipt: ${art.receiptId ?? 'runtime'})`);
      psLines.push(`$dest = Join-Path $TargetRoot '${escapePowerShellSingleQuoted(relWin)}'`);
      psLines.push(`$destDir = Split-Path -Parent $dest`);
      psLines.push(`if (!(Test-Path $destDir)) { New-Item -ItemType Directory -Force -Path $destDir | Out-Null }`);
      psLines.push(
        `if (Test-Path $dest) { $bak = Join-Path $BackupRoot '${escapePowerShellSingleQuoted(relWin)}'; $bakDir = Split-Path -Parent $bak; if (!(Test-Path $bakDir)) { New-Item -ItemType Directory -Force -Path $bakDir | Out-Null }; Copy-Item -Force $dest $bak }`,
      );
      psLines.push(`@'`);
      psLines.push(art.content.replace(/@'/g, "@ '").replace(/'@/g, "' @"));
      psLines.push(`'@ | Set-Content -Encoding UTF8 -Path $dest`);
    }
    psLines.push(`Write-Host "Synced ${approved.length} approved file(s) to ${tgt.label} ($TargetRoot)"`);
    psLines.push('');
  }

  const rollbackLines: string[] = [
    '# Sprout-OS Multi-IDE Host Rollback Script',
    `$ErrorActionPreference = 'Stop'`,
  ];
  for (const tgt of resolvedTargets) {
    const tgtBackup = joinWindowsPath(tgt.targetDir, `_backups\\${tag}`);
    rollbackLines.push(`# Restore ${tgt.label}`);
    rollbackLines.push(`$TargetRoot = '${escapePowerShellSingleQuoted(tgt.targetDir)}'`);
    rollbackLines.push(`$BackupRoot = '${escapePowerShellSingleQuoted(tgtBackup)}'`);
    rollbackLines.push(`if (Test-Path $BackupRoot) {`);
    rollbackLines.push(`  Get-ChildItem -Path $BackupRoot -Recurse -File | ForEach-Object {`);
    rollbackLines.push(`    $rel = $_.FullName.Substring($BackupRoot.Length).TrimStart('\\')`);
    rollbackLines.push(`    $dest = Join-Path $TargetRoot $rel`);
    rollbackLines.push(`    $destDir = Split-Path -Parent $dest`);
    rollbackLines.push(`    if (!(Test-Path $destDir)) { New-Item -ItemType Directory -Force -Path $destDir | Out-Null }`);
    rollbackLines.push(`    Copy-Item -Force $_.FullName $dest`);
    rollbackLines.push(`  }`);
    rollbackLines.push(`  Write-Host "Restored ${tgt.label} from $BackupRoot"`);
    rollbackLines.push(`}`);
  }

  const targetsFlag = resolvedTargets.map((t) => `'${t.id}'`).join(',');

  return {
    targetDir: primaryTarget.targetDir,
    backupDir,
    targets: resolvedTargets,
    approvedCount: approved.length,
    skippedUnapprovedCount: artifacts.length - approved.length,
    activeReceiptIds: activeReceipts.map((r) => r.receipt_id),
    secretsClean,
    flaggedPaths,
    artifacts,
    installScript: `${psLines.join('\n')}\n`,
    rollbackScript: `${rollbackLines.join('\n')}\n`,
    dryRunCommand: `powershell -ExecutionPolicy Bypass -File .\\scripts\\sync-host.ps1 -TargetDir "${targetDir}" -Targets ${targetsFlag} -DryRun`,
    applyCommand: `powershell -ExecutionPolicy Bypass -File .\\scripts\\sync-host.ps1 -TargetDir "${targetDir}" -Targets ${targetsFlag} -ResolveVault`,
    autoDetectCommand: `powershell -ExecutionPolicy Bypass -File .\\scripts\\sync-host.ps1 -TargetDir "${targetDir}" -AutoDetect -ResolveVault`,
  };
}
