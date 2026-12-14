/*
  EventJoy — Afterparty Phase 1 (AP séma, táblák, indexek, tárolt eljárások).
  HTTP & SignalR szerződés: docs/api-contracts.md (és docs/afterparty.md).

  Idempotens telepítő szkript: többször is biztonságosan futtatható.
  Tartalom:
    - Schema: AP
    - Táblák: AP.AfterpartySessions, AP.Tracks, AP.SetlistItems,
              AP.TrackReactions, AP.Wishes, AP.WishVotes
    - Eljárások: AP.spGetAfterpartyState, AP.spListTracks, AP.spChangeAfterparty

  Tükörfájl forrása: C:\Dev\VsCode\EventJoy.Api\SQL\Tables\AP.*.sql és SQL\Procedures\AP.*.sql
*/
SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
GO

IF NOT EXISTS (SELECT 1 FROM sys.schemas WHERE name = N'AP')
    EXEC(N'CREATE SCHEMA [AP]');
GO
-- =============================================================================
-- AP.AfterpartySessions.sql
-- =============================================================================
IF OBJECT_ID(N'[AP].[AfterpartySessions]', N'U') IS NULL
BEGIN
    CREATE TABLE [AP].[AfterpartySessions] (
        [Id]               BIGINT IDENTITY(1,1) NOT NULL CONSTRAINT [PK_AP_AfterpartySessions] PRIMARY KEY,
        [EventId]          BIGINT NOT NULL CONSTRAINT [FK_AP_AfterpartySessions_Event] REFERENCES [EJ].[tblEvent]([id]),
        [Status]           NVARCHAR(20) NOT NULL CONSTRAINT [DF_AP_AfterpartySessions_Status] DEFAULT (N'Draft'),
        [AllowReactions]   BIT NOT NULL CONSTRAINT [DF_AP_AfterpartySessions_AllowReactions] DEFAULT (1),
        [AllowWishes]      BIT NOT NULL CONSTRAINT [DF_AP_AfterpartySessions_AllowWishes] DEFAULT (1),
        [AllowWishVotes]   BIT NOT NULL CONSTRAINT [DF_AP_AfterpartySessions_AllowWishVotes] DEFAULT (1),
        [MaxWishesPerUser] INT NOT NULL CONSTRAINT [DF_AP_AfterpartySessions_MaxWishesPerUser] DEFAULT (3),
        [CrossfadeSeconds] INT NULL,
        [StateVersion]     BIGINT NOT NULL CONSTRAINT [DF_AP_AfterpartySessions_StateVersion] DEFAULT (1),
        [CreatedAt]        DATETIMEOFFSET(0) NOT NULL CONSTRAINT [DF_AP_AfterpartySessions_CreatedAt] DEFAULT (SYSDATETIMEOFFSET()),
        [StartedAt]        DATETIMEOFFSET(0) NULL,
        [EndedAt]          DATETIMEOFFSET(0) NULL,
        [UpdatedAt]        DATETIMEOFFSET(0) NOT NULL CONSTRAINT [DF_AP_AfterpartySessions_UpdatedAt] DEFAULT (SYSDATETIMEOFFSET()),
        CONSTRAINT [CK_AP_AfterpartySessions_Status] CHECK ([Status] IN (N'Draft', N'Active', N'Paused', N'Ended')),
        CONSTRAINT [CK_AP_AfterpartySessions_MaxWishesPerUser] CHECK ([MaxWishesPerUser] >= 0),
        CONSTRAINT [CK_AP_AfterpartySessions_CrossfadeSeconds] CHECK ([CrossfadeSeconds] IS NULL OR [CrossfadeSeconds] >= 0)
    );
END
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = N'UX_AP_AfterpartySessions_EventId_Open'
      AND object_id = OBJECT_ID(N'[AP].[AfterpartySessions]')
)
BEGIN
    CREATE UNIQUE NONCLUSTERED INDEX [UX_AP_AfterpartySessions_EventId_Open]
        ON [AP].[AfterpartySessions] ([EventId])
        WHERE [Status] IN (N'Draft', N'Active', N'Paused');
END
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = N'IX_AP_AfterpartySessions_EventId_Id'
      AND object_id = OBJECT_ID(N'[AP].[AfterpartySessions]')
)
BEGIN
    CREATE NONCLUSTERED INDEX [IX_AP_AfterpartySessions_EventId_Id]
        ON [AP].[AfterpartySessions] ([EventId], [Id] DESC);
END
GO

-- =============================================================================
-- AP.Tracks.sql
-- =============================================================================
IF OBJECT_ID(N'[AP].[Tracks]', N'U') IS NULL
BEGIN
    CREATE TABLE [AP].[Tracks] (
        [Id]              BIGINT IDENTITY(1,1) NOT NULL CONSTRAINT [PK_AP_Tracks] PRIMARY KEY,
        [EventId]         BIGINT NULL CONSTRAINT [FK_AP_Tracks_Event] REFERENCES [EJ].[tblEvent]([id]),
        [Title]           NVARCHAR(250) NOT NULL,
        [Artist]          NVARCHAR(250) NOT NULL CONSTRAINT [DF_AP_Tracks_Artist] DEFAULT (N''),
        [Bpm]             INT NULL,
        [Genre]           NVARCHAR(100) NULL,
        [Era]             NVARCHAR(50) NULL,
        [EnergyScore]     TINYINT NULL,
        [SourceType]      NVARCHAR(20) NOT NULL CONSTRAINT [DF_AP_Tracks_SourceType] DEFAULT (N'Local'),
        [LocalFilePath]   NVARCHAR(500) NULL,
        [SpotifyTrackId]  NVARCHAR(64) NULL,
        [YouTubeVideoId]  NVARCHAR(32) NULL,
        [DurationSeconds] INT NULL,
        [ActiveFlg]       BIT NOT NULL CONSTRAINT [DF_AP_Tracks_ActiveFlg] DEFAULT (1),
        [CreatedAt]       DATETIMEOFFSET(0) NOT NULL CONSTRAINT [DF_AP_Tracks_CreatedAt] DEFAULT (SYSDATETIMEOFFSET()),
        CONSTRAINT [CK_AP_Tracks_SourceType] CHECK ([SourceType] IN (N'Local', N'Spotify', N'YouTube', N'Text')),
        CONSTRAINT [CK_AP_Tracks_EnergyScore] CHECK ([EnergyScore] IS NULL OR ([EnergyScore] BETWEEN 1 AND 100)),
        CONSTRAINT [CK_AP_Tracks_Bpm] CHECK ([Bpm] IS NULL OR ([Bpm] BETWEEN 20 AND 300)),
        CONSTRAINT [CK_AP_Tracks_DurationSeconds] CHECK ([DurationSeconds] IS NULL OR [DurationSeconds] > 0)
    );
END
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = N'IX_AP_Tracks_EventId_Title_Artist'
      AND object_id = OBJECT_ID(N'[AP].[Tracks]')
)
BEGIN
    CREATE NONCLUSTERED INDEX [IX_AP_Tracks_EventId_Title_Artist]
        ON [AP].[Tracks] ([EventId], [ActiveFlg], [Title], [Artist]);
END
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = N'IX_AP_Tracks_SpotifyTrackId'
      AND object_id = OBJECT_ID(N'[AP].[Tracks]')
)
BEGIN
    CREATE NONCLUSTERED INDEX [IX_AP_Tracks_SpotifyTrackId]
        ON [AP].[Tracks] ([SpotifyTrackId], [EventId])
        WHERE [SpotifyTrackId] IS NOT NULL;
END
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = N'IX_AP_Tracks_YouTubeVideoId'
      AND object_id = OBJECT_ID(N'[AP].[Tracks]')
)
BEGIN
    CREATE NONCLUSTERED INDEX [IX_AP_Tracks_YouTubeVideoId]
        ON [AP].[Tracks] ([YouTubeVideoId], [EventId])
        WHERE [YouTubeVideoId] IS NOT NULL;
END
GO

-- =============================================================================
-- AP.SetlistItems.sql
-- =============================================================================
IF OBJECT_ID(N'[AP].[SetlistItems]', N'U') IS NULL
BEGIN
    CREATE TABLE [AP].[SetlistItems] (
        [Id]                 BIGINT IDENTITY(1,1) NOT NULL CONSTRAINT [PK_AP_SetlistItems] PRIMARY KEY,
        [SessionId]          BIGINT NOT NULL CONSTRAINT [FK_AP_SetlistItems_Session] REFERENCES [AP].[AfterpartySessions]([Id]),
        [TrackId]            BIGINT NOT NULL CONSTRAINT [FK_AP_SetlistItems_Track] REFERENCES [AP].[Tracks]([Id]),
        [SortOrder]          INT NOT NULL,
        [Status]             NVARCHAR(20) NOT NULL CONSTRAINT [DF_AP_SetlistItems_Status] DEFAULT (N'Queued'),
        [LikeCount]          INT NOT NULL CONSTRAINT [DF_AP_SetlistItems_LikeCount] DEFAULT (0),
        [DislikeCount]       INT NOT NULL CONSTRAINT [DF_AP_SetlistItems_DislikeCount] DEFAULT (0),
        [Locked]             BIT NOT NULL CONSTRAINT [DF_AP_SetlistItems_Locked] DEFAULT (0),
        [AcceptedFromWishId] BIGINT NULL,
        [StartedAt]          DATETIMEOFFSET(0) NULL,
        [PlayedAt]           DATETIMEOFFSET(0) NULL,
        [CreatedAt]          DATETIMEOFFSET(0) NOT NULL CONSTRAINT [DF_AP_SetlistItems_CreatedAt] DEFAULT (SYSDATETIMEOFFSET()),
        [UpdatedAt]          DATETIMEOFFSET(0) NOT NULL CONSTRAINT [DF_AP_SetlistItems_UpdatedAt] DEFAULT (SYSDATETIMEOFFSET()),
        CONSTRAINT [CK_AP_SetlistItems_Status] CHECK ([Status] IN (N'Queued', N'Playing', N'Played', N'Skipped', N'Held')),
        CONSTRAINT [CK_AP_SetlistItems_LikeCount] CHECK ([LikeCount] >= 0),
        CONSTRAINT [CK_AP_SetlistItems_DislikeCount] CHECK ([DislikeCount] >= 0)
    );
END
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = N'IX_AP_SetlistItems_SessionId_SortOrder'
      AND object_id = OBJECT_ID(N'[AP].[SetlistItems]')
)
BEGIN
    CREATE NONCLUSTERED INDEX [IX_AP_SetlistItems_SessionId_SortOrder]
        ON [AP].[SetlistItems] ([SessionId], [SortOrder], [Id]);
END
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = N'UX_AP_SetlistItems_SessionId_Playing'
      AND object_id = OBJECT_ID(N'[AP].[SetlistItems]')
)
BEGIN
    CREATE UNIQUE NONCLUSTERED INDEX [UX_AP_SetlistItems_SessionId_Playing]
        ON [AP].[SetlistItems] ([SessionId])
        WHERE [Status] = N'Playing';
END
GO

-- =============================================================================
-- AP.TrackReactions.sql
-- =============================================================================
IF OBJECT_ID(N'[AP].[TrackReactions]', N'U') IS NULL
BEGIN
    CREATE TABLE [AP].[TrackReactions] (
        [Id]            BIGINT IDENTITY(1,1) NOT NULL CONSTRAINT [PK_AP_TrackReactions] PRIMARY KEY,
        [SetlistItemId] BIGINT NOT NULL CONSTRAINT [FK_AP_TrackReactions_SetlistItem] REFERENCES [AP].[SetlistItems]([Id]) ON DELETE CASCADE,
        [UserId]        BIGINT NULL,
        [DeviceKey]     NVARCHAR(128) NULL,
        [Value]         NVARCHAR(16) NOT NULL,
        [CreatedAt]     DATETIMEOFFSET(0) NOT NULL CONSTRAINT [DF_AP_TrackReactions_CreatedAt] DEFAULT (SYSDATETIMEOFFSET()),
        [UpdatedAt]     DATETIMEOFFSET(0) NOT NULL CONSTRAINT [DF_AP_TrackReactions_UpdatedAt] DEFAULT (SYSDATETIMEOFFSET()),
        CONSTRAINT [CK_AP_TrackReactions_Value] CHECK ([Value] IN (N'Like', N'Dislike')),
        CONSTRAINT [CK_AP_TrackReactions_Actor] CHECK ([UserId] IS NOT NULL OR NULLIF(LTRIM(RTRIM([DeviceKey])), N'') IS NOT NULL)
    );
END
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = N'UX_AP_TrackReactions_Item_User'
      AND object_id = OBJECT_ID(N'[AP].[TrackReactions]')
)
BEGIN
    CREATE UNIQUE NONCLUSTERED INDEX [UX_AP_TrackReactions_Item_User]
        ON [AP].[TrackReactions] ([SetlistItemId], [UserId])
        WHERE [UserId] IS NOT NULL;
END
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = N'UX_AP_TrackReactions_Item_Device'
      AND object_id = OBJECT_ID(N'[AP].[TrackReactions]')
)
BEGIN
    CREATE UNIQUE NONCLUSTERED INDEX [UX_AP_TrackReactions_Item_Device]
        ON [AP].[TrackReactions] ([SetlistItemId], [DeviceKey])
        WHERE [DeviceKey] IS NOT NULL;
END
GO

-- =============================================================================
-- AP.Wishes.sql
-- =============================================================================
IF OBJECT_ID(N'[AP].[Wishes]', N'U') IS NULL
BEGIN
    CREATE TABLE [AP].[Wishes] (
        [Id]                    BIGINT IDENTITY(1,1) NOT NULL CONSTRAINT [PK_AP_Wishes] PRIMARY KEY,
        [SessionId]             BIGINT NOT NULL CONSTRAINT [FK_AP_Wishes_Session] REFERENCES [AP].[AfterpartySessions]([Id]),
        [TrackId]               BIGINT NULL CONSTRAINT [FK_AP_Wishes_Track] REFERENCES [AP].[Tracks]([Id]),
        [RawQuery]              NVARCHAR(500) NOT NULL,
        [SourceType]            NVARCHAR(20) NOT NULL CONSTRAINT [DF_AP_Wishes_SourceType] DEFAULT (N'Text'),
        [SpotifyTrackId]        NVARCHAR(64) NULL,
        [YouTubeVideoId]        NVARCHAR(32) NULL,
        [RequestedByUserId]     BIGINT NULL,
        [RequestedByDeviceKey]  NVARCHAR(128) NULL,
        [RequestedByName]       NVARCHAR(150) NULL,
        [Status]                NVARCHAR(20) NOT NULL CONSTRAINT [DF_AP_Wishes_Status] DEFAULT (N'Pending'),
        [VoteCount]             INT NOT NULL CONSTRAINT [DF_AP_Wishes_VoteCount] DEFAULT (0),
        [ResolvedSetlistItemId] BIGINT NULL CONSTRAINT [FK_AP_Wishes_ResolvedSetlistItem] REFERENCES [AP].[SetlistItems]([Id]),
        [CreatedAt]             DATETIMEOFFSET(0) NOT NULL CONSTRAINT [DF_AP_Wishes_CreatedAt] DEFAULT (SYSDATETIMEOFFSET()),
        [UpdatedAt]             DATETIMEOFFSET(0) NOT NULL CONSTRAINT [DF_AP_Wishes_UpdatedAt] DEFAULT (SYSDATETIMEOFFSET()),
        CONSTRAINT [CK_AP_Wishes_SourceType] CHECK ([SourceType] IN (N'Local', N'Spotify', N'YouTube', N'Text')),
        CONSTRAINT [CK_AP_Wishes_Status] CHECK ([Status] IN (N'Pending', N'Accepted', N'Rejected')),
        CONSTRAINT [CK_AP_Wishes_VoteCount] CHECK ([VoteCount] >= 0)
    );
END
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = N'IX_AP_Wishes_SessionId_Status_Votes'
      AND object_id = OBJECT_ID(N'[AP].[Wishes]')
)
BEGIN
    CREATE NONCLUSTERED INDEX [IX_AP_Wishes_SessionId_Status_Votes]
        ON [AP].[Wishes] ([SessionId], [Status], [VoteCount] DESC, [CreatedAt] ASC, [Id] ASC);
END
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = N'UX_AP_Wishes_SessionId_Pending_Spotify'
      AND object_id = OBJECT_ID(N'[AP].[Wishes]')
)
BEGIN
    CREATE UNIQUE NONCLUSTERED INDEX [UX_AP_Wishes_SessionId_Pending_Spotify]
        ON [AP].[Wishes] ([SessionId], [SpotifyTrackId])
        WHERE [SpotifyTrackId] IS NOT NULL AND [Status] = N'Pending';
END
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = N'UX_AP_Wishes_SessionId_Pending_YouTube'
      AND object_id = OBJECT_ID(N'[AP].[Wishes]')
)
BEGIN
    CREATE UNIQUE NONCLUSTERED INDEX [UX_AP_Wishes_SessionId_Pending_YouTube]
        ON [AP].[Wishes] ([SessionId], [YouTubeVideoId])
        WHERE [YouTubeVideoId] IS NOT NULL AND [Status] = N'Pending';
END
GO

-- =============================================================================
-- AP.WishVotes.sql
-- =============================================================================
IF OBJECT_ID(N'[AP].[WishVotes]', N'U') IS NULL
BEGIN
    CREATE TABLE [AP].[WishVotes] (
        [Id]        BIGINT IDENTITY(1,1) NOT NULL CONSTRAINT [PK_AP_WishVotes] PRIMARY KEY,
        [WishId]    BIGINT NOT NULL CONSTRAINT [FK_AP_WishVotes_Wish] REFERENCES [AP].[Wishes]([Id]) ON DELETE CASCADE,
        [UserId]    BIGINT NULL,
        [DeviceKey] NVARCHAR(128) NULL,
        [CreatedAt] DATETIMEOFFSET(0) NOT NULL CONSTRAINT [DF_AP_WishVotes_CreatedAt] DEFAULT (SYSDATETIMEOFFSET()),
        CONSTRAINT [CK_AP_WishVotes_Actor] CHECK ([UserId] IS NOT NULL OR NULLIF(LTRIM(RTRIM([DeviceKey])), N'') IS NOT NULL)
    );
END
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = N'UX_AP_WishVotes_Wish_User'
      AND object_id = OBJECT_ID(N'[AP].[WishVotes]')
)
BEGIN
    CREATE UNIQUE NONCLUSTERED INDEX [UX_AP_WishVotes_Wish_User]
        ON [AP].[WishVotes] ([WishId], [UserId])
        WHERE [UserId] IS NOT NULL;
END
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = N'UX_AP_WishVotes_Wish_Device'
      AND object_id = OBJECT_ID(N'[AP].[WishVotes]')
)
BEGIN
    CREATE UNIQUE NONCLUSTERED INDEX [UX_AP_WishVotes_Wish_Device]
        ON [AP].[WishVotes] ([WishId], [DeviceKey])
        WHERE [DeviceKey] IS NOT NULL;
END
GO

-- =============================================================================
-- AP.spGetAfterpartyState.sql
-- =============================================================================
SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
GO

CREATE OR ALTER PROCEDURE [AP].[spGetAfterpartyState]
    @EventID   BIGINT,
    @UserID    BIGINT = NULL,
    @DeviceKey NVARCHAR(128) = NULL,
    @IsDisplay BIT = 0
AS
BEGIN
    SET NOCOUNT ON;

    SET @DeviceKey = NULLIF(LOWER(LTRIM(RTRIM(@DeviceKey))), N'');

    IF NOT EXISTS (SELECT 1 FROM [EJ].[tblEvent] WHERE id = @EventID AND ActiveFlg = 1)
    BEGIN
        SELECT CAST(-404 AS INT) AS ReturnValue,
               N'Az esemény nem található.' AS ReturnDescription,
               CAST(NULL AS NVARCHAR(20)) AS CallerRole,
               CAST(NULL AS BIGINT) AS SessionId,
               CAST(0 AS INT) AS MyWishCount;
        RETURN;
    END

    DECLARE @IsDJ BIT = 0;
    DECLARE @CallerEventUserID BIGINT = NULL;
    DECLARE @CallerRole NVARCHAR(20) = N'display';

    IF @IsDisplay = 1 OR @UserID IS NULL
    BEGIN
        SET @IsDisplay = 1;
        SET @CallerRole = N'display';
    END
    ELSE
    BEGIN
        SELECT
            @IsDJ = CAST(ISNULL(MAX(CASE
                WHEN r.RoleTypeID IN (1, 2)
                  OR r.id = 7
                  OR LOWER(LTRIM(RTRIM(ISNULL(r.Code, N'')))) IN (
                      N'organizer', N'host', N'owner',
                      N'game_master', N'gamemaster', N'quizmaster', N'qm',
                      N'staff', N'contributor', N'dj'
                  )
                THEN 1 ELSE 0 END), 0) AS BIT),
            @CallerEventUserID = MAX(eu.id)
        FROM [EJ].[tblEventUser] eu
        LEFT JOIN [EJ].[tblEventRole] er ON eu.EventRoleID = er.id
        LEFT JOIN [EJ].[tblRole] r ON er.RoleID = r.id
        WHERE eu.EventID = @EventID
          AND eu.UserID = @UserID
          AND eu.ActiveFlg = 1;

        IF @CallerEventUserID IS NULL
        BEGIN
            SELECT CAST(-403 AS INT) AS ReturnValue,
                   N'Nem vagy résztvevője ennek az eseménynek.' AS ReturnDescription,
                   CAST(NULL AS NVARCHAR(20)) AS CallerRole,
                   CAST(NULL AS BIGINT) AS SessionId,
                   CAST(0 AS INT) AS MyWishCount;
            RETURN;
        END

        SET @CallerRole = CASE WHEN @IsDJ = 1 THEN N'dj' ELSE N'audience' END;
    END

    -- Prefer open session (Draft/Active/Paused); otherwise latest Ended session
    DECLARE @SessionId BIGINT = NULL;
    SELECT TOP 1 @SessionId = s.Id
    FROM [AP].[AfterpartySessions] s
    WHERE s.EventId = @EventID
    ORDER BY
        CASE WHEN s.Status IN (N'Draft', N'Active', N'Paused') THEN 0 ELSE 1 END,
        s.Id DESC;

    DECLARE @MyWishCount INT = 0;
    IF @SessionId IS NOT NULL AND @IsDisplay = 0 AND (@UserID IS NOT NULL OR @DeviceKey IS NOT NULL)
    BEGIN
        SELECT @MyWishCount = COUNT(*)
        FROM [AP].[Wishes] w
        WHERE w.SessionId = @SessionId
          AND w.Status IN (N'Pending', N'Accepted')
          AND (
              (@UserID IS NOT NULL AND w.RequestedByUserId = @UserID)
              OR (@DeviceKey IS NOT NULL AND w.RequestedByDeviceKey = @DeviceKey)
          );
    END

    -- RS1: Status + caller metadata
    SELECT
        CAST(1 AS INT) AS ReturnValue,
        N'OK' AS ReturnDescription,
        @CallerRole AS CallerRole,
        @SessionId AS SessionId,
        @MyWishCount AS MyWishCount;

    -- RS2: Session
    SELECT
        s.Id,
        s.EventId,
        s.Status,
        s.AllowReactions,
        s.AllowWishes,
        s.AllowWishVotes,
        s.MaxWishesPerUser,
        s.CrossfadeSeconds,
        s.StateVersion,
        s.CreatedAt,
        s.StartedAt,
        s.EndedAt,
        s.UpdatedAt
    FROM [AP].[AfterpartySessions] s
    WHERE s.Id = @SessionId;

    -- RS3: Active / Upcoming Setlist (Playing, Queued, Held)
    SELECT
        si.Id,
        si.SessionId,
        si.TrackId,
        si.SortOrder,
        si.Status,
        si.LikeCount,
        si.DislikeCount,
        si.Locked,
        si.AcceptedFromWishId,
        si.StartedAt,
        si.PlayedAt,
        si.CreatedAt,
        t.Title,
        t.Artist,
        t.Bpm,
        t.Genre,
        t.Era,
        t.EnergyScore,
        t.SourceType,
        CASE WHEN @IsDJ = 1 THEN t.LocalFilePath ELSE NULL END AS LocalFilePath,
        t.SpotifyTrackId,
        t.YouTubeVideoId,
        t.DurationSeconds,
        w.VoteCount AS WishVoteCount,
        CASE
            WHEN @IsDisplay = 1 THEN CAST(NULL AS NVARCHAR(16))
            ELSE (
                SELECT TOP 1 r.Value
                FROM [AP].[TrackReactions] r
                WHERE r.SetlistItemId = si.Id
                  AND (
                      (@UserID IS NOT NULL AND r.UserId = @UserID)
                      OR (@DeviceKey IS NOT NULL AND r.DeviceKey = @DeviceKey)
                  )
            )
        END AS MyReaction,
        CASE
            WHEN @IsDisplay = 1 OR si.AcceptedFromWishId IS NULL THEN CAST(0 AS BIT)
            WHEN EXISTS (
                SELECT 1
                FROM [AP].[WishVotes] wv
                WHERE wv.WishId = si.AcceptedFromWishId
                  AND (
                      (@UserID IS NOT NULL AND wv.UserId = @UserID)
                      OR (@DeviceKey IS NOT NULL AND wv.DeviceKey = @DeviceKey)
                  )
            ) THEN CAST(1 AS BIT)
            ELSE CAST(0 AS BIT)
        END AS MyWishVote
    FROM [AP].[SetlistItems] si
    INNER JOIN [AP].[Tracks] t ON t.Id = si.TrackId
    LEFT JOIN [AP].[Wishes] w ON w.Id = si.AcceptedFromWishId
    WHERE si.SessionId = @SessionId
      AND si.Status IN (N'Playing', N'Queued', N'Held')
    ORDER BY
        CASE WHEN si.Status = N'Playing' THEN 0 ELSE 1 END,
        si.SortOrder ASC,
        si.Id ASC;

    -- RS4: Recently Played (Played, Skipped)
    SELECT
        si.Id,
        si.SessionId,
        si.TrackId,
        si.SortOrder,
        si.Status,
        si.LikeCount,
        si.DislikeCount,
        si.Locked,
        si.AcceptedFromWishId,
        si.StartedAt,
        si.PlayedAt,
        si.CreatedAt,
        t.Title,
        t.Artist,
        t.Bpm,
        t.Genre,
        t.Era,
        t.EnergyScore,
        t.SourceType,
        CASE WHEN @IsDJ = 1 THEN t.LocalFilePath ELSE NULL END AS LocalFilePath,
        t.SpotifyTrackId,
        t.YouTubeVideoId,
        t.DurationSeconds,
        CASE
            WHEN @IsDisplay = 1 THEN CAST(NULL AS NVARCHAR(16))
            ELSE (
                SELECT TOP 1 r.Value
                FROM [AP].[TrackReactions] r
                WHERE r.SetlistItemId = si.Id
                  AND (
                      (@UserID IS NOT NULL AND r.UserId = @UserID)
                      OR (@DeviceKey IS NOT NULL AND r.DeviceKey = @DeviceKey)
                  )
            )
        END AS MyReaction
    FROM [AP].[SetlistItems] si
    INNER JOIN [AP].[Tracks] t ON t.Id = si.TrackId
    WHERE si.SessionId = @SessionId
      AND si.Status IN (N'Played', N'Skipped')
    ORDER BY
        COALESCE(si.PlayedAt, si.UpdatedAt) DESC,
        si.SortOrder DESC,
        si.Id DESC;

    -- RS5: Wishes (Pending + Accepted-not-yet-played, votable)
    SELECT
        w.Id,
        w.SessionId,
        w.TrackId,
        w.RawQuery,
        w.SourceType,
        w.SpotifyTrackId,
        w.YouTubeVideoId,
        w.RequestedByUserId,
        w.RequestedByName,
        w.Status,
        w.VoteCount,
        w.ResolvedSetlistItemId,
        si.Status AS ResolvedSetlistStatus,
        w.CreatedAt,
        t.Title AS TrackTitle,
        t.Artist AS TrackArtist,
        t.Bpm AS TrackBpm,
        t.Genre AS TrackGenre,
        t.Era AS TrackEra,
        t.EnergyScore AS TrackEnergyScore,
        CASE
            WHEN @IsDisplay = 1 THEN CAST(0 AS BIT)
            WHEN EXISTS (
                SELECT 1
                FROM [AP].[WishVotes] wv
                WHERE wv.WishId = w.Id
                  AND (
                      (@UserID IS NOT NULL AND wv.UserId = @UserID)
                      OR (@DeviceKey IS NOT NULL AND wv.DeviceKey = @DeviceKey)
                  )
            ) THEN CAST(1 AS BIT)
            ELSE CAST(0 AS BIT)
        END AS MyVote,
        CAST(CASE
            WHEN w.Status = N'Pending' THEN 1
            WHEN w.Status = N'Accepted' AND (si.Id IS NULL OR si.Status IN (N'Queued', N'Held')) THEN 1
            ELSE 0
        END AS BIT) AS CanVote
    FROM [AP].[Wishes] w
    LEFT JOIN [AP].[Tracks] t ON t.Id = w.TrackId
    LEFT JOIN [AP].[SetlistItems] si ON si.Id = w.ResolvedSetlistItemId
    WHERE w.SessionId = @SessionId
      AND (
          w.Status = N'Pending'
          OR (w.Status = N'Accepted' AND (si.Id IS NULL OR si.Status IN (N'Queued', N'Held')))
      )
    ORDER BY
        CASE WHEN w.Status = N'Pending' THEN 0 ELSE 1 END,
        w.VoteCount DESC,
        w.CreatedAt ASC,
        w.Id ASC;
END
GO

-- =============================================================================
-- AP.spListTracks.sql
-- =============================================================================
SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
GO

CREATE OR ALTER PROCEDURE [AP].[spListTracks]
    @EventID    BIGINT,
    @UserID     BIGINT,
    @Query      NVARCHAR(200) = NULL,
    @SourceType NVARCHAR(20) = NULL
AS
BEGIN
    SET NOCOUNT ON;

    SET @Query = NULLIF(LTRIM(RTRIM(@Query)), N'');
    SET @SourceType = NULLIF(LTRIM(RTRIM(@SourceType)), N'');

    DECLARE @IsDJ BIT = 0;
    SELECT
        @IsDJ = CAST(ISNULL(MAX(CASE
            WHEN r.RoleTypeID IN (1, 2)
              OR r.id = 7
              OR LOWER(LTRIM(RTRIM(ISNULL(r.Code, N'')))) IN (
                  N'organizer', N'host', N'owner',
                  N'game_master', N'gamemaster', N'quizmaster', N'qm',
                  N'staff', N'contributor', N'dj'
              )
            THEN 1 ELSE 0 END), 0) AS BIT)
    FROM [EJ].[tblEventUser] eu
    LEFT JOIN [EJ].[tblEventRole] er ON eu.EventRoleID = er.id
    LEFT JOIN [EJ].[tblRole] r ON er.RoleID = r.id
    WHERE eu.EventID = @EventID
      AND eu.UserID = @UserID
      AND eu.ActiveFlg = 1;

    IF @IsDJ = 0
    BEGIN
        SELECT CAST(-403 AS INT) AS ReturnValue,
               N'Nincs jogosultságod a zenei katalógus megtekintéséhez.' AS ReturnDescription;
        RETURN;
    END

    SELECT CAST(1 AS INT) AS ReturnValue, N'OK' AS ReturnDescription;

    SELECT TOP (200)
        t.Id,
        t.EventId,
        t.Title,
        t.Artist,
        t.Bpm,
        t.Genre,
        t.Era,
        t.EnergyScore,
        t.SourceType,
        t.LocalFilePath,
        t.SpotifyTrackId,
        t.YouTubeVideoId,
        t.DurationSeconds,
        t.CreatedAt
    FROM [AP].[Tracks] t
    WHERE t.ActiveFlg = 1
      AND (t.EventId = @EventID OR t.EventId IS NULL)
      AND (@SourceType IS NULL OR t.SourceType = @SourceType)
      AND (
          @Query IS NULL
          OR t.Title LIKE N'%' + @Query + N'%'
          OR t.Artist LIKE N'%' + @Query + N'%'
          OR (t.Artist + N' - ' + t.Title) LIKE N'%' + @Query + N'%'
          OR ISNULL(t.Genre, N'') LIKE N'%' + @Query + N'%'
      )
    ORDER BY
        CASE WHEN t.EventId = @EventID THEN 0 ELSE 1 END,
        t.Artist ASC,
        t.Title ASC,
        t.Id DESC;
END
GO

-- =============================================================================
-- AP.spChangeAfterparty.sql
-- =============================================================================
SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
GO

