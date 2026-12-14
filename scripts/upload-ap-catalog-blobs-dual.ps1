# Import enriched catalog + upload MP3s to apptest & prod storage; set MediaBlobUrl on both DBs.
param(
  [string]$EnrichedJson = "$PSScriptRoot\dj-catalog-final-enriched.json",
  [string]$SetListDir = "C:\Eventjoy\DJ\SetList",
  [string]$SqlServer = "pulsator-prod.database.windows.net",
  [string]$SqlUser = $env:SQLCMD_USER,
  [string]$SqlPassword = $env:SQLCMD_PASSWORD,
  [switch]$SkipImport
)

$ErrorActionPreference = "Stop"

if (-not $SqlUser -or -not $SqlPassword) { throw "Set SQLCMD_USER and SQLCMD_PASSWORD" }
if (-not (Test-Path $EnrichedJson)) { throw "Missing $EnrichedJson" }

$testAccount = "eventjoyappteststorage"
$prodAccount = "eventjoyteststorage"

$testKey = az storage account keys list -g eventjoy-apptest_group -n $testAccount --query "[0].value" -o tsv
$prodKey = az storage account keys list -g eventjoy-test-api_group -n $prodAccount --query "[0].value" -o tsv
if (-not $testKey -or -not $prodKey) { throw "Could not read storage account keys" }

function ConnStr($account, $key) {
  "DefaultEndpointsProtocol=https;AccountName=$account;AccountKey=$key;EndpointSuffix=core.windows.net"
}

$databases = @("eventjoy-apptest", "eventjoy-test")
$storages = @(
  @{ Name = $testAccount; Conn = (ConnStr $testAccount $testKey) }
  @{ Name = $prodAccount; Conn = (ConnStr $prodAccount $prodKey) }
)

foreach ($db in $databases) {
  $env:SQLCMDPASSWORD = $SqlPassword
  sqlcmd -S $SqlServer -d $db -U $SqlUser -C -b -i "$PSScriptRoot\ap-afterparty-catalog-mediabloburl.sql" | Out-Null
  Remove-Item Env:SQLCMDPASSWORD -ErrorAction SilentlyContinue
}

# UTF-8: default Windows encoding corrupts non-ASCII filenames (e.g. Måneskin → MĂĄneskin in SQL).
$doc = Get-Content -LiteralPath $EnrichedJson -Raw -Encoding UTF8 | ConvertFrom-Json
$enrichedRows = @($doc.Payload.Rows)
$fileNameByTrackKey = @{}
foreach ($row in $enrichedRows) {
  if ($row.FileName) {
    $fileNameByTrackKey["$($row.Artist)|$($row.Title)"] = $row.FileName
  }
}

function SqlConnStr($Database) {
  "Server=tcp:$SqlServer,1433;Initial Catalog=$Database;User ID=$SqlUser;Password=$SqlPassword;Encrypt=True;TrustServerCertificate=False;Connection Timeout=120;"
}

if (-not $SkipImport) {
  $rows = $enrichedRows
  $importRows = $rows | ForEach-Object {
    [ordered]@{
      Artist      = $_.Artist
      Title       = $_.Title
      IsHungarian = $_.IsHungarian
      Era         = $_.Era
      Genre       = $_.Genre
      Popularity  = $_.Popularity
      FileName    = $(if ($_.FileName) { $_.FileName } else { $null })
    }
  }
  $rowsJson = ($importRows | ConvertTo-Json -Compress -Depth 6)

  function Import-Catalog($Database) {
    $conn = New-Object System.Data.SqlClient.SqlConnection (SqlConnStr $Database)
    $conn.Open()
    try {
      $cmd = $conn.CreateCommand()
      $cmd.CommandText = "EXEC [AP].[spImportCatalog] @UserID, @Mode, @RowsJson"
      $null = $cmd.Parameters.Add("@UserID", [System.Data.SqlDbType]::BigInt).Value = [int64]1
      $null = $cmd.Parameters.Add("@Mode", [System.Data.SqlDbType]::NVarChar, 20).Value = "upsert"
      $null = $cmd.Parameters.Add("@RowsJson", [System.Data.SqlDbType]::NVarChar, -1).Value = $rowsJson
      $null = $cmd.ExecuteNonQuery()
      $countCmd = $conn.CreateCommand()
      $countCmd.CommandText = "SELECT COUNT(*) FROM AP.CatalogTracks WHERE ActiveFlg=1"
      $count = $countCmd.ExecuteScalar()
      Write-Host "Import $Database : count=$count"
    }
    finally { $conn.Close() }
  }
  foreach ($db in $databases) { Import-Catalog $db }
}

