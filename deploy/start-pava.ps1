# Starts the Podman VM and the Pava stack. Safe to run any number of times.
# Runs automatically at logon (see install-tasks.ps1).
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
Start-Transcript -Path (Join-Path $PSScriptRoot 'start.log') -Force | Out-Null

podman machine start 2>&1 | Out-Host   # complains if already running; that's fine

$ready = $false
for ($i = 0; $i -lt 40; $i++) {
    podman info *> $null
    if ($LASTEXITCODE -eq 0) { $ready = $true; break }
    Start-Sleep -Seconds 3
}
if (-not $ready) { Write-Host 'Podman did not come up in time.'; Stop-Transcript | Out-Null; exit 1 }

podman compose up -d
podman ps
Stop-Transcript | Out-Null
