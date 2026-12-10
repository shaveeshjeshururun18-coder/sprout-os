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

export interface HostSyncBackupManifest {
  version: 1;
  stamp: string;
  targetId: string;
  mcpFile: string;
  hadMcpFile: boolean;
  preExistingSkills: string[];
  addedFiles: string[];
  backupHashes: Record<string, string>;
}

export interface HostSyncRollbackPlan {
  ok: boolean;
  reason?: string;
  normalizedTag?: string;
  filesToRestore: string[];
  filesToRemove: string[];
  verifiedHashes: number;
  failedHashes: string[];
}

const VALID_ROLLBACK_TAG_RE = /^(latest|[0-9]{8}-[0-9]{6}(?:-[A-Za-z0-9_-]{1,24})?)$/;
const SHA256_HEX_RE = /^[0-9a-f]{64}$/;

export function validateHostSyncRollbackTag(rawTag: string): {
  ok: boolean;
  normalized?: string;
  reason?: string;
} {
  const tag = String(rawTag ?? '').trim();
  if (!tag) {
    return { ok: false, reason: 'Rollback tag is required.' };
  }
  if (
    tag.includes('..') ||
    tag.includes('/') ||
    tag.includes('\\') ||
    tag.includes(':') ||
    tag.includes('\0')
  ) {
    return { ok: false, reason: `Rollback tag '${tag}' contains disallowed path characters.` };
  }
  if (!VALID_ROLLBACK_TAG_RE.test(tag)) {
    return {
      ok: false,
      reason: `Rollback tag '${tag}' must be 'latest' or a valid backup timestamp (yyyyMMdd-HHmmss).`,
    };
  }
  return { ok: true, normalized: tag };
}

export function isSafeHostSyncRelativePath(rawRelPath: string): boolean {
  const normalized = String(rawRelPath ?? '').trim().replace(/\\/g, '/');
  if (!normalized || normalized.includes('\0')) return false;
  if (normalized.startsWith('/') || /^[A-Za-z]:/.test(normalized)) return false;
  const segments = normalized.split('/');
  if (segments.some((seg) => !seg || seg === '.' || seg === '..')) return false;
  if (segments[0].toLowerCase() === '_backups') return false;
  return true;
}

export function planHostSyncRollback(opts: {
  rollbackTag: string;
  manifest: HostSyncBackupManifest | null;
  actualBackupHashes: Record<string, string>;
}): HostSyncRollbackPlan {
  const tagCheck = validateHostSyncRollbackTag(opts.rollbackTag);
  if (!tagCheck.ok) {
    return {
      ok: false,
      reason: tagCheck.reason,
      filesToRestore: [],
      filesToRemove: [],
      verifiedHashes: 0,
      failedHashes: [],
    };
  }

  const manifest = opts.manifest;
  if (
    !manifest ||
    manifest.version !== 1 ||
    !manifest.backupHashes ||
    typeof manifest.backupHashes !== 'object' ||
    !Array.isArray(manifest.addedFiles)
  ) {
    return {
      ok: false,
      reason: 'Missing or invalid backup_manifest.json; refusing unverified rollback.',
      normalizedTag: tagCheck.normalized,
      filesToRestore: [],
      filesToRemove: [],
      verifiedHashes: 0,
      failedHashes: [],
    };
  }

  const normalizedActual = new Map<string, string>();
  for (const [k, v] of Object.entries(opts.actualBackupHashes || {})) {
    normalizedActual.set(k.replace(/\\/g, '/'), String(v ?? '').trim().toLowerCase());
  }

  const backupEntries = Object.entries(manifest.backupHashes);
  const filesToRestore: string[] = [];
  const failedHashes: string[] = [];

  for (const [rawRel, rawExpected] of backupEntries) {
    const rel = rawRel.replace(/\\/g, '/');
    if (!isSafeHostSyncRelativePath(rel)) {
      return {
        ok: false,
        reason: `Unsafe backup relative path '${rawRel}' in backup_manifest.json.`,
        normalizedTag: tagCheck.normalized,
        filesToRestore: [],
        filesToRemove: [],
        verifiedHashes: 0,
        failedHashes: [rel],
      };
    }
    const expected = String(rawExpected ?? '').trim().toLowerCase();
    const actual = normalizedActual.get(rel);
    if (!SHA256_HEX_RE.test(expected) || !actual || actual !== expected) {
      failedHashes.push(rel);
    } else {
      filesToRestore.push(rel);
    }
  }

  if (failedHashes.length > 0) {
    return {
      ok: false,
      reason: `Backup integrity verification failed for ${failedHashes.length} file(s); host files left untouched.`,
      normalizedTag: tagCheck.normalized,
      filesToRestore: [],
      filesToRemove: [],
      verifiedHashes: filesToRestore.length,
      failedHashes: failedHashes.sort(),
    };
  }

  const restoreSet = new Set(filesToRestore);
  const removeSet = new Set<string>();
  for (const rawAdded of manifest.addedFiles) {
    const rel = String(rawAdded ?? '').trim().replace(/\\/g, '/');
    if (!isSafeHostSyncRelativePath(rel)) {
      return {
        ok: false,
        reason: `Unsafe addedFiles path '${rawAdded}' in backup_manifest.json.`,
        normalizedTag: tagCheck.normalized,
        filesToRestore: [],
        filesToRemove: [],
        verifiedHashes: filesToRestore.length,
        failedHashes: [],
      };
    }
    if (!restoreSet.has(rel)) {
      removeSet.add(rel);
    }
  }

  if (manifest.hadMcpFile === false && manifest.mcpFile && isSafeHostSyncRelativePath(manifest.mcpFile)) {
    const mcpRel = manifest.mcpFile.replace(/\\/g, '/');
    if (!restoreSet.has(mcpRel)) {
      removeSet.add(mcpRel);
    }
  }

  return {
    ok: true,
    normalizedTag: tagCheck.normalized,
    filesToRestore: filesToRestore.sort(),
    filesToRemove: Array.from(removeSet).sort(),
    verifiedHashes: filesToRestore.length,
    failedHashes: [],
  };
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

function Test-SafeSyncRelPath([string]$RelPath) {
  if ([string]::IsNullOrWhiteSpace($RelPath)) { return $false }
  $norm = $RelPath.Replace('\', '/')
  if ($norm.StartsWith('/') -or $norm -match '^[A-Za-z]:' -or $norm.Contains([char]0)) { return $false }
  $parts = $norm.Split('/')
  foreach ($part in $parts) {
    if ([string]::IsNullOrEmpty($part) -or $part -eq '.' -or $part -eq '..') { return $false }
  }
  if ($parts[0].ToLowerInvariant() -eq '_backups') { return $false }
  return $true
}

if ($Rollback) {
  if ($Rollback -notmatch '^(latest|[0-9]{8}-[0-9]{6}(?:-[A-Za-z0-9_-]{1,24})?)$') {
    throw "Invalid -Rollback tag '$Rollback'. Expected 'latest' or backup timestamp (yyyyMMdd-HHmmss)."
  }
  foreach ($T in $ActiveTargets) {
    $TargetResolved = [System.IO.Path]::GetFullPath($T.Dir)
    $TargetPrefix = $TargetResolved.TrimEnd('\', '/') + [System.IO.Path]::DirectorySeparatorChar
    $BackupBase = Join-Path $TargetResolved "_backups"
    if (!(Test-Path $BackupBase)) {
      Write-Host "Skipping $($T.Label): no backup directory found under $BackupBase"
      continue
    }
    $BackupBaseResolved = [System.IO.Path]::GetFullPath($BackupBase)
    $BackupPrefix = $BackupBaseResolved.TrimEnd('\', '/') + [System.IO.Path]::DirectorySeparatorChar
    $Chosen = if ($Rollback -eq "latest") {
      Get-ChildItem -Path $BackupBaseResolved -Directory | Where-Object { $_.Name -match '^[0-9]{8}-[0-9]{6}(?:-[A-Za-z0-9_-]{1,24})?$' } | Sort-Object Name -Descending | Select-Object -First 1
    } else {
      Get-Item -Path (Join-Path $BackupBaseResolved $Rollback) -ErrorAction SilentlyContinue
    }
    if (-not $Chosen -or -not $Chosen.PSIsContainer) {
      Write-Host "Skipping $($T.Label): matching backup '$Rollback' not found"
      continue
    }
    $ChosenResolved = [System.IO.Path]::GetFullPath($Chosen.FullName)
    if (-not $ChosenResolved.StartsWith($BackupPrefix, [System.StringComparison]::OrdinalIgnoreCase)) {
      throw "Refusing rollback outside backup directory: $ChosenResolved"
    }
    $ManifestPath = Join-Path $ChosenResolved "backup_manifest.json"
    if (!(Test-Path $ManifestPath)) {
      throw "Missing backup_manifest.json in $ChosenResolved; refusing unverified rollback."
    }
    $BackupManifest = Get-Content -Raw -Encoding UTF8 $ManifestPath | ConvertFrom-Json
    if ($BackupManifest.version -ne 1) {
      throw "Unsupported backup_manifest.json version in $ChosenResolved."
    }
    # Phase 1: Verify every backed-up file hash before modifying any host file (fail closed)
    $RestorePairs = @()
    if ($BackupManifest.backupHashes) {
      foreach ($prop in $BackupManifest.backupHashes.PSObject.Properties) {
        $rel = "$($prop.Name)".Replace('\', '/')
        if (-not (Test-SafeSyncRelPath $rel)) {
          throw "Unsafe relative path '$rel' in backup_manifest.json."
        }
        $expectedHash = "$($prop.Value)".Trim().ToLowerInvariant()
        $srcFile = [System.IO.Path]::GetFullPath((Join-Path $ChosenResolved ($rel.Replace('/', '\'))))
        if (-not $srcFile.StartsWith($ChosenResolved.TrimEnd('\', '/') + [System.IO.Path]::DirectorySeparatorChar, [System.StringComparison]::OrdinalIgnoreCase)) {
          throw "Backup source path escapes backup directory: $srcFile"
        }
        if (!(Test-Path $srcFile)) {
          throw "Backup integrity failure: missing backed-up file '$rel' in $ChosenResolved"
        }
        $actualHash = (Get-FileHash -Algorithm SHA256 $srcFile).Hash.ToLowerInvariant()
        if ($actualHash -ne $expectedHash) {
          throw "Backup integrity failure: SHA-256 mismatch for '$rel' in $ChosenResolved"
        }
        $destFile = [System.IO.Path]::GetFullPath((Join-Path $TargetResolved ($rel.Replace('/', '\'))))
        if (-not $destFile.StartsWith($TargetPrefix, [System.StringComparison]::OrdinalIgnoreCase)) {
          throw "Restore target escapes target directory: $destFile"
        }
        $RestorePairs += @{ Src = $srcFile; Dest = $destFile; Rel = $rel }
      }
    }
    $RemovePaths = @()
    if ($BackupManifest.addedFiles) {
      foreach ($rawAdded in @($BackupManifest.addedFiles)) {
        $relAdded = "$rawAdded".Replace('\', '/')
        if (-not (Test-SafeSyncRelPath $relAdded)) {
          throw "Unsafe addedFiles path '$relAdded' in backup_manifest.json."
        }
        $destAdded = [System.IO.Path]::GetFullPath((Join-Path $TargetResolved ($relAdded.Replace('/', '\'))))
        if (-not $destAdded.StartsWith($TargetPrefix, [System.StringComparison]::OrdinalIgnoreCase)) {
          throw "Removal target escapes target directory: $destAdded"
        }
        $RemovePaths += @{ Dest = $destAdded; Rel = $relAdded }
      }
    }
    # Phase 2: All integrity checks passed — restore originals and remove newly added files
    foreach ($pair in $RestorePairs) {
      $destDir = Split-Path -Parent $pair.Dest
      if (!(Test-Path $destDir)) { New-Item -ItemType Directory -Force -Path $destDir | Out-Null }
      Copy-Item -Force $pair.Src $pair.Dest
    }
    foreach ($rem in $RemovePaths) {
      if (Test-Path $rem.Dest) {
        Remove-Item -Force $rem.Dest
        $parentDir = Split-Path -Parent $rem.Dest
        if ((Test-Path $parentDir) -and $parentDir.StartsWith($TargetPrefix, [System.StringComparison]::OrdinalIgnoreCase)) {
          if (@(Get-ChildItem -Path $parentDir -Force).Count -eq 0) {
            Remove-Item -Force $parentDir
          }
        }
      }
    }
    Write-Host "Rolled back $($T.Label) ($($T.Dir)) from verified backup $($ChosenResolved) (restored $($RestorePairs.Count), removed $($RemovePaths.Count))"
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

  # Per-target timestamped backup + SHA-256 backup_manifest.json before modifying host config
  $DestMcp = Join-Path $T.Dir $T.McpFile
  $HadMcpFile = Test-Path $DestMcp
  $BackupHashes = @{}
  $PreExistingSkills = @()
  $AddedFiles = @()

  if ($HadMcpFile) {
    $bakMcpPath = Join-Path $BackupDir $T.McpFile
    Copy-Item -Force $DestMcp $bakMcpPath
    $BackupHashes[$T.McpFile] = (Get-FileHash -Algorithm SHA256 $bakMcpPath).Hash.ToLowerInvariant()
  }
  $DestSkillsRoot = Join-Path $T.Dir "skills"
  if (Test-Path $DestSkillsRoot) {
    $PreExistingSkills = @(Get-ChildItem -Path $DestSkillsRoot -Directory | ForEach-Object { $_.Name })
    $bakSkillsRoot = Join-Path $BackupDir "skills"
    New-Item -ItemType Directory -Force -Path $bakSkillsRoot | Out-Null
    Copy-Item -Recurse -Force (Join-Path $DestSkillsRoot "*") $bakSkillsRoot -ErrorAction SilentlyContinue
    Get-ChildItem -Path $bakSkillsRoot -Recurse -File | ForEach-Object {
      $relSkill = $_.FullName.Substring($bakSkillsRoot.Length).TrimStart('\', '/').Replace('\', '/')
      $BackupHashes["skills/$relSkill"] = (Get-FileHash -Algorithm SHA256 $_.FullName).Hash.ToLowerInvariant()
    }
  }

  if ($null -ne $ResolvedMcpContent) {
    if (-not $HadMcpFile) { $AddedFiles += $T.McpFile }
    Set-Content -Encoding UTF8 -Path $DestMcp -Value $ResolvedMcpContent
    $ManifestFiles["mcp_config.json"] = (Get-FileHash -Algorithm SHA256 $SrcMcp).Hash
  }

  foreach ($slug in $ApprovedSkills) {
    $srcSkill = Join-Path (Join-Path $SrcSkillsDir $slug) "SKILL.md"
    if (Test-Path $srcSkill) {
      $destSkillDir = Join-Path $DestSkillsRoot $slug
      $destSkillFile = Join-Path $destSkillDir "SKILL.md"
      if (!(Test-Path $destSkillFile)) { $AddedFiles += "skills/$slug/SKILL.md" }
      New-Item -ItemType Directory -Force -Path $destSkillDir | Out-Null
      Copy-Item -Force $srcSkill $destSkillFile
      $ManifestFiles["skills/$slug/SKILL.md"] = (Get-FileHash -Algorithm SHA256 $srcSkill).Hash
    }
  }

  $BackupManifestObj = @{
    version = 1
    stamp = $Stamp
    targetId = $T.Id
    mcpFile = $T.McpFile
    hadMcpFile = $HadMcpFile
    preExistingSkills = $PreExistingSkills
    addedFiles = $AddedFiles
    backupHashes = $BackupHashes
  } | ConvertTo-Json -Depth 5
  Set-Content -Encoding UTF8 -Path (Join-Path $BackupDir "backup_manifest.json") -Value $BackupManifestObj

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
  const rawTag =
    opts.timestampTag ||
    new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const tag = rawTag.replace(/[^A-Za-z0-9_-]/g, '') || 'backup';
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
    psLines.push(`$BackupHashes = @{}`);
    psLines.push(`$AddedFiles = @()`);
    psLines.push(`$HadMcpFile = Test-Path (Join-Path $TargetRoot '${escapePowerShellSingleQuoted(tgt.mcpFilename)}')`);
    for (const art of approved) {
      const relWin =
        art.kind === 'mcp_config' ? tgt.mcpFilename : art.relativePath.replace(/\//g, '\\');
      const relPosix = relWin.replace(/\\/g, '/');
      psLines.push(`# ${art.relativePath} -> ${relWin} (receipt: ${art.receiptId ?? 'runtime'})`);
      psLines.push(`$dest = Join-Path $TargetRoot '${escapePowerShellSingleQuoted(relWin)}'`);
      psLines.push(`$destDir = Split-Path -Parent $dest`);
      psLines.push(`if (!(Test-Path $destDir)) { New-Item -ItemType Directory -Force -Path $destDir | Out-Null }`);
      psLines.push(
        `if (Test-Path $dest) { $bak = Join-Path $BackupRoot '${escapePowerShellSingleQuoted(relWin)}'; $bakDir = Split-Path -Parent $bak; if (!(Test-Path $bakDir)) { New-Item -ItemType Directory -Force -Path $bakDir | Out-Null }; Copy-Item -Force $dest $bak; $BackupHashes['${escapePowerShellSingleQuoted(relPosix)}'] = (Get-FileHash -Algorithm SHA256 $bak).Hash.ToLowerInvariant() } else { $AddedFiles += '${escapePowerShellSingleQuoted(relPosix)}' }`,
      );
      psLines.push(`@'`);
      psLines.push(art.content.replace(/@'/g, "@ '").replace(/'@/g, "' @"));
      psLines.push(`'@ | Set-Content -Encoding UTF8 -Path $dest`);
    }
    psLines.push(
      `@{ version = 1; stamp = '${escapePowerShellSingleQuoted(tag)}'; targetId = '${escapePowerShellSingleQuoted(tgt.id)}'; mcpFile = '${escapePowerShellSingleQuoted(tgt.mcpFilename)}'; hadMcpFile = $HadMcpFile; preExistingSkills = @(); addedFiles = $AddedFiles; backupHashes = $BackupHashes } | ConvertTo-Json -Depth 5 | Set-Content -Encoding UTF8 -Path (Join-Path $BackupRoot 'backup_manifest.json')`,
    );
    psLines.push(`Write-Host "Synced ${approved.length} approved file(s) to ${tgt.label} ($TargetRoot)"`);
    psLines.push('');
  }

  const rollbackLines: string[] = [
    '# Sprout-OS Multi-IDE Host Rollback Script (Verified Backup Manifest + Added-File Cleanup)',
    `$ErrorActionPreference = 'Stop'`,
  ];
  for (const tgt of resolvedTargets) {
    const tgtBackup = joinWindowsPath(tgt.targetDir, `_backups\\${tag}`);
    rollbackLines.push(`# Restore ${tgt.label}`);
    rollbackLines.push(`$TargetRoot = [System.IO.Path]::GetFullPath('${escapePowerShellSingleQuoted(tgt.targetDir)}')`);
    rollbackLines.push(`$TargetPrefix = $TargetRoot.TrimEnd('\\', '/') + [System.IO.Path]::DirectorySeparatorChar`);
    rollbackLines.push(`$BackupBase = [System.IO.Path]::GetFullPath((Join-Path $TargetRoot '_backups'))`);
    rollbackLines.push(`$BackupRoot = [System.IO.Path]::GetFullPath('${escapePowerShellSingleQuoted(tgtBackup)}')`);
    rollbackLines.push(`if (-not $BackupRoot.StartsWith($BackupBase.TrimEnd('\\', '/') + [System.IO.Path]::DirectorySeparatorChar, [System.StringComparison]::OrdinalIgnoreCase)) { throw "Refusing rollback outside _backups: $BackupRoot" }`);
    rollbackLines.push(`if (Test-Path $BackupRoot) {`);
    rollbackLines.push(`  $ManifestFile = Join-Path $BackupRoot 'backup_manifest.json'`);
    rollbackLines.push(`  if (!(Test-Path $ManifestFile)) { throw "Missing backup_manifest.json in $BackupRoot; refusing unverified rollback." }`);
    rollbackLines.push(`  $Manifest = Get-Content -Raw -Encoding UTF8 $ManifestFile | ConvertFrom-Json`);
    rollbackLines.push(`  $RestorePairs = @()`);
    rollbackLines.push(`  if ($Manifest.backupHashes) {`);
    rollbackLines.push(`    foreach ($prop in $Manifest.backupHashes.PSObject.Properties) {`);
    rollbackLines.push(`      $rel = "$($prop.Name)".Replace('\\', '/')`);
    rollbackLines.push(`      if ($rel -match '(^/|^[A-Za-z]:|(^|/)\\.\\.(/|$)|^_backups(/|$))') { throw "Unsafe path '$rel' in backup_manifest.json" }`);
    rollbackLines.push(`      $src = [System.IO.Path]::GetFullPath((Join-Path $BackupRoot ($rel.Replace('/', '\\'))))`);
    rollbackLines.push(`      if (!(Test-Path $src)) { throw "Missing backed-up file '$rel' in $BackupRoot" }`);
    rollbackLines.push(`      if ((Get-FileHash -Algorithm SHA256 $src).Hash.ToLowerInvariant() -ne "$($prop.Value)".Trim().ToLowerInvariant()) { throw "SHA-256 mismatch for '$rel' in $BackupRoot" }`);
    rollbackLines.push(`      $dest = [System.IO.Path]::GetFullPath((Join-Path $TargetRoot ($rel.Replace('/', '\\'))))`);
    rollbackLines.push(`      if (-not $dest.StartsWith($TargetPrefix, [System.StringComparison]::OrdinalIgnoreCase)) { throw "Restore target escapes target dir: $dest" }`);
    rollbackLines.push(`      $RestorePairs += @{ Src = $src; Dest = $dest }`);
    rollbackLines.push(`    }`);
    rollbackLines.push(`  }`);
    rollbackLines.push(`  foreach ($pair in $RestorePairs) {`);
    rollbackLines.push(`    $destDir = Split-Path -Parent $pair.Dest`);
    rollbackLines.push(`    if (!(Test-Path $destDir)) { New-Item -ItemType Directory -Force -Path $destDir | Out-Null }`);
    rollbackLines.push(`    Copy-Item -Force $pair.Src $pair.Dest`);
    rollbackLines.push(`  }`);
    rollbackLines.push(`  foreach ($rawAdded in @($Manifest.addedFiles)) {`);
    rollbackLines.push(`    $relAdded = "$rawAdded".Replace('\\', '/')`);
    rollbackLines.push(`    if ($relAdded -and $relAdded -notmatch '(^/|^[A-Za-z]:|(^|/)\\.\\.(/|$)|^_backups(/|$))') {`);
    rollbackLines.push(`      $addedPath = [System.IO.Path]::GetFullPath((Join-Path $TargetRoot ($relAdded.Replace('/', '\\'))))`);
    rollbackLines.push(`      if ($addedPath.StartsWith($TargetPrefix, [System.StringComparison]::OrdinalIgnoreCase) -and (Test-Path $addedPath)) { Remove-Item -Force $addedPath }`);
    rollbackLines.push(`    }`);
    rollbackLines.push(`  }`);
    rollbackLines.push(`  Write-Host "Restored ${tgt.label} from verified backup $BackupRoot"`);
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
