/*
  After UTF-8 import, duplicate active rows may exist for the same Title with no SourceFileName / no blob.
  Keeps the lowest Id per (Artist, Title); deactivates newer duplicates. Idempotent.
*/
SET NOCOUNT ON;
SET XACT_ABORT ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;

BEGIN TRANSACTION;

;WITH d AS (
    SELECT
        ct.Id,
        ROW_NUMBER() OVER (
            PARTITION BY ct.Artist, ct.Title
            ORDER BY
                CASE WHEN ct.MediaBlobUrl IS NOT NULL THEN 0 ELSE 1 END,
                CASE WHEN ct.SourceFileName IS NOT NULL THEN 0 ELSE 1 END,
                ct.Id ASC
        ) AS rn
    FROM [AP].[CatalogTracks] ct
    WHERE ct.ActiveFlg = 1
)
UPDATE ct
SET ActiveFlg = 0,
    UpdatedAt = SYSDATETIMEOFFSET()
FROM [AP].[CatalogTracks] ct
INNER JOIN d ON d.Id = ct.Id
WHERE d.rn > 1;

DECLARE @n INT = @@ROWCOUNT;

UPDATE ct
SET ActiveFlg = 0,
    UpdatedAt = SYSDATETIMEOFFSET()
FROM [AP].[CatalogTracks] ct
WHERE ct.ActiveFlg = 1
  AND ct.MediaBlobUrl IS NULL
  AND NULLIF(LTRIM(RTRIM(ct.SourceFileName)), N'') IS NULL
  AND (
        ct.Artist LIKE N'%Ă%' OR ct.Title LIKE N'%Ă%'
     OR ct.Artist LIKE N'%Ĺ%' OR ct.Title LIKE N'%Ĺ%'
  );

SET @n = @n + @@ROWCOUNT;

COMMIT TRANSACTION;

SELECT @n AS DeactivatedDuplicateRows,
       (SELECT COUNT(*) FROM [AP].[CatalogTracks] WHERE ActiveFlg = 1) AS ActiveCatalogCount,
       (SELECT COUNT(*) FROM [AP].[CatalogTracks] WHERE ActiveFlg = 1 AND MediaBlobUrl IS NOT NULL) AS ActiveWithBlob,
       (SELECT COUNT(*) FROM [AP].[CatalogTracks] WHERE ActiveFlg = 1 AND MediaBlobUrl IS NULL) AS ActiveWithoutBlob;