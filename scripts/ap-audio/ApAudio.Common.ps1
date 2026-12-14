# EventJoy Afterparty audio toolkit - kozos fuggvenyek (dot-source: . .\ApAudio.Common.ps1)
# ASCII-only forras (Windows PowerShell 5.1 kompatibilis).
#
# Mit csinal a toolkit?
#   - Event mod:   AP.Tracks sorok (SourceType=YouTube, van YouTubeVideoId, nincs LocalFilePath)
#                  -> a PONTOS videot letolti MP3-nak -> ap-media/{EventId}/{TrackId}.mp3 -> SourceType=Local
#   - Catalog mod: AP.CatalogTracks sorok MediaBlobUrl nelkul -> ytsearch1:"Artist - Title" -> ap-media/catalog/{Id}.mp3
# Minden beallitas (SQL, storage kulcsok) a config.json-ban van (setup.ps1 hozza letre, DPAPI-vel titkositva).

$script:ApRoot      = Join-Path $env:LOCALAPPDATA 'EventJoyAudio'
$script:ConfigPath  = Join-Path $script:ApRoot 'config.json'
$script:StatePath   = Join-Path $script:ApRoot 'state.json'
$script:LogDir      = Join-Path $script:ApRoot 'logs'
$script:ToolsDir    = Join-Path $script:ApRoot 'tools'
$script:WorkDir     = Join-Path $script:ApRoot 'work'
$script:HeartbeatPath = Join-Path $script:ApRoot 'heartbeat.json'

$OutputEncoding = [Console]::OutputEncoding = [System.Text.Encoding]::UTF8

# ---------------------------------------------------------------- secrets (DPAPI, csak ez a Windows-felhasznalo olvassa)
function Protect-ApSecret([string]$Plain) {
  ConvertFrom-SecureString (ConvertTo-SecureString $Plain -AsPlainText -Force)
}
function Unprotect-ApSecret([string]$Encrypted) {
  $ss = ConvertTo-SecureString $Encrypted
  $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($ss)
  try { [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr) }
  finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr) }
}

# ---------------------------------------------------------------- logging
function Write-ApLog([string]$Message, [string]$Level = 'INFO') {
  $line = '{0} [{1}] {2}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $Level, $Message
  $color = switch ($Level) { 'ERROR' { 'Red' } 'WARN' { 'Yellow' } default { 'Gray' } }
  Write-Host $line -ForegroundColor $color
  try {
    New-Item -ItemType Directory -Force -Path $script:LogDir | Out-Null
    $file = Join-Path $script:LogDir ('worker-{0}.log' -f (Get-Date -Format 'yyyyMMdd'))
    Add-Content -LiteralPath $file -Value $line -Encoding UTF8
  } catch { }
}

function Remove-ApOldLogs([int]$Days = 14) {
  try {
    Get-ChildItem -LiteralPath $script:LogDir -Filter 'worker-*.log' -ErrorAction SilentlyContinue |
      Where-Object { $_.LastWriteTime -lt (Get-Date).AddDays(-$Days) } | Remove-Item -Force -ErrorAction SilentlyContinue
  } catch { }
}

# ---------------------------------------------------------------- config
function Get-ApConfig {
  if (-not (Test-Path -LiteralPath $script:ConfigPath)) {
    throw "Nincs config: $($script:ConfigPath). Futtasd elobb: scripts\ap-audio\setup.ps1"
  }
  $raw = Get-Content -LiteralPath $script:ConfigPath -Raw -Encoding UTF8 | ConvertFrom-Json
  $cfg = [ordered]@{
    SqlServer          = [string]$raw.SqlServer
    SqlUser            = [string]$raw.SqlUser
    SqlPassword        = Unprotect-ApSecret ([string]$raw.SqlPasswordEnc)
    PollSeconds        = [int]$raw.PollSeconds
    RetryMinutes       = [int]$raw.RetryMinutes
    MaxAttempts        = [int]$raw.MaxAttempts
    MaxAgeDays         = [int]$raw.MaxAgeDays
    MaxMinutes         = [int]$raw.MaxMinutes
    MaxMegabytes       = [int]$raw.MaxMegabytes
    CatalogBackfill    = [bool]$raw.CatalogBackfill
    CatalogBatch       = [int]$raw.CatalogBatch
    CookiesFromBrowser = [string]$raw.CookiesFromBrowser
    Environments       = @()
  }
  foreach ($e in @($raw.Environments)) {
    $cfg.Environments += [pscustomobject]@{
      Name    = [string]$e.Name
      Enabled = [bool]$e.Enabled
      Db      = [string]$e.Db
      Account = [string]$e.Account
      Conn    = Unprotect-ApSecret ([string]$e.ConnEnc)
    }
  }
  [pscustomobject]$cfg
}

function New-ApSqlConnection($Config, [string]$Database) {
  $cs = "Server=tcp:$($Config.SqlServer),1433;Initial Catalog=$Database;User ID=$($Config.SqlUser);Password=$($Config.SqlPassword);Encrypt=True;TrustServerCertificate=False;Connection Timeout=60;"
  $c = New-Object System.Data.SqlClient.SqlConnection $cs
  $c.Open()
  $c
}

# ---------------------------------------------------------------- tools (yt-dlp + ffmpeg)
function Get-ApToolPaths {
  [pscustomobject]@{
    Dir    = $script:ToolsDir
    YtDlp  = Join-Path $script:ToolsDir 'yt-dlp.exe'
    Ffmpeg = Join-Path $script:ToolsDir 'ffmpeg.exe'
  }
}

function Install-ApTools([switch]$Force) {
  $t = Get-ApToolPaths
  New-Item -ItemType Directory -Force -Path $t.Dir | Out-Null
  if ($Force -or -not (Test-Path -LiteralPath $t.YtDlp)) {
    Write-ApLog 'yt-dlp.exe letoltese...'
    Invoke-WebRequest -Uri 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe' -OutFile $t.YtDlp -UseBasicParsing
  }
  if ($Force -or -not (Test-Path -LiteralPath $t.Ffmpeg)) {
    $work = Join-Path ([IO.Path]::GetTempPath()) ('ej-ffmpeg-' + [Guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Force -Path $work | Out-Null
    try {
      Write-ApLog 'ffmpeg letoltese (BtbN win64)...'
      $zip = Join-Path $work 'ffmpeg.zip'
      Invoke-WebRequest -Uri 'https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-win64-gpl.zip' -OutFile $zip -UseBasicParsing
      $x = Join-Path $work 'x'
      Expand-Archive -LiteralPath $zip -DestinationPath $x -Force
      $bin = Get-ChildItem -Path $x -Recurse -Directory -Filter 'bin' | Where-Object { Test-Path (Join-Path $_.FullName 'ffmpeg.exe') } | Select-Object -First 1
      if (-not $bin) { throw 'ffmpeg bin mappa nem talalhato a csomagban' }
      Copy-Item -LiteralPath (Join-Path $bin.FullName 'ffmpeg.exe') -Destination $t.Ffmpeg -Force
      Copy-Item -LiteralPath (Join-Path $bin.FullName 'ffprobe.exe') -Destination (Join-Path $t.Dir 'ffprobe.exe') -Force
    }
    finally { Remove-Item -LiteralPath $work -Recurse -Force -ErrorAction SilentlyContinue }
  }
  if (-not (Test-Path -LiteralPath $t.YtDlp) -or -not (Test-Path -LiteralPath $t.Ffmpeg)) { throw 'Az eszkozok telepitese sikertelen' }
  $t
}

function Update-ApYtDlp {
  $t = Get-ApToolPaths
  if (-not (Test-Path -LiteralPath $t.YtDlp)) { return }
  try { & $t.YtDlp -U 2>&1 | Out-Null } catch { }
}

# ---------------------------------------------------------------- yt-dlp futtatas (Unicode-biztos)
function Invoke-ApYt($Config, [string[]]$YtArgs) {
  $t = Get-ApToolPaths
  $psi = New-Object System.Diagnostics.ProcessStartInfo
  $psi.FileName = $t.YtDlp
  $all = @($YtArgs)
  if ($Config.CookiesFromBrowser) { $all = @('--cookies-from-browser', $Config.CookiesFromBrowser) + $all }
  $quoted = $all | ForEach-Object { '"' + ($_ -replace '"', '') + '"' }
  $psi.Arguments = ($quoted -join ' ')
  $psi.UseShellExecute = $false
  $psi.RedirectStandardOutput = $true
  $psi.RedirectStandardError = $true
  $psi.StandardOutputEncoding = [System.Text.Encoding]::UTF8
  $psi.StandardErrorEncoding = [System.Text.Encoding]::UTF8
  $psi.EnvironmentVariables['PYTHONIOENCODING'] = 'utf-8'
  $psi.CreateNoWindow = $true
  $p = [System.Diagnostics.Process]::Start($psi)
  $outTask = $p.StandardOutput.ReadToEndAsync()
  $errTask = $p.StandardError.ReadToEndAsync()
  $p.WaitForExit()
  [pscustomobject]@{ Code = $p.ExitCode; Out = $outTask.Result.Trim(); Err = $errTask.Result.Trim() }
}

function Get-ApSha1([string]$Text) {
  $sha = [System.Security.Cryptography.SHA1]::Create()
  ($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($Text)) | ForEach-Object { $_.ToString('x2') }) -join ''
}

# Letoltes MP3-ba (pass-on beluli cache: ugyanaz a forras ketszer nem tolt le)
function Get-ApMp3($Config, [string]$Source, [string]$CacheKey) {
  $t = Get-ApToolPaths
  $dir = Join-Path $script:WorkDir ('cache\' + (Get-ApSha1 $CacheKey))
  New-Item -ItemType Directory -Force -Path $dir | Out-Null
  $existing = Get-ChildItem -LiteralPath $dir -Filter *.mp3 -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($existing) { return [pscustomobject]@{ Ok = $true; Path = $existing.FullName; Error = '' } }
  $res = Invoke-ApYt $Config @(
    '--no-playlist', '--no-warnings', '--match-filter', ('duration<=' + ($Config.MaxMinutes * 60)),
    '-x', '--audio-format', 'mp3', '--audio-quality', '192K', '--ffmpeg-location', $t.Dir,
    '-o', (Join-Path $dir 'audio.%(ext)s'), $Source)
  $mp3 = Get-ChildItem -LiteralPath $dir -Filter *.mp3 -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($res.Code -ne 0 -or -not $mp3) {
    $msg = if ($res.Err) { $res.Err } elseif ($res.Out) { $res.Out } else { 'nincs MP3 (hossz-szuro?)' }
    if ($msg.Length -gt 400) { $msg = $msg.Substring(0, 400) }
    return [pscustomobject]@{ Ok = $false; Path = $null; Error = $msg }
  }
  [pscustomobject]@{ Ok = $true; Path = $mp3.FullName; Error = '' }
}

function Clear-ApCache {
  try { Remove-Item -LiteralPath (Join-Path $script:WorkDir 'cache') -Recurse -Force -ErrorAction SilentlyContinue } catch { }
}

# ---------------------------------------------------------------- retry allapot
function Get-ApState {
  $state = @{}
  if (Test-Path -LiteralPath $script:StatePath) {
    try {
      $raw = Get-Content -LiteralPath $script:StatePath -Raw -Encoding UTF8 | ConvertFrom-Json
      foreach ($p in $raw.PSObject.Properties) {
        $state[$p.Name] = @{ Attempts = [int]$p.Value.Attempts; NextTry = [string]$p.Value.NextTry; Error = [string]$p.Value.Error }
      }
    } catch { }
  }
  $state
}
function Save-ApState($State) {
  New-Item -ItemType Directory -Force -Path $script:ApRoot | Out-Null
  ($State | ConvertTo-Json -Depth 4) | Set-Content -LiteralPath $script:StatePath -Encoding UTF8
}
function Test-ApShouldTry($Config, $State, [string]$Key) {
  if (-not $State.ContainsKey($Key)) { return $true }
  $s = $State[$Key]
  if ($s.Attempts -ge $Config.MaxAttempts) { return $false }
  [DateTime]::Parse($s.NextTry) -le (Get-Date)
}
function Set-ApFailure($Config, $State, [string]$Key, [string]$Err) {
  $n = 1
  if ($State.ContainsKey($Key)) { $n = $State[$Key].Attempts + 1 }
  $State[$Key] = @{ Attempts = $n; NextTry = (Get-Date).AddMinutes($Config.RetryMinutes * $n).ToString('o'); Error = $Err }
}

# ---------------------------------------------------------------- feltoltes
function Send-ApBlob($Target, [string]$BlobName, [string]$FilePath) {
  # PS 5.1: az stderr-re irt WARNING (pl. "Unable to check if your CLI is up-to-date") $ErrorActionPreference='Stop' mellett
  # NativeCommandError-t dobna (ures uzenettel) -> ideiglenesen Continue + stderr osszefuzes, a kimenetet eldobjuk.
  $prevEap = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  $env:AZURE_CORE_ONLY_SHOW_ERRORS = 'true'
  $env:AZURE_CORE_COLLECT_TELEMETRY = 'false'
  try {
    $out = & az storage blob upload --connection-string $Target.Conn --container-name ap-media --name $BlobName `
      --file $FilePath --content-type 'audio/mpeg' --overwrite true --only-show-errors -o none 2>&1
    $code = $LASTEXITCODE
  }
  finally { $ErrorActionPreference = $prevEap }
  if ($code -ne 0) {
    $detail = (($out | ForEach-Object { "$_" }) -join ' ').Trim()
    if ($detail.Length -gt 300) { $detail = $detail.Substring(0, 300) }
    throw "Blob feltoltes sikertelen: $($Target.Account)/ap-media/$BlobName (az kod $code) $detail"
  }
  "https://$($Target.Account).blob.core.windows.net/ap-media/$BlobName"
}

# ---------------------------------------------------------------- lekerdezesek
function Get-ApPendingEventTracks($Config, $Target, [int]$EventId, [int]$Limit, [int]$MaxAgeDays) {
  $rows = @()
  $c = New-ApSqlConnection $Config $Target.Db
  try {
    $cmd = $c.CreateCommand()
    $where = "ActiveFlg = 1 AND SourceType = N'YouTube' AND (YouTubeVideoId IS NOT NULL OR AudioSearchQuery IS NOT NULL) AND (LocalFilePath IS NULL OR LocalFilePath = N'') AND EventId IS NOT NULL"
    if ($EventId -gt 0) { $where += ' AND EventId = @e'; $null = $cmd.Parameters.Add('@e', [System.Data.SqlDbType]::BigInt).Value = [int64]$EventId }
    if ($MaxAgeDays -gt 0) { $where += ' AND CreatedAt > DATEADD(day, -@d, SYSDATETIMEOFFSET())'; $null = $cmd.Parameters.Add('@d', [System.Data.SqlDbType]::Int).Value = $MaxAgeDays }
    $cmd.CommandText = "SELECT TOP ($([int]$Limit)) Id, EventId, Artist, Title, YouTubeVideoId, AudioSearchQuery FROM AP.Tracks WHERE $where ORDER BY Id"
    $r = $cmd.ExecuteReader()
    while ($r.Read()) {
      $rows += [pscustomobject]@{ Id = [int64]$r['Id']; EventId = [int64]$r['EventId']; Artist = $r['Artist'].ToString(); Title = $r['Title'].ToString(); VideoId = $r['YouTubeVideoId'].ToString(); SearchQuery = $r['AudioSearchQuery'].ToString() }
    }
    $r.Close()
  }
  finally { $c.Close() }
  $rows
}

function Get-ApPendingCatalogTracks($Config, $Target, [int[]]$Ids, [int]$Limit) {
  $rows = @()
  $c = New-ApSqlConnection $Config $Target.Db
  try {
    $cmd = $c.CreateCommand()
    if ($Ids -and $Ids.Count -gt 0) {
      $idList = ($Ids | ForEach-Object { [int]$_ }) -join ','
      $cmd.CommandText = "SELECT Id, Artist, Title FROM AP.CatalogTracks WHERE ActiveFlg = 1 AND Id IN ($idList) ORDER BY Id"
    }
    else {
      $cmd.CommandText = "SELECT TOP ($([int]$Limit)) Id, Artist, Title FROM AP.CatalogTracks WHERE ActiveFlg = 1 AND MediaBlobUrl IS NULL ORDER BY Id"
    }
    $r = $cmd.ExecuteReader()
    while ($r.Read()) {
      $rows += [pscustomobject]@{ Id = [int64]$r['Id']; Artist = $r['Artist'].ToString(); Title = $r['Title'].ToString() }
    }
    $r.Close()
  }
  finally { $c.Close() }
  $rows
}

# ---------------------------------------------------------------- egy menet (worker + kezi scriptek is ezt hasznaljak)
function Invoke-ApAudioPass {
  param(
    $Config,
    [ValidateSet('Event', 'Catalog', 'Both')][string]$Mode = 'Event',
    [string[]]$EnvNames,
    [int]$EventId = 0,
    [int[]]$Ids,
    [string]$Url,
    [int]$Limit = 50,
    [int]$MaxAgeDays = 0,
    [switch]$Preview,
    [switch]$DryRun,
    [switch]$IgnoreState
  )
  $stats = [pscustomobject]@{ Ok = 0; Failed = 0; Skipped = 0; Pending = 0 }
  $state = Get-ApState
  $maxBytes = $Config.MaxMegabytes * 1MB
  $targets = @($Config.Environments | Where-Object { $_.Enabled -and ((-not $EnvNames) -or ($EnvNames -contains $_.Name)) })
  if (-not $targets.Count) { Write-ApLog 'Nincs engedelyezett kornyezet a configban.' 'WARN'; return $stats }

  foreach ($Target in $targets) {
    $jobs = @()
    if ($Mode -eq 'Event' -or $Mode -eq 'Both') {
      foreach ($t in (Get-ApPendingEventTracks $Config $Target $EventId $Limit $MaxAgeDays)) {
        $jobs += [pscustomobject]@{
          Kind = 'ev'; Key = "$($Target.Name)|ev|$($t.Id)"; Label = "[$($Target.Name)] event $($t.EventId) track #$($t.Id) $($t.Artist) - $($t.Title)"
          Source = $(if ($t.VideoId) { "https://www.youtube.com/watch?v=$($t.VideoId)" } else { "ytsearch1:$($t.SearchQuery)" })
          CacheKey = $(if ($t.VideoId) { "id:$($t.VideoId)" } else { "q:ytsearch1:$($t.SearchQuery)" })
          Blob = "$($t.EventId)/$($t.Id).mp3"; Row = $t
        }
      }
    }
    if ($Mode -eq 'Catalog' -or $Mode -eq 'Both') {
      $catLimit = if ($Mode -eq 'Both') { $Config.CatalogBatch } else { $Limit }
      foreach ($t in (Get-ApPendingCatalogTracks $Config $Target $Ids $catLimit)) {
        $src = if ($Url) { $Url } else { "ytsearch1:$($t.Artist) - $($t.Title)" }
        $jobs += [pscustomobject]@{
          Kind = 'cat'; Key = "$($Target.Name)|cat|$($t.Id)"; Label = "[$($Target.Name)] katalogus #$($t.Id) $($t.Artist) - $($t.Title)"
          Source = $src; CacheKey = "q:$src"; Blob = "catalog/$($t.Id).mp3"; Row = $t
        }
      }
    }
    $stats.Pending += $jobs.Count

    foreach ($job in $jobs) {
      if ($Preview) {
        $res = Invoke-ApYt $Config @('--no-playlist', '--no-warnings', '--simulate', '--print', '%(title)s | %(uploader)s | %(duration_string)s | https://www.youtube.com/watch?v=%(id)s', $job.Source)
        $info = if ($res.Code -eq 0 -and $res.Out) { $res.Out } else { "NINCS TALALAT / HIBA: $($res.Err)" }
        Write-ApLog "$($job.Label)`n      -> $info"
        continue
      }
      if (-not $IgnoreState -and -not (Test-ApShouldTry $Config $state $job.Key)) { $stats.Skipped++; continue }

      Write-ApLog "$($job.Label) - letoltes..."
      $dl = Get-ApMp3 $Config $job.Source $job.CacheKey
      if (-not $dl.Ok) {
        Write-ApLog "$($job.Label) - LETOLTES HIBA: $($dl.Error)" 'ERROR'
        Set-ApFailure $Config $state $job.Key $dl.Error; $stats.Failed++; continue
      }
      $size = (Get-Item -LiteralPath $dl.Path).Length
      if ($size -gt $maxBytes) {
        $msg = ('Tul nagy: {0:N1} MB (max {1} MB)' -f ($size / 1MB), $Config.MaxMegabytes)
        Write-ApLog "$($job.Label) - $msg" 'WARN'
        Set-ApFailure $Config $state $job.Key $msg; $stats.Failed++; continue
      }
      if ($DryRun) { Write-ApLog ("$($job.Label) - DryRun OK {0:N1} MB ($($dl.Path))" -f ($size / 1MB)); continue }

      try {
        $blobUrl = Send-ApBlob $Target $job.Blob $dl.Path
        $c = New-ApSqlConnection $Config $Target.Db
        try {
          $u = $c.CreateCommand()
          if ($job.Kind -eq 'ev') {
            $u.CommandText = "UPDATE AP.Tracks SET SourceType = N'Local', LocalFilePath = @url WHERE Id = @id AND EventId = @e AND (LocalFilePath IS NULL OR LocalFilePath = N'')"
            $null = $u.Parameters.Add('@e', [System.Data.SqlDbType]::BigInt).Value = [int64]$job.Row.EventId
          }
          else {
            $u.CommandText = 'UPDATE AP.CatalogTracks SET MediaBlobUrl = @url, UpdatedAt = SYSDATETIMEOFFSET() WHERE Id = @id'
          }
          $null = $u.Parameters.Add('@url', [System.Data.SqlDbType]::NVarChar, 512).Value = $blobUrl
          $null = $u.Parameters.Add('@id', [System.Data.SqlDbType]::BigInt).Value = [int64]$job.Row.Id
          $null = $u.ExecuteNonQuery()
        }
        finally { $c.Close() }
        Write-ApLog ("$($job.Label) - KESZ ({0:N1} MB) -> $blobUrl" -f ($size / 1MB))
        $state.Remove($job.Key) | Out-Null
        $stats.Ok++
      }
      catch {
        $errMsg = $_.Exception.Message
        if ([string]::IsNullOrWhiteSpace($errMsg)) { $errMsg = ("{0} | {1}" -f $_.Exception.GetType().Name, ($_.InvocationInfo.PositionMessage -replace '\s+', ' ')) }
        Write-ApLog "$($job.Label) - FELTOLTES/DB HIBA: $errMsg" 'ERROR'
        Set-ApFailure $Config $state $job.Key $errMsg; $stats.Failed++
      }
      Start-Sleep -Seconds 2
    }
  }
  if (-not $Preview) { Save-ApState $state }
  Clear-ApCache
  $stats
}
