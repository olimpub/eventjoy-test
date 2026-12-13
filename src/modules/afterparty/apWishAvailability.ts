import { reactive, watch, type Ref } from 'vue';
import { decodeDisplayText } from 'src/utils/appVersions';
import { fetchApCatalog, fetchApCatalogPlaybackHint, fetchApTracks } from './apApi';
import { playableHttpUrl } from './apState';
import type { ApCatalogTrack, ApPoolItem, ApSetlistItem, ApSourceType, ApTrack, ApWish } from './types';

/**
 * Kívánság → lejátszható források (Local / Spotify / YouTube).
 *
 * Forrásai (elsőbbség a deck sorrendje szerint: Local → Spotify → YouTube):
 *  1. maga a kívánság (`SpotifyTrackId`, `YouTubeVideoId`),
 *  2. a `TrackId`-hoz tartozó esemény-track (`GET /ap/tracks/{eventId}`) és a vele azonos `TrackId`-jú setlist sor,
 *  3. katalógus keresés (betöltött lista / pool / `GET /ap/catalog`) → `MediaBlobUrl` (Local),
 *     majd `GET /ap/catalog/{id}/playback-hint` (YouTube cache / Local).
 */

export type ApPlayableSource = Exclude<ApSourceType, 'Text'>;

export interface ApWishSourceOption {
  source: ApPlayableSource;
  /** Katalógus azonosító (ha a forrás katalógusból jön). */
  catalogTrackId: number | null;
  /** Meglévő esemény-track, amelynek forrása megegyezik – ilyenkor nem kell új tracket létrehozni. */
  trackId: number | null;
  localFilePath: string | null;
  spotifyTrackId: string | null;
  youTubeVideoId: string | null;
}

export interface ApWishAvailability {
  loading: boolean;
  /** A keresés lefutott (akkor is, ha nem lett találat). */
  resolved: boolean;
  options: ApWishSourceOption[];
  /** Katalógusban talált szám megjelenítendő neve – az elfogadott setlist sorhoz. */
  title: string;
  artist: string;
}

const SOURCE_ORDER: ApPlayableSource[] = ['Local', 'Spotify', 'YouTube'];

