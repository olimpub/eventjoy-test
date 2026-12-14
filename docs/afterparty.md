# EventJoy — Afterparty modul (AP, 1. fázis + Phase A katalógus és event pool)

Rövid modul-áttekintő. A teljes REST és SignalR szerződés (route-ok, akciók, enumok, fejlécek, JSON példák) a [docs/api-contracts.md](./api-contracts.md) fájlban található (`### Afterparty (AP)` és `### Afterparty — Server -> Client` fejezetek).

## Architektúra

- **SQL séma (`AP`) — 1. fázis:**
  - `AP.AfterpartySessions` — eseményenként legfeljebb egy nyitott (`Draft` | `Active` | `Paused`) szesszió + `StateVersion`.
  - `AP.Tracks` — eseményszintű (`EventId`) és globális (`EventId IS NULL`) számkatalógus (`Local` | `Spotify` | `YouTube` | `Text`); Phase A óta opcionális `CatalogTrackId BIGINT NULL` FK mezővel a törzskatalógusból felvett setlist számok visszakövethetőségéhez.
  - `AP.SetlistItems` — DJ által rendezett setlist (`Queued` | `Playing` | `Played` | `Skipped` | `Held`), szessziónként legfeljebb egy `Playing` sor, `Locked` védelem, szerveroldalon fenntartott `LikeCount`/`DislikeCount`.
  - `AP.TrackReactions` — felhasználónként/eszközönként egyetlen `Like`/`Dislike` reakció setlist elemenként.
  - `AP.Wishes` — közönségkívánságok (`Pending` | `Accepted` | `Rejected`), determinisztikus Spotify/YouTube link-kinyeréssel (1. fázisban külső Spotify/YouTube API nélkül) és helyi katalógus-kereséssel.
  - `AP.WishVotes` — +1 / visszavonás toggle szavazás (`Pending` és még le nem játszott `Accepted` kívánságokra), tranzakcionális `VoteCount` frissítéssel.
- **SQL séma (`AP`) — Phase A (Zenei törzskatalógus & Esemény track pool):**
  - `AP.CatalogEras` — korszak törzsadat (`Code` PK, `LabelHu`, `SortOrder`): `Retro`, `Seventies`, `Eighties`, `Nineties`, `TwoThousands`, `TwentyTens`, `TwentyTwenties`.
  - `AP.CatalogGenres` — műfaj törzsadat (`Code` PK, `LabelHu`, `SortOrder`): `Pop`, `Rock`, `Dance`, `HipHop`, `RnB`, `Metal`, `Alternative`, `Electronic`, `Latin`, `Folk`, `Jazz`, `Other`.
  - `AP.CatalogTracks` — globális zenei törzskatalógus (`Artist`, `Title`, `IsHungarian`, `EraCode`, `GenreCode`, `ActiveFlg`, szűrt egyedi index `(Artist, Title) WHERE ActiveFlg = 1`, kereső indexek `(EraCode, GenreCode, IsHungarian)` és `(Artist, Title)`).
  - `AP.EventTrackPool` — eseményhez válogatott DJ track pool (`EventId`, `CatalogTrackId`, `SortOrder`, `Notes`, `UNIQUE(EventId, CatalogTrackId)`).
  - `AP.Tracks.CatalogTrackId` — nullable FK (`AP.CatalogTracks.Id`) a katalógusból/poolból setlistbe vett tételek (`InSetlist` jelzés) visszakövetéséhez.
- **SQL szkriptek:**
  - Elsődleges forrás: `C:\Dev\VsCode\EventJoy.Api\SQL\Tables\AP.*.sql` és `SQL\Procedures\AP.*.sql`
  - 1. fázis idempotens tükörfájl: [scripts/ap-afterparty-phase1.sql](../scripts/ap-afterparty-phase1.sql)
  - Phase A idempotens tükörfájl (`eventjoy-apptest` adatbázisra futtatható): [scripts/ap-afterparty-catalog-phase-a.sql](../scripts/ap-afterparty-catalog-phase-a.sql)
  - Phase B1 (Sysadmin Zenetár) idempotens tükörfájl: [scripts/ap-afterparty-sysadmin-catalog-b1.sql](../scripts/ap-afterparty-sysadmin-catalog-b1.sql)
