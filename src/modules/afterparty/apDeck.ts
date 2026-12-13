import { reactive } from 'vue';
import * as Tone from 'tone';
import { playableHttpUrl } from './apState';
import type { ApSetlistItem } from './types';

export type DeckKind = 'local' | 'youtube' | 'spotify' | 'text' | 'missing';

export const deckState = reactive({
  phase: 'idle' as 'idle' | 'loading' | 'playing' | 'paused' | 'blocked' | 'error',
  message: '',
  kind: null as DeckKind | null,
  volume: 0.85,
  itemId: null as number | null,
  paused: false,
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

let output: Tone.Gain | null = null;
let voice: LocalVoice | null = null;
let yt: YtPlayer | null = null;
let ytHost: HTMLElement | null = null;
let ytPreload: YtPlayer | null = null;
let ytPreloadHost: HTMLDivElement | null = null;
let prefetchVideoId = '';
let ytReady: Promise<void> | null = null;
let generation = 0;
let startedAt = 0;
let offsetSec = 0;
let suppressEnd = 0;
let endedHandler: (() => void) | null = null;
let endTimer = 0;

function volumeGain(): number {
  return Math.min(1, Math.max(0, deckState.volume));
}

function ensureOutput() {
  if (!output) output = new Tone.Gain(volumeGain()).toDestination();
  else output.gain.rampTo(volumeGain(), 0.05);
  return output;
}

export function primeDeck() {
  void Tone.start();
}

export function mountDeckHost(el: HTMLElement | null) {
  ytHost = el;
}

export function setDeckVolume(volume: number) {
  deckState.volume = Math.min(1, Math.max(0, volume));
  output?.gain.rampTo(volumeGain(), 0.05);
  try {
    yt?.setVolume(Math.round(volumeGain() * 100));
  } catch {
    /* iframe még nem kész */
  }
}

function clearEndTimer() {
  if (endTimer) window.clearTimeout(endTimer);
  endTimer = 0;
}

function armEndTimer(seconds: number | null | undefined) {
  clearEndTimer();
  if (!seconds || seconds <= 0) return;
  endTimer = window.setTimeout(() => finishNatural(), Math.round(seconds * 1000) + 400);
}

function finishNatural() {
  if (suppressEnd > 0 || deckState.paused) return;
  if (deckState.phase !== 'playing') return;
  deckState.phase = 'idle';
  const handler = endedHandler;
  endedHandler = null;
  handler?.();
}

function stopLocal(fadeSec: number) {
  const current = voice;
  voice = null;
  if (!current) return;
  const fade = Math.max(0, fadeSec);
  try {
    current.gain.gain.rampTo(0, fade);
  } catch {
    /* már lezárva */
  }
  window.setTimeout(() => {
    suppressEnd += 1;
    try {
      current.player.stop();
    } catch {
      suppressEnd = Math.max(0, suppressEnd - 1);
    }
    current.player.dispose();
    current.gain.dispose();
  }, fade * 1000 + 80);
}

function duckYouTube() {
  if (!yt) return;
  try {
    yt.setVolume(0);
    yt.pauseVideo();
    yt.stopVideo();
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

const warmedLocalUrls = new Set<string>();

/** HTTP melegítés a következő blob MP3-ekhez (a fő deck érintése nélkül). */
export async function prefetchLocalBlobUrls(urls: string[]) {
  const list = [
    ...new Set(urls.map((raw) => playableHttpUrl(raw)).filter((url): url is string => Boolean(url))),
  ].slice(0, 2);
  if (!list.length) return;
  await Promise.all(
    list.map(async (url) => {
      if (warmedLocalUrls.has(url)) return;
      warmedLocalUrls.add(url);
      try {
        await fetch(url, { method: 'HEAD', mode: 'cors' });
      } catch {
        try {
          await fetch(url, { method: 'GET', headers: { Range: 'bytes=0-65535' }, mode: 'cors' });
        } catch {
          warmedLocalUrls.delete(url);
        }
      }
    })
  );
}

function upcomingQueuedSetlistItems(items: ApSetlistItem[]): ApSetlistItem[] {
  const ordered = items
    .slice()
    .sort((a, b) => a.SortOrder - b.SortOrder)
    .filter((item) => item.Status === 'Queued' || item.Status === 'Playing');
  const next: ApSetlistItem[] = [];
  for (const item of ordered) {
    if (item.Status === 'Playing') continue;
    next.push(item);
    if (next.length >= 2) break;
  }
  return next;
}

/** Előtölti a következő 1–2 várakozó tételt: blob MP3, különben YouTube. */
export async function prefetchSetlistQueue(items: ApSetlistItem[]) {
  const localUrls: string[] = [];
  const videoIds: string[] = [];
  for (const item of upcomingQueuedSetlistItems(items)) {
    const url = playableHttpUrl(item.LocalFilePath);
    if (url) {
      localUrls.push(url);
      continue;
    }
    if (item.SourceType === 'YouTube') {
      const videoId = String(item.YouTubeVideoId || '').trim();
      if (videoId) videoIds.push(videoId);
    }
  }
  await prefetchLocalBlobUrls(localUrls);
  await prefetchYouTubeQueue(videoIds);
}

/** Előtölti a következő YouTube számokat (rejtett lejátszóval), a fő deck érintése nélkül. */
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

async function startYouTube(videoId: string, token: number) {
  await loadYouTubeApi();
  if (token !== generation || !ytHost || !window.YT) return;
  deckState.kind = 'youtube';
  deckState.message = '';
  const start = () => {
    if (token !== generation) return;
    try {
      yt?.setVolume(Math.round(volumeGain() * 100));
      yt?.playVideo();
    } catch {
      /* a következő playVideo pótolja */
    }
    deckState.phase = deckState.paused ? 'paused' : 'playing';
  };
  if (yt) {
    try {
      yt.stopVideo();
    } catch {
      /* az új videó így is betölt */
    }
    yt.loadVideoById(videoId);
    start();
    return;
  }
  yt = new window.YT.Player(ytHost, {
    videoId,
    width: '100%',
    height: '100%',
    playerVars: {
      autoplay: 1,
      controls: 0,
      modestbranding: 1,
      rel: 0,
      playsinline: 1,
      origin: window.location.origin,
    },
    events: {
      onReady: () => start(),
      onStateChange: (event: YtEvent) => {
        if (token !== generation) return;
        if (event.data === window.YT?.PlayerState.ENDED) finishNatural();
      },
    },
  });
}

function startLocal(url: string, item: ApSetlistItem, fadeSec: number, token: number) {
  const bus = ensureOutput();
  const gain = new Tone.Gain(0).connect(bus);
  const player = new Tone.Player({
    url,
    onload: () => {
      if (token !== generation) {
        player.dispose();
        gain.dispose();
        return;
      }
      const previous = voice;
      voice = { player, gain, itemId: item.Id };
      offsetSec = 0;
      startedAt = Tone.now();
      try {
        player.start(undefined, 0);
      } catch (error) {
        deckState.phase = 'error';
        deckState.message = error instanceof Error ? error.message : 'A helyi hang nem indult el.';
        return;
      }
      gain.gain.rampTo(1, Math.max(0.05, fadeSec));
      if (previous && previous !== voice) {
        try {
          previous.gain.gain.rampTo(0, Math.max(0.05, fadeSec));
        } catch {
          /* a régi sáv már áll */
        }
        window.setTimeout(() => {
          suppressEnd += 1;
          try {
            previous.player.stop();
          } catch {
            suppressEnd = Math.max(0, suppressEnd - 1);
          }
          previous.player.dispose();
          previous.gain.dispose();
        }, fadeSec * 1000 + 80);
      }
      deckState.phase = 'playing';
      deckState.kind = 'local';
      deckState.message = '';
      armEndTimer(item.DurationSeconds);
    },
    onerror: () => {
      if (token !== generation) return;
      deckState.phase = 'error';
      deckState.message = 'A hangfájl nem tölthető be erről az URL-ről.';
      console.warn('[Afterparty deck] blob load failed', { url });
      player.dispose();
      gain.dispose();
    },
    onstop: () => {
      if (suppressEnd > 0) {
        suppressEnd -= 1;
        return;
      }
      if (voice?.player !== player) return;
      finishNatural();
    },
  });
  player.connect(gain);
}

export async function playDeckItem(
  item: ApSetlistItem,
  crossfadeSeconds: number,
  onEnded: () => void
) {
  const fade = Math.max(0, Number(crossfadeSeconds) || 0);
  const same = deckState.itemId === item.Id && (deckState.phase === 'playing' || deckState.phase === 'paused');
  if (same) return;
  generation += 1;
  const token = generation;
  endedHandler = onEnded;
  deckState.itemId = item.Id;
  deckState.paused = false;
  offsetSec = 0;
  clearEndTimer();
  await Tone.start();
  if (token !== generation) return;

  if (item.SourceType === 'Spotify') {
    stopLocal(0.2);
    duckYouTube();
    deckState.kind = 'spotify';
    deckState.phase = 'blocked';
    deckState.message = 'A Spotify lejátszás egy későbbi fázis. Most ugorhatsz, vagy lejátszottnak jelölheted.';
    return;
  }

  const url = playableHttpUrl(item.LocalFilePath);
  if (url) {
    const fromYouTube = deckState.kind === 'youtube' && yt != null;
    if (fromYouTube) duckYouTube();
    deckState.phase = 'loading';
    deckState.kind = 'local';
    deckState.message = '';
    startLocal(url, item, fromYouTube ? fade : voice ? fade : 0.05, token);
    return;
  }

  if (item.SourceType === 'Text' || (item.SourceType !== 'Local' && item.SourceType !== 'YouTube')) {
    stopLocal(0.2);
    duckYouTube();
    deckState.kind = 'text';
    deckState.phase = 'blocked';
    deckState.message = 'Ehhez a tételhez nincs lejátszható hang. Ugorj, vagy jelöld lejátszottnak.';
    return;
  }

  if (item.SourceType === 'YouTube') {
    const videoId = String(item.YouTubeVideoId || '').trim();
    if (!videoId) {
      stopLocal(0.2);
      deckState.phase = 'error';
      deckState.kind = 'youtube';
      deckState.message = 'Hiányzik a YouTube videó azonosítója.';
      return;
    }
    const hadLocal = Boolean(voice);
    if (hadLocal) stopLocal(fade);
    deckState.phase = 'loading';
    deckState.kind = 'youtube';
    deckState.message = '';
    const wait = hadLocal ? fade * 1000 : 0;
    window.setTimeout(() => {
      if (token !== generation) return;
      void startYouTube(videoId, token).catch((error: unknown) => {
        if (token !== generation) return;
        deckState.phase = 'error';
        deckState.message = error instanceof Error ? error.message : 'A YouTube lejátszó nem indult el.';
      });
    }, wait);
    return;
  }

  if (item.SourceType === 'Local') {
    duckYouTube();
    stopLocal(0.15);
    deckState.kind = 'missing';
    deckState.phase = 'blocked';
    deckState.message = item.LocalFilePath
      ? 'A böngésző csak http(s) URL-t tud lejátszani. A fájlútvonal önmagában nem elég.'
      : 'Nincs lejátszható helyi URL.';
    return;
  }
  duckYouTube();
  stopLocal(0.15);
  deckState.kind = 'missing';
  deckState.phase = 'blocked';
  deckState.message = 'Nincs lejátszható hang ehhez a tételhez.';
}

export function toggleDeckPause() {
  if (deckState.phase === 'blocked' || deckState.phase === 'error' || deckState.phase === 'idle') return;
  if (!deckState.paused) {
    deckState.paused = true;
    deckState.phase = 'paused';
    if (voice) {
      offsetSec += Math.max(0, Tone.now() - startedAt);
      suppressEnd += 1;
      try {
        voice.player.stop();
      } catch {
        suppressEnd = Math.max(0, suppressEnd - 1);
      }
    }
    try {
      yt?.pauseVideo();
    } catch {
      /* */
    }
    clearEndTimer();
    return;
  }
  deckState.paused = false;
  deckState.phase = 'playing';
  if (voice) {
    startedAt = Tone.now();
    try {
      voice.player.start(undefined, offsetSec);
    } catch {
      deckState.phase = 'error';
      deckState.message = 'A helyi hang nem folytatható.';
    }
  }
  try {
    yt?.playVideo();
  } catch {
    /* */
  }
}

export function stopDeck() {
  generation += 1;
  endedHandler = null;
  clearEndTimer();
  stopLocal(0.1);
  duckYouTube();
  deckState.phase = 'idle';
  deckState.paused = false;
  deckState.itemId = null;
  deckState.message = '';
  deckState.kind = null;
}
