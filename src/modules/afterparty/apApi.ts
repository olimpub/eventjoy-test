import axios from 'axios';
import { Notify } from 'quasar';
import { api } from 'src/boot/axios';
import { putFileToSasUrl } from 'src/utils/eventMaterials';
import {
  nullableNumericId,
  pickDataset,
  readApiReturnDescription,
  readApiReturnValue,
  readAxiosErrorMessage,
  readAxiosHttpStatus,
  unwrapApiPayload,
} from 'src/utils/apiPayload';
import { isAxiosNetworkError } from 'src/utils/networkStatus';
import { decodeDisplayText } from 'src/utils/appVersions';
import {
  asCallerRole,
  asRecord,
  readSession,
  readSetlistItem,
  readWish,
} from './apState';
import type {
  ApAlreadyOn,
  ApCatalogLookupRow,
  ApCatalogLookups,
  ApCatalogSearchParams,
  ApCatalogTrack,
  ApEventSnapshot,
  ApGuestJoinResult,
  ApMusicSearchItem,
  ApPoolItem,
  ApSubmitWishPayload,
  ApSourceType,
  ApTrack,
  ApWish,
  ApWishVoteValue,
} from './types';

export const AP_TRACK_MAX_BYTES = 20 * 1024 * 1024;

const AP_TRACK_MIMES = new Set(['audio/mpeg', 'audio/mp3', 'audio/wav', 'audio/x-wav']);

export type ApTrackUploadMeta = {
  title?: string;
  artist?: string;
  addToSetlist?: boolean;
  onProgress?: (percent: number) => void;
};

function readApString(...values: unknown[]): string {
  for (const value of values) {
    if (value == null) continue;
    const text = decodeDisplayText(String(value)).trim();
    if (text) return text;
  }
  return '';
}

export function validateApTrackFile(file: File): string | null {
  if (!file.size) return 'Üres fájl nem tölthető fel.';
  if (file.size > AP_TRACK_MAX_BYTES) return 'Maximum 20 MB méretű hangfájl tölthető fel.';
  const type = (file.type || '').toLowerCase();
  const byExt = /\.(mp3|wav)$/i.test(file.name);
  if (!AP_TRACK_MIMES.has(type) && !byExt) return 'Csak MP3 vagy WAV fájl engedélyezett.';
  return null;
}

export function resolveApTrackContentType(file: File): string {
  const type = (file.type || '').toLowerCase();
  if (type === 'audio/mp3') return 'audio/mpeg';
  if (AP_TRACK_MIMES.has(type)) return type;
  if (/\.wav$/i.test(file.name)) return 'audio/wav';
  return 'audio/mpeg';
}

export function guessApTrackTitleFromFileName(fileName: string): string {
  const base = String(fileName || '').replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
  return base || 'Névtelen szám';
}

/** 409 AlreadyListed: a szám már a setlisten / kívánságlistán van. */
export class ApDuplicateWishError extends Error {
  existingWishId: number | null;
  existingSetlistItemId: number | null;
  where: ApAlreadyOn;

  constructor(
    message: string,
    existingWishId: number | null,
    where: ApAlreadyOn = null,
    existingSetlistItemId: number | null = null
  ) {
    super(message);
    this.name = 'ApDuplicateWishError';
    this.existingWishId = existingWishId;
    this.where = where;
    this.existingSetlistItemId = existingSetlistItemId;
  }
}

/** 400 WishLimit: elérte a MaxWishesPerUser keretet. */
export class ApWishLimitError extends Error {
  maxWishes: number;
  currentWishCount: number;

  constructor(message: string, maxWishes: number, currentWishCount: number) {
    super(message);
    this.name = 'ApWishLimitError';
    this.maxWishes = maxWishes;
    this.currentWishCount = currentWishCount;
  }
}

/** 429 / 503 YouTubeQuota: vendég rate limit vagy kimerült YouTube kvóta. */
export class ApYouTubeQuotaError extends Error {
  status: number | null;
  retryAfterSeconds: number | null;

  constructor(message: string, status: number | null, retryAfterSeconds: number | null) {
    super(message);
    this.name = 'ApYouTubeQuotaError';
    this.status = status;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

/** GET /api/ap/music/search hiba: 429 MusicSearchRateLimited / 503 MusicSearchUnavailable. */
export class ApMusicSearchError extends Error {
  kind: 'rateLimited' | 'unavailable' | 'other';
  retryAfterSeconds: number | null;
  status: number | null;

  constructor(
    message: string,
    kind: 'rateLimited' | 'unavailable' | 'other',
    status: number | null,
    retryAfterSeconds: number | null = null
  ) {
    super(message);
    this.name = 'ApMusicSearchError';
    this.kind = kind;
    this.status = status;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

/** Általános AP hiba HTTP státusszal és strukturált `Code`-dal. */
export class ApRequestError extends Error {
  status: number | null;
  code: string;

  constructor(message: string, status: number | null, code = '') {
    super(message);
    this.name = 'ApRequestError';
    this.status = status;
    this.code = code;
  }
}

/** HTTP státusz akár axios hibából, akár ApRequestError-ból. */
export function readApErrorStatus(error: unknown): number | null {
  if (error instanceof ApRequestError) return error.status;
  return readAxiosHttpStatus(error);
}

export type ApGuestJoinErrorCode = 'NicknameTaken' | 'InvalidNickname' | 'NotFound' | 'Other';

/** POST /api/ap/guest/join hiba. */
export class ApGuestJoinError extends Error {
  code: ApGuestJoinErrorCode;
  status: number | null;

  constructor(message: string, code: ApGuestJoinErrorCode, status: number | null) {
    super(message);
    this.name = 'ApGuestJoinError';
    this.code = code;
    this.status = status;
  }
}

/** Az aktuális vendég token (X-Ap-Guest-Token). DJ / kivetítő hívásoknál üres. */
let activeGuestToken = '';

export function setApGuestToken(token: string | null | undefined) {
  activeGuestToken = String(token || '').trim();
}

export function hasApGuestToken(): boolean {
  return activeGuestToken !== '';
}

/** Vendég hívásnál: saját fejléc + a bejelentkezett JWT nem megy vele. */
function guestRequestConfig(): { headers?: Record<string, string>; skipAuth?: boolean } {
  if (!activeGuestToken) return {};
  return { headers: { 'X-Ap-Guest-Token': activeGuestToken }, skipAuth: true };
}

function readApErrorCode(data: unknown): string {
  return String(unwrapApiPayload(data).Code ?? '').trim();
}

function alreadyOnOf(value: unknown): ApAlreadyOn {
  return value === 'Setlist' || value === 'Wishlist' ? value : null;
}

/** AlreadyListed / WishLimit hibák típusos kivétellé alakítása (toast nélkül, az oldal jeleníti meg). */
function typedApError(data: unknown, message: string): Error | null {
  const payload = unwrapApiPayload(data);
  const code = readApErrorCode(data);
  const existingWish = nullableNumericId(payload.ExistingWishId);
  if (code === 'AlreadyListed' || existingWish != null) {
    return new ApDuplicateWishError(
      message,
      existingWish,
      alreadyOnOf(payload.Where),
      nullableNumericId(payload.ExistingSetlistItemId)
    );
  }
  if (code === 'WishLimit') {
    return new ApWishLimitError(
      message,
      Number(payload.MaxWishesPerUser) || 0,
      Number(payload.CurrentWishCount) || 0
    );
  }
  return null;
}

function toastAp(message: string) {
  const text = message.trim();
  if (!text) return;
  Notify.create({
    message: text,
    color: 'dark',
    textColor: 'red-4',
    position: 'top',
    timeout: 2800,
    classes: 'border border-red-500/30 rounded-xl q-px-lg q-py-md font-bold text-[13px] mt-4',
  });
}

function failAp(data: unknown, fallback: string): never {
  const message = readApiReturnDescription(data) || fallback;
  toastAp(message);
  throw new Error(message);
}

export function readApEnvelope(data: unknown): Record<string, unknown> {
  return unwrapApiPayload(data);
}

export async function fetchApEvent(
  eventId: number,
  options?: { displayToken?: string | null; quiet?: boolean }
): Promise<ApEventSnapshot> {
  const quiet = options?.quiet === true;
  const headers: Record<string, string> = {};
  const token = String(options?.displayToken || '').trim();
  if (token) headers['X-Pta-Display-Token'] = token;
  const guest = guestRequestConfig();
  if (guest.headers) Object.assign(headers, guest.headers);
  try {
    const response = await api.get(`/ap/event/${eventId}`, {
      headers,
      skipErrorNotify: true,
      skipAuth: guest.skipAuth === true || (Boolean(token) && !localStorage.getItem('token')),
    });
    if (readApiReturnValue(response.data) < 0) {
      if (quiet) throw new Error(readApiReturnDescription(response.data) || 'Az afterparty nem tölthető be.');
      failAp(response.data, 'Az afterparty nem tölthető be.');
    }
    return snapshotFrom(readApEnvelope(response.data), eventId);
  } catch (error) {
    if (error instanceof Error && error.message && !('response' in error)) throw error;
    const status = readAxiosHttpStatus(error);
    const data = (error as { response?: { data?: unknown } })?.response?.data;
    if (isAxiosNetworkError(error)) {
      if (!guest.headers && !quiet) toastAp('Nem sikerült kapcsolódni a szerverhez.');
      throw error;
    }
    const message = readAxiosErrorMessage(error, 'Az afterparty nem tölthető be.');
    if (status !== 401 && !guest.headers && !quiet) toastAp(message);
    throw new ApRequestError(message, status, readApErrorCode(data));
  }
}

/** Vendég belépés / visszacsatlakozás (skipAuth). Az eszköz-azonosító alapján ugyanaz a token jön vissza. */
export async function joinApGuest(
  eventId: number,
  deviceId: string,
  nickname?: string | null
): Promise<ApGuestJoinResult> {
  const body: Record<string, unknown> = { EventId: eventId, DeviceId: deviceId };
  const name = String(nickname || '').trim();
  if (name) body.Nickname = name;
  try {
    const response = await api.post('/ap/guest/join', body, { skipAuth: true, skipErrorNotify: true });
    if (readApiReturnValue(response.data) < 0) {
      const description = readApiReturnDescription(response.data) || 'A belépés nem sikerült.';
      throw new ApGuestJoinError(description, guestJoinCode(readApErrorCode(response.data)), null);
    }
    const payload = readApEnvelope(response.data);
    const token = readApString(payload.GuestToken, payload.Token);
    if (!token) throw new ApGuestJoinError('A belépés nem sikerült. Próbáld újra.', 'Other', null);
    return {
      GuestId: nullableNumericId(payload.GuestId),
      EventId: nullableNumericId(payload.EventId) ?? eventId,
      DeviceId: readApString(payload.DeviceId) || deviceId,
      Nickname: readApString(payload.Nickname) || name,
      Token: token,
      ExpiresAtUtc: readApString(payload.ExpiresAtUtc) || null,
      Rejoined: payload.Rejoined === true,
    };
  } catch (error) {
    if (error instanceof ApGuestJoinError) throw error;
    const status = readAxiosHttpStatus(error);
    const data = (error as { response?: { data?: unknown } })?.response?.data;
    const code = guestJoinCode(readApErrorCode(data), status);
    const fallback =
      code === 'NicknameTaken'
        ? 'Ez a becenév már foglalt. Válassz másikat!'
        : code === 'InvalidNickname'
          ? 'A becenév 2 és 20 karakter közötti legyen.'
          : code === 'NotFound'
            ? 'Ez az esemény nem található.'
            : 'A belépés nem sikerült. Próbáld újra.';
    if (isAxiosNetworkError(error)) {
      throw new ApGuestJoinError('Nincs kapcsolat a szerverrel. Ellenőrizd a hálózatot.', 'Other', null);
    }
    throw new ApGuestJoinError(readApiReturnDescription(data) || fallback, code, status);
  }
}

function guestJoinCode(code: string, status: number | null = null): ApGuestJoinErrorCode {
  if (code === 'NicknameTaken' || code === 'InvalidNickname') return code;
  if (status === 404) return 'NotFound';
  return 'Other';
}

export async function fetchApTrackUploadUrl(
  eventId: number,
  file: File
): Promise<{ mediaKey: string; sasUrl: string; blobUrl: string }> {
  const contentType = resolveApTrackContentType(file);
  try {
    const response = await api.get('/ap/tracks/upload-url', {
      params: {
        eventId,
        fileName: file.name,
        contentType,
        sizeInBytes: file.size,
      },
      skipErrorNotify: true,
    });
    if (readApiReturnValue(response.data) < 0) failAp(response.data, 'A feltöltési URL nem kérhető.');
    const payload = readApEnvelope(response.data);
    const mediaKey = readApString(payload.MediaKey, payload.mediaKey);
    const sasUrl = readApString(payload.SasUrl, payload.sasUrl, payload.SASUrl);
    const blobUrl = readApString(payload.BlobUrl, payload.blobUrl);
    if (!mediaKey || !sasUrl || !blobUrl) throw new Error('A feltöltési URL hiányos.');
    return { mediaKey, sasUrl, blobUrl };
  } catch (error) {
    if (error instanceof Error && !('response' in error)) throw error;
    const message = readAxiosErrorMessage(error, 'A feltöltési URL nem kérhető.');
    toastAp(message);
    throw new Error(message);
  }
}

async function putApTrackToSas(sasUrl: string, file: File, onProgress?: (percent: number) => void): Promise<void> {
  const contentType = resolveApTrackContentType(file);
  const body =
    file.type === contentType
      ? file
      : new File([file], file.name, { type: contentType, lastModified: file.lastModified });
  if (!onProgress) {
    await putFileToSasUrl(sasUrl, body);
    return;
  }
  await axios.put(sasUrl, body, {
    headers: {
      'Content-Type': contentType || 'application/octet-stream',
      'x-ms-blob-type': 'BlockBlob',
    },
    onUploadProgress: (event) => {
      const total = event.total || file.size || 0;
      if (!total) return;
      onProgress(Math.min(100, Math.round((event.loaded / total) * 100)));
    },
  });
}

export async function uploadApTrackFile(
  eventId: number,
  file: File,
  meta: ApTrackUploadMeta = {}
): Promise<{ trackId: number | null; blobUrl: string; envelope: Record<string, unknown> }> {
  const invalid = validateApTrackFile(file);
  if (invalid) {
    toastAp(invalid);
    throw new Error(invalid);
  }
  const urls = await fetchApTrackUploadUrl(eventId, file);
  try {
    meta.onProgress?.(0);
    await putApTrackToSas(urls.sasUrl, file, meta.onProgress);
    meta.onProgress?.(100);
  } catch (error) {
    const message = readAxiosErrorMessage(error, 'A fájl feltöltése sikertelen.');
    toastAp(message);
    throw new Error(message);
  }

  const title = String(meta.title || '').trim() || guessApTrackTitleFromFileName(file.name);
  const artist = String(meta.artist || '').trim() || undefined;
  let envelope = await apChange(eventId, 'Ap.CreateTrack', {
    Title: title,
    Artist: artist,
    SourceType: 'Local',
    LocalFilePath: urls.blobUrl,
  });
  const trackId = createdTrackId(envelope);
  if (meta.addToSetlist !== false && trackId != null) {
    envelope = await apChange(eventId, 'Ap.AddTrackToSetlist', { TrackId: trackId });
  }
  return { trackId, blobUrl: urls.blobUrl, envelope };
}

let apLookupsCache: ApCatalogLookups | null = null;

function readCatalogLookupRow(raw: unknown): ApCatalogLookupRow | null {
  const rec = asRecord(raw);
  const code = readApString(rec.Code);
  if (!code) return null;
  return {
    Code: code,
    LabelHu: readApString(rec.LabelHu) || code,
    SortOrder: Number(rec.SortOrder) || 0,
  };
}

function readApCatalogTotal(payload: Record<string, unknown>): number {
  for (const source of [payload, asRecord(payload.Result2 ?? payload.result2)]) {
    if (!source || !Object.keys(source).length) continue;
    for (const key of ['Total', 'total']) {
      const n = Number(source[key]);
      if (Number.isFinite(n) && n >= 0) return n;
    }
  }
  return 0;
}

function readApCatalogItemRows(payload: Record<string, unknown>): unknown[] {
  const direct = pickDataset(payload, 'Items', 'items');
  if (direct.length) return direct;
  const nested = asRecord(payload.Result2 ?? payload.result2);
  if (nested && Object.keys(nested).length) {
    return pickDataset(nested, 'Items', 'items');
  }
  return [];
}

export function readCatalogTrack(raw: unknown): ApCatalogTrack | null {
  const rec = asRecord(raw);
  const id =
    nullableNumericId(rec.Id) ??
    nullableNumericId(rec.id) ??
    nullableNumericId(rec.CatalogTrackId) ??
    nullableNumericId(rec.catalogTrackId);
  if (id == null) return null;
  const row: ApCatalogTrack = {
    Id: id,
    Artist: readApString(rec.Artist) || 'Ismeretlen',
    Title: readApString(rec.Title) || 'Névtelen',
    IsHungarian: Boolean(rec.IsHungarian),
    EraCode: readApString(rec.EraCode),
    EraLabelHu: readApString(rec.EraLabelHu),
    GenreCode: readApString(rec.GenreCode),
    GenreLabelHu: readApString(rec.GenreLabelHu),
  };
  if (Object.prototype.hasOwnProperty.call(rec, 'PopularityScore')) {
    const pop = rec.PopularityScore;
    row.PopularityScore =
      pop === null || pop === undefined || pop === '' ? null : Math.min(100, Math.max(0, Number(pop)));
  }
  if (Object.prototype.hasOwnProperty.call(rec, 'SourceFileName')) {
    const file = rec.SourceFileName;
    row.SourceFileName =
      file === null || file === undefined ? null : readApString(file) || null;
  } else {
    const altFile = readApString(rec.FileName);
    if (altFile) row.SourceFileName = altFile;
  }
  if (typeof rec.InEventPool === 'boolean') row.InEventPool = rec.InEventPool;
  if (Object.prototype.hasOwnProperty.call(rec, 'AlreadyOn')) row.AlreadyOn = alreadyOnOf(rec.AlreadyOn);
  if (Object.prototype.hasOwnProperty.call(rec, 'MediaBlobUrl')) {
    const blob = rec.MediaBlobUrl;
    row.MediaBlobUrl = blob === null || blob === undefined ? null : readApString(blob) || null;
  }
  return row;
}

function readPoolItem(raw: unknown): ApPoolItem | null {
  const rec = asRecord(raw);
  const poolId = nullableNumericId(rec.PoolId);
  const catalogTrackId = nullableNumericId(rec.CatalogTrackId);
  if (poolId == null || catalogTrackId == null) return null;
  return {
    PoolId: poolId,
    CatalogTrackId: catalogTrackId,
    Artist: readApString(rec.Artist) || 'Ismeretlen',
    Title: readApString(rec.Title) || 'Névtelen',
    IsHungarian: Boolean(rec.IsHungarian),
    EraCode: readApString(rec.EraCode),
    EraLabelHu: readApString(rec.EraLabelHu),
    GenreCode: readApString(rec.GenreCode),
    GenreLabelHu: readApString(rec.GenreLabelHu),
    SortOrder: Number(rec.SortOrder) || 0,
    Notes: readApString(rec.Notes) || null,
    CreatedAt: String(rec.CreatedAt || ''),
    InSetlist: Boolean(rec.InSetlist),
    MediaBlobUrl:
      rec.MediaBlobUrl === null || rec.MediaBlobUrl === undefined
        ? null
        : readApString(rec.MediaBlobUrl) || null,
  };
}

export async function fetchApLookups(options?: { refresh?: boolean }): Promise<ApCatalogLookups> {
  if (apLookupsCache && !options?.refresh) return apLookupsCache;
  try {
    const response = await api.get('/ap/catalog/lookups', { skipErrorNotify: true, skipAuth: true });
    if (readApiReturnValue(response.data) < 0) failAp(response.data, 'A katalógus törzsadat nem tölthető be.');
    const payload = readApEnvelope(response.data);
    const eras = Array.isArray(payload.Eras)
      ? payload.Eras.map(readCatalogLookupRow).filter((row): row is ApCatalogLookupRow => row != null)
      : [];
    const genres = Array.isArray(payload.Genres)
      ? payload.Genres.map(readCatalogLookupRow).filter((row): row is ApCatalogLookupRow => row != null)
      : [];
    apLookupsCache = { Eras: eras, Genres: genres };
    return apLookupsCache;
  } catch (error) {
    if (error instanceof Error && !('response' in error)) throw error;
    const message = readAxiosErrorMessage(error, 'A katalógus törzsadat nem tölthető be.');
    toastAp(message);
    throw new Error(message);
  }
}

export async function fetchApCatalog(
  eventId: number,
  params: ApCatalogSearchParams = {}
): Promise<{ total: number; items: ApCatalogTrack[] }> {
  const query: Record<string, string | number> = { eventId };
  const q = String(params.q || '').trim();
  if (q) query.q = q;
  if (params.era) query.era = params.era;
  if (params.genre) query.genre = params.genre;
  if (params.hungarian === true) query.hungarian = 'true';
  else if (params.hungarian === false) query.hungarian = 'false';
  if (params.sort) query.sort = params.sort;
  if (params.skip != null) query.skip = params.skip;
  if (params.take != null) query.take = params.take;
  try {
    const guest = guestRequestConfig();
    const response = await api.get('/ap/catalog', { params: query, skipErrorNotify: true, ...guest });
    if (readApiReturnValue(response.data) < 0) failAp(response.data, 'A zenei könyvtár nem tölthető be.');
    const payload = readApEnvelope(response.data);
    const total = readApCatalogTotal(payload);
    const items = readApCatalogItemRows(payload)
      .map(readCatalogTrack)
      .filter((row): row is ApCatalogTrack => row != null);
    return { total, items };
  } catch (error) {
    if (error instanceof Error && !('response' in error)) throw error;
    const message = readAxiosErrorMessage(error, 'A zenei könyvtár nem tölthető be.');
    toastAp(message);
    throw new ApRequestError(message, readAxiosHttpStatus(error));
  }
}

export type ApCatalogPlaybackHint = {
  CatalogTrackId: number;
  SourceType: ApSourceType;
  LocalFilePath: string | null;
  MediaBlobUrl: string | null;
  YouTubeVideoId: string | null;
  FromCache: boolean;
};

export async function fetchApCatalogPlaybackHint(
  catalogTrackId: number,
  eventId?: number,
  options?: { quiet?: boolean }
): Promise<ApCatalogPlaybackHint | null> {
  const id = nullableNumericId(catalogTrackId);
  if (id == null) return null;
  const params: Record<string, number> = {};
  const eid = nullableNumericId(eventId);
  if (eid != null) params.eventId = eid;
  try {
    const response = await api.get(`/ap/catalog/${id}/playback-hint`, {
      params,
      skipErrorNotify: true,
    });
    if (readApiReturnValue(response.data) < 0) {
      if (options?.quiet) return null;
      failAp(response.data, 'A lejátszási tipp nem kérhető.');
    }
    const payload = readApEnvelope(response.data);
    const hint = asRecord(payload.Result2);
    const catalogId = nullableNumericId(hint.CatalogTrackId) ?? id;
    const source = String(hint.SourceType || 'Text');
    const sourceType: ApSourceType =
      source === 'YouTube' || source === 'Local' || source === 'Spotify' ? source : 'Text';
    const mediaBlobUrl = readApString(hint.MediaBlobUrl) || null;
    const localFilePath =
      readApString(hint.LocalFilePath) || (sourceType === 'Local' ? mediaBlobUrl : null);
    return {
      CatalogTrackId: catalogId,
      SourceType: sourceType,
      LocalFilePath: localFilePath,
      MediaBlobUrl: mediaBlobUrl ?? (sourceType === 'Local' ? localFilePath : null),
      YouTubeVideoId: readApString(hint.YouTubeVideoId) || null,
      FromCache: Boolean(hint.FromCache),
    };
  } catch (error) {
    if (options?.quiet) return null;
    if (error instanceof Error && !('response' in error)) throw error;
    const message = readAxiosErrorMessage(error, 'A lejátszási tipp nem kérhető.');
    toastAp(message);
    throw new Error(message);
  }
}

export type ApYouTubeSearchItem = {
  VideoId: string;
  Title: string;
  ChannelTitle: string;
  DurationSeconds: number | null;
  Duration: string | null;
  ThumbnailUrl: string | null;
  /** Szerver által felismert előadó / cím (ha van). */
  Artist: string;
  ParsedTitle: string;
  /** Hol szerepel már a szám az eseményen (Setlist | Wishlist | null). */
  AlreadyOn: ApAlreadyOn;
};

/**
 * Zenei metaadat-keresés (Deezer proxy) – vendég tokennel és tagként is. Hibák: ApMusicSearchError
 * (429 rate limit, 503 nem elérhető), 401 → ApRequestError. Nem toastol: az oldal jeleníti meg.
 */
export async function searchApMusic(eventId: number, query: string, limit = 10): Promise<ApMusicSearchItem[]> {
  const q = String(query || '').trim().slice(0, 100);
  try {
    const response = await api.get('/ap/music/search', {
      params: { eventId, q, limit },
      skipErrorNotify: true,
      ...guestRequestConfig(),
    });
    if (readApiReturnValue(response.data) < 0) {
      throw new ApMusicSearchError(
        readApiReturnDescription(response.data) || 'A zenei keresés nem sikerült.',
        'other',
        null
      );
    }
    const payload = asRecord(unwrapApiPayload(response.data));
    const result = asRecord(payload.Result2 ?? payload);
    const items = Array.isArray(result.Items) ? result.Items : [];
    return items
      .map((raw): ApMusicSearchItem | null => {
        const rec = asRecord(raw);
        const title = readApString(rec.Title);
        if (!title) return null;
        const cover = readApString(rec.CoverUrl);
        const seconds = Number(rec.DurationSeconds);
        const artist = readApString(rec.Artist);
        const externalId = readApString(rec.ExternalId);
        return {
          Artist: artist,
          Title: title,
          DurationSeconds: Number.isFinite(seconds) && seconds > 0 ? Math.round(seconds) : null,
          CoverUrl: /^https:\/\//i.test(cover) ? cover : null,
          ExternalId: externalId,
          AlreadyOn: alreadyOnOf(rec.AlreadyOn),
        };
      })
      .filter((row): row is ApMusicSearchItem => row != null);
  } catch (error) {
    if (error instanceof ApMusicSearchError) throw error;
    const status = readAxiosHttpStatus(error);
    const data = (error as { response?: { data?: unknown } })?.response?.data;
    const code = readApErrorCode(data);
    const message = readAxiosErrorMessage(error, 'A zenei keresés nem sikerült.');
    if (code === 'MusicSearchRateLimited' || status === 429) {
      const retry = Number(unwrapApiPayload(data).RetryAfterSeconds);
      throw new ApMusicSearchError(message, 'rateLimited', status, Number.isFinite(retry) && retry > 0 ? retry : null);
    }
    if (code === 'MusicSearchUnavailable' || status === 503) {
      throw new ApMusicSearchError(message, 'unavailable', status);
    }
    if (status === 401) throw new ApRequestError(message, status, code);
    if (isAxiosNetworkError(error)) throw new ApMusicSearchError(message, 'unavailable', null);
    throw new ApMusicSearchError(message, 'other', status);
  }
}

/** Ap.SubmitWish – vendég (X-Ap-Guest-Token) és tag. Hibák: ApDuplicateWishError / ApWishLimitError / ApRequestError. */
export async function submitApWish(
  eventId: number,
  payload: ApSubmitWishPayload
): Promise<Record<string, unknown>> {
  const body: Record<string, unknown> = {};
  const title = String(payload.Title || '').trim();
  const artist = String(payload.Artist || '').trim();
  if (title) body.Title = title;
  if (artist) body.Artist = artist;
  if (payload.ExternalId) body.ExternalId = payload.ExternalId;
  if (payload.Source) body.Source = payload.Source;
  if (payload.CatalogTrackId != null) body.CatalogTrackId = payload.CatalogTrackId;
  return apChange(eventId, 'Ap.SubmitWish', body, { quiet: true });
}

/** DJ / szervező YouTube keresés (a vendég YouTube-keresés a backendben tiltott: 403 GuestYouTubeSearchDisabled). */
export async function searchApYouTube(
  eventId: number,
  query: string,
  maxResults = 10
): Promise<ApYouTubeSearchItem[]> {
  const q = String(query || '').trim().slice(0, 200);
  if (!q) {
    const message = 'Adj meg egy keresőkifejezést.';
    toastAp(message);
    throw new Error(message);
  }
  try {
    const response = await api.get('/ap/youtube/search', {
      params: { eventId, q, maxResults },
      skipErrorNotify: true,
    });
    if (readApiReturnValue(response.data) < 0) failAp(response.data, 'A YouTube keresés sikertelen.');
    const payload = asRecord(unwrapApiPayload(response.data));
    const result = asRecord(payload.Result2 ?? payload);
    const items = Array.isArray(result.Items) ? result.Items : [];
    return items
      .map((raw): ApYouTubeSearchItem | null => {
        const rec = asRecord(raw);
        const videoId = readApString(rec.VideoId);
        if (!videoId) return null;
        const seconds = nullableNumericId(rec.DurationSeconds);
        return {
          VideoId: videoId,
          Title: readApString(rec.Title) || 'Névtelen videó',
          ChannelTitle: readApString(rec.ChannelTitle),
          DurationSeconds: seconds,
          Duration: readApString(rec.Duration) || null,
          ThumbnailUrl: readApString(rec.ThumbnailUrl) || null,
          Artist: readApString(rec.Artist),
          ParsedTitle: readApString(rec.ParsedTitle),
          AlreadyOn: alreadyOnOf(rec.AlreadyOn),
        };
      })
      .filter((row): row is ApYouTubeSearchItem => row != null);
  } catch (error) {
    if (error instanceof Error && !('response' in error)) throw error;
    const status = readAxiosHttpStatus(error);
    const data = (error as { response?: { data?: unknown } })?.response?.data;
    const message = readAxiosErrorMessage(error, 'A YouTube keresés sikertelen.');
    if (readApErrorCode(data) === 'YouTubeQuota' || status === 429 || status === 503) {
      const retry = Number(unwrapApiPayload(data).RetryAfterSeconds);
      toastAp(message);
      throw new ApYouTubeQuotaError(message, status, Number.isFinite(retry) && retry > 0 ? retry : null);
    }
    toastAp(message);
    throw new ApRequestError(message, status, readApErrorCode(data));
  }
}

export type ApYouTubeImportParams = {
  videoId: string;
  wishId?: number | null;
  title?: string;
  artist?: string;
};

/** YouTube → szerveroldali MP3 letöltés → Local track a setlistre (hosszú lehet). */
export async function importApYouTubeToSetlist(
  eventId: number,
  params: ApYouTubeImportParams
): Promise<Record<string, unknown>> {
  const body: Record<string, unknown> = { EventId: eventId, VideoId: params.videoId };
  const wishId = nullableNumericId(params.wishId);
  if (wishId != null) body.WishId = wishId;
  const title = String(params.title || '').trim().slice(0, 250);
  const artist = String(params.artist || '').trim().slice(0, 250);
  if (title) body.Title = title;
  if (artist) body.Artist = artist;
  try {
    const response = await api.post('/ap/youtube/import-setlist', body, {
      skipErrorNotify: true,
      timeout: 300000,
    });
    if (readApiReturnValue(response.data) < 0) failAp(response.data, 'A YouTube import sikertelen.');
    const payload = readApEnvelope(response.data);
    return asRecord(payload.Result2 ?? payload);
  } catch (error) {
    if (error instanceof Error && !('response' in error)) throw error;
    const message = readAxiosErrorMessage(error, 'A YouTube import sikertelen.');
    toastAp(message);
    throw new Error(message);
  }
}

export async function fetchApPool(eventId: number): Promise<ApPoolItem[]> {
  try {
    const response = await api.get(`/ap/event/${eventId}/pool`, { skipErrorNotify: true });
    if (readApiReturnValue(response.data) < 0) failAp(response.data, 'Az esemény pool nem tölthető be.');
    const payload = readApEnvelope(response.data);
    const items = Array.isArray(payload.Items)
      ? payload.Items.map(readPoolItem).filter((row): row is ApPoolItem => row != null)
      : [];
    return items.sort((a, b) => a.SortOrder - b.SortOrder || a.PoolId - b.PoolId);
  } catch (error) {
    if (error instanceof Error && !('response' in error)) throw error;
    const message = readAxiosErrorMessage(error, 'Az esemény pool nem tölthető be.');
    toastAp(message);
    throw new Error(message);
  }
}

export type ApCatalogImportRow = {
  Artist: string;
  Title: string;
  IsHungarian?: boolean | string | number;
  Era?: string;
  Genre?: string;
  Popularity?: number | null;
  PopularityScore?: number | null;
  FileName?: string | null;
  SourceFileName?: string | null;
};

export async function importApCatalog(
  eventId: number,
  rows: ApCatalogImportRow[],
  mode: 'upsert' | 'skip' = 'upsert'
): Promise<{ imported: number; skipped: number; errors: string[] }> {
  const envelope = await apChange(eventId, 'Ap.ImportCatalog', { Rows: rows, Mode: mode });
  const nested = asRecord(envelope.Result2);
  const imported = Number(envelope.Imported ?? nested.Imported) || 0;
  const skipped = Number(envelope.Skipped ?? nested.Skipped) || 0;
  const rawErrors = envelope.Errors ?? nested.Errors;
  const errors = Array.isArray(rawErrors) ? rawErrors.map((row) => String(row)) : [];
  return { imported, skipped, errors };
}

export async function fetchApTracks(
  eventId: number,
  query?: string,
  sourceType?: string,
  options?: { quiet?: boolean }
): Promise<ApTrack[]> {
  const params: Record<string, string> = {};
  const q = String(query || '').trim();
  if (q) params.q = q;
  if (sourceType) params.sourceType = sourceType;
  try {
    const response = await api.get(`/ap/tracks/${eventId}`, { params, skipErrorNotify: true });
    if (readApiReturnValue(response.data) < 0) {
      if (options?.quiet) return [];
      failAp(response.data, 'A katalógus nem tölthető be.');
    }
    const payload = readApEnvelope(response.data);
    const rows = Array.isArray(payload.Tracks) ? payload.Tracks : [];
    return rows
      .map((row) => readTrack(row))
      .filter((row): row is ApTrack => row != null);
  } catch (error) {
    if (options?.quiet) return [];
    if (error instanceof Error && !('response' in error)) throw error;
    const message = readAxiosErrorMessage(error, 'A katalógus nem tölthető be.');
    toastAp(message);
    throw new Error(message);
  }
}

export async function apChange(
  eventId: number,
  action: string,
  payload: Record<string, unknown>,
  options?: { quiet?: boolean }
): Promise<Record<string, unknown>> {
  const quiet = options?.quiet === true;
  try {
    const response = await api.post(
      '/ap/session/change',
      { EventID: eventId, Action: action, Payload: payload },
      { skipErrorNotify: true, ...guestRequestConfig() }
    );
    if (readApiReturnValue(response.data) < 0) {
      const message = readApiReturnDescription(response.data) || 'A művelet sikertelen.';
      const typed = typedApError(response.data, message);
      if (typed) throw typed;
      // quiet: a hívó oldal barátságos üzenetet mutat (nincs nyers szerver-toast).
      if (quiet) throw new ApRequestError(message, null, readApErrorCode(response.data));
      failAp(response.data, message);
    }
    return readApEnvelope(response.data);
  } catch (error) {
    if (error instanceof ApDuplicateWishError || error instanceof ApWishLimitError) throw error;
    if (error instanceof Error && !('response' in error) && error.message) throw error;
    const status = readAxiosHttpStatus(error);
    const data = (error as { response?: { data?: unknown } })?.response?.data;
    const message = readAxiosErrorMessage(error, 'A művelet sikertelen.');
    const typed = typedApError(data, message);
    if (typed) throw typed;
    if (isAxiosNetworkError(error)) {
      if (!quiet) toastAp('Nem sikerült kapcsolódni a szerverhez.');
      throw error;
    }
    if (!quiet) toastAp(message);
    throw new ApRequestError(message, status, readApErrorCode(data));
  }
}

function readTrack(raw: unknown): ApTrack | null {
  const rec = asRecord(raw);
  const id = nullableNumericId(rec.Id);
  if (id == null) return null;
  const item = readSetlistItem(
    {
      ...rec,
      Status: 'Queued',
      LikeCount: 0,
      DislikeCount: 0,
      Locked: false,
      SortOrder: 0,
    },
    null,
    'dj'
  );
  if (!item) return null;
  return {
    Id: id,
    EventId: nullableNumericId(rec.EventId),
    Title: item.Title,
    Artist: item.Artist,
    Bpm: item.Bpm ?? null,
    Genre: item.Genre ?? null,
    Era: item.Era ?? null,
    EnergyScore: item.EnergyScore ?? null,
    SourceType: item.SourceType,
    LocalFilePath: item.LocalFilePath,
    SpotifyTrackId: item.SpotifyTrackId,
    YouTubeVideoId: item.YouTubeVideoId,
    AudioSearchQuery: item.AudioSearchQuery ?? null,
    DurationSeconds: item.DurationSeconds ?? null,
    CreatedAt: String(rec.CreatedAt || ''),
  };
}

function snapshotFrom(payload: Record<string, unknown>, eventId: number): ApEventSnapshot {
  const role = asCallerRole(payload.CallerRole);
  const session = payload.Session == null ? null : readSession(payload.Session);
  const setlist = readItems(payload.Setlist, null, role);
  const recently = readItems(payload.RecentlyPlayed, null, role);
  const now = payload.NowPlaying == null ? null : readSetlistItem(payload.NowPlaying, null, role);
  const wishes = readWishes(payload.Wishes, {}, role);
  const pending = readWishes(payload.PendingWishes, {}, role);
  return {
    ServerUtcNow: String(payload.ServerUtcNow || ''),
    EventId: nullableNumericId(payload.EventId) ?? eventId,
    CallerRole: role,
    Session: session,
    NowPlaying: now,
    Setlist: setlist,
    RecentlyPlayed: recently,
    PendingWishes: pending,
    Wishes: wishes,
    MyWishCount: Number(payload.MyWishCount) || 0,
    StateVersion: session?.StateVersion || 0,
    IsGuest: payload.IsGuest === true,
    GuestNickname: readApString(payload.GuestNickname),
  };
}

function readItems(raw: unknown, maps: null, role: ApEventSnapshot['CallerRole']): ApEventSnapshot['Setlist'] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((row) => readSetlistItem(row, maps, role))
    .filter((row): row is NonNullable<typeof row> => row != null);
}

function readWishes(raw: unknown, votes: Record<number, ApWishVoteValue | null>, role: ApEventSnapshot['CallerRole']): ApWish[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((row) => readWish(row, votes, role))
    .filter((row): row is ApWish => row != null);
}

export function createdTrackId(payload: Record<string, unknown>): number | null {
  const nested = asRecord(payload.Track);
  return (
    nullableNumericId(payload.TrackId) ??
    nullableNumericId(payload.Id) ??
    nullableNumericId(nested.Id) ??
    nullableNumericId(nested.TrackId)
  );
}
