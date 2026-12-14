export type ApSessionStatus = 'Draft' | 'Active' | 'Paused' | 'Ended';
export type ApSourceType = 'Local' | 'Spotify' | 'YouTube' | 'Text';
export type ApSetlistStatus = 'Queued' | 'Playing' | 'Played' | 'Skipped' | 'Held';
export type ApReactionValue = 'Like' | 'Dislike';
export type ApWishStatus = 'Pending' | 'Accepted' | 'Rejected';
export type ApCallerRole = 'dj' | 'audience' | 'display';
export type ApWishChangeType = 'Created' | 'Voted' | 'Accepted' | 'Rejected';
/** Kívánság szavazat: Like | Dislike | null (nincs / visszavonva). */
export type ApWishVoteValue = 'Like' | 'Dislike';
/** Katalógus / YouTube találat: hol szerepel már a szám. */
export type ApAlreadyOn = 'Setlist' | 'Wishlist' | null;
/** Kívánság eredete (Ap.SubmitWish `Source`). */
export type ApWishOrigin = 'Catalog' | 'Deezer' | 'Manual';

/** GET /api/ap/music/search találat (Deezer metaadat). */
export interface ApMusicSearchItem {
  Artist: string;
  Title: string;
  DurationSeconds: number | null;
  /** Csak https:// borító, különben null. */
  CoverUrl: string | null;
  ExternalId: string;
  AlreadyOn: ApAlreadyOn;
}

/** Ap.SubmitWish payload (vendég és tag). */
export interface ApSubmitWishPayload {
  Title?: string;
  Artist?: string;
  ExternalId?: string;
  Source?: ApWishOrigin;
  CatalogTrackId?: number;
}

/** DJ pult beállítások (Ap.UpdateSettings) */
export interface ApDeskSettingsValue {
  AllowReactions: boolean;
  AllowWishes: boolean;
  AllowWishVotes: boolean;
  MaxWishesPerUser: number;
  CrossfadeSeconds: number;
}

export interface ApSession {
  Id: number;
  EventId: number;
  Status: ApSessionStatus;
  AllowReactions: boolean;
  AllowWishes: boolean;
  AllowWishVotes: boolean;
  MaxWishesPerUser: number;
  CrossfadeSeconds: number;
  StateVersion: number;
  CreatedAt: string;
  StartedAt: string | null;
  EndedAt: string | null;
  UpdatedAt: string | null;
}

export interface ApSetlistItem {
  Id: number;
  SessionId: number | null;
  TrackId: number | null;
  SortOrder: number;
  Status: ApSetlistStatus;
  LikeCount: number;
  DislikeCount: number;
  Locked: boolean;
  AcceptedFromWishId: number | null;
  StartedAt?: string | null;
  PlayedAt?: string | null;
  CreatedAt?: string | null;
  Title: string;
  Artist: string;
  Bpm?: number | null;
  Genre?: string | null;
  Era?: string | null;
  EnergyScore?: number | null;
  SourceType: ApSourceType;
  LocalFilePath: string | null;
  SpotifyTrackId: string | null;
  YouTubeVideoId: string | null;
  /** Szöveges keresés a lokális audio workernek (`ytsearch1:`); videóazonosító nélküli, letöltésre váró tétel. */
  AudioSearchQuery?: string | null;
  DurationSeconds?: number | null;
  WishVoteCount: number | null;
  MyReaction: ApReactionValue | null;
  MyWishVote: boolean;
}

export interface ApWish {
  Id: number;
  SessionId: number | null;
  TrackId: number | null;
  CatalogTrackId: number | null;
  RawQuery: string;
  SourceType: ApSourceType;
  SpotifyTrackId: string | null;
  YouTubeVideoId: string | null;
  /** Külső azonosító (pl. `deezer:14879161`). */
  ExternalId?: string | null;
  /** A kérés eredete: Catalog | Deezer | Manual (régi / link alapú kérésnél null). */
  Source?: ApWishOrigin | null;
  RequestedByUserId: number | null;
  RequestedByName: string;
  Status: ApWishStatus;
  LikeCount: number;
  DislikeCount: number;
  /** LikeCount - DislikeCount (lehet negatív). */
  Score: number;
  /** Kompatibilitási mező, = Score. */
  VoteCount: number;
  ResolvedSetlistItemId: number | null;
  ResolvedSetlistStatus: string | null;
  CreatedAt: string;
  TrackTitle: string | null;
  TrackArtist: string | null;
  MyVote: ApWishVoteValue | null;
  CanVote: boolean;
}

