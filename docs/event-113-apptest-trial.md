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
2. On the **Setlist** tab press **Hozzáadás** → **Esemény pool**.  
   Confirm seeded pool rows appear (if empty, use the **Katalógus** tab → **Poolba** on a track that has a blob in catalog.)
3. On a pool row, tap **Setlistre** (add to setlist).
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

## DJ mixer console + Spotify connect

The DJ desk uses `ApMixerConsole` (master VU, Deck A/B, crossfader, transport, Spotify panel, YouTube preview).
Playback priority: **blob Local → Spotify track → YouTube → blocked Text**.

1. Prerequisite (backend deployed on `apitest`): `GET /api/ap/spotify/config?eventId=113` returns the Spotify `ClientId`;
   the Redirect URI `https://apptest.eventjoy.hu/spotify-callback` is registered in the Spotify dashboard.
2. Spotify **Premium** account required (Web Playback SDK). Use desktop Chrome/Edge/Firefox.
3. Mixer → **Spotify Connect → Csatlakozás** → approve on Spotify → returns via `/spotify-callback`
   (PKCE; `POST /api/ap/spotify/token` exchanges the code) back to the desk. The token lives in `sessionStorage` (about 1 h; reconnect when it expires).
4. Add a setlist item with a Spotify link (**Új szám → Spotify**) and press Play; the player registers as device “EventJoy Afterparty”.
5. Not connected → the deck shows a connect hint (no more “későbbi fázis”). Player/account errors show the Premium note.
6. YouTube items play in the mixer’s YouTube preview frame (next-track prefetch unchanged).

## DJ desk redesign (layout, progress, wishes)

Layout: ≥ 900px (tablet landscape / desktop) → mixer on the left (≥ 50%), tabs on the right; mobile portrait → mixer on top, tabs below.
There is no Könyvtár tab any more: catalog/pool/new-track/upload live in the **Hozzáadás** dialog (Setlist tab header).

Manual checks (apptest, event 113):

1. **Progress/seek:** play a Local (blob) track → each deck (A and B) has its own `elapsed / total` bar (see “Dual-deck crossfade” below).
   Local decks are seekable; YouTube / Spotify show time but the bar is not seekable (hint: “Tekerés csak helyi hangnál”).
2. **Crossfader:** real audio crossfade between the two decks (see “Dual-deck crossfade” below).
3. **Setlist tab:** rows read `Előadó: Cím`, **Fel/Le** reorder (locked rows stay put), Törlés, source badge `Local | YT Music | Spotify`,
   read-only 👍/👎 counters, playing row highlighted.
4. **Kívánságok tab:** each wish shows its available sources (looked up via `TrackId` → `GET /ap/tracks/{eventId}`, setlist rows with the same
   `TrackId`, then the catalog + `playback-hint`). **Setlistre** opens a source picker (only available sources) and then
   `Ap.CreateTrack` (explicit `SourceType`, skipped when a matching event track exists) + `Ap.AcceptWish` with `TrackId` — one step, no separate Accept/Add.
   Votes are read-only (👍 + `VoteCount`); **Elutasít** = `Ap.RejectWish`.

## Dual-deck crossfade (real audio blend, two progress bars)

`apDeck.ts` now runs two independent decks (A/B). Local: `Tone.Player → deck trim → deck crossfade gain → master`
(constant-power curve); YouTube: one iframe player per deck (volume = master × trim × crossfade weight);
Spotify: single SDK player, best effort (see below). The crossfader (`mixState.crossfader`, 0 = A, 1 = B) is owned by `apDeck`
and the UI is bound to it both ways – manual drags blend both playing decks audibly and cancel an automatic fade.

Manual checks (apptest, event 113, two Local tracks):

1. Play track 1 (lands on deck A), press **Következő** / play another row / ▶ on deck B → the incoming deck starts at fader weight 0
   and the crossfader ramps over the session `CrossfadeSeconds` (`store.crossfadeSeconds`, e.g. 5–6 s) — both tracks are audible during the fade;
   the outgoing deck is released at the end. The fader no longer jumps.
2. **CUE** on the free deck loads the next queued track silently (state `CUED`; the bar shows `0:00 / total`, local seek sets the cue point).
   Deck ▶ (or the setlist advancing to that track) then starts it with the crossfade.
3. **Auto-advance:** with an Active session and a queued next track, the crossfade starts `CrossfadeSeconds` before the playing track ends
   (`onTrackEnded` → `Ap.MarkPlayed` + auto-advance), so the two tracks overlap at the tail. Without a next track the old behaviour applies (advance at the natural end).
4. **Two progress bars:** one per deck inside each deck panel; double-click on the crossfader snaps it to the audible deck.
5. VU per deck: real meter for Local, simulated for YouTube/Spotify. The setlist still has exactly one “now playing” row (the incoming track),
   mapped to the audibly active deck once the crossfade completes.

Spotify limits: there is one Web Playback SDK player. Spotify ↔ Local/YouTube crossfades overlap normally (the SDK volume follows the crossfader);
Spotify → Spotify cannot overlap, so the outgoing track fades out (½ crossfade), the track is swapped and the incoming one fades in (½ crossfade).

## Quick checks if playback fails

- Spotify: `Csatlakozás` does nothing → config endpoint not deployed / no `ClientId` (see Network: `/ap/spotify/config`). `INVALID_CLIENT: Invalid redirect URI` → add the exact `/spotify-callback` URL in the Spotify dashboard.

- Setlist item for DJ role should carry `LocalFilePath` = catalog blob URL (from SignalR `Ap.Setlist` or GET snapshot).
- CORS on `eventjoyappteststorage` must allow `apptest.eventjoy.hu` for audio fetch.
- Track without `MediaBlobUrl` may resolve via `GET /ap/catalog/{id}/playback-hint` (YouTube or Text fallback).