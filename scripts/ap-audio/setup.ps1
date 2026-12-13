<#
.SYNOPSIS
  EventJoy Afterparty audio worker - TELEPITO. Egyszer kell lefuttatni azon a gepen, ahol a worker fut.

.DESCRIPTION
  Lepesek:
    1. Azure CLI ellenorzes / telepites (winget)
    2. az login (ha meg nincs bejelentkezve)
    3. SQL felhasznalo + jelszo bekerese (a jelszo DPAPI-vel titkositva kerul a configba)
    4. SQL kapcsolat + jogosultsag teszt (UPDATE AP.Tracks / AP.CatalogTracks) minden kornyezetre
    5. Storage kulcsok lekerese (a kapcsolati string titkositva kerul a configba) + ap-media kontener
    6. yt-dlp + ffmpeg letoltese
    7. config.json mentese: %LOCALAPPDATA%\EventJoyAudio\config.json

  A config a repon KIVUL van (nem commitolodik), a titkok csak ennek a Windows-felhasznalonak olvashatok.

.PARAMETER ImportSqlFromLocalSettings
  A SQL user/jelszo atvetele a backend repo local.settings.apptest.json fajljabol (nem kerdez ra).
.PARAMETER Environments
  Prod, Test (alap: mindketto - a dual-environment szabaly szerint).
#>
[CmdletBinding()]
param(
  [switch]$ImportSqlFromLocalSettings,
  [string]$LocalSettingsPath = 'C:\Dev\VsCode\EventJoy.Api\local.settings.apptest.json',
  [ValidateSet('Prod', 'Test')][string[]]$Environments = @('Prod', 'Test'),
  [string]$SqlServer = 'pulsator-prod.database.windows.net'
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'ApAudio.Common.ps1')

function Step([string]$n, [string]$text) { Write-Host ''; Write-Host "== $n  $text" -ForegroundColor Cyan }

$defs = @{
  Prod = @{ Db = 'eventjoy-test';    Account = 'eventjoyteststorage';    Rg = 'eventjoy-test-api_group' }
  Test = @{ Db = 'eventjoy-apptest'; Account = 'eventjoyappteststorage'; Rg = 'eventjoy-apptest_group' }
}

Step '1/7' 'Azure CLI'
if (-not (Get-Command az -ErrorAction SilentlyContinue)) {
  if (-not (Get-Command winget -ErrorAction SilentlyContinue)) {
    throw 'Az Azure CLI hianyzik, winget sincs. Telepitsd kezzel: https://aka.ms/installazurecliwindows , majd futtasd ujra a setupot.'
  }
  Write-Host 'Azure CLI telepitese (winget)...'
  winget install -e --id Microsoft.AzureCLI --accept-source-agreements --accept-package-agreements
  $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
  if (-not (Get-Command az -ErrorAction SilentlyContinue)) {
    throw 'Az Azure CLI telepult, de ebben az ablakban meg nem erheto el. Nyiss UJ PowerShell ablakot, es futtasd ujra a setupot.'
  }
}
Write-Host 'OK: az megvan'

Step '2/7' 'Azure bejelentkezes'
az account show -o none 2>$null
if ($LASTEXITCODE -ne 0) {
  Write-Host 'Bongeszo nyilik: jelentkezz be az EventJoy Azure fiokkal.'
  az login -o none
  if ($LASTEXITCODE -ne 0) { throw 'az login sikertelen' }
}
Write-Host ('OK: ' + (az account show --query 'user.name' -o tsv 2>$null))

Step '3/7' 'SQL hozzaferes'
$sqlUser = $null; $sqlPass = $null
if ($ImportSqlFromLocalSettings) {
  if (-not (Test-Path -LiteralPath $LocalSettingsPath)) { throw "Nincs: $LocalSettingsPath" }
  $cs = (Get-Content -LiteralPath $LocalSettingsPath -Raw | ConvertFrom-Json).Values.SqlConnectionString
  $sqlUser = [regex]::Match($cs, 'User ID=([^;]+)').Groups[1].Value
  $sqlPass = [regex]::Match($cs, 'Password=([^;]+)').Groups[1].Value
  Write-Host "Atveve a local.settings-bol (user: $sqlUser)"
}
else {
  $sqlUser = Read-Host 'SQL felhasznalo (pl. eventjoyapi)'
  $sec = Read-Host 'SQL jelszo' -AsSecureString
  $sqlPass = [Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec))
}
if (-not $sqlUser -or -not $sqlPass) { throw 'SQL user/jelszo kotelezo' }

Step '4/7' 'SQL kapcsolat es jogosultsag teszt'
$probe = [pscustomobject]@{ SqlServer = $SqlServer; SqlUser = $sqlUser; SqlPassword = $sqlPass }
foreach ($name in $Environments) {
  $db = $defs[$name].Db
  try {
    $c = New-ApSqlConnection $probe $db
    try {
      $q = $c.CreateCommand()
      $q.CommandText = "SELECT HAS_PERMS_BY_NAME(N'AP.Tracks','OBJECT','UPDATE'), HAS_PERMS_BY_NAME(N'AP.CatalogTracks','OBJECT','UPDATE'), HAS_PERMS_BY_NAME(N'AP.Tracks','OBJECT','SELECT')"
      $r = $q.ExecuteReader(); [void]$r.Read()
      $upT = [int]$r[0]; $upC = [int]$r[1]; $sel = [int]$r[2]; $r.Close()
      Write-Host ("[{0}] {1}: kapcsolat OK | SELECT AP.Tracks={2} | UPDATE AP.Tracks={3} | UPDATE AP.CatalogTracks={4}" -f $name, $db, $sel, $upT, $upC)
      if (-not $upT) { Write-Host "  FIGYELEM: nincs UPDATE joga az AP.Tracks-en - az event mod nem fog tudni irni!" -ForegroundColor Yellow }
      if (-not $upC) { Write-Host "  FIGYELEM: nincs UPDATE joga az AP.CatalogTracks-en - a katalogus mod nem fog tudni irni." -ForegroundColor Yellow }
    }
    finally { $c.Close() }
  }
  catch { throw "[$name] SQL kapcsolat sikertelen ($db): $($_.Exception.Message)" }
}

Step '5/7' 'Storage kulcsok'
$envCfg = @()
foreach ($name in $Environments) {
  $d = $defs[$name]
  $key = az storage account keys list -g $d.Rg -n $d.Account --query '[0].value' -o tsv 2>$null
  if (-not $key) { throw "[$name] Nem olvashato a storage kulcs ($($d.Account)). Van jogosultsagod az eventjoy Azure elofizetesen?" }
  $conn = "DefaultEndpointsProtocol=https;AccountName=$($d.Account);AccountKey=$key;EndpointSuffix=core.windows.net"
  az storage container create --name ap-media --connection-string $conn --public-access blob -o none 2>$null
  if ($LASTEXITCODE -ne 0) { throw "[$name] ap-media kontener ellenorzes sikertelen" }
  Write-Host "[$name] $($d.Account)/ap-media OK"
  $envCfg += [ordered]@{ Name = $name; Enabled = $true; Db = $d.Db; Account = $d.Account; ConnEnc = (Protect-ApSecret $conn) }
}

Step '6/7' 'yt-dlp + ffmpeg'
New-Item -ItemType Directory -Force -Path $script:ApRoot | Out-Null
[void](Install-ApTools)
Write-Host "OK: $($script:ToolsDir)"

Step '7/7' 'Config mentese'
$cfgObj = [ordered]@{
  SqlServer          = $SqlServer
  SqlUser            = $sqlUser
  SqlPasswordEnc     = (Protect-ApSecret $sqlPass)
  PollSeconds        = 45
  RetryMinutes       = 10
  MaxAttempts        = 5
  MaxAgeDays         = 14
  MaxMinutes         = 15
  MaxMegabytes       = 20
  CatalogBackfill    = $false
  CatalogBatch       = 3
  CookiesFromBrowser = ''
  Environments       = $envCfg
}
($cfgObj | ConvertTo-Json -Depth 6) | Set-Content -LiteralPath $script:ConfigPath -Encoding UTF8
Write-Host "Mentve: $($script:ConfigPath)"

Write-Host ''
Write-Host 'KESZ. Kovetkezo lepesek:' -ForegroundColor Green
Write-Host '  1) Proba:      .\scripts\fetch-ap-event-audio.ps1 -Env Prod -Preview'
Write-Host '  2) Szolgaltatas: .\scripts\ap-audio\service.ps1 -Action Install'
Write-Host '  3) Allapot:      .\scripts\ap-audio\service.ps1 -Action Status'
Write-Host 'Beallitasok (poll ido, katalogus-backfill, kornyezetek ki/be): a config.json szerkesztheto, de a *Enc mezoket ne ird at.'
