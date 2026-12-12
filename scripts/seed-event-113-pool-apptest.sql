/*
  Idempotent: fill event 113 DJ pool from global catalog (tracks with MediaBlobUrl first).
  Run on eventjoy-apptest only unless event 113 is mirrored on prod.
*/
SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;

DECLARE @EventId BIGINT = 113;
DECLARE @MaxTracks INT = 48;

IF NOT EXISTS (SELECT 1 FROM [EJ].[tblEvent] WHERE [id] = @EventId)
BEGIN
    RAISERROR(N'Event %d not found.', 16, 1, @EventId);
    RETURN;
END

;WITH pick AS (
    SELECT TOP (@MaxTracks)
        ct.[Id] AS CatalogTrackId,
        ROW_NUMBER() OVER (ORDER BY ct.PopularityScore DESC, ct.[Id]) AS SortOrder
    FROM [AP].[CatalogTracks] ct
    WHERE ct.ActiveFlg = 1
      AND NULLIF(LTRIM(RTRIM(ct.MediaBlobUrl)), N'') IS NOT NULL
      AND NOT EXISTS (
          SELECT 1
          FROM [AP].[EventTrackPool] p
          WHERE p.EventId = @EventId AND p.CatalogTrackId = ct.Id
      )
    ORDER BY ct.PopularityScore DESC, ct.[Id]
)
INSERT INTO [AP].[EventTrackPool] ([EventId], [CatalogTrackId], [SortOrder])
SELECT @EventId, CatalogTrackId, SortOrder
FROM pick;

SELECT
    (SELECT COUNT(*) FROM [AP].[EventTrackPool] WHERE EventId = @EventId) AS PoolCount,
    (SELECT COUNT(*)
     FROM [AP].[EventTrackPool] p
     INNER JOIN [AP].[CatalogTracks] ct ON ct.Id = p.CatalogTrackId
     WHERE p.EventId = @EventId AND ct.ActiveFlg = 1 AND ct.MediaBlobUrl IS NOT NULL) AS PoolWithBlob;