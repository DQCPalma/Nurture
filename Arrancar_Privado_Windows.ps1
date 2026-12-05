param([Parameter(Mandatory=$true)][string]$Origin)
$ErrorActionPreference = 'Stop'
if ($Origin -notmatch '^https://[a-zA-Z0-9.-]+\.ts\.net(?::\d+)?$') { throw 'Usa o endereco HTTPS .ts.net indicado por Tailscale Serve, sem barra final.' }
Set-Location $PSScriptRoot
$env:FRANCISCO_ORIGIN=$Origin
$env:FRANCISCO_BIND='127.0.0.1'
$env:PORT='8765'
$env:FRANCISCO_DB=Join-Path $env:LOCALAPPDATA 'FranciscoPrivate\family.sqlite3'
Write-Host 'Servidor privado, escuta apenas localhost. Mantem esta janela aberta.'
python server.py
