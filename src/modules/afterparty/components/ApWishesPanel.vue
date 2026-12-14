<template>
  <section class="ws" aria-label="Kívánságok">
    <header class="ws__head">
      <div>
        <h3>Kívánságok</h3>
        <p class="ws__sub">
          {{ wishes.length }} függő · a szavazat csak jelzés, a sorrendet te döntöd el
        </p>
      </div>
      <button
        type="button"
        class="dk-btn"
        :disabled="busy || importingId != null"
        title="YouTube keresés és hozzáadás a setlisthez"
        @click="openYtSearch(null)"
      >
        <q-icon name="sym_r_search" size="20px" />
        YouTube keresés
      </button>
    </header>

    <TransitionGroup name="ws-row" tag="div" class="ws__list">
      <article v-for="wish in wishes" :key="wish.Id" class="ws-row">
        <div class="ws-row__main">
          <p class="ws-row__title" :title="titleOf(wish)">{{ titleOf(wish) }}</p>
          <div class="ws-row__meta">
            <span v-if="originLabel(wish)" class="ap-pill">{{ originLabel(wish) }}</span>
            <span class="ws-row__by">{{ wish.RequestedByName || 'Valaki' }}</span>
            <span class="ws-votes" :aria-label="`${wish.VoteCount} szavazat`">
              <q-icon name="sym_r_thumb_up" size="14px" />{{ wish.VoteCount }}
            </span>
          </div>
          <div class="ws-row__avail" aria-live="polite">
            <template v-if="stateOf(wish).loading && !stateOf(wish).options.length">
              <span class="ws-avail-note"><q-spinner-dots size="14px" /> Források keresése…</span>
            </template>
            <template v-else-if="optionsOf(wish).length">
              <span
                v-for="option in optionsOf(wish)"
                :key="option.source"
                class="ap-source"
                :class="sourceClass(option.source)"
                :title="`Elérhető: ${badge(option.source)}`"
              >
                {{ badge(option.source) }}
              </span>
              <span v-if="stateOf(wish).loading" class="ws-avail-note"><q-spinner-dots size="14px" /></span>
            </template>
            <span v-else-if="isTextWish(wish)" class="ws-avail-note">
              <q-icon name="sym_r_library_music" size="14px" /> Szöveges kérés – katalógusból vagy letöltéssel kerül a setlistre
            </span>
            <span v-else class="ws-avail-note is-none">
              <q-icon name="sym_r_music_off" size="14px" /> Nincs lejátszható forrás – használd a YouTube keresést
            </span>
          </div>
        </div>

        <div class="ws-row__actions">
          <button
            type="button"
            class="dk-icon ws-row__min"
            aria-label="Másik forrás választása (YouTube keresés)"
            title="Másik forrás választása (YouTube keresés – a DJ kvótájára)"
            :disabled="busy || importingId != null"
            @click="openYtSearch(wish)"
          >
            <q-icon name="sym_r_search" size="20px" />
          </button>
          <button
            v-if="isTextWish(wish)"
            type="button"
            class="dk-btn dk-btn--accent ws-row__min"
            :disabled="busy || importingId != null"
            title="Elfogadás: először a katalógusban keres, különben a helyi worker tölti le"
            @click="emit('accept', wish)"
          >
            <q-icon name="sym_r_check_circle" size="20px" />
            Elfogadás
          </button>
          <button
            v-else
            type="button"
            class="dk-btn dk-btn--accent ws-row__min"
            :disabled="busy || importingId != null || !optionsOf(wish).length"
            :title="optionsOf(wish).length ? 'Hozzáadás a setlisthez' : 'Nincs elérhető forrás'"
            @click="openPicker(wish)"
          >
            <q-icon name="sym_r_playlist_add" size="20px" />
            Setlistre
          </button>
          <button
            type="button"
            class="dk-icon dk-icon--danger ws-row__min"
            aria-label="Elutasít"
            title="Elutasít"
            :disabled="busy || importingId != null"
            @click="emit('reject', wish)"
          >
            <q-icon name="sym_r_close" size="20px" />
          </button>
        </div>
      </article>
    </TransitionGroup>

    <div v-if="!wishes.length" class="ws__empty">
      <q-icon name="sym_r_favorite" size="32px" />
      <p>Nincs függő kívánság.</p>
    </div>

    <!-- Forrásválasztó: csak az elérhető források -->
    <q-dialog v-model="pickerOpen" @hide="pickWish = null">
      <q-card class="ws-pick ap-dialog" flat bordered>
        <p class="ap-kicker">Setlistre</p>
        <h3 class="ws-pick__title">{{ pickWish ? titleOf(pickWish) : '' }}</h3>
        <p class="ws-pick__lead">Válaszd ki, melyik forrásból szóljon a szám.</p>
        <div class="ws-pick__opts">
          <button
            v-for="option in pickOptions"
            :key="option.source"
            type="button"
            class="ws-opt"
            :class="sourceClass(option.source)"
            :disabled="busy"
            @click="choose(option)"
          >
            <q-icon :name="sourceIcon(option.source)" size="26px" />
            <span class="ws-opt__txt">
              <b>{{ badge(option.source) }}</b>
              <small>{{ optionHint(option) }}</small>
            </span>
            <q-icon name="sym_r_chevron_right" size="22px" />
          </button>
        </div>
        <button type="button" class="dk-btn ws-pick__cancel" @click="pickerOpen = false">Mégse</button>
      </q-card>
    </q-dialog>

    <!-- YouTube keresés → import (szerveroldali MP3, Local track) -->
    <q-dialog v-model="ytOpen" :persistent="importingId != null" @hide="onYtHide">
      <q-card class="ws-pick ws-yt ap-dialog" flat bordered>
        <p class="ap-kicker">YouTube keresés</p>
        <h3 class="ws-pick__title">{{ ytWish ? titleOf(ytWish) : 'Szám keresése' }}</h3>
        <p class="ws-pick__lead">
          A kiválasztott videó hangja a szerveren MP3-má alakul, és helyi számként kerül a setlistre.
        </p>

        <form class="ws-yt__form" @submit.prevent="runYtSearch">
          <input
            v-model="ytQuery"
            class="ws-yt__input"
            type="search"
            maxlength="200"
            placeholder="Előadó – cím"
            aria-label="YouTube keresőkifejezés"
            :disabled="importingId != null"
          />
          <button
            type="submit"
            class="dk-btn dk-btn--accent"
            :disabled="ytSearching || importingId != null || !ytQuery.trim()"
          >
            <q-spinner-dots v-if="ytSearching" size="18px" />
            <q-icon v-else name="sym_r_search" size="20px" />
            Keresés
          </button>
        </form>

        <p v-if="ytError" class="ws-yt__error">{{ ytError }}</p>

        <ul v-if="ytResults.length" class="ws-yt__list">
          <li v-for="item in ytResults" :key="item.VideoId" class="ws-yt__item">
            <div class="ws-yt__info">
              <b class="ws-yt__title" :title="item.Title">{{ item.Title }}</b>
              <small class="ws-yt__meta">
                {{ item.ChannelTitle || 'Ismeretlen csatorna' }}
                <template v-if="item.Duration"> · {{ item.Duration }}</template>
                · {{ item.VideoId }}
              </small>
            </div>
            <button
              type="button"
              class="dk-btn dk-btn--accent ws-yt__add"
              :disabled="importingId != null"
              @click="importResult(item)"
            >
              <q-spinner-dots v-if="importingId === item.VideoId" size="18px" />
              <q-icon v-else name="sym_r_playlist_add" size="20px" />
              {{ importingId === item.VideoId ? 'Letöltés…' : 'Hozzáadás a setlisthez' }}
            </button>
          </li>
        </ul>
        <p v-else-if="ytSearched && !ytSearching && !ytError" class="ws-yt__empty">Nincs találat.</p>

        <p v-if="importingId != null" class="ws-yt__hint" aria-live="polite">
          Az import hosszabb ideig is eltarthat, ne zárd be az ablakot…
        </p>

        <button type="button" class="dk-btn ws-pick__cancel" :disabled="importingId != null" @click="ytOpen = false">
          Bezárás
        </button>
      </q-card>
    </q-dialog>
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue';
import { Notify } from 'quasar';
import { decodeDisplayText } from 'src/utils/appVersions';
import { isTextWish, wishLabel } from 'src/modules/afterparty/apState';
import { AP_HIDE_SPOTIFY_UI, AP_HIDE_YT_UI, AP_YT_IMPORT_VIA_SERVER } from 'src/modules/afterparty/apFlags';
import { searchApYouTube, type ApYouTubeSearchItem } from 'src/modules/afterparty/apApi';
import { wishArtistTitle } from 'src/modules/afterparty/apWishAvailability';
import { useAfterpartyStore } from 'src/stores/afterparty';
import type { ApWishAvailability, ApWishSourceOption } from 'src/modules/afterparty/apWishAvailability';
import { AP_SOURCE_BADGE, type ApSourceType, type ApWish } from 'src/modules/afterparty/types';

