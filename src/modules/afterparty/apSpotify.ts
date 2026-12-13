import { reactive } from 'vue';
import { api } from 'src/boot/axios';
import {
  readApiReturnDescription,
  readApiReturnValue,
  readAxiosErrorMessage,
  unwrapApiPayload,
} from 'src/utils/apiPayload';

/**
 * Afterparty Spotify (Web Playback SDK + PKCE).
 *
 * - A ClientId NEM a VITE env-ből jön: `GET /api/ap/spotify/config?eventId=` adja.
 * - A kód-csere a backendnél történik: `POST /api/ap/spotify/token`
 *   (EventId, Code, RedirectUri, CodeVerifier) – kliens secret nincs a frontenden.
 * - A lejátszáshoz Spotify Premium kell (Web Playback SDK korlátja).
 */

export const SPOTIFY_CALLBACK_PATH = '/spotify-callback';
const SPOTIFY_SDK_URL = 'https://sdk.scdn.co/spotify-player.js';
const SPOTIFY_AUTH_URL = 'https://accounts.spotify.com/authorize';
const SPOTIFY_API = 'https://api.spotify.com/v1';
const PLAYER_NAME = 'EventJoy Afterparty';
const DEFAULT_SCOPES = [
  'streaming',
  'user-read-email',
  'user-read-private',
  'user-read-playback-state',
  'user-modify-playback-state',
];

const SS_PKCE = 'ap_spotify_pkce';
const SS_TOKEN = 'ap_spotify_token';
const EXPIRY_SKEW_MS = 30_000;

export const PREMIUM_NOTE = 'A Spotify lejátszáshoz Premium előfizetés szükséges.';

export type SpotifyPlayerEvent = {
  /** A SDK szerint szünetel-e a lejátszás. */
  paused: boolean;
  positionMs: number;
  durationMs: number;
  trackId: string | null;
  /** A kezdeményezett szám magától véget ért. */
  ended: boolean;
};

export const spotifyState = reactive({
  /** A config végpont már lefutott ehhez az eseményhez. */
  configLoaded: false,
  configured: false,
  clientId: '',
  scopes: DEFAULT_SCOPES.join(' '),
  /** Van érvényes access token. */
  connected: false,
  connecting: false,
  /** A Web Playback SDK eszköz kész (device_id megvan). */
  ready: false,
  deviceId: '',
  /** Rövid, ember által olvasható állapot a keverőpultnak. */
  status: 'Nincs csatlakoztatva',
  error: '',
  /** Premium / fiók probléma esetén igaz. */
  premiumHint: false,
});

type SpotifyPlayerLike = {
  connect: () => Promise<boolean>;
  disconnect: () => void;
  pause: () => Promise<void>;
  resume: () => Promise<void>;
  setVolume: (volume: number) => Promise<void>;
  activateElement?: () => Promise<void>;
  addListener: (event: string, cb: (payload: any) => void) => boolean; // eslint-disable-line @typescript-eslint/no-explicit-any
  removeListener: (event: string) => boolean;
};

declare global {
  interface Window {
    Spotify?: {
      Player: new (options: {
        name: string;
        getOAuthToken: (cb: (token: string) => void) => void;
        volume?: number;
      }) => SpotifyPlayerLike;
    };
    onSpotifyWebPlaybackSDKReady?: () => void;
  }
}

type StoredToken = { accessToken: string; expiresAt: number; refreshToken?: string };
type PkceSession = {
  verifier: string;
  state: string;
  eventId: number;
  returnPath: string;
  redirectUri: string;
};

let sdkReady: Promise<void> | null = null;
let player: SpotifyPlayerLike | null = null;
let playerStarting: Promise<void> | null = null;
let listener: ((event: SpotifyPlayerEvent) => void) | null = null;
let requestedTrackId = '';
let sawTrackStart = false;
let spotifyVolume = 0.85;

/* ---------------------------------------------------------------- helpers */

function pick(rec: Record<string, unknown>, ...keys: string[]): unknown {
  for (const key of keys) {
    const value = rec[key];
    if (value !== undefined && value !== null && value !== '') return value;
  }
  return undefined;
}

function randomString(length: number): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~';
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let out = '';
  for (const byte of bytes) out += alphabet[byte % alphabet.length];
  return out;
}

function base64Url(buffer: ArrayBuffer): string {
  let binary = '';
  for (const byte of new Uint8Array(buffer)) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function challengeFor(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return base64Url(digest);
}

/** Spotify nem fogadja a `localhost` hostot — loopbacknél mindig 127.0.0.1 + port. */
export function spotifyRedirectUri(): string {
  if (typeof window === 'undefined') return SPOTIFY_CALLBACK_PATH;
  const { protocol, hostname, port } = window.location;
  const isLoopback =
    hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]' || hostname === '::1';
  if (isLoopback) {
    const p = port || (protocol === 'https:' ? '443' : '9000');
    return `http://127.0.0.1:${p}${SPOTIFY_CALLBACK_PATH}`;
  }
  return `${window.location.origin}${SPOTIFY_CALLBACK_PATH}`;
}

function readStoredToken(): StoredToken | null {
  try {
    const raw = sessionStorage.getItem(SS_TOKEN);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredToken;
    if (!parsed?.accessToken || !Number.isFinite(parsed.expiresAt)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function tokenIsValid(token: StoredToken | null): token is StoredToken {
  return Boolean(token && token.expiresAt - EXPIRY_SKEW_MS > Date.now());
}

/** Érvényes access token vagy null (lejárt token esetén az állapot is frissül). */
export function getSpotifyAccessToken(): string | null {
  const token = readStoredToken();
  if (tokenIsValid(token)) return token.accessToken;
  if (token) {
    sessionStorage.removeItem(SS_TOKEN);
    spotifyState.connected = false;
    spotifyState.ready = false;
    spotifyState.status = 'A Spotify munkamenet lejárt – csatlakozz újra';
  }
  return null;
}

function refreshConnectedFlag() {
  const token = getSpotifyAccessToken();
  spotifyState.connected = token != null;
  if (token) {
    if (!spotifyState.ready && !spotifyState.error) spotifyState.status = 'Csatlakoztatva – lejátszó indul…';
  } else if (!spotifyState.error && !spotifyState.status.includes('lejárt')) {
    spotifyState.status = spotifyState.configured
      ? 'Nincs csatlakoztatva – Spotify Premium fiók kell'
      : 'Nincs csatlakoztatva';
  }
}

/* ----------------------------------------------------------------- config */

export async function loadSpotifyConfig(eventId: number): Promise<void> {
  try {
    const response = await api.get('/ap/spotify/config', {
      params: { eventId },
      skipErrorNotify: true,
    });
    if (readApiReturnValue(response.data) < 0) {
      throw new Error(readApiReturnDescription(response.data) || 'A Spotify beállítás nem érhető el.');
    }
    const payload = unwrapApiPayload(response.data);
    const clientId = String(pick(payload, 'ClientId', 'clientId') ?? '').trim();
    const flag = pick(payload, 'Configured', 'IsConfigured', 'Enabled', 'IsEnabled');
    const scopesRaw = pick(payload, 'Scopes', 'scopes', 'Scope');
    spotifyState.clientId = clientId;
    spotifyState.configured = clientId !== '' && flag !== false;
    if (Array.isArray(scopesRaw) && scopesRaw.length) {
      spotifyState.scopes = scopesRaw.map((scope) => String(scope)).join(' ');
    } else if (typeof scopesRaw === 'string' && scopesRaw.trim()) {
      spotifyState.scopes = scopesRaw.trim().replace(/,/g, ' ');
    }
    spotifyState.error = '';
  } catch (error) {
    spotifyState.clientId = '';
    spotifyState.configured = false;
    spotifyState.error = readAxiosErrorMessage(error, 'A Spotify beállítás nem érhető el.');
  } finally {
    spotifyState.configLoaded = true;
    if (!spotifyState.configured && !spotifyState.error) {
      spotifyState.status = 'A Spotify nincs beállítva ennél az eseménynél';
    } else if (spotifyState.error) {
      spotifyState.status = spotifyState.error;
    }
    refreshConnectedFlag();
  }
}

/* ------------------------------------------------------------ PKCE connect */

/** Átirányít a Spotify engedélyező oldalra (PKCE S256). */
export async function startSpotifyConnect(eventId: number, returnPath: string): Promise<void> {
  if (!spotifyState.configured || !spotifyState.clientId) {
    throw new Error('A Spotify nincs beállítva ennél az eseménynél.');
  }
  spotifyState.connecting = true;
  spotifyState.error = '';
  spotifyState.status = 'Átirányítás a Spotify-hoz…';
  const verifier = randomString(96);
  const challenge = await challengeFor(verifier);
  const state = randomString(24);
  const redirectUri = spotifyRedirectUri();
  const session: PkceSession = { verifier, state, eventId, returnPath, redirectUri };
  sessionStorage.setItem(SS_PKCE, JSON.stringify(session));

  const url = new URL(SPOTIFY_AUTH_URL);
  url.search = new URLSearchParams({
    client_id: spotifyState.clientId,
    response_type: 'code',
    redirect_uri: redirectUri,
    code_challenge_method: 'S256',
    code_challenge: challenge,
    state,
    scope: spotifyState.scopes,
  }).toString();
  window.location.assign(url.toString());
}

export type SpotifyCallbackResult = { ok: true; returnPath: string } | { ok: false; message: string; returnPath: string };

/** A `/spotify-callback` oldal hívja: ellenőrzi a state-et és kicseréli a kódot a backenden. */
export async function completeSpotifyCallback(query: Record<string, unknown>): Promise<SpotifyCallbackResult> {
  let session: PkceSession | null = null;
  try {
    const raw = sessionStorage.getItem(SS_PKCE);
    session = raw ? (JSON.parse(raw) as PkceSession) : null;
  } catch {
    session = null;
  }
  sessionStorage.removeItem(SS_PKCE);
  const fallbackPath = session?.returnPath || '/';
  const first = (value: unknown) => String(Array.isArray(value) ? value[0] ?? '' : value ?? '');

  const err = first(query.error);
  if (err) {
    const message = err === 'access_denied' ? 'A Spotify hozzáférést elutasítottad.' : `Spotify hiba: ${err}`;
    spotifyState.connecting = false;
    spotifyState.error = message;
    spotifyState.status = message;
    return { ok: false, message, returnPath: fallbackPath };
  }
  const code = first(query.code);
  const state = first(query.state);
  if (!session || !code || !state || state !== session.state) {
    const message = 'A Spotify csatlakozás érvénytelen vagy lejárt. Próbáld újra a DJ pultról.';
    spotifyState.connecting = false;
    return { ok: false, message, returnPath: fallbackPath };
  }

  try {
    const response = await api.post(
      '/ap/spotify/token',
      {
        EventId: session.eventId,
        Code: code,
        RedirectUri: session.redirectUri,
        CodeVerifier: session.verifier,
      },
      { skipErrorNotify: true }
    );
    if (readApiReturnValue(response.data) < 0) {
      throw new Error(readApiReturnDescription(response.data) || 'A Spotify token csere sikertelen.');
    }
    const payload = unwrapApiPayload(response.data);
    const accessToken = String(pick(payload, 'AccessToken', 'accessToken', 'access_token') ?? '').trim();
    if (!accessToken) throw new Error('A Spotify token csere sikertelen.');
    const expiresIn = Number(pick(payload, 'ExpiresIn', 'expiresIn', 'expires_in')) || 3600;
    const expiresAtRaw = pick(payload, 'ExpiresAt', 'ExpiresAtUtc', 'expiresAt');
    const parsedExpiry = expiresAtRaw ? Date.parse(String(expiresAtRaw)) : NaN;
    const refreshToken = String(pick(payload, 'RefreshToken', 'refreshToken', 'refresh_token') ?? '').trim();
    const stored: StoredToken = {
      accessToken,
      expiresAt: Number.isFinite(parsedExpiry) ? parsedExpiry : Date.now() + expiresIn * 1000,
      ...(refreshToken ? { refreshToken } : {}),
    };
    sessionStorage.setItem(SS_TOKEN, JSON.stringify(stored));
    spotifyState.connecting = false;
    spotifyState.error = '';
    spotifyState.premiumHint = false;
    refreshConnectedFlag();
    return { ok: true, returnPath: session.returnPath };
  } catch (error) {
    const message = readAxiosErrorMessage(error, 'A Spotify token csere sikertelen.');
    spotifyState.connecting = false;
    spotifyState.error = message;
    spotifyState.status = message;
    return { ok: false, message, returnPath: session.returnPath };
  }
}

export function disconnectSpotify() {
  sessionStorage.removeItem(SS_TOKEN);
  try {
    player?.disconnect();
  } catch {
    /* már lezárva */
  }
  player = null;
  playerStarting = null;
  spotifyState.connected = false;
  spotifyState.ready = false;
  spotifyState.deviceId = '';
  spotifyState.status = 'Nincs csatlakoztatva';
}

/* --------------------------------------------------------------------- SDK */

function loadSdk(): Promise<void> {
  if (window.Spotify?.Player) return Promise.resolve();
  if (sdkReady) return sdkReady;
  sdkReady = new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error('A Spotify lejátszó nem töltődött be.')), 15000);
    const previous = window.onSpotifyWebPlaybackSDKReady;
    window.onSpotifyWebPlaybackSDKReady = () => {
      window.clearTimeout(timer);
      previous?.();
      resolve();
    };
    const script = document.createElement('script');
    script.src = SPOTIFY_SDK_URL;
    script.async = true;
    script.onerror = () => {
      window.clearTimeout(timer);
      reject(new Error('A Spotify lejátszó nem töltődött be.'));
    };
    document.head.appendChild(script);
  });
  const pending = sdkReady;
  pending.catch(() => {
    if (sdkReady === pending) sdkReady = null;
  });
  return pending;
}

function failSpotify(message: string, premium = false) {
  spotifyState.error = message;
  spotifyState.status = message;
  if (premium) spotifyState.premiumHint = true;
}

type SdkState = {
  paused: boolean;
  position: number;
  duration: number;
  track_window?: {
    current_track?: { id?: string | null } | null;
    previous_tracks?: Array<{ id?: string | null }>;
  };
};

let lastPlayback: { positionMs: number; durationMs: number; paused: boolean; trackId: string | null; at: number } | null =
  null;

/** Spotify lejátszási idő (extrapolálva a legutóbbi SDK állapotból) – null, ha nem ismert / más számra vonatkozik. */
export function getSpotifyProgress(): { positionSec: number; durationSec: number } | null {
  const snap = lastPlayback;
  if (!snap || !requestedTrackId || snap.trackId !== requestedTrackId || snap.durationMs <= 0) return null;
  const elapsed = snap.paused ? 0 : performance.now() - snap.at;
  const positionMs = Math.min(snap.durationMs, Math.max(0, snap.positionMs + elapsed));
  return { positionSec: positionMs / 1000, durationSec: snap.durationMs / 1000 };
}

function onPlayerState(state: SdkState | null) {
  if (state) {
    lastPlayback = {
      positionMs: state.position,
      durationMs: state.duration,
      paused: state.paused,
      trackId: state.track_window?.current_track?.id ?? null,
      at: performance.now(),
    };
  }
  if (!state || !listener) return;
  const currentId = state.track_window?.current_track?.id ?? null;
  const previousIds = (state.track_window?.previous_tracks ?? []).map((track) => track.id);
  if (requestedTrackId && currentId === requestedTrackId && !state.paused) sawTrackStart = true;
  // Klasszikus "vége" jel: megállt, pozíció 0, és a kért szám már az előzmények között van.
  const ended =
    sawTrackStart &&
    state.paused &&
    state.position === 0 &&
    requestedTrackId !== '' &&
    previousIds.includes(requestedTrackId);
  if (ended) sawTrackStart = false;
  listener({
    paused: state.paused,
    positionMs: state.position,
    durationMs: state.duration,
    trackId: currentId,
    ended,
  });
}

/** Elindítja (egyszer) a Web Playback SDK lejátszót. Csatlakoztatott tokent igényel. */
export async function ensureSpotifyPlayer(): Promise<void> {
  if (player && spotifyState.ready) return;
  if (playerStarting) return playerStarting;
  if (!getSpotifyAccessToken()) {
    throw new Error('A Spotify nincs csatlakoztatva. Használd a „Csatlakozás” gombot.');
  }
  playerStarting = (async () => {
    spotifyState.status = 'Spotify lejátszó indul…';
    await loadSdk();
    if (!window.Spotify) throw new Error('A Spotify lejátszó nem töltődött be.');
    const instance = new window.Spotify.Player({
      name: PLAYER_NAME,
      volume: spotifyVolume,
      getOAuthToken: (cb) => cb(getSpotifyAccessToken() ?? ''),
    });
    player = instance;

    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error('A Spotify lejátszó nem válaszol.')), 15000);
      instance.addListener('ready', ({ device_id }: { device_id: string }) => {
        window.clearTimeout(timer);
        spotifyState.deviceId = device_id;
        spotifyState.ready = true;
        spotifyState.error = '';
        spotifyState.premiumHint = false;
        spotifyState.status = `Csatlakoztatva · ${PLAYER_NAME}`;
        resolve();
      });
      instance.addListener('not_ready', () => {
        spotifyState.ready = false;
        spotifyState.status = 'A Spotify lejátszó offline';
      });
      instance.addListener('initialization_error', ({ message }: { message: string }) => {
        window.clearTimeout(timer);
        failSpotify(`A Spotify lejátszó nem indítható: ${message}`);
        reject(new Error(spotifyState.error));
      });
      instance.addListener('authentication_error', () => {
        window.clearTimeout(timer);
        sessionStorage.removeItem(SS_TOKEN);
        spotifyState.connected = false;
        spotifyState.ready = false;
        failSpotify('A Spotify hitelesítés lejárt – csatlakozz újra');
        reject(new Error(spotifyState.error));
      });
      instance.addListener('account_error', () => {
        window.clearTimeout(timer);
        failSpotify(PREMIUM_NOTE, true);
        reject(new Error(PREMIUM_NOTE));
      });
      instance.addListener('playback_error', ({ message }: { message: string }) => {
        const text = /premium/i.test(message) ? PREMIUM_NOTE : `Spotify lejátszási hiba: ${message}`;
        failSpotify(text, /premium/i.test(message));
      });
      instance.addListener('player_state_changed', (state: SdkState | null) => onPlayerState(state));
      void instance.connect().then((ok) => {
        if (!ok) {
          window.clearTimeout(timer);
          failSpotify('A Spotify lejátszó nem tudott csatlakozni.');
          reject(new Error(spotifyState.error));
        }
      });
    });
  })();
  try {
    await playerStarting;
  } catch (error) {
    try {
      player?.disconnect();
    } catch {
      /* */
    }
    player = null;
    throw error;
  } finally {
    playerStarting = null;
  }
}

/** Felhasználói gesztusból hívandó (autoplay policy) – hiba esetén nem dob. */
export function activateSpotifyElement() {
  try {
    void player?.activateElement?.();
  } catch {
    /* */
  }
}

export function setSpotifyListener(fn: ((event: SpotifyPlayerEvent) => void) | null) {
  listener = fn;
}

/* ---------------------------------------------------------------- playback */

async function spotifyFetch(path: string, init: RequestInit): Promise<Response> {
  const token = getSpotifyAccessToken();
  if (!token) throw new Error('A Spotify munkamenet lejárt – csatlakozz újra.');
  return fetch(`${SPOTIFY_API}${path}`, {
    ...init,
    headers: { ...(init.headers || {}), Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
  });
}

export async function playSpotifyTrack(trackId: string): Promise<void> {
  await ensureSpotifyPlayer();
  requestedTrackId = trackId;
  sawTrackStart = false;
  lastPlayback = null;
  activateSpotifyElement();
  try {
    await player?.setVolume(spotifyVolume);
  } catch {
    /* nem kritikus */
  }
  const response = await spotifyFetch(`/me/player/play?device_id=${encodeURIComponent(spotifyState.deviceId)}`, {
    method: 'PUT',
    body: JSON.stringify({ uris: [`spotify:track:${trackId}`] }),
  });
  if (response.ok || response.status === 204) return;
  if (response.status === 401) {
    sessionStorage.removeItem(SS_TOKEN);
    spotifyState.connected = false;
    spotifyState.ready = false;
    failSpotify('A Spotify hitelesítés lejárt – csatlakozz újra');
    throw new Error(spotifyState.error);
  }
  if (response.status === 403) {
    failSpotify(PREMIUM_NOTE, true);
    throw new Error(PREMIUM_NOTE);
  }
  if (response.status === 404) {
    // Az eszköz eltűnt a Spotify oldalán – újraindítjuk a lejátszót a következő próbához.
    spotifyState.ready = false;
    try {
      player?.disconnect();
    } catch {
      /* */
    }
    player = null;
    throw new Error('A Spotify lejátszó eszköz nem található. Próbáld újra.');
  }
  throw new Error(`A Spotify lejátszás nem indult el (HTTP ${response.status}).`);
}

export async function pauseSpotify(): Promise<void> {
  try {
    await player?.pause();
  } catch {
    /* */
  }
}

export async function resumeSpotify(): Promise<void> {
  try {
    await player?.resume();
  } catch {
    /* */
  }
}

/** Leállítás: szünet + a "kért szám" törlése, hogy ne váltson ki vége-eseményt. */
export async function stopSpotify(): Promise<void> {
  requestedTrackId = '';
  sawTrackStart = false;
  lastPlayback = null;
  await pauseSpotify();
}

export function setSpotifyVolume(volume: number) {
  spotifyVolume = Math.min(1, Math.max(0, volume));
  try {
    void player?.setVolume(spotifyVolume);
  } catch {
    /* */
  }
}

export function isSpotifyUsable(): boolean {
  return getSpotifyAccessToken() != null;
}

/** Oldalbetöltéskor / visszatéréskor: a token állapotának szinkronja. */
export function syncSpotifyConnection() {
  refreshConnectedFlag();
}

export function teardownSpotifyPlayer() {
  listener = null;
  lastPlayback = null;
  requestedTrackId = '';
  sawTrackStart = false;
  try {
    player?.disconnect();
  } catch {
    /* */
  }
  player = null;
  playerStarting = null;
  spotifyState.ready = false;
  spotifyState.deviceId = '';
  refreshConnectedFlag();
}
