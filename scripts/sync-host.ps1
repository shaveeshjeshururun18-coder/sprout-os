<#
.SYNOPSIS
  Sprout-OS Multi-IDE Windows Host Sync Bridge (Approved Artifacts + DPAPI Vault Resolution)
.DESCRIPTION
  Safely syncs approved docs/discovery/skills/ and secret-free docs/discovery/mcp_config.json
  into one or more Windows IDE agent folders (Gemini CLI, Claude Code, Cursor IDE, VS Code)
  after creating a per-target timestamped backup under _backups/.
#>
param(
  [string]$WorkspaceDir = "",
  [string]$TargetDir = 'C:\Users\HP\.gemini\config',
  [string[]]$Targets = @('gemini'),
  [switch]$AutoDetect,
  [switch]$DryRun,
  [switch]$ResolveVault,
  [switch]$Doctor,
  [string]$Rollback = ""
)

$ErrorActionPreference = 'Stop'
if (-not $WorkspaceDir) {
  $WorkspaceDir = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
}

$UserHome = $env:USERPROFILE
if (-not $UserHome) { $UserHome = "C:\Users\HP" }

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

$DiscoveryDir = Join-Path $WorkspaceDir "docs\discovery"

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
    # Phase 1: Verify every backed-up file SHA-256 before modifying any host file (fail closed)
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
  if (Test-Path $sf) { $Planned += "skills\$slug\SKILL.md" }
}

$ServerTokenScopes = @(
  @{ Server = "github";          VaultKey = "GITHUB_TOKEN";      Scope = "Fine-grained PAT (selected repos only): Contents=Read-only, Metadata=Read-only (NO Admin/Workflows/write)"; Expiry = "30 days" }
  @{ Server = "firecrawl";       VaultKey = "FIRECRAWL_API_KEY"; Scope = "Free-tier / project-scoped key with hard credit cap (no billing card)"; Expiry = "30-90 days" }
  @{ Server = "git";             VaultKey = "(none)";            Scope = "Zero-key local working tree only (no remote push creds)"; Expiry = "N/A" }
  @{ Server = "21st";            VaultKey = "(none)";            Scope = "Zero-key remote HTTPS MCP"; Expiry = "N/A" }
  @{ Server = "context7-remote"; VaultKey = "(none)";            Scope = "Zero-key remote HTTPS MCP (read-only docs)"; Expiry = "N/A" }
  @{ Server = "you-search-free"; VaultKey = "(none)";            Scope = "Zero-key remote HTTPS MCP (free search profile)"; Expiry = "N/A" }
)

function Write-TokenScopePolicy {
  Write-Host ""
  Write-Host "=== Sprout-OS Minimum Token Scope Policy (see docs/discovery/SECRET_SCOPES.md) ===" -ForegroundColor Cyan
  Write-Host "NOTE: Windows DPAPI protects secrets from OTHER Windows users, NOT other programs running as you." -ForegroundColor Yellow
  Write-Host "      Always issue minimal-scope, expiring tokens per MCP server instead of broad PATs." -ForegroundColor Yellow
  foreach ($row in $ServerTokenScopes) {
    Write-Host ("  - {0,-16} | Key: {1,-18} | Expiry: {2,-10} | Scope: {3}" -f $row.Server, $row.VaultKey, $row.Expiry, $row.Scope)
  }
  Write-Host ""
}

Write-TokenScopePolicy

if ($Doctor) {
  $DoctorScript = Join-Path $PSScriptRoot "doctor-host.ps1"
  if (Test-Path $DoctorScript) {
    & $DoctorScript -WorkspaceDir $WorkspaceDir -TargetDir $TargetDir -Targets $Targets
  } else {
    Write-Host "[WARN] doctor-host.ps1 not found at $DoctorScript" -ForegroundColor Yellow
  }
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
        $ScopeHint = $ServerTokenScopes | Where-Object { $_.VaultKey -eq $KeyName } | Select-Object -First 1
        if ($ScopeHint) {
          Write-Host "  [Minimum Scope for vault://$KeyName] $($ScopeHint.Scope) (Expiry: $($ScopeHint.Expiry))" -ForegroundColor Yellow
        }
        $Sec = Read-Host -Prompt "Enter least-privilege expiring secret for vault://$KeyName" -AsSecureString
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

Write-Host "Rollback anytime with: .\scripts\sync-host.ps1 -Rollback latest" -ForegroundColor Cyan

$SyncManifest = @{
  syncedAt = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
  targetDir = $ActiveTargets[0].Dir
  targets = $SyncedTargets
  files = $ManifestFiles
} | ConvertTo-Json -Depth 5
Set-Content -Encoding UTF8 -Path (Join-Path $DiscoveryDir "last_host_sync.json") -Value $SyncManifest
