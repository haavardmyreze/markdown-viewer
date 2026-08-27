Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

. "$PSScriptRoot\config.ps1"

# The library ships empty, so the diagnostic writes its own throwaway document.
$samplePath = Join-Path $env:TEMP 'quiet-reader-sample.md'
Set-Content -LiteralPath $samplePath -Encoding UTF8 -Value @'
# Launcher test

If you are reading this in Quiet Reader, the file association works.
'@
$launcherVbs = Join-Path $PSScriptRoot 'Open-InViewer.vbs'
$logPath = Join-Path $env:TEMP 'quiet-reader-launcher.log'

Write-Host 'Quiet Reader launcher diagnostics'
Write-Host '================================='
Write-Host "Viewer URL: $($Script:ViewerOrigin)"
Write-Host "Launcher:   $launcherVbs"
Write-Host "Sample doc: $samplePath"
Write-Host "Log file:   $logPath"
Write-Host ''

if (-not (Test-Path -LiteralPath $launcherVbs)) {
  throw "Launcher script not found: $launcherVbs"
}

$appKey = 'HKCU:\Software\Classes\Applications\Open-InViewer.bat'
if (Test-Path $appKey) {
  Write-Host 'Application registration: OK'
} else {
  Write-Host 'Application registration: MISSING'
  Write-Host 'Run Register-ViewerAssociations.ps1 first.'
}

Write-Host ''
Write-Host 'Launching sample document...'
& $launcherVbs $samplePath

Start-Sleep -Seconds 2

if (Test-Path -LiteralPath $logPath) {
  Write-Host ''
  Write-Host 'Recent log entries:'
  Get-Content -Path $logPath -Tail 8 | ForEach-Object { Write-Host "  $_" }
} else {
  Write-Host 'No log file was created yet.'
}

Write-Host ''
Write-Host 'Expected result: your browser opens Quiet Reader with the sample document.'
