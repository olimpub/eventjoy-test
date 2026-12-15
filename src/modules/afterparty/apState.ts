import { decodeDisplayText } from 'src/utils/appVersions';
import type {
  ApCallerRole,
  ApCatalogTrack,
  ApPoolItem,
  ApReactionValue,
  ApSession,
  ApSessionStatus,
  ApSetlistItem,
  ApSetlistStatus,
  ApSourceType,
  ApWish,
  ApWishChangeType,
  ApWishOrigin,
  ApWishStatus,
  ApWishVoteValue,
} from './types';

const SESSION_STATUS = new Set<ApSessionStatus>(['Draft', 'Active', 'Paused', 'Ended']);
const SOURCE = new Set<ApSourceType>(['Local', 'Spotify', 'YouTube', 'Text']);
const ITEM_STATUS = new Set<ApSetlistStatus>(['Queued', 'Playing', 'Played', 'Skipped', 'Held']);
const WISH_STATUS = new Set<ApWishStatus>(['Pending', 'Accepted', 'Rejected']);
const REACTION = new Set<ApReactionValue>(['Like', 'Dislike']);

export function asRecord(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return value as Record<string, unknown>;
}

export function hasOwn(rec: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(rec, key);
}

function num(value: unknown, fallback = 0): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function numOrNull(value: unknown): number | null {
  if (value == null || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function text(value: unknown): string {
  return value == null ? '' : decodeDisplayText(String(value));
}

function textOrNull(value: unknown): string | null {
  if (value == null) return null;
  const s = decodeDisplayText(String(value)).trim();
  return s ? s : null;
}

export function asSessionStatus(value: unknown): ApSessionStatus {
  const s = String(value || '');
  return SESSION_STATUS.has(s as ApSessionStatus) ? (s as ApSessionStatus) : 'Draft';
}

export function asSourceType(value: unknown): ApSourceType {
  const s = String(value || '');
  return SOURCE.has(s as ApSourceType) ? (s as ApSourceType) : 'Text';
}

export function asItemStatus(value: unknown): ApSetlistStatus {
  const s = String(value || '');
  return ITEM_STATUS.has(s as ApSetlistStatus) ? (s as ApSetlistStatus) : 'Queued';
}

export function asWishStatus(value: unknown): ApWishStatus {
  const s = String(value || '');
  return WISH_STATUS.has(s as ApWishStatus) ? (s as ApWishStatus) : 'Pending';
}

export function asCallerRole(value: unknown): ApCallerRole | null {
  const s = String(value || '');
  if (s === 'dj' || s === 'audience' || s === 'display') return s;
  return null;
}

export function asWishOrigin(value: unknown): ApWishOrigin | null {
  const s = String(value || '');
  return s === 'Catalog' || s === 'Deezer' || s === 'Manual' ? s : null;
}

export function asWishChange(value: unknown): ApWishChangeType | null {
  const s = String(value || '');
  if (s === 'Created' || s === 'Voted' || s === 'Accepted' || s === 'Rejected') return s;
  return null;
}

export function readSession(raw: unknown): ApSession | null {
  const rec = asRecord(raw);
  const id = numOrNull(rec.Id);
  if (id == null) return null;
  return {
    Id: id,
    EventId: num(rec.EventId),
    Status: asSessionStatus(rec.Status),
    AllowReactions: rec.AllowReactions !== false,
    AllowWishes: rec.AllowWishes !== false,
    AllowWishVotes: rec.AllowWishVotes !== false,
    MaxWishesPerUser: num(rec.MaxWishesPerUser, 3),
    CrossfadeSeconds: num(rec.CrossfadeSeconds, 6),
    StateVersion: num(rec.StateVersion),
    CreatedAt: text(rec.CreatedAt),
    StartedAt: textOrNull(rec.StartedAt),
    EndedAt: textOrNull(rec.EndedAt),
    UpdatedAt: textOrNull(rec.UpdatedAt),
  };
}

export function readReaction(value: unknown): ApReactionValue | null {
  const s = value == null ? '' : String(value);
  return REACTION.has(s as ApReactionValue) ? (s as ApReactionValue) : null;
}

export interface ReactionMaps {
  reactionByItem: Record<number, ApReactionValue | null>;
  wishVoteByItem: Record<number, boolean>;
  pathByItem: Record<number, string>;
}

export function readSetlistItem(
  raw: unknown,
  maps: ReactionMaps | null,
  role: ApCallerRole | null
): ApSetlistItem | null {
  const rec = asRecord(raw);
  const track = asRecord(rec.Track);
  const id = numOrNull(rec.Id);
  if (id == null) return null;
  const hasReaction = hasOwn(rec, 'MyReaction');
  const hasWishVote = hasOwn(rec, 'MyWishVote');
  const hasPath = hasOwn(rec, 'LocalFilePath');
  let myReaction = hasReaction ? readReaction(rec.MyReaction) : (maps?.reactionByItem[id] ?? null);
  let myWishVote = hasWishVote ? Boolean(rec.MyWishVote) : Boolean(maps?.wishVoteByItem[id]);
  if (role === 'display') {
    myReaction = null;
    myWishVote = false;
  }
  let localFilePath = hasPath ? textOrNull(rec.LocalFilePath) : null;
  if (!localFilePath && hasOwn(track, 'LocalFilePath')) {
    localFilePath = textOrNull(track.LocalFilePath);
  }
  if (!localFilePath && role === 'dj' && hasOwn(rec, 'MediaBlobUrl')) {
    localFilePath = textOrNull(rec.MediaBlobUrl);
  }
  if (!localFilePath && role === 'dj' && hasOwn(track, 'MediaBlobUrl')) {
    localFilePath = textOrNull(track.MediaBlobUrl);
  }
  if (!hasPath && role === 'dj' && maps?.pathByItem[id]) {
    localFilePath = maps.pathByItem[id] ?? localFilePath;
  }
  if (role !== 'dj') localFilePath = null;
  const sourceType = hasOwn(rec, 'SourceType') ? rec.SourceType : track.SourceType;
  const youTubeVideoId = hasOwn(rec, 'YouTubeVideoId') ? rec.YouTubeVideoId : track.YouTubeVideoId;
  const spotifyTrackId = hasOwn(rec, 'SpotifyTrackId') ? rec.SpotifyTrackId : track.SpotifyTrackId;
  return {
    Id: id,
    SessionId: numOrNull(rec.SessionId),
    TrackId: numOrNull(rec.TrackId) ?? numOrNull(track.Id),
    SortOrder: num(rec.SortOrder),
    Status: asItemStatus(rec.Status),
    LikeCount: num(rec.LikeCount),
    DislikeCount: num(rec.DislikeCount),
    Locked: Boolean(rec.Locked),
    AcceptedFromWishId: numOrNull(rec.AcceptedFromWishId),
    StartedAt: textOrNull(rec.StartedAt),
    PlayedAt: textOrNull(rec.PlayedAt),
    CreatedAt: textOrNull(rec.CreatedAt),
    Title: text(rec.Title) || text(track.Title) || 'Névtelen szám',
    Artist: text(rec.Artist) || text(track.Artist),
    Bpm: numOrNull(hasOwn(rec, 'Bpm') ? rec.Bpm : track.Bpm),
    Genre: textOrNull(hasOwn(rec, 'Genre') ? rec.Genre : track.Genre),
    Era: textOrNull(hasOwn(rec, 'Era') ? rec.Era : track.Era),
    EnergyScore: numOrNull(hasOwn(rec, 'EnergyScore') ? rec.EnergyScore : track.EnergyScore),
    SourceType: asSourceType(sourceType),
    LocalFilePath: localFilePath,
    SpotifyTrackId: textOrNull(spotifyTrackId),
    YouTubeVideoId: textOrNull(youTubeVideoId),
    AudioSearchQuery: role === 'dj' ? textOrNull(hasOwn(rec, 'AudioSearchQuery') ? rec.AudioSearchQuery : track.AudioSearchQuery) : null,
    DurationSeconds: numOrNull(rec.DurationSeconds),
    WishVoteCount: numOrNull(rec.WishVoteCount),
    MyReaction: myReaction,
    MyWishVote: myWishVote,
  };
}

/** Kívánság szavazat: "Like" | "Dislike" | null. A régi boolean (true = Like) is elfogadott. */
export function readWishVote(value: unknown): ApWishVoteValue | null {
  if (value === true) return 'Like';
  const s = value == null ? '' : String(value);
  if (s === 'Like' || s === 'Dislike') return s;
  return null;
}

export function readWish(
  raw: unknown,
  voteByWish: Record<number, ApWishVoteValue | null>,
  role: ApCallerRole | null
): ApWish | null {
  const rec = asRecord(raw);
  const id = numOrNull(rec.Id);
  if (id == null) return null;
  const hasVote = hasOwn(rec, 'MyVote');
  let myVote = hasVote ? readWishVote(rec.MyVote) : (voteByWish[id] ?? null);
  if (role === 'display') myVote = null;
  const likeCount = num(rec.LikeCount);
  const dislikeCount = num(rec.DislikeCount);
  const score = hasOwn(rec, 'Score') ? num(rec.Score) : hasOwn(rec, 'VoteCount') ? num(rec.VoteCount) : likeCount - dislikeCount;
  return {
    Id: id,
    SessionId: numOrNull(rec.SessionId),
    TrackId: numOrNull(rec.TrackId),
    CatalogTrackId: numOrNull(rec.CatalogTrackId),
    RawQuery: text(rec.RawQuery),
    SourceType: asSourceType(rec.SourceType),
    SpotifyTrackId: textOrNull(rec.SpotifyTrackId),
    YouTubeVideoId: textOrNull(rec.YouTubeVideoId),
    ExternalId: textOrNull(rec.ExternalId),
    Source: asWishOrigin(hasOwn(rec, 'Source') ? rec.Source : rec.SourceType),
    RequestedByUserId: numOrNull(rec.RequestedByUserId),
    RequestedByName: text(rec.RequestedByName),
    Status: asWishStatus(rec.Status),
    LikeCount: likeCount,
    DislikeCount: dislikeCount,
    Score: score,
    VoteCount: score,
    ResolvedSetlistItemId: numOrNull(rec.ResolvedSetlistItemId),
    ResolvedSetlistStatus: textOrNull(rec.ResolvedSetlistStatus),
    CreatedAt: text(rec.CreatedAt),
    TrackTitle: textOrNull(rec.TrackTitle),
    TrackArtist: textOrNull(rec.TrackArtist),
    MyVote: myVote,
    CanVote: rec.CanVote !== false && (rec.Status == null || rec.Status === 'Pending' || rec.Status === 'Accepted'),
  };
}

/** Score DESC, CreatedAt ASC, Id ASC (mint a szerver). */
export function sortWishes(list: ApWish[]): ApWish[] {
  return list.slice().sort((a, b) => {
    if (b.Score !== a.Score) return b.Score - a.Score;
    const byDate = a.CreatedAt.localeCompare(b.CreatedAt);
    if (byDate !== 0) return byDate;
    return a.Id - b.Id;
  });
}

export function wishLabel(wish: ApWish): string {
  if (wish.TrackTitle) return wish.TrackTitle;
  const raw = wish.RawQuery.trim();
  if (/^https?:\/\//i.test(raw)) return 'Link alapú kérés';
  return raw || 'Kívánság';
}

export function upsertWish(list: ApWish[], wish: ApWish): ApWish[] {
  const next = list.filter((row) => row.Id !== wish.Id);
  next.push(wish);
  return sortWishes(next);
}

export function pendingFrom(wishes: ApWish[]): ApWish[] {
  return sortWishes(wishes.filter((row) => row.Status === 'Pending'));
}

/** Locked rows keep their index. Movable rows fill the remaining slots. */
export function reorderSkippingLocked(items: ApSetlistItem[], fromId: number, toId: number): number[] | null {
  if (fromId === toId) return null;
  const from = items.find((row) => row.Id === fromId);
  const to = items.find((row) => row.Id === toId);
  if (!from || !to || from.Locked || to.Locked) return null;
  const movable = items.filter((row) => !row.Locked);
  const fromIndex = movable.findIndex((row) => row.Id === fromId);
  const toIndex = movable.findIndex((row) => row.Id === toId);
  if (fromIndex < 0 || toIndex < 0) return null;
  const nextMovable = movable.slice();
  const [moved] = nextMovable.splice(fromIndex, 1);
  nextMovable.splice(toIndex, 0, moved);
  const ordered: number[] = [];
  let cursor = 0;
  for (const row of items) {
    if (row.Locked) ordered.push(row.Id);
    else ordered.push(nextMovable[cursor++].Id);
  }
  const unchanged = ordered.every((id, index) => id === items[index]?.Id);
  return unchanged ? null : ordered;
}

/** Setlist sor mozgatható-e (Fel/Le): nem zárolt és még nem lejátszott/átugrott. */
export function isMovableRow(item: ApSetlistItem): boolean {
  return !item.Locked && item.Status !== 'Played' && item.Status !== 'Skipped';
}

/** A fölötte (-1) / alatta (+1) lévő, legközelebbi mozgatható sor azonosítója. Zárolt sorokat átugorja. */
export function neighborMovableId(items: ApSetlistItem[], id: number, direction: -1 | 1): number | null {
  const index = items.findIndex((row) => row.Id === id);
  if (index < 0 || !isMovableRow(items[index])) return null;
  for (let i = index + direction; i >= 0 && i < items.length; i += direction) {
    if (isMovableRow(items[i])) return items[i].Id;
  }
  return null;
}

/** Első / utolsó mozgatható sor (lejátszott/átugrott és zárolt kihagyva). */
export function edgeMovableId(items: ApSetlistItem[], edge: 'start' | 'end'): number | null {
  if (edge === 'start') {
    const row = items.find((r) => isMovableRow(r));
    return row?.Id ?? null;
  }
  for (let i = items.length - 1; i >= 0; i--) {
    if (isMovableRow(items[i])) return items[i].Id;
  }
  return null;
}

/** A sort a várakozó/mozgatható sorok első vagy utolsó helyére viszi (zárolt sorok fixek). */
export function reorderToEdge(
  items: ApSetlistItem[],
  fromId: number,
  edge: 'start' | 'end',
): number[] | null {
  const from = items.find((row) => row.Id === fromId);
  if (!from || !isMovableRow(from)) return null;
  const toId = edgeMovableId(items, edge);
  if (toId == null || toId === fromId) return null;
  return reorderSkippingLocked(items, fromId, toId);
}

export function patchItemCounts(
  item: ApSetlistItem | null,
  setlistItemId: number,
  likeCount: number,
  dislikeCount: number
): ApSetlistItem | null {
  if (!item || item.Id !== setlistItemId) return item;
  return { ...item, LikeCount: likeCount, DislikeCount: dislikeCount };
}

export function mapWithCounts(
  items: ApSetlistItem[],
  setlistItemId: number,
  likeCount: number,
  dislikeCount: number
): ApSetlistItem[] {
  return items.map((item) => patchItemCounts(item, setlistItemId, likeCount, dislikeCount) || item);
}

export function playableHttpUrl(path: string | null | undefined): string | null {
  const value = String(path || '').trim();
  if (/^https?:\/\//i.test(value)) return value;
  return null;
}

/**
 * Letöltésre váró tétel: YouTube forrású, várakozó (Queued / Held), és még nincs lejátszható (http/https) hangja.
 * A lokális audio worker a hangot közvetlenül a DB-be írja (SourceType -> Local, LocalFilePath), SignalR nélkül –
 * ezért a DJ pult ilyenkor csendesen újratölt (lásd DjDeskPage). Egyezik a deck `resolveSource` / pill logikájával.
 */
export function isAwaitingAudio(item: {
  Status: string;
  SourceType: string;
  LocalFilePath: string | null;
  YouTubeVideoId?: string | null;
  AudioSearchQuery?: string | null;
}): boolean {
  // Szöveges (AudioSearchQuery-s) tétel YouTubeVideoId nélkül is várakozó: a worker `ytsearch1:`-gyel tölti le.
  // A feltétel szándékosan nem függ a YouTubeVideoId-tól.
  return (item.Status === 'Queued' || item.Status === 'Held') && isAwaitingAudioSource(item);
}

/** Mint `isAwaitingAudio`, de a státusztól függetlenül (a most szóló / Playing sorra is): YouTube forrás, nincs http hang. */
export function isAwaitingAudioSource(item: {
  SourceType: string;
  LocalFilePath: string | null;
}): boolean {
  return item.SourceType === 'YouTube' && !playableHttpUrl(item.LocalFilePath);
}

/** Setlist sor hangállapot-jelvénye: Kész / Előtöltve / Letöltésre vár / Nincs hang / Hiba. */
export type ApAudioBadge = 'ready' | 'prefetched' | 'awaiting' | 'none' | 'error';

export const AP_AUDIO_BADGE_LABEL: Record<ApAudioBadge, string> = {
  ready: 'Kész',
  prefetched: 'Előtöltve',
  awaiting: 'Letöltésre vár',
  none: 'Nincs hang',
  error: 'Hiba',
};

/**
 * Tiszta segédfüggvény a jelvényhez. `deck`: az a deck-slot, amelyik erre a tételre van betöltve / hibázott
 * (nincs ilyen: null). `cached`: a kódolt MP3 a gyorsítótárban van. Lejátszott / átugrott soron nincs jelvény.
 */
export function itemAudioBadge(
  item: {
    Status: string;
    SourceType: string;
    LocalFilePath: string | null;
    SpotifyTrackId?: string | null;
  },
  deck: { phase: string; kind: string | null } | null,
  cached: boolean
): ApAudioBadge | null {
  if (item.Status !== 'Queued' && item.Status !== 'Held' && item.Status !== 'Playing') return null;
  const url = playableHttpUrl(item.LocalFilePath);
  if (deck?.phase === 'error') return 'error';
  if (url) {
    if (cached) return 'prefetched';
    if (deck && (deck.phase === 'cued' || deck.phase === 'playing' || deck.phase === 'paused')) return 'prefetched';
    return 'ready';
  }
  if (isAwaitingAudioSource(item)) return 'awaiting';
  // Spotify tétel Spotify-forrással (nincs helyi hang) nem „hiányzó hang”: nincs jelvény.
  if (String(item.SpotifyTrackId || '').trim() && deck?.kind !== 'text' && deck?.kind !== 'missing') return null;
  return 'none';
}

/** Szöveges kívánság: nincs YouTube / Spotify azonosító és nincs hozzárendelt esemény-track. */
export function isTextWish(wish: ApWish): boolean {
  return !wish.YouTubeVideoId && !wish.SpotifyTrackId && wish.TrackId == null;
}

/** AudioSearchQuery-s YouTube tétel lejátszható hang nélkül: a deck nem játssza YouTube-ról, a worker tölti le. */
export function isWorkerDownloadItem(item: {
  SourceType: string;
  LocalFilePath: string | null;
  AudioSearchQuery?: string | null;
}): boolean {
  return (
    item.SourceType === 'YouTube' &&
    !!String(item.AudioSearchQuery || '').trim() &&
    !playableHttpUrl(item.LocalFilePath)
  );
}

export type ApSetlistPlaybackPatch = {
  itemId: number;
  localFilePath: string | null;
  sourceType: ApSourceType | null;
  youTubeVideoId: string | null;
};

export function readSetlistPlaybackPatch(payload: Record<string, unknown>): ApSetlistPlaybackPatch | null {
  const itemId = numOrNull(payload.SetlistItemId);
  if (itemId == null) return null;
  const local = textOrNull(payload.LocalFilePath);
  const blob = textOrNull(payload.MediaBlobUrl);
  const localFilePath = playableHttpUrl(local) ?? playableHttpUrl(blob);
  const sourceType = hasOwn(payload, 'SourceType') ? asSourceType(payload.SourceType) : null;
  const youTubeVideoId = hasOwn(payload, 'YouTubeVideoId') ? textOrNull(payload.YouTubeVideoId) : null;
  if (!localFilePath && !sourceType && !youTubeVideoId) return null;
  return { itemId, localFilePath, sourceType, youTubeVideoId };
}

export function patchSetlistItemPlayback(
  item: ApSetlistItem | null,
  patch: ApSetlistPlaybackPatch
): ApSetlistItem | null {
  if (!item || item.Id !== patch.itemId) return item;
  const next: ApSetlistItem = { ...item };
  if (patch.localFilePath) {
    next.LocalFilePath = patch.localFilePath;
    next.SourceType = 'Local';
  } else if (patch.sourceType) {
    next.SourceType = patch.sourceType;
  }
  if (patch.youTubeVideoId) next.YouTubeVideoId = patch.youTubeVideoId;
  return next;
}

function normTrackKey(artist: string, title: string): string {
  return `${artist.trim().toLowerCase()}|${title.trim().toLowerCase()}`;
}

export function enrichSetlistItemForPlay(
  item: ApSetlistItem,
  ctx: {
    pathByItem: Record<number, string>;
    catalog: ApCatalogTrack[];
    poolItems: ApPoolItem[];
  }
): ApSetlistItem {
  let localFilePath = item.LocalFilePath;
  let sourceType = item.SourceType;
  if (!playableHttpUrl(localFilePath) && ctx.pathByItem[item.Id]) {
    localFilePath = ctx.pathByItem[item.Id];
  }
  if (!playableHttpUrl(localFilePath)) {
    const key = normTrackKey(item.Artist, item.Title);
    const titleKey = item.Title.trim().toLowerCase();
    const poolRow =
      ctx.poolItems.find((row) => normTrackKey(row.Artist, row.Title) === key) ??
      ctx.poolItems.find((row) => row.Title.trim().toLowerCase() === titleKey);
    const catalogRow =
      ctx.catalog.find((row) => normTrackKey(row.Artist, row.Title) === key) ??
      (poolRow
        ? ctx.catalog.find((row) => row.Id === poolRow.CatalogTrackId) ?? null
        : null);
    const blob =
      poolRow?.MediaBlobUrl?.trim() ||
      catalogRow?.MediaBlobUrl?.trim() ||
      null;
    if (blob && playableHttpUrl(blob)) {
      localFilePath = blob;
      sourceType = 'Local';
    }
  }
  if (
    localFilePath === item.LocalFilePath &&
    sourceType === item.SourceType
  ) {
    return item;
  }
  return { ...item, LocalFilePath: localFilePath, SourceType: sourceType };
}

export function mergePingBody(raw: unknown): Record<string, unknown> {
  let data: unknown = raw;
  if (typeof data === 'string') {
    try {
      data = JSON.parse(data);
    } catch {
      return {};
    }
  }
  const rec = asRecord(data);
  const nested = asRecord(rec.Payload ?? rec.payload);
  if (!Object.keys(nested).length) return rec;
  return { ...rec, ...nested };
}

export function versionJump(previous: number, next: number): boolean {
  if (!previous || !next) return false;
  return next > previous + 1;
}
