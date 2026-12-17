<#
  Premier Master Tools - install for Adobe Premiere Pro on Windows.

  What it does:
    1. Lets Premiere load unsigned panels (PlayerDebugMode = 1 for CEP 9 to 13, your user only).
    2. Copies the panel to %APPDATA%\Adobe\CEP\extensions\com.eg.premiermastertools
       (or, with -Link, points that folder at this project so edits show after a panel reload).
    3. Checks the optional helpers: Python with Whisper, and FFmpeg.

  Run it from PowerShell (no administrator rights needed):
    powershell -ExecutionPolicy Bypass -File install\install.ps1
    powershell -ExecutionPolicy Bypass -File install\install.ps1 -Link
#>
param(
  [switch]$Link,      # link to the project folder instead of copying (for development)
  [switch]$NoChecks   # skip the Python / Whisper / FFmpeg checks
)

$ErrorActionPreference = 'Stop'
$Id = 'com.eg.premiermastertools'
$Source = (Resolve-Path (Join-Path $PSScriptRoot '..\extension')).Path
$Root = Join-Path $env:APPDATA 'Adobe\CEP\extensions'
$Target = Join-Path $Root $Id

function Say($text, $color = 'Gray') { Write-Host $text -ForegroundColor $color }

Say ''
Say 'Premier Master Tools - install' 'White'
Say '------------------------------'

if (-not (Test-Path (Join-Path $Source 'CSXS\manifest.xml'))) {
  Say "The panel files were not found in $Source. Run this script from the project's install folder." 'Red'
  exit 1
}

# 1. Unsigned panels
foreach ($v in 9, 10, 11, 12, 13) {
  $key = "HKCU:\Software\Adobe\CSXS.$v"
  if (-not (Test-Path $key)) { New-Item -Path $key -Force | Out-Null }
  New-ItemProperty -Path $key -Name 'PlayerDebugMode' -Value '1' -PropertyType String -Force | Out-Null
}
Say 'Unsigned panels allowed (PlayerDebugMode = 1 for CEP 9 to 13).' 'Green'

# 2. Panel files
if (-not (Test-Path $Root)) { New-Item -ItemType Directory -Path $Root -Force | Out-Null }
if (Test-Path $Target) {
  $item = Get-Item $Target -Force
  if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) {
    # a link: remove the link only, never the project it points to
    cmd /c rmdir "$Target" | Out-Null
  } else {
    Remove-Item -Recurse -Force $Target
  }
  Say 'Removed the earlier install.'
}

if ($Link) {
  New-Item -ItemType Junction -Path $Target -Target $Source | Out-Null
  Say "Linked $Target -> $Source" 'Green'
} else {
  New-Item -ItemType Directory -Path $Target | Out-Null
  Get-ChildItem -Path $Source -Force | Where-Object { $_.Name -ne '.claude' } | ForEach-Object {
    Copy-Item -Path $_.FullName -Destination $Target -Recurse -Force
  }
  Say "Copied the panel to $Target" 'Green'
}

# 3. Optional helpers
if (-not $NoChecks) {
  Say ''
  Say 'Optional helpers' 'White'
  $py = $null
  foreach ($c in @('py', 'python', 'python3')) {
    $cmd = Get-Command $c -ErrorAction SilentlyContinue
    if ($cmd) { $py = $cmd.Source; break }
  }
  if ($py) {
    $args0 = @(); if ((Split-Path $py -Leaf) -ieq 'py.exe') { $args0 = @('-3') }
    & $py @args0 -c "import faster_whisper" 2>$null
    if ($LASTEXITCODE -eq 0) { Say '  Whisper (faster-whisper): ready' 'Green' }
    else {
      & $py @args0 -c "import whisper" 2>$null
      if ($LASTEXITCODE -eq 0) { Say '  Whisper (openai-whisper): ready' 'Green' }
      else { Say '  Whisper: not installed. For transcripts on this computer run:  pip install faster-whisper' 'Yellow' }
    }
  } else {
    Say '  Python: not found. Transcripts on this computer need Python 3.9+ and:  pip install faster-whisper' 'Yellow'
  }
  if (Get-Command ffmpeg -ErrorAction SilentlyContinue) { Say '  FFmpeg: ready' 'Green' }
  else { Say '  FFmpeg: not found. Only needed for scene detection with FFmpeg:  winget install Gyan.FFmpeg' 'Yellow' }
}

Say ''
if (Get-Process -Name 'Adobe Premiere Pro' -ErrorAction SilentlyContinue) {
  Say 'Premiere Pro is open: close it and start it again to load the panel.' 'Yellow'
}
Say 'Open it in Premiere Pro: Window > Extensions > Premier Master Tools' 'White'
Say ''