const props = defineProps<{
  wishes: ApWish[];
  availability: Record<number, ApWishAvailability | undefined>;
  busy?: boolean;
}>();

const emit = defineEmits<{
  reject: [wish: ApWish];
  /** Szöveges kívánság elfogadása (Ap.AcceptWish AutoResolve): katalógus, különben worker letöltés. */
  accept: [wish: ApWish];
  /** Elfogadás + setlistre a választott forrással. */
  add: [wish: ApWish, option: ApWishSourceOption, availability: ApWishAvailability];
}>();

const EMPTY: ApWishAvailability = { loading: true, resolved: false, options: [], title: '', artist: '' };

const pickerOpen = ref(false);
const pickWish = ref<ApWish | null>(null);

const pickOptions = computed(() => (pickWish.value ? optionsOf(pickWish.value) : []));

function stateOf(wish: ApWish): ApWishAvailability {
  return props.availability[wish.Id] ?? EMPTY;
}

/** Local-only képernyő: a YouTube forrást nem kínáljuk lejátszási opcióként (csak keresés → import). */
function optionsOf(wish: ApWish): ApWishSourceOption[] {
  const options = stateOf(wish).options;
  let next = options;
  if (AP_HIDE_YT_UI) next = next.filter((option) => option.source !== 'YouTube');
  if (AP_HIDE_SPOTIFY_UI) next = next.filter((option) => option.source !== 'Spotify');
  return next;
}

/* ---------- YouTube keresés + import ---------- */
const store = useAfterpartyStore();
const ytOpen = ref(false);
const ytWish = ref<ApWish | null>(null);
const ytQuery = ref('');
const ytResults = ref<ApYouTubeSearchItem[]>([]);
const ytSearching = ref(false);
const ytSearched = ref(false);
const ytError = ref('');
const importingId = ref<string | null>(null);
let ytSearchSeq = 0;
let disposed = false;

function defaultQueryFor(wish: ApWish | null): string {
  if (!wish) return '';
  const { artist } = wishArtistTitle(wish);
  const base = decodeDisplayText(wishLabel(wish)).trim();
  const art = decodeDisplayText(artist).trim();
  return art && !base.toLowerCase().includes(art.toLowerCase()) ? `${art} ${base}` : base;
}

function openYtSearch(wish: ApWish | null) {
  ytWish.value = wish;
  ytQuery.value = defaultQueryFor(wish);
  ytResults.value = [];
  ytError.value = '';
  ytSearched.value = false;
  ytOpen.value = true;
  if (wish && ytQuery.value) void runYtSearch();
}

function onYtHide() {
  ytSearchSeq += 1;
  ytSearching.value = false;
  ytWish.value = null;
}

async function runYtSearch() {
  const query = ytQuery.value.trim();
  const eventId = store.eventId;
  if (!query || eventId == null || ytSearching.value) return;
  const seq = ++ytSearchSeq;
  ytSearching.value = true;
  ytError.value = '';
  try {
    const items = await searchApYouTube(eventId, query);
    if (seq !== ytSearchSeq || disposed) return;
    ytResults.value = items;
    ytSearched.value = true;
  } catch (error) {
    if (seq !== ytSearchSeq || disposed) return;
    ytResults.value = [];
    ytSearched.value = true;
    ytError.value = error instanceof Error ? error.message : 'A YouTube keresés sikertelen.';
  } finally {
    if (seq === ytSearchSeq) ytSearching.value = false;
  }
}

/** YouTube cím -> előadó/cím ("Előadó - Cím (Official Video)"), különben a csatorna neve az előadó. */
function splitYtTitle(item: ApYouTubeSearchItem): { artist: string; title: string } {
  const raw = decodeDisplayText(item.Title || '')
    .replace(/\s*[\(\[][^\)\]]*(official|video|audio|lyrics|hd|4k|clip|klip|hivatalos)[^\)\]]*[\)\]]/gi, '')
    .trim();
  const sep = raw.match(/\s[-–—]\s/);
  if (sep && sep.index != null && sep.index > 0) {
    return { artist: raw.slice(0, sep.index).trim(), title: raw.slice(sep.index + sep[0].length).trim() || raw };
  }
  const channel = decodeDisplayText(item.ChannelTitle || '').replace(/\s*-\s*Topic$/i, '').replace(/VEVO$/i, '').trim();
  return { artist: channel, title: raw || 'YouTube szám' };
}

async function importResult(item: ApYouTubeSearchItem) {
  if (importingId.value != null) return;
  const wish = ytWish.value;
  const known = wish && wish.TrackTitle ? wishArtistTitle(wish) : null;
  const guessed = splitYtTitle(item);
  importingId.value = item.VideoId;
  try {
    await store.importYouTubeToSetlist({
      videoId: item.VideoId,
      wishId: wish?.Id ?? null,
      title: known?.title || guessed.title,
      artist: known?.artist || guessed.artist,
    });
    const base = wish ? 'A szám a setlistre került, a kívánság elfogadva.' : 'A szám a setlistre került.';
    Notify.create({
      message: AP_YT_IMPORT_VIA_SERVER ? base : `${base} A hang letöltésre vár (az audio worker feltölti, utána frissíts).`,
      color: 'dark',
      textColor: 'green-4',
      position: 'top',
      timeout: 2800,
      classes: 'border border-emerald-500/30 rounded-xl q-px-lg q-py-md font-bold text-[13px] mt-4',
    });
    // Kívánsághoz kötött import után a kívánság lezárult (a szerver elfogadta) – az ablak bezárható.
    if (!disposed && wish) ytOpen.value = false;
  } catch {
    /* toast az apApi-ból */
  } finally {
    importingId.value = null;
  }
}

onBeforeUnmount(() => {
  disposed = true;
  ytSearchSeq += 1;
});

function titleOf(wish: ApWish): string {
  const base = decodeDisplayText(wishLabel(wish));
  const artist = wish.TrackTitle && wish.TrackArtist ? decodeDisplayText(wish.TrackArtist) : '';
  return artist ? `${artist}: ${base}` : base;
}

function originLabel(wish: ApWish): string {
  if (wish.Source === 'Deezer') return 'Deezer';
  if (wish.Source === 'Manual') return 'Kézi';
  if (wish.Source === 'Catalog') return 'Katalógus';
  return '';
}

function badge(source: ApSourceType): string {
  return AP_SOURCE_BADGE[source] || source;
}