CREATE OR ALTER PROCEDURE [AP].[spChangeAfterparty]
    @EventID              BIGINT,
    @UserID               BIGINT,
    @DeviceKey            NVARCHAR(128) = NULL,
    @Action               NVARCHAR(100),
    @Json                 NVARCHAR(MAX),
    @ParsedSourceType     NVARCHAR(20) = NULL,
    @ParsedSpotifyTrackId NVARCHAR(64) = NULL,
    @ParsedYouTubeVideoId NVARCHAR(32) = NULL,
    @AllowedBlobBaseUrl   NVARCHAR(500) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;

    DECLARE @Now DATETIMEOFFSET(0) = SYSDATETIMEOFFSET();
    SET @DeviceKey = NULLIF(LOWER(LTRIM(RTRIM(@DeviceKey))), N'');
    SET @Action = LTRIM(RTRIM(ISNULL(@Action, N'')));
    SET @ParsedSourceType = NULLIF(LTRIM(RTRIM(@ParsedSourceType)), N'');
    SET @ParsedSpotifyTrackId = NULLIF(LTRIM(RTRIM(@ParsedSpotifyTrackId)), N'');
    SET @ParsedYouTubeVideoId = NULLIF(LTRIM(RTRIM(@ParsedYouTubeVideoId)), N'');
    SET @AllowedBlobBaseUrl = NULLIF(LTRIM(RTRIM(@AllowedBlobBaseUrl)), N'');
    WHILE @AllowedBlobBaseUrl IS NOT NULL AND RIGHT(@AllowedBlobBaseUrl, 1) = N'/'
        SET @AllowedBlobBaseUrl = LEFT(@AllowedBlobBaseUrl, LEN(@AllowedBlobBaseUrl) - 1);

    DECLARE @ExpectedLocalPrefix NVARCHAR(550) = NULL;
    DECLARE @EventPathSegment    NVARCHAR(64) = N'/ap-media/' + CAST(ISNULL(@EventID, 0) AS NVARCHAR(20)) + N'/';

    IF @AllowedBlobBaseUrl IS NOT NULL AND @EventID IS NOT NULL AND @EventID > 0
    BEGIN
        DECLARE @NormBase NVARCHAR(500) = LOWER(@AllowedBlobBaseUrl);
        IF LEFT(@NormBase, 8) <> N'https://' AND LEFT(@NormBase, 7) <> N'http://'
            SET @NormBase = N'https://' + @NormBase;
        IF RIGHT(@NormBase, 9) <> N'/ap-media'
            SET @NormBase = @NormBase + N'/ap-media';
        SET @ExpectedLocalPrefix = @NormBase + N'/' + CAST(@EventID AS NVARCHAR(20)) + N'/';
    END

    IF @EventID IS NULL OR @EventID <= 0 OR @Action = N''
    BEGIN
        SELECT CAST(-1 AS INT) AS ReturnValue,
               N'EventID és Action megadása kötelező.' AS ReturnDescription,
               CAST(NULL AS NVARCHAR(MAX)) AS ResultJson;
        RETURN;
    END

    IF NOT EXISTS (SELECT 1 FROM [EJ].[tblEvent] WHERE id = @EventID AND ActiveFlg = 1)
    BEGIN
        SELECT CAST(-404 AS INT) AS ReturnValue,
               N'Az esemény nem található.' AS ReturnDescription,
               CAST(NULL AS NVARCHAR(MAX)) AS ResultJson;
        RETURN;
    END

    -- Role & membership check (consistent with OP.spChangeGame + SignalREndpoints)
    DECLARE @IsDJ BIT = 0;
    DECLARE @CallerEventUserID BIGINT = NULL;

    SELECT
        @IsDJ = CAST(ISNULL(MAX(CASE
            WHEN r.RoleTypeID IN (1, 2)
              OR r.id = 7
              OR LOWER(LTRIM(RTRIM(ISNULL(r.Code, N'')))) IN (
                  N'organizer', N'host', N'owner',
                  N'game_master', N'gamemaster', N'quizmaster', N'qm',
                  N'staff', N'contributor', N'dj'
              )
            THEN 1 ELSE 0 END), 0) AS BIT),
        @CallerEventUserID = MAX(eu.id)
    FROM [EJ].[tblEventUser] eu
    LEFT JOIN [EJ].[tblEventRole] er ON eu.EventRoleID = er.id
    LEFT JOIN [EJ].[tblRole] r ON er.RoleID = r.id
    WHERE eu.EventID = @EventID
      AND eu.UserID = @UserID
      AND eu.ActiveFlg = 1;

    IF @CallerEventUserID IS NULL
    BEGIN
        SELECT CAST(-403 AS INT) AS ReturnValue,
               N'Nem vagy résztvevője ennek az eseménynek.' AS ReturnDescription,
               CAST(NULL AS NVARCHAR(MAX)) AS ResultJson;
        RETURN;
    END

    DECLARE @IsAudienceAction BIT = CASE
        WHEN @Action IN (N'Ap.SetReaction', N'Ap.SubmitWish', N'Ap.ToggleWishVote') THEN 1
        ELSE 0
    END;

    IF @IsAudienceAction = 0 AND @IsDJ = 0
    BEGIN
        SELECT CAST(-403 AS INT) AS ReturnValue,
               N'Nincs DJ vagy szervezői jogosultságod ehhez a művelethez.' AS ReturnDescription,
               CAST(NULL AS NVARCHAR(MAX)) AS ResultJson;
        RETURN;
    END

    -- SignalR outbox (DJ: _gamemaster [organizers+gamemasters], Audience: _participant, Display: _display)
    -- Never double-publish _organizer + _gamemaster.
    DECLARE @Outbox TABLE (
        TargetGroup NVARCHAR(100) NOT NULL,
        EventName   NVARCHAR(50) NOT NULL,
        PayloadJson NVARCHAR(MAX) NOT NULL
    );

    DECLARE @GrpDJ          NVARCHAR(100) = N'event_' + CAST(@EventID AS NVARCHAR(20)) + N'_gamemaster';
    DECLARE @GrpAudience    NVARCHAR(100) = N'event_' + CAST(@EventID AS NVARCHAR(20)) + N'_participant';
    DECLARE @GrpDisplay     NVARCHAR(100) = N'event_' + CAST(@EventID AS NVARCHAR(20)) + N'_display';

    DECLARE @SessionId      BIGINT = NULL;
    DECLARE @SessionStatus  NVARCHAR(20) = NULL;
    DECLARE @AllowReactions BIT = 1;
    DECLARE @AllowWishes    BIT = 1;
    DECLARE @AllowWishVotes BIT = 1;
    DECLARE @MaxWishes      INT = 3;
    DECLARE @StateVersion   BIGINT = 0;

    DECLARE @ResultJson     NVARCHAR(MAX) = NULL;
    DECLARE @ReturnDesc     NVARCHAR(500) = N'Sikeres művelet.';
    DECLARE @EmitState      BIT = 0;
    DECLARE @EmitSetlist    BIT = 0;
    DECLARE @EmitWish       BIT = 0;
    DECLARE @EmitReaction   BIT = 0;
    DECLARE @ChangedSetlistItemId BIGINT = NULL;
    DECLARE @ChangedWishId        BIGINT = NULL;
    DECLARE @WishChangeType       NVARCHAR(20) = NULL;
    DECLARE @ReactionLikeCount    INT = 0;
    DECLARE @ReactionDislikeCount INT = 0;

    BEGIN TRY
        BEGIN TRANSACTION;

        -- Load current open session (or latest session for SetStatus)
        SELECT TOP 1
            @SessionId      = s.Id,
            @SessionStatus  = s.Status,
            @AllowReactions = s.AllowReactions,
            @AllowWishes    = s.AllowWishes,
            @AllowWishVotes = s.AllowWishVotes,
            @MaxWishes      = s.MaxWishesPerUser,
            @StateVersion   = s.StateVersion
        FROM [AP].[AfterpartySessions] s WITH (UPDLOCK, HOLDLOCK)
        WHERE s.EventId = @EventID
        ORDER BY
            CASE WHEN s.Status IN (N'Draft', N'Active', N'Paused') THEN 0 ELSE 1 END,
            s.Id DESC;

        -- =====================================================================
        -- 1. Ap.EnsureSession
        -- =====================================================================
        IF @Action = N'Ap.EnsureSession'
        BEGIN
            DECLARE @ES_AllowReactionsRaw NVARCHAR(16) = LOWER(LTRIM(RTRIM(JSON_VALUE(@Json, '$.Payload.AllowReactions'))));
            DECLARE @ES_AllowWishesRaw    NVARCHAR(16) = LOWER(LTRIM(RTRIM(JSON_VALUE(@Json, '$.Payload.AllowWishes'))));
            DECLARE @ES_AllowWishVotesRaw NVARCHAR(16) = LOWER(LTRIM(RTRIM(JSON_VALUE(@Json, '$.Payload.AllowWishVotes'))));
            DECLARE @ES_MaxWishes         INT = TRY_CONVERT(INT, JSON_VALUE(@Json, '$.Payload.MaxWishesPerUser'));
            DECLARE @ES_Crossfade         INT = TRY_CONVERT(INT, JSON_VALUE(@Json, '$.Payload.CrossfadeSeconds'));
            DECLARE @ES_InitialStatus     NVARCHAR(20) = NULLIF(LTRIM(RTRIM(JSON_VALUE(@Json, '$.Payload.Status'))), N'');

            DECLARE @ES_AllowReactions BIT = CASE WHEN @ES_AllowReactionsRaw IN (N'true', N'1') THEN 1 WHEN @ES_AllowReactionsRaw IN (N'false', N'0') THEN 0 ELSE NULL END;
            DECLARE @ES_AllowWishes    BIT = CASE WHEN @ES_AllowWishesRaw IN (N'true', N'1') THEN 1 WHEN @ES_AllowWishesRaw IN (N'false', N'0') THEN 0 ELSE NULL END;
            DECLARE @ES_AllowWishVotes BIT = CASE WHEN @ES_AllowWishVotesRaw IN (N'true', N'1') THEN 1 WHEN @ES_AllowWishVotesRaw IN (N'false', N'0') THEN 0 ELSE NULL END;

            IF @ES_MaxWishes IS NOT NULL AND @ES_MaxWishes < 0
            BEGIN
                ROLLBACK TRANSACTION;
                SELECT CAST(-1 AS INT) AS ReturnValue, N'A MaxWishesPerUser értéke nem lehet negatív.' AS ReturnDescription, CAST(NULL AS NVARCHAR(MAX)) AS ResultJson;
                RETURN;
            END

            IF @ES_Crossfade IS NOT NULL AND @ES_Crossfade < 0
            BEGIN
                ROLLBACK TRANSACTION;
                SELECT CAST(-1 AS INT) AS ReturnValue, N'A CrossfadeSeconds értéke nem lehet negatív.' AS ReturnDescription, CAST(NULL AS NVARCHAR(MAX)) AS ResultJson;
                RETURN;
            END

            IF @ES_InitialStatus IS NOT NULL AND @ES_InitialStatus NOT IN (N'Draft', N'Active', N'Paused')
            BEGIN
                ROLLBACK TRANSACTION;
                SELECT CAST(-1 AS INT) AS ReturnValue, N'Érvénytelen kezdő státusz (Draft, Active vagy Paused engedélyezett).' AS ReturnDescription, CAST(NULL AS NVARCHAR(MAX)) AS ResultJson;
                RETURN;
            END

            -- Create new session if none exists or previous one is Ended
            IF @SessionId IS NULL OR @SessionStatus = N'Ended'
            BEGIN
                DECLARE @NewStatus NVARCHAR(20) = ISNULL(@ES_InitialStatus, N'Draft');
                INSERT INTO [AP].[AfterpartySessions] (
                    EventId, Status, AllowReactions, AllowWishes, AllowWishVotes,
                    MaxWishesPerUser, CrossfadeSeconds, StateVersion, CreatedAt, StartedAt, EndedAt, UpdatedAt
                )
                VALUES (
                    @EventID,
                    @NewStatus,
                    ISNULL(@ES_AllowReactions, 1),
                    ISNULL(@ES_AllowWishes, 1),
                    ISNULL(@ES_AllowWishVotes, 1),
                    ISNULL(@ES_MaxWishes, 3),
                    @ES_Crossfade,
                    1,
                    @Now,
                    CASE WHEN @NewStatus = N'Active' THEN @Now ELSE NULL END,
                    NULL,
                    @Now
                );
                SET @SessionId = SCOPE_IDENTITY();
                SET @StateVersion = 1;
                SET @ReturnDesc = N'Afterparty szesszió létrehozva.';
            END
            ELSE
            BEGIN
                -- Optional settings update on existing open session
                IF @ES_AllowReactions IS NOT NULL OR @ES_AllowWishes IS NOT NULL OR @ES_AllowWishVotes IS NOT NULL
                   OR @ES_MaxWishes IS NOT NULL OR @ES_Crossfade IS NOT NULL
                BEGIN
                    UPDATE [AP].[AfterpartySessions]
                    SET AllowReactions   = COALESCE(@ES_AllowReactions, AllowReactions),
                        AllowWishes      = COALESCE(@ES_AllowWishes, AllowWishes),
                        AllowWishVotes   = COALESCE(@ES_AllowWishVotes, AllowWishVotes),
                        MaxWishesPerUser = COALESCE(@ES_MaxWishes, MaxWishesPerUser),
                        CrossfadeSeconds = COALESCE(@ES_Crossfade, CrossfadeSeconds),
                        StateVersion     = StateVersion + 1,
                        UpdatedAt        = @Now
                    WHERE Id = @SessionId;

                    SELECT @StateVersion = StateVersion FROM [AP].[AfterpartySessions] WHERE Id = @SessionId;
                END
                SET @ReturnDesc = N'Aktív afterparty szesszió betöltve.';
            END

            SET @EmitState = 1;
            SET @ResultJson = (
                SELECT
                    s.Id, s.EventId, s.Status, s.AllowReactions, s.AllowWishes, s.AllowWishVotes,
                    s.MaxWishesPerUser, s.CrossfadeSeconds, s.StateVersion, s.CreatedAt, s.StartedAt, s.EndedAt, s.UpdatedAt
                FROM [AP].[AfterpartySessions] s
                WHERE s.Id = @SessionId
                FOR JSON PATH, WITHOUT_ARRAY_WRAPPER, INCLUDE_NULL_VALUES
            );
            SET @ResultJson = N'{"Session":' + @ResultJson + N'}';
        END

        -- =====================================================================
        -- 2. Ap.UpdateSettings
        -- =====================================================================
        ELSE IF @Action = N'Ap.UpdateSettings'
        BEGIN
            IF @SessionId IS NULL OR @SessionStatus = N'Ended'
            BEGIN
                ROLLBACK TRANSACTION;
                SELECT CAST(-1 AS INT) AS ReturnValue, N'Nincs nyitott afterparty szesszió ehhez az eseményhez.' AS ReturnDescription, CAST(NULL AS NVARCHAR(MAX)) AS ResultJson;
                RETURN;
            END

            DECLARE @US_AllowReactionsRaw NVARCHAR(16) = LOWER(LTRIM(RTRIM(JSON_VALUE(@Json, '$.Payload.AllowReactions'))));
            DECLARE @US_AllowWishesRaw    NVARCHAR(16) = LOWER(LTRIM(RTRIM(JSON_VALUE(@Json, '$.Payload.AllowWishes'))));
            DECLARE @US_AllowWishVotesRaw NVARCHAR(16) = LOWER(LTRIM(RTRIM(JSON_VALUE(@Json, '$.Payload.AllowWishVotes'))));
            DECLARE @US_MaxWishes         INT = TRY_CONVERT(INT, JSON_VALUE(@Json, '$.Payload.MaxWishesPerUser'));
            DECLARE @US_Crossfade         INT = TRY_CONVERT(INT, JSON_VALUE(@Json, '$.Payload.CrossfadeSeconds'));

            DECLARE @US_AllowReactions BIT = CASE WHEN @US_AllowReactionsRaw IN (N'true', N'1') THEN 1 WHEN @US_AllowReactionsRaw IN (N'false', N'0') THEN 0 ELSE NULL END;
            DECLARE @US_AllowWishes    BIT = CASE WHEN @US_AllowWishesRaw IN (N'true', N'1') THEN 1 WHEN @US_AllowWishesRaw IN (N'false', N'0') THEN 0 ELSE NULL END;
            DECLARE @US_AllowWishVotes BIT = CASE WHEN @US_AllowWishVotesRaw IN (N'true', N'1') THEN 1 WHEN @US_AllowWishVotesRaw IN (N'false', N'0') THEN 0 ELSE NULL END;

            IF @US_MaxWishes IS NOT NULL AND @US_MaxWishes < 0
            BEGIN
                ROLLBACK TRANSACTION;
                SELECT CAST(-1 AS INT) AS ReturnValue, N'A MaxWishesPerUser értéke nem lehet negatív.' AS ReturnDescription, CAST(NULL AS NVARCHAR(MAX)) AS ResultJson;
                RETURN;
            END

            IF @US_Crossfade IS NOT NULL AND @US_Crossfade < 0
            BEGIN
                ROLLBACK TRANSACTION;
                SELECT CAST(-1 AS INT) AS ReturnValue, N'A CrossfadeSeconds értéke nem lehet negatív.' AS ReturnDescription, CAST(NULL AS NVARCHAR(MAX)) AS ResultJson;
                RETURN;
            END

            UPDATE [AP].[AfterpartySessions]
            SET AllowReactions   = COALESCE(@US_AllowReactions, AllowReactions),
                AllowWishes      = COALESCE(@US_AllowWishes, AllowWishes),
                AllowWishVotes   = COALESCE(@US_AllowWishVotes, AllowWishVotes),
                MaxWishesPerUser = COALESCE(@US_MaxWishes, MaxWishesPerUser),
                CrossfadeSeconds = CASE WHEN EXISTS (SELECT 1 FROM OPENJSON(@Json, '$.Payload') WHERE [key] = N'CrossfadeSeconds') THEN @US_Crossfade ELSE CrossfadeSeconds END,
                StateVersion     = StateVersion + 1,
                UpdatedAt        = @Now
            WHERE Id = @SessionId;

            SELECT @StateVersion = StateVersion FROM [AP].[AfterpartySessions] WHERE Id = @SessionId;
            SET @EmitState = 1;
            SET @ReturnDesc = N'Beállítások mentve.';
            SET @ResultJson = N'{"Session":' + (
                SELECT s.Id, s.EventId, s.Status, s.AllowReactions, s.AllowWishes, s.AllowWishVotes,
                       s.MaxWishesPerUser, s.CrossfadeSeconds, s.StateVersion, s.CreatedAt, s.StartedAt, s.EndedAt, s.UpdatedAt
                FROM [AP].[AfterpartySessions] s WHERE s.Id = @SessionId
                FOR JSON PATH, WITHOUT_ARRAY_WRAPPER, INCLUDE_NULL_VALUES
            ) + N'}';
        END

        -- =====================================================================
        -- 3. Ap.SetStatus
        -- =====================================================================
        ELSE IF @Action = N'Ap.SetStatus'
        BEGIN
            IF @SessionId IS NULL
            BEGIN
                ROLLBACK TRANSACTION;
                SELECT CAST(-404 AS INT) AS ReturnValue, N'Még nincs afterparty szesszió ehhez az eseményhez.' AS ReturnDescription, CAST(NULL AS NVARCHAR(MAX)) AS ResultJson;
                RETURN;
            END

            DECLARE @SS_Status NVARCHAR(20) = LTRIM(RTRIM(ISNULL(JSON_VALUE(@Json, '$.Payload.Status'), N'')));
            IF @SS_Status NOT IN (N'Draft', N'Active', N'Paused', N'Ended')
            BEGIN
                ROLLBACK TRANSACTION;
                SELECT CAST(-1 AS INT) AS ReturnValue, N'Érvénytelen szesszió státusz (Draft, Active, Paused, Ended).' AS ReturnDescription, CAST(NULL AS NVARCHAR(MAX)) AS ResultJson;
                RETURN;
            END

            -- If ending session, mark any currently playing track as Played
            IF @SS_Status = N'Ended'
            BEGIN
                UPDATE [AP].[SetlistItems]
                SET Status = N'Played',
                    PlayedAt = @Now,
                    UpdatedAt = @Now
                WHERE SessionId = @SessionId
                  AND Status = N'Playing';

                IF @@ROWCOUNT > 0
                    SET @EmitSetlist = 1;
            END

            UPDATE [AP].[AfterpartySessions]
            SET Status       = @SS_Status,
                StartedAt    = CASE WHEN @SS_Status = N'Active' THEN COALESCE(StartedAt, @Now) ELSE StartedAt END,
                EndedAt      = CASE WHEN @SS_Status = N'Ended' THEN @Now WHEN @SS_Status IN (N'Active', N'Paused', N'Draft') THEN NULL ELSE EndedAt END,
                StateVersion = StateVersion + 1,
                UpdatedAt    = @Now
            WHERE Id = @SessionId;

            SELECT @StateVersion = StateVersion FROM [AP].[AfterpartySessions] WHERE Id = @SessionId;
            SET @EmitState = 1;
            SET @ReturnDesc = N'Szesszió állapota frissítve.';
            SET @ResultJson = N'{"Session":' + (
                SELECT s.Id, s.EventId, s.Status, s.AllowReactions, s.AllowWishes, s.AllowWishVotes,
                       s.MaxWishesPerUser, s.CrossfadeSeconds, s.StateVersion, s.CreatedAt, s.StartedAt, s.EndedAt, s.UpdatedAt
                FROM [AP].[AfterpartySessions] s WHERE s.Id = @SessionId
                FOR JSON PATH, WITHOUT_ARRAY_WRAPPER, INCLUDE_NULL_VALUES
            ) + N'}';
        END

        -- =====================================================================
        -- 4. Ap.CreateTrack
        -- =====================================================================
        ELSE IF @Action = N'Ap.CreateTrack'
        BEGIN
            DECLARE @CT_TrackId      BIGINT = TRY_CONVERT(BIGINT, JSON_VALUE(@Json, '$.Payload.TrackId'));
            DECLARE @CT_Title        NVARCHAR(250) = NULLIF(LTRIM(RTRIM(JSON_VALUE(@Json, '$.Payload.Title'))), N'');
            DECLARE @CT_Artist       NVARCHAR(250) = ISNULL(LTRIM(RTRIM(JSON_VALUE(@Json, '$.Payload.Artist'))), N'');
            DECLARE @CT_Bpm          INT = TRY_CONVERT(INT, JSON_VALUE(@Json, '$.Payload.Bpm'));
            DECLARE @CT_Genre        NVARCHAR(100) = NULLIF(LTRIM(RTRIM(JSON_VALUE(@Json, '$.Payload.Genre'))), N'');
            DECLARE @CT_Era          NVARCHAR(50)  = NULLIF(LTRIM(RTRIM(JSON_VALUE(@Json, '$.Payload.Era'))), N'');
            DECLARE @CT_Energy       TINYINT = TRY_CONVERT(TINYINT, JSON_VALUE(@Json, '$.Payload.EnergyScore'));
            DECLARE @CT_SourceType   NVARCHAR(20) = COALESCE(@ParsedSourceType, NULLIF(LTRIM(RTRIM(JSON_VALUE(@Json, '$.Payload.SourceType'))), N''), N'Local');
            DECLARE @CT_LocalPath    NVARCHAR(500) = NULLIF(LTRIM(RTRIM(JSON_VALUE(@Json, '$.Payload.LocalFilePath'))), N'');
            DECLARE @CT_SpotifyId    NVARCHAR(64)  = COALESCE(@ParsedSpotifyTrackId, NULLIF(LTRIM(RTRIM(JSON_VALUE(@Json, '$.Payload.SpotifyTrackId'))), N''));
            DECLARE @CT_YouTubeId    NVARCHAR(32)  = COALESCE(@ParsedYouTubeVideoId, NULLIF(LTRIM(RTRIM(JSON_VALUE(@Json, '$.Payload.YouTubeVideoId'))), N''));
            DECLARE @CT_Duration     INT = TRY_CONVERT(INT, JSON_VALUE(@Json, '$.Payload.DurationSeconds'));
            DECLARE @CT_IsGlobalRaw  NVARCHAR(16) = LOWER(LTRIM(RTRIM(JSON_VALUE(@Json, '$.Payload.IsGlobal'))));
            DECLARE @CT_EventId      BIGINT = CASE WHEN @CT_IsGlobalRaw IN (N'true', N'1') THEN NULL ELSE @EventID END;

            IF @CT_Title IS NULL
            BEGIN
                ROLLBACK TRANSACTION;
                SELECT CAST(-1 AS INT) AS ReturnValue, N'A zeneszám címe (Title) kötelező.' AS ReturnDescription, CAST(NULL AS NVARCHAR(MAX)) AS ResultJson;
                RETURN;
            END

            IF @CT_SourceType NOT IN (N'Local', N'Spotify', N'YouTube', N'Text')
            BEGIN
                ROLLBACK TRANSACTION;
                SELECT CAST(-1 AS INT) AS ReturnValue, N'Érvénytelen SourceType (Local, Spotify, YouTube, Text).' AS ReturnDescription, CAST(NULL AS NVARCHAR(MAX)) AS ResultJson;
                RETURN;
            END

            IF @CT_Energy IS NOT NULL AND (@CT_Energy < 1 OR @CT_Energy > 100)
            BEGIN
                ROLLBACK TRANSACTION;
                SELECT CAST(-1 AS INT) AS ReturnValue, N'Az EnergyScore 1 és 100 között lehet.' AS ReturnDescription, CAST(NULL AS NVARCHAR(MAX)) AS ResultJson;
                RETURN;
            END

            IF @CT_Bpm IS NOT NULL AND (@CT_Bpm < 20 OR @CT_Bpm > 300)
            BEGIN
                ROLLBACK TRANSACTION;
                SELECT CAST(-1 AS INT) AS ReturnValue, N'A BPM érték 20 és 300 között lehet.' AS ReturnDescription, CAST(NULL AS NVARCHAR(MAX)) AS ResultJson;
                RETURN;
            END

            IF @CT_Duration IS NOT NULL AND @CT_Duration <= 0
            BEGIN
                ROLLBACK TRANSACTION;
                SELECT CAST(-1 AS INT) AS ReturnValue, N'A DurationSeconds csak pozitív egész szám lehet.' AS ReturnDescription, CAST(NULL AS NVARCHAR(MAX)) AS ResultJson;
                RETURN;
            END

            IF @CT_SourceType = N'Local' AND @CT_LocalPath IS NOT NULL
            BEGIN
                DECLARE @CT_Lower NVARCHAR(500) = LOWER(@CT_LocalPath);
                DECLARE @CT_SlashIdx INT = CASE WHEN LEFT(@CT_Lower, 8) = N'https://' THEN CHARINDEX(N'/', @CT_Lower, 9) ELSE 0 END;
                DECLARE @CT_Host NVARCHAR(255) = CASE WHEN @CT_SlashIdx > 9 THEN SUBSTRING(@CT_Lower, 9, @CT_SlashIdx - 9) ELSE N'' END;
                DECLARE @CT_Path NVARCHAR(500) = CASE WHEN @CT_SlashIdx > 9 THEN SUBSTRING(@CT_Lower, @CT_SlashIdx, LEN(@CT_Lower)) ELSE N'' END;

                DECLARE @CT_UrlValid BIT = CASE
                    WHEN CHARINDEX(N'?', @CT_Lower) > 0
                      OR CHARINDEX(N'#', @CT_Lower) > 0
                      OR CHARINDEX(N'..', @CT_Lower) > 0
                      OR CHARINDEX(N'\', @CT_Lower) > 0
                      OR CHARINDEX(N' ', @CT_Lower) > 0
                      OR CHARINDEX(CHAR(9), @CT_Lower) > 0
                      OR CHARINDEX(CHAR(10), @CT_Lower) > 0
                      OR CHARINDEX(CHAR(13), @CT_Lower) > 0
                    THEN 0
                    WHEN @ExpectedLocalPrefix IS NOT NULL
                         AND LEFT(@CT_Lower, LEN(@ExpectedLocalPrefix)) = @ExpectedLocalPrefix
                         AND LEN(@CT_Lower) > LEN(@ExpectedLocalPrefix)
                         AND CHARINDEX(N'/', SUBSTRING(@CT_Lower, LEN(@ExpectedLocalPrefix) + 1, LEN(@CT_Lower))) = 0
                    THEN 1
                    WHEN @ExpectedLocalPrefix IS NULL
                         AND LEN(@CT_Host) > 22
                         AND RIGHT(@CT_Host, 22) = N'.blob.core.windows.net'
                         AND CHARINDEX(N'@', @CT_Host) = 0
                         AND LEFT(@CT_Path, LEN(@EventPathSegment)) = @EventPathSegment
                         AND LEN(@CT_Path) > LEN(@EventPathSegment)
                         AND CHARINDEX(N'/', SUBSTRING(@CT_Path, LEN(@EventPathSegment) + 1, LEN(@CT_Path))) = 0
                    THEN 1
                    ELSE 0
                END;

                IF @CT_UrlValid = 0
                BEGIN
                    ROLLBACK TRANSACTION;
                    SELECT CAST(-1 AS INT) AS ReturnValue, N'Csak feltöltött EventJoy hangfájl engedélyezett' AS ReturnDescription, CAST(NULL AS NVARCHAR(MAX)) AS ResultJson;
                    RETURN;
                END
            END

            IF @CT_TrackId IS NOT NULL AND @CT_TrackId > 0
            BEGIN
                IF NOT EXISTS (SELECT 1 FROM [AP].[Tracks] WHERE Id = @CT_TrackId AND (EventId = @EventID OR EventId IS NULL))
                BEGIN
                    ROLLBACK TRANSACTION;
                    SELECT CAST(-404 AS INT) AS ReturnValue, N'A módosítandó zeneszám nem található.' AS ReturnDescription, CAST(NULL AS NVARCHAR(MAX)) AS ResultJson;
                    RETURN;
                END

                UPDATE [AP].[Tracks]
                SET Title           = @CT_Title,
                    Artist          = @CT_Artist,
                    Bpm             = @CT_Bpm,
                    Genre           = @CT_Genre,
                    Era             = @CT_Era,
                    EnergyScore     = @CT_Energy,
                    SourceType      = @CT_SourceType,
                    LocalFilePath   = @CT_LocalPath,
                    SpotifyTrackId  = @CT_SpotifyId,
                    YouTubeVideoId  = @CT_YouTubeId,
                    DurationSeconds = @CT_Duration
                WHERE Id = @CT_TrackId;
            END
            ELSE
            BEGIN
                INSERT INTO [AP].[Tracks] (
                    EventId, Title, Artist, Bpm, Genre, Era, EnergyScore,
                    SourceType, LocalFilePath, SpotifyTrackId, YouTubeVideoId, DurationSeconds, ActiveFlg, CreatedAt
                )
                VALUES (
                    @CT_EventId, @CT_Title, @CT_Artist, @CT_Bpm, @CT_Genre, @CT_Era, @CT_Energy,
                    @CT_SourceType, @CT_LocalPath, @CT_SpotifyId, @CT_YouTubeId, @CT_Duration, 1, @Now
                );
                SET @CT_TrackId = SCOPE_IDENTITY();
            END

            SET @ReturnDesc = N'Zeneszám elmentve a katalógusba.';
            SET @ResultJson = N'{"Track":' + (
                SELECT Id, EventId, Title, Artist, Bpm, Genre, Era, EnergyScore,
                       SourceType, LocalFilePath, SpotifyTrackId, YouTubeVideoId, DurationSeconds, CreatedAt
                FROM [AP].[Tracks] WHERE Id = @CT_TrackId
                FOR JSON PATH, WITHOUT_ARRAY_WRAPPER, INCLUDE_NULL_VALUES
            ) + N'}';
        END

        -- =====================================================================
        -- 5. Ap.AddTrackToSetlist
        -- =====================================================================
        ELSE IF @Action = N'Ap.AddTrackToSetlist'
        BEGIN
            IF @SessionId IS NULL OR @SessionStatus = N'Ended'
            BEGIN
                ROLLBACK TRANSACTION;
                SELECT CAST(-1 AS INT) AS ReturnValue, N'Nincs nyitott afterparty szesszió.' AS ReturnDescription, CAST(NULL AS NVARCHAR(MAX)) AS ResultJson;
                RETURN;
            END

            DECLARE @AT_TrackId     BIGINT = TRY_CONVERT(BIGINT, JSON_VALUE(@Json, '$.Payload.TrackId'));
            DECLARE @AT_SortOrder   INT = TRY_CONVERT(INT, JSON_VALUE(@Json, '$.Payload.SortOrder'));
            DECLARE @AT_LockedRaw   NVARCHAR(16) = LOWER(LTRIM(RTRIM(JSON_VALUE(@Json, '$.Payload.Locked'))));
            DECLARE @AT_Locked      BIT = CASE WHEN @AT_LockedRaw IN (N'true', N'1') THEN 1 ELSE 0 END;

            IF @AT_TrackId IS NOT NULL AND @AT_TrackId > 0
            BEGIN
                IF NOT EXISTS (SELECT 1 FROM [AP].[Tracks] WHERE Id = @AT_TrackId AND ActiveFlg = 1 AND (EventId = @EventID OR EventId IS NULL))
                BEGIN
                    ROLLBACK TRANSACTION;
                    SELECT CAST(-404 AS INT) AS ReturnValue, N'A kiválasztott zeneszám nem található.' AS ReturnDescription, CAST(NULL AS NVARCHAR(MAX)) AS ResultJson;
                    RETURN;
                END
            END
            ELSE
            BEGIN
                DECLARE @AT_Title      NVARCHAR(250) = NULLIF(LTRIM(RTRIM(JSON_VALUE(@Json, '$.Payload.Title'))), N'');
                DECLARE @AT_Artist     NVARCHAR(250) = ISNULL(LTRIM(RTRIM(JSON_VALUE(@Json, '$.Payload.Artist'))), N'');
                DECLARE @AT_Bpm        INT = TRY_CONVERT(INT, JSON_VALUE(@Json, '$.Payload.Bpm'));
                DECLARE @AT_Genre      NVARCHAR(100) = NULLIF(LTRIM(RTRIM(JSON_VALUE(@Json, '$.Payload.Genre'))), N'');
                DECLARE @AT_Era        NVARCHAR(50)  = NULLIF(LTRIM(RTRIM(JSON_VALUE(@Json, '$.Payload.Era'))), N'');
                DECLARE @AT_Energy     TINYINT = TRY_CONVERT(TINYINT, JSON_VALUE(@Json, '$.Payload.EnergyScore'));
                DECLARE @AT_SourceType NVARCHAR(20) = COALESCE(@ParsedSourceType, NULLIF(LTRIM(RTRIM(JSON_VALUE(@Json, '$.Payload.SourceType'))), N''), N'Local');
                DECLARE @AT_LocalPath  NVARCHAR(500) = NULLIF(LTRIM(RTRIM(JSON_VALUE(@Json, '$.Payload.LocalFilePath'))), N'');
                DECLARE @AT_SpotifyId  NVARCHAR(64)  = COALESCE(@ParsedSpotifyTrackId, NULLIF(LTRIM(RTRIM(JSON_VALUE(@Json, '$.Payload.SpotifyTrackId'))), N''));
                DECLARE @AT_YouTubeId  NVARCHAR(32)  = COALESCE(@ParsedYouTubeVideoId, NULLIF(LTRIM(RTRIM(JSON_VALUE(@Json, '$.Payload.YouTubeVideoId'))), N''));
                DECLARE @AT_Duration   INT = TRY_CONVERT(INT, JSON_VALUE(@Json, '$.Payload.DurationSeconds'));

                IF @AT_Title IS NULL
                BEGIN
                    ROLLBACK TRANSACTION;
                    SELECT CAST(-1 AS INT) AS ReturnValue, N'TrackId vagy Title megadása kötelező.' AS ReturnDescription, CAST(NULL AS NVARCHAR(MAX)) AS ResultJson;
                    RETURN;
                END

                IF @AT_SourceType NOT IN (N'Local', N'Spotify', N'YouTube', N'Text')
                BEGIN
                    ROLLBACK TRANSACTION;
                    SELECT CAST(-1 AS INT) AS ReturnValue, N'Érvénytelen SourceType.' AS ReturnDescription, CAST(NULL AS NVARCHAR(MAX)) AS ResultJson;
                    RETURN;
                END

                IF @AT_Energy IS NOT NULL AND (@AT_Energy < 1 OR @AT_Energy > 100)
                BEGIN
                    ROLLBACK TRANSACTION;
                    SELECT CAST(-1 AS INT) AS ReturnValue, N'Az EnergyScore 1 és 100 között lehet.' AS ReturnDescription, CAST(NULL AS NVARCHAR(MAX)) AS ResultJson;
                    RETURN;
                END

                IF @AT_Bpm IS NOT NULL AND (@AT_Bpm < 20 OR @AT_Bpm > 300)
                BEGIN
                    ROLLBACK TRANSACTION;
                    SELECT CAST(-1 AS INT) AS ReturnValue, N'A BPM érték 20 és 300 között lehet.' AS ReturnDescription, CAST(NULL AS NVARCHAR(MAX)) AS ResultJson;
                    RETURN;
                END

                IF @AT_Duration IS NOT NULL AND @AT_Duration <= 0
                BEGIN
                    ROLLBACK TRANSACTION;
                    SELECT CAST(-1 AS INT) AS ReturnValue, N'A DurationSeconds csak pozitív egész szám lehet.' AS ReturnDescription, CAST(NULL AS NVARCHAR(MAX)) AS ResultJson;
                    RETURN;
                END

                IF @AT_SourceType = N'Local' AND @AT_LocalPath IS NOT NULL
                BEGIN
                    DECLARE @AT_Lower NVARCHAR(500) = LOWER(@AT_LocalPath);
                    DECLARE @AT_SlashIdx INT = CASE WHEN LEFT(@AT_Lower, 8) = N'https://' THEN CHARINDEX(N'/', @AT_Lower, 9) ELSE 0 END;
                    DECLARE @AT_Host NVARCHAR(255) = CASE WHEN @AT_SlashIdx > 9 THEN SUBSTRING(@AT_Lower, 9, @AT_SlashIdx - 9) ELSE N'' END;
                    DECLARE @AT_Path NVARCHAR(500) = CASE WHEN @AT_SlashIdx > 9 THEN SUBSTRING(@AT_Lower, @AT_SlashIdx, LEN(@AT_Lower)) ELSE N'' END;

                    DECLARE @AT_UrlValid BIT = CASE
                        WHEN CHARINDEX(N'?', @AT_Lower) > 0
                          OR CHARINDEX(N'#', @AT_Lower) > 0
                          OR CHARINDEX(N'..', @AT_Lower) > 0
                          OR CHARINDEX(N'\', @AT_Lower) > 0
                          OR CHARINDEX(N' ', @AT_Lower) > 0
                          OR CHARINDEX(CHAR(9), @AT_Lower) > 0
                          OR CHARINDEX(CHAR(10), @AT_Lower) > 0
                          OR CHARINDEX(CHAR(13), @AT_Lower) > 0
                        THEN 0
                        WHEN @ExpectedLocalPrefix IS NOT NULL
                             AND LEFT(@AT_Lower, LEN(@ExpectedLocalPrefix)) = @ExpectedLocalPrefix
                             AND LEN(@AT_Lower) > LEN(@ExpectedLocalPrefix)
                             AND CHARINDEX(N'/', SUBSTRING(@AT_Lower, LEN(@ExpectedLocalPrefix) + 1, LEN(@AT_Lower))) = 0
                        THEN 1
                        WHEN @ExpectedLocalPrefix IS NULL
                             AND LEN(@AT_Host) > 22
                             AND RIGHT(@AT_Host, 22) = N'.blob.core.windows.net'
                             AND CHARINDEX(N'@', @AT_Host) = 0
                             AND LEFT(@AT_Path, LEN(@EventPathSegment)) = @EventPathSegment
                             AND LEN(@AT_Path) > LEN(@EventPathSegment)
                             AND CHARINDEX(N'/', SUBSTRING(@AT_Path, LEN(@EventPathSegment) + 1, LEN(@AT_Path))) = 0
                        THEN 1
                        ELSE 0
                    END;

                    IF @AT_UrlValid = 0
                    BEGIN
                        ROLLBACK TRANSACTION;
                        SELECT CAST(-1 AS INT) AS ReturnValue, N'Csak feltöltött EventJoy hangfájl engedélyezett' AS ReturnDescription, CAST(NULL AS NVARCHAR(MAX)) AS ResultJson;
                        RETURN;
                    END
                END

                INSERT INTO [AP].[Tracks] (
                    EventId, Title, Artist, Bpm, Genre, Era, EnergyScore,
                    SourceType, LocalFilePath, SpotifyTrackId, YouTubeVideoId, DurationSeconds, ActiveFlg, CreatedAt
                )
                VALUES (
                    @EventID, @AT_Title, @AT_Artist, @AT_Bpm, @AT_Genre, @AT_Era, @AT_Energy,
                    @AT_SourceType, @AT_LocalPath, @AT_SpotifyId, @AT_YouTubeId, @AT_Duration, 1, @Now
                );
                SET @AT_TrackId = SCOPE_IDENTITY();
            END

            IF @AT_SortOrder IS NULL OR @AT_SortOrder <= 0
            BEGIN
                SELECT @AT_SortOrder = ISNULL(MAX(SortOrder), 0) + 1
                FROM [AP].[SetlistItems]
                WHERE SessionId = @SessionId;
            END
            ELSE
            BEGIN
                UPDATE [AP].[SetlistItems]
                SET SortOrder = SortOrder + 1,
                    UpdatedAt = @Now
                WHERE SessionId = @SessionId
                  AND SortOrder >= @AT_SortOrder;
            END

            INSERT INTO [AP].[SetlistItems] (
                SessionId, TrackId, SortOrder, Status, LikeCount, DislikeCount, Locked, AcceptedFromWishId, CreatedAt, UpdatedAt
            )
            VALUES (
                @SessionId, @AT_TrackId, @AT_SortOrder, N'Queued', 0, 0, @AT_Locked, NULL, @Now, @Now
            );
            SET @ChangedSetlistItemId = SCOPE_IDENTITY();

            UPDATE [AP].[AfterpartySessions] SET StateVersion = StateVersion + 1, UpdatedAt = @Now WHERE Id = @SessionId;
            SELECT @StateVersion = StateVersion FROM [AP].[AfterpartySessions] WHERE Id = @SessionId;

            SET @EmitSetlist = 1;
            SET @ReturnDesc = N'Szám hozzáadva a setlisthez.';
            SET @ResultJson = (
                SELECT @SessionId AS SessionId, @StateVersion AS StateVersion, @ChangedSetlistItemId AS SetlistItemId, @AT_TrackId AS TrackId, @AT_SortOrder AS SortOrder
                FOR JSON PATH, WITHOUT_ARRAY_WRAPPER
            );
        END

        -- =====================================================================
        -- 6. Ap.ReorderSetlist
        -- =====================================================================
        ELSE IF @Action = N'Ap.ReorderSetlist'
        BEGIN
            IF @SessionId IS NULL OR @SessionStatus = N'Ended'
            BEGIN
                ROLLBACK TRANSACTION;
                SELECT CAST(-1 AS INT) AS ReturnValue, N'Nincs nyitott afterparty szesszió.' AS ReturnDescription, CAST(NULL AS NVARCHAR(MAX)) AS ResultJson;
                RETURN;
            END

            DECLARE @ReorderMap TABLE (
                SetlistItemId BIGINT NOT NULL PRIMARY KEY,
                NewSortOrder  INT NOT NULL
            );

            IF JSON_QUERY(@Json, '$.Payload.OrderedItemIds') IS NOT NULL
            BEGIN
                INSERT INTO @ReorderMap (SetlistItemId, NewSortOrder)
                SELECT
                    TRY_CONVERT(BIGINT, [value]),
                    TRY_CONVERT(INT, [key]) + 1
                FROM OPENJSON(@Json, '$.Payload.OrderedItemIds')
                WHERE TRY_CONVERT(BIGINT, [value]) IS NOT NULL;
            END
            ELSE IF JSON_QUERY(@Json, '$.Payload.Items') IS NOT NULL
            BEGIN
                INSERT INTO @ReorderMap (SetlistItemId, NewSortOrder)
                SELECT
                    SetlistItemId,
                    SortOrder
                FROM OPENJSON(@Json, '$.Payload.Items')
                WITH (
                    SetlistItemId BIGINT '$.SetlistItemId',
                    SortOrder     INT    '$.SortOrder'
                )
                WHERE SetlistItemId IS NOT NULL AND SortOrder IS NOT NULL;
            END

            IF NOT EXISTS (SELECT 1 FROM @ReorderMap)
            BEGIN
                ROLLBACK TRANSACTION;
                SELECT CAST(-1 AS INT) AS ReturnValue, N'Üres átrendezési lista (OrderedItemIds vagy Items kötelező).' AS ReturnDescription, CAST(NULL AS NVARCHAR(MAX)) AS ResultJson;
                RETURN;
            END

            -- Verify all items belong to this session
            IF EXISTS (
                SELECT 1 FROM @ReorderMap m
                WHERE NOT EXISTS (SELECT 1 FROM [AP].[SetlistItems] si WHERE si.Id = m.SetlistItemId AND si.SessionId = @SessionId)
            )
            BEGIN
                ROLLBACK TRANSACTION;
                SELECT CAST(-1 AS INT) AS ReturnValue, N'A lista olyan tételt tartalmaz, amely nem ehhez a szesszióhoz tartozik.' AS ReturnDescription, CAST(NULL AS NVARCHAR(MAX)) AS ResultJson;
                RETURN;
            END

            -- Enforce Locked = 1 items cannot be moved
            IF EXISTS (
                SELECT 1
                FROM @ReorderMap m
                INNER JOIN [AP].[SetlistItems] si ON si.Id = m.SetlistItemId
                WHERE si.Locked = 1 AND si.SortOrder <> m.NewSortOrder
            )
            BEGIN
                ROLLBACK TRANSACTION;
                SELECT CAST(-1 AS INT) AS ReturnValue, N'Zárolt szám sorrendje nem módosítható feloldás nélkül.' AS ReturnDescription, CAST(NULL AS NVARCHAR(MAX)) AS ResultJson;
                RETURN;
            END

            UPDATE si
            SET si.SortOrder = m.NewSortOrder,
                si.UpdatedAt = @Now
            FROM [AP].[SetlistItems] si
            INNER JOIN @ReorderMap m ON m.SetlistItemId = si.Id
            WHERE si.SessionId = @SessionId;

            UPDATE [AP].[AfterpartySessions] SET StateVersion = StateVersion + 1, UpdatedAt = @Now WHERE Id = @SessionId;
            SELECT @StateVersion = StateVersion FROM [AP].[AfterpartySessions] WHERE Id = @SessionId;

            SET @EmitSetlist = 1;
            SET @ReturnDesc = N'Setlist sorrend frissítve.';
            SET @ResultJson = (SELECT @SessionId AS SessionId, @StateVersion AS StateVersion FOR JSON PATH, WITHOUT_ARRAY_WRAPPER);
        END

        -- =====================================================================
        -- 7. Ap.SetPlaying
        -- =====================================================================
        ELSE IF @Action = N'Ap.SetPlaying'
        BEGIN
            IF @SessionId IS NULL OR @SessionStatus = N'Ended'
            BEGIN
                ROLLBACK TRANSACTION;
                SELECT CAST(-1 AS INT) AS ReturnValue, N'Nincs nyitott afterparty szesszió.' AS ReturnDescription, CAST(NULL AS NVARCHAR(MAX)) AS ResultJson;
                RETURN;
            END

            DECLARE @SP_ItemId BIGINT = TRY_CONVERT(BIGINT, JSON_VALUE(@Json, '$.Payload.SetlistItemId'));
            IF @SP_ItemId IS NULL OR NOT EXISTS (SELECT 1 FROM [AP].[SetlistItems] WHERE Id = @SP_ItemId AND SessionId = @SessionId)
            BEGIN
                ROLLBACK TRANSACTION;
                SELECT CAST(-404 AS INT) AS ReturnValue, N'A megadott setlist elem nem található.' AS ReturnDescription, CAST(NULL AS NVARCHAR(MAX)) AS ResultJson;
                RETURN;
            END

            -- Mark previously playing item as Played
            UPDATE [AP].[SetlistItems]
            SET Status    = N'Played',
                PlayedAt  = @Now,
                UpdatedAt = @Now
            WHERE SessionId = @SessionId
              AND Status = N'Playing'
              AND Id <> @SP_ItemId;

            UPDATE [AP].[SetlistItems]
            SET Status    = N'Playing',
                StartedAt = @Now,
                PlayedAt  = NULL,
                UpdatedAt = @Now
            WHERE Id = @SP_ItemId AND SessionId = @SessionId;

            SET @ChangedSetlistItemId = @SP_ItemId;
            UPDATE [AP].[AfterpartySessions] SET StateVersion = StateVersion + 1, UpdatedAt = @Now WHERE Id = @SessionId;
            SELECT @StateVersion = StateVersion FROM [AP].[AfterpartySessions] WHERE Id = @SessionId;

            SET @EmitSetlist = 1;
            SET @ReturnDesc = N'Aktuális szám elindítva.';
            SET @ResultJson = (SELECT @SessionId AS SessionId, @StateVersion AS StateVersion, @SP_ItemId AS SetlistItemId FOR JSON PATH, WITHOUT_ARRAY_WRAPPER);
        END

        -- =====================================================================
        -- 8. Ap.MarkPlayed
        -- =====================================================================
        ELSE IF @Action = N'Ap.MarkPlayed'
        BEGIN
            IF @SessionId IS NULL OR @SessionStatus = N'Ended'
            BEGIN
                ROLLBACK TRANSACTION;
                SELECT CAST(-1 AS INT) AS ReturnValue, N'Nincs nyitott afterparty szesszió.' AS ReturnDescription, CAST(NULL AS NVARCHAR(MAX)) AS ResultJson;
                RETURN;
            END

            DECLARE @MP_ItemId BIGINT = TRY_CONVERT(BIGINT, JSON_VALUE(@Json, '$.Payload.SetlistItemId'));
            DECLARE @MP_AutoAdvanceRaw NVARCHAR(16) = LOWER(LTRIM(RTRIM(JSON_VALUE(@Json, '$.Payload.AutoAdvance'))));
            DECLARE @MP_AutoAdvance BIT = CASE WHEN @MP_AutoAdvanceRaw IN (N'true', N'1') THEN 1 ELSE 0 END;

            IF @MP_ItemId IS NULL
            BEGIN
                SELECT TOP 1 @MP_ItemId = Id
                FROM [AP].[SetlistItems]
                WHERE SessionId = @SessionId AND Status = N'Playing';
            END

            IF @MP_ItemId IS NULL OR NOT EXISTS (SELECT 1 FROM [AP].[SetlistItems] WHERE Id = @MP_ItemId AND SessionId = @SessionId)
            BEGIN
                ROLLBACK TRANSACTION;
                SELECT CAST(-404 AS INT) AS ReturnValue, N'Nincs lejátszottnak jelölhető setlist elem.' AS ReturnDescription, CAST(NULL AS NVARCHAR(MAX)) AS ResultJson;
                RETURN;
            END

            UPDATE [AP].[SetlistItems]
            SET Status    = N'Played',
                PlayedAt  = @Now,
                UpdatedAt = @Now
            WHERE Id = @MP_ItemId AND SessionId = @SessionId;

            DECLARE @MP_NextPlayingId BIGINT = NULL;
            IF @MP_AutoAdvance = 1
            BEGIN
                SELECT TOP 1 @MP_NextPlayingId = Id
                FROM [AP].[SetlistItems]
                WHERE SessionId = @SessionId AND Status = N'Queued'
                ORDER BY SortOrder ASC, Id ASC;

                IF @MP_NextPlayingId IS NOT NULL
                BEGIN
                    UPDATE [AP].[SetlistItems]
                    SET Status    = N'Playing',
                        StartedAt = @Now,
                        PlayedAt  = NULL,
                        UpdatedAt = @Now
                    WHERE Id = @MP_NextPlayingId;
                END
            END

            SET @ChangedSetlistItemId = COALESCE(@MP_NextPlayingId, @MP_ItemId);
            UPDATE [AP].[AfterpartySessions] SET StateVersion = StateVersion + 1, UpdatedAt = @Now WHERE Id = @SessionId;
            SELECT @StateVersion = StateVersion FROM [AP].[AfterpartySessions] WHERE Id = @SessionId;

            SET @EmitSetlist = 1;
            SET @ReturnDesc = N'Szám lejátszottnak jelölve.';
            SET @ResultJson = (
                SELECT @SessionId AS SessionId, @StateVersion AS StateVersion, @MP_ItemId AS PlayedSetlistItemId, @MP_NextPlayingId AS NextPlayingSetlistItemId
                FOR JSON PATH, WITHOUT_ARRAY_WRAPPER, INCLUDE_NULL_VALUES
            );
        END

        -- =====================================================================
        -- 9. Ap.Skip
        -- =====================================================================
        ELSE IF @Action = N'Ap.Skip'
        BEGIN
            IF @SessionId IS NULL OR @SessionStatus = N'Ended'
            BEGIN
                ROLLBACK TRANSACTION;
                SELECT CAST(-1 AS INT) AS ReturnValue, N'Nincs nyitott afterparty szesszió.' AS ReturnDescription, CAST(NULL AS NVARCHAR(MAX)) AS ResultJson;
                RETURN;
            END

            DECLARE @SK_ItemId BIGINT = TRY_CONVERT(BIGINT, JSON_VALUE(@Json, '$.Payload.SetlistItemId'));
            DECLARE @SK_AutoAdvanceRaw NVARCHAR(16) = LOWER(LTRIM(RTRIM(JSON_VALUE(@Json, '$.Payload.AutoAdvance'))));
            DECLARE @SK_AutoAdvance BIT = CASE WHEN @SK_AutoAdvanceRaw IN (N'true', N'1') THEN 1 ELSE 0 END;
            DECLARE @SK_PrevStatus NVARCHAR(20) = NULL;
            DECLARE @SK_Locked BIT = 0;

            SELECT @SK_PrevStatus = Status, @SK_Locked = Locked
            FROM [AP].[SetlistItems]
            WHERE Id = @SK_ItemId AND SessionId = @SessionId;

            IF @SK_PrevStatus IS NULL
            BEGIN
                ROLLBACK TRANSACTION;
                SELECT CAST(-404 AS INT) AS ReturnValue, N'A megadott setlist elem nem található.' AS ReturnDescription, CAST(NULL AS NVARCHAR(MAX)) AS ResultJson;
                RETURN;
            END

            IF @SK_Locked = 1
            BEGIN
                ROLLBACK TRANSACTION;
                SELECT CAST(-1 AS INT) AS ReturnValue, N'Zárolt szám nem ugorható át feloldás nélkül.' AS ReturnDescription, CAST(NULL AS NVARCHAR(MAX)) AS ResultJson;
                RETURN;
            END

            UPDATE [AP].[SetlistItems]
            SET Status    = N'Skipped',
                PlayedAt  = @Now,
                UpdatedAt = @Now
            WHERE Id = @SK_ItemId AND SessionId = @SessionId;

            DECLARE @SK_NextPlayingId BIGINT = NULL;
            IF @SK_AutoAdvance = 1 AND @SK_PrevStatus = N'Playing'
            BEGIN
                SELECT TOP 1 @SK_NextPlayingId = Id
                FROM [AP].[SetlistItems]
                WHERE SessionId = @SessionId AND Status = N'Queued'
                ORDER BY SortOrder ASC, Id ASC;

                IF @SK_NextPlayingId IS NOT NULL
                BEGIN
                    UPDATE [AP].[SetlistItems]
                    SET Status    = N'Playing',
                        StartedAt = @Now,
                        PlayedAt  = NULL,
                        UpdatedAt = @Now
                    WHERE Id = @SK_NextPlayingId;
                END
            END

            SET @ChangedSetlistItemId = @SK_ItemId;
            UPDATE [AP].[AfterpartySessions] SET StateVersion = StateVersion + 1, UpdatedAt = @Now WHERE Id = @SessionId;
            SELECT @StateVersion = StateVersion FROM [AP].[AfterpartySessions] WHERE Id = @SessionId;

            SET @EmitSetlist = 1;
            SET @ReturnDesc = N'Szám átugorva.';
            SET @ResultJson = (
                SELECT @SessionId AS SessionId, @StateVersion AS StateVersion, @SK_ItemId AS SkippedSetlistItemId, @SK_NextPlayingId AS NextPlayingSetlistItemId
                FOR JSON PATH, WITHOUT_ARRAY_WRAPPER, INCLUDE_NULL_VALUES
            );
        END

        -- =====================================================================
        -- 10. Ap.SetHoldLock (aliases: Ap.Hold, Ap.Lock, Ap.HoldLock)
        -- =====================================================================
        ELSE IF @Action IN (N'Ap.SetHoldLock', N'Ap.Hold', N'Ap.Lock', N'Ap.HoldLock')
        BEGIN
            IF @SessionId IS NULL OR @SessionStatus = N'Ended'
            BEGIN
                ROLLBACK TRANSACTION;
                SELECT CAST(-1 AS INT) AS ReturnValue, N'Nincs nyitott afterparty szesszió.' AS ReturnDescription, CAST(NULL AS NVARCHAR(MAX)) AS ResultJson;
                RETURN;
            END

            DECLARE @HL_ItemId BIGINT = TRY_CONVERT(BIGINT, JSON_VALUE(@Json, '$.Payload.SetlistItemId'));
            DECLARE @HL_HoldRaw   NVARCHAR(16) = LOWER(LTRIM(RTRIM(JSON_VALUE(@Json, '$.Payload.Hold'))));
            DECLARE @HL_LockedRaw NVARCHAR(16) = LOWER(LTRIM(RTRIM(JSON_VALUE(@Json, '$.Payload.Locked'))));
            DECLARE @HL_Hold      BIT = CASE WHEN @HL_HoldRaw IN (N'true', N'1') THEN 1 WHEN @HL_HoldRaw IN (N'false', N'0') THEN 0 ELSE NULL END;
            DECLARE @HL_Locked    BIT = CASE WHEN @HL_LockedRaw IN (N'true', N'1') THEN 1 WHEN @HL_LockedRaw IN (N'false', N'0') THEN 0 ELSE NULL END;

            DECLARE @HL_CurrentStatus NVARCHAR(20) = NULL;
            SELECT @HL_CurrentStatus = Status
            FROM [AP].[SetlistItems]
            WHERE Id = @HL_ItemId AND SessionId = @SessionId;

            IF @HL_CurrentStatus IS NULL
            BEGIN
                ROLLBACK TRANSACTION;
                SELECT CAST(-404 AS INT) AS ReturnValue, N'A megadott setlist elem nem található.' AS ReturnDescription, CAST(NULL AS NVARCHAR(MAX)) AS ResultJson;
                RETURN;
            END

            IF @HL_Hold IS NOT NULL AND @HL_CurrentStatus NOT IN (N'Queued', N'Held')
            BEGIN
                ROLLBACK TRANSACTION;
                SELECT CAST(-1 AS INT) AS ReturnValue, N'Csak várakozó (Queued) vagy félretett (Held) szám állítható Held állapotba.' AS ReturnDescription, CAST(NULL AS NVARCHAR(MAX)) AS ResultJson;
                RETURN;
            END

            UPDATE [AP].[SetlistItems]
            SET Status    = CASE
                                WHEN @HL_Hold = 1 THEN N'Held'
                                WHEN @HL_Hold = 0 THEN N'Queued'
                                ELSE Status
                            END,
                Locked    = COALESCE(@HL_Locked, Locked),
                UpdatedAt = @Now
            WHERE Id = @HL_ItemId AND SessionId = @SessionId;

            SET @ChangedSetlistItemId = @HL_ItemId;
            UPDATE [AP].[AfterpartySessions] SET StateVersion = StateVersion + 1, UpdatedAt = @Now WHERE Id = @SessionId;
            SELECT @StateVersion = StateVersion FROM [AP].[AfterpartySessions] WHERE Id = @SessionId;

            SET @EmitSetlist = 1;
            SET @ReturnDesc = N'Setlist elem állapota frissítve.';
            SET @ResultJson = (
                SELECT Id AS SetlistItemId, Status, Locked, @StateVersion AS StateVersion
                FROM [AP].[SetlistItems] WHERE Id = @HL_ItemId
                FOR JSON PATH, WITHOUT_ARRAY_WRAPPER
            );
        END

        -- =====================================================================
        -- 11. Ap.DeleteSetlistItem
        -- =====================================================================
        ELSE IF @Action = N'Ap.DeleteSetlistItem'
        BEGIN
            IF @SessionId IS NULL OR @SessionStatus = N'Ended'
            BEGIN
                ROLLBACK TRANSACTION;
                SELECT CAST(-1 AS INT) AS ReturnValue, N'Nincs nyitott afterparty szesszió.' AS ReturnDescription, CAST(NULL AS NVARCHAR(MAX)) AS ResultJson;
                RETURN;
            END

            DECLARE @DL_ItemId BIGINT = TRY_CONVERT(BIGINT, JSON_VALUE(@Json, '$.Payload.SetlistItemId'));
            DECLARE @DL_Status NVARCHAR(20) = NULL;
            DECLARE @DL_Locked BIT = 0;

            SELECT @DL_Status = Status, @DL_Locked = Locked
            FROM [AP].[SetlistItems]
            WHERE Id = @DL_ItemId AND SessionId = @SessionId;

            IF @DL_Status IS NULL
            BEGIN
                ROLLBACK TRANSACTION;
                SELECT CAST(-404 AS INT) AS ReturnValue, N'A törlendő setlist elem nem található.' AS ReturnDescription, CAST(NULL AS NVARCHAR(MAX)) AS ResultJson;
                RETURN;
            END

            IF @DL_Locked = 1 OR @DL_Status = N'Playing'
            BEGIN
                ROLLBACK TRANSACTION;
                SELECT CAST(-1 AS INT) AS ReturnValue, N'Zárolt vagy épp játszott szám nem törölhető.' AS ReturnDescription, CAST(NULL AS NVARCHAR(MAX)) AS ResultJson;
                RETURN;
            END

            UPDATE [AP].[Wishes]
            SET ResolvedSetlistItemId = NULL,
                UpdatedAt = @Now
            WHERE ResolvedSetlistItemId = @DL_ItemId;

            DELETE FROM [AP].[SetlistItems]
            WHERE Id = @DL_ItemId AND SessionId = @SessionId;

            SET @ChangedSetlistItemId = @DL_ItemId;
            UPDATE [AP].[AfterpartySessions] SET StateVersion = StateVersion + 1, UpdatedAt = @Now WHERE Id = @SessionId;
            SELECT @StateVersion = StateVersion FROM [AP].[AfterpartySessions] WHERE Id = @SessionId;

            SET @EmitSetlist = 1;
            SET @ReturnDesc = N'Szám törölve a setlistből.';
            SET @ResultJson = (SELECT @SessionId AS SessionId, @StateVersion AS StateVersion, @DL_ItemId AS DeletedSetlistItemId FOR JSON PATH, WITHOUT_ARRAY_WRAPPER);
        END

        -- =====================================================================
        -- 12. Ap.AcceptWish
        -- =====================================================================
        ELSE IF @Action = N'Ap.AcceptWish'
        BEGIN
            IF @SessionId IS NULL OR @SessionStatus = N'Ended'
            BEGIN
                ROLLBACK TRANSACTION;
                SELECT CAST(-1 AS INT) AS ReturnValue, N'Nincs nyitott afterparty szesszió.' AS ReturnDescription, CAST(NULL AS NVARCHAR(MAX)) AS ResultJson;
                RETURN;
            END

            DECLARE @AW_WishId      BIGINT = TRY_CONVERT(BIGINT, JSON_VALUE(@Json, '$.Payload.WishId'));
            DECLARE @AW_SortOrder   INT = TRY_CONVERT(INT, JSON_VALUE(@Json, '$.Payload.SortOrder'));
            DECLARE @AW_TrackIdIn   BIGINT = TRY_CONVERT(BIGINT, JSON_VALUE(@Json, '$.Payload.TrackId'));
            DECLARE @AW_TitleIn     NVARCHAR(250) = NULLIF(LTRIM(RTRIM(JSON_VALUE(@Json, '$.Payload.Title'))), N'');
            DECLARE @AW_ArtistIn    NVARCHAR(250) = NULLIF(LTRIM(RTRIM(JSON_VALUE(@Json, '$.Payload.Artist'))), N'');
            DECLARE @AW_LocalPathIn NVARCHAR(500) = NULLIF(LTRIM(RTRIM(JSON_VALUE(@Json, '$.Payload.LocalFilePath'))), N'');
            DECLARE @AW_LockedRaw   NVARCHAR(16) = LOWER(LTRIM(RTRIM(JSON_VALUE(@Json, '$.Payload.Locked'))));
            DECLARE @AW_Locked      BIT = CASE WHEN @AW_LockedRaw IN (N'true', N'1') THEN 1 ELSE 0 END;

            DECLARE @AW_Status      NVARCHAR(20) = NULL;
            DECLARE @AW_TrackId     BIGINT = NULL;
            DECLARE @AW_RawQuery    NVARCHAR(500) = NULL;
            DECLARE @AW_SourceType  NVARCHAR(20) = NULL;
            DECLARE @AW_SpotifyId   NVARCHAR(64) = NULL;
            DECLARE @AW_YouTubeId   NVARCHAR(32) = NULL;

            SELECT
                @AW_Status     = w.Status,
                @AW_TrackId    = w.TrackId,
                @AW_RawQuery   = w.RawQuery,
                @AW_SourceType = w.SourceType,
                @AW_SpotifyId  = w.SpotifyTrackId,
                @AW_YouTubeId  = w.YouTubeVideoId
            FROM [AP].[Wishes] w WITH (UPDLOCK, HOLDLOCK)
            WHERE w.Id = @AW_WishId AND w.SessionId = @SessionId;

            IF @AW_Status IS NULL
            BEGIN
                ROLLBACK TRANSACTION;
                SELECT CAST(-404 AS INT) AS ReturnValue, N'A kívánság nem található.' AS ReturnDescription, CAST(NULL AS NVARCHAR(MAX)) AS ResultJson;
                RETURN;
            END

            IF @AW_Status <> N'Pending'
            BEGIN
                ROLLBACK TRANSACTION;
                SELECT CAST(-1 AS INT) AS ReturnValue, N'Csak függőben lévő (Pending) kívánság fogadható el.' AS ReturnDescription, CAST(NULL AS NVARCHAR(MAX)) AS ResultJson;
                RETURN;
            END

            IF @AW_LocalPathIn IS NOT NULL
            BEGIN
                DECLARE @AW_Lower NVARCHAR(500) = LOWER(@AW_LocalPathIn);
                DECLARE @AW_SlashIdx INT = CASE WHEN LEFT(@AW_Lower, 8) = N'https://' THEN CHARINDEX(N'/', @AW_Lower, 9) ELSE 0 END;
                DECLARE @AW_Host NVARCHAR(255) = CASE WHEN @AW_SlashIdx > 9 THEN SUBSTRING(@AW_Lower, 9, @AW_SlashIdx - 9) ELSE N'' END;
                DECLARE @AW_Path NVARCHAR(500) = CASE WHEN @AW_SlashIdx > 9 THEN SUBSTRING(@AW_Lower, @AW_SlashIdx, LEN(@AW_Lower)) ELSE N'' END;

                DECLARE @AW_UrlValid BIT = CASE
                    WHEN CHARINDEX(N'?', @AW_Lower) > 0
                      OR CHARINDEX(N'#', @AW_Lower) > 0
                      OR CHARINDEX(N'..', @AW_Lower) > 0
                      OR CHARINDEX(N'\', @AW_Lower) > 0
                      OR CHARINDEX(N' ', @AW_Lower) > 0
                      OR CHARINDEX(CHAR(9), @AW_Lower) > 0
                      OR CHARINDEX(CHAR(10), @AW_Lower) > 0
                      OR CHARINDEX(CHAR(13), @AW_Lower) > 0
                    THEN 0
                    WHEN @ExpectedLocalPrefix IS NOT NULL
                         AND LEFT(@AW_Lower, LEN(@ExpectedLocalPrefix)) = @ExpectedLocalPrefix
                         AND LEN(@AW_Lower) > LEN(@ExpectedLocalPrefix)
                         AND CHARINDEX(N'/', SUBSTRING(@AW_Lower, LEN(@ExpectedLocalPrefix) + 1, LEN(@AW_Lower))) = 0
                    THEN 1
                    WHEN @ExpectedLocalPrefix IS NULL
                         AND LEN(@AW_Host) > 22
                         AND RIGHT(@AW_Host, 22) = N'.blob.core.windows.net'
                         AND CHARINDEX(N'@', @AW_Host) = 0
                         AND LEFT(@AW_Path, LEN(@EventPathSegment)) = @EventPathSegment
                         AND LEN(@AW_Path) > LEN(@EventPathSegment)
                         AND CHARINDEX(N'/', SUBSTRING(@AW_Path, LEN(@EventPathSegment) + 1, LEN(@AW_Path))) = 0
                    THEN 1
                    ELSE 0
                END;

                IF @AW_UrlValid = 0
                BEGIN
                    ROLLBACK TRANSACTION;
                    SELECT CAST(-1 AS INT) AS ReturnValue, N'Csak feltöltött EventJoy hangfájl engedélyezett' AS ReturnDescription, CAST(NULL AS NVARCHAR(MAX)) AS ResultJson;
                    RETURN;
                END
            END

            -- Resolve TrackId
            IF @AW_TrackIdIn IS NOT NULL AND @AW_TrackIdIn > 0
            BEGIN
                IF NOT EXISTS (SELECT 1 FROM [AP].[Tracks] WHERE Id = @AW_TrackIdIn AND ActiveFlg = 1 AND (EventId = @EventID OR EventId IS NULL))
                BEGIN
                    ROLLBACK TRANSACTION;
                    SELECT CAST(-404 AS INT) AS ReturnValue, N'A megadott TrackId nem található a katalógusban.' AS ReturnDescription, CAST(NULL AS NVARCHAR(MAX)) AS ResultJson;
                    RETURN;
                END
                SET @AW_TrackId = @AW_TrackIdIn;
            END

            IF @AW_TrackId IS NULL AND @AW_SpotifyId IS NOT NULL
            BEGIN
                SELECT TOP 1 @AW_TrackId = Id
                FROM [AP].[Tracks]
                WHERE ActiveFlg = 1 AND SpotifyTrackId = @AW_SpotifyId AND (EventId = @EventID OR EventId IS NULL)
                ORDER BY CASE WHEN EventId = @EventID THEN 0 ELSE 1 END, Id ASC;
            END

            IF @AW_TrackId IS NULL AND @AW_YouTubeId IS NOT NULL
            BEGIN
                SELECT TOP 1 @AW_TrackId = Id
                FROM [AP].[Tracks]
                WHERE ActiveFlg = 1 AND YouTubeVideoId = @AW_YouTubeId AND (EventId = @EventID OR EventId IS NULL)
                ORDER BY CASE WHEN EventId = @EventID THEN 0 ELSE 1 END, Id ASC;
            END

            IF @AW_TrackId IS NULL
            BEGIN
                -- Auto-create catalog track from wish query / DJ overrides
                DECLARE @DerivedArtist NVARCHAR(250) = N'';
                DECLARE @DerivedTitle  NVARCHAR(250) = LEFT(@AW_RawQuery, 250);
                DECLARE @SepPos INT = CHARINDEX(N' - ', @AW_RawQuery);
                IF @SepPos = 0 SET @SepPos = CHARINDEX(N' – ', @AW_RawQuery);
                IF @SepPos = 0 SET @SepPos = CHARINDEX(N' — ', @AW_RawQuery);

                IF @AW_TitleIn IS NULL AND @AW_ArtistIn IS NULL AND @SepPos > 1 AND @AW_SourceType = N'Text'
                BEGIN
                    SET @DerivedArtist = LTRIM(RTRIM(LEFT(@AW_RawQuery, @SepPos - 1)));
                    SET @DerivedTitle  = LTRIM(RTRIM(SUBSTRING(@AW_RawQuery, @SepPos + 3, 250)));
                    IF @DerivedTitle = N'' SET @DerivedTitle = LEFT(@AW_RawQuery, 250);
                END

                INSERT INTO [AP].[Tracks] (
                    EventId, Title, Artist, SourceType, LocalFilePath, SpotifyTrackId, YouTubeVideoId, ActiveFlg, CreatedAt
                )
                VALUES (
                    @EventID,
                    COALESCE(@AW_TitleIn, @DerivedTitle),
                    COALESCE(@AW_ArtistIn, @DerivedArtist),
                    CASE WHEN @AW_LocalPathIn IS NOT NULL THEN N'Local' ELSE @AW_SourceType END,
                    @AW_LocalPathIn,
                    @AW_SpotifyId,
                    @AW_YouTubeId,
                    1,
                    @Now
                );
                SET @AW_TrackId = SCOPE_IDENTITY();
            END

            IF @AW_SortOrder IS NULL OR @AW_SortOrder <= 0
            BEGIN
                SELECT @AW_SortOrder = ISNULL(MAX(SortOrder), 0) + 1
                FROM [AP].[SetlistItems]
                WHERE SessionId = @SessionId;
            END
            ELSE
            BEGIN
                UPDATE [AP].[SetlistItems]
                SET SortOrder = SortOrder + 1,
                    UpdatedAt = @Now
                WHERE SessionId = @SessionId
                  AND SortOrder >= @AW_SortOrder;
            END

            INSERT INTO [AP].[SetlistItems] (
                SessionId, TrackId, SortOrder, Status, LikeCount, DislikeCount, Locked, AcceptedFromWishId, CreatedAt, UpdatedAt
            )
            VALUES (
                @SessionId, @AW_TrackId, @AW_SortOrder, N'Queued', 0, 0, @AW_Locked, @AW_WishId, @Now, @Now
            );
            SET @ChangedSetlistItemId = SCOPE_IDENTITY();

            UPDATE [AP].[Wishes]
            SET TrackId               = @AW_TrackId,
                Status                = N'Accepted',
                ResolvedSetlistItemId = @ChangedSetlistItemId,
                UpdatedAt             = @Now
            WHERE Id = @AW_WishId;

            SET @ChangedWishId = @AW_WishId;
            SET @WishChangeType = N'Accepted';
            UPDATE [AP].[AfterpartySessions] SET StateVersion = StateVersion + 1, UpdatedAt = @Now WHERE Id = @SessionId;
            SELECT @StateVersion = StateVersion FROM [AP].[AfterpartySessions] WHERE Id = @SessionId;

            SET @EmitWish = 1;
            SET @EmitSetlist = 1;
            SET @ReturnDesc = N'Kívánság elfogadva és hozzáadva a setlisthez.';
            SET @ResultJson = (
                SELECT @SessionId AS SessionId, @StateVersion AS StateVersion, @AW_WishId AS WishId,
                       @ChangedSetlistItemId AS SetlistItemId, @AW_TrackId AS TrackId, @AW_SortOrder AS SortOrder
                FOR JSON PATH, WITHOUT_ARRAY_WRAPPER
            );
        END

        -- =====================================================================
        -- 13. Ap.RejectWish
        -- =====================================================================
        ELSE IF @Action = N'Ap.RejectWish'
        BEGIN
            IF @SessionId IS NULL OR @SessionStatus = N'Ended'
            BEGIN
                ROLLBACK TRANSACTION;
                SELECT CAST(-1 AS INT) AS ReturnValue, N'Nincs nyitott afterparty szesszió.' AS ReturnDescription, CAST(NULL AS NVARCHAR(MAX)) AS ResultJson;
                RETURN;
            END

            DECLARE @RW_WishId BIGINT = TRY_CONVERT(BIGINT, JSON_VALUE(@Json, '$.Payload.WishId'));
            DECLARE @RW_Status NVARCHAR(20) = NULL;

            SELECT @RW_Status = Status
            FROM [AP].[Wishes] WITH (UPDLOCK, HOLDLOCK)
            WHERE Id = @RW_WishId AND SessionId = @SessionId;

            IF @RW_Status IS NULL
            BEGIN
                ROLLBACK TRANSACTION;
                SELECT CAST(-404 AS INT) AS ReturnValue, N'A kívánság nem található.' AS ReturnDescription, CAST(NULL AS NVARCHAR(MAX)) AS ResultJson;
                RETURN;
            END

            IF @RW_Status <> N'Pending'
            BEGIN
                ROLLBACK TRANSACTION;
                SELECT CAST(-1 AS INT) AS ReturnValue, N'Csak függőben lévő (Pending) kívánság utasítható el.' AS ReturnDescription, CAST(NULL AS NVARCHAR(MAX)) AS ResultJson;
                RETURN;
            END

            UPDATE [AP].[Wishes]
            SET Status    = N'Rejected',
                UpdatedAt = @Now
            WHERE Id = @RW_WishId;

            SET @ChangedWishId = @RW_WishId;
            SET @WishChangeType = N'Rejected';
            UPDATE [AP].[AfterpartySessions] SET StateVersion = StateVersion + 1, UpdatedAt = @Now WHERE Id = @SessionId;
            SELECT @StateVersion = StateVersion FROM [AP].[AfterpartySessions] WHERE Id = @SessionId;

            SET @EmitWish = 1;
            SET @ReturnDesc = N'Kívánság elutasítva.';
            SET @ResultJson = (SELECT @SessionId AS SessionId, @StateVersion AS StateVersion, @RW_WishId AS WishId, N'Rejected' AS Status FOR JSON PATH, WITHOUT_ARRAY_WRAPPER);
        END

        -- =====================================================================
        -- 14. Ap.SetReaction (Audience)
        -- =====================================================================
        ELSE IF @Action = N'Ap.SetReaction'
        BEGIN
            IF @SessionId IS NULL
            BEGIN
                ROLLBACK TRANSACTION;
                SELECT CAST(-404 AS INT) AS ReturnValue, N'Még nincs aktív afterparty szesszió.' AS ReturnDescription, CAST(NULL AS NVARCHAR(MAX)) AS ResultJson;
                RETURN;
            END

            IF @SessionStatus <> N'Active'
            BEGIN
                ROLLBACK TRANSACTION;
                SELECT CAST(-1 AS INT) AS ReturnValue,
                       CASE @SessionStatus
                           WHEN N'Paused' THEN N'Az afterparty jelenleg szünetel.'
                           WHEN N'Ended'  THEN N'Az afterparty már véget ért.'
                           ELSE N'Az afterparty még nem indult el.'
                       END AS ReturnDescription,
                       CAST(NULL AS NVARCHAR(MAX)) AS ResultJson;
                RETURN;
            END

            IF @AllowReactions = 0
            BEGIN
                ROLLBACK TRANSACTION;
                SELECT CAST(-1 AS INT) AS ReturnValue, N'A reakciók jelenleg ki vannak kapcsolva.' AS ReturnDescription, CAST(NULL AS NVARCHAR(MAX)) AS ResultJson;
                RETURN;
            END

            DECLARE @SR_ItemId   BIGINT = TRY_CONVERT(BIGINT, JSON_VALUE(@Json, '$.Payload.SetlistItemId'));
            DECLARE @SR_ValueRaw NVARCHAR(20) = NULLIF(LTRIM(RTRIM(JSON_VALUE(@Json, '$.Payload.Value'))), N'');
            DECLARE @SR_Value    NVARCHAR(16) = CASE
                WHEN @SR_ValueRaw IS NULL OR LOWER(@SR_ValueRaw) = N'clear' OR LOWER(@SR_ValueRaw) = N'none' THEN NULL
                WHEN LOWER(@SR_ValueRaw) = N'like' THEN N'Like'
                WHEN LOWER(@SR_ValueRaw) = N'dislike' THEN N'Dislike'
                ELSE N'__INVALID__'
            END;

            IF @SR_Value = N'__INVALID__'
            BEGIN
                ROLLBACK TRANSACTION;
                SELECT CAST(-1 AS INT) AS ReturnValue, N'Érvénytelen reakció érték (Like, Dislike vagy null/Clear).' AS ReturnDescription, CAST(NULL AS NVARCHAR(MAX)) AS ResultJson;
                RETURN;
            END

            -- Lock target SetlistItem row to serialize count updates
            IF NOT EXISTS (SELECT 1 FROM [AP].[SetlistItems] WITH (UPDLOCK, HOLDLOCK) WHERE Id = @SR_ItemId AND SessionId = @SessionId)
            BEGIN
                ROLLBACK TRANSACTION;
                SELECT CAST(-404 AS INT) AS ReturnValue, N'A megadott setlist elem nem található.' AS ReturnDescription, CAST(NULL AS NVARCHAR(MAX)) AS ResultJson;
                RETURN;
            END

            DECLARE @ExistingReactionId BIGINT = NULL;
            SELECT TOP 1 @ExistingReactionId = r.Id
            FROM [AP].[TrackReactions] r WITH (UPDLOCK, HOLDLOCK)
            WHERE r.SetlistItemId = @SR_ItemId
              AND (
                  (@UserID IS NOT NULL AND r.UserId = @UserID)
                  OR (@DeviceKey IS NOT NULL AND r.DeviceKey = @DeviceKey)
              );

            IF @SR_Value IS NULL
            BEGIN
                IF @ExistingReactionId IS NOT NULL
                BEGIN
                    DELETE FROM [AP].[TrackReactions] WHERE Id = @ExistingReactionId;
                END
            END
            ELSE IF @ExistingReactionId IS NOT NULL
            BEGIN
                UPDATE [AP].[TrackReactions]
                SET Value     = @SR_Value,
                    UserId    = COALESCE(UserId, @UserID),
                    DeviceKey = COALESCE(DeviceKey, @DeviceKey),
                    UpdatedAt = @Now
                WHERE Id = @ExistingReactionId;
            END
            ELSE
            BEGIN
                INSERT INTO [AP].[TrackReactions] (SetlistItemId, UserId, DeviceKey, Value, CreatedAt, UpdatedAt)
                VALUES (@SR_ItemId, @UserID, @DeviceKey, @SR_Value, @Now, @Now);
            END

            -- Recompute exact counts under row lock
            SELECT
                @ReactionLikeCount    = ISNULL(SUM(CASE WHEN Value = N'Like' THEN 1 ELSE 0 END), 0),
                @ReactionDislikeCount = ISNULL(SUM(CASE WHEN Value = N'Dislike' THEN 1 ELSE 0 END), 0)
            FROM [AP].[TrackReactions]
            WHERE SetlistItemId = @SR_ItemId;

            UPDATE [AP].[SetlistItems]
            SET LikeCount    = @ReactionLikeCount,
                DislikeCount = @ReactionDislikeCount,
                UpdatedAt    = @Now
            WHERE Id = @SR_ItemId;

            SET @ChangedSetlistItemId = @SR_ItemId;
            UPDATE [AP].[AfterpartySessions] SET StateVersion = StateVersion + 1, UpdatedAt = @Now WHERE Id = @SessionId;
            SELECT @StateVersion = StateVersion FROM [AP].[AfterpartySessions] WHERE Id = @SessionId;

            SET @EmitReaction = 1;
            SET @ReturnDesc = CASE WHEN @SR_Value IS NULL THEN N'Reakció törölve.' ELSE N'Reakció mentve.' END;
            SET @ResultJson = (
                SELECT
                    @SessionId AS SessionId,
                    @StateVersion AS StateVersion,
                    @SR_ItemId AS SetlistItemId,
                    @SR_Value AS MyReaction,
                    @ReactionLikeCount AS LikeCount,
                    @ReactionDislikeCount AS DislikeCount
                FOR JSON PATH, WITHOUT_ARRAY_WRAPPER, INCLUDE_NULL_VALUES
            );
        END

        -- =====================================================================
        -- 15. Ap.SubmitWish (Audience)
        -- =====================================================================
        ELSE IF @Action = N'Ap.SubmitWish'
        BEGIN
            IF @SessionId IS NULL
            BEGIN
                ROLLBACK TRANSACTION;
                SELECT CAST(-404 AS INT) AS ReturnValue, N'Még nincs aktív afterparty szesszió.' AS ReturnDescription, CAST(NULL AS NVARCHAR(MAX)) AS ResultJson;
                RETURN;
            END

            IF @SessionStatus <> N'Active'
            BEGIN
                ROLLBACK TRANSACTION;
                SELECT CAST(-1 AS INT) AS ReturnValue,
                       CASE @SessionStatus
                           WHEN N'Paused' THEN N'Az afterparty jelenleg szünetel.'
                           WHEN N'Ended'  THEN N'Az afterparty már véget ért.'
                           ELSE N'Az afterparty még nem indult el.'
                       END AS ReturnDescription,
                       CAST(NULL AS NVARCHAR(MAX)) AS ResultJson;
                RETURN;
            END

            IF @AllowWishes = 0
            BEGIN
                ROLLBACK TRANSACTION;
                SELECT CAST(-1 AS INT) AS ReturnValue, N'A számkérés jelenleg ki van kapcsolva.' AS ReturnDescription, CAST(NULL AS NVARCHAR(MAX)) AS ResultJson;
                RETURN;
            END

            DECLARE @SW_RawQuery NVARCHAR(500) = NULLIF(LTRIM(RTRIM(COALESCE(
                JSON_VALUE(@Json, '$.Payload.Query'),
                JSON_VALUE(@Json, '$.Payload.RawQuery'),
                JSON_VALUE(@Json, '$.Payload.Url')
            ))), N'');

            IF @SW_RawQuery IS NULL OR LEN(@SW_RawQuery) < 2
            BEGIN
                ROLLBACK TRANSACTION;
                SELECT CAST(-1 AS INT) AS ReturnValue, N'Adj meg egy számcímet ("Előadó - Cím") vagy Spotify/YouTube linket!' AS ReturnDescription, CAST(NULL AS NVARCHAR(MAX)) AS ResultJson;
                RETURN;
            END

            DECLARE @SW_SourceType  NVARCHAR(20) = ISNULL(@ParsedSourceType, N'Text');
            DECLARE @SW_SpotifyId   NVARCHAR(64) = @ParsedSpotifyTrackId;
            DECLARE @SW_YouTubeId   NVARCHAR(32) = @ParsedYouTubeVideoId;
            DECLARE @SW_TrackId     BIGINT = NULL;

            -- Duplicate open wish check (same SpotifyTrackId or YouTubeVideoId in Pending or Accepted-not-yet-played)
            DECLARE @DuplicateWishId BIGINT = NULL;
            IF @SW_SpotifyId IS NOT NULL
            BEGIN
                SELECT TOP 1 @DuplicateWishId = w.Id
                FROM [AP].[Wishes] w
                LEFT JOIN [AP].[SetlistItems] si ON si.Id = w.ResolvedSetlistItemId
                WHERE w.SessionId = @SessionId
                  AND w.SpotifyTrackId = @SW_SpotifyId
                  AND (
                      w.Status = N'Pending'
                      OR (w.Status = N'Accepted' AND (si.Id IS NULL OR si.Status IN (N'Queued', N'Playing', N'Held')))
                  );

                IF @DuplicateWishId IS NOT NULL
                BEGIN
                    ROLLBACK TRANSACTION;
                    SELECT CAST(-409 AS INT) AS ReturnValue,
                           N'Ez a Spotify szám már szerepel a nyitott kívánságok között — szavazz rá inkább!' AS ReturnDescription,
                           (SELECT @DuplicateWishId AS ExistingWishId FOR JSON PATH, WITHOUT_ARRAY_WRAPPER) AS ResultJson;
                    RETURN;
                END
            END

            IF @SW_YouTubeId IS NOT NULL
            BEGIN
                SELECT TOP 1 @DuplicateWishId = w.Id
                FROM [AP].[Wishes] w
                LEFT JOIN [AP].[SetlistItems] si ON si.Id = w.ResolvedSetlistItemId
                WHERE w.SessionId = @SessionId
                  AND w.YouTubeVideoId = @SW_YouTubeId
                  AND (
                      w.Status = N'Pending'
                      OR (w.Status = N'Accepted' AND (si.Id IS NULL OR si.Status IN (N'Queued', N'Playing', N'Held')))
                  );

                IF @DuplicateWishId IS NOT NULL
                BEGIN
                    ROLLBACK TRANSACTION;
                    SELECT CAST(-409 AS INT) AS ReturnValue,
                           N'Ez a YouTube szám már szerepel a nyitott kívánságok között — szavazz rá inkább!' AS ReturnDescription,
                           (SELECT @DuplicateWishId AS ExistingWishId FOR JSON PATH, WITHOUT_ARRAY_WRAPPER) AS ResultJson;
                    RETURN;
                END
            END

            -- Enforce MaxWishesPerUser (0 = unlimited)
            IF @MaxWishes > 0
            BEGIN
                DECLARE @CallerWishCount INT = 0;
                SELECT @CallerWishCount = COUNT(*)
                FROM [AP].[Wishes] w
                WHERE w.SessionId = @SessionId
                  AND w.Status IN (N'Pending', N'Accepted')
                  AND (
                      (@UserID IS NOT NULL AND w.RequestedByUserId = @UserID)
                      OR (@DeviceKey IS NOT NULL AND w.RequestedByDeviceKey = @DeviceKey)
                  );

                IF @CallerWishCount >= @MaxWishes
                BEGIN
                    ROLLBACK TRANSACTION;
                    SELECT CAST(-1 AS INT) AS ReturnValue,
                           N'Elérted a maximálisan beküldhető kívánságok számát ebben a szesszióban (' + CAST(@MaxWishes AS NVARCHAR(10)) + N').' AS ReturnDescription,
                           CAST(NULL AS NVARCHAR(MAX)) AS ResultJson;
                    RETURN;
                END
            END

            -- Catalog matching (no external Spotify/YouTube API in phase 1)
            IF @SW_SpotifyId IS NOT NULL
            BEGIN
                SELECT TOP 1 @SW_TrackId = t.Id
                FROM [AP].[Tracks] t
                WHERE t.ActiveFlg = 1 AND t.SpotifyTrackId = @SW_SpotifyId AND (t.EventId = @EventID OR t.EventId IS NULL)
                ORDER BY CASE WHEN t.EventId = @EventID THEN 0 ELSE 1 END, t.Id ASC;
            END
            ELSE IF @SW_YouTubeId IS NOT NULL
            BEGIN
                SELECT TOP 1 @SW_TrackId = t.Id
                FROM [AP].[Tracks] t
                WHERE t.ActiveFlg = 1 AND t.YouTubeVideoId = @SW_YouTubeId AND (t.EventId = @EventID OR t.EventId IS NULL)
                ORDER BY CASE WHEN t.EventId = @EventID THEN 0 ELSE 1 END, t.Id ASC;
            END
            ELSE
            BEGIN
                DECLARE @QArtist NVARCHAR(250) = NULL;
                DECLARE @QTitle  NVARCHAR(250) = NULL;
                DECLARE @DashPos INT = CHARINDEX(N' - ', @SW_RawQuery);
                IF @DashPos = 0 SET @DashPos = CHARINDEX(N' – ', @SW_RawQuery);
                IF @DashPos = 0 SET @DashPos = CHARINDEX(N' — ', @SW_RawQuery);

                IF @DashPos > 1
                BEGIN
                    SET @QArtist = NULLIF(LTRIM(RTRIM(LEFT(@SW_RawQuery, @DashPos - 1))), N'');
                    SET @QTitle  = NULLIF(LTRIM(RTRIM(SUBSTRING(@SW_RawQuery, @DashPos + 3, 250))), N'');
                END

                DECLARE @MatchedSource NVARCHAR(20) = NULL;
                DECLARE @MatchedSpotify NVARCHAR(64) = NULL;
                DECLARE @MatchedYouTube NVARCHAR(32) = NULL;

                SELECT TOP 1
                    @SW_TrackId     = t.Id,
                    @MatchedSource  = t.SourceType,
                    @MatchedSpotify = t.SpotifyTrackId,
                    @MatchedYouTube = t.YouTubeVideoId
                FROM [AP].[Tracks] t
                WHERE t.ActiveFlg = 1
                  AND (t.EventId = @EventID OR t.EventId IS NULL)
                  AND (
                      LOWER(t.Artist + N' - ' + t.Title) = LOWER(@SW_RawQuery)
                      OR LOWER(t.Title + N' - ' + t.Artist) = LOWER(@SW_RawQuery)
                      OR LOWER(t.Title) = LOWER(@SW_RawQuery)
                      OR (@QArtist IS NOT NULL AND @QTitle IS NOT NULL AND t.Artist LIKE N'%' + @QArtist + N'%' AND t.Title LIKE N'%' + @QTitle + N'%')
                      OR t.Title LIKE N'%' + @SW_RawQuery + N'%'
                      OR (t.Artist + N' - ' + t.Title) LIKE N'%' + @SW_RawQuery + N'%'
                  )
                ORDER BY
                    CASE
                        WHEN LOWER(t.Artist + N' - ' + t.Title) = LOWER(@SW_RawQuery) THEN 0
                        WHEN LOWER(t.Title) = LOWER(@SW_RawQuery) THEN 1
                        WHEN @QArtist IS NOT NULL AND @QTitle IS NOT NULL AND t.Artist LIKE N'%' + @QArtist + N'%' AND t.Title LIKE N'%' + @QTitle + N'%' THEN 2
                        ELSE 3
                    END,
                    CASE WHEN t.EventId = @EventID THEN 0 ELSE 1 END,
                    t.Id ASC;

                IF @SW_TrackId IS NOT NULL
                BEGIN
                    SET @SW_SourceType = ISNULL(@MatchedSource, N'Local');
                    SET @SW_SpotifyId  = COALESCE(@SW_SpotifyId, @MatchedSpotify);
                    SET @SW_YouTubeId  = COALESCE(@SW_YouTubeId, @MatchedYouTube);
                END
            END

            DECLARE @CallerName NVARCHAR(150) = NULL;
            SELECT TOP 1
                @CallerName = COALESCE(
                    NULLIF(LTRIM(RTRIM(u.Nickname)), N''),
                    NULLIF(LTRIM(RTRIM(CONCAT(ISNULL(u.FirstName, N''), N' ', ISNULL(u.LastName, N'')))), N'')
                )
            FROM [EJ].[tblUser] u
            WHERE u.id = @UserID;

            INSERT INTO [AP].[Wishes] (
                SessionId, TrackId, RawQuery, SourceType, SpotifyTrackId, YouTubeVideoId,
                RequestedByUserId, RequestedByDeviceKey, RequestedByName,
                Status, VoteCount, ResolvedSetlistItemId, CreatedAt, UpdatedAt
            )
            VALUES (
                @SessionId, @SW_TrackId, @SW_RawQuery, @SW_SourceType, @SW_SpotifyId, @SW_YouTubeId,
                @UserID, @DeviceKey, @CallerName,
                N'Pending', 0, NULL, @Now, @Now
            );
            SET @ChangedWishId = SCOPE_IDENTITY();
            SET @WishChangeType = N'Created';

            UPDATE [AP].[AfterpartySessions] SET StateVersion = StateVersion + 1, UpdatedAt = @Now WHERE Id = @SessionId;
            SELECT @StateVersion = StateVersion FROM [AP].[AfterpartySessions] WHERE Id = @SessionId;

            SET @EmitWish = 1;
            SET @ReturnDesc = N'Kívánság beküldve!';
            SET @ResultJson = N'{"SessionId":' + CAST(@SessionId AS NVARCHAR(20))
                + N',"StateVersion":' + CAST(@StateVersion AS NVARCHAR(20))
                + N',"Wish":' + (
                    SELECT
                        w.Id, w.SessionId, w.TrackId, w.RawQuery, w.SourceType,
                        w.SpotifyTrackId, w.YouTubeVideoId, w.RequestedByUserId, w.RequestedByName,
                        w.Status, w.VoteCount, w.ResolvedSetlistItemId, w.CreatedAt,
                        t.Title AS TrackTitle, t.Artist AS TrackArtist,
                        CAST(0 AS BIT) AS MyVote, CAST(1 AS BIT) AS CanVote
                    FROM [AP].[Wishes] w
                    LEFT JOIN [AP].[Tracks] t ON t.Id = w.TrackId
                    WHERE w.Id = @ChangedWishId
                    FOR JSON PATH, WITHOUT_ARRAY_WRAPPER, INCLUDE_NULL_VALUES
                ) + N'}';
        END

        -- =====================================================================
        -- 16. Ap.ToggleWishVote (Audience)
        -- =====================================================================
        ELSE IF @Action = N'Ap.ToggleWishVote'
        BEGIN
            IF @SessionId IS NULL
            BEGIN
                ROLLBACK TRANSACTION;
                SELECT CAST(-404 AS INT) AS ReturnValue, N'Még nincs aktív afterparty szesszió.' AS ReturnDescription, CAST(NULL AS NVARCHAR(MAX)) AS ResultJson;
                RETURN;
            END

            IF @SessionStatus <> N'Active'
            BEGIN
                ROLLBACK TRANSACTION;
                SELECT CAST(-1 AS INT) AS ReturnValue,
                       CASE @SessionStatus
                           WHEN N'Paused' THEN N'Az afterparty jelenleg szünetel.'
                           WHEN N'Ended'  THEN N'Az afterparty már véget ért.'
                           ELSE N'Az afterparty még nem indult el.'
                       END AS ReturnDescription,
                       CAST(NULL AS NVARCHAR(MAX)) AS ResultJson;
                RETURN;
            END

            IF @AllowWishVotes = 0
            BEGIN
                ROLLBACK TRANSACTION;
                SELECT CAST(-1 AS INT) AS ReturnValue, N'A kívánságokra való szavazás jelenleg ki van kapcsolva.' AS ReturnDescription, CAST(NULL AS NVARCHAR(MAX)) AS ResultJson;
                RETURN;
            END

            DECLARE @WV_WishId BIGINT = TRY_CONVERT(BIGINT, JSON_VALUE(@Json, '$.Payload.WishId'));
            DECLARE @WV_WishStatus NVARCHAR(20) = NULL;
            DECLARE @WV_ResolvedItemId BIGINT = NULL;
            DECLARE @WV_SetlistStatus NVARCHAR(20) = NULL;

            SELECT
                @WV_WishStatus     = w.Status,
                @WV_ResolvedItemId = w.ResolvedSetlistItemId,
                @WV_SetlistStatus  = si.Status
            FROM [AP].[Wishes] w WITH (UPDLOCK, HOLDLOCK)
            LEFT JOIN [AP].[SetlistItems] si ON si.Id = w.ResolvedSetlistItemId
            WHERE w.Id = @WV_WishId AND w.SessionId = @SessionId;

            IF @WV_WishStatus IS NULL
            BEGIN
                ROLLBACK TRANSACTION;
                SELECT CAST(-404 AS INT) AS ReturnValue, N'A kívánság nem található.' AS ReturnDescription, CAST(NULL AS NVARCHAR(MAX)) AS ResultJson;
                RETURN;
            END

            -- Allowed on Pending OR Accepted-not-yet-played (Queued / Held)
            IF @WV_WishStatus = N'Rejected'
               OR (@WV_WishStatus = N'Accepted' AND @WV_ResolvedItemId IS NOT NULL AND @WV_SetlistStatus NOT IN (N'Queued', N'Held'))
            BEGIN
                ROLLBACK TRANSACTION;
                SELECT CAST(-1 AS INT) AS ReturnValue, N'Erre a kívánságra már nem lehet szavazni.' AS ReturnDescription, CAST(NULL AS NVARCHAR(MAX)) AS ResultJson;
                RETURN;
            END

            DECLARE @ExistingVoteId BIGINT = NULL;
            DECLARE @NewMyVote BIT = 0;

            SELECT TOP 1 @ExistingVoteId = wv.Id
            FROM [AP].[WishVotes] wv WITH (UPDLOCK, HOLDLOCK)
            WHERE wv.WishId = @WV_WishId
              AND (
                  (@UserID IS NOT NULL AND wv.UserId = @UserID)
                  OR (@DeviceKey IS NOT NULL AND wv.DeviceKey = @DeviceKey)
              );

            IF @ExistingVoteId IS NOT NULL
            BEGIN
                DELETE FROM [AP].[WishVotes] WHERE Id = @ExistingVoteId;
                SET @NewMyVote = 0;
                SET @ReturnDesc = N'Szavazat visszavonva.';
            END
            ELSE
            BEGIN
                INSERT INTO [AP].[WishVotes] (WishId, UserId, DeviceKey, CreatedAt)
                VALUES (@WV_WishId, @UserID, @DeviceKey, @Now);
                SET @NewMyVote = 1;
                SET @ReturnDesc = N'Szavazat rögzítve.';
            END

            DECLARE @NewVoteCount INT = 0;
            SELECT @NewVoteCount = COUNT(*) FROM [AP].[WishVotes] WHERE WishId = @WV_WishId;

            UPDATE [AP].[Wishes]
            SET VoteCount = @NewVoteCount,
                UpdatedAt = @Now
            WHERE Id = @WV_WishId;

            SET @ChangedWishId = @WV_WishId;
            SET @WishChangeType = N'Voted';
            UPDATE [AP].[AfterpartySessions] SET StateVersion = StateVersion + 1, UpdatedAt = @Now WHERE Id = @SessionId;
            SELECT @StateVersion = StateVersion FROM [AP].[AfterpartySessions] WHERE Id = @SessionId;

            SET @EmitWish = 1;
            SET @ResultJson = (
                SELECT
                    @SessionId AS SessionId,
                    @StateVersion AS StateVersion,
                    @WV_WishId AS WishId,
                    @NewVoteCount AS VoteCount,
                    @NewMyVote AS MyVote
                FOR JSON PATH, WITHOUT_ARRAY_WRAPPER
            );
        END
        ELSE
        BEGIN
            ROLLBACK TRANSACTION;
            SELECT CAST(-1 AS INT) AS ReturnValue, N'Ismeretlen Afterparty művelet: ' + @Action AS ReturnDescription, CAST(NULL AS NVARCHAR(MAX)) AS ResultJson;
            RETURN;
        END

        -- =====================================================================
        -- Build SignalR Outbox payloads (thick / versioned deltas to avoid GET storm)
        -- =====================================================================
        IF @EmitState = 1 AND @SessionId IS NOT NULL
        BEGIN
            DECLARE @SessionObjJson NVARCHAR(MAX) = (
                SELECT
                    s.Id, s.EventId, s.Status, s.AllowReactions, s.AllowWishes, s.AllowWishVotes,
                    s.MaxWishesPerUser, s.CrossfadeSeconds, s.StateVersion,
                    s.CreatedAt, s.StartedAt, s.EndedAt, s.UpdatedAt
                FROM [AP].[AfterpartySessions] s
                WHERE s.Id = @SessionId
                FOR JSON PATH, WITHOUT_ARRAY_WRAPPER, INCLUDE_NULL_VALUES
            );

            DECLARE @StatePayload NVARCHAR(MAX) = (
                SELECT
                    @Action AS Action,
                    @EventID AS EventID,
                    @SessionId AS SessionId,
                    @StateVersion AS StateVersion,
                    JSON_QUERY(@SessionObjJson) AS Session
                FOR JSON PATH, WITHOUT_ARRAY_WRAPPER, INCLUDE_NULL_VALUES
            );

            INSERT INTO @Outbox (TargetGroup, EventName, PayloadJson) VALUES
                (@GrpDJ,       N'Ap.State', @StatePayload),
                (@GrpAudience, N'Ap.State', @StatePayload),
                (@GrpDisplay,  N'Ap.State', @StatePayload);
        END

        IF @EmitSetlist = 1 AND @SessionId IS NOT NULL
        BEGIN
            DECLARE @NowPlayingJson NVARCHAR(MAX) = (
                SELECT TOP 1
                    si.Id, si.SessionId, si.TrackId, si.SortOrder, si.Status,
                    si.LikeCount, si.DislikeCount, si.Locked, si.AcceptedFromWishId,
                    si.StartedAt, si.PlayedAt, si.CreatedAt,
                    t.Title, t.Artist, t.Bpm, t.Genre, t.Era, t.EnergyScore,
                    t.SourceType, t.LocalFilePath, t.SpotifyTrackId, t.YouTubeVideoId, t.DurationSeconds,
                    w.VoteCount AS WishVoteCount
                FROM [AP].[SetlistItems] si
                INNER JOIN [AP].[Tracks] t ON t.Id = si.TrackId
                LEFT JOIN [AP].[Wishes] w ON w.Id = si.AcceptedFromWishId
                WHERE si.SessionId = @SessionId AND si.Status = N'Playing'
                FOR JSON PATH, WITHOUT_ARRAY_WRAPPER, INCLUDE_NULL_VALUES
            );

            DECLARE @SetlistArrJson NVARCHAR(MAX) = ISNULL((
                SELECT
                    si.Id, si.SessionId, si.TrackId, si.SortOrder, si.Status,
                    si.LikeCount, si.DislikeCount, si.Locked, si.AcceptedFromWishId,
                    si.StartedAt, si.PlayedAt, si.CreatedAt,
                    t.Title, t.Artist, t.Bpm, t.Genre, t.Era, t.EnergyScore,
                    t.SourceType, t.LocalFilePath, t.SpotifyTrackId, t.YouTubeVideoId, t.DurationSeconds,
                    w.VoteCount AS WishVoteCount
                FROM [AP].[SetlistItems] si
                INNER JOIN [AP].[Tracks] t ON t.Id = si.TrackId
                LEFT JOIN [AP].[Wishes] w ON w.Id = si.AcceptedFromWishId
                WHERE si.SessionId = @SessionId
                  AND si.Status IN (N'Playing', N'Queued', N'Held')
                ORDER BY
                    CASE WHEN si.Status = N'Playing' THEN 0 ELSE 1 END,
                    si.SortOrder ASC,
                    si.Id ASC
                FOR JSON PATH, INCLUDE_NULL_VALUES
            ), N'[]');

            DECLARE @RecentArrJson NVARCHAR(MAX) = ISNULL((
                SELECT
                    si.Id, si.SessionId, si.TrackId, si.SortOrder, si.Status,
                    si.LikeCount, si.DislikeCount, si.Locked, si.AcceptedFromWishId,
                    si.StartedAt, si.PlayedAt, si.CreatedAt,
                    t.Title, t.Artist, t.Bpm, t.Genre, t.Era, t.EnergyScore,
                    t.SourceType, t.LocalFilePath, t.SpotifyTrackId, t.YouTubeVideoId, t.DurationSeconds
                FROM [AP].[SetlistItems] si
                INNER JOIN [AP].[Tracks] t ON t.Id = si.TrackId
                WHERE si.SessionId = @SessionId
                  AND si.Status IN (N'Played', N'Skipped')
                ORDER BY COALESCE(si.PlayedAt, si.UpdatedAt) DESC, si.SortOrder DESC, si.Id DESC
                FOR JSON PATH, INCLUDE_NULL_VALUES
            ), N'[]');

            DECLARE @SetlistPayload NVARCHAR(MAX) = (
                SELECT
                    @Action AS Action,
                    @EventID AS EventID,
                    @SessionId AS SessionId,
                    @StateVersion AS StateVersion,
                    @ChangedSetlistItemId AS ChangedSetlistItemId,
                    JSON_QUERY(@NowPlayingJson) AS NowPlaying,
                    JSON_QUERY(@SetlistArrJson) AS Setlist,
                    JSON_QUERY(@RecentArrJson) AS RecentlyPlayed
                FOR JSON PATH, WITHOUT_ARRAY_WRAPPER, INCLUDE_NULL_VALUES
            );

            INSERT INTO @Outbox (TargetGroup, EventName, PayloadJson) VALUES
                (@GrpDJ,       N'Ap.Setlist', @SetlistPayload),
                (@GrpAudience, N'Ap.Setlist', @SetlistPayload),
                (@GrpDisplay,  N'Ap.Setlist', @SetlistPayload);
        END

        IF @EmitWish = 1 AND @ChangedWishId IS NOT NULL
        BEGIN
            DECLARE @WishObjJson NVARCHAR(MAX) = (
                SELECT
                    w.Id, w.SessionId, w.TrackId, w.RawQuery, w.SourceType,
                    w.SpotifyTrackId, w.YouTubeVideoId, w.RequestedByUserId, w.RequestedByName,
                    w.Status, w.VoteCount, w.ResolvedSetlistItemId,
                    si.Status AS ResolvedSetlistStatus,
                    w.CreatedAt,
                    t.Title AS TrackTitle, t.Artist AS TrackArtist,
                    t.Bpm AS TrackBpm, t.Genre AS TrackGenre, t.Era AS TrackEra, t.EnergyScore AS TrackEnergyScore,
                    CAST(CASE
                        WHEN w.Status = N'Pending' THEN 1
                        WHEN w.Status = N'Accepted' AND (si.Id IS NULL OR si.Status IN (N'Queued', N'Held')) THEN 1
                        ELSE 0
                    END AS BIT) AS CanVote
                FROM [AP].[Wishes] w
                LEFT JOIN [AP].[Tracks] t ON t.Id = w.TrackId
                LEFT JOIN [AP].[SetlistItems] si ON si.Id = w.ResolvedSetlistItemId
                WHERE w.Id = @ChangedWishId
                FOR JSON PATH, WITHOUT_ARRAY_WRAPPER, INCLUDE_NULL_VALUES
            );

            DECLARE @WishPayload NVARCHAR(MAX) = (
                SELECT
                    @Action AS Action,
                    @EventID AS EventID,
                    @SessionId AS SessionId,
                    @StateVersion AS StateVersion,
                    @WishChangeType AS ChangeType,
                    JSON_QUERY(@WishObjJson) AS Wish
                FOR JSON PATH, WITHOUT_ARRAY_WRAPPER, INCLUDE_NULL_VALUES
            );

            INSERT INTO @Outbox (TargetGroup, EventName, PayloadJson) VALUES
                (@GrpDJ,       N'Ap.Wish', @WishPayload),
                (@GrpAudience, N'Ap.Wish', @WishPayload),
                (@GrpDisplay,  N'Ap.Wish', @WishPayload);
        END

        IF @EmitReaction = 1 AND @ChangedSetlistItemId IS NOT NULL
        BEGIN
            DECLARE @ReactionPayload NVARCHAR(MAX) = (
                SELECT
                    @Action AS Action,
                    @EventID AS EventID,
                    @SessionId AS SessionId,
                    @StateVersion AS StateVersion,
                    @ChangedSetlistItemId AS SetlistItemId,
                    @ReactionLikeCount AS LikeCount,
                    @ReactionDislikeCount AS DislikeCount
                FOR JSON PATH, WITHOUT_ARRAY_WRAPPER
            );

            INSERT INTO @Outbox (TargetGroup, EventName, PayloadJson) VALUES
                (@GrpDJ,       N'Ap.Reaction', @ReactionPayload),
                (@GrpAudience, N'Ap.Reaction', @ReactionPayload),
                (@GrpDisplay,  N'Ap.Reaction', @ReactionPayload);
        END

        COMMIT TRANSACTION;

        -- RS1: API response
        SELECT CAST(1 AS INT) AS ReturnValue, @ReturnDesc AS ReturnDescription, @ResultJson AS ResultJson;

        -- RS2: SignalR Service Bus Outbox
        SELECT TargetGroup, EventName, PayloadJson FROM @Outbox;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;

        IF ERROR_NUMBER() IN (2601, 2627)
        BEGIN
            SELECT CAST(-1 AS INT) AS ReturnValue,
                   N'Ütköző vagy duplikált adat — próbáld újra!' AS ReturnDescription,
                   CAST(NULL AS NVARCHAR(MAX)) AS ResultJson;
            RETURN;
        END

        SELECT CAST(-1 AS INT) AS ReturnValue,
               ERROR_MESSAGE() AS ReturnDescription,
               CAST(NULL AS NVARCHAR(MAX)) AS ResultJson;
    END CATCH
END
GO

