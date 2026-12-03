# Disaster recovery: replaces the local database with a backup file.
#   .\restore-pava.ps1 -File C:\pava-backups\pava-20261203-020000.dump
param([Parameter(Mandatory)][string]$File)
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
if ((Read-Host "This ERASES the current database and loads $File. Type RESTORE to continue") -ne 'RESTORE') { exit 1 }

podman compose stop api web
podman cp $File pava-db:/tmp/restore.dump
podman exec pava-db psql -U pava -d postgres -c 'DROP DATABASE IF EXISTS pava WITH (FORCE)'
podman exec pava-db psql -U pava -d postgres -c 'CREATE DATABASE pava'
podman exec pava-db pg_restore -U pava -d pava --no-owner --no-acl /tmp/restore.dump
podman exec pava-db rm -f /tmp/restore.dump
podman compose up -d