function sourceClass(source: ApSourceType): string {
  if (source === 'Spotify') return 'is-spotify';
  if (source === 'YouTube') return 'is-youtube';
  if (source === 'Local') return 'is-local';
  return 'is-text';
}

function sourceIcon(source: ApSourceType): string {
  if (source === 'Local') return 'sym_r_audio_file';
  if (source === 'Spotify') return 'sym_r_graphic_eq';
  return 'sym_r_smart_display';
}

function optionHint(option: ApWishSourceOption): string {
  if (option.source === 'Local') return 'Katalógus MP3 – a deck közvetlenül játssza, tekerhető';
  if (option.source === 'Spotify') return 'Spotify Premium + csatlakozás kell a pulton';
  return 'YouTube Music / YouTube videó a keverőpult előnézetében';
}

function openPicker(wish: ApWish) {
  if (!optionsOf(wish).length) return;
  pickWish.value = wish;
  pickerOpen.value = true;
}

function choose(option: ApWishSourceOption) {
  const wish = pickWish.value;
  if (!wish) return;
  const state = stateOf(wish);
  pickerOpen.value = false;
  emit('add', wish, option, state);
}
</script>

<style scoped>
.ws {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
}

.ws__head {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px 12px;
}

.ws__head h3 {
  margin: 0;
  font-size: 1.15rem;
}

.ws__sub {
  margin: 2px 0 0;
  color: var(--ap-muted);
  font-size: 0.76rem;
}

.ws__list {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.ws-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 14px;
  border-radius: 16px;
  border: 1px solid var(--ap-line);
  background:
    linear-gradient(180deg, rgba(255, 255, 255, 0.035), rgba(255, 255, 255, 0) 60%),
    rgba(7, 11, 20, 0.5);
}

.ws-row__main {
  display: flex;
  flex-direction: column;
  gap: 5px;
  min-width: 0;
}