function Ensure-Container($Conn) {
  az storage container create --name ap-media --connection-string $Conn --public-access blob -o none 2>$null
}
foreach ($s in $storages) { Ensure-Container $s.Conn }

function Upload-And-UpdateDb($Database, $StorageConn, $AccountName) {
  $tracks = @()
  $conn = New-Object System.Data.SqlClient.SqlConnection (SqlConnStr $Database)
  $conn.Open()
  try {
    $cmd = $conn.CreateCommand()
    $cmd.CommandText = "SELECT Id, Artist, Title, SourceFileName FROM AP.CatalogTracks WHERE ActiveFlg=1 AND SourceFileName IS NOT NULL ORDER BY Id"
    $reader = $cmd.ExecuteReader()
    while ($reader.Read()) {
      $artist = $reader["Artist"].ToString()
      $title = $reader["Title"].ToString()
      $key = "$artist|$title"
      $resolvedName = $fileNameByTrackKey[$key]
      if (-not $resolvedName) {
        $resolvedName = $reader["SourceFileName"].ToString()
      }
      $tracks += [PSCustomObject]@{
        Id = [int]$reader["Id"]
        Artist = $artist
        Title = $title
        LocalFileName = $resolvedName
        SourceFileName = $reader["SourceFileName"].ToString()
      }
    }
    $reader.Close()
  }
  finally { $conn.Close() }

  $uploaded = 0
  $missing = 0
  $missingRows = [System.Collections.Generic.List[object]]::new()

  foreach ($t in $tracks) {
    $localPath = Join-Path $SetListDir $t.LocalFileName
    if (-not (Test-Path -LiteralPath $localPath)) {
      $missing++
      $missingRows.Add([ordered]@{
          CatalogTrackId = $t.Id
          Artist         = $t.Artist
          Title          = $t.Title
          LocalFileName  = $t.LocalFileName
          SourceFileName = $t.SourceFileName
        }) | Out-Null
      continue
    }

    $blobName = "catalog/$($t.Id).mp3"
    az storage blob upload --connection-string $StorageConn --container-name ap-media --name $blobName --file $localPath --overwrite true -o none
    if ($LASTEXITCODE -ne 0) { throw "Upload failed: $blobName" }
    $uploaded++

    $blobUrl = "https://$AccountName.blob.core.windows.net/ap-media/$blobName"
    $uc = New-Object System.Data.SqlClient.SqlConnection (SqlConnStr $Database)
    $uc.Open()
    try {
      $up = $uc.CreateCommand()
      $up.CommandText = @"
UPDATE AP.CatalogTracks
SET MediaBlobUrl = @url,
    SourceFileName = COALESCE(@fileName, SourceFileName),
    UpdatedAt = SYSDATETIMEOFFSET()
WHERE Id = @id
"@
      $null = $up.Parameters.Add("@url", [System.Data.SqlDbType]::NVarChar, 512).Value = $blobUrl
      $fn = if ($t.LocalFileName -ne $t.SourceFileName) { $t.LocalFileName } else { [DBNull]::Value }
      $null = $up.Parameters.Add("@fileName", [System.Data.SqlDbType]::NVarChar, 260).Value = $fn
      $null = $up.Parameters.Add("@id", [System.Data.SqlDbType]::BigInt).Value = [int64]$t.Id
      $null = $up.ExecuteNonQuery()
    }
    finally { $uc.Close() }
  }

  Write-Host "DB=$Database Storage=$AccountName uploaded=$uploaded missingLocal=$missing"
  if ($missingRows.Count -gt 0) {
    $reportPath = Join-Path $PSScriptRoot "ap-catalog-upload-missing-$Database.json"
    $missingRows | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath $reportPath -Encoding UTF8
    Write-Host "  missing report: $reportPath" -ForegroundColor Yellow
  }
}

for ($i = 0; $i -lt $databases.Count; $i++) {
  Upload-And-UpdateDb $databases[$i] $storages[$i].Conn $storages[$i].Name
}

Write-Host "Catalog media sync finished." -ForegroundColor Green