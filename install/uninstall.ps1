<#
  Premier Master Tools - remove the panel from Premiere Pro on Windows.

    powershell -ExecutionPolicy Bypass -File install\uninstall.ps1
    powershell -ExecutionPolicy Bypass -File install\uninstall.ps1 -RemoveData

  -RemoveData also deletes the panel's data folder, %APPDATA%\EG\PremierMasterTools:
  settings, API keys, presets, saved transcripts, the analysis cache and the log.
  Without it they stay, so a later install starts where you left off.
  PlayerDebugMode is left on, because other unsigned panels may need it.
#>
param([switch]$RemoveData)

$ErrorActionPreference = 'Stop'
$Target = Join-Path $env:APPDATA 'Adobe\CEP\extensions\com.eg.premiermastertools'

if (Test-Path $Target) {
  $item = Get-Item $Target -Force
  if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { cmd /c rmdir "$Target" | Out-Null }
  else { Remove-Item -Recurse -Force $Target }
  Write-Host "Removed $Target" -ForegroundColor Green
} else {
  Write-Host 'The panel was not installed.' -ForegroundColor Yellow
}

if ($RemoveData) {
  $data = Join-Path $env:APPDATA 'EG\PremierMasterTools'
  if (Test-Path $data) { Remove-Item -Recurse -Force $data; Write-Host "Removed $data" -ForegroundColor Green }
}

if (Get-Process -Name 'Adobe Premiere Pro' -ErrorAction SilentlyContinue) {
  Write-Host 'Restart Premiere Pro to finish.' -ForegroundColor Yellow
}
