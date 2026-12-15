<template>
  <section class="mx" :class="{ 'is-disabled': disabled }" aria-label="DJ keverőpult">
    <!-- ============ MASTER ============ -->
    <header class="mx-panel mx-master">
      <div class="mx-master__top">
        <p class="mx-kicker">Master</p>
        <span class="mx-led-chip" :class="`is-${deckState.phase}`">
          <i class="mx-led" aria-hidden="true" />
          {{ phaseLabel }}
        </span>
        <span class="mx-src" :class="source.cls" :title="source.title">
          <i class="mx-src__dot" aria-hidden="true" />
          {{ source.label }}
        </span>
      </div>

      <div class="mx-master__now">
        <h2 class="mx-master__title" :title="nowPlaying?.Title">
          {{ nowPlaying?.Title || 'Nincs aktív szám' }}
        </h2>
        <p class="mx-master__artist">{{ nowPlaying?.Artist || 'Válassz a setlistből, vagy indítsd a következőt' }}</p>
        <div class="mx-chips">
          <span v-if="nowPlaying?.Bpm" class="mx-chip"><b>{{ Math.round(nowPlaying.Bpm) }}</b> BPM</span>
          <span v-if="nowPlaying?.DurationSeconds" class="mx-chip">{{ durationLabel }}</span>
          <span class="mx-chip mx-chip--xf"><b>{{ crossfadeSeconds }}</b> s crossfade</span>
        </div>
      </div>

      <div class="mx-vu" role="img" :aria-label="`Kivezérlés ${Math.round(level * 100)} százalék`">
        <div v-for="ch in vuChannels" :key="ch.id" class="mx-vu__row">
          <span class="mx-vu__tag">{{ ch.id }}</span>
          <div class="mx-vu__bar">
            <i
              v-for="n in VU_SEGMENTS"
              :key="n"
              class="mx-vu__seg"
              :class="[segZone(n - 1), { 'is-lit': n <= ch.lit, 'is-peak': n === ch.lit && isPlaying }]"
            />
          </div>
        </div>
        <div class="mx-vu__scale" aria-hidden="true">
          <span>-40</span><span>-20</span><span>-6</span><span>0 dB</span>
        </div>
      </div>

      <p v-if="deckState.message" class="mx-alert" :class="`is-${deckState.phase}`" role="status">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 2 21h20L12 3Zm1 14h-2v-2h2v2Zm0-4h-2V9h2v4Z" /></svg>
        <span>{{ deckState.message }}</span>
      </p>
    </header>

    <!-- ============ DECKS ============ -->
    <div class="mx-decks">
      <article
        v-for="d in decks"
        :key="d.id"
        class="mx-panel mx-deck"
        :class="[
          `mx-deck--${d.id}`,
          { 'is-active': d.active, 'is-playing': d.playing, 'is-cued': d.slot.phase === 'cued' },
        ]"
      >
        <div class="mx-deck__head">
          <span class="mx-deck__name">Deck {{ d.id.toUpperCase() }}</span>
          <span class="mx-deck__state">{{ d.stateLabel }}</span>
        </div>

        <div class="mx-deck__body">
          <div class="mx-platter" aria-hidden="true">
            <div class="mx-platter__disc">
              <span class="mx-platter__label"><i /></span>
            </div>
            <span class="mx-platter__ring" />
          </div>

          <div class="mx-fader-wrap">
            <div class="mx-meter-v" aria-hidden="true">
              <i
                v-for="n in DECK_SEGMENTS"
                :key="n"
                class="mx-meter-v__seg"
                :class="[n > 8 ? 'hot' : n > 6 ? 'warn' : 'ok', { 'is-lit': n <= d.lit }]"
              />
            </div>
            <div class="mx-fader">
              <i class="mx-fader__ticks" aria-hidden="true" />
              <input
                class="mx-range mx-range--gain"
                type="range"
                min="0"
                max="1"
                step="0.01"
                :value="d.gain"
                :style="fillStyle(d.gain)"
                :aria-label="`Deck ${d.id.toUpperCase()} gain`"
                :disabled="disabled"
                @input="onGain(d.id, $event)"
              />
            </div>
          </div>
        </div>

        <p class="mx-deck__track" :title="d.trackLabel">{{ d.trackLabel }}</p>

        <p v-if="d.slot.phase === 'loading'" class="mx-deck__load" role="status">
          <span class="mx-deck__hourglass" aria-hidden="true">⏳</span>
          {{ d.loadText }}
        </p>
        <p v-else-if="d.failed && d.slot.message" class="mx-deck__fail" :class="`is-${d.slot.phase}`" role="alert">
          {{ d.slot.message }}
        </p>
        <button
          v-if="d.showRetry"
          type="button"
          class="mx-btn mx-btn--retry"
          :disabled="disabled"
          :aria-label="`Deck ${d.id.toUpperCase()} újra`"
          title="A deck újra-előkészítése ugyanarra a tételre"
          @click="emit('retry', d.id)"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 5V2L7 6.5 12 11V8a5 5 0 1 1-5 5H5a7 7 0 1 0 7-8Z" />
          </svg>
          Újra
        </button>

        <div
          class="mx-dprog"
          :class="{ 'is-seekable': d.seekable, 'is-idle': !d.hasProgress }"
          :aria-label="`Deck ${d.id.toUpperCase()} lejátszási pozíció`"
        >
          <div class="mx-dprog__times">
            <span aria-label="Eltelt idő">{{ formatTime(d.position) }}</span>
            <span aria-label="Teljes hossz">{{ d.hasDuration ? formatTime(d.progress.durationSec) : '–:––' }}</span>
          </div>
          <input
            class="mx-range mx-range--progress"
            type="range"
            min="0"
            :max="d.progressMax"
            step="0.1"
            :value="d.position"
            :style="d.progressStyle"
            :aria-label="`Deck ${d.id.toUpperCase()} pozíció`"
            :disabled="disabled || !d.seekable"
            @input="onScrub(d.id, $event)"
            @change="onSeekCommit(d.id, $event)"
          />
        </div>

        <div class="mx-deck__btns">
          <button
            type="button"
            class="mx-btn mx-btn--cue"
            :disabled="disabled || d.busy"
            :aria-label="`Deck ${d.id.toUpperCase()} cue`"
            :title="d.busy ? 'A deck éppen szól' : 'A következő szám betöltése erre a deckre (hang nélkül)'"
            @click="emit('cue', d.id)"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4v16l13-8L7 4Z" /></svg>
            CUE
          </button>
          <button
            type="button"
            class="mx-btn mx-btn--deckplay"
            :disabled="disabled || d.slot.phase === 'loading'"
            :aria-label="d.playing ? 'Szünet' : d.slot.phase === 'paused' ? 'Folytatás' : `Deck ${d.id.toUpperCase()} indítása`"
            :title="d.busy ? '' : 'Indítás erre a deckre (a másik deckről átúszik)'"
            @click="emit('deck-play', d.id)"
          >
            <svg v-if="d.playing" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 5h4v14H6V5Zm8 0h4v14h-4V5Z" /></svg>
            <svg v-else viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7L8 5Z" /></svg>
          </button>
        </div>
      </article>
    </div>
    <p v-if="showSeekHint" class="mx-progress__hint">Tekerés csak helyi (Local) hangnál</p>

    <!-- ============ CROSSFADER ============ -->
    <div class="mx-panel mx-xf">
      <div class="mx-xf__head">
        <span class="mx-xf__side mx-xf__side--a" :class="{ 'is-on': xf < 0.5 }">A</span>
        <p class="mx-kicker">Crossfader</p>
        <span class="mx-xf__side mx-xf__side--b" :class="{ 'is-on': xf >= 0.5 }">B</span>
      </div>
      <input
        class="mx-range mx-range--xf"
        type="range"
        min="0"
        max="1"
        step="0.01"
        :value="xf"
        :style="xfStyle"
        aria-label="Crossfader (0 = A, 1 = B)"
        :disabled="disabled"
        @input="onCrossfader"
        @dblclick="resetCrossfader"
      />
      <div class="mx-xf__foot" aria-hidden="true">
        <span>{{ Math.round((1 - xf) * 100) }}%</span>
        <span class="mx-xf__mid" :class="{ 'is-fading': crossfading }">
          {{ crossfading ? `átúszás… ${crossfadeSeconds} s` : `auto ${crossfadeSeconds} s` }}
        </span>
        <span>{{ Math.round(xf * 100) }}%</span>
      </div>
    </div>

    <!-- ============ TRANSPORT ============ -->
    <div class="mx-panel mx-transport">
      <div class="mx-transport__btns">
        <button
          type="button"
          class="mx-btn mx-btn--play"
          :class="{ 'is-playing': isPlaying }"
          :disabled="disabled || deckState.phase === 'loading'"
          :aria-label="isPlaying ? 'Szünet' : 'Lejátszás'"
          @click="togglePlay"
        >
          <span v-if="deckState.phase === 'loading'" class="mx-spin" aria-hidden="true" />
          <svg v-else-if="isPlaying" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 5h4v14H6V5Zm8 0h4v14h-4V5Z" /></svg>
          <svg v-else viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7L8 5Z" /></svg>
        </button>
        <button
          type="button"
          class="mx-btn mx-btn--next"
          :disabled="disabled"
          aria-label="Következő szám"
          @click="emit('next')"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5v14l10-7L5 5Zm11 0h3v14h-3V5Z" /></svg>
        </button>
      </div>

      <div class="mx-vol">
        <div class="mx-vol__head">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 10v4h4l5 4V6L7 10H3Zm13.5 2a4.5 4.5 0 0 0-2.5-4v8a4.5 4.5 0 0 0 2.5-4Z" /></svg>
          <span>Master</span>
          <b>{{ Math.round(deckState.volume * 100) }}</b>
        </div>
        <input
          class="mx-range mx-range--vol"
          type="range"
          min="0"
          max="1"
          step="0.01"
          :value="deckState.volume"
          :style="fillStyle(deckState.volume)"
          aria-label="Master hangerő"
          :disabled="disabled"
          @input="onVolume"
        />
      </div>
    </div>

    <!-- AP_HIDE_SPOTIFY_UI: panel rejtve, a deck Spotify útvonalai megmaradnak. -->
    <div
      v-show="!AP_HIDE_SPOTIFY_UI"
      class="mx-panel mx-spotify"
      :class="{ 'is-on': spotifyConnected }"
      :aria-hidden="AP_HIDE_SPOTIFY_UI"
    >
      <svg class="mx-spotify__logo" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm4.6 14.4a.62.62 0 0 1-.86.2c-2.35-1.44-5.3-1.76-8.78-.97a.62.62 0 1 1-.28-1.21c3.8-.87 7.07-.5 9.7 1.11.3.18.39.57.22.87Zm1.23-2.72a.78.78 0 0 1-1.07.26c-2.69-1.65-6.79-2.13-9.97-1.16a.78.78 0 1 1-.45-1.49c3.63-1.1 8.15-.57 11.23 1.33.37.22.48.7.26 1.06Zm.1-2.83C14.7 8.94 9.4 8.77 6.33 9.7a.93.93 0 1 1-.54-1.78c3.52-1.07 9.38-.86 13.08 1.34a.93.93 0 0 1-.94 1.6Z" />
      </svg>
      <div class="mx-spotify__txt">
        <b>Spotify Connect</b>
        <span>{{ spotifyText }}</span>
      </div>
      <slot name="spotify" :connected="spotifyConnected" :connect="onSpotifyConnect">
        <button
          type="button"
          class="mx-btn mx-btn--spotify"
          :disabled="disabled"
          @click="onSpotifyConnect"
        >
          {{ spotifyConnected ? 'Újra' : 'Csatlakozás' }}
        </button>
      </slot>
    </div>

    <!-- ============ YOUTUBE PREVIEW ============ -->
    <!-- AP_HIDE_YT_UI: a panel (és a deck YT hostok) a DOM-ban marad az apDeck YT útvonalaihoz, de nem látszik. -->
    <div v-show="!AP_HIDE_YT_UI" class="mx-panel mx-yt" :class="{ 'is-visible': isYouTube }" :aria-hidden="AP_HIDE_YT_UI">
      <div class="mx-yt__head">
        <p class="mx-kicker">YouTube előnézet{{ ytPreviewDeck ? ` · Deck ${ytPreviewDeck.toUpperCase()}` : '' }}</p>
        <span class="mx-src is-yt" :class="{ 'is-dim': !isYouTube }">
          <i class="mx-src__dot" aria-hidden="true" />YT
        </span>
      </div>
      <div class="mx-yt__frame">
        <!-- Deckenként külön YouTube lejátszó: a nem előnézett deck is szól (hangerő = crossfader súly), csak rejtve. -->
        <div ref="ytMountA" class="mx-yt__mount" :class="{ 'is-front': ytPreviewDeck === 'a' }" />
        <div ref="ytMountB" class="mx-yt__mount" :class="{ 'is-front': ytPreviewDeck === 'b' }" />
        <div v-if="!isYouTube" class="mx-yt__idle" aria-hidden="true">
          <svg viewBox="0 0 24 24"><path d="M10 15.5v-7l6 3.5-6 3.5ZM21.6 7.2a2.5 2.5 0 0 0-1.8-1.8C18.2 5 12 5 12 5s-6.2 0-7.8.4A2.5 2.5 0 0 0 2.4 7.2C2 8.8 2 12 2 12s0 3.2.4 4.8a2.5 2.5 0 0 0 1.8 1.8C5.8 19 12 19 12 19s6.2 0 7.8-.4a2.5 2.5 0 0 0 1.8-1.8c.4-1.6.4-4.8.4-4.8s0-3.2-.4-4.8Z" /></svg>
          <span>A videó itt jelenik meg YouTube tételnél</span>
        </div>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { AP_HIDE_SPOTIFY_UI, AP_HIDE_YT_UI } from 'src/modules/afterparty/apFlags';