- **C# Azure Functions (`EventJoy.Api`):**
  - `AfterpartyEndpoints.cs`:
    - 1. fázis: `GET /api/ap/event/{eventId}`, `GET /api/ap/tracks/{eventId}`, `POST /api/ap/session/change`
    - Phase A: `GET /api/ap/catalog`, `GET /api/ap/catalog/lookups`, `GET /api/ap/event/{eventId}/pool`, valamint új `AP.spChangeAfterparty` DJ akciók (`Ap.AddCatalogToPool`, `Ap.RemoveFromPool`, `Ap.ReorderPool`, `Ap.AddPoolToSetlist`, `Ap.AddCatalogToSetlist`; **a DJ-szintű `Ap.ImportCatalog` Phase B1 óta elavult**, helyette a sysadmin import használandó)
  - `SysadminAfterpartyCatalogEndpoints.cs` (Phase B1 — sysadmin-only globális Zenetár): `GET /api/sysadmin/ap/catalog`, `GET /api/sysadmin/ap/catalog/lookups`, `POST /api/sysadmin/ap/catalog/import` (`[AP].[spImportCatalog]`)
  - `AfterpartyMediaEndpoints.cs` (`GET /api/ap/tracks/upload-url` — Azure Blob SAS PUT feltöltés az `ap-media` konténerbe, max 20 MB MP3/WAV, új DB tábla nélkül: `GET upload-url` → `PUT SasUrl` → `Ap.CreateTrack` `LocalFilePath = BlobUrl`)
  - `AfterpartyLinkParser.cs` (Spotify track + YouTube / YouTube Music link-elemző)
  - `SignalREndpoints.cs` (`dj` / `DJ` szerep kiegészítés az `event_{id}_gamemaster` csoporthoz)
- **Helyi hangfájl URL keményítés:** `AP.spChangeAfterparty` (`Ap.CreateTrack`, inline `Ap.AddTrackToSetlist`, `Ap.AcceptWish`) `SourceType = 'Local'` és kitöltött `LocalFilePath` esetén kizárólag a konfigurált EventJoy tárhely (`AzureWebJobsStorage` vagy `ApMediaBlobHost`) `/ap-media/{EventID}/` SAS-mentes blob URL-jét engedélyezi; böngészős feltöltéshez és lejátszáshoz `ap-media` `PublicAccessType.Blob` ACL + Storage CORS szükséges.
- **Phase A SignalR szabály:** a track pool változásai (`Ap.AddCatalogToPool`, `Ap.RemoveFromPool`, `Ap.ReorderPool`) Phase A-ban **DJ GET-only frissítéssel** működnek (`GET /api/ap/event/{eventId}/pool`), külön `Ap.Pool` SignalR esemény nem megy ki. A poolból vagy katalógusból setlistbe felvett számok (`Ap.AddPoolToSetlist`, `Ap.AddCatalogToSetlist`) a szokásos `Ap.Setlist` SignalR eseményt küldik ki minden csoportba.

## Phase A — Katalógus import példa (2 sor)

`POST /api/ap/session/change` (`Authorization: Bearer <dj-jwt>`):

```json
{
  "EventID": 40,
  "Action": "Ap.ImportCatalog",
  "Payload": {
    "Mode": "upsert",
    "Rows": [
      {
        "Artist": "Neoton Família",
        "Title": "Santa Maria",
        "IsHungarian": "igen",
        "Era": "80-as évek",
        "Genre": "Pop"
      },
      {
        "Artist": "Queen",
        "Title": "Don't Stop Me Now",
        "IsHungarian": false,
        "Era": "70-es",
        "Genre": "Rock"
      }
    ]
  }
}
```

## Jogosultságok és SignalR csoportok

| Szerep | REST auth | SignalR csoport (`POST /api/signalr/join`) |
|---|---|---|
| DJ / Szervező / Játékmester | `Authorization: Bearer <jwt>` | `event_{EventID}_gamemaster` |
| Közönség (bejelentkezett / `device-join`) | `Authorization: Bearer <jwt>` (+ opcionális `X-Device-Key`) | `event_{EventID}_participant` |
| Kivetítő (Display, csak olvasás) | `X-Pta-Display-Token: <token>` | `event_{EventID}_display` |
| Katalógus törzsadat (`GET /api/ap/catalog/lookups`) | Nyílt olvasás (token nélkül is hívható) | — |
