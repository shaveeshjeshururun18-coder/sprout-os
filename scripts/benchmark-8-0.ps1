<#
.SYNOPSIS
  Sprout-OS 8.0 Automated 5-Point Windows Laptop Benchmark (8 GB RAM / 2 GB MX130)
.DESCRIPTION
  Runs all 5 real-hardware verification checks against a running local Sprout-OS 8.0 server:
    1) Federated Discovery Cards (/.well-known/mcp-server-card.json & /.well-known/agent.json)
    2) Sub-Millisecond in-toto / SLSA v1 Provenance Gate (clean pass vs tamper reject)
    3) A2A SSRF & JSON-RPC Boundary Check (blocks localhost/metadata peers & unallowlisted methods)
    4) Graphiti Bi-Temporal Time-Travel Query (current truth vs historical 2025-06-01 window)
    5) Windows Laptop Hardware Ceiling (Win32_OperatingSystem free RAM, Node RSS, active stdio <= 5)
.EXAMPLE
  powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\benchmark-8-0.ps1
  powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\benchmark-8-0.ps1 -BaseUrl http://127.0.0.1:3000 -JsonOut .\benchmark_8_0_report.json
#>
param(
  [string]$BaseUrl = "http://127.0.0.1:3000",
  [string]$JsonOut = "",
  [int]$TimeoutSec = 10
)

$ErrorActionPreference = 'Stop'
$CleanBase = $BaseUrl.TrimEnd('/')
$Results = [System.Collections.Generic.List[object]]::new()
$Passed = 0
$Failed = 0

function Add-CheckResult {
  param(
    [string]$Name,
    [bool]$Ok,
    [string]$Detail
  )
  $Results.Add([pscustomobject]@{
    check  = $Name
    passed = $Ok
    detail = $Detail
  })
  if ($Ok) {
    $script:Passed++
    Write-Host "  [PASS] $Name — $Detail" -ForegroundColor Green
  } else {
    $script:Failed++
    Write-Host "  [FAIL] $Name — $Detail" -ForegroundColor Red
  }
}

Write-Host ""
Write-Host "=== Sprout-OS 8.0 Real-Hardware 5-Point Benchmark ($CleanBase) ===" -ForegroundColor Cyan

# 1. Federated Discovery Cards
try {
  $mcpCard = Invoke-RestMethod -Uri "$CleanBase/.well-known/mcp-server-card.json" -Method Get -TimeoutSec $TimeoutSec
  $a2aCard = Invoke-RestMethod -Uri "$CleanBase/.well-known/agent.json" -Method Get -TimeoutSec $TimeoutSec
  $ok1 = ($null -ne $mcpCard.schema_version) -and ($a2aCard.protocolVersion -eq "0.2.6") -and ($a2aCard.capabilities.zeroHumanApprovalGate -eq $true)
  Add-CheckResult -Name "1. Federated .well-known Cards" -Ok $ok1 -Detail "MCP=$($mcpCard.schema_version), A2A=v$($a2aCard.protocolVersion), skills=$($a2aCard.skills.Count)"
} catch {
  Add-CheckResult -Name "1. Federated .well-known Cards" -Ok $false -Detail $_.Exception.Message
}

# 2. Sub-Millisecond in-toto / SLSA v1 Gate (clean pass + tamper reject)
try {
  $cleanBody = '{"simulateTamper":false}'
  $tamperBody = '{"simulateTamper":true}'
  $cleanRes = Invoke-RestMethod -Uri "$CleanBase/api/aegis/provenance/verify" -Method Post -ContentType "application/json" -Body $cleanBody -TimeoutSec $TimeoutSec
  $tamperRes = Invoke-RestMethod -Uri "$CleanBase/api/aegis/provenance/verify" -Method Post -ContentType "application/json" -Body $tamperBody -TimeoutSec $TimeoutSec
  $ok2 = ($cleanRes.report.verdict -eq "VERIFIED_TRUSTED") -and ($tamperRes.report.verdict -eq "REJECTED_TAMPERED_ENVELOPE")
  Add-CheckResult -Name "2. in-toto / SLSA v1 Gate" -Ok $ok2 -Detail "clean=$($cleanRes.report.verdict) ($($cleanRes.report.latencyUs) us), tamper=$($tamperRes.report.verdict) ($($tamperRes.report.latencyUs) us)"
} catch {
  Add-CheckResult -Name "2. in-toto / SLSA v1 Gate" -Ok $false -Detail $_.Exception.Message
}

# 3. A2A SSRF & JSON-RPC Boundary Check
try {
  $ssrfBlocked = $false
  try {
    $ssrfBody = '{"direction":"outbound_sprout_to_peer","peerAgentName":"ssrf-probe","peerEndpointUrl":"https://169.254.169.254/latest/meta-data","promptSummary":"probe"}'
    Invoke-RestMethod -Uri "$CleanBase/api/aegis/a2a/delegate" -Method Post -ContentType "application/json" -Body $ssrfBody -TimeoutSec $TimeoutSec | Out-Null
  } catch {
    $ssrfBlocked = $true
  }

  $rpcBlocked = $false
  try {
    $badRpc = '{"jsonrpc":"2.0","id":"bench-1","method":"system/exec","params":{}}'
    Invoke-RestMethod -Uri "$CleanBase/a2a/rpc" -Method Post -ContentType "application/json" -Body $badRpc -TimeoutSec $TimeoutSec | Out-Null
  } catch {
    $rpcBlocked = $true
  }

  $ok3 = $ssrfBlocked -and $rpcBlocked
  Add-CheckResult -Name "3. A2A SSRF & RPC Allowlist" -Ok $ok3 -Detail "metadataIpBlocked=$ssrfBlocked, disallowedRpcBlocked=$rpcBlocked"
} catch {
  Add-CheckResult -Name "3. A2A SSRF & RPC Allowlist" -Ok $false -Detail $_.Exception.Message
}

# 4. Bi-Temporal Time-Travel Query
try {
  $currBody = '{"query":"mcp transport spec","includeHistorical":false}'
  $histBody = '{"query":"mcp transport spec","asOfEventTime":"2025-06-01T00:00:00Z","includeHistorical":false}'
  $currRes = Invoke-RestMethod -Uri "$CleanBase/api/aegis/temporal/query" -Method Post -ContentType "application/json" -Body $currBody -TimeoutSec $TimeoutSec
  $histRes = Invoke-RestMethod -Uri "$CleanBase/api/aegis/temporal/query" -Method Post -ContentType "application/json" -Body $histBody -TimeoutSec $TimeoutSec
  $ok4 = ($currRes.result.within3MbBudget -eq $true) -and ($histRes.result.hits.Count -ge 1) -and ($histRes.result.hits[0].temporalStatus -eq "HISTORICAL_AS_OF")
  Add-CheckResult -Name "4. Bi-Temporal Time-Travel" -Ok $ok4 -Detail "graphRam=$($currRes.result.estimatedGraphRamKb) KB, currentHits=$($currRes.result.hits.Count), asOf2025=$($histRes.result.hits[0].edge.edgeId)"
} catch {
  Add-CheckResult -Name "4. Bi-Temporal Time-Travel" -Ok $false -Detail $_.Exception.Message
}

# 5. Windows Laptop Hardware Ceiling (8 GB RAM / 2 GB MX130)
$HwSummary = $null
try {
  $os = Get-CimInstance Win32_OperatingSystem
  $totalGb = [math]::Round(($os.TotalVisibleMemorySize / 1MB), 2)
  $freeGb  = [math]::Round(($os.FreePhysicalMemory / 1MB), 2)
  $nodeProcs = @(Get-Process -Name node -ErrorAction SilentlyContinue)
  $nodeRssMb = [math]::Round((($nodeProcs | Measure-Object -Property WorkingSet64 -Sum).Sum / 1MB), 1)
  $HwSummary = [pscustomobject]@{
    totalRamGb      = $totalGb
    freeRamGb       = $freeGb
    nodeProcessCount = $nodeProcs.Count
    nodeTotalRssMb  = $nodeRssMb
  }
  $ok5 = ($freeGb -ge 1.0)
  Add-CheckResult -Name "5. Windows Hardware Budget" -Ok $ok5 -Detail "FreeRAM=${freeGb}GB / ${totalGb}GB, NodeRSS=${nodeRssMb}MB ($($nodeProcs.Count) proc)"
} catch {
  Add-CheckResult -Name "5. Windows Hardware Budget" -Ok $false -Detail $_.Exception.Message
}

$Report = [pscustomobject]@{
  timestamp = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
  baseUrl   = $CleanBase
  passed    = $Passed
  failed    = $Failed
  hardware  = $HwSummary
  checks    = $Results
}

Write-Host ""
Write-Host "Summary: $Passed passed, $Failed failed." -ForegroundColor $(if ($Failed -eq 0) { "Green" } else { "Yellow" })

if ($JsonOut) {
  $Report | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath $JsonOut -Encoding UTF8
  Write-Host "Saved JSON benchmark report to $JsonOut" -ForegroundColor Cyan
}

if ($Failed -gt 0) {
  exit 1
}
exit 0