type DeckPhase = 'idle' | 'loading' | 'playing' | 'paused' | 'blocked' | 'error';
type SlotPhase = DeckPhase | 'cued';
type DeckKind = 'local' | 'youtube' | 'spotify' | 'text' | 'missing';
type DeckId = 'a' | 'b';
const DECK_IDS: DeckId[] = ['a', 'b'];

interface MixerDeckState {
  phase: DeckPhase;
  kind: DeckKind | null;
  message: string;
  volume: number;
}

/** Egy deck állapota (apDeck `deckSlots`). */
interface MixerSlot {
  phase: SlotPhase;
  kind: DeckKind | null;
  itemId: number | null;
  title: string;
  artist: string;
  /** Hiba / blokkolás szövege (apDeck `deckSlots[id].message`). */
  message?: string;
  /** Betöltés kezdete (Date.now(), 0 = nem tölt). */
  loadingSince?: number;
  /** Aktuális letöltési próba (1..3), 0 = nincs. */
  attempt?: number;
}

/** Egy deck lejátszási haladása (apDeck `getDeckProgress(deck)`). */
interface MixerProgress {
  positionSec: number;
  /** 0 = ismeretlen */
  durationSec: number;
  /** Csak helyi (Local blob) hangnál igaz */
  canSeek: boolean;
}

