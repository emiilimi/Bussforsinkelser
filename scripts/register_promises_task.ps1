# Registrer "Bussforsinkelser loftelogg" (scripts/promises_daily.ps1), 07:30 daglig
# - etter nattjobben (06:00), sa etterkontrollen ser garsdagen.
#
# Uten administrator: kjorer bare nar du er logget inn (Interactive).
# Som administrator (anbefalt, som nattjobben): S4U, kjorer ogsa med last skjerm.
#   Start-Process powershell -Verb RunAs -ArgumentList '-ExecutionPolicy Bypass -File "<sti>\scripts\register_promises_task.ps1"'
# Se register_tasks.ps1 i hovedmappa for hvorfor S4U og batteri-innstillingene.
$ErrorActionPreference = "Stop"
$repo = Split-Path $PSScriptRoot -Parent
$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole(
  [Security.Principal.WindowsBuiltInRole]::Administrator)
$action = New-ScheduledTaskAction -Execute "powershell.exe" `
  -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$repo\scripts\promises_daily.ps1`"" -WorkingDirectory $repo
$trigger = New-ScheduledTaskTrigger -Daily -At 07:30
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
  -ExecutionTimeLimit (New-TimeSpan -Hours 3) -MultipleInstances IgnoreNew
$logon = if ($isAdmin) { "S4U" } else { "Interactive" }
$principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType $logon -RunLevel Limited
Register-ScheduledTask -TaskName "Bussforsinkelser loftelogg" -Force `
  -Description "Logger reiseplanleggerens lofter og sjekker dem mot faktiske tider (pipeline/promises/)." `
  -Action $action -Trigger $trigger -Settings $settings -Principal $principal | Out-Null
Write-Host "Registrert ($logon). Kjor na: Start-ScheduledTask -TaskName 'Bussforsinkelser loftelogg'"
