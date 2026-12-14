<template>
  <div class="pr">
    <section class="pr__block">
      <div class="pr__head">
        <h3>Kérj számot</h3>
        <span class="pr__count" :class="{ 'is-full': limitReached }">Kéréseid: {{ wishCounter }}</span>
      </div>

      <p v-if="closedText" class="pr__banner">{{ closedText }}</p>
      <p v-else-if="limitReached" class="pr__banner">
        Elérted a kéréskeretet ({{ store.myWishCount }} / {{ maxWishes }}). Szavazz a többiekre!
      </p>

      <div class="pr__search">
        <q-icon name="sym_r_search" size="22px" class="pr__search-ico" />
        <input
          v-model="query"
          class="pr__input"
          type="search"
          inputmode="search"
          enterkeyhint="search"
          autocomplete="off"
          autocapitalize="off"
          autocorrect="off"
          spellcheck="false"
          maxlength="120"
          placeholder="Előadó vagy cím…"
          aria-label="Szám keresése"
        />
        <button v-if="query" type="button" class="ap-touch pr__clear" aria-label="Törlés" @click="query = ''">
          <q-icon name="sym_r_close" size="20px" />
        </button>
      </div>

      <p v-if="note" ref="noteEl" class="pr__note" :class="`is-${note.kind}`" role="status">
        {{ note.text }}
        <button v-if="note.wishId != null" type="button" class="pr__link" @click="focusWish(note.wishId)">
          Ugrás a kívánságra
        </button>
      </p>

      <!-- Felkerült a listára: elfogadott kérések, szavazás nélkül -->
      <div v-if="listedTotal > 0" class="pr__listed">
        <button
          type="button"
          class="ap-touch pr__listed-head"
          :aria-expanded="listedOpen"
          aria-controls="ap-listed-body"
          @click="listedOpen = !listedOpen"
        >
          <span>Felkerült a listára <b>({{ listedTotal }})</b></span>
          <q-icon :name="listedOpen ? 'sym_r_expand_less' : 'sym_r_expand_more'" size="24px" />
        </button>
        <ul v-show="listedOpen" id="ap-listed-body" class="pr__listed-list">
          <li v-for="wish in listedShown" :key="wish.Id">
            <q-icon name="sym_r_check_circle" size="18px" class="pr__listed-ico" />
            <span class="pr__listed-copy">
              <strong>{{ wishTitle(wish) }}</strong>
              <span>
                <template v-if="wish.TrackArtist">{{ wish.TrackArtist }} · </template>
                {{ isMine(wish) ? 'Te kérted' : `kérte: ${wish.RequestedByName || 'Valaki'}` }}
              </span>
            </span>
          </li>
          <li v-if="listedTotal > listedShown.length" class="pr__listed-more">
            + még {{ listedTotal - listedShown.length }} elfogadott kérés
          </li>
        </ul>
      </div>

      <!-- Katalógus találatok (először) -->
      <template v-if="normalized.length >= MIN_QUERY">
        <p class="pr__label">Katalógus</p>
        <p v-if="catalogLoading && !catalogRows.length" class="pr__muted">Keresés…</p>
        <p v-else-if="catalogError" class="pr__muted">{{ catalogError }}</p>
        <p v-else-if="!catalogRows.length" class="pr__muted">Nincs találat a katalógusban.</p>
        <article v-for="row in catalogRows" :key="row.key" class="pr__row">
          <div class="pr__copy">
            <strong>{{ row.title }}</strong>
            <span>{{ row.artist }}<template v-if="row.meta"> · {{ row.meta }}</template></span>
          </div>
          <RowAction :row="row" />
        </article>

        <!-- Zenei adatbázis (Deezer metaadat) – csak kérésre, a rate limit miatt -->
        <div v-if="musicAvailable" class="pr__music">
          <button
            v-if="!musicShown"
            type="button"
            class="ap-touch pr__musicbtn"
            :disabled="musicLoading || musicCooling"
            @click="searchMusic"
          >
            <q-icon name="sym_r_travel_explore" size="22px" />
            <span>{{ musicLoading ? 'Keresés…' : 'Keresés a zenei adatbázisban' }}</span>
          </button>
          <p v-if="musicMessage" class="pr__muted" role="status">{{ musicMessage }}</p>
          <template v-if="musicShown">
            <p class="pr__label">Zenei adatbázis</p>
            <p v-if="!musicRows.length && !musicMessage" class="pr__muted">
              Nincs találat a zenei adatbázisban. Írd be kézzel!
            </p>
            <article v-for="row in musicRows" :key="row.key" class="pr__row">
              <img
                v-if="row.thumb"
                :src="row.thumb"
                alt=""
                class="pr__thumb"
                width="48"
                height="48"
                loading="lazy"
                referrerpolicy="no-referrer"
                draggable="false"
                @error="onCoverError(row.key)"
              />
              <div v-else class="pr__thumb is-empty" aria-hidden="true">
                <q-icon name="sym_r_music_note" size="22px" />
              </div>
              <div class="pr__copy">
                <strong>{{ row.title }}</strong>
                <span>{{ row.artist }}<template v-if="row.meta"> · {{ row.meta }}</template></span>
              </div>
              <RowAction :row="row" />
            </article>
          </template>
        </div>
      </template>
      <p v-else-if="query.trim()" class="pr__muted">Írj be legalább {{ MIN_QUERY }} karaktert.</p>

      <!-- Kézi bevitel: mindig elérhető -->
      <div ref="manualEl" class="pr__manual" :class="{ 'is-attn': manualAttn }">
        <button
          type="button"
          class="ap-touch pr__manual-head"
          :aria-expanded="manualOpen"
          aria-controls="ap-manual-body"
          @click="toggleManual"
        >
          <span>Nem találod? Írd be kézzel</span>
          <q-icon :name="manualOpen ? 'sym_r_expand_less' : 'sym_r_expand_more'" size="24px" />
        </button>
        <form v-show="manualOpen" id="ap-manual-body" class="pr__manual-body" novalidate @submit.prevent="submitManual">
          <label class="pr__field">
            <span>Előadó <small>(opcionális)</small></span>
            <input
              v-model="manualArtist"
              class="pr__input pr__input--plain"
              type="text"
              maxlength="200"
              autocomplete="off"
              autocapitalize="words"
              enterkeyhint="next"
              placeholder="pl. Avicii"
            />
          </label>
          <label class="pr__field">
            <span>Cím</span>
            <input
              v-model="manualTitle"
              class="pr__input pr__input--plain"
              type="text"
              maxlength="200"
              autocomplete="off"
              autocapitalize="words"
              enterkeyhint="send"
              placeholder="pl. Levels"
              :aria-invalid="manualError ? 'true' : 'false'"
            />
          </label>
          <button v-if="canFillFromQuery" type="button" class="pr__link" @click="fillManualFromQuery">
            Átvétel a keresőből: „{{ query.trim() }}”
          </button>
          <p v-if="manualError" class="pr__formerr" role="alert">{{ manualError }}</p>
          <button
            type="submit"
            class="ap-touch pr__ask pr__submit"
            :disabled="!canRequest || submittingKey != null"
          >
            {{ submittingKey === MANUAL_KEY ? 'Küldés…' : 'Kérés beküldése' }}
          </button>
        </form>
      </div>
    </section>

    <!-- Kívánságlista -->
    <section class="pr__block">
      <div class="pr__head">
        <h3>Kívánságlista</h3>
        <span class="pr__count">{{ store.openWishes.length }} szám</span>
      </div>
      <p v-if="!store.openWishes.length" class="pr__muted">Még nincs nyitott kívánság. Légy te az első!</p>
      <TransitionGroup name="pr-flip" tag="div" class="pr__wishes">
        <article
          v-for="wish in store.openWishes"
          :id="'ap-wish-' + wish.Id"
          :key="wish.Id"
          class="pr__wish"
          :class="{ 'is-hot': store.highlightWishId === wish.Id }"
        >
          <div class="pr__copy">
            <strong>{{ wishTitle(wish) }}</strong>
            <span>
              <template v-if="wish.TrackArtist">{{ wish.TrackArtist }} · </template>
              {{ isMine(wish) ? 'Te kérted' : `kérte: ${wish.RequestedByName || 'Valaki'}` }}
            </span>
          </div>
          <div class="pr__vote" role="group" :aria-label="`Szavazás: ${wishTitle(wish)}`">
            <button
              type="button"
              class="ap-touch pr__vbtn"
              :class="{ 'is-on': wish.MyVote === 'Like' }"
              :disabled="!canVote(wish) || votingId === wish.Id"
              aria-label="Tetszik"
              :aria-pressed="wish.MyVote === 'Like'"
              @click="vote(wish, 'Like')"
            >
              <q-icon name="sym_r_thumb_up" size="22px" />
              <span>{{ wish.LikeCount }}</span>
            </button>
            <b class="pr__score" :class="{ 'is-neg': wish.Score < 0 }" title="Pontszám">
              {{ wish.Score > 0 ? '+' : '' }}{{ wish.Score }}
            </b>
            <button
              type="button"
              class="ap-touch pr__vbtn is-down"
              :class="{ 'is-on': wish.MyVote === 'Dislike' }"
              :disabled="!canVote(wish) || votingId === wish.Id"
              aria-label="Nem tetszik"
              :aria-pressed="wish.MyVote === 'Dislike'"
              @click="vote(wish, 'Dislike')"
            >
              <q-icon name="sym_r_thumb_down" size="22px" />
              <span>{{ wish.DislikeCount }}</span>
            </button>
          </div>
        </article>
      </TransitionGroup>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, defineComponent, h, nextTick, onBeforeUnmount, ref, watch, type PropType } from 'vue';
import { Notify } from 'quasar';
import {
  ApDuplicateWishError,
  ApMusicSearchError,
  ApRequestError,
  ApWishLimitError,
  fetchApCatalog,
  searchApMusic,
} from 'src/modules/afterparty/apApi';
import { wishLabel } from 'src/modules/afterparty/apState';
import {
  audienceCanMutate,
  type ApAlreadyOn,
  type ApCatalogTrack,
  type ApMusicSearchItem,
  type ApSubmitWishPayload,
  type ApWish,
  type ApWishVoteValue,
} from 'src/modules/afterparty/types';
import { useAfterpartyStore } from 'src/stores/afterparty';

const MIN_QUERY = 2;
const DEBOUNCE_MS = 350;
const CATALOG_TAKE = 12;
const MUSIC_TAKE = 10;
const MANUAL_MIN = 2;
const MANUAL_MAX = 200;
const MANUAL_KEY = 'manual';
const UNKNOWN_ARTIST = 'Ismeretlen előadó';

const emit = defineEmits<{ authExpired: []; reload: [] }>();

const LISTED_LIMIT = 5;

type Row = {
  key: string;
  source: 'catalog' | 'deezer';
  title: string;
  artist: string;
  meta: string;
  thumb: string | null;
  alreadyOn: ApAlreadyOn;
  /** A már fent lévő kívánság azonosítója (ha ismert) – ide lehet linkelni. */
  wishId: number | null;
  payload: ApSubmitWishPayload;
};

type Note = { kind: 'ok' | 'error' | 'info'; text: string; wishId?: number | null };

const store = useAfterpartyStore();
const query = ref('');
const normalized = ref('');
const note = ref<Note | null>(null);
const noteEl = ref<HTMLElement | null>(null);

const catalogItems = ref<ApCatalogTrack[]>([]);
const catalogLoading = ref(false);
const catalogError = ref('');
const catalogCache = new Map<string, ApCatalogTrack[]>();
let catalogSeq = 0;

const musicItems = ref<ApMusicSearchItem[]>([]);
const musicShown = ref(false);
const musicLoading = ref(false);
const musicMessage = ref('');
const musicBlockedUntil = ref(0);
const musicClock = ref(Date.now());
const badCovers = ref<Set<string>>(new Set());
let musicSeq = 0;
/** Ugyanarra a kifejezésre nem hívunk újra zenei keresést (eszközönként 12 / 10 perc a limit). */
const musicCache = new Map<string, ApMusicSearchItem[]>();

/* kézi bevitel */
const manualEl = ref<HTMLElement | null>(null);
const manualOpen = ref(false);
const manualAttn = ref(false);
const manualArtist = ref('');
const manualTitle = ref('');
const manualError = ref('');
let attnTimer: number | undefined;

const submittingKey = ref<string | null>(null);
const votingId = ref<number | null>(null);
let debounceTimer: number | undefined;
let noteTimer: number | undefined;
let hotTimer: number | undefined;
let clockTimer: number | undefined;

/* ---------- állapot ---------- */
const live = computed(() => audienceCanMutate(store.status));
const maxWishes = computed(() => store.session?.MaxWishesPerUser ?? 0);
const limitReached = computed(() => maxWishes.value > 0 && store.myWishCount >= maxWishes.value);
const wishCounter = computed(() =>
  maxWishes.value > 0 ? `${store.myWishCount} / ${maxWishes.value}` : String(store.myWishCount)
);
const closedText = computed(() => {
  if (store.status === 'Paused') return 'Szünet – a kérés és a szavazás most zárva.';
  if (store.status === 'Ended') return 'Az afterparty véget ért.';
  if (!live.value) return 'A kérések akkor nyílnak meg, amikor a buli élőre vált.';
  if (store.session?.AllowWishes === false) return 'A kérések most nincsenek engedélyezve.';
  return '';
});
const canRequest = computed(() => live.value && store.session?.AllowWishes !== false && !limitReached.value);
const musicCooling = computed(() => musicBlockedUntil.value > musicClock.value);
const musicAvailable = computed(() => !catalogLoading.value && normalized.value.length >= MIN_QUERY);
const canFillFromQuery = computed(() => {
  const q = query.value.trim();
  if (!q) return false;
  const split = splitQuery(q);
  return split.title !== manualTitle.value.trim() || split.artist !== manualArtist.value.trim();
});

function canVote(wish: ApWish) {
  return live.value && store.session?.AllowWishVotes !== false && wish.Status === 'Pending' && wish.CanVote;
}

function isMine(wish: ApWish) {
  const mine = store.guestNickname.trim().toLowerCase();
  return mine !== '' && wish.RequestedByName.trim().toLowerCase() === mine;
}

/* ---------- Felkerült a listára (szavazás nélküli sáv) ---------- */
const listedOpen = ref(false);
const listedTotal = computed(() => store.listedWishes.length);
/** Saját kérések elöl, utána a többi; legfeljebb LISTED_LIMIT elem. */
const listedShown = computed(() => {
  const mine = store.listedWishes.filter((wish) => isMine(wish));
  const others = store.listedWishes.filter((wish) => !isMine(wish));
  return [...mine, ...others].slice(0, LISTED_LIMIT);
});

function wishTitle(wish: ApWish) {
  return wishLabel(wish);
}

/* ---------- egyezés: már a setlisten / kívánságlistán van ---------- */
function norm(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');
}

function looseKey(artist: string, title: string): string {
  return norm(artist) + norm(title);
}

type MatchOpts = { catalogId?: number; externalId?: string; artist: string; title: string };

function findWish(opts: MatchOpts): ApWish | null {
  const key = looseKey(opts.artist, opts.title);
  const titleOnly = norm(opts.title);
  return (
    store.wishes.find((wish) => {
      if (opts.catalogId != null && wish.CatalogTrackId === opts.catalogId) return true;
      if (opts.externalId && wish.ExternalId === opts.externalId) return true;
      if (wish.TrackTitle) {
        const wk = looseKey(wish.TrackArtist || '', wish.TrackTitle);
        if (wk === key) return true;
        if (!wish.TrackArtist && norm(wish.TrackTitle) === titleOnly && titleOnly) return true;
      }
      const raw = norm(wish.RawQuery);
      return raw !== '' && (raw === key || raw === titleOnly);
    }) || null
  );
}

function onSetlist(opts: MatchOpts): boolean {
  const key = looseKey(opts.artist, opts.title);
  const rows = [store.nowPlaying, ...store.setlist].filter(
    (item): item is NonNullable<typeof item> => item != null && item.Status !== 'Played' && item.Status !== 'Skipped'
  );
  return rows.some((item) => looseKey(item.Artist, item.Title) === key);
}

function resolveState(
  serverValue: ApAlreadyOn,
  opts: MatchOpts
): { alreadyOn: ApAlreadyOn; wishId: number | null } {
  const wish = findWish(opts);
  const accepted = wish?.Status === 'Accepted';
  let alreadyOn: ApAlreadyOn = serverValue;
  // Az elfogadott kérés már nem a (szavazható) kívánságlistán, hanem a setlisten van.
  if (alreadyOn === 'Wishlist' && accepted) alreadyOn = 'Setlist';
  if (!alreadyOn && onSetlist(opts)) alreadyOn = 'Setlist';
  if (!alreadyOn && wish) alreadyOn = accepted ? 'Setlist' : 'Wishlist';
  return { alreadyOn, wishId: accepted ? null : (wish?.Id ?? null) };
}

const catalogRows = computed<Row[]>(() =>
  catalogItems.value.map((item) => {
    const state = resolveState(item.AlreadyOn ?? null, {
      catalogId: item.Id,
      artist: item.Artist,
      title: item.Title,
    });
    return {
      key: `c${item.Id}`,
      source: 'catalog' as const,
      title: item.Title,
      artist: item.Artist,
      meta: [item.GenreLabelHu, item.EraLabelHu].filter(Boolean).join(' · '),
      thumb: null,
      alreadyOn: state.alreadyOn,
      wishId: state.wishId,
      payload: {
        CatalogTrackId: item.Id,
        Artist: item.Artist,
        Title: item.Title,
        Source: 'Catalog',
      },
    };
  })
);