/** ApSetlistItem részhalmaza – az ApSetlistItem közvetlenül átadható. */
interface MixerNowPlaying {
  Title: string;
  Artist: string;
  SourceType?: 'Local' | 'Spotify' | 'YouTube' | 'Text' | string;
  Bpm?: number | null;
  DurationSeconds?: number | null;
}

interface MixerNextTrack {
  Title: string;
  Artist?: string;
}

const props = withDefaults(
  defineProps<{
    deckState: MixerDeckState;
    nowPlaying?: MixerNowPlaying | null;
    crossfadeSeconds?: number;
    spotifyConnected?: boolean;
    spotifyStatus?: string;
    /** 0..1 – master kivezérlés (VU) */
    vuLevel?: number;
    /** 0..1 – deckenkénti kivezérlés (VU) */
    vuDeck?: Record<DeckId, number>;
    /** 0 = A, 1 = B */
    crossfader?: number;
    /** Automatikus átúszás folyamatban */
    crossfading?: boolean;
    /** Hallhatóan domináns deck */
    activeDeck?: DeckId;
    gainA?: number;
    gainB?: number;
    disabled?: boolean;
    /** A/B deck állapota (cue/play/pause/üres) */
    slots?: Record<DeckId, MixerSlot>;
    /** A/B deck pozíció/hossz (apDeck.getDeckProgress) */
    progress?: Record<DeckId, MixerProgress>;
    /** A következő várakozó szám – az üres deck címkéjéhez */
    nextTrack?: MixerNextTrack | null;
  }>(),
  {
    nextTrack: null,
    nowPlaying: null,
    crossfadeSeconds: 4,
    spotifyConnected: false,
    spotifyStatus: '',
    vuLevel: 0,
    vuDeck: () => ({ a: 0, b: 0 }),
    crossfader: 0,
    crossfading: false,
    activeDeck: 'a',
    gainA: 0.8,
    gainB: 0.8,
    disabled: false,
    slots: () => ({
      a: { phase: 'idle', kind: null, itemId: null, title: '', artist: '' },
      b: { phase: 'idle', kind: null, itemId: null, title: '', artist: '' },
    }),
    progress: () => ({
      a: { positionSec: 0, durationSec: 0, canSeek: false },
      b: { positionSec: 0, durationSec: 0, canSeek: false },
    }),
  }
);

const emit = defineEmits<{
  play: [];
  pause: [];
  next: [];
  volume: [value: number];
  crossfader: [value: number];
  /** Tekerés (másodperc, deck) – csak Local hangnál. */
  seek: [seconds: number, deck: DeckId];
  /** CUE: a következő szám betöltése a deckre (hang nélkül). */
  cue: [deck: DeckId];
  /** Deck PLAY/PAUSE: szóló deck szünet, cue-zott/üres deck indítás átúszással. */
  'deck-play': [deck: DeckId];
  /** „Újra”: a deck újra-előkészítése ugyanarra a tételre (elakadt betöltés / hiba / blokkolt). */
  retry: [deck: DeckId];
  'gain-a': [value: number];
  'gain-b': [value: number];
  'spotify-connect': [];
  /** Deckenkénti YouTube lejátszó host elem (mountDeckHost(el, deck)-nek adható). */
  'yt-host': [el: HTMLElement | null, deck: DeckId];
}>();

const VU_SEGMENTS = 18;
const DECK_SEGMENTS = 10;

const clamp01 = (v: number) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0);

/* ---------- state ---------- */
const xf = ref(clamp01(props.crossfader));
const gains = ref<Record<DeckId, number>>({ a: clamp01(props.gainA), b: clamp01(props.gainB) });

watch(() => props.crossfader, (v) => (xf.value = clamp01(v)));
watch(() => props.gainA, (v) => (gains.value.a = clamp01(v)));
watch(() => props.gainB, (v) => (gains.value.b = clamp01(v)));

const isPlaying = computed(() => DECK_IDS.some((id) => props.slots[id].phase === 'playing'));
const level = computed(() => clamp01(props.vuLevel));

/** Melyik deck YouTube-videója látszik az előnézetben: az aktív, különben a másik YouTube deck. */
const ytPreviewDeck = computed<DeckId | null>(() => {
  const showing = (id: DeckId) => {
    const slot = props.slots[id];
    return slot.kind === 'youtube' && slot.phase !== 'idle' && slot.phase !== 'blocked' && slot.phase !== 'error';
  };
  if (showing(props.activeDeck)) return props.activeDeck;
  const other: DeckId = props.activeDeck === 'a' ? 'b' : 'a';
  return showing(other) ? other : null;
});
const isYouTube = computed(() => ytPreviewDeck.value != null);

const PHASE_LABEL: Record<DeckPhase, string> = {
  idle: 'Készenlét',
  loading: 'Betöltés',
  playing: 'Élő',
  paused: 'Szünet',
  blocked: 'Blokkolva',
  error: 'Hiba',
};
const phaseLabel = computed(() => PHASE_LABEL[props.deckState.phase] ?? props.deckState.phase);

function kindFromItem(item: MixerNowPlaying | null | undefined): DeckKind | null {
  switch (item?.SourceType) {
    case 'Local': return 'local';
    case 'YouTube': return 'youtube';
    case 'Spotify': return 'spotify';
    case 'Text': return 'text';
    default: return null;
  }
}

const source = computed(() => {
  const kind = props.deckState.kind ?? kindFromItem(props.nowPlaying);
  switch (kind) {
    case 'local': return { label: 'LOCAL', cls: 'is-local', title: 'Blob / helyi MP3' };
    case 'youtube':
      return AP_HIDE_YT_UI
        ? { label: 'ONLINE', cls: 'is-text', title: 'Külső forrás' }
        : { label: 'YT', cls: 'is-yt', title: 'YouTube' };
    case 'spotify': return { label: 'SPOTIFY', cls: 'is-spotify', title: 'Spotify' };
    case 'text': return { label: 'TEXT', cls: 'is-text', title: 'Nincs hang' };
    case 'missing': return { label: 'N/A', cls: 'is-text', title: 'Nincs lejátszható forrás' };
    default: return { label: 'NO SRC', cls: 'is-none', title: 'Nincs forrás' };
  }
});

const durationLabel = computed(() => {
  const s = Math.round(props.nowPlaying?.DurationSeconds ?? 0);
  if (!s) return '';
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
});

const spotifyText = computed(
  () => props.spotifyStatus || (props.spotifyConnected ? 'Csatlakoztatva' : 'Nincs csatlakoztatva')
);

/* ---------- VU ---------- */
const vuChannels = computed(() => [
  { id: 'L', lit: Math.round(level.value * VU_SEGMENTS) },
  { id: 'R', lit: Math.round(clamp01(level.value * 0.93) * VU_SEGMENTS) },
]);
function segZone(i: number): string {
  if (i < 11) return 'ok';
  if (i < 15) return 'warn';
  return 'hot';
}

/* ---------- progress / seek (deckenként) ---------- */
const scrub = reactive<Record<DeckId, { active: boolean; value: number }>>({
  a: { active: false, value: 0 },
  b: { active: false, value: 0 },
});
const scrubTimers: Record<DeckId, number> = { a: 0, b: 0 };

function formatTime(seconds: number): string {
  const total = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h > 0
    ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
    : `${m}:${String(s).padStart(2, '0')}`;
}

function onScrub(id: DeckId, e: Event) {
  window.clearTimeout(scrubTimers[id]);
  scrub[id].active = true;
  scrub[id].value = Number((e.target as HTMLInputElement).value);
}

