# Event 113 — Afterparty apptest trial (blob MP3)

## Environments

| | URL |
|---|-----|
| **App (test branch deploy)** | https://apptest.eventjoy.hu/event/113/afterparty |
| **Floor (audience)** | https://apptest.eventjoy.hu/event/113/afterparty/floor |
| **Display** | https://apptest.eventjoy.hu/event/113/afterparty/display |
| **API** | https://apitest.eventjoy.hu/api |
| **Blob storage (catalog MP3)** | `https://eventjoyappteststorage.blob.core.windows.net/ap-media/catalog/{catalogTrackId}.mp3` |

## Prerequisites

1. Backend (`apitest`) deployed with Afterparty + catalog `MediaBlobUrl` for event **113** pool tracks.
2. Log in on apptest as a user with **gamemaster / DJ** access to event 113 (organizer also works for the desk).
3. Use a desktop browser with audio allowed (Tone.js deck on the DJ desk).

## Trial steps

1. Open **Afterparty pult**: https://apptest.eventjoy.hu/event/113/afterparty  
   (or Event detail → **Afterparty pult**.)
2. In the library, open the **Esemény pool** tab.  
   Confirm seeded pool rows appear (if empty, use **Könyvtár** → **Poolba** on a track that has a blob in catalog.)
3. On a pool row, tap **Setlistbe** (add to setlist).
4. Select the queued item and **Lejátszás** / follow deck so `nowPlaying` starts.
5. Open DevTools → **Network**. Filter by `eventjoyappteststorage` or `.mp3`.

### Expected network

- After add-to-setlist / play, the deck should request the blob URL, for example:  
  `https://eventjoyappteststorage.blob.core.windows.net/ap-media/catalog/1.mp3`  
  (HEAD and/or GET/Range for prefetch; Tone.js GET for playback.)
- API calls stay on `https://apitest.eventjoy.hu/api` (e.g. `GET /ap/event/113`, `POST` changes, `GET /ap/event/113/pool`).

## Sysadmin zenetár (optional)

- https://apptest.eventjoy.hu/admin/data/zenetar — browse/import global catalog (sysadmin JWT).

## E2E checklist (apptest → prod)

1. **DJ blob play:** new pool row → Setlistbe → Play → `catalog/{id}.mp3` on `eventjoyappteststorage`.
2. **Session Active:** status gombok → közönség floor reakció/kívánság.
3. **Display:** `/afterparty/display` — címek, nincs hang.
4. **Prod:** `main` SWA deploy után ugyanaz `app.eventjoy.hu/event/113/…` (pool az éles DB-ben külön; `scripts/seed-event-113-pool.sql` on `eventjoy-test`).

## Quick checks if playback fails

- Setlist item for DJ role should carry `LocalFilePath` = catalog blob URL (from SignalR `Ap.Setlist` or GET snapshot).
- CORS on `eventjoyappteststorage` must allow `apptest.eventjoy.hu` for audio fetch.
- Track without `MediaBlobUrl` may resolve via `GET /ap/catalog/{id}/playback-hint` (YouTube or Text fallback).