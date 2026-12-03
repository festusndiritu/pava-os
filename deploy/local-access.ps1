# Makes THIS PC reach Pava directly (no internet needed) instead of going out through Cloudflare.
# Run in an ADMIN PowerShell, after:  podman compose up -d --build caddy
#   .\local-access.ps1            set up
#   .\local-access.ps1 -Remove    undo everything it did
param([switch]$Remove)
$ErrorActionPreference = 'Stop'
$hosts = "$env:SystemRoot\System32\drivers\etc\hosts"
$names = @('pava.mizzenmast.dev', 'pava-api.mizzenmast.dev')   # keep in step with deploy\caddy\Caddyfile
$tag   = '# pava-local'

function Without-Ours { Get-Content $hosts | Where-Object { $_ -notlike "*$tag*" } }
function Clear-Proxy  { netsh interface portproxy delete v4tov4 listenaddress=127.0.0.1 listenport=443 *> $null }

if ($Remove) {
    Without-Ours | Set-Content $hosts -Encoding ASCII
    Clear-Proxy
    Get-ChildItem Cert:\LocalMachine\Root | Where-Object { $_.Subject -like '*Caddy Local Authority*' } | Remove-Item
    ipconfig /flushdns | Out-Null
    Write-Host 'Removed. This PC uses the public address (through Cloudflare) again.'
    exit 0
}

# 1. Trust Caddy's local certificate authority (it is created when the caddy container first starts).
$cert = Join-Path $env:TEMP 'pava-caddy-root.crt'
$ok = $false
for ($i = 0; $i -lt 20; $i++) {
    podman cp pava-caddy:/data/caddy/pki/authorities/local/root.crt $cert *> $null
    if ($LASTEXITCODE -eq 0 -and (Test-Path $cert)) { $ok = $true; break }
    Start-Sleep -Seconds 2
}
if (-not $ok) { Write-Error 'Could not get the certificate from pava-caddy. Is the container running? (podman ps)'; exit 1 }
certutil -addstore -f Root $cert | Out-Null
if ($LASTEXITCODE -ne 0) { Write-Error 'Could not add the certificate. Run this in an administrator PowerShell.'; exit 1 }

# 2. Port 443 on this PC -> the caddy container (published on 8443; Windows allows 443, rootless Podman does not).
Clear-Proxy
$busy = Get-NetTCPConnection -LocalPort 443 -State Listen -ErrorAction SilentlyContinue
if ($busy) { Write-Error "Something else is already listening on port 443 (process id $($busy[0].OwningProcess)). Stop it first."; exit 1 }
netsh interface portproxy add v4tov4 listenaddress=127.0.0.1 listenport=443 connectaddress=127.0.0.1 connectport=8443 | Out-Null

# 3. Point the two Pava names at this PC (a copy of the original hosts file is kept once).
if (-not (Test-Path "$hosts.pava-backup")) { Copy-Item $hosts "$hosts.pava-backup" }
$lines = @(Without-Ours) + ($names | ForEach-Object { "127.0.0.1 $_ $tag" })
$lines | Set-Content $hosts -Encoding ASCII
ipconfig /flushdns | Out-Null

# 4. Check.
Write-Host 'Checking https://pava-api.mizzenmast.dev/health from this PC ...'
curl.exe -s https://pava-api.mizzenmast.dev/health
Write-Host ''
Write-Host 'If that printed {"status":"ok"}, close and reopen the browser. Chrome and Edge trust the certificate; Firefox needs its own setting.'
