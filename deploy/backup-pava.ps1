# Dumps the database to a file, keeps 30 days, optionally copies it off the PC with rclone.
#   .\backup-pava.ps1
#   .\backup-pava.ps1 -BackupDir 'D:\pava-backups' -OffsiteRemote 'gdrive:pava-backups'
param(
    [string]$BackupDir = 'C:\pava-backups',
    [int]$KeepDays = 30,
    [string]$OffsiteRemote = ''
)
New-Item -ItemType Directory -Force -Path $BackupDir | Out-Null
$log   = Join-Path $BackupDir 'backup.log'
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$file  = Join-Path $BackupDir "pava-$stamp.dump"
function Log($m) { "$(Get-Date -Format s)  $m" | Add-Content $log }

# Dump inside the container and copy it out. (PowerShell's > would corrupt a binary dump.)
podman exec pava-db pg_dump -U pava -d pava -Fc -f /tmp/pava.dump
if ($LASTEXITCODE -ne 0) { Log 'pg_dump FAILED'; exit 1 }
podman cp pava-db:/tmp/pava.dump $file
podman exec pava-db rm -f /tmp/pava.dump

if (-not (Test-Path $file) -or (Get-Item $file).Length -lt 1024) { Log "backup missing or too small: $file"; exit 1 }
Log ("OK  {0}  ({1} KB)" -f $file, [math]::Round((Get-Item $file).Length / 1KB))

Get-ChildItem $BackupDir -Filter 'pava-*.dump' |
    Where-Object { $_.LastWriteTime -lt (Get-Date).AddDays(-$KeepDays) } |
    Remove-Item -Force

if ($OffsiteRemote) {
    if (Get-Command rclone -ErrorAction SilentlyContinue) {
        rclone copy $file $OffsiteRemote
        if ($LASTEXITCODE -eq 0) { Log "offsite OK -> $OffsiteRemote" } else { Log 'offsite copy FAILED' }
    } else { Log 'rclone not installed, skipped offsite copy' }
}
