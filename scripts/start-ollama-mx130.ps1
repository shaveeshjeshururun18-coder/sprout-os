<#
.SYNOPSIS
  Starts local Ollama tuned for Intel Core i5-8265U + NVIDIA GeForce MX130 (2 GB VRAM) + 8 GB RAM.
.DESCRIPTION
  Checks free RAM before launching, pins models to D:\ollama-models, forces single-model
  single-stream execution, enables q8_0 KV cache quantization, and prioritizes MX130 CUDA.
#>
param(
  [switch]$Force,
  [switch]$CheckOnly
)

$ErrorActionPreference = 'Stop'
$OllamaExe = 'D:\Ollama\ollama.exe'
$ModelsDir = 'D:\ollama-models'

if (-not (Test-Path -LiteralPath $OllamaExe)) {
  throw "Ollama executable not found at $OllamaExe"
}

$os = Get-CimInstance Win32_OperatingSystem
$freeGb = [math]::Round($os.FreePhysicalMemory / 1MB, 2)
$totalGb = [math]::Round($os.TotalVisibleMemorySize / 1MB, 2)

Write-Host "Host: Intel Core i5-8265U (4C/8T) + NVIDIA GeForce MX130 (2 GB VRAM)" -ForegroundColor Cyan
Write-Host "RAM : $freeGb GB free / $totalGb GB total" -ForegroundColor Cyan

if ($CheckOnly) {
  Write-Host "Models dir: $ModelsDir"
  Write-Host "Recommended:"
  Write-Host "  - qwen3.5:0.8b    (1.23 GB) -> Best fit (targets MX130 VRAM)"
  Write-Host "  - phi4-mini:latest (2.32 GB) -> Hybrid MX130 + i5 RAM (needs >= 2.0 GB free RAM)"
  Write-Host "  - gemma4:e2b       (4.27 GB) -> Heavy on 8 GB RAM (close apps first)"
  exit 0
}

if ($freeGb -lt 1.5 -and -not $Force) {
  Write-Warning "Free RAM is only $freeGb GB (below 1.5 GB safe floor). Close browser tabs/apps first, or pass -Force to start anyway."
  exit 1
}

$env:OLLAMA_MODELS = $ModelsDir
$env:OLLAMA_MAX_LOADED_MODELS = '1'
$env:OLLAMA_NUM_PARALLEL = '1'
$env:OLLAMA_KEEP_ALIVE = '2m'
$env:OLLAMA_FLASH_ATTENTION = '1'
$env:OLLAMA_KV_CACHE_TYPE = 'q8_0'
$env:CUDA_VISIBLE_DEVICES = '0'

Write-Host "Launching $OllamaExe serve (MX130 + i5-8265U tuned)..." -ForegroundColor Green
Write-Host "After loading a model, run: & '$OllamaExe' ps   (verify GPU vs CPU split)" -ForegroundColor DarkGray
& $OllamaExe serve
