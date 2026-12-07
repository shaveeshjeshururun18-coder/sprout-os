<#
.SYNOPSIS
  Installs a zero-RAM Windows Task Scheduler background job for Sprout-OS Autopilot.
  Instead of leaving a heavy background daemon running 24/7 on an 8 GB laptop, Windows wakes up
  every $IntervalMinutes, runs 1 gentle discovery/backfill tick, updates catalogue/watchlist/TREE.md,
  and immediately exits back to 0 MB RAM.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\scripts\install-windows-autopilot.ps1 -IntervalMinutes 30
  powershell -ExecutionPolicy Bypass -File .\scripts\install-windows-autopilot.ps1 -Uninstall
#>
param(
  [string]$WorkspaceDir = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path,
  [int]$IntervalMinutes = 30,
  [switch]$Uninstall
)

$TaskName = 'Sprout-OS-Autopilot'

if ($Uninstall) {
  Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue
  Write-Host "Removed Windows Task Scheduler job: $TaskName" -ForegroundColor Yellow
  exit 0
}

$NpxPath = (Get-Command npx.cmd -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source)
if (-not $NpxPath) {
  Write-Error "Node.js / npx.cmd not found in PATH. Install Node.js 20+ first."
  exit 1
}

$Action = New-ScheduledTaskAction `
  -Execute $NpxPath `
  -Argument "tsx scripts/autopilot-cli.ts --ticks=1 --mode=trickle" `
  -WorkingDirectory $WorkspaceDir

$Trigger = New-ScheduledTaskTrigger `
  -Once `
  -At (Get-Date).AddMinutes(1) `
  -RepetitionInterval (New-TimeSpan -Minutes $IntervalMinutes)

$Settings = New-ScheduledTaskSettingsSet `
  -AllowStartIfOnBatteries `
  -DontStopIfGoingOnBatteries `
  -StartWhenAvailable `
  -MultipleInstances IgnoreNew `
  -ExecutionTimeLimit (New-TimeSpan -Minutes 10)

Register-ScheduledTask `
  -TaskName $TaskName `
  -Action $Action `
  -Trigger $Trigger `
  -Settings $Settings `
  -Description "Sprout-OS zero-RAM Initial Boom + Slow Trickle discovery autopilot (exits cleanly after each tick)." `
  -Force | Out-Null

Write-Host "Installed Windows Task Scheduler job '$TaskName' (every $IntervalMinutes min, 0 MB idle RAM)." -ForegroundColor Green
Write-Host "Workspace: $WorkspaceDir"
Write-Host "To trigger one tick immediately: Start-ScheduledTask -TaskName $TaskName"
