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
  # Sem janela de consola (fechá-la parava o servidor) e com vigia a cada 5 min (IgnoreNew: só arranca se tiver parado).
  $dir=Split-Path $db; New-Item -ItemType Directory -Force $dir | Out-Null
  $cmd=Join-Path $dir 'server.cmd'; $vbs=Join-Path $dir 'hidden.vbs'
  Set-Content -Encoding ascii $cmd "@echo off`r`ncd /d `"$root`"`r`n`"$python`" -u $args43 >> `"%~dp0server.log`" 2>&1"
  Set-Content -Encoding ascii $vbs "Set sh = CreateObject(`"WScript.Shell`")`r`nWScript.Quit sh.Run(`"`"`"`" & WScript.Arguments(0) & `"`"`"`", 0, True)"
  $action=New-ScheduledTaskAction -Execute "$env:WINDIR\System32\wscript.exe" -Argument "//B //Nologo `"$vbs`" `"$cmd`"" -WorkingDirectory $dir
  $trigger=@((New-ScheduledTaskTrigger -AtLogOn -User $user),(New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 5)))
  $principal=New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
  $settings=New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1) -MultipleInstances IgnoreNew -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
  Register-ScheduledTask -TaskName $task -Action $action -Trigger $trigger -Principal $principal -Settings $settings | Out-Null
  Write-Host 'Tarefa criada para este utilizador. Nao funciona antes do logon.'
  if ($StartNow) {Start-ScheduledTask -TaskName $task}
} elseif ($StartNow) {
  & $python $launcher run --origin $Origin --db $db
} else {Write-Host "Para iniciar: .\Instalar_Privado_V43.ps1 -Origin '$Origin' -StartNow"}
Write-Host 'Nenhuma regra Tailscale, firewall ou Funnel foi alterada.'