export interface ApTrack {
  Id: number;
  EventId: number | null;
  Title: string;
  Artist: string;
  Bpm: number | null;
  Genre: string | null;
  Era: string | null;
  EnergyScore: number | null;
  SourceType: ApSourceType;
  LocalFilePath: string | null;
  SpotifyTrackId: string | null;
  YouTubeVideoId: string | null;
  AudioSearchQuery?: string | null;
  DurationSeconds: number | null;
  CreatedAt: string;
}

export interface ApCatalogLookupRow {
  Code: string;
  LabelHu: string;
  SortOrder: number;
}

export interface ApCatalogLookups {
  Eras: ApCatalogLookupRow[];
  Genres: ApCatalogLookupRow[];
}

export interface ApCatalogTrack {
  Id: number;
  Artist: string;
  Title: string;
  IsHungarian: boolean;
  EraCode: string;
  EraLabelHu: string;
  GenreCode: string;
  GenreLabelHu: string;
  PopularityScore?: number | null;
  SourceFileName?: string | null;
  MediaBlobUrl?: string | null;
  InEventPool?: boolean;
  /** Csak eseményhez kötött kérésnél: már a setlisten / kívánságlistán van-e. */
  AlreadyOn?: ApAlreadyOn;
}

export interface ApPoolItem {
  PoolId: number;
  CatalogTrackId: number;
  Artist: string;
  Title: string;
  IsHungarian: boolean;
  EraCode: string;
  EraLabelHu: string;
  GenreCode: string;
  GenreLabelHu: string;
  SortOrder: number;
  Notes: string | null;
  CreatedAt: string;
  InSetlist: boolean;
  MediaBlobUrl?: string | null;
}

export type ApCatalogSearchParams = {
  q?: string;
  era?: string;
  genre?: string;
  hungarian?: boolean | 'all';
  sort?: 'artist' | 'popularity';
  skip?: number;
  take?: number;
};

export interface ApEventSnapshot {
  ServerUtcNow: string;
  EventId: number;
  CallerRole: ApCallerRole | null;
  Session: ApSession | null;
  NowPlaying: ApSetlistItem | null;
  Setlist: ApSetlistItem[];
  RecentlyPlayed: ApSetlistItem[];
  PendingWishes: ApWish[];
  Wishes: ApWish[];
  MyWishCount: number;
  StateVersion: number;
  IsGuest: boolean;
  GuestNickname: string;
}

/** POST /api/ap/guest/join eredménye. */
export interface ApGuestJoinResult {
  GuestId: number | null;
  EventId: number;
  DeviceId: string;
  Nickname: string;
  Token: string;
  ExpiresAtUtc: string | null;
  Rejoined: boolean;
}

export const AP_SOURCE_LABEL: Record<ApSourceType, string> = {
  Local: 'Helyi',
  Spotify: 'Spotify',
  YouTube: 'YouTube',
  Text: 'Szöveg',
};

/** DJ pult forrás badge: Local | YT Music | Spotify */
export const AP_SOURCE_BADGE: Record<ApSourceType, string> = {
  Local: 'Local',
  Spotify: 'Spotify',
  YouTube: 'YT Music',
  Text: 'Szöveg',
};

export const AP_STATUS_LABEL: Record<ApSessionStatus, string> = {
  Draft: 'Vázlat',
  Active: 'Élő',
  Paused: 'Szünet',
  Ended: 'Lezárva',
};

export function audienceCanMutate(status: ApSessionStatus | null | undefined): boolean {
  return status === 'Active';
}
