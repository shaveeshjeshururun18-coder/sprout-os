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

Write-Host "Rollback anytime with: .\scripts\doctor-host.ps1 -Rollback latest" -ForegroundColor Cyan

$SyncManifest = @{
  syncedAt = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
  targetDir = $ActiveTargets[0].Dir
  targets = $SyncedTargets
  files = $ManifestFiles
} | ConvertTo-Json -Depth 5
Set-Content -Encoding UTF8 -Path (Join-Path $DiscoveryDir "last_host_sync.json") -Value $SyncManifest
