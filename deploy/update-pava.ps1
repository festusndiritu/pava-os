# Deploy a new version: backup, pull, rebuild, restart. Migrations run automatically when the API starts.
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
& (Join-Path $PSScriptRoot 'backup-pava.ps1')
if ($LASTEXITCODE -ne 0) { Write-Host 'Backup failed, not updating.'; exit 1 }
git pull
podman compose build api web
podman compose up -d
podman image prune -f
