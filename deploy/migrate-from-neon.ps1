# One-off: copies everything from Neon into the local Postgres, then compares row counts table by table.
# Stop the Render API first so nothing is written to Neon while this runs.
#   .\migrate-from-neon.ps1 -NeonUrl 'postgresql://user:pass@ep-xxxx.region.aws.neon.tech/dbname?sslmode=require'
# Use Neon's DIRECT connection string (the host without "-pooler").
param(
    [Parameter(Mandatory)][string]$NeonUrl,
    [string]$BackupDir = 'C:\pava-backups'
)
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
New-Item -ItemType Directory -Force -Path $BackupDir | Out-Null

if ((Read-Host 'Is the Render API stopped, and the shop not ringing sales into it? (y/N)') -ne 'y') { exit 1 }

Write-Host '1/5  Starting local Postgres...'
podman compose up -d db
for ($i = 0; $i -lt 30; $i++) {
    podman exec pava-db pg_isready -U pava -d pava *> $null
    if ($LASTEXITCODE -eq 0) { break }
    Start-Sleep -Seconds 2
}

$tables = podman exec pava-db psql -U pava -d pava -At -c "select count(*) from information_schema.tables where table_schema='public'"
if ([int]$tables -gt 0) { Write-Host "Local database already has $tables tables. Aborting so nothing is overwritten."; exit 1 }

Write-Host '2/5  Dumping Neon (uses the Postgres client inside the container)...'
podman exec pava-db pg_dump $NeonUrl -Fc --no-owner --no-acl -f /tmp/neon.dump
if ($LASTEXITCODE -ne 0) { Write-Host 'Dump failed. If it says "server version mismatch", set PG_VERSION in .env to Neon''s version or newer, then: podman compose up -d --force-recreate db'; exit 1 }
$keep = Join-Path $BackupDir ("neon-final-{0}.dump" -f (Get-Date -Format 'yyyyMMdd-HHmmss'))
podman cp pava-db:/tmp/neon.dump $keep
Write-Host "     Neon copy saved at $keep (keep this)."

Write-Host '3/5  Restoring into local Postgres...'
podman exec pava-db pg_restore -U pava -d pava --no-owner --no-acl /tmp/neon.dump
Write-Host "     (pg_restore exit code $LASTEXITCODE. A message about schema ""public"" already existing is harmless; anything else is not.)"
podman exec pava-db rm -f /tmp/neon.dump

Write-Host '4/5  Comparing row counts...'
$sql = "select table_name || ' = ' || (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %I.%I', table_schema, table_name), false, true, '')))[1]::text from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' order by 1"
$neon  = podman exec pava-db psql $NeonUrl -At -c $sql
$local = podman exec pava-db psql -U pava -d pava -At -c $sql
$diff = Compare-Object $neon $local
if ($diff) { Write-Host 'MISMATCH:' -ForegroundColor Red; $diff | Format-Table -AutoSize } else { Write-Host ("     All {0} tables match." -f @($neon).Count) -ForegroundColor Green }

Write-Host '5/5  Done. If everything matches, continue with step 5 of MIGRATION.md (start the API and web).'
