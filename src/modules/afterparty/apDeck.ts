import { reactive, watch } from 'vue';
import * as Tone from 'tone';
import { isWorkerDownloadItem, playableHttpUrl } from './apState';
import { AP_HIDE_YT_UI } from './apFlags';
import {
  getSpotifyProgress,
  isSpotifyUsable,
  pauseSpotify,
  playSpotifyTrack,
  resumeSpotify,
  setSpotifyListener,
  setSpotifyVolume,
  spotifyState,
  stopSpotify,
} from './apSpotify';
import type { ApSetlistItem } from './types';

/*
 * Kétdeckes (A/B) lejátszómotor valódi crossfaderrel.
 *
 *  Local:    Tone.Player → voice gain → deck trim → deck xf gain ─┬→ master gain → kimenet
 *                                                                 └→ deck VU meter
 *  YouTube:  deckenként egy iframe lejátszó, a hangerő a crossfader/trim/master szorzata (setVolume).
 *  Spotify:  EGYETLEN Web Playback SDK példány van → best effort:
 *            - Spotify ↔ Local/YouTube átúszás valódi átfedéssel megy (a Spotify hangerőt a crossfader viszi),
 *            - Spotify → Spotify nem fedhet át (egy lejátszó, egy szám): kimenő hang lehalkul (crossfade/2),
 *              számcsere, majd a bejövő felhalkul (crossfade/2).
 *
 * A setlistben továbbra is egyetlen „Playing” sor van: az mindig a `mixState.primaryDeck` decken szól
 * (a bejövő deck az átúszás kezdetén primary lesz, a kimenő deck az átúszás végén felszabadul).
 */

export type DeckKind = 'local' | 'youtube' | 'spotify' | 'text' | 'missing';
export type DeckId = 'a' | 'b';
export type DeckPlayMode = 'play' | 'cue' | 'crossfade';
export type SlotPhase = 'idle' | 'loading' | 'cued' | 'playing' | 'paused' | 'blocked' | 'error';

export const DECK_IDS: readonly DeckId[] = ['a', 'b'];
const otherDeck = (id: DeckId): DeckId => (id === 'a' ? 'b' : 'a');

/** A „fő” deck összegzett állapota (a setlist now-playing sorát hordozó deck tükre). */
export const deckState = reactive({
  phase: 'idle' as 'idle' | 'loading' | 'playing' | 'paused' | 'blocked' | 'error',
  message: '',
  kind: null as DeckKind | null,
  volume: 0.85,
  itemId: null as number | null,
  paused: false,
});

export interface DeckSlotState {
  phase: SlotPhase;
  kind: DeckKind | null;
  itemId: number | null;
  title: string;
  artist: string;
  message: string;
  paused: boolean;
  /** A helyi (http) hang URL-je, amellyel a deck előkészült (blokkolt/nem helyi forrásnál null). */
  sourceUrl: string | null;
  /** Mióta tölt a deck (Date.now(), 0 = nem tölt) – a „Betöltés… N mp” kijelzéshez. */
  loadingSince: number;
  /** Aktuális letöltési próba (1..3), 0 = nincs folyamatban. */
  attempt: number;
}

function blankSlot(): DeckSlotState {
  return {
    phase: 'idle',
    kind: null,
    itemId: null,
    title: '',
    artist: '',
    message: '',
    paused: false,
    sourceUrl: null,
    loadingSince: 0,
    attempt: 0,
  };
}

/** Deckenkénti állapot (A/B). */
export const deckSlots = reactive<Record<DeckId, DeckSlotState>>({ a: blankSlot(), b: blankSlot() });

/** Keverő állapot: crossfader 0 = A, 1 = B. A DjDeskPage ezt köti a UI-ra (kétirányú). */
export const mixState = reactive({
  crossfader: 0,
  /** Hallhatóan domináns deck (átúszás alatt a nagyobb súlyú). */
  activeDeck: 'a' as DeckId,
  /** A setlist now-playing sort hordozó deck. */
  primaryDeck: 'a' as DeckId,
  crossfading: false,
  trim: { a: 1, b: 1 } as Record<DeckId, number>,
});

type YtPlayer = {
  playVideo: () => void;
  pauseVideo: () => void;
  stopVideo: () => void;
  loadVideoById: (id: string) => void;
  cueVideoById: (id: string) => void;
  setVolume: (volume: number) => void;
  destroy: () => void;
  mute: () => void;
  getCurrentTime?: () => number;
  getDuration?: () => number;
};

type YtEvent = { data: number; target: YtPlayer };

declare global {
  interface Window {
    YT?: {
      Player: new (el: HTMLElement | string, options: Record<string, unknown>) => YtPlayer;
      PlayerState: { ENDED: number };
    };
    onYouTubeIframeAPIReady?: () => void;
  }
}

type LocalVoice = {
  player: Tone.Player;
  gain: Tone.Gain;
  itemId: number;
};

interface DeckRuntime {
  /** Minden újrahasznosításkor nő – a késő aszinkron visszahívások ezzel dobják el magukat. */
  generation: number;
  item: ApSetlistItem | null;
  voice: LocalVoice | null;
  yt: YtPlayer | null;
  ytHost: HTMLElement | null;
  ytCreating: Promise<YtPlayer> | null;
  ytHidden: HTMLDivElement | null;
  ytVol: number;
  startedAt: number;
  offsetSec: number;
  endTimer: number;
  /** A setlist tétel megadott hossza – tartalék, amíg a forrás nem jelent pontos időtartamot. */
  durationHintSec: number;
  endedHandler: (() => void) | null;
  /** A korai (átúszás előtti) auto-advance már elsült. */
  advanceFired: boolean;
  launching: boolean;
  prepared: Promise<boolean> | null;
  vuSmooth: number;
  silentMs: number;
}

function makeRuntime(): DeckRuntime {
  return {
    generation: 0,
    item: null,
    voice: null,
    yt: null,
    ytHost: null,
    ytCreating: null,
    ytHidden: null,
    ytVol: -1,
    startedAt: 0,
    offsetSec: 0,
    endTimer: 0,
    durationHintSec: 0,
    endedHandler: null,
    advanceFired: false,
    launching: false,
    prepared: null,
    vuSmooth: 0,
    silentMs: 0,
  };
}

const rt: Record<DeckId, DeckRuntime> = { a: makeRuntime(), b: makeRuntime() };

interface DeckAudio {
  trim: Tone.Gain;
  xf: Tone.Gain;
  meter: Tone.Meter;
}

let output: Tone.Gain | null = null;
let masterMeter: Tone.Meter | null = null;
let audio: Record<DeckId, DeckAudio> | null = null;

/** Melyik deck birtokolja az (egyetlen) Spotify lejátszót. */
let spotifyOwner: DeckId | null = null;
/** Spotify → Spotify váltásnál a kimenő/bejövő hang külön lehalkítása (0..1). */
let spotifyDuck = 1;
let spotifyTweenId = 0;
let lastSpotifyVol = -1;

let ytPreload: YtPlayer | null = null;
let ytPreloadHost: HTMLDivElement | null = null;
let prefetchVideoId = '';
let ytReady: Promise<void> | null = null;

/** Session CrossfadeSeconds (store.crossfadeSeconds) – az automatikus átúszás hossza. */
let crossfadeSec = 6;
/** Ennyivel az átúszási idő előtt indul a következő szám (a store-roundtrip késését fedezi). */
const ADVANCE_LEAD_SEC = 0.8;
let nextProvider: (() => boolean) | null = null;

/* ------------------------------------------------------------------ helpers */

function clamp01(value: number): number {
  return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
}