function onSeekCommit(id: DeckId, e: Event) {
  const value = Number((e.target as HTMLInputElement).value);
  scrub[id].value = value;
  emit('seek', value, id);
  window.clearTimeout(scrubTimers[id]);
  // Rövid ideig tartjuk a húzott értéket, hogy a pozíció ne ugorjon vissza a következő képkockáig.
  scrubTimers[id] = window.setTimeout(() => (scrub[id].active = false), 250);
}

/* ---------- decks ---------- */
const STATE_LABEL: Record<SlotPhase, string> = {
  idle: 'EMPTY',
  loading: 'LOAD',
  cued: 'CUED',
  playing: 'PLAY',
  paused: 'PAUSE',
  blocked: 'N/A',
  error: 'ERROR',
};

/** Ennyi mp betöltés után jelenik meg a „Újra” gomb az elakadt decken. */
const RETRY_AFTER_LOADING_SEC = 10;
/** Másodpercenként frissülő óra – csak amíg valamelyik deck tölt (a „Betöltés… N mp” kijelzéshez). */
const nowMs = ref(Date.now());
let loadClock = 0;

function anyLoading(): boolean {
  return DECK_IDS.some((id) => props.slots[id].phase === 'loading');
}

watch(
  anyLoading,
  (loading) => {
    if (loading && !loadClock) {
      nowMs.value = Date.now();
      loadClock = window.setInterval(() => {
        nowMs.value = Date.now();
      }, 1000);
    } else if (!loading && loadClock) {
      window.clearInterval(loadClock);
      loadClock = 0;
    }
  },
  { immediate: true }
);

const decks = computed(() =>
  DECK_IDS.map((id) => {
    const slot = props.slots[id];
    const progress = props.progress[id];
    const loadSec =
      slot.phase === 'loading' && slot.loadingSince
        ? Math.max(0, Math.floor((nowMs.value - slot.loadingSince) / 1000))
        : null;
    const failed = slot.phase === 'error' || slot.phase === 'blocked';
    const showRetry =
      slot.itemId != null && (failed || (slot.phase === 'loading' && (loadSec ?? 0) >= RETRY_AFTER_LOADING_SEC));
    const live = slot.phase === 'playing' || slot.phase === 'paused' || slot.phase === 'loading';
    const hasProgress = slot.phase === 'playing' || slot.phase === 'paused' || slot.phase === 'cued';
    const hasDuration = progress.durationSec > 0;
    const progressMax = hasDuration ? progress.durationSec : 1;
    const raw = scrub[id].active ? scrub[id].value : progress.positionSec;
    const position = Math.min(progressMax, Math.max(0, Number.isFinite(raw) ? raw : 0));
    const seekable = progress.canSeek && hasDuration && hasProgress;
    const next = props.nextTrack;
    const trackLabel = slot.itemId != null
      ? `${slot.artist ? `${slot.artist}: ` : ''}${slot.title}`
      : next
        ? `Következő: ${next.Artist ? `${next.Artist}: ` : ''}${next.Title}`
        : 'Cue-zd a következőt';
    return {
      id,
      slot,
      progress,
      loadSec,
      loadText:
        `Betöltés…${loadSec != null ? ` ${loadSec} mp` : ''}` +
        ((slot.attempt ?? 0) > 1 ? ` · ${slot.attempt}. próba` : ''),
      failed,
      showRetry,
      active: props.activeDeck === id && live,
      playing: slot.phase === 'playing',
      busy: live,
      gain: gains.value[id],
      // A deck VU az apDeck valódi (Local) / szimulált (YT, Spotify) szintje – már a faderek után.
      lit: Math.round(clamp01(props.vuDeck[id]) * DECK_SEGMENTS),
      stateLabel: STATE_LABEL[slot.phase] ?? slot.phase,
      trackLabel,
      hasProgress,
      hasDuration,
      progressMax,
      position,
      seekable,
      progressStyle: {
        '--fill': `${Math.round(clamp01(hasDuration ? position / progressMax : 0) * 1000) / 10}%`,
      },
    };
  })
);

const showSeekHint = computed(() =>
  decks.value.some((d) => d.hasProgress && d.slot.phase !== 'cued' && !d.progress.canSeek)
);

/* ---------- styling helpers ---------- */
function fillStyle(v: number) {
  return { '--fill': `${Math.round(clamp01(v) * 100)}%` };
}
const xfStyle = computed(() => fillStyle(xf.value));

/* ---------- handlers ---------- */
function togglePlay() {
  if (props.disabled) return;
  if (isPlaying.value) emit('pause');
  else emit('play');
}
function onVolume(e: Event) {
  emit('volume', clamp01(Number((e.target as HTMLInputElement).value)));
}
function onCrossfader(e: Event) {
  xf.value = clamp01(Number((e.target as HTMLInputElement).value));
  emit('crossfader', xf.value);
}
/** Dupla kattintás: a fader a most hallható (aktív) deck oldalára áll – a lejátszó szám teljes hangerőn szól. */
function resetCrossfader() {
  xf.value = props.activeDeck === 'a' ? 0 : 1;
  emit('crossfader', xf.value);
}
function onGain(id: DeckId, e: Event) {
  const v = clamp01(Number((e.target as HTMLInputElement).value));
  gains.value[id] = v;
  if (id === 'a') emit('gain-a', v);
  else emit('gain-b', v);
}
function onSpotifyConnect() {
  emit('spotify-connect');
}

/* ---------- YouTube hostok ---------- */
// A YT.Player lecseréli a kapott elemet iframe-re, ezért a Vue által kezelt
// `.mx-yt__mount` konténerbe deckenként egy kézzel létrehozott gyerek div kerül.
const ytMountA = ref<HTMLElement | null>(null);
const ytMountB = ref<HTMLElement | null>(null);
const ytHosts: Record<DeckId, HTMLElement | null> = { a: null, b: null };

function mountYtHost(id: DeckId, mount: HTMLElement | null) {
  if (!mount) return;
  const host = document.createElement('div');
  host.className = 'mx-yt__host';
  mount.appendChild(host);
  ytHosts[id] = host;
  emit('yt-host', host, id);
}

onMounted(() => {
  mountYtHost('a', ytMountA.value);
  mountYtHost('b', ytMountB.value);
});

onBeforeUnmount(() => {
  if (loadClock) window.clearInterval(loadClock);
  loadClock = 0;
  window.clearTimeout(scrubTimers.a);
  window.clearTimeout(scrubTimers.b);
  for (const id of DECK_IDS) {
    emit('yt-host', null, id);
    ytHosts[id] = null;
  }
});

defineExpose({ ytHosts });
</script>

<style scoped>
.mx {
  --mx-gold: var(--ap-gold, #f5b942);
  --mx-gold-soft: var(--ap-gold-soft, #fff76a);
  --mx-cyan: var(--ap-cyan, #0ea5e9);
  --mx-teal: var(--ap-teal, #14b8a6);
  --mx-ink: var(--ap-ink, #f8fafc);
  --mx-muted: var(--ap-muted, #94a3b8);
  --mx-line: var(--ap-line, rgba(248, 250, 252, 0.12));
  --mx-ok: #34d399;
  --mx-warn: #fbbf24;
  --mx-hot: #fb4a5f;
  --mx-yt: #ff3b4e;
  --mx-spotify: #1ed760;
  --mx-radius: 18px;
  --fader-len: 126px;

  display: flex;
  flex-direction: column;
  gap: 10px;
  width: 100%;
  max-width: 560px;
  margin: 0 auto;
  padding: 0 env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left);
  color: var(--mx-ink);
  -webkit-tap-highlight-color: transparent;
  user-select: none;
  -webkit-user-select: none;
}

.mx.is-disabled {
  opacity: 0.6;
  pointer-events: none;
}

/* ---------- panels ---------- */
.mx-panel {
  position: relative;
  padding: 12px;
  border-radius: var(--mx-radius);
  background:
    linear-gradient(180deg, rgba(255, 255, 255, 0.04), rgba(255, 255, 255, 0) 38%),
    var(--ap-panel, rgba(12, 16, 28, 0.9));
  backdrop-filter: blur(16px);
  -webkit-backdrop-filter: blur(16px);
  border: 1px solid rgba(245, 185, 66, 0.14);
  box-shadow:
    0 14px 36px rgba(0, 0, 0, 0.4),
    inset 0 1px 0 rgba(255, 255, 255, 0.05);
}

.mx-kicker {
  margin: 0;
  color: var(--mx-gold);
  font-size: 0.68rem;
  font-weight: 700;
  letter-spacing: 0.2em;
  text-transform: uppercase;
}

/* ---------- master ---------- */
.mx-master {
  display: flex;
  flex-direction: column;
  gap: 10px;
  overflow: hidden;
  border-color: transparent;
  background:
    linear-gradient(160deg, rgba(245, 185, 66, 0.13), rgba(14, 165, 233, 0.08) 45%, rgba(12, 16, 28, 0.95)) padding-box,
    linear-gradient(125deg, rgba(245, 185, 66, 0.7), rgba(14, 165, 233, 0.35), rgba(255, 247, 106, 0.45)) border-box;
}

.mx-master::after {
  content: '';
  position: absolute;
  right: -16%;
  top: -30%;
  width: 55%;
  height: 90%;
  pointer-events: none;
  background: radial-gradient(circle, rgba(14, 165, 233, 0.16), transparent 68%);
}

.mx-master > * {
  position: relative;
  z-index: 1;
}

.mx-master__top {
  display: flex;
  align-items: center;
  gap: 8px;
}

.mx-master__top .mx-kicker {
  margin-right: auto;
}

.mx-master__title {
  margin: 0;
  font-size: clamp(1.25rem, 5.6vw, 1.7rem);
  line-height: 1.12;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  overflow-wrap: anywhere;
}

.mx-master__artist {
  margin: 3px 0 0;
  color: var(--mx-muted);
  font-size: 0.86rem;
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.mx-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 9px;
}

.mx-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-height: 22px;
  padding: 0 9px;
  border-radius: 999px;
  border: 1px solid var(--mx-line);
  background: rgba(255, 255, 255, 0.04);
  color: var(--mx-muted);
  font-size: 0.68rem;
  font-weight: 600;
  letter-spacing: 0.04em;
}

.mx-chip b {
  color: var(--mx-ink);
  font-weight: 800;
}

.mx-chip--xf {
  color: var(--mx-cyan);
  border-color: rgba(14, 165, 233, 0.3);
}

.mx-chip--xf b {
  color: var(--mx-cyan);
}

/* LED chip */
.mx-led-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 22px;
  padding: 0 9px 0 7px;
  border-radius: 999px;
  border: 1px solid var(--mx-line);
  background: rgba(0, 0, 0, 0.3);
  color: var(--mx-muted);
  font-size: 0.66rem;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}

.mx-led {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #475569;
}

.mx-led-chip.is-playing {
  color: var(--mx-ok);
  border-color: rgba(52, 211, 153, 0.35);
}
.mx-led-chip.is-playing .mx-led {
  background: var(--mx-ok);
  box-shadow: 0 0 8px var(--mx-ok);
  animation: mx-blink 1.4s ease-in-out infinite;
}
.mx-led-chip.is-loading,
.mx-led-chip.is-paused {
  color: var(--mx-warn);
  border-color: rgba(251, 191, 36, 0.35);
}
.mx-led-chip.is-loading .mx-led,
.mx-led-chip.is-paused .mx-led {
  background: var(--mx-warn);
  box-shadow: 0 0 8px var(--mx-warn);
}
.mx-led-chip.is-loading .mx-led {
  animation: mx-blink 0.7s ease-in-out infinite;
}
.mx-led-chip.is-blocked,
.mx-led-chip.is-error {
  color: var(--mx-hot);
  border-color: rgba(251, 74, 95, 0.4);
}
.mx-led-chip.is-blocked .mx-led,
.mx-led-chip.is-error .mx-led {
  background: var(--mx-hot);
  box-shadow: 0 0 8px var(--mx-hot);
}

/* source badge */
.mx-src {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 22px;
  padding: 0 9px;
  border-radius: 999px;
  border: 1px solid var(--mx-line);
  background: rgba(0, 0, 0, 0.28);
  font-size: 0.68rem;
  font-weight: 800;
  letter-spacing: 0.1em;
  color: var(--mx-muted);
}

.mx-src__dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: currentColor;
}

.mx-src.is-local {
  color: var(--mx-ok);
  border-color: rgba(52, 211, 153, 0.4);
  background: rgba(52, 211, 153, 0.08);
}
.mx-src.is-yt {
  color: var(--mx-yt);
  border-color: rgba(255, 59, 78, 0.42);
  background: rgba(255, 59, 78, 0.09);
}
.mx-src.is-spotify {
  color: var(--mx-spotify);
  border-color: rgba(30, 215, 96, 0.42);
  background: rgba(30, 215, 96, 0.09);
}
.mx-src.is-dim {
  opacity: 0.45;
}

/* ---------- progress / seek ---------- */
/* Deckenkénti haladás: idők a sáv fölött (a deck panel keskeny), a sáv a deck színét viszi. */
.mx-dprog {
  display: flex;
  flex-direction: column;
  gap: 0;
  min-width: 0;
}

.mx-dprog__times {
  display: flex;
  justify-content: space-between;
  gap: 6px;
  padding: 0 2px;
  color: var(--mx-ink);
  font-size: 0.74rem;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  letter-spacing: 0.02em;
}

.mx-dprog__times span:last-child {
  color: var(--mx-muted);
}

.mx-dprog.is-idle .mx-dprog__times span {
  color: var(--mx-muted);
}

.mx-dprog .mx-range--progress {
  --rng: var(--deck-accent);
}

.mx-dprog .mx-range--progress::-webkit-slider-runnable-track {
  background: linear-gradient(90deg, var(--deck-accent) var(--fill), rgba(255, 255, 255, 0.1) var(--fill));
}

.mx-dprog .mx-range--progress::-moz-range-track {
  background: linear-gradient(90deg, var(--deck-accent) var(--fill), rgba(255, 255, 255, 0.1) var(--fill));
}

.mx-progress__hint {
  margin: -4px 0 0;
  padding-left: 4px;
  color: rgba(148, 163, 184, 0.7);
  font-size: 0.64rem;
  font-weight: 600;
  letter-spacing: 0.06em;
  text-transform: uppercase;
}

.mx-range--progress {
  --rng: var(--mx-cyan);
  height: 28px;
  touch-action: pan-y;
}

.mx-range--progress::-webkit-slider-runnable-track {
  height: 8px;
  background: linear-gradient(90deg, var(--mx-cyan), var(--mx-gold-soft) var(--fill), rgba(255, 255, 255, 0.1) var(--fill));
}
.mx-range--progress::-moz-range-track {
  height: 8px;
  background: linear-gradient(90deg, var(--mx-cyan), var(--mx-gold-soft) var(--fill), rgba(255, 255, 255, 0.1) var(--fill));
}
.mx-range--progress::-webkit-slider-thumb {
  width: 16px;
  height: 16px;
  margin-top: -4px;
  border-radius: 50%;
  background: radial-gradient(circle at 35% 30%, #fff, var(--mx-gold-soft) 70%);
  box-shadow: 0 0 10px rgba(245, 185, 66, 0.6);
}
.mx-range--progress::-moz-range-thumb {
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: radial-gradient(circle at 35% 30%, #fff, var(--mx-gold-soft) 70%);
  box-shadow: 0 0 10px rgba(245, 185, 66, 0.6);
}

/* Nem tekerhető (YT / Spotify / üresjárat): nincs fogantyú, a sáv csak jelzi az időt. */
.mx-range--progress:disabled {
  cursor: default;
}
.mx-range--progress:disabled::-webkit-slider-thumb {
  width: 0;
  height: 0;
  box-shadow: none;
  border: 0;
  background: transparent;
}
.mx-range--progress:disabled::-moz-range-thumb {
  width: 0;
  height: 0;
  box-shadow: none;
  border: 0;
  background: transparent;
}

/* ---------- VU (master) ---------- */
.mx-vu {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 8px 10px 6px;
  border-radius: 12px;
  background: rgba(3, 6, 14, 0.7);
  border: 1px solid rgba(255, 255, 255, 0.06);
  box-shadow: inset 0 2px 8px rgba(0, 0, 0, 0.5);
}

.mx-vu__row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.mx-vu__tag {
  width: 10px;
  color: var(--mx-muted);
  font-size: 0.62rem;
  font-weight: 800;
}

.mx-vu__bar {
  flex: 1;
  display: grid;
  grid-template-columns: repeat(18, 1fr);
  gap: 2px;
}

.mx-vu__seg {
  height: 9px;
  border-radius: 2px;
  background: rgba(255, 255, 255, 0.07);
  transition:
    background-color 90ms linear,
    box-shadow 90ms linear;
}

.mx-vu__seg.ok.is-lit {
  background: linear-gradient(180deg, #5eead4, var(--mx-ok));
  box-shadow: 0 0 6px rgba(52, 211, 153, 0.5);
}
.mx-vu__seg.warn.is-lit {
  background: linear-gradient(180deg, var(--mx-gold-soft), var(--mx-warn));
  box-shadow: 0 0 6px rgba(251, 191, 36, 0.5);
}
.mx-vu__seg.hot.is-lit {
  background: linear-gradient(180deg, #ff8a98, var(--mx-hot));
  box-shadow: 0 0 7px rgba(251, 74, 95, 0.6);
}
.mx-vu__seg.is-peak {
  animation: mx-peak 0.5s ease-in-out infinite alternate;
}

.mx-vu__scale {
  display: flex;
  justify-content: space-between;
  padding-left: 18px;
  color: rgba(148, 163, 184, 0.6);
  font-size: 0.56rem;
  font-weight: 600;
  letter-spacing: 0.06em;
}

/* alert strip */
.mx-alert {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  margin: 0;
  padding: 8px 10px;
  border-radius: 12px;
  border: 1px solid rgba(251, 191, 36, 0.3);
  background: rgba(251, 191, 36, 0.08);
  color: #fde68a;
  font-size: 0.78rem;
  line-height: 1.35;
}
.mx-alert svg {
  flex: none;
  width: 16px;
  height: 16px;
  margin-top: 1px;
  fill: currentColor;
}
.mx-alert.is-error {
  border-color: rgba(251, 74, 95, 0.4);
  background: rgba(251, 74, 95, 0.1);
  color: #fecdd3;
}

/* ---------- decks ---------- */
.mx-decks {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
}

.mx-deck {
  --deck-accent: var(--mx-cyan);
  --deck-glow: rgba(14, 165, 233, 0.35);
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
  padding: 10px;
  transition:
    border-color 0.25s ease,
    box-shadow 0.25s ease,
    opacity 0.25s ease;
}

.mx-deck--b {
  --deck-accent: var(--mx-gold);
  --deck-glow: rgba(245, 185, 66, 0.35);
}

.mx-deck:not(.is-active) {
  opacity: 0.82;
}

.mx-deck.is-active {
  border-color: color-mix(in srgb, var(--deck-accent) 55%, transparent);
  box-shadow:
    0 14px 36px rgba(0, 0, 0, 0.4),
    0 0 22px var(--deck-glow),
    inset 0 1px 0 rgba(255, 255, 255, 0.07);
}

.mx-deck__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.mx-deck__name {
  color: var(--deck-accent);
  font-size: 0.72rem;
  font-weight: 800;
  letter-spacing: 0.14em;
  text-transform: uppercase;
}

.mx-deck__state {
  padding: 1px 7px;
  border-radius: 6px;
  background: rgba(0, 0, 0, 0.4);
  border: 1px solid var(--mx-line);
  color: var(--mx-muted);
  font-size: 0.58rem;
  font-weight: 800;
  letter-spacing: 0.12em;
}

.mx-deck.is-cued .mx-deck__state {
  color: var(--mx-gold-soft);
  border-color: rgba(245, 185, 66, 0.45);
}

.mx-deck.is-playing .mx-deck__state {
  color: var(--mx-ok);
  border-color: rgba(52, 211, 153, 0.4);
}

.mx-deck__body {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

/* platter */
.mx-platter {
  position: relative;
  flex: none;
  width: 76px;
  height: 76px;
}

.mx-platter__disc {
  position: absolute;
  inset: 0;
  border-radius: 50%;
  background:
    conic-gradient(from 20deg, rgba(255, 255, 255, 0.09), transparent 18%, rgba(255, 255, 255, 0.12) 50%, transparent 68%, rgba(255, 255, 255, 0.09)),
    repeating-radial-gradient(circle at 50% 50%, #090c16 0 2px, #121829 2px 3px);
  box-shadow:
    0 6px 14px rgba(0, 0, 0, 0.55),
    inset 0 0 0 1px rgba(255, 255, 255, 0.06);
}

.mx-deck.is-playing .mx-platter__disc {
  animation: mx-spin 2.4s linear infinite;
}

.mx-platter__label {
  position: absolute;
  inset: 31%;
  display: grid;
  place-items: center;
  border-radius: 50%;
  background: radial-gradient(circle at 35% 30%, color-mix(in srgb, var(--deck-accent) 85%, #fff), var(--deck-accent) 60%, #1a1205);
  box-shadow: 0 0 10px var(--deck-glow);
}

.mx-platter__label i {
  position: absolute;
  top: 3px;
  width: 3px;
  height: 7px;
  border-radius: 2px;
  background: rgba(7, 10, 20, 0.7);
}

.mx-platter__label::after {
  content: '';
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: #05070f;
}

.mx-platter__ring {
  position: absolute;
  inset: -3px;
  border-radius: 50%;
  border: 2px solid transparent;
  pointer-events: none;
}

.mx-deck.is-active .mx-platter__ring {
  border-color: color-mix(in srgb, var(--deck-accent) 55%, transparent);
  box-shadow: 0 0 12px var(--deck-glow);
}

/* meter + fader */
.mx-fader-wrap {
  display: flex;
  align-items: center;
  gap: 5px;
}

.mx-meter-v {
  display: flex;
  flex-direction: column-reverse;
  gap: 2px;
  width: 7px;
  height: var(--fader-len);
}

.mx-meter-v__seg {
  flex: 1;
  border-radius: 1.5px;
  background: rgba(255, 255, 255, 0.07);
  transition: background-color 90ms linear;
}
.mx-meter-v__seg.ok.is-lit { background: var(--mx-ok); }
.mx-meter-v__seg.warn.is-lit { background: var(--mx-warn); }
.mx-meter-v__seg.hot.is-lit { background: var(--mx-hot); }

.mx-fader {
  position: relative;
  width: 40px;
  height: var(--fader-len);
  touch-action: none;
}

.mx-fader__ticks {
  position: absolute;
  left: 50%;
  top: 8px;
  bottom: 8px;
  width: 22px;
  margin-left: -11px;
  pointer-events: none;
  background: repeating-linear-gradient(
    180deg,
    rgba(148, 163, 184, 0.4) 0 1px,
    transparent 1px calc((var(--fader-len) - 16px) / 11)
  );
  -webkit-mask: linear-gradient(90deg, #000 0 4px, transparent 4px calc(100% - 4px), #000 calc(100% - 4px));
  mask: linear-gradient(90deg, #000 0 4px, transparent 4px calc(100% - 4px), #000 calc(100% - 4px));
}

.mx-range--gain {
  position: absolute;
  left: 50%;
  top: 50%;
  width: var(--fader-len);
  height: 44px;
  margin: -22px 0 0 calc(var(--fader-len) / -2);
  transform: rotate(-90deg);
}

.mx-deck__track {
  margin: 0;
  min-height: 1.2em;
  color: var(--mx-muted);
  font-size: 0.74rem;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.mx-deck.is-active .mx-deck__track {
  color: var(--mx-ink);
}

.mx-deck__load,
.mx-deck__fail {
  margin: 0;
  font-size: 0.78rem;
  font-weight: 700;
  line-height: 1.3;
}

.mx-deck__load {
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--mx-warn);
  font-variant-numeric: tabular-nums;
}

.mx-deck__fail {
  padding: 6px 10px;
  border-radius: 10px;
  border: 1px solid rgba(251, 191, 36, 0.4);
  background: rgba(251, 191, 36, 0.1);
  color: #fde68a;
}

.mx-deck__fail.is-error {
  border-color: rgba(251, 113, 133, 0.55);
  background: rgba(244, 63, 94, 0.14);
  color: #fecdd3;
}

.mx-btn--retry {
  width: 100%;
  min-height: 44px;
  color: #1a1204;
  border: 0;
  background: linear-gradient(180deg, var(--mx-gold-soft), var(--mx-gold));
  letter-spacing: 0.06em;
  font-size: 0.9rem;
}

.mx-deck__btns {
  display: grid;
  grid-template-columns: 1fr 48px;
  gap: 8px;
}

/* ---------- crossfader ---------- */
.mx-xf {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding-bottom: 8px;
}

.mx-xf__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.mx-xf__side {
  display: grid;
  place-items: center;
  width: 26px;
  height: 22px;
  border-radius: 6px;
  border: 1px solid var(--mx-line);
  background: rgba(0, 0, 0, 0.35);
  color: var(--mx-muted);
  font-size: 0.72rem;
  font-weight: 800;
  transition:
    color 0.15s ease,
    box-shadow 0.15s ease,
    border-color 0.15s ease;
}
.mx-xf__side--a.is-on {
  color: var(--mx-cyan);
  border-color: rgba(14, 165, 233, 0.6);
  box-shadow: 0 0 12px rgba(14, 165, 233, 0.35);
}
.mx-xf__side--b.is-on {
  color: var(--mx-gold);
  border-color: rgba(245, 185, 66, 0.6);
  box-shadow: 0 0 12px rgba(245, 185, 66, 0.35);
}

.mx-xf__foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  color: var(--mx-muted);
  font-size: 0.64rem;
  font-weight: 700;
  letter-spacing: 0.06em;
}
.mx-xf__mid.is-fading {
  color: var(--mx-cyan);
  animation: mx-blink 0.9s ease-in-out infinite;
}
.mx-xf__mid {
  color: rgba(148, 163, 184, 0.7);
  text-transform: uppercase;
}

/* ---------- ranges (shared) ---------- */
.mx-range {
  --fill: 50%;
  -webkit-appearance: none;
  appearance: none;
  display: block;
  width: 100%;
  height: 44px;
  margin: 0;
  background: transparent;
  cursor: pointer;
  outline: none;
}

.mx-range::-webkit-slider-runnable-track {
  height: 6px;
  border-radius: 999px;
  background: linear-gradient(90deg, var(--rng, var(--mx-gold)) var(--fill), rgba(255, 255, 255, 0.1) var(--fill));
  box-shadow: inset 0 1px 3px rgba(0, 0, 0, 0.6);
}
.mx-range::-moz-range-track {
  height: 6px;
  border-radius: 999px;
  background: linear-gradient(90deg, var(--rng, var(--mx-gold)) var(--fill), rgba(255, 255, 255, 0.1) var(--fill));
  box-shadow: inset 0 1px 3px rgba(0, 0, 0, 0.6);
}

.mx-range::-webkit-slider-thumb {
  -webkit-appearance: none;
  appearance: none;
  width: 18px;
  height: 34px;
  margin-top: -14px;
  border-radius: 5px;
  border: 1px solid rgba(255, 255, 255, 0.22);
  background:
    linear-gradient(90deg, transparent calc(50% - 1px), var(--rng, var(--mx-gold)) calc(50% - 1px), var(--rng, var(--mx-gold)) calc(50% + 1px), transparent calc(50% + 1px)),
    linear-gradient(180deg, #4a5268, #1b2132 55%, #121726);
  box-shadow:
    0 4px 10px rgba(0, 0, 0, 0.6),
    inset 0 1px 0 rgba(255, 255, 255, 0.18);
}
.mx-range::-moz-range-thumb {
  box-sizing: border-box;
  width: 18px;
  height: 34px;
  border-radius: 5px;
  border: 1px solid rgba(255, 255, 255, 0.22);
  background:
    linear-gradient(90deg, transparent calc(50% - 1px), var(--rng, var(--mx-gold)) calc(50% - 1px), var(--rng, var(--mx-gold)) calc(50% + 1px), transparent calc(50% + 1px)),
    linear-gradient(180deg, #4a5268, #1b2132 55%, #121726);
  box-shadow:
    0 4px 10px rgba(0, 0, 0, 0.6),
    inset 0 1px 0 rgba(255, 255, 255, 0.18);
}

.mx-range:focus-visible::-webkit-slider-thumb {
  outline: 2px solid var(--mx-gold-soft);
  outline-offset: 2px;
}
.mx-range:focus-visible::-moz-range-thumb {
  outline: 2px solid var(--mx-gold-soft);
  outline-offset: 2px;
}
.mx-range:active::-webkit-slider-thumb {
  box-shadow:
    0 0 14px var(--rng, var(--mx-gold)),
    inset 0 1px 0 rgba(255, 255, 255, 0.25);
}

.mx-range--gain {
  --rng: var(--deck-accent);
  touch-action: none;
}
.mx-range--vol {
  --rng: var(--mx-gold);
  touch-action: pan-y;
}

/* crossfader: bi-color track, wide cap */
.mx-range--xf {
  touch-action: pan-y;
}
.mx-range--xf::-webkit-slider-runnable-track {
  height: 8px;
  background: linear-gradient(90deg, var(--mx-cyan), rgba(255, 255, 255, 0.14) 48%, rgba(255, 255, 255, 0.14) 52%, var(--mx-gold));
}
.mx-range--xf::-moz-range-track {
  height: 8px;
  background: linear-gradient(90deg, var(--mx-cyan), rgba(255, 255, 255, 0.14) 48%, rgba(255, 255, 255, 0.14) 52%, var(--mx-gold));
}
.mx-range--xf::-webkit-slider-thumb {
  width: 30px;
  height: 38px;
  margin-top: -15px;
  border-radius: 6px;
}
.mx-range--xf::-moz-range-thumb {
  width: 30px;
  height: 38px;
  border-radius: 6px;
}

/* ---------- buttons ---------- */
.mx-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-width: 44px;
  min-height: 44px;
  padding: 0 12px;
  border-radius: 12px;
  border: 1px solid rgba(255, 255, 255, 0.14);
  background: linear-gradient(180deg, rgba(255, 255, 255, 0.09), rgba(255, 255, 255, 0.03));
  color: var(--mx-ink);
  font-size: 0.78rem;
  font-weight: 800;
  letter-spacing: 0.1em;
  cursor: pointer;
  transition:
    transform 0.12s ease,
    border-color 0.15s ease,
    box-shadow 0.15s ease,
    background 0.15s ease;
}

.mx-btn svg {
  width: 20px;
  height: 20px;
  fill: currentColor;
}

.mx-btn:not(:disabled):active {
  transform: scale(0.95);
}

.mx-btn:focus-visible {
  outline: 2px solid var(--mx-gold-soft);
  outline-offset: 2px;
}

.mx-btn:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

.mx-btn--cue {
  color: var(--deck-accent);
  border-color: color-mix(in srgb, var(--deck-accent) 45%, transparent);
  background: linear-gradient(180deg, color-mix(in srgb, var(--deck-accent) 16%, transparent), rgba(255, 255, 255, 0.02));
}
.mx-btn--cue svg {
  width: 14px;
  height: 14px;
}
.mx-btn--cue:not(:disabled):active {
  box-shadow: 0 0 16px var(--deck-glow);
}

.mx-btn--deckplay {
  padding: 0;
}

/* transport */
.mx-transport {
  display: grid;
  grid-template-columns: auto 1fr;
  align-items: center;
  gap: 14px;
}

.mx-transport__btns {
  display: flex;
  align-items: center;
  gap: 10px;
}

.mx-btn--play {
  width: 64px;
  height: 64px;
  padding: 0;
  border-radius: 50%;
  border: 0;
  color: #1a1204;
  background: radial-gradient(circle at 32% 26%, var(--mx-gold-soft), var(--mx-gold) 62%, #b9801a);
  box-shadow:
    0 8px 22px rgba(245, 185, 66, 0.35),
    inset 0 1px 0 rgba(255, 255, 255, 0.5);
}
.mx-btn--play svg {
  width: 28px;
  height: 28px;
}
.mx-btn--play.is-playing {
  box-shadow:
    0 8px 26px rgba(245, 185, 66, 0.5),
    0 0 0 4px rgba(245, 185, 66, 0.16),
    inset 0 1px 0 rgba(255, 255, 255, 0.5);
}

.mx-btn--next {
  width: 50px;
  height: 50px;
  padding: 0;
  border-radius: 50%;
}

.mx-spin {
  width: 24px;
  height: 24px;
  border-radius: 50%;
  border: 3px solid rgba(26, 18, 4, 0.25);
  border-top-color: #1a1204;
  animation: mx-spin 0.8s linear infinite;
}

/* master volume */
.mx-vol {
  min-width: 0;
}

.mx-vol__head {
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--mx-muted);
  font-size: 0.66rem;
  font-weight: 700;
  letter-spacing: 0.14em;
  text-transform: uppercase;
}
.mx-vol__head svg {
  width: 15px;
  height: 15px;
  fill: currentColor;
}
.mx-vol__head b {
  margin-left: auto;
  color: var(--mx-gold);
  font-size: 0.86rem;
  letter-spacing: 0;
  font-variant-numeric: tabular-nums;
}

/* ---------- spotify ---------- */
.mx-spotify {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
}

.mx-spotify__logo {
  flex: none;
  width: 30px;
  height: 30px;
  fill: #5b6578;
  transition: fill 0.2s ease, filter 0.2s ease;
}
.mx-spotify.is-on .mx-spotify__logo {
  fill: var(--mx-spotify);
  filter: drop-shadow(0 0 6px rgba(30, 215, 96, 0.5));
}

.mx-spotify__txt {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-width: 0;
  gap: 1px;
}
.mx-spotify__txt b {
  font-size: 0.82rem;
  font-weight: 700;
}
.mx-spotify__txt span {
  color: var(--mx-muted);
  font-size: 0.72rem;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.mx-spotify.is-on .mx-spotify__txt span {
  color: var(--mx-spotify);
}

.mx-btn--spotify {
  flex: none;
  font-size: 0.7rem;
  letter-spacing: 0.06em;
  color: #04130a;
  border: 0;
  background: linear-gradient(180deg, #3bf082, var(--mx-spotify));
}
.mx-spotify.is-on .mx-btn--spotify {
  color: var(--mx-spotify);
  background: rgba(30, 215, 96, 0.1);
  border: 1px solid rgba(30, 215, 96, 0.4);
}

/* ---------- youtube ---------- */
.mx-yt {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 12px;
}

.mx-yt__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.mx-yt__frame {
  position: relative;
  width: 100%;
  overflow: hidden;
  border-radius: 12px;
  background: #02040a;
  border: 1px solid rgba(255, 255, 255, 0.06);
  aspect-ratio: 16 / 9;
  transition: aspect-ratio 0.25s ease;
}

/* nem-YT tételnél kompakt sáv (az iframe így is él, 1px-es előtöltés nélkül is stabil) */
.mx-yt:not(.is-visible) .mx-yt__frame {
  aspect-ratio: auto;
  height: 58px;
}

.mx-yt__mount,
.mx-yt__mount :deep(.mx-yt__host),
.mx-yt__mount :deep(iframe) {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  border: 0;
}

.mx-yt:not(.is-visible) .mx-yt__mount {
  opacity: 0;
  pointer-events: none;
}

/* Két deck, két iframe egymáson: csak az előnézett (front) látszik, a másik rejtve is szól. */
.mx-yt__mount:not(.is-front) {
  opacity: 0;
  pointer-events: none;
  z-index: 0;
}

.mx-yt__mount.is-front {
  z-index: 1;
}

.mx-yt__idle {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 0 14px;
  color: var(--mx-muted);
  font-size: 0.74rem;
  text-align: left;
  background: repeating-linear-gradient(135deg, rgba(255, 255, 255, 0.025) 0 8px, transparent 8px 16px);
}
.mx-yt__idle svg {
  flex: none;
  width: 24px;
  height: 24px;
  fill: rgba(255, 59, 78, 0.55);
}

/* ---------- animations ---------- */
@keyframes mx-spin {
  to {
    transform: rotate(360deg);
  }
}
@keyframes mx-blink {
  50% {
    opacity: 0.35;
  }
}
@keyframes mx-peak {
  from {
    filter: brightness(1);
  }
  to {
    filter: brightness(1.45);
  }
}

@media (max-width: 359px) {
  .mx-platter {
    width: 64px;
    height: 64px;
  }
  .mx-meter-v {
    display: none;
  }
  .mx-transport {
    grid-template-columns: 1fr;
  }
}

@media (min-width: 480px) {
  .mx-panel {
    padding: 14px;
  }
  .mx-platter {
    width: 100px;
    height: 100px;
  }
}

/* Tablet fekvő / asztali: a keverőpult tölti ki a bal oldalt – nagyobb deckek, hosszabb faderek. */
@media (min-width: 900px) {
  .mx {
    --fader-len: 184px;
    --mx-radius: 20px;
    max-width: none;
    gap: 12px;
  }
  .mx-panel {
    padding: 16px;
  }
  .mx-master__title {
    font-size: clamp(1.6rem, 2.4vw, 2.3rem);
  }
  .mx-master__artist {
    font-size: 1rem;
  }
  .mx-platter {
    width: 128px;
    height: 128px;
  }
  .mx-deck {
    padding: 14px;
    gap: 10px;
  }
  .mx-deck__track {
    font-size: 0.82rem;
  }
  .mx-meter-v {
    width: 9px;
  }
  .mx-vu__seg {
    height: 12px;
  }
  .mx-btn--play {
    width: 76px;
    height: 76px;
  }
  .mx-dprog__times {
    font-size: 0.95rem;
  }
  .mx-range--progress {
    height: 34px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .mx *,
  .mx *::before,
  .mx *::after {
    animation: none !important;
    transition: none !important;
  }
}
</style>
