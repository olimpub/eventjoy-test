<#
.SYNOPSIS
  KEZI futtatas: DJ-keresesbol a setlistre tett YouTube szamok hangjanak letoltese + feltoltese (egy menet).
  (Folyamatosan futtatva: scripts\ap-audio\service.ps1 / worker.ps1 - ugyanezt csinalja percenkent.)

.DESCRIPTION
  AP.Tracks: SourceType=YouTube, van YouTubeVideoId, nincs LocalFilePath
    -> a PONTOS videot MP3-ba tolti (yt-dlp) -> ap-media/{EventId}/{TrackId}.mp3 -> SourceType=Local
  Elofeltetel: scripts\ap-audio\setup.ps1 (egyszer).

.EXAMPLE
  .\scripts\fetch-ap-event-audio.ps1 -Env Prod -Preview
  .\scripts\fetch-ap-event-audio.ps1 -Env Prod -EventId 113
#>
[CmdletBinding()]
param(
  [ValidateSet('Prod', 'Test', 'Both')][string]$Env = 'Prod',
  [int]$EventId = 0,
  [int]$Limit = 50,
  [switch]$Preview,
  [switch]$DryRun
)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'ap-audio\ApAudio.Common.ps1')
$cfg = Get-ApConfig
$names = if ($Env -eq 'Both') { @('Prod', 'Test') } else { @($Env) }
$stats = Invoke-ApAudioPass -Config $cfg -Mode Event -EnvNames $names -EventId $EventId -Limit $Limit -Preview:$Preview -DryRun:$DryRun -IgnoreState
if (-not $Preview) { Write-ApLog ("Kesz: ok={0} hiba={1} (varakozo: {2}). A DJ pulton frissits." -f $stats.Ok, $stats.Failed, $stats.Pending) }
elseif ($stats.Pending -eq 0) { Write-ApLog 'Nincs letoltesre varo szam.' }
