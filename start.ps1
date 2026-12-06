# Starts BindSight: the affinity API, the docking service and the web interface.
#
#   powershell -NoProfile -ExecutionPolicy Bypass -File .\start.ps1
#
# Services already running are reused rather than started twice. Pass -Python to use an
# interpreter other than backend\.venv.
param([string]$Python = '')
$ErrorActionPreference = 'Stop'

$backend  = Join-Path $PSScriptRoot 'backend'
$frontend = Join-Path $PSScriptRoot 'frontend'
$runtime  = Join-Path $frontend '.runtime'
New-Item -ItemType Directory -Force -Path $runtime | Out-Null

if (!$Python) {
    foreach ($candidate in @((Join-Path $backend '.venv\Scripts\python.exe'),
                             (Join-Path $backend '.runtime\python\python.exe'))) {
        if (Test-Path -LiteralPath $candidate) { $Python = $candidate; break }
    }
}
if (!$Python) { throw 'No Python interpreter found. Create backend\.venv first; see README.md.' }

function Test-Ready($url) {
    try { return (Invoke-WebRequest -UseBasicParsing $url -TimeoutSec 2).StatusCode -eq 200 }
    catch { return $false }
}
function Wait-Server($url, $process, $log) {
    for ($attempt = 0; $attempt -lt 120; $attempt++) {
        if (Test-Ready $url) { return }
        if ($process.HasExited) { throw "Server exited. See $log" }
        Start-Sleep -Milliseconds 500
    }
    throw "Server did not become ready. See $log"
}

# --- scientific services -------------------------------------------------------------------
$service = try { Invoke-RestMethod 'http://127.0.0.1:8000/api/docking/status' -TimeoutSec 3 } catch { $null }
if ($service.connected) {
    $apiUrl = 'http://127.0.0.1:8000'
} else {
    & (Join-Path $backend 'scripts\start_local.ps1') -Python $Python | Out-Host
    $servers = Get-Content (Join-Path $backend '.runtime\local_servers.json') -Raw | ConvertFrom-Json
    $apiUrl = $servers.app_url
}
$schema = Invoke-RestMethod "$apiUrl/openapi.json"
if (!$schema.paths.'/api/experimental/pose') {
    throw "The API at $apiUrl is running older code. Stop it and run this script again."
}

# --- web interface -------------------------------------------------------------------------
if (!(Test-Ready 'http://127.0.0.1:5175/')) {
    $nodePath = (Get-Command node -ErrorAction Stop).Source
    $vite = Join-Path $frontend 'node_modules\vite\bin\vite.js'
    if (!(Test-Path -LiteralPath $vite)) { throw 'Run npm.cmd ci in the frontend folder first.' }
    $env:BACKEND_URL = $apiUrl
    $log = Join-Path $runtime 'frontend.err.log'
    $ui = Start-Process -FilePath $nodePath `
        -ArgumentList "`"$vite`" --host 127.0.0.1 --port 5175 --strictPort" `
        -WorkingDirectory $frontend -WindowStyle Hidden -PassThru `
        -RedirectStandardOutput (Join-Path $runtime 'frontend.out.log') -RedirectStandardError $log
    Wait-Server 'http://127.0.0.1:5175/' $ui $log
}

# --- confirm the proxy actually reaches the services -----------------------------------------
$proxied = Invoke-RestMethod 'http://127.0.0.1:5175/openapi.json'
$docking = Invoke-RestMethod 'http://127.0.0.1:5175/api/docking/status'
if (!$docking.connected -or !$proxied.paths.'/api/experimental/pose') {
    throw 'The interface is up but its /api proxy is not reaching the backend.'
}

Write-Output 'BindSight:  http://127.0.0.1:5175/'
Write-Output "API docs:   $apiUrl/docs"
