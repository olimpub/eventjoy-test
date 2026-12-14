/*
  Deactivate legacy AP.CatalogTracks rows left after UTF-8 re-import:
  Active, no MediaBlobUrl, but SourceFileName set (mojibake filenames that never resolve on disk).
  Idempotent — safe to re-run.
*/
SET NOCOUNT ON;
SET XACT_ABORT ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;

BEGIN TRANSACTION;

UPDATE ct
SET ActiveFlg = 0,
    UpdatedAt = SYSDATETIMEOFFSET()
FROM [AP].[CatalogTracks] ct
WHERE ct.ActiveFlg = 1
  AND ct.MediaBlobUrl IS NULL
  AND NULLIF(LTRIM(RTRIM(ct.SourceFileName)), N'') IS NOT NULL;

DECLARE @n INT = @@ROWCOUNT;

COMMIT TRANSACTION;

SELECT @n AS DeactivatedLegacyRows,
       (SELECT COUNT(*) FROM [AP].[CatalogTracks] WHERE ActiveFlg = 1) AS ActiveCatalogCount,
       (SELECT COUNT(*) FROM [AP].[CatalogTracks] WHERE ActiveFlg = 1 AND MediaBlobUrl IS NOT NULL) AS ActiveWithBlob;