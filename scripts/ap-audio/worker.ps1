<#
.SYNOPSIS
  EventJoy Afterparty audio worker: folyamatosan figyeli a DB-t, es letolti/feltolti a hianyzo hangokat.

.DESCRIPTION
  Percenkent (PollSeconds) lefut egy "menet":
    - Event mod (mindig):  AP.Tracks: YouTube + VideoId + nincs LocalFilePath -> MP3 -> blob -> SourceType=Local
    - Katalogus mod (config: CatalogBackfill=true): AP.CatalogTracks MediaBlobUrl nelkul -> kereses -> blob
  Hibas szam: ujraprobalas novekvo varakozassal (RetryMinutes * proba), max MaxAttempts, utana feladja
  (service.ps1 -Action ResetState torli).
  Egyszerre csak egy peldany fut. Futas kozben a gep nem alszik el.

  Inditas: kezzel (foreground) vagy a service.ps1 -Action Install utan automatikusan bejelentkezeskor.
.PARAMETER Once   Egyetlen menet, utana kilep (teszteleshez).
#>
[CmdletBinding()]
param([switch]$Once)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'ApAudio.Common.ps1')

$created = $false
$mutex = New-Object System.Threading.Mutex($true, 'Local\EventJoyApAudioWorker', [ref]$created)
if (-not $created) { Write-Host 'A worker mar fut (masik peldany). Kilepes.'; exit 0 }

# Ne aludjon el a gep, amig a worker fut (ES_CONTINUOUS | ES_SYSTEM_REQUIRED)
try {
  Add-Type -Namespace EjWin -Name Power -MemberDefinition '[System.Runtime.InteropServices.DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint esFlags);' -ErrorAction SilentlyContinue
  [void][EjWin.Power]::SetThreadExecutionState([uint32]2147483649)
} catch { }

function Write-Heartbeat($Stats, [string]$Note) {
  try {
    New-Item -ItemType Directory -Force -Path $script:ApRoot | Out-Null
    [ordered]@{
      Time = (Get-Date).ToString('o'); Pid = $PID; Note = $Note
      Ok = $Stats.Ok; Failed = $Stats.Failed; Skipped = $Stats.Skipped; Pending = $Stats.Pending
    } | ConvertTo-Json | Set-Content -LiteralPath $script:HeartbeatPath -Encoding UTF8
  } catch { }
}

Write-ApLog "Worker indul (PID $PID)"
$lastYtUpdate = [DateTime]::MinValue
$lastLogClean = [DateTime]::MinValue
$emptyStats = [pscustomobject]@{ Ok = 0; Failed = 0; Skipped = 0; Pending = 0 }

try {
  while ($true) {
    $stats = $emptyStats
    try {
      $cfg = Get-ApConfig
      if (((Get-Date) - $lastYtUpdate).TotalHours -ge 24) { Update-ApYtDlp; $lastYtUpdate = Get-Date }
      if (((Get-Date) - $lastLogClean).TotalHours -ge 24) { Remove-ApOldLogs 14; $lastLogClean = Get-Date }
      $mode = if ($cfg.CatalogBackfill) { 'Both' } else { 'Event' }
      $stats = Invoke-ApAudioPass -Config $cfg -Mode $mode -Limit 25 -MaxAgeDays $cfg.MaxAgeDays
      Write-Heartbeat $stats 'ok'
    }
    catch {
      Write-ApLog "Menet hiba: $($_.Exception.Message)" 'ERROR'
      Write-Heartbeat $emptyStats ('hiba: ' + $_.Exception.Message)
    }
    if ($Once) { break }
    $sleep = 45
    try { if ($cfg -and $cfg.PollSeconds -ge 10) { $sleep = $cfg.PollSeconds } } catch { }
    Start-Sleep -Seconds $sleep
  }
}
finally {
  try { [void][EjWin.Power]::SetThreadExecutionState([uint32]2147483648) } catch { }
  $mutex.ReleaseMutex() | Out-Null
  Write-ApLog 'Worker leallt'
}
