# Idempotent Afterparty SQL on BOTH databases (test + prod catalog).
# Usage: set env SQLCMD_USER and SQLCMD_PASSWORD (or pass -User / -PasswordSecure)
param(
  [string]$Server = 'pulsator-prod.database.windows.net',
  [string[]]$Databases = @('eventjoy-apptest', 'eventjoy-test'),
  [string]$User = $env:SQLCMD_USER,
  [string]$Password = $env:SQLCMD_PASSWORD
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$scripts = @(
  'ap-afterparty-phase1.sql',
  'ap-afterparty-catalog-phase-a.sql',
  'ap-afterparty-catalog-popularity-filename.sql',
  'ap-afterparty-sysadmin-catalog-b1.sql',
  'ap-afterparty-catalog-youtube-videoid.sql',
  'ap-afterparty-catalog-mediabloburl.sql'
)

if (-not $User -or -not $Password) {
  Write-Error 'Set SQLCMD_USER and SQLCMD_PASSWORD environment variables (e.g. pulsator_root).'
}

foreach ($db in $Databases) {
  Write-Host "=== Database: $db ===" -ForegroundColor Cyan
  foreach ($file in $scripts) {
    $path = Join-Path $root "scripts\$file"
    if (-not (Test-Path $path)) {
      Write-Warning "Skip missing: $file"
      continue
    }
    Write-Host "  -> $file"
    $env:SQLCMDPASSWORD = $Password
    sqlcmd -S $Server -d $db -U $User -C -b -i $path
    if ($LASTEXITCODE -ne 0) {
      Remove-Item Env:SQLCMDPASSWORD -ErrorAction SilentlyContinue
      throw "sqlcmd failed on $db : $file (exit $LASTEXITCODE)"
    }
    Remove-Item Env:SQLCMDPASSWORD -ErrorAction SilentlyContinue
  }
  $env:SQLCMDPASSWORD = $Password
  sqlcmd -S $Server -d $db -U $User -C -Q @"
SELECT 'CatalogTracks' AS T, COUNT(*) AS C FROM AP.CatalogTracks WHERE ActiveFlg=1;
SELECT COL_LENGTH('AP.CatalogTracks','PopularityScore') AS HasPop, COL_LENGTH('AP.CatalogTracks','YouTubeVideoId') AS HasYt, COL_LENGTH('AP.CatalogTracks','MediaBlobUrl') AS HasMediaBlobUrl;
"@
  Remove-Item Env:SQLCMDPASSWORD -ErrorAction SilentlyContinue
}

Write-Host 'Done (both DBs).' -ForegroundColor Green