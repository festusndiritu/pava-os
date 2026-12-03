# Run once, in an elevated PowerShell (right-click > Run as administrator).
#   .\install-tasks.ps1 -OffsiteRemote 'gdrive:pava-backups'   # offsite is optional
param([string]$OffsiteRemote = '')
$me  = "$env:USERDOMAIN\$env:USERNAME"
$ps  = "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe"
$set = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Hours 1)
$prn = New-ScheduledTaskPrincipal -UserId $me -LogonType Interactive -RunLevel Limited

# Podman's VM belongs to this user, so everything starts when this user logs on (set up auto-login, see MIGRATION.md).
$start = New-ScheduledTaskAction -Execute $ps -Argument "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$PSScriptRoot\start-pava.ps1`""
Register-ScheduledTask -TaskName 'Pava - start' -Action $start -Trigger (New-ScheduledTaskTrigger -AtLogOn -User $me) -Settings $set -Principal $prn -Force | Out-Null

$args2 = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$PSScriptRoot\backup-pava.ps1`""
if ($OffsiteRemote) { $args2 += " -OffsiteRemote `"$OffsiteRemote`"" }
$bak = New-ScheduledTaskAction -Execute $ps -Argument $args2
Register-ScheduledTask -TaskName 'Pava - backup' -Action $bak -Trigger @((New-ScheduledTaskTrigger -Daily -At 2:00am), (New-ScheduledTaskTrigger -Daily -At 1:00pm)) -Settings $set -Principal $prn -Force | Out-Null

# Never sleep or hibernate on mains power.
powercfg /change standby-timeout-ac 0
powercfg /change hibernate-timeout-ac 0
powercfg /hibernate off
Write-Host 'Tasks registered and sleep/hibernate disabled.'