function formatDuration(seconds: number | null): string {
  if (seconds == null || seconds <= 0) return '';
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

const musicRows = computed<Row[]>(() =>
  musicItems.value.map((item, index) => {
    const key = `d${item.ExternalId || index}-${index}`;
    const state = resolveState(item.AlreadyOn, {
      externalId: item.ExternalId || undefined,
      artist: item.Artist,
      title: item.Title,
    });
    return {
      key,
      source: 'deezer' as const,
      title: item.Title,
      artist: item.Artist || UNKNOWN_ARTIST,
      meta: formatDuration(item.DurationSeconds),
      thumb: item.CoverUrl && !badCovers.value.has(key) ? item.CoverUrl : null,
      alreadyOn: state.alreadyOn,
      wishId: state.wishId,
      payload: {
        Title: item.Title,
        ...(item.Artist ? { Artist: item.Artist } : {}),
        ...(item.ExternalId ? { ExternalId: item.ExternalId } : {}),
        Source: 'Deezer',
      },
    };
  })
);

function onCoverError(key: string) {
  badCovers.value = new Set(badCovers.value).add(key);
}

/* ---------- keresés ---------- */
function normalizeQuery(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

function setNote(next: Note | null, ttl = 6000) {
  note.value = next;
  if (noteTimer != null) window.clearTimeout(noteTimer);
  if (next && ttl > 0) noteTimer = window.setTimeout(() => (note.value = null), ttl);
}

async function runCatalog(q: string) {
  const id = store.eventId;
  if (id == null) return;
  const cached = catalogCache.get(q);
  if (cached) {
    catalogItems.value = cached;
    catalogError.value = '';
    return;
  }
  const mine = ++catalogSeq;
  catalogLoading.value = true;
  catalogError.value = '';
  try {
    const page = await fetchApCatalog(id, { q, take: CATALOG_TAKE, sort: 'popularity' });
    if (mine !== catalogSeq) return;
    catalogCache.set(q, page.items);
    catalogItems.value = page.items;
  } catch (error) {
    if (mine !== catalogSeq) return;
    if (error instanceof ApRequestError && error.status === 401) emit('authExpired');
    catalogItems.value = [];
    catalogError.value = 'A katalógus most nem érhető el. Próbáld újra később.';
  } finally {
    if (mine === catalogSeq) catalogLoading.value = false;
  }
}

function resetMusic() {
  musicSeq += 1;
  musicShown.value = false;
  musicItems.value = [];
  musicMessage.value = '';
  musicLoading.value = false;
}

watch(query, (value) => {
  if (debounceTimer != null) window.clearTimeout(debounceTimer);
  const q = normalizeQuery(value);
  if (q.length < MIN_QUERY) {
    catalogSeq += 1;
    normalized.value = '';
    catalogItems.value = [];
    catalogLoading.value = false;
    catalogError.value = '';
    resetMusic();
    return;
  }
  debounceTimer = window.setTimeout(() => {
    if (q !== normalized.value) {
      // Új kifejezés: a zenei adatbázis találatai elavultak, a gomb újra megjelenik.
      resetMusic();
    }
    normalized.value = q;
    void runCatalog(q);
  }, DEBOUNCE_MS);
});

/** Kézi bevitel kiemelt megnyitása (pl. a zenei keresés hibája után). */
async function openManualAttention() {
  prefillManual();
  manualOpen.value = true;
  manualAttn.value = true;
  if (attnTimer != null) window.clearTimeout(attnTimer);
  attnTimer = window.setTimeout(() => (manualAttn.value = false), 4000);
  await nextTick();
  manualEl.value?.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

async function searchMusic() {
  const id = store.eventId;
  const q = normalized.value;
  if (id == null || q.length < MIN_QUERY || musicLoading.value || musicCooling.value) return;
  musicMessage.value = '';
  const cached = musicCache.get(q);
  if (cached) {
    musicItems.value = cached;
    musicShown.value = true;
    return;
  }
  const mine = ++musicSeq;
  musicLoading.value = true;
  try {
    const items = await searchApMusic(id, q, MUSIC_TAKE);
    musicCache.set(q, items);
    if (mine !== musicSeq) return;
    musicItems.value = items;
    musicShown.value = true;
  } catch (error) {
    if (mine !== musicSeq) return;
    if (error instanceof ApRequestError && error.status === 401) {
      emit('authExpired');
    } else if (error instanceof ApMusicSearchError && error.kind === 'rateLimited') {
      const wait = error.retryAfterSeconds ?? 60;
      musicClock.value = Date.now();
      musicBlockedUntil.value = musicClock.value + wait * 1000;
      musicMessage.value = 'Túl sok keresés, várj egy kicsit. Addig írd be kézzel a számot!';
      void openManualAttention();
    } else if (error instanceof ApMusicSearchError && error.kind === 'unavailable') {
      musicMessage.value = 'A zenei adatbázis most nem elérhető. Írd be kézzel a számot!';
      void openManualAttention();
    } else {
      musicMessage.value = 'A keresés most nem sikerült. Próbáld újra, vagy írd be kézzel a számot.';
    }
  } finally {
    if (mine === musicSeq) musicLoading.value = false;
  }
}

/* ---------- kézi bevitel ---------- */
/** „Előadó - Cím” → két mező; egyébként minden a címbe kerül. */
function splitQuery(value: string): { artist: string; title: string } {
  const text = value.trim().replace(/\s+/g, ' ');
  const sep = text.match(/\s[-–—]\s/);
  if (sep && sep.index != null && sep.index > 0) {
    const artist = text.slice(0, sep.index).trim();
    const title = text.slice(sep.index + sep[0].length).trim();
    if (artist && title) return { artist, title };
  }
  return { artist: '', title: text };
}

function fillManualFromQuery() {
  const split = splitQuery(query.value);
  manualArtist.value = split.artist.slice(0, MANUAL_MAX);
  manualTitle.value = split.title.slice(0, MANUAL_MAX);
  manualError.value = '';
}

function prefillManual() {
  if (manualTitle.value.trim() || manualArtist.value.trim()) return;
  if (query.value.trim()) fillManualFromQuery();
}

function toggleManual() {
  manualOpen.value = !manualOpen.value;
  if (manualOpen.value) prefillManual();
}

function validateManual(): { title: string; artist: string } | null {
  const title = manualTitle.value.trim().replace(/\s+/g, ' ');
  const artist = manualArtist.value.trim().replace(/\s+/g, ' ');
  if (title.length < MANUAL_MIN) {
    manualError.value = `A cím legalább ${MANUAL_MIN} karakter legyen.`;
    return null;
  }
  if (title.length > MANUAL_MAX) {
    manualError.value = `A cím legfeljebb ${MANUAL_MAX} karakter lehet.`;
    return null;
  }
  if (artist.length > MANUAL_MAX) {
    manualError.value = `Az előadó neve legfeljebb ${MANUAL_MAX} karakter lehet.`;
    return null;
  }
  manualError.value = '';
  return { title, artist };
}

async function submitManual() {
  if (!canRequest.value || submittingKey.value != null) return;
  const valid = validateManual();
  if (!valid) return;
  await send(
    MANUAL_KEY,
    valid.artist ? `${valid.artist} – ${valid.title}` : valid.title,
    {
      Title: valid.title,
      ...(valid.artist ? { Artist: valid.artist } : {}),
      Source: 'Manual',
    },
    null,
    () => {
      manualTitle.value = '';
      manualArtist.value = '';
      manualOpen.value = false;
    }
  );
}

/* ---------- kérés ---------- */
async function request(row: Row) {
  if (!canRequest.value || submittingKey.value != null) return;
  const label = row.artist && row.artist !== UNKNOWN_ARTIST ? `${row.artist} – ${row.title}` : row.title;
  await send(row.key, label, row.payload, row.wishId);
}

async function send(
  key: string,
  label: string,
  payload: ApSubmitWishPayload,
  rowWishId: number | null,
  onSuccess?: () => void
) {
  submittingKey.value = key;
  setNote(null);
  try {
    const result = await store.submitWish(payload);
    // A kereső / űrlap ürül, az új kívánság azonnal látszik (SignalR / helyi upsert).
    query.value = '';
    onSuccess?.();
    Notify.create({
      message: `Kérés elküldve: ${label}. Megjelent a kívánságlistán, szavazhatnak rá!`,
      icon: 'sym_r_check_circle',
      color: 'dark',
      textColor: 'green-4',
      position: 'top',
      timeout: 3600,
    });
    const created = Number((result.Wish as { Id?: unknown } | undefined)?.Id);
    if (Number.isFinite(created) && created > 0) void focusWish(created);
  } catch (error) {
    if (error instanceof ApDuplicateWishError) {
      if (error.where === 'Setlist') {
        setNote({ kind: 'info', text: 'Ez a szám már a setlisten van.' });
      } else if (error.where === 'Wishlist') {
        const wishId = error.existingWishId ?? rowWishId;
        setNote({
          kind: 'info',
          text: 'Ez a szám már a kívánságlistán van – szavazz rá!',
          wishId,
        });
        if (wishId != null) void focusWish(wishId);
      } else {
        setNote({ kind: 'info', text: 'Ez a szám már fent van a listán.' });
      }
    } else if (error instanceof ApWishLimitError) {
      if (error.currentWishCount > 0) store.$patch({ myWishCount: error.currentWishCount });
      const max = error.maxWishes || maxWishes.value;
      setNote({
        kind: 'error',
        text: `Elérted a kéréskeretet (${error.currentWishCount || store.myWishCount} / ${max}). Szavazz a többiekre!`,
      });
    } else if (error instanceof ApRequestError && error.status === 401) {
      emit('authExpired');
    } else {
      setNote({ kind: 'error', text: 'A kérés most nem sikerült. Próbáld újra.' });
    }
    // A hibaüzenet a keresőmező alatt látszik – a kézi űrlapból küldve odagörgetünk.
    if (key === MANUAL_KEY) void scrollNoteIntoView();
  } finally {
    submittingKey.value = null;
  }
}

async function scrollNoteIntoView() {
  await nextTick();
  noteEl.value?.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

/* ---------- szavazás ---------- */
async function vote(wish: ApWish, value: ApWishVoteValue) {
  if (!canVote(wish) || votingId.value != null) return;
  votingId.value = wish.Id;
  try {
    // Ugyanarra kattintva törlés (null), másikra kattintva váltás.
    const next = wish.MyVote === value ? null : value;
    await store.change('Ap.SetWishVote', { WishId: wish.Id, Value: next }, { quiet: true });
  } catch (error) {
    if (error instanceof ApRequestError && error.status === 401) {
      emit('authExpired');
    } else {
      // Pl. közben elfogadták / elutasították: nyers szerverüzenet helyett barátságos toast + csendes újratöltés.
      Notify.create({
        message: 'Erre a kívánságra most nem lehet szavazni – frissítettem a listát.',
        color: 'dark',
        textColor: 'amber-4',
        position: 'top',
        timeout: 2800,
      });
      emit('reload');
    }
  } finally {
    votingId.value = null;
  }
}

async function focusWish(id: number) {
  store.highlightWishId = id;
  await nextTick();
  document.getElementById(`ap-wish-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  if (hotTimer != null) window.clearTimeout(hotTimer);
  hotTimer = window.setTimeout(() => {
    if (store.highlightWishId === id) store.highlightWishId = null;
  }, 3500);
}

/** Találatsor jobb oldala: gomb vagy felirat. */
const RowAction = defineComponent({
  props: { row: { type: Object as PropType<Row>, required: true } },
  setup(props) {
    return () => {
      const row = props.row;
      if (row.alreadyOn === 'Setlist') {
        return h('span', { class: 'pr__state' }, 'Már a setlisten van');
      }
      if (row.alreadyOn === 'Wishlist') {
        const label = 'Már a kívánságlistán van – szavazz rá';
        if (row.wishId != null) {
          const wishId = row.wishId;
          return h('button', { type: 'button', class: 'ap-touch pr__state is-link', onClick: () => void focusWish(wishId) }, label);
        }
        return h('span', { class: 'pr__state' }, label);
      }
      const busy = submittingKey.value === row.key;
      return h(
        'button',
        {
          type: 'button',
          class: 'ap-touch pr__ask',
          disabled: !canRequest.value || submittingKey.value != null,
          onClick: () => void request(row),
        },
        busy ? 'Küldés…' : 'Kérem'
      );
    };
  },
});

watch(
  () => store.eventId,
  () => {
    catalogCache.clear();
    musicCache.clear();
    resetMusic();
    query.value = '';
  }
);

clockTimer = window.setInterval(() => {
  musicClock.value = Date.now();
}, 1000);

onBeforeUnmount(() => {
  for (const timer of [debounceTimer, noteTimer, hotTimer, attnTimer]) {
    if (timer != null) window.clearTimeout(timer);
  }
  if (clockTimer != null) window.clearInterval(clockTimer);
});
</script>

<style scoped>
.pr {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.pr__block {
  padding: 18px;
  border: 1px solid var(--ap-line);
  border-radius: 22px;
  background: rgba(16, 25, 43, 0.88);
}

.pr__head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 10px;
}

.pr__head h3 {
  margin: 0;
  font-size: 0.95rem;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}

.pr__count {
  color: var(--ap-gold);
  font-weight: 800;
}

.pr__count.is-full {
  color: var(--ap-dislike);
}

.pr__banner,
.pr__note {
  margin: 0 0 12px;
  padding: 12px 14px;
  border-radius: 14px;
  background: rgba(255, 247, 106, 0.12);
  color: var(--ap-gold);
  font-weight: 650;
  line-height: 1.4;
}

.pr__note.is-ok {
  background: rgba(52, 211, 153, 0.14);
  color: var(--ap-like);
}

.pr__note.is-error {
  background: rgba(251, 113, 133, 0.14);
  color: #fecdd3;
}

.pr__note.is-info {
  background: rgba(14, 165, 233, 0.14);
  color: #7dd3fc;
}

.pr__link {
  display: block;
  margin-top: 6px;
  padding: 0;
  border: 0;
  background: transparent;
  color: inherit;
  font-weight: 800;
  text-decoration: underline;
  cursor: pointer;
}

.pr__search {
  position: relative;
  display: flex;
  align-items: center;
}

.pr__search-ico {
  position: absolute;
  left: 14px;
  color: var(--ap-muted);
  pointer-events: none;
}

.pr__input {
  width: 100%;
  box-sizing: border-box;
  min-height: 52px;
  padding: 0 48px 0 46px;
  border: 1px solid var(--ap-line);
  border-radius: 16px;
  background: rgba(3, 6, 14, 0.7);
  color: var(--ap-ink);
  /* 16px felett: iOS ne nagyítson */
  font-size: 1.05rem;
  -webkit-appearance: none;
  appearance: none;
}

.pr__input:focus {
  outline: none;
  border-color: rgba(245, 185, 66, 0.6);
  box-shadow: 0 0 0 3px rgba(245, 185, 66, 0.12);
}

.pr__clear {
  position: absolute;
  right: 4px;
  display: grid;
  place-items: center;
  border: 0;
  background: transparent;
  color: var(--ap-muted);
  cursor: pointer;
}

.pr__label {
  margin: 16px 0 4px;
  color: var(--ap-gold);
  font-size: 0.72rem;
  font-weight: 800;
  letter-spacing: 0.16em;
  text-transform: uppercase;
}

.pr__muted {
  margin: 8px 0 0;
  color: var(--ap-muted);
  font-size: 0.95rem;
  line-height: 1.4;
}

.pr__row,
.pr__wish {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 0;
  border-top: 1px solid var(--ap-line);
}

.pr__thumb {
  width: 48px;
  height: 48px;
  flex: 0 0 auto;
  border-radius: 10px;
  object-fit: cover;
  background: rgba(255, 255, 255, 0.06);
}

.pr__thumb.is-empty {
  display: grid;
  place-items: center;
  color: var(--ap-muted);
}

.pr__copy {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.pr__copy strong {
  font-size: 1.02rem;
  overflow-wrap: anywhere;
}

.pr__copy span {
  color: var(--ap-muted);
  font-size: 0.88rem;
  overflow-wrap: anywhere;
}

/* Felkerült a listára (szavazás nélküli, összecsukható sáv) */
.pr__listed {
  margin: 0 0 12px;
  border: 1px solid rgba(52, 211, 153, 0.28);
  border-radius: 14px;
  background: rgba(52, 211, 153, 0.07);
}

.pr__listed-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  width: 100%;
  padding: 0 14px;
  border: 0;
  background: transparent;
  color: var(--ap-like);
  font-size: 0.92rem;
  font-weight: 750;
  text-align: left;
  cursor: pointer;
}

.pr__listed-list {
  margin: 0;
  padding: 0 14px 10px;
  list-style: none;
}

.pr__listed-list li {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 8px 0;
  border-top: 1px solid var(--ap-line);
}

.pr__listed-ico {
  flex: 0 0 auto;
  margin-top: 2px;
  color: var(--ap-like);
}

.pr__listed-copy {
  display: flex;
  flex: 1;
  min-width: 0;
  flex-direction: column;
  gap: 2px;
  overflow-wrap: anywhere;
}

.pr__listed-copy strong {
  font-size: 0.95rem;
}

.pr__listed-copy span {
  color: var(--ap-muted);
  font-size: 0.82rem;
}

.pr__listed-list .pr__listed-more {
  display: block;
  color: var(--ap-muted);
  font-size: 0.82rem;
}

.pr__ask {
  flex: 0 0 auto;
  min-width: 92px;
  min-height: 48px;
  padding: 0 18px;
  border: 0;
  border-radius: 14px;
  background: linear-gradient(95deg, var(--ap-gold), #e8a82a 45%, var(--ap-teal));
  color: #0b1220;
  font-size: 1rem;
  font-weight: 800;
  cursor: pointer;
}

.pr__ask:disabled {
  opacity: 0.45;
}

.pr__state {
  flex: 0 0 auto;
  max-width: 44%;
  padding: 6px 10px;
  border: 0;
  border-radius: 12px;
  background: rgba(255, 255, 255, 0.06);
  color: var(--ap-muted);
  font-size: 0.8rem;
  font-weight: 700;
  line-height: 1.25;
  text-align: center;
}

.pr__state.is-link {
  min-height: 48px;
  background: rgba(14, 165, 233, 0.16);
  color: #7dd3fc;
  cursor: pointer;
}

/* Kézi bevitel */
.pr__manual {
  margin-top: 16px;
  border: 1px solid var(--ap-line);
  border-radius: 14px;
  background: rgba(255, 255, 255, 0.03);
  transition: border-color 0.2s ease, box-shadow 0.2s ease;
}

.pr__manual.is-attn {
  border-color: var(--ap-gold);
  box-shadow: 0 0 0 3px rgba(245, 185, 66, 0.2);
}

.pr__manual-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  width: 100%;
  min-height: 48px;
  padding: 0 14px;
  border: 0;
  background: transparent;
  color: var(--ap-ink);
  font-size: 0.95rem;
  font-weight: 750;
  text-align: left;
  cursor: pointer;
}

.pr__manual-body {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 0 14px 14px;
}

.pr__field {
  display: flex;
  flex-direction: column;
  gap: 6px;
  color: var(--ap-muted);
  font-size: 0.82rem;
  font-weight: 700;
}

.pr__field small {
  font-weight: 500;
}

.pr__input--plain {
  padding: 0 14px;
}

.pr__manual-body .pr__link {
  min-height: 44px;
  margin-top: 0;
  text-align: left;
}

.pr__formerr {
  margin: 0;
  color: #fecdd3;
  font-size: 0.88rem;
  font-weight: 650;
}

.pr__submit {
  width: 100%;
  min-height: 52px;
}

.pr__musicbtn {
  width: 100%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  min-height: 52px;
  margin-top: 14px;
  border: 1px dashed rgba(245, 185, 66, 0.5);
  border-radius: 16px;
  background: rgba(245, 185, 66, 0.07);
  color: var(--ap-gold-soft);
  font-size: 1rem;
  font-weight: 700;
  cursor: pointer;
}

.pr__musicbtn:disabled {
  opacity: 0.5;
}

/* kívánságlista */
.pr__wishes {
  position: relative;
}

.pr__wish.is-hot {
  outline: 2px solid var(--ap-gold);
  border-radius: 12px;
  padding-inline: 8px;
}

.pr__vote {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 6px;
}

.pr__vbtn {
  display: inline-flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 1px;
  min-width: 52px;
  min-height: 52px;
  padding: 4px 8px;
  border: 1px solid var(--ap-line);
  border-radius: 14px;
  background: rgba(255, 255, 255, 0.05);
  color: var(--ap-ink);
  font-size: 0.8rem;
  font-weight: 700;
  cursor: pointer;
  transition: transform 0.12s ease, background 0.12s ease;
}

.pr__vbtn:not(:disabled):active {
  transform: scale(0.95);
}

.pr__vbtn.is-on {
  background: rgba(52, 211, 153, 0.2);
  color: var(--ap-like);
  border-color: rgba(52, 211, 153, 0.55);
}

.pr__vbtn.is-down.is-on {
  background: rgba(251, 113, 133, 0.18);
  color: var(--ap-dislike);
  border-color: rgba(251, 113, 133, 0.55);
}

.pr__vbtn:disabled {
  opacity: 0.45;
}

.pr__score {
  min-width: 2.2em;
  text-align: center;
  color: var(--ap-gold-soft);
  font-size: 1.05rem;
  font-variant-numeric: tabular-nums;
}

.pr__score.is-neg {
  color: var(--ap-dislike);
}

.pr-flip-move {
  transition: transform 0.45s ease;
}

.pr-flip-enter-active,
.pr-flip-leave-active {
  transition: opacity 0.3s ease;
}

.pr-flip-enter-from,
.pr-flip-leave-to {
  opacity: 0;
}

.pr-flip-leave-active {
  position: absolute;
  left: 0;
  right: 0;
}

@media (prefers-reduced-motion: reduce) {
  .pr-flip-move,
  .pr-flip-enter-active,
  .pr-flip-leave-active {
    transition: none;
  }
}
</style>
