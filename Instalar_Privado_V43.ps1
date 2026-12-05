param([Parameter(Mandatory=$true)][string]$Origin,[switch]$AutoStart,[switch]$StartNow)
$ErrorActionPreference='Stop'
if ($Origin -notmatch '^https://[a-zA-Z0-9.-]+\.ts\.net(?::(?:443|8443|10000))?$') {throw 'Usa o URL privado indicado por Tailscale Serve, sem barra final.'}
$root=$PSScriptRoot
$python=(& py -3 -c 'import sys; assert sys.version_info >= (3,11); print(sys.executable)').Trim()
if ($LASTEXITCODE -ne 0 -or -not (Test-Path $python)) {throw 'Python 3.11+ necessario.'}
$db=Join-Path $env:LOCALAPPDATA 'FranciscoPrivate\family.sqlite3'
$launcher=Join-Path $root 'deploy43.py'
$args43='"'+$launcher+'" run --origin "'+$Origin+'" --db "'+$db+'"'
if ($AutoStart) {
  $task='FranciscoPrivateV43'
  if (Get-ScheduledTask -TaskName $task -ErrorAction SilentlyContinue) {throw 'Ja existe tarefa FranciscoPrivateV43. Revê e remove explicitamente a antiga antes de instalar.'}
  $user=[System.Security.Principal.WindowsIdentity]::GetCurrent().Name
  $action=New-ScheduledTaskAction -Execute $python -Argument $args43 -WorkingDirectory $root
  $trigger=New-ScheduledTaskTrigger -AtLogOn -User $user
  $principal=New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
  $settings=New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1) -MultipleInstances IgnoreNew -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
  Register-ScheduledTask -TaskName $task -Action $action -Trigger $trigger -Principal $principal -Settings $settings | Out-Null
  Write-Host 'Tarefa criada para este utilizador. Nao funciona antes do logon.'
  if ($StartNow) {Start-ScheduledTask -TaskName $task}
} elseif ($StartNow) {
  & $python $launcher run --origin $Origin --db $db
} else {Write-Host "Para iniciar: .\Instalar_Privado_V43.ps1 -Origin '$Origin' -StartNow"}
Write-Host 'Nenhuma regra Tailscale, firewall ou Funnel foi alterada.'
