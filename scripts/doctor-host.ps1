<#
.SYNOPSIS
  Sprout-OS Windows Host Doctor Preflight & One-Command Rollback
.DESCRIPTION
  Runs preflight checks before syncing Sprout-OS configs onto a Windows host:
    1) Free RAM vs 2.0 GB local Ollama floor and 7.88 GB laptop ceiling
    2) Required tool versions (node, bun, python, git, uvx, npx)
    3) @anthropic-ai/sandbox-runtime (srt) setup & Windows alpha elevated prerequisite
    4) Active stdio MCP count (<= 5 cap) and vault:// secret cleanliness
    5) Available timestamped IDE backups under _backups/
  Also provides one-command rollback (`-Rollback latest` or `-Rollback <timestamp>`)
  to restore backed-up IDE configs across Gemini CLI, Claude Code, Cursor IDE, and VS Code.
.EXAMPLE
  powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\doctor-host.ps1
  powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\doctor-host.ps1 -Rollback latest
#>
param(
  [string]$WorkspaceDir = "",
  [string]$TargetDir = 'C:\Users\HP\.gemini\config',
  [string[]]$Targets = @('gemini', 'claude', 'cursor', 'vscode'),
  [string]$Rollback = "",
  [switch]$Strict
)

$ErrorActionPreference = 'Stop'
if (-not $WorkspaceDir) {
  $WorkspaceDir = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
}

$UserHome = $env:USERPROFILE
if (-not $UserHome) { $UserHome = "C:\Users\HP" }

$TargetProfiles = @{
  gemini = @{ Label = "Gemini CLI";      Dir = $TargetDir;                      McpFile = "mcp_config.json" }
  claude = @{ Label = "Claude Code";     Dir = (Join-Path $UserHome ".claude"); McpFile = "mcp_config.json" }
  cursor = @{ Label = "Cursor IDE";      Dir = (Join-Path $UserHome ".cursor"); McpFile = "mcp.json" }
  vscode = @{ Label = "VS Code Copilot"; Dir = (Join-Path $UserHome ".vscode"); McpFile = "mcp.json" }
}

if ($Rollback) {
  Write-Host "=== Sprout-OS One-Command IDE Config Rollback ($Rollback) ===" -ForegroundColor Cyan
  $RestoredCount = 0
  foreach ($rawId in $Targets) {
    $k = "$rawId".Trim().ToLower()
    if (-not $TargetProfiles.ContainsKey($k)) { continue }
    $prof = $TargetProfiles[$k]
    $BackupBase = Join-Path $prof.Dir "_backups"
    if (!(Test-Path $BackupBase)) {
      Write-Host "  [SKIP] $($prof.Label): no _backups folder at $BackupBase" -ForegroundColor DarkGray
      continue
    }
    $Chosen = if ($Rollback -eq "latest") {
      Get-ChildItem -Path $BackupBase -Directory | Sort-Object Name -Descending | Select-Object -First 1
    } else {
      Get-Item -Path (Join-Path $BackupBase $Rollback) -ErrorAction SilentlyContinue
    }
    if (-not $Chosen) {
      Write-Host "  [SKIP] $($prof.Label): backup '$Rollback' not found" -ForegroundColor Yellow
      continue
    }
    $bakMcp = Join-Path $Chosen.FullName $prof.McpFile
    if (Test-Path $bakMcp) {
      Copy-Item -Force $bakMcp (Join-Path $prof.Dir $prof.McpFile)
    }
    $bakSkills = Join-Path $Chosen.FullName "skills"
    if (Test-Path $bakSkills) {
      $destSkills = Join-Path $prof.Dir "skills"
      if (!(Test-Path $destSkills)) { New-Item -ItemType Directory -Force -Path $destSkills | Out-Null }
      Copy-Item -Recurse -Force (Join-Path $bakSkills "*") $destSkills
    }
    $RestoredCount++
    Write-Host "  [OK] Restored $($prof.Label) ($($prof.Dir)) from $($Chosen.FullName)" -ForegroundColor Green
  }
  if ($RestoredCount -eq 0) {
    Write-Host "No matching backups were restored." -ForegroundColor Yellow
    exit 1
  }
  exit 0
}

Write-Host ""
Write-Host "=== Sprout-OS Windows Host Doctor Preflight ===" -ForegroundColor Cyan
$Warnings = 0
$Failures = 0

# 1. Free RAM Check
try {
  $os = Get-CimInstance Win32_OperatingSystem
  $totalGb = [math]::Round(($os.TotalVisibleMemorySize / 1MB), 2)
  $freeGb  = [math]::Round(($os.FreePhysicalMemory / 1MB), 2)
  if ($freeGb -lt 2.0) {
    Write-Host "  [WARN] Host RAM: $freeGb GB free / $totalGb GB total (below 2.0 GB local Ollama floor; cloud-first routing will gate Ollama)" -ForegroundColor Yellow
    $Warnings++
  } else {
    Write-Host "  [PASS] Host RAM: $freeGb GB free / $totalGb GB total (above 2.0 GB Ollama floor)" -ForegroundColor Green
  }
} catch {
  Write-Host "  [WARN] Could not query Win32_OperatingSystem RAM telemetry: $_" -ForegroundColor Yellow
  $Warnings++
}

# 2. Tool Versions Check
$ToolsToCheck = @(
  @{ Name = "node";   Args = @("--version"); Required = $true }
  @{ Name = "npx";    Args = @("--version"); Required = $true }
  @{ Name = "bun";    Args = @("--version"); Required = $false }
  @{ Name = "python"; Args = @("--version"); Required = $true }
  @{ Name = "git";    Args = @("--version"); Required = $true }
  @{ Name = "uvx";    Args = @("--version"); Required = $false }
)

foreach ($t in $ToolsToCheck) {
  $cmd = Get-Command $t.Name -ErrorAction SilentlyContinue
  if (-not $cmd) {
    if ($t.Required) {
      Write-Host "  [FAIL] Missing required tool: $($t.Name)" -ForegroundColor Red
      $Failures++
    } else {
      Write-Host "  [WARN] Optional tool not on PATH: $($t.Name)" -ForegroundColor Yellow
      $Warnings++
    }
    continue
  }
  try {
    $ver = (& $t.Name @($t.Args) 2>&1 | Select-Object -First 1)
    Write-Host "  [PASS] $($t.Name): $ver" -ForegroundColor Green
  } catch {
    Write-Host "  [WARN] $($t.Name) found at $($cmd.Source) but version probe failed" -ForegroundColor Yellow
    $Warnings++
  }
}

# 3. srt (@anthropic-ai/sandbox-runtime) Windows Alpha Setup Check
$SrtPkg = "@anthropic-ai/sandbox-runtime@0.0.83"
$srtCmd = Get-Command "srt" -ErrorAction SilentlyContinue
if ($srtCmd) {
  Write-Host "  [PASS] srt CLI detected at $($srtCmd.Source)" -ForegroundColor Green
} else {
  Write-Host "  [WARN] srt CLI not globally installed. Note: Windows support is ALPHA." -ForegroundColor Yellow
  Write-Host "         One-time prerequisite (Run PowerShell as Administrator):" -ForegroundColor Yellow
  Write-Host "         npx --yes $SrtPkg windows-install" -ForegroundColor White
  $Warnings++
}

# 4. Active Stdio MCP Cap & vault:// Cleanliness
$DiscoveryDir = Join-Path $WorkspaceDir "docs\discovery"
$SrcMcp = Join-Path $DiscoveryDir "mcp_config.json"
if (Test-Path $SrcMcp) {
  $rawMcp = Get-Content -Raw -Encoding UTF8 $SrcMcp
  $parsed = $rawMcp | ConvertFrom-Json
  $stdioCount = 0
  foreach ($prop in $parsed.mcpServers.PSObject.Properties) {
    if ($prop.Value.command) { $stdioCount++ }
  }
  if ($stdioCount -le 5) {
    Write-Host "  [PASS] Active stdio MCP count: $stdioCount / 5 cap" -ForegroundColor Green
  } else {
    Write-Host "  [FAIL] Active stdio MCP count ($stdioCount) exceeds 5-server laptop cap" -ForegroundColor Red
    $Failures++
  }
  if ($rawMcp -match '(ghp_|github_pat_|AIza[A-Za-z0-9_-]{8,}|sk-[A-Za-z0-9_-]{12,}|fc-[A-Za-z0-9]{12,})') {
    Write-Host "  [FAIL] Possible hardcoded secret detected in docs/discovery/mcp_config.json (must use vault:// placeholders)" -ForegroundColor Red
    $Failures++
  } else {
    Write-Host "  [PASS] mcp_config.json uses secret-free vault:// placeholders" -ForegroundColor Green
  }
} else {
  Write-Host "  [FAIL] Missing $SrcMcp" -ForegroundColor Red
  $Failures++
}

# 5. Available IDE Backups Inventory
Write-Host ""
Write-Host "  IDE Backup Rollback Inventory:" -ForegroundColor Cyan
foreach ($rawId in $Targets) {
  $k = "$rawId".Trim().ToLower()
  if (-not $TargetProfiles.ContainsKey($k)) { continue }
  $prof = $TargetProfiles[$k]
  $BackupBase = Join-Path $prof.Dir "_backups"
  if (Test-Path $BackupBase) {
    $latest = Get-ChildItem -Path $BackupBase -Directory | Sort-Object Name -Descending | Select-Object -First 1
    if ($latest) {
      Write-Host "    - $($prof.Label): latest backup = $($latest.Name) ($($latest.FullName))"
    } else {
      Write-Host "    - $($prof.Label): _backups directory empty"
    }
  } else {
    Write-Host "    - $($prof.Label): no backups yet"
  }
}

Write-Host ""
Write-Host "Doctor summary: $Failures failure(s), $Warnings warning(s)." -ForegroundColor Cyan
Write-Host "One-command rollback: .\scripts\doctor-host.ps1 -Rollback latest" -ForegroundColor DarkGray
if ($Failures -gt 0 -or ($Strict -and $Warnings -gt 0)) {
  exit 1
}
exit 0