.ws-row__title {
  margin: 0;
  overflow: hidden;
  font-size: 0.95rem;
  font-weight: 700;
  line-height: 1.25;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ws-row__meta,
.ws-row__avail {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.ws-row__by {
  color: var(--ap-muted);
  font-size: 0.78rem;
}

/* Csak olvasható szavazat-számláló a DJ-nek. */
.ws-votes {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-height: 22px;
  padding: 0 8px;
  border-radius: 999px;
  border: 1px solid rgba(52, 211, 153, 0.22);
  background: rgba(52, 211, 153, 0.06);
  color: var(--ap-like);
  font-size: 0.74rem;
  font-weight: 800;
  font-variant-numeric: tabular-nums;
  cursor: default;
  user-select: none;
}

.ws-avail-note {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  color: var(--ap-muted);
  font-size: 0.72rem;
}

.ws-avail-note.is-none {
  color: #fda4af;
}

.ws-row__actions {
  display: flex;
  flex: none;
  align-items: center;
  gap: 6px;
}

.ws-row__min {
  min-height: 48px;
}

.ws-row__actions .dk-icon.ws-row__min {
  min-width: 48px;
}

.ws__empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 26px 12px;
  border: 1px dashed var(--ap-line);
  border-radius: 16px;
  color: var(--ap-muted);
}

.ws__empty p {
  margin: 0;
}

.ws-row-move,
.ws-row-enter-active,
.ws-row-leave-active {
  transition: transform 0.22s ease, opacity 0.22s ease;
}
.ws-row-enter-from,
.ws-row-leave-to {
  opacity: 0;
  transform: translateX(10px);
}
.ws-row-leave-active {
  position: absolute;
  left: 0;
  right: 0;
}

/* picker */
.ws-pick {
  position: relative;
  z-index: 1;
  pointer-events: auto;
  width: min(420px, calc(100vw - 32px));
  padding: 20px 18px 16px;
  font-family: 'Poppins', 'Inter', system-ui, sans-serif;
  border-radius: 22px;
  border: 1px solid rgba(245, 185, 66, 0.3);
  background: rgb(12, 16, 28);
  box-shadow: 0 24px 64px rgba(0, 0, 0, 0.55);
}

.ws-pick__title {
  margin: 4px 0 2px;
  font-size: 1.15rem;
  overflow-wrap: anywhere;
}

.ws-pick__lead {
  margin: 0 0 12px;
  color: var(--ap-muted);
  font-size: 0.85rem;
}

.ws-pick__opts {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.ws-opt {
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 56px;
  padding: 8px 12px;
  border-radius: 14px;
  border: 1px solid var(--ap-line);
  background: rgba(255, 255, 255, 0.04);
  color: var(--ap-ink);
  text-align: left;
  cursor: pointer;
  transition: transform 0.12s ease, border-color 0.15s ease, background 0.15s ease;
}

.ws-opt:not(:disabled):hover {
  background: rgba(255, 255, 255, 0.08);
}

.ws-opt:not(:disabled):active {
  transform: scale(0.98);
}

.ws-opt:disabled {
  opacity: 0.5;
}

.ws-opt__txt {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
}

.ws-opt__txt b {
  font-size: 0.95rem;
}

.ws-opt__txt small {
  color: var(--ap-muted);
  font-size: 0.72rem;
  line-height: 1.3;
}

.ws-opt.is-local { border-color: rgba(255, 247, 106, 0.32); color: var(--ap-gold-soft); }
.ws-opt.is-spotify { border-color: rgba(134, 239, 172, 0.32); color: #86efac; }
.ws-opt.is-youtube { border-color: rgba(253, 164, 175, 0.32); color: #fda4af; }
.ws-opt .ws-opt__txt b { color: inherit; }

.ws-pick__cancel {
  width: 100%;
  margin-top: 12px;
}

/* YouTube keresés */
.ws-yt {
  width: min(560px, calc(100vw - 32px));
  max-height: calc(100dvh - 32px - env(safe-area-inset-top) - env(safe-area-inset-bottom));
  overflow-y: auto;
}

.ws-yt__form {
  display: flex;
  gap: 8px;
  margin-bottom: 10px;
}

.ws-yt__input {
  flex: 1;
  min-width: 0;
  min-height: 44px;
  padding: 0 12px;
  border-radius: 12px;
  border: 1px solid var(--ap-line);
  background: rgba(255, 255, 255, 0.05);
  color: var(--ap-ink);
  font: inherit;
  font-size: 16px;
}

.ws-yt__input:focus {
  outline: 2px solid rgba(245, 185, 66, 0.5);
  outline-offset: 1px;
}

.ws-yt__list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.ws-yt__item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 12px;
  border-radius: 14px;
  border: 1px solid var(--ap-line);
  background: rgba(255, 255, 255, 0.04);
}

.ws-yt__info {
  display: flex;
  flex-direction: column;
  min-width: 0;
  gap: 2px;
}

.ws-yt__title {
  overflow: hidden;
  font-size: 0.88rem;
  line-height: 1.25;
  text-overflow: ellipsis;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  line-clamp: 2;
  -webkit-box-orient: vertical;
}

.ws-yt__meta {
  color: var(--ap-muted);
  font-size: 0.72rem;
  overflow-wrap: anywhere;
}

.ws-yt__add {
  flex: none;
}

.ws-yt__error {
  margin: 0 0 8px;
  color: #fda4af;
  font-size: 0.82rem;
}

.ws-yt__empty,
.ws-yt__hint {
  margin: 8px 0 0;
  color: var(--ap-muted);
  font-size: 0.8rem;
}

@media (max-width: 560px) {
  .ws-yt__item {
    flex-direction: column;
    align-items: stretch;
  }
}

@media (max-width: 560px) {
  .ws-row {
    flex-direction: column;
    align-items: stretch;
  }
  .ws-row__actions {
    justify-content: flex-end;
  }
}

@media (prefers-reduced-motion: reduce) {
  .ws-row-move, .ws-row-enter-active, .ws-row-leave-active { transition: none; }
}
</style>