function norm(value: string | null | undefined): string {
  return decodeDisplayText(String(value || ''))
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Előadó és cím kinyerése: a feloldott track mezőiből, különben a "Előadó - Cím" szabadszövegből. */
export function wishArtistTitle(wish: ApWish): { artist: string; title: string } {
  if (wish.TrackTitle) {
    return { artist: wish.TrackArtist || '', title: wish.TrackTitle };
  }
  const raw = decodeDisplayText(wish.RawQuery || '').trim();
  const parts = raw.split(/\s+[-–—]\s+|:\s+/);
  if (parts.length >= 2) {
    const [artist, ...rest] = parts;
    return { artist: artist.trim(), title: rest.join(' - ').trim() };
  }
  return { artist: '', title: raw };
}

function emptyOption(source: ApPlayableSource): ApWishSourceOption {
  return {
    source,
    catalogTrackId: null,
    trackId: null,
    localFilePath: null,
    spotifyTrackId: null,
    youTubeVideoId: null,
  };
}

class OptionBag {
  private map = new Map<ApPlayableSource, ApWishSourceOption>();

  private slot(source: ApPlayableSource) {
    let option = this.map.get(source);
    if (!option) {
      option = emptyOption(source);
      this.map.set(source, option);
    }
    return option;
  }

  addLocal(url: string | null | undefined, extra: { catalogTrackId?: number | null; trackId?: number | null } = {}) {
    const http = playableHttpUrl(url);
    if (!http) return;
    const option = this.slot('Local');
    option.localFilePath ??= http;
    option.catalogTrackId ??= extra.catalogTrackId ?? null;
    option.trackId ??= extra.trackId ?? null;
  }

  addSpotify(id: string | null | undefined, extra: { trackId?: number | null } = {}) {
    const value = String(id || '').trim();
    if (!value) return;
    const option = this.slot('Spotify');
    option.spotifyTrackId ??= value;
    option.trackId ??= extra.trackId ?? null;
  }

  addYouTube(id: string | null | undefined, extra: { catalogTrackId?: number | null; trackId?: number | null } = {}) {
    const value = String(id || '').trim();
    if (!value) return;
    const option = this.slot('YouTube');
    option.youTubeVideoId ??= value;
    option.catalogTrackId ??= extra.catalogTrackId ?? null;
    option.trackId ??= extra.trackId ?? null;
  }

  addFromRow(row: Pick<ApTrack, 'LocalFilePath' | 'SpotifyTrackId' | 'YouTubeVideoId'> & { Id: number }) {
    this.addLocal(row.LocalFilePath, { trackId: row.Id });
    this.addSpotify(row.SpotifyTrackId, { trackId: row.Id });
    this.addYouTube(row.YouTubeVideoId, { trackId: row.Id });
  }

  list(): ApWishSourceOption[] {
    return SOURCE_ORDER.map((source) => this.map.get(source)).filter(
      (option): option is ApWishSourceOption => option != null
    );
  }
}

export interface ApWishLookupContext {
  eventId: number | null;
  setlist: ApSetlistItem[];
  catalog: ApCatalogTrack[];
  poolItems: ApPoolItem[];
}

function matchCatalog(rows: ApCatalogTrack[], artist: string, title: string): ApCatalogTrack | null {
  const wantTitle = norm(title);
  if (!wantTitle) return null;
  const wantArtist = norm(artist);
  const sameTitle = rows.filter((row) => norm(row.Title) === wantTitle);
  if (!sameTitle.length) return null;
  if (!wantArtist) return sameTitle[0];
  return (
    sameTitle.find((row) => norm(row.Artist) === wantArtist) ??
    sameTitle.find((row) => norm(row.Artist).includes(wantArtist) || wantArtist.includes(norm(row.Artist))) ??
    null
  );
}

const tracksCache = new Map<string, Promise<ApTrack[]>>();

function cachedTracks(eventId: number, query: string): Promise<ApTrack[]> {
  const key = `${eventId}|${norm(query)}`;
  let hit = tracksCache.get(key);
  if (!hit) {
    hit = fetchApTracks(eventId, query, undefined, { quiet: true });
    tracksCache.set(key, hit);
  }
  return hit;
}

export function clearWishAvailabilityCache() {
  tracksCache.clear();
}

export async function resolveWishAvailability(
  wish: ApWish,
  ctx: ApWishLookupContext
): Promise<Omit<ApWishAvailability, 'loading' | 'resolved'>> {
  const bag = new OptionBag();
  const { artist, title } = wishArtistTitle(wish);
  let foundTitle = title;
  let foundArtist = artist;

  // 1) maga a kívánság
  bag.addSpotify(wish.SpotifyTrackId);
  bag.addYouTube(wish.YouTubeVideoId);

  // 2) TrackId: setlist sorok + esemény-track
  if (wish.TrackId != null) {
    for (const row of ctx.setlist) {
      if (row.TrackId !== wish.TrackId) continue;
      bag.addLocal(row.LocalFilePath, { trackId: row.TrackId });
      bag.addSpotify(row.SpotifyTrackId, { trackId: row.TrackId });
      bag.addYouTube(row.YouTubeVideoId, { trackId: row.TrackId });
    }
    if (ctx.eventId != null && (title || wish.RawQuery)) {
      const rows = await cachedTracks(ctx.eventId, title || wish.RawQuery);
      const own = rows.find((row) => row.Id === wish.TrackId);
      if (own) {
        bag.addFromRow(own);
        foundTitle = own.Title || foundTitle;
        foundArtist = own.Artist || foundArtist;
      }
    }
  }

  // 3) katalógus keresés
  let catalogRow = matchCatalog(ctx.catalog, artist, title);
  if (!catalogRow) {
    const pool = ctx.poolItems.find(
      (row) => norm(row.Title) === norm(title) && (!artist || norm(row.Artist) === norm(artist))
    );
    if (pool) catalogRow = ctx.catalog.find((row) => row.Id === pool.CatalogTrackId) ?? null;
    if (pool && !catalogRow) {
      bag.addLocal(pool.MediaBlobUrl, { catalogTrackId: pool.CatalogTrackId });
      foundTitle = pool.Title;
      foundArtist = pool.Artist;
    }
  }
  if (!catalogRow && ctx.eventId != null && title) {
    try {
      const page = await fetchApCatalog(ctx.eventId, { q: title, take: 20 });
      catalogRow = matchCatalog(page.items, artist, title);
    } catch {
      /* a katalógus hiánya nem blokkolja a többi forrást */
    }
  }
  if (catalogRow) {
    foundTitle = catalogRow.Title;
    foundArtist = catalogRow.Artist;
    bag.addLocal(catalogRow.MediaBlobUrl, { catalogTrackId: catalogRow.Id });
    const hasBlob = bag.list().some((option) => option.source === 'Local');
    const hasYouTube = bag.list().some((option) => option.source === 'YouTube');
    if (ctx.eventId != null && (!hasBlob || !hasYouTube)) {
      const hint = await fetchApCatalogPlaybackHint(catalogRow.Id, ctx.eventId, { quiet: true });
      if (hint) {
        bag.addLocal(hint.LocalFilePath ?? hint.MediaBlobUrl, { catalogTrackId: catalogRow.Id });
        bag.addYouTube(hint.YouTubeVideoId, { catalogTrackId: catalogRow.Id });
      }
    }
  }

  return { options: bag.list(), title: foundTitle, artist: foundArtist };
}

/**
 * Reaktív kívánság-elérhetőség. A listát figyeli, és kívánságonként egyszer (sorban) feloldja a forrásokat.
 */
export function useApWishAvailability(wishes: Ref<ApWish[]>, getContext: () => ApWishLookupContext) {
  const byWish = reactive<Record<number, ApWishAvailability>>({});
  const requested = new Map<number, string>();
  let running = false;
  let disposed = false;
  const queue: ApWish[] = [];

  function keyOf(wish: ApWish): string {
    return [wish.TrackId ?? '', wish.RawQuery, wish.TrackTitle ?? '', wish.SpotifyTrackId ?? '', wish.YouTubeVideoId ?? ''].join('|');
  }

  async function pump() {
    if (running) return;
    running = true;
    try {
      while (queue.length && !disposed) {
        const wish = queue.shift();
        if (!wish) break;
        try {
          const resolved = await resolveWishAvailability(wish, getContext());
          if (disposed) return;
          byWish[wish.Id] = { ...resolved, loading: false, resolved: true };
        } catch {
          if (disposed) return;
          byWish[wish.Id] = { options: [], title: '', artist: '', loading: false, resolved: true };
        }
      }
    } finally {
      running = false;
    }
  }

  function request(wish: ApWish, force = false) {
    const key = keyOf(wish);
    if (!force && requested.get(wish.Id) === key) return;
    requested.set(wish.Id, key);
    byWish[wish.Id] = {
      options: byWish[wish.Id]?.options ?? [],
      title: '',
      artist: '',
      loading: true,
      resolved: false,
    };
    queue.push(wish);
    void pump();
  }

  const stop = watch(
    wishes,
    (list) => {
      for (const wish of list) request(wish);
    },
    { immediate: true, deep: false }
  );

  function refresh() {
    clearWishAvailabilityCache();
    requested.clear();
    for (const wish of wishes.value) request(wish, true);
  }

  function dispose() {
    disposed = true;
    stop();
    queue.length = 0;
  }

  return { availability: byWish, refresh, dispose };
}