function finite(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function masterVolume(): number {
  return clamp01(deckState.volume);
}

/** Egyenlő teljesítményű (constant-power) crossfade görbe. */
function crossfadeWeights(xf: number): Record<DeckId, number> {
  const x = clamp01(xf);
  return { a: Math.cos((x * Math.PI) / 2), b: Math.sin((x * Math.PI) / 2) };
}

function sideOf(id: DeckId): number {
  return id === 'a' ? 0 : 1;
}

function isAudible(phase: SlotPhase): boolean {
  return phase === 'playing' || phase === 'paused';
}

function isBusy(id: DeckId): boolean {
  const phase = deckSlots[id].phase;
  return phase === 'playing' || phase === 'paused' || phase === 'loading';
}

/** Mester tükör: a primary deck állapota (ha az üres, a még szóló másik deck). */
function syncMaster() {
  const primary = mixState.primaryDeck;
  let slot = deckSlots[primary];
  if (slot.phase === 'idle' || slot.phase === 'cued') {
    const other = deckSlots[otherDeck(primary)];
    if (isAudible(other.phase)) slot = other;
  }
  deckState.phase = slot.phase === 'cued' ? 'idle' : slot.phase;
  deckState.kind = slot.kind;
  deckState.message = slot.message;
  deckState.itemId = slot.itemId;
  deckState.paused = slot.paused;
}

watch([deckSlots, () => mixState.primaryDeck], syncMaster, { deep: true, flush: 'sync' });

/* ------------------------------------------------------------------ audio graph */

function buildDeckAudio(id: DeckId, bus: Tone.Gain): DeckAudio {
  const trim = new Tone.Gain(clamp01(mixState.trim[id]));
  const xf = new Tone.Gain(crossfadeWeights(mixState.crossfader)[id]);
  const meter = new Tone.Meter({ smoothing: 0.8 });
  trim.connect(xf);
  xf.connect(bus);
  xf.connect(meter);
  return { trim, xf, meter };
}

function ensureAudio(): Record<DeckId, DeckAudio> {
  if (!output || !audio) {
    output = new Tone.Gain(masterVolume());
    // A master kimenetre kötött analizátor adja a keverőpult master VU szintjét.
    masterMeter = new Tone.Meter({ smoothing: 0.8 });
    output.connect(masterMeter);
    output.toDestination();
    audio = { a: buildDeckAudio('a', output), b: buildDeckAudio('b', output) };
  }
  return audio;
}

function ytVolumeFor(id: DeckId): number {
  const w = crossfadeWeights(mixState.crossfader)[id];
  return Math.round(masterVolume() * clamp01(mixState.trim[id]) * w * 100);
}

function setYtVolumeNow(id: DeckId) {
  const r = rt[id];
  if (!r.yt) return;
  const v = ytVolumeFor(id);
  r.ytVol = v;
  try {
    r.yt.setVolume(v);
  } catch {
    /* iframe még nem kész */
  }
}

function refreshActiveDeck() {
  const live = DECK_IDS.filter((id) => isBusy(id));
  let next = mixState.primaryDeck;
  if (live.length === 1) next = live[0];
  else if (live.length === 2) {
    const w = crossfadeWeights(mixState.crossfader);
    next = w.a >= w.b ? 'a' : 'b';
  }
  if (mixState.activeDeck !== next) mixState.activeDeck = next;
}

/** A crossfader / trim / master hangerő összes forrásra (Tone, YouTube, Spotify) érvényesítése. */
function applyMix() {
  const w = crossfadeWeights(mixState.crossfader);
  const vol = masterVolume();
  output?.gain.rampTo(vol, 0.05);
  for (const id of DECK_IDS) {
    const trim = clamp01(mixState.trim[id]);
    const a = audio?.[id];
    if (a) {
      a.xf.gain.rampTo(w[id], 0.04);
      a.trim.gain.rampTo(trim, 0.04);
    }
    const r = rt[id];
    if (r.yt && deckSlots[id].kind === 'youtube') {
      const v = Math.round(vol * trim * w[id] * 100);
      if (v !== r.ytVol) {
        r.ytVol = v;
        try {
          r.yt.setVolume(v);
        } catch {
          /* iframe még nem kész */
        }
      }
    }
  }
  if (spotifyOwner) {
    const v = vol * clamp01(mixState.trim[spotifyOwner]) * w[spotifyOwner] * spotifyDuck;
    if (Math.abs(v - lastSpotifyVol) > 0.004 || v === 0) {
      lastSpotifyVol = v;
      setSpotifyVolume(v);
    }
  }
  refreshActiveDeck();
}

export function primeDeck() {
  void Tone.start();
}

export function setDeckVolume(volume: number) {
  deckState.volume = clamp01(volume);
  applyMix();
}

/** Deck gain fader (0..1) – a crossfader súlyra és a master hangerőre szorzódik. Deck nélkül a primary deckre. */
export function setDeckTrim(trim: number, deck?: DeckId) {
  mixState.trim[deck ?? mixState.primaryDeck] = clamp01(Number.isFinite(trim) ? trim : 1);
  applyMix();
}

/** Az automatikus átúszás hossza (session CrossfadeSeconds). */
export function setDeckCrossfadeSeconds(seconds: number) {
  crossfadeSec = Math.max(0, Number(seconds) || 0);
}

/**
 * Megmondja, van-e következő várakozó szám (és aktív-e a session). Ha igen, a primary deck vége előtt
 * `crossfadeSeconds`-szal elindul az átúszás (az `onEnded` hívódik); különben a természetes végén.
 */
export function setDeckNextProvider(fn: (() => boolean) | null) {
  nextProvider = fn;
}

/* ------------------------------------------------------------------ crossfader ramp + ticker */

interface Ramp {
  from: number;
  to: number;
  startMs: number;
  durMs: number;
  outgoing: DeckId | null;
  incoming: DeckId;
}

let ramp: Ramp | null = null;
let ticker = 0;
let lastTickMs = 0;

function cancelRamp() {
  ramp = null;
  mixState.crossfading = false;
}

/** Kézi crossfader mozgatás – megszakítja az automatikus átúszást. */
export function setCrossfader(value: number) {
  cancelRamp();
  mixState.crossfader = clamp01(value);
  applyMix();
}

function snapCrossfaderTo(id: DeckId) {
  cancelRamp();
  mixState.crossfader = sideOf(id);
  applyMix();
}

function beginRamp(incoming: DeckId, outgoing: DeckId | null, seconds: number) {
  const to = sideOf(incoming);
  const from = mixState.crossfader;
  if (Math.abs(from - to) < 0.001 || seconds <= 0.05) {
    cancelRamp();
    mixState.crossfader = to;
    applyMix();
    if (outgoing && outgoing !== mixState.primaryDeck) releaseDeck(outgoing, 0.08);
    return;
  }
  ramp = { from, to, startMs: performance.now(), durMs: seconds * 1000, outgoing, incoming };
  mixState.crossfading = true;
  ensureTicker();
}

function completeRamp() {
  const done = ramp;
  ramp = null;
  mixState.crossfading = false;
  if (done) mixState.crossfader = done.to;
  applyMix();
  const out = done?.outgoing;
  // Az átúszás végén a kimenő deck némán áll – felszabadítjuk.
  if (out && out !== mixState.primaryDeck && isAudible(deckSlots[out].phase)) releaseDeck(out, 0.08);
}

function ensureTicker() {
  if (ticker) return;
  lastTickMs = 0;
  ticker = window.setInterval(tick, 40);
}

function stopTicker() {
  if (ticker) window.clearInterval(ticker);
  ticker = 0;
}

function deckProgressOf(id: DeckId): DeckProgress {
  return getDeckProgress(id);
}

function autoAdvanceCheck() {
  const id = mixState.primaryDeck;
  const slot = deckSlots[id];
  const r = rt[id];
  if (slot.phase !== 'playing' || slot.paused || !r.endedHandler || r.advanceFired) return;
  if (crossfadeSec < 0.5 || !nextProvider?.()) return;
  const p = deckProgressOf(id);
  if (!p.durationSec || p.durationSec < crossfadeSec * 2 + 2) return;
  if (p.durationSec - p.positionSec <= crossfadeSec + ADVANCE_LEAD_SEC) {
    r.advanceFired = true;
    const handler = r.endedHandler;
    r.endedHandler = null;
    handler();
  }
}

/** A nem primary (kimenő) deck, ha a kézi fader miatt tartósan néma, nem foglalja tovább az erőforrást. */
function releaseSilentOutgoing(dtMs: number) {
  const w = crossfadeWeights(mixState.crossfader);
  for (const id of DECK_IDS) {
    const r = rt[id];
    if (id === mixState.primaryDeck || ramp || deckSlots[id].phase !== 'playing' || w[id] > 0.004) {
      r.silentMs = 0;
      continue;
    }
    r.silentMs += dtMs;
    if (r.silentMs > 2000) releaseDeck(id, 0.05);
  }
}

function tick() {
  const now = performance.now();
  const dt = lastTickMs ? now - lastTickMs : 40;
  lastTickMs = now;
  if (ramp) {
    const t = clamp01((now - ramp.startMs) / ramp.durMs);
    mixState.crossfader = ramp.from + (ramp.to - ramp.from) * t;
    applyMix();
    if (t >= 1) completeRamp();
  }
  autoAdvanceCheck();
  releaseSilentOutgoing(dt);
  if (!ramp && !DECK_IDS.some((id) => deckSlots[id].phase === 'playing' || deckSlots[id].phase === 'loading')) {
    stopTicker();
  }
}

/* ------------------------------------------------------------------ VU */

function dbToLevel(db: number): number {
  return Number.isFinite(db) ? Math.min(1, Math.max(0, (db + 40) / 40)) : 0;
}

function meterDb(meter: Tone.Meter | null | undefined): number {
  const raw = meter?.getValue();
  return Array.isArray(raw) ? Math.max(...raw) : (raw ?? -Infinity);
}

function smoothVu(prev: number, target: number): number {
  // Gyors felfutás, lassú lecsengés (VU jelleg).
  const next = target > prev ? target : prev * 0.86 + target * 0.14;
  return next < 0.005 ? 0 : next;
}

function simulatedLevel(factor: number): number {
  const t = performance.now();
  const wobble = 0.55 + 0.25 * Math.abs(Math.sin(t / 210)) + 0.12 * Math.random();
  return Math.min(1, wobble * Math.min(1, factor * 1.15));
}

export interface DeckVuLevels {
  master: number;
  a: number;
  b: number;
}

let masterVuSmooth = 0;

/**
 * Master + deckenkénti VU (0..1). Helyi (Tone) hangnál a deck/master mérőből jön;
 * YouTube/Spotify hang nem érhető el Web Audio-ban, ott szimulált, a hangerővel skálázott szint látszik.
 * Képkockánként egyszer hívandó (a simítás állapotos).
 */
export function getDeckVuLevels(): DeckVuLevels {
  const w = crossfadeWeights(mixState.crossfader);
  const vol = masterVolume();
  const result: DeckVuLevels = { master: 0, a: 0, b: 0 };
  let masterTarget = 0;
  let anyLocal = false;
  for (const id of DECK_IDS) {
    const slot = deckSlots[id];
    const r = rt[id];
    let target = 0;
    if (slot.phase === 'playing' && !slot.paused) {
      if (slot.kind === 'local') {
        anyLocal = true;
        const db = meterDb(audio?.[id].meter) + 20 * Math.log10(Math.max(vol, 0.0001));
        target = dbToLevel(db);
      } else if (slot.kind === 'youtube' || slot.kind === 'spotify') {
        const duck = slot.kind === 'spotify' ? spotifyDuck : 1;
        target = simulatedLevel(vol * clamp01(mixState.trim[id]) * w[id] * duck);
        masterTarget = Math.max(masterTarget, target);
      }
    }
    r.vuSmooth = smoothVu(r.vuSmooth, target);
    result[id] = r.vuSmooth;
  }
  if (anyLocal) masterTarget = Math.max(masterTarget, dbToLevel(meterDb(masterMeter)));
  masterVuSmooth = smoothVu(masterVuSmooth, masterTarget);
  result.master = masterVuSmooth;
  return result;
}

/** Legacy: master VU szint 0..1. */
export function getDeckVuLevel(): number {
  return getDeckVuLevels().master;
}

/* ------------------------------------------------------------------ progress / seek */

export interface DeckProgress {
  positionSec: number;
  /** 0 = ismeretlen */
  durationSec: number;
  /** Csak helyi (Local blob) hangnál igaz. */
  canSeek: boolean;
}

const IDLE_PROGRESS: DeckProgress = { positionSec: 0, durationSec: 0, canSeek: false };

function localDuration(id: DeckId): number {
  const r = rt[id];
  const buffered = r.voice?.player.loaded ? finite(r.voice.player.buffer.duration) : 0;
  return buffered || r.durationHintSec;
}

function localPosition(id: DeckId): number {
  const r = rt[id];
  const slot = deckSlots[id];
  const base =
    slot.paused || slot.phase === 'cued' ? r.offsetSec : r.offsetSec + Math.max(0, Tone.now() - r.startedAt);
  const duration = localDuration(id);
  return Math.max(0, duration ? Math.min(duration, base) : base);
}

/**
 * Egy deck lejátszási pozíciója (alapból a primary deck). Local: Tone idő, YouTube: iframe API,
 * Spotify: SDK állapot. Pollingra szánt (requestAnimationFrame) – nem reaktív.
 */
export function getDeckProgress(deck?: DeckId): DeckProgress {
  const id = deck ?? mixState.primaryDeck;
  const slot = deckSlots[id];
  const r = rt[id];
  if (slot.phase !== 'playing' && slot.phase !== 'paused' && slot.phase !== 'cued') return IDLE_PROGRESS;
  if (slot.kind === 'local' && r.voice) {
    return { positionSec: localPosition(id), durationSec: localDuration(id), canSeek: true };
  }
  if (slot.kind === 'youtube' && r.yt) {
    try {
      const position = finite(r.yt.getCurrentTime?.());
      const duration = finite(r.yt.getDuration?.()) || r.durationHintSec;
      return {
        positionSec: duration ? Math.min(position, duration) : position,
        durationSec: duration,
        canSeek: false,
      };
    } catch {
      return { positionSec: 0, durationSec: r.durationHintSec, canSeek: false };
    }
  }
  if (slot.kind === 'spotify') {
    const spotify = spotifyOwner === id && slot.phase !== 'cued' ? getSpotifyProgress() : null;
    if (spotify) return { ...spotify, canSeek: false };
    return { positionSec: 0, durationSec: r.durationHintSec, canSeek: false };
  }
  return IDLE_PROGRESS;
}

/** Tekerés – csak Local (Tone) hangnál. Cue-zott decken a kezdőpontot állítja. `true`, ha végrehajtódott. */
export function seekDeck(seconds: number, deck?: DeckId): boolean {
  const id = deck ?? mixState.primaryDeck;
  const slot = deckSlots[id];
  const r = rt[id];
  if (slot.kind !== 'local' || !r.voice || !r.voice.player.loaded) return false;
  if (slot.phase !== 'playing' && slot.phase !== 'paused' && slot.phase !== 'cued') return false;
  const duration = localDuration(id);
  if (!duration) return false;
  const target = Math.min(Math.max(0, duration - 0.25), Math.max(0, Number(seconds) || 0));
  if (slot.paused || slot.phase === 'cued') {
    r.offsetSec = target;
    return true;
  }
  try {
    r.voice.player.stop();
  } catch {
    /* már áll */
  }
  r.offsetSec = target;
  r.startedAt = Tone.now() + 0.02;
  try {
    r.voice.player.start(r.startedAt, target);
  } catch {
    slot.phase = 'error';
    slot.message = 'A helyi hang nem tekerhető.';
    return false;
  }
  armEndTimer(id, duration - target);
  return true;
}

/* ------------------------------------------------------------------ end handling */

function clearEndTimer(id: DeckId) {
  const r = rt[id];
  if (r.endTimer) window.clearTimeout(r.endTimer);
  r.endTimer = 0;
}

function armEndTimer(id: DeckId, seconds: number | null | undefined) {
  clearEndTimer(id);
  if (!seconds || seconds <= 0) return;
  rt[id].endTimer = window.setTimeout(() => finishNatural(id), Math.round(seconds * 1000) + 400);
}

/**
 * Természetes számvég. A primary deck `onEnded`-je lép a setlistben (ha az átúszás előtti korai
 * advance még nem sült el); a kimenő (nem primary) deck csak csendben felszabadul.
 */
function finishNatural(id: DeckId) {
  const slot = deckSlots[id];
  const r = rt[id];
  if (slot.paused || slot.phase !== 'playing') return;
  const handler = mixState.primaryDeck === id ? r.endedHandler : null;
  releaseDeck(id, 0.05);
  handler?.();
}

/* ------------------------------------------------------------------ local (Tone) */

function stopLocal(id: DeckId, fadeSec: number) {
  const r = rt[id];
  const current = r.voice;
  r.voice = null;
  if (!current) return;
  const fade = Math.max(0, fadeSec);
  try {
    current.gain.gain.rampTo(0, fade);
  } catch {
    /* már lezárva */
  }
  window.setTimeout(() => {
    try {
      current.player.stop();
    } catch {
      /* már áll */
    }
    current.player.dispose();
    current.gain.dispose();
  }, fade * 1000 + 80);
}

/* ------------------------------------------------------------------ local blob fetch + cache */

/** Egy letöltési próba: ennyi ideig várunk adatra (válaszfejléc / következő darab), utána megszakad. */
const FETCH_STALL_TIMEOUT_MS = 20_000;
/** Egy letöltési próba abszolút felső korlátja (a lassan, de haladó letöltést nem vágjuk le korán). */
const FETCH_ATTEMPT_CAP_MS = 60_000;
/** Késleltetések a próbák előtt: 1. azonnal, 2. 1,5 mp, 3. 4 mp múlva (összesen legfeljebb 3 próba). */
const FETCH_RETRY_DELAYS_MS = [0, 1500, 4000] as const;
const DECODE_TIMEOUT_MS = 45_000;
/** A gyorsítótár legfeljebb ennyi kódolt MP3-at (Blob) tart; a legrégebben használt szorul ki. */
const BLOB_CACHE_MAX = 3;
/** Ennyi idő után a gyorsítótár-bejegyzés elavult (a fájl közben cserélődhetett). */
const BLOB_CACHE_TTL_MS = 30 * 60_000;
/** Sikertelen háttér-előtöltés után ennyi ideig nem próbáljuk újra ugyanazt az URL-t. */
const PREFETCH_FAIL_BACKOFF_MS = 60_000;

function logDeck(level: 'info' | 'warn', message: string, details?: Record<string, unknown>) {
  const line = `[Afterparty deck] ${new Date().toISOString()} ${message}`;
  const fn = level === 'warn' ? console.warn : console.info;
  if (details) fn(line, details);
  else fn(line);
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

class BlobAbortError extends Error {
  constructor() {
    super('A letöltés megszakítva.');
    this.name = 'BlobAbortError';
  }
}

interface CachedBlob {
  blob: Blob;
  bytes: number;
  storedAt: number;
  usedAt: number;
}

/*
 * Kódolt MP3 bájtok (Blob) gyorsítótára – szándékosan NEM a dekódolt PCM (memória). Legfeljebb BLOB_CACHE_MAX
 * bejegyzés; objectURL nem készül (a Blobot közvetlenül dekódoljuk), így kiszoruláskor elég a Map-ből kivenni,
 * a bájtokat a GC engedi el.
 */
const blobCache = new Map<string, CachedBlob>();
/** Reaktív tükör a UI-nak (setlist „Előtöltve” jelvény): a gyorsítótárban lévő URL-ek. */
export const blobCacheState = reactive({ urls: [] as string[] });

function syncBlobCacheState() {
  blobCacheState.urls = [...blobCache.keys()];
}

function dropCachedBlob(url: string) {
  if (blobCache.delete(url)) syncBlobCacheState();
}

function getCachedBlob(url: string): Blob | null {
  const entry = blobCache.get(url);
  if (!entry) return null;
  if (Date.now() - entry.storedAt > BLOB_CACHE_TTL_MS) {
    dropCachedBlob(url);
    return null;
  }
  entry.usedAt = Date.now();
  return entry.blob;
}

function storeBlob(url: string, blob: Blob) {
  const now = Date.now();
  blobCache.set(url, { blob, bytes: blob.size, storedAt: now, usedAt: now });
  while (blobCache.size > BLOB_CACHE_MAX) {
    let oldestUrl: string | null = null;
    let oldestUsed = Infinity;
    for (const [key, entry] of blobCache) {
      if (key !== url && entry.usedAt < oldestUsed) {
        oldestUsed = entry.usedAt;
        oldestUrl = key;
      }
    }
    if (oldestUrl == null) break;
    blobCache.delete(oldestUrl);
    logDeck('info', 'gyorsítótár: kiszorult', { url: oldestUrl });
  }
  syncBlobCacheState();
}

/** Igaz, ha az URL kódolt MP3-ja a gyorsítótárban van (reaktív: computedből is hívható). */
export function isBlobCached(url: string | null | undefined): boolean {
  return Boolean(url) && blobCacheState.urls.includes(String(url));
}

interface InflightDownload {
  promise: Promise<Blob>;
  abort: () => void;
  attempt: number;
  listeners: Set<(attempt: number) => void>;
}

const inflight = new Map<string, InflightDownload>();
const prefetchFailedAt = new Map<string, number>();

/** Egyetlen letöltési próba: válaszfejléc/adat nélkül 20 mp után, összesen 60 mp után megszakad. */
async function downloadBlobAttempt(url: string, outer: AbortSignal): Promise<Blob> {
  const controller = new AbortController();
  const state = { reason: null as 'stall' | 'cap' | 'abort' | null };
  let stallTimer = 0;
  const armStall = () => {
    window.clearTimeout(stallTimer);
    stallTimer = window.setTimeout(() => {
      state.reason = 'stall';
      controller.abort();
    }, FETCH_STALL_TIMEOUT_MS);
  };
  const capTimer = window.setTimeout(() => {
    state.reason = 'cap';
    controller.abort();
  }, FETCH_ATTEMPT_CAP_MS);
  const onOuterAbort = () => {
    state.reason = 'abort';
    controller.abort();
  };
  if (outer.aborted) onOuterAbort();
  else outer.addEventListener('abort', onOuterAbort, { once: true });
  armStall();
  try {
    const response = await fetch(url, { mode: 'cors', signal: controller.signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    armStall();
    const type = response.headers.get('content-type') || 'audio/mpeg';
    const expected = Number(response.headers.get('content-length')) || 0;
    const encoded = Boolean(response.headers.get('content-encoding'));
    const reader = response.body?.getReader();
    let blob: Blob;
    if (!reader) {
      blob = await response.blob();
    } else {
      const chunks: BlobPart[] = [];
      let total = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          chunks.push(value as BlobPart);
          total += value.byteLength;
        }
        armStall();
      }
      blob = new Blob(chunks, { type });
    }
    if (!blob.size) throw new Error('üres válasz');
    if (expected && !encoded && blob.size !== expected) {
      throw new Error(`csonka letöltés (${blob.size}/${expected} bájt)`);
    }
    return blob;
  } catch (error) {
    if (state.reason === 'abort') throw new BlobAbortError();
    if (state.reason === 'stall') throw new Error(`időtúllépés (${FETCH_STALL_TIMEOUT_MS / 1000} mp-ig nem jött adat)`);
    if (state.reason === 'cap') throw new Error(`időtúllépés (${FETCH_ATTEMPT_CAP_MS / 1000} mp alatt nem készült el)`);
    throw error;
  } finally {
    window.clearTimeout(stallTimer);
    window.clearTimeout(capTimer);
    outer.removeEventListener('abort', onOuterAbort);
  }
}

/** Letöltés legfeljebb 3 próbával (0 / 1,5 / 4 mp késleltetés). Ugyanarra az URL-re egyszerre egy letöltés fut. */
function startDownload(url: string, label: string): InflightDownload {
  const controller = new AbortController();
  const entry: InflightDownload = {
    promise: Promise.resolve(new Blob()),
    abort: () => controller.abort(),
    attempt: 0,
    listeners: new Set(),
  };
  entry.promise = (async () => {
    const total = FETCH_RETRY_DELAYS_MS.length;
    let lastError: unknown = null;
    for (let index = 0; index < total; index += 1) {
      const delay = FETCH_RETRY_DELAYS_MS[index];
      if (delay > 0) await sleepMs(delay);
      if (controller.signal.aborted) throw new BlobAbortError();
      entry.attempt = index + 1;
      entry.listeners.forEach((listener) => listener(entry.attempt));
      const startedAt = performance.now();
      logDeck('info', index === 0 ? `letöltés kezdete ${label}` : `újrapróba ${index + 1}/${total} ${label}`, { url });
      try {
        const blob = await downloadBlobAttempt(url, controller.signal);
        logDeck('info', `letöltés vége ${label}`, {
          ms: Math.round(performance.now() - startedAt),
          bytes: blob.size,
          attempt: index + 1,
        });
        storeBlob(url, blob);
        return blob;
      } catch (error) {
        if (controller.signal.aborted || error instanceof BlobAbortError) throw new BlobAbortError();
        lastError = error;
        logDeck('warn', `letöltés hiba ${index + 1}/${total} ${label}`, {
          ms: Math.round(performance.now() - startedAt),
          error: errorText(error),
        });
      }
    }
    throw lastError instanceof Error ? lastError : new Error('A letöltés nem sikerült.');
  })();
  inflight.set(url, entry);
  void entry.promise
    .catch(() => undefined)
    .then(() => {
      if (inflight.get(url) === entry) inflight.delete(url);
    });
  return entry;
}

/** Cache-találat vagy (megosztott) letöltés. A hívó `onAttempt`-tel követheti az aktuális próbát. */
async function ensureBlob(url: string, label: string, onAttempt?: (attempt: number) => void): Promise<Blob> {
  const hit = getCachedBlob(url);
  if (hit) return hit;
  const entry = inflight.get(url) ?? startDownload(url, label);
  if (onAttempt) {
    entry.listeners.add(onAttempt);
    if (entry.attempt > 0) onAttempt(entry.attempt);
  }
  try {
    return await entry.promise;
  } finally {
    if (onAttempt) entry.listeners.delete(onAttempt);
  }
}

/** Kézi „Újra”: a félbehagyott/elakadt letöltést megszakítja, hogy a következő kérés tiszta lappal induljon. */
function abortBlobDownload(url: string | null) {
  if (!url) return;
  const entry = inflight.get(url);
  if (!entry) return;
  inflight.delete(url);
  entry.abort();
}

/** Oldal elhagyásakor: minden letöltés megszakad, a gyorsítótár kiürül. */
export function clearBlobCache() {
  for (const entry of [...inflight.values()]) entry.abort();
  inflight.clear();
  prefetchFailedAt.clear();
  blobCache.clear();
  syncBlobCacheState();
}

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error(message)), ms);
    promise.then(
      (value) => {
        window.clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        window.clearTimeout(timer);
        reject(error);
      }
    );
  });
}

/* ------------------------------------------------------------------ local (Tone) voice */

/**
 * A helyi hang betöltése: kódolt MP3 Blob (cache vagy saját fetch időkorláttal + újrapróbával) →
 * dekódolás → Tone.Player. Hibánál a deck `error` állapotba kerül (nem marad végtelen `loading`).
 */
async function loadLocalVoice(id: DeckId, url: string, item: ApSetlistItem, token: number): Promise<LocalVoice | null> {
  const r = rt[id];
  const slot = deckSlots[id];
  const label = `deck=${id.toUpperCase()} item=${item.Id}`;
  const stale = () => token !== r.generation;
  const startedAt = performance.now();
  logDeck('info', `betöltés kezdete ${label}`, { url });

  const fail = (message: string, error: unknown) => {
    logDeck('warn', `betöltés hiba ${label}`, { ms: Math.round(performance.now() - startedAt), error: errorText(error) });
    if (stale()) return;
    slot.phase = 'error';
    slot.message = message;
    slot.loadingSince = 0;
    slot.attempt = 0;
  };

  let blob: Blob;
  const cached = getCachedBlob(url);
  if (cached) {
    blob = cached;
    logDeck('info', `gyorsítótár-találat ${label}`, { bytes: blob.size });
  } else {
    try {
      blob = await ensureBlob(url, label, (attempt) => {
        if (!stale()) slot.attempt = attempt;
      });
    } catch (error) {
      if (stale()) return null;
      fail(
        `A hangfájl letöltése nem sikerült (${FETCH_RETRY_DELAYS_MS.length} próba után). Nyomd meg az „Újra” gombot, vagy ugorj a következőre.`,
        error
      );
      return null;
    }
  }
  if (stale()) return null;

  let audioBuffer: AudioBuffer;
  try {
    const decodeStartedAt = performance.now();
    audioBuffer = await withTimeout(
      Tone.getContext().decodeAudioData(await blob.arrayBuffer()),
      DECODE_TIMEOUT_MS,
      'A hangfájl dekódolása túl sokáig tartott.'
    );
    logDeck('info', `dekódolás kész ${label}`, { ms: Math.round(performance.now() - decodeStartedAt) });
  } catch (error) {
    // Sérült bájtokat ne szolgáljon ki újra a gyorsítótár.
    dropCachedBlob(url);
    if (stale()) return null;
    fail('A hangfájl sérült vagy nem dekódolható. Nyomd meg az „Újra” gombot (újratöltjük), vagy ugorj a következőre.', error);
    return null;
  }
  if (stale()) return null;

  const gain = new Tone.Gain(0).connect(ensureAudio()[id].trim);
  const player: Tone.Player = new Tone.Player({
    onstop: () => {
      // Természetes vég: a pozíció a hossz végén jár. Pause/seek/release közben nem ide fut (phase/pozíció/voice szűri).
      if (r.voice?.player !== player) return;
      const current = deckSlots[id];
      if (current.paused || current.phase !== 'playing') return;
      const duration = localDuration(id);
      if (duration && localPosition(id) < duration - 0.15) return;
      finishNatural(id);
    },
  });
  player.buffer = new Tone.ToneAudioBuffer(audioBuffer);
  player.connect(gain);
  logDeck('info', `betöltés vége ${label}`, {
    ms: Math.round(performance.now() - startedAt),
    bytes: blob.size,
    source: cached ? 'cache' : 'network',
  });
  return { player, gain, itemId: item.Id };
}

function playVoice(id: DeckId, fromSec: number): boolean {
  const r = rt[id];
  const voice = r.voice;
  if (!voice) return false;
  r.offsetSec = fromSec;
  r.startedAt = Tone.now();
  try {
    voice.player.start(undefined, fromSec);
  } catch (error) {
    deckSlots[id].phase = 'error';
    deckSlots[id].message = error instanceof Error ? error.message : 'A helyi hang nem indult el.';
    return false;
  }
  voice.gain.gain.rampTo(1, 0.05);
  const duration = localDuration(id);
  armEndTimer(id, duration ? duration - fromSec : null);
  return true;
}

/* ------------------------------------------------------------------ YouTube */

export function mountDeckHost(el: HTMLElement | null, deck: DeckId = 'a') {
  const r = rt[deck];
  if (el !== r.ytHost && r.yt) {
    // A régi iframe a lecserélt/lebontott host elemmel együtt elvész – új lejátszót kell építeni.
    try {
      r.yt.destroy();
    } catch {
      /* már nincs a DOM-ban */
    }
    r.yt = null;
    r.ytCreating = null;
    r.ytVol = -1;
  }
  r.ytHost = el;
}

function duckYouTube(id: DeckId) {
  const r = rt[id];
  if (!r.yt) return;
  r.ytVol = 0;
  try {
    r.yt.setVolume(0);
    r.yt.pauseVideo();
    r.yt.stopVideo();
  } catch {
    /* iframe még nincs kész */
  }
}

function loadYouTubeApi(): Promise<void> {
  if (window.YT?.Player) return Promise.resolve();
  if (ytReady) return ytReady;
  ytReady = new Promise((resolve, reject) => {
    const previous = window.onYouTubeIframeAPIReady;
    const timer = window.setTimeout(() => reject(new Error('A YouTube lejátszó nem töltődött be.')), 12000);
    window.onYouTubeIframeAPIReady = () => {
      window.clearTimeout(timer);
      previous?.();
      resolve();
    };
    const script = document.createElement('script');
    script.src = 'https://www.youtube.com/iframe_api';
    script.onerror = () => {
      window.clearTimeout(timer);
      reject(new Error('A YouTube lejátszó nem töltődött be.'));
    };
    document.head.appendChild(script);
  });
  const pending = ytReady;
  pending.catch(() => {
    if (ytReady === pending) ytReady = null;
  });
  return pending;
}

function hiddenHostFor(id: DeckId): HTMLDivElement {
  const r = rt[id];
  if (r.ytHidden) return r.ytHidden;
  r.ytHidden = document.createElement('div');
  r.ytHidden.setAttribute('aria-hidden', 'true');
  r.ytHidden.style.cssText =
    'position:fixed;width:200px;height:113px;opacity:0;pointer-events:none;left:-9999px;top:0;overflow:hidden';
  document.body.appendChild(r.ytHidden);
  return r.ytHidden;
}

/** Deckenkénti YouTube lejátszó (a keverő deckhez tartozó host elemében; ha nincs, rejtett hostban). */
function ensureYt(id: DeckId): Promise<YtPlayer> {
  const r = rt[id];
  if (r.yt) return Promise.resolve(r.yt);
  if (r.ytCreating) return r.ytCreating;
  const creating = (async () => {
    await loadYouTubeApi();
    if (r.yt) return r.yt;
    const YT = window.YT;
    if (!YT) throw new Error('A YouTube lejátszó nem töltődött be.');
    const host = r.ytHost ?? hiddenHostFor(id);
    return new Promise<YtPlayer>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error('A YouTube lejátszó nem indult el.')), 12000);
      const player: YtPlayer = new YT.Player(host, {
        width: '100%',
        height: '100%',
        playerVars: {
          autoplay: 0,
          controls: 0,
          modestbranding: 1,
          rel: 0,
          playsinline: 1,
          origin: window.location.origin,
        },
        events: {
          onReady: () => {
            window.clearTimeout(timer);
            r.yt = player;
            resolve(player);
          },
          onStateChange: (event: YtEvent) => {
            if (event.data === window.YT?.PlayerState.ENDED && deckSlots[id].kind === 'youtube') finishNatural(id);
          },
          onError: () => {
            const slot = deckSlots[id];
            if (slot.kind === 'youtube' && (slot.phase === 'playing' || slot.phase === 'loading')) {
              slot.phase = 'error';
              slot.message = 'A YouTube videó nem játszható le.';
            }
          },
        },
      });
    });
  })();
  r.ytCreating = creating;
  creating.catch(() => {
    if (r.ytCreating === creating) r.ytCreating = null;
  });
  return creating;
}

function ensurePreloadHost(): HTMLDivElement {
  if (ytPreloadHost) return ytPreloadHost;
  ytPreloadHost = document.createElement('div');
  ytPreloadHost.setAttribute('aria-hidden', 'true');
  ytPreloadHost.style.cssText =
    'position:fixed;width:1px;height:1px;opacity:0;pointer-events:none;left:-9999px;top:0;overflow:hidden';
  document.body.appendChild(ytPreloadHost);
  return ytPreloadHost;
}

function cuePreloadVideo(videoId: string) {
  if (!window.YT || !videoId || videoId === prefetchVideoId) return;
  prefetchVideoId = videoId;
  const host = ensurePreloadHost();
  if (ytPreload) {
    try {
      ytPreload.cueVideoById(videoId);
    } catch {
      /* iframe még nem kész */
    }
    return;
  }
  ytPreload = new window.YT.Player(host, {
    width: '1',
    height: '1',
    playerVars: {
      autoplay: 0,
      controls: 0,
      modestbranding: 1,
      rel: 0,
      playsinline: 1,
      origin: window.location.origin,
    },
    events: {
      onReady: (event: YtEvent) => {
        try {
          event.target.cueVideoById(videoId);
        } catch {
          /* */
        }
      },
    },
  });
}

/* ------------------------------------------------------------------ prefetch */

/** Háttér-előtöltés közben ne vegye el a sávszélt egy éppen töltődő (kritikus) helyi decktől. */
async function waitWhileLocalDeckLoading(maxMs: number) {
  const until = Date.now() + maxMs;
  while (
    Date.now() < until &&
    DECK_IDS.some((id) => deckSlots[id].phase === 'loading' && deckSlots[id].kind === 'local')
  ) {
    await sleepMs(300);
  }
}

/**
 * A következő (max. 2) helyi MP3 tényleges előtöltése a gyorsítótárba (kódolt bájtok, időkorláttal és
 * újrapróbával). Hiba esetén csendben marad (a deck később maga újrapróbál); sikertelen URL-t 60 mp-ig nem ismételünk.
 */
export async function prefetchLocalBlobUrls(urls: string[]) {
  const list = [
    ...new Set(urls.map((raw) => playableHttpUrl(raw)).filter((url): url is string => Boolean(url))),
  ].slice(0, 2);
  for (const url of list) {
    if (blobCache.has(url) && getCachedBlob(url)) continue;
    const failedAt = prefetchFailedAt.get(url);
    if (failedAt && Date.now() - failedAt < PREFETCH_FAIL_BACKOFF_MS) continue;
    await waitWhileLocalDeckLoading(20_000);
    try {
      await ensureBlob(url, 'prefetch');
      prefetchFailedAt.delete(url);
    } catch (error) {
      if (!(error instanceof BlobAbortError)) {
        prefetchFailedAt.set(url, Date.now());
        logDeck('warn', 'előtöltés sikertelen', { url, error: errorText(error) });
      }
    }
  }
}

/** A következő várakozó (Queued) tételek SortOrder szerint (a most szóló kihagyva). */
function upcomingQueuedSetlistItems(items: ApSetlistItem[], limit: number): ApSetlistItem[] {
  return items
    .filter((item) => item.Status === 'Queued')
    .sort((a, b) => a.SortOrder - b.SortOrder)
    .slice(0, limit);
}

/** Igaz, ha a tétel hangja már a decken van (betöltés / cue / szól) – a bájtjait nem kell külön tartani. */
function itemOnDeck(itemId: number): boolean {
  return DECK_IDS.some((id) => {
    const slot = deckSlots[id];
    return slot.itemId === itemId && (slot.phase === 'loading' || slot.phase === 'cued' || isAudible(slot.phase));
  });
}

/** Előtölti a következő várakozó tételeket: helyi MP3 (valódi letöltés a cache-be), különben YouTube. */
export async function prefetchSetlistQueue(items: ApSetlistItem[]) {
  const localUrls: string[] = [];
  const videoIds: string[] = [];
  const upcoming = upcomingQueuedSetlistItems(items, 4);
  for (const item of upcoming) {
    const url = playableHttpUrl(item.LocalFilePath);
    if (url && localUrls.length < 2 && !itemOnDeck(item.Id)) localUrls.push(url);
  }
  // YouTube cue: csak a következő 2 várakozó tételből (mint eddig).
  for (const item of upcoming.slice(0, 2)) {
    if (playableHttpUrl(item.LocalFilePath)) continue;
    // Worker által letöltendő (AudioSearchQuery-s) tételt nem előtöltjük YouTube-ról.
    if (isWorkerDownloadItem(item)) continue;
    if (item.SourceType === 'YouTube' && !AP_HIDE_YT_UI) {
      const videoId = String(item.YouTubeVideoId || '').trim();
      if (videoId) videoIds.push(videoId);
    }
  }
  await Promise.all([prefetchLocalBlobUrls(localUrls), prefetchYouTubeQueue(videoIds)]);
}

/** Előtölti a következő YouTube számokat (rejtett lejátszóval), a deckek érintése nélkül. */
export async function prefetchYouTubeQueue(videoIds: string[]) {
  const ids = [...new Set(videoIds.map((id) => String(id || '').trim()).filter(Boolean))].slice(0, 2);
  if (!ids.length) return;
  if (!window.YT?.Player) {
    try {
      await loadYouTubeApi();
    } catch {
      return;
    }
  }
  if (!window.YT?.Player) return;
  cuePreloadVideo(ids[0]);
}

/* ------------------------------------------------------------------ Spotify */

function silenceSpotify() {
  spotifyOwner = null;
  spotifyDuck = 1;
  lastSpotifyVol = -1;
  setSpotifyListener(null);
  void stopSpotify();
}

function tweenSpotifyDuck(to: number, seconds: number): Promise<void> {
  spotifyTweenId += 1;
  const myId = spotifyTweenId;
  return new Promise((resolve) => {
    const from = spotifyDuck;
    const startMs = performance.now();
    const durMs = Math.max(1, seconds * 1000);
    const step = () => {
      if (myId !== spotifyTweenId) {
        resolve();
        return;
      }
      const t = clamp01((performance.now() - startMs) / durMs);
      spotifyDuck = from + (to - from) * t;
      applyMix();
      if (t >= 1) resolve();
      else window.setTimeout(step, 40);
    };
    step();
  });
}

/**
 * Spotify indítás egy decken. `handoffFrom`: a másik deck is a (közös) Spotify lejátszón szól –
 * átfedés nem lehetséges, ezért lehalkítás → számcsere → felhalkítás.
 */
async function startSpotifyOn(id: DeckId, trackId: string, token: number, handoffFrom: DeckId | null): Promise<boolean> {
  const r = rt[id];
  const slot = deckSlots[id];
  const half = Math.max(0.2, crossfadeSec / 2);
  if (handoffFrom) {
    await tweenSpotifyDuck(0, half);
    if (token !== r.generation) return false;
    releaseDeck(handoffFrom, 0.05, true);
    snapCrossfaderTo(id);
  }
  spotifyOwner = id;
  if (!handoffFrom) spotifyDuck = 1;
  lastSpotifyVol = -1;
  setSpotifyListener((event) => {
    if (token !== r.generation) return;
    if (event.ended) finishNatural(id);
  });
  applyMix();
  try {
    await playSpotifyTrack(trackId);
  } catch (error) {
    if (token !== r.generation) return false;
    slot.kind = 'spotify';
    slot.phase = 'error';
    const text = error instanceof Error ? error.message : 'A Spotify lejátszás nem indult el.';
    slot.message = spotifyState.premiumHint && !text.includes('Premium') ? `${text} (Premium fiók szükséges.)` : text;
    if (spotifyOwner === id) spotifyOwner = null;
    spotifyDuck = 1;
    return false;
  }
  if (token !== r.generation) {
    // Közben másik forrásra váltottunk: ha a Spotify már nem ennek a decknek szól, a most elindult hangot el kell némítani.
    if (spotifyOwner === null || spotifyOwner === id) silenceSpotify();
    return false;
  }
  slot.kind = 'spotify';
  slot.message = '';
  slot.phase = slot.paused ? 'paused' : 'playing';
  if (slot.paused) void pauseSpotify();
  if (handoffFrom) void tweenSpotifyDuck(1, half);
  return true;
}

/* ------------------------------------------------------------------ source resolution + prepare */

type Source =
  | { type: 'local'; url: string }
  | { type: 'spotify'; trackId: string }
  | { type: 'youtube'; videoId: string }
  | { type: 'blocked'; phase: 'blocked' | 'error'; kind: DeckKind; message: string };

/** Elsőbbség: blob Local > Spotify track > YouTube > blokkolt Text. */
function resolveSource(item: ApSetlistItem): Source {
  const url = playableHttpUrl(item.LocalFilePath);
  const spotifyId = String(item.SpotifyTrackId || '').trim();
  const youTubeId = String(item.YouTubeVideoId || '').trim();
  if (url) return { type: 'local', url };

  // Szöveges (AudioSearchQuery-s) YouTube tétel: a hangot a lokális worker tölti le, YouTube-ról nem játszunk.
  if (isWorkerDownloadItem(item)) {
    return {
      type: 'blocked',
      phase: 'blocked',
      kind: 'missing',
      message: 'A hang még letöltésre vár (a lokális audio worker feltölti). Ugorj a következőre, vagy várj.',
    };
  }

  let spotifyFallbackToYouTube = false;
  if (spotifyId) {
    if (isSpotifyUsable()) return { type: 'spotify', trackId: spotifyId };
    if (youTubeId) {
      // Nincs Spotify kapcsolat, de van YouTube azonosító: az elsőbbségi sorban a következő forrás.
      spotifyFallbackToYouTube = true;
    } else {
      return {
        type: 'blocked',
        phase: 'blocked',
        kind: 'spotify',
        message:
          'A Spotify nincs csatlakoztatva. Használd a „Csatlakozás” gombot a keverőpulton (Spotify Premium fiók kell).',
      };
    }
  }
  if (item.SourceType === 'Spotify' && !spotifyFallbackToYouTube) {
    return {
      type: 'blocked',
      phase: 'blocked',
      kind: 'spotify',
      message: 'Ennél a Spotify tételnél hiányzik a track azonosító. Ugorj, vagy jelöld lejátszottnak.',
    };
  }
  if (
    !spotifyFallbackToYouTube &&
    (item.SourceType === 'Text' || (item.SourceType !== 'Local' && item.SourceType !== 'YouTube'))
  ) {
    return {
      type: 'blocked',
      phase: 'blocked',
      kind: 'text',
      message: 'Ehhez a tételhez nincs lejátszható hang. Ugorj, vagy jelöld lejátszottnak.',
    };
  }
  if ((item.SourceType === 'YouTube' || spotifyFallbackToYouTube) && AP_HIDE_YT_UI) {
    // YouTube lejátszás letiltva: csak blob (Local) szól. A hangot a lokális audio worker tölti fel.
    return {
      type: 'blocked',
      phase: 'blocked',
      kind: 'missing',
      message: 'A hang még letöltésre vár (a lokális audio worker feltölti). Ugorj a következőre, vagy várj.',
    };
  }
  if (item.SourceType === 'YouTube' || spotifyFallbackToYouTube) {
    if (!youTubeId) {
      return { type: 'blocked', phase: 'error', kind: 'youtube', message: 'Hiányzik a YouTube videó azonosítója.' };
    }
    return { type: 'youtube', videoId: youTubeId };
  }
  if (item.SourceType === 'Local') {
    return {
      type: 'blocked',
      phase: 'blocked',
      kind: 'missing',
      message: item.LocalFilePath
        ? 'A böngésző csak http(s) URL-t tud lejátszani. A fájlútvonal önmagában nem elég.'
        : 'Nincs lejátszható helyi URL.',
    };
  }
  return { type: 'blocked', phase: 'blocked', kind: 'missing', message: 'Nincs lejátszható hang ehhez a tételhez.' };
}

/** Deck teljes felszabadítása (hang, időzítők, kezelők, slot állapot). */
function releaseDeck(id: DeckId, fadeSec = 0.05, keepSpotify = false) {
  const r = rt[id];
  r.generation += 1;
  r.endedHandler = null;
  r.advanceFired = false;
  r.launching = false;
  r.prepared = null;
  r.item = null;
  r.offsetSec = 0;
  r.durationHintSec = 0;
  r.silentMs = 0;
  if (ramp && (ramp.outgoing === id || ramp.incoming === id)) cancelRamp();
  clearEndTimer(id);
  stopLocal(id, fadeSec);
  duckYouTube(id);
  if (spotifyOwner === id) {
    if (keepSpotify) spotifyOwner = null;
    else silenceSpotify();
  }
  Object.assign(deckSlots[id], blankSlot());
  applyMix();
}

/**
 * A deck betöltése (még nem szól): Local buffer letöltés, YouTube cue, Spotify ellenőrzés.
 * Eredmény: `true`, ha a deck `cued` állapotba került.
 */
function prepareDeck(id: DeckId, item: ApSetlistItem): Promise<boolean> {
  releaseDeck(id, 0.05);
  const r = rt[id];
  const slot = deckSlots[id];
  const token = r.generation;
  r.item = item;
  r.durationHintSec = finite(item.DurationSeconds);
  r.offsetSec = 0;
  slot.itemId = item.Id;
  slot.title = item.Title ?? '';
  slot.artist = item.Artist ?? '';
  slot.message = '';
  slot.paused = false;
  slot.phase = 'loading';
  slot.loadingSince = Date.now();
  slot.attempt = 0;
  const source = resolveSource(item);
  slot.kind = source.type === 'blocked' ? source.kind : source.type;
  slot.sourceUrl = source.type === 'local' ? source.url : null;

  const task = (async (): Promise<boolean> => {
    await Tone.start();
    if (token !== r.generation) return false;
    if (source.type === 'blocked') {
      slot.phase = source.phase;
      slot.message = source.message;
      return false;
    }
    if (source.type === 'local') {
      const voice = await loadLocalVoice(id, source.url, item, token);
      if (!voice) return false;
      if (token !== r.generation) {
        voice.player.dispose();
        voice.gain.dispose();
        return false;
      }
      r.voice = voice;
      slot.phase = 'cued';
      return true;
    }
    if (source.type === 'youtube') {
      try {
        const player = await ensureYt(id);
        if (token !== r.generation) return false;
        r.ytVol = 0;
        player.setVolume(0);
        player.cueVideoById(source.videoId);
        slot.phase = 'cued';
        return true;
      } catch (error) {
        if (token !== r.generation) return false;
        slot.phase = 'error';
        slot.message = error instanceof Error ? error.message : 'A YouTube lejátszó nem indult el.';
        return false;
      }
    }
    // Spotify: nincs előtölthető puffer, az indításkor töltődik a közös SDK lejátszóra.
    slot.phase = 'cued';
    return true;
  })();
  r.prepared = task;
  // A betöltés végén (sikerrel, hibával vagy elavulva) az idő/próba kijelzés nullázódik – csak az aktuális generációnál.
  const settle = () => {
    if (token === r.generation) {
      slot.loadingSince = 0;
      slot.attempt = 0;
    }
  };
  void task.then(settle, settle);
  return task;
}

/* ------------------------------------------------------------------ launch (play / crossfade) */

function chooseTargetDeck(requested?: DeckId): DeckId {
  if (requested && !isBusy(requested)) return requested;
  const primary = mixState.primaryDeck;
  const other = otherDeck(primary);
  if (isBusy(primary) && !isBusy(other)) return other;
  if (!isBusy(primary)) return primary;
  // Mindkét deck foglalt (átúszás közben újabb váltás): a halkabb (kimenő) deck áldozata.
  const w = crossfadeWeights(mixState.crossfader);
  return w.a <= w.b ? 'a' : 'b';
}

async function launchDeck(id: DeckId, mode: 'play' | 'crossfade', fresh: boolean): Promise<void> {
  const r = rt[id];
  const out = otherDeck(id);
  const token = r.generation;
  r.launching = true;
  r.advanceFired = false;
  // A setlist now-playing sora mostantól erre a deckre mutat; a másik deck lezárási kezelője érvényét veszti.
  mixState.primaryDeck = id;
  rt[out].endedHandler = null;
  rt[out].advanceFired = false;

  try {
    await runLaunch(id, mode, fresh, token);
  } finally {
    // Újrahasznosított deck (új generation) saját `launching` jelzőjét a releaseDeck már nullázta.
    if (token === r.generation) r.launching = false;
  }
}

