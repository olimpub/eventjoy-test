<#
.SYNOPSIS
  KEZI futtatas: zenetar (AP.CatalogTracks) hianyzo MP3-inak letoltese + feltoltese (egy menet).
  (A worker ugyanezt csinalja, ha a config.json-ban CatalogBackfill = true.)

.DESCRIPTION
  AP.CatalogTracks.MediaBlobUrl IS NULL -> ytsearch1:"Artist - Title" (vagy -Url) -> ap-media/catalog/{Id}.mp3
  Kornyezetenkent kulon fut (Id-k kornyezetenkent elterhetnek). Mindket kornyezet (-Env Both) = azonos zenetar.
  Elofeltetel: scripts\ap-audio\setup.ps1 (egyszer).

.EXAMPLE
  .\scripts\fetch-ap-catalog-audio.ps1 -Env Both -Preview -Limit 10
  .\scripts\fetch-ap-catalog-audio.ps1 -Env Both -Limit 10
  .\scripts\fetch-ap-catalog-audio.ps1 -Env Prod -Ids 42 -Url "https://www.youtube.com/watch?v=..."
#>
[CmdletBinding()]
param(
  [ValidateSet('Prod', 'Test', 'Both')][string]$Env = 'Both',
  [int[]]$Ids,
  [string]$Url,
  [int]$Limit = 25,
  [switch]$Preview,
  [switch]$DryRun
)
$ErrorActionPreference = 'Stop'
if ($Url -and (-not $Ids -or $Ids.Count -ne 1 -or $Env -eq 'Both')) { throw '-Url csak pontosan egy -Ids ertekkel es egy kornyezettel (-Env Prod|Test) hasznalhato' }
if ($Ids -and $Env -eq 'Both') { throw '-Ids kornyezetenkent mas lehet: add meg az -Env Prod vagy Test erteket' }
. (Join-Path $PSScriptRoot 'ap-audio\ApAudio.Common.ps1')
$cfg = Get-ApConfig
$names = if ($Env -eq 'Both') { @('Prod', 'Test') } else { @($Env) }
$stats = Invoke-ApAudioPass -Config $cfg -Mode Catalog -EnvNames $names -Ids $Ids -Url $Url -Limit $Limit -Preview:$Preview -DryRun:$DryRun -IgnoreState
if (-not $Preview) { Write-ApLog ("Kesz: ok={0} hiba={1} (varakozo: {2})" -f $stats.Ok, $stats.Failed, $stats.Pending) }
elseif ($stats.Pending -eq 0) { Write-ApLog 'Minden szamnak van hangja.' }
