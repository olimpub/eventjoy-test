<#
.SYNOPSIS
  EventJoy Afterparty audio worker kezelese (Windows Utemezett feladat = "szolgaltatas", bejelentkezeskor indul).

.PARAMETER Action
  Install    - scriptek masolasa %LOCALAPPDATA%\EventJoyAudio\bin-be + feladat regisztralasa + inditas
  Uninstall  - leallitas + feladat torlese (a config marad)
  Start | Stop | Restart
  Status     - allapot, utolso futas, fuggo szamok, utolso log sorok
  Logs       - utolso 60 log sor (-Follow: folyamatosan kovet)
  Run        - a worker futtatasa ebben az ablakban (lathato, Ctrl+C-vel leall)
  ResetState - az ujraprobalasi szamlalok torlese (feladott szamok ujra probalkozhatnak)

.NOTES
  A feladat ugyanazzal a Windows-felhasznaloval fut, aki a setup.ps1-et futtatta (DPAPI miatt),
  es bejelentkezeskor indul. A gep legyen bekapcsolva + be legyen jelentkezve az esemeny alatt.
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)]
  [ValidateSet('Install', 'Uninstall', 'Start', 'Stop', 'Restart', 'Status', 'Logs', 'Run', 'ResetState')]
  [string]$Action,
  [switch]$Follow
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'ApAudio.Common.ps1')

$taskName = 'EventJoy-AP-Audio-Worker'
$binDir = Join-Path $script:ApRoot 'bin'

function Get-Task { Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue }

function Stop-WorkerProcess {
  Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" -ErrorAction SilentlyContinue |
    Where-Object { $_.CommandLine -like '*EventJoyAudio*worker.ps1*' } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
}

switch ($Action) {
  'Install' {
    if (-not (Test-Path -LiteralPath $script:ConfigPath)) { throw 'Nincs config - futtasd elobb a setup.ps1-et.' }
    New-Item -ItemType Directory -Force -Path $binDir | Out-Null
    Copy-Item -Path (Join-Path $PSScriptRoot '*.ps1') -Destination $binDir -Force
    $worker = Join-Path $binDir 'worker.ps1'
    $user = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name

    $actionObj = New-ScheduledTaskAction -Execute 'powershell.exe' `
      -Argument ('-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "{0}"' -f $worker)
    $trigger = New-ScheduledTaskTrigger -AtLogOn -User $user
    $principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
    $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable `
      -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero) `
      -MultipleInstances IgnoreNew

    if (Get-Task) { Stop-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue; Stop-WorkerProcess; Unregister-ScheduledTask -TaskName $taskName -Confirm:$false }
    Register-ScheduledTask -TaskName $taskName -Action $actionObj -Trigger $trigger -Principal $principal -Settings $settings `
      -Description 'EventJoy Afterparty: hianyzo hangfajlok letoltese es feltoltese' | Out-Null
    Start-ScheduledTask -TaskName $taskName
    Write-Host "Telepitve es elinditva: $taskName (felhasznalo: $user)" -ForegroundColor Green
    Write-Host 'Allapot: .\scripts\ap-audio\service.ps1 -Action Status'
  }
  'Uninstall' {
    if (Get-Task) { Stop-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue; Unregister-ScheduledTask -TaskName $taskName -Confirm:$false }
    Stop-WorkerProcess
    Write-Host ('Eltavolitva (a config + logok megmaradtak: ' + $script:ApRoot + ')')
  }
  'Start'   { if (-not (Get-Task)) { throw 'Nincs telepitve (Install).' }; Start-ScheduledTask -TaskName $taskName; Write-Host 'Elinditva.' }
  'Stop'    { Stop-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue; Stop-WorkerProcess; Write-Host 'Leallitva.' }
  'Restart' { Stop-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue; Stop-WorkerProcess; Start-Sleep -Seconds 2; Start-ScheduledTask -TaskName $taskName; Write-Host 'Ujrainditva.' }
  'Run'     { & (Join-Path $PSScriptRoot 'worker.ps1') }
  'ResetState' {
    if (Test-Path -LiteralPath $script:StatePath) { Remove-Item -LiteralPath $script:StatePath -Force }
    Write-Host 'Ujraprobalasi allapot torolve.'
  }
  'Logs' {
    $file = Get-ChildItem -LiteralPath $script:LogDir -Filter 'worker-*.log' -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending | Select-Object -First 1
    if (-not $file) { Write-Host 'Meg nincs log.'; break }
    if ($Follow) { Get-Content -LiteralPath $file.FullName -Tail 40 -Wait -Encoding UTF8 } else { Get-Content -LiteralPath $file.FullName -Tail 60 -Encoding UTF8 }
  }
  'Status' {
    $task = Get-Task
    if ($task) {
      $info = Get-ScheduledTaskInfo -TaskName $taskName
      Write-Host ("Feladat: {0} | allapot: {1} | utolso inditas: {2} | utolso eredmeny: {3}" -f $taskName, $task.State, $info.LastRunTime, $info.LastTaskResult)
    }
    else { Write-Host 'Feladat: NINCS telepitve (service.ps1 -Action Install)' -ForegroundColor Yellow }

    if (Test-Path -LiteralPath $script:HeartbeatPath) {
      $hb = Get-Content -LiteralPath $script:HeartbeatPath -Raw | ConvertFrom-Json
      $age = [int]((Get-Date) - [DateTime]::Parse($hb.Time)).TotalSeconds
      $color = if ($age -lt 180) { 'Green' } else { 'Red' }
      Write-Host ("Heartbeat: {0} mp-cel ezelott | PID {1} | utolso menet: kesz={2} hiba={3} kihagyva={4} varakozo={5} | {6}" -f $age, $hb.Pid, $hb.Ok, $hb.Failed, $hb.Skipped, $hb.Pending, $hb.Note) -ForegroundColor $color
    }
    else { Write-Host 'Heartbeat: meg nem futott.' -ForegroundColor Yellow }

    try {
      $cfg = Get-ApConfig
      foreach ($t in ($cfg.Environments | Where-Object { $_.Enabled })) {
        $ev = @(Get-ApPendingEventTracks $cfg $t 0 500 0).Count
        $cat = @(Get-ApPendingCatalogTracks $cfg $t $null 5000).Count
        Write-Host ("[{0}] letoltesre var: event szam={1} | katalogus (nincs hang)={2}" -f $t.Name, $ev, $cat)
      }
    } catch { Write-Host "DB lekerdezes hiba: $($_.Exception.Message)" -ForegroundColor Red }

    $state = Get-ApState
    $gaveUp = @($state.Keys | Where-Object { $state[$_].Attempts -ge $cfg.MaxAttempts })
    if ($state.Count) { Write-Host ("Ujraprobalas alatt: {0} | feladott: {1}" -f $state.Count, $gaveUp.Count) }
    $file = Get-ChildItem -LiteralPath $script:LogDir -Filter 'worker-*.log' -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending | Select-Object -First 1
    if ($file) { Write-Host '--- utolso log sorok ---'; Get-Content -LiteralPath $file.FullName -Tail 12 -Encoding UTF8 }
  }
}