async function runLaunch(id: DeckId, mode: 'play' | 'crossfade', fresh: boolean, token: number): Promise<void> {
  const r = rt[id];
  const slot = deckSlots[id];
  const out = otherDeck(id);

  const ok = r.prepared ? await r.prepared : false;
  if (token !== r.generation) return;
  if (!ok) {
    // Blokkolt (nincs hang) tételnél a korábbi hang sem maradhat – a setlist már a blokkolt soron áll.
    if (slot.phase === 'blocked' && isAudible(deckSlots[out].phase)) releaseDeck(out, 0.2);
    return;
  }

  const outPlaying = deckSlots[out].phase === 'playing';
  const spotifyHandoff = slot.kind === 'spotify' && spotifyOwner === out && isAudible(deckSlots[out].phase);
  const fade = crossfadeSec;
  const doFade = mode === 'crossfade' && outPlaying && fade >= 0.2 && !spotifyHandoff;

  if (deckSlots[out].phase === 'paused' && mode === 'crossfade' && !spotifyHandoff) releaseDeck(out, 0.05);
  if (mode === 'crossfade' && !doFade && !spotifyHandoff) {
    // Nincs mivel átúszni (vagy 0 s a crossfade): a fader a bejövő deck oldalára áll, a kimenő levágódik.
    snapCrossfaderTo(id);
    if (deckSlots[out].phase === 'playing') releaseDeck(out, 0.05);
  } else if (mode === 'play' && !isAudible(deckSlots[out].phase)) {
    snapCrossfaderTo(id);
  }

  slot.paused = false;
  let started = false;
  if (slot.kind === 'local') {
    applyMix();
    started = playVoice(id, r.offsetSec);
    if (started) slot.phase = 'playing';
  } else if (slot.kind === 'youtube') {
    const videoId = String(r.item?.YouTubeVideoId || '').trim();
    try {
      const player = await ensureYt(id);
      if (token !== r.generation) return;
      setYtVolumeNow(id);
      if (fresh && videoId) player.loadVideoById(videoId);
      else player.playVideo();
      slot.phase = 'playing';
      started = true;
    } catch (error) {
      if (token !== r.generation) return;
      slot.phase = 'error';
      slot.message = error instanceof Error ? error.message : 'A YouTube lejátszó nem indult el.';
    }
  } else if (slot.kind === 'spotify') {
    slot.phase = 'loading';
    const trackId = String(r.item?.SpotifyTrackId || '').trim();
    started = await startSpotifyOn(id, trackId, token, spotifyHandoff ? out : null);
  }
  if (token !== r.generation) return;
  if (!started) return;

  applyMix();
  ensureTicker();

  if (doFade) {
    // A bejövő a kimenő tartalék idejénél nem tovább úszik át (auto-advance: a két szám együtt ér véget).
    const outProgress = deckProgressOf(out);
    const remaining = outProgress.durationSec ? outProgress.durationSec - outProgress.positionSec : Infinity;
    const seconds = Math.min(fade, Math.max(0.4, remaining));
    beginRamp(id, out, seconds);
  }
}

/** Lehetséges játszási beállítások a `playDeckItem`-hez. */
export interface PlayDeckOptions {
  /** Cél deck; nélküle a motor választ (a másik deck, ha a primary szól). */
  deck?: DeckId;
  /** `crossfade` (alap): ha a másik deck szól, átúszik; `play`: átúszás nélkül indít; `cue`: csak betölt. */
  mode?: DeckPlayMode;
}

/**
 * Egy setlist tétel betöltése / lejátszása a deckre.
 * - `cue`: betöltés hang nélkül (később `play`/`crossfade` móddal indítható ugyanezzel a tétellel),
 * - `crossfade`: ha a másik deck szól, a bejövő 0 súllyal indul és a crossfader a session crossfade idő alatt átfut,
 * - `play`: közvetlen indítás (átúszás nélkül; ha semmi nem szól, a fader a deck oldalára áll).
 */
export async function playDeckItem(
  item: ApSetlistItem,
  crossfadeSeconds: number,
  onEnded: () => void,
  options: PlayDeckOptions = {}
) {
  crossfadeSec = Math.max(0, Number(crossfadeSeconds) || 0);
  const mode: DeckPlayMode = options.mode ?? 'crossfade';

  const held = DECK_IDS.find((id) => {
    const s = deckSlots[id];
    return s.itemId === item.Id && (s.phase === 'loading' || s.phase === 'cued' || isAudible(s.phase));
  });
  if (held) {
    const s = deckSlots[held];
    if (mode === 'cue') return;
    if (rt[held].launching || isAudible(s.phase)) {
      if (mixState.primaryDeck === held && !rt[held].advanceFired) rt[held].endedHandler = onEnded;
      return;
    }
    // Cue-zott (vagy cue-ként még töltődő) tétel: indítás a betöltött decken.
    rt[held].endedHandler = onEnded;
    await launchDeck(held, mode, false);
    return;
  }

  const id = chooseTargetDeck(options.deck);
  const promise = prepareDeck(id, item);
  rt[id].endedHandler = onEnded;
  if (mode === 'cue') {
    await promise;
    return;
  }
  await launchDeck(id, mode, true);
}

export type DeckRetryResult = 'started' | 'cued' | 'skipped';

export interface DeckRetryOptions {
  /** Igaz: a sikeres előkészítés után a deck indul is (átúszással), különben csak cue. */
  start: boolean;
  /** Igaz: a DJ nyomta az „Újra” gombot – tölthet is megszakítani (elakadt letöltés), és a másik deck nem akadály. */
  manual: boolean;
}

/**
 * Egy `blocked` / `error` (kézi „Újra” esetén `loading`) deck újra-előkészítése ugyanarra a tételre, a meglévő
 * cue / crossfade útvonalon. Automatikus (nem kézi) hívásnál soha nem érint szóló/szünetelő másik decket:
 * ha az szól egy másik tétellel, a deck csak cue-zódik (nem indul).
 */
export async function retryDeckItem(
  id: DeckId,
  item: ApSetlistItem,
  crossfadeSeconds: number,
  onEnded: () => void,
  options: DeckRetryOptions
): Promise<DeckRetryResult> {
  const slot = deckSlots[id];
  const r = rt[id];
  if (slot.itemId !== item.Id) return 'skipped';
  const retryable = slot.phase === 'blocked' || slot.phase === 'error' || (options.manual && slot.phase === 'loading');
  if (!retryable) return 'skipped';
  if (!options.manual && r.launching) return 'skipped';

  const other = deckSlots[otherDeck(id)];
  let start = options.start;
  if (start && !options.manual && isAudible(other.phase) && other.itemId !== item.Id) start = false;

  logDeck('info', `deck újra-előkészítés deck=${id.toUpperCase()} item=${item.Id}`, {
    manual: options.manual,
    start,
    phase: slot.phase,
  });
  if (options.manual) {
    // Tiszta lappal: az elavult betöltő eldobódik (generation), az elakadt letöltés megszakad.
    const stuckUrl = slot.sourceUrl ?? playableHttpUrl(item.LocalFilePath);
    releaseDeck(id, 0.05);
    abortBlobDownload(stuckUrl);
  }
  await playDeckItem(item, crossfadeSeconds, onEnded, { deck: id, mode: start ? 'crossfade' : 'cue' });
  return start ? 'started' : 'cued';
}

/* ------------------------------------------------------------------ pause / stop */

function pauseOne(id: DeckId) {
  const slot = deckSlots[id];
  const r = rt[id];
  if (slot.phase !== 'playing') return;
  slot.paused = true;
  slot.phase = 'paused';
  if (r.voice) {
    r.offsetSec += Math.max(0, Tone.now() - r.startedAt);
    try {
      r.voice.player.stop();
    } catch {
      /* már áll */
    }
  }
  try {
    r.yt?.pauseVideo();
  } catch {
    /* */
  }
  if (slot.kind === 'spotify' && spotifyOwner === id) void pauseSpotify();
  clearEndTimer(id);
}

function resumeOne(id: DeckId) {
  const slot = deckSlots[id];
  const r = rt[id];
  if (slot.phase !== 'paused') return;
  slot.paused = false;
  slot.phase = 'playing';
  if (r.voice) {
    r.startedAt = Tone.now();
    try {
      r.voice.player.start(undefined, r.offsetSec);
      const duration = localDuration(id);
      if (duration) armEndTimer(id, duration - r.offsetSec);
    } catch {
      slot.phase = 'error';
      slot.message = 'A helyi hang nem folytatható.';
    }
  }
  if (slot.kind === 'youtube') {
    try {
      r.yt?.playVideo();
    } catch {
      /* */
    }
  }
  if (slot.kind === 'spotify' && spotifyOwner === id) void resumeSpotify();
  ensureTicker();
}

/** Szünet / folytatás. Deck megadásával csak azon; nélküle az összes szóló (vagy ha mind szünetel: az összes) deck. */
export function toggleDeckPause(deck?: DeckId) {
  if (deck) {
    if (deckSlots[deck].phase === 'playing') pauseOne(deck);
    else if (deckSlots[deck].phase === 'paused') resumeOne(deck);
    return;
  }
  const live = DECK_IDS.filter((id) => isAudible(deckSlots[id].phase));
  if (!live.length) return;
  const anyPlaying = live.some((id) => deckSlots[id].phase === 'playing');
  for (const id of live) {
    if (anyPlaying) pauseOne(id);
    else resumeOne(id);
  }
}

/** Mindkét deck leállítása (nincs setlist-lépés). */
export function stopDeck() {
  cancelRamp();
  for (const id of DECK_IDS) releaseDeck(id, 0.1);
  silenceSpotify();
  stopTicker();
  applyMix();
}
