<template>
  <div class="ap-scope ap-desk">
    <header class="ap-desk__top">
      <div>
        <p class="ap-kicker">EventJoy · Afterparty</p>
        <h1>DJ pult</h1>
      </div>
      <div class="ap-desk__status">
        <button
          v-for="status in statuses"
          :key="status"
          type="button"
          class="ap-touch"
          :class="{ 'is-on': store.status === status }"
          :disabled="busy || !store.session"
          @click="setStatus(status)"
        >
          {{ statusLabel(status) }}
        </button>
      </div>
      <div class="ap-desk__links">
        <button type="button" class="ap-touch ap-link" @click="openFloor">Telefon</button>
        <button type="button" class="ap-touch ap-link" @click="openDisplay">Kivetítő</button>
        <button type="button" class="ap-touch ap-link" @click="goBack">Vissza</button>
      </div>
    </header>

    <p v-if="store.loading && !store.loaded" class="ap-desk__note">Betöltés…</p>
    <p v-else-if="store.error && !store.session" class="ap-desk__note">{{ store.error }}</p>

    <div v-else class="ap-desk__grid">
      <section class="ap-panel ap-glass">
        <div class="ap-deck ap-deck--glow ap-now--hero">
          <p class="ap-kicker">Most szól</p>
          <h2>{{ store.nowPlaying?.Title || 'Nincs indított szám' }}</h2>
          <p class="ap-muted">{{ store.nowPlaying?.Artist || 'A lejátszás csak ezen a gépen szól.' }}</p>
          <span v-if="store.nowPlaying" class="ap-source" :class="sourceClass(store.nowPlaying.SourceType)">
            {{ sourceLabel(store.nowPlaying.SourceType) }}
          </span>
          <p
            v-if="deckState.message"
            class="ap-deck__msg"
            :class="{ 'is-error': deckState.phase === 'error', 'is-blocked': deckState.phase === 'blocked' }"
            role="status"
          >
            {{ deckState.message }}
          </p>
          <div class="ap-yt" :class="{ 'is-on': deckState.kind === 'youtube' }">
            <div ref="ytHost" class="ap-yt__frame" />
          </div>
          <div class="ap-deck__controls">
            <button type="button" class="ap-touch ap-play" :disabled="busy" @click="onDeckPlay">
              {{ deckState.phase === 'playing' ? 'Szól' : 'Play' }}
            </button>
            <button type="button" class="ap-touch" :disabled="busy" @click="onTogglePause">Szünet</button>
            <button type="button" class="ap-touch" :disabled="busy || !store.nowPlaying" @click="onNext">Következő</button>
            <button type="button" class="ap-touch" :disabled="busy || !store.nowPlaying" @click="markCurrentPlayed">Lejátszva</button>
            <label class="ap-vol">
              Hangerő
              <input type="range" min="0" max="100" :value="Math.round(deckState.volume * 100)" @input="onVolume" />
            </label>
          </div>
        </div>

        <div class="ap-list-head">
          <h3>Setlist</h3>
          <span class="ap-muted">A zárolt sor a helyén marad.</span>
        </div>
        <article
          v-for="item in rows"
          :key="item.Id"
          class="ap-track"
          :class="{
            'is-playing': item.Status === 'Playing',
            'is-held': item.Status === 'Held',
            'is-locked': item.Locked,
            'is-over': dragOverId === item.Id,
          }"
          :draggable="canDrag(item)"
          @dragstart="onDragStart(item, $event)"
          @dragover.prevent="onDragOver(item)"
          @drop.prevent="onDrop(item)"
          @dragend="dragId = null"
        >
          <div>
            <strong>{{ item.Title }}</strong>
            <span>{{ item.Artist || 'Ismeretlen előadó' }}</span>
            <span class="ap-source" :class="sourceClass(item.SourceType)">{{ sourceLabel(item.SourceType) }}</span>
            <span class="ap-pill">{{ item.Status }}</span>
            <span v-if="item.Locked" class="ap-pill">Zárolt</span>
            <span class="ap-muted">{{ item.LikeCount }} like · {{ item.DislikeCount }} dislike</span>
          </div>
          <div class="ap-track__actions">
            <button type="button" class="ap-touch" :disabled="busy || item.Status === 'Playing'" @click="playRow(item)">Play</button>
            <button type="button" class="ap-touch" :disabled="busy || item.Locked" @click="skipRow(item)">Skip</button>
            <button type="button" class="ap-touch" :disabled="busy || !canHold(item)" @click="holdRow(item)">
              {{ item.Status === 'Held' ? 'Felold' : 'Hold' }}
            </button>
            <button type="button" class="ap-touch" :disabled="busy" @click="lockRow(item)">
              {{ item.Locked ? 'Unlock' : 'Lock' }}
            </button>
            <button type="button" class="ap-touch" :disabled="busy || item.Status === 'Playing' || item.Locked" @click="deleteRow(item)">
              Törlés
            </button>
          </div>
        </article>
        <p v-if="!rows.length" class="ap-muted">A setlist üres. Keress a katalógusban, vagy vegyél fel egy számot.</p>
      </section>

      <aside class="ap-panel ap-glass">
        <h3>Kívánságok</h3>
        <p class="ap-muted">Csak az elfogadás teszi a kívánságot számmá. A szavazat nem rendezi a listát.</p>
        <article v-for="wish in store.pendingWishes" :key="wish.Id" class="ap-wish">
          <div>
            <strong>{{ wishTitle(wish) }}</strong>
            <span>{{ wish.RequestedByName || 'Valaki' }} · {{ wish.VoteCount }} szavazat</span>
            <span class="ap-source" :class="sourceClass(wish.SourceType)">{{ sourceLabel(wish.SourceType) }}</span>
          </div>
          <div class="ap-track__actions">
            <button type="button" class="ap-touch ap-play" :disabled="busy" @click="acceptWish(wish)">Elfogad</button>
            <button type="button" class="ap-touch" :disabled="busy" @click="rejectWish(wish)">Elutasít</button>
          </div>
        </article>
        <p v-if="!store.pendingWishes.length" class="ap-muted">Nincs függő kívánság.</p>

        <section class="ap-library ap-glass">
          <h3>Zenei könyvtár</h3>
          <div class="ap-lib-tabs">
            <button
              type="button"
              class="ap-touch"
              :class="{ 'is-on': libTab === 'catalog' }"
              @click="libTab = 'catalog'"
            >
              Könyvtár
            </button>
            <button
              type="button"
              class="ap-touch"
              :class="{ 'is-on': libTab === 'pool' }"
              @click="openPoolTab"
            >
              Esemény pool
            </button>
          </div>
          <p class="ap-muted ap-lib-hint">
            A zenetár import a Sysadmin → Zenetár menüben történik.
          </p>

          <div v-if="libTab === 'catalog'" class="ap-lib-pane">
            <input v-model="catalogQuery" class="ap-field" placeholder="Keresés: előadó, cím, műfaj…" @input="onCatalogSearch" />
            <div class="ap-lib-filters">
              <label class="ap-lib-chip">
                <input v-model="catalogHungarianOnly" type="checkbox" @change="runCatalogSearch" />
                Magyar
              </label>
              <select v-model="catalogEra" class="ap-field ap-field--inline" @change="runCatalogSearch">
                <option value="">Minden korszak</option>
                <option v-for="era in eraOptions" :key="era.Code" :value="era.Code">{{ era.LabelHu }}</option>
              </select>
              <select v-model="catalogGenre" class="ap-field ap-field--inline" @change="runCatalogSearch">
                <option value="">Minden műfaj</option>
                <option v-for="genre in genreOptions" :key="genre.Code" :value="genre.Code">{{ genre.LabelHu }}</option>
              </select>
              <select v-model="catalogSort" class="ap-field ap-field--inline" @change="runCatalogSearch">
                <option value="artist">Rendezés: alapértelmezett</option>
                <option value="popularity">Rendezés: népszerűség</option>
              </select>
            </div>
            <p v-if="store.catalogLoading" class="ap-muted">Keresés…</p>
            <p v-else class="ap-muted ap-lib-meta">{{ catalogMeta }}</p>
            <article v-for="track in store.catalog" :key="track.Id" class="ap-lib-row">
              <div>
                <strong>{{ track.Title }}</strong>
                <span class="ap-lib-track-line">
                  {{ track.Artist }} · {{ track.EraLabelHu }} · {{ track.GenreLabelHu }}
                  <span v-if="track.PopularityScore != null" class="ap-pill ap-pill--pop">{{ track.PopularityScore }}</span>
                </span>
                <span v-if="track.SourceFileName" class="ap-muted ap-lib-source" :title="track.SourceFileName">
                  {{ catalogSourceHint(track.SourceFileName) }}
                </span>
                <span v-if="track.IsHungarian" class="ap-pill">HU</span>
                <span v-if="track.InEventPool" class="ap-pill is-pool">Poolban</span>
              </div>
              <div class="ap-track__actions">
                <button
                  type="button"
                  class="ap-touch"
                  :disabled="busy || track.InEventPool"
                  @click="poolCatalog(track.Id)"
                >
                  Poolba
                </button>
                <button type="button" class="ap-touch ap-play" :disabled="busy" @click="setlistFromCatalog(track.Id)">
                  Setlistre
                </button>
              </div>
            </article>
          </div>

          <div v-else-if="libTab === 'pool'" class="ap-lib-pane">
            <p v-if="store.poolLoading" class="ap-muted">Pool betöltése…</p>
            <p v-else-if="!poolRows.length" class="ap-muted">Az esemény poolja üres. A könyvtárból vehetsz fel számokat.</p>
            <article v-for="(item, index) in poolRows" :key="item.PoolId" class="ap-lib-row">
              <div>
                <strong>{{ item.Title }}</strong>
                <span>{{ item.Artist }} · {{ item.EraLabelHu }} · {{ item.GenreLabelHu }}</span>
                <span v-if="item.InSetlist" class="ap-pill">Setlistben</span>
              </div>
              <div class="ap-track__actions">
                <button type="button" class="ap-touch" :disabled="busy || index === 0" @click="movePool(item, -1)">↑</button>
                <button
                  type="button"
                  class="ap-touch"
                  :disabled="busy || index >= poolRows.length - 1"
                  @click="movePool(item, 1)"
                >
                  ↓
                </button>
                <button type="button" class="ap-touch ap-play" :disabled="busy" @click="setlistFromPool(item.PoolId)">
                  Setlistre
                </button>
                <button type="button" class="ap-touch" :disabled="busy" @click="removePool(item)">Eltávolít</button>
              </div>
            </article>
          </div>

        </section>

        <h3>Új szám</h3>
        <p class="ap-muted ap-yt-note">Alapértelmezett lejátszás: YouTube (következő szám előtöltéssel).</p>
        <form class="ap-form" @submit.prevent="createStreamTrack">
          <input v-model="streamDraft.Title" class="ap-field" required placeholder="Cím" />
          <input v-model="streamDraft.Artist" class="ap-field" placeholder="Előadó" />
          <select v-model="streamDraft.SourceType" class="ap-field">
            <option value="YouTube">YouTube</option>
            <option value="Spotify">Spotify</option>
            <option value="Text">Szöveg</option>
          </select>
          <input v-model="streamDraft.Url" class="ap-field" placeholder="YouTube vagy Spotify link" />
          <button type="submit" class="ap-touch" :disabled="busy || !streamDraft.Title.trim()">Hozzáadás a setlisthez</button>
        </form>

        <q-expansion-item class="ap-upload-exp" dense expand-separator label="Haladó: saját hangfájl (opcionális)">
          <div class="ap-upload-card" :class="{ 'is-busy': uploadBusy }">
            <p class="ap-muted ap-upload__lead">
              MP3 vagy WAV (max. 20&nbsp;MB) — az EventJoy afterparty tárhelyére kerül, ha nincs YouTube találat.
            </p>
            <label class="ap-upload__pick ap-touch" :class="{ 'has-file': selectedFile }">
              <input
                ref="trackFileInput"
                type="file"
                class="ap-sr-only"
                accept=".mp3,.wav,audio/mpeg,audio/mp3,audio/wav,audio/x-wav"
                :disabled="busy || uploadBusy"
                @change="onTrackFile"
              />
              <q-icon name="sym_r_audio_file" size="26px" />
              <span>{{ selectedFile ? selectedFile.name : 'Hangfájl kiválasztása' }}</span>
            </label>
            <div
              v-if="uploadBusy"
              class="ap-upload__prog"
              role="progressbar"
              :aria-valuenow="uploadProgress"
              aria-valuemin="0"
              aria-valuemax="100"
            >
              <span class="ap-upload__bar" :style="{ width: uploadProgress + '%' }" />
            </div>
            <input v-model="draft.Title" class="ap-field" placeholder="Cím (üresen: fájlnévből)" :disabled="uploadBusy" />
            <input v-model="draft.Artist" class="ap-field" placeholder="Előadó" :disabled="uploadBusy" />
            <button
              type="button"
              class="ap-touch ap-play ap-upload__go"
              :disabled="busy || uploadBusy || !selectedFile"
              @click="uploadLocalTrack"
            >
              {{ uploadBusy ? 'Feltöltés…' : 'Feltöltés és setlisthez' }}
            </button>
          </div>
        </q-expansion-item>

        <h3>Beállítások</h3>
        <form v-if="store.session" class="ap-form" @submit.prevent="saveSettings">
          <label><input v-model="settings.AllowReactions" type="checkbox" /> Reakciók</label>
          <label><input v-model="settings.AllowWishes" type="checkbox" /> Kívánságok</label>
          <label><input v-model="settings.AllowWishVotes" type="checkbox" /> Szavazás</label>
          <label>Keret / fő <input v-model.number="settings.MaxWishesPerUser" class="ap-field" type="number" min="0" /></label>
          <label>Crossfade (mp) <input v-model.number="settings.CrossfadeSeconds" class="ap-field" type="number" min="0" max="30" /></label>
          <button type="submit" class="ap-touch" :disabled="busy">Mentés</button>
        </form>
      </aside>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, reactive, ref, watch } from 'vue';
import { Notify } from 'quasar';
import { useRoute, useRouter } from 'vue-router';
import {
  fetchApCatalogPlaybackHint,
  guessApTrackTitleFromFileName,
  validateApTrackFile,
} from 'src/modules/afterparty/apApi';
import { connectToEventLive } from 'src/services/signalrService';
import { nullableNumericId } from 'src/utils/apiPayload';
import { afterpartyFloorPath } from 'src/utils/eventRoleNav';
import { reorderSkippingLocked, wishLabel } from 'src/modules/afterparty/apState';
import {
  deckState,
  mountDeckHost,
  playDeckItem,
  prefetchLocalBlobUrls,
  prefetchSetlistQueue,
  primeDeck,
  setDeckVolume,
  stopDeck,
  toggleDeckPause,
} from 'src/modules/afterparty/apDeck';
import { useApResync } from 'src/modules/afterparty/useApResync';
import {
  AP_SOURCE_LABEL,
  AP_STATUS_LABEL,
  type ApPoolItem,
  type ApSessionStatus,
  type ApSetlistItem,
  type ApSourceType,
  type ApWish,
} from 'src/modules/afterparty/types';
import { useAfterpartyStore } from 'src/stores/afterparty';
import 'src/modules/afterparty/theme.css';

const route = useRoute();
const router = useRouter();
const store = useAfterpartyStore();
const eventId = computed(() => nullableNumericId(route.params.id));
const busy = ref(false);
const followDeck = ref(false);
const dragId = ref<number | null>(null);
const dragOverId = ref<number | null>(null);
const catalogQuery = ref('');
const catalogEra = ref('');
const catalogGenre = ref('');
const catalogHungarianOnly = ref(false);
const catalogSort = ref<'artist' | 'popularity'>('artist');
const libTab = ref<'catalog' | 'pool'>('catalog');
let catalogTimer = 0;
const ytHost = ref<HTMLElement | null>(null);
const trackFileInput = ref<HTMLInputElement | null>(null);
const selectedFile = ref<File | null>(null);
const uploadBusy = ref(false);
const uploadProgress = ref(0);
const statuses: ApSessionStatus[] = ['Draft', 'Active', 'Paused', 'Ended'];
const draft = reactive({
  Title: '',
  Artist: '',
});
const streamDraft = reactive({
  Title: '',
  Artist: '',
  SourceType: 'YouTube' as ApSourceType,
  Url: '',
});
const settings = reactive({
  AllowReactions: true,
  AllowWishes: true,
  AllowWishVotes: true,
  MaxWishesPerUser: 3,
  CrossfadeSeconds: 6,
});

const rows = computed(() => store.setlist.slice().sort((a, b) => a.SortOrder - b.SortOrder));
const poolRows = computed(() => store.poolItems.slice().sort((a, b) => a.SortOrder - b.SortOrder || a.PoolId - b.PoolId));
const eraOptions = computed(() => store.catalogLookups?.Eras ?? []);
const genreOptions = computed(() => store.catalogLookups?.Genres ?? []);
const catalogMeta = computed(() => {
  const total = store.catalogTotal;
  const shown = store.catalog.length;
  if (!shown && !store.catalogLoading) return 'Nincs találat.';
  if (total > shown) return `${shown} / ${total} találat`;
  return `${shown} találat`;
});

function catalogSearchParams() {
  return {
    q: catalogQuery.value,
    era: catalogEra.value || undefined,
    genre: catalogGenre.value || undefined,
    hungarian: catalogHungarianOnly.value ? true : undefined,
    sort: catalogSort.value === 'popularity' ? 'popularity' : undefined,
  };
}

function catalogSourceHint(fileName: string, maxLen = 40): string {
  const text = String(fileName || '').trim();
  if (text.length <= maxLen) return text;
  return `${text.slice(0, maxLen - 1)}…`;
}

function runCatalogSearch() {
  void store.searchCatalog(catalogSearchParams()).catch(() => undefined);
}

function onCatalogSearch() {
  window.clearTimeout(catalogTimer);
  catalogTimer = window.setTimeout(runCatalogSearch, 300);
}

async function loadLibraryBasics() {
  try {
    await store.ensureCatalogLookups();
    runCatalogSearch();
    await store.loadPool();
  } catch {
    /* toast az apApi-ból */
  }
}

function openPoolTab() {
  libTab.value = 'pool';
  void store.loadPool().catch(() => undefined);
}

watch(
  () => store.session,
  (session) => {
    if (!session) return;
    settings.AllowReactions = session.AllowReactions;
    settings.AllowWishes = session.AllowWishes;
    settings.AllowWishVotes = session.AllowWishVotes;
    settings.MaxWishesPerUser = session.MaxWishesPerUser;
    settings.CrossfadeSeconds = session.CrossfadeSeconds;
  },
  { immediate: true }
);

watch(
  () => store.nowPlaying?.Id,
  (id, prev) => {
    if (!followDeck.value || id == null || id === prev || !store.nowPlaying) return;
    primeDeck();
    void playDeckItem(
      store.enrichSetlistItemForPlay(store.nowPlaying),
      store.crossfadeSeconds,
      onTrackEnded
    );
  }
);

watch(
  () =>
    [
      store.nowPlaying?.Id,
      store.setlist
        .map(
          (item) =>
            `${item.Id}:${item.Status}:${item.SourceType}:${item.LocalFilePath ?? ''}:${item.YouTubeVideoId ?? ''}`
        )
        .join('|'),
    ] as const,
  () => {
    void prefetchSetlistQueue(store.setlist);
  },
  { immediate: true }
);

async function warmCatalogPlaybackHintIfNeeded(catalogTrackId: number) {
  const catalogRow = store.catalog.find((row) => row.Id === catalogTrackId);
  const blobFromCatalog = catalogRow?.MediaBlobUrl?.trim();
  if (blobFromCatalog) {
    void prefetchLocalBlobUrls([blobFromCatalog]);
    return;
  }
  const unresolved = store.setlist.some(
    (item) => item.Status === 'Queued' && item.SourceType === 'Text'
  );
  if (!unresolved) return;
  const eid = eventId.value;
  if (eid == null) return;
  const hint = await fetchApCatalogPlaybackHint(catalogTrackId, eid, { quiet: true });
  if (hint?.SourceType === 'Local' && hint.LocalFilePath) {
    void prefetchLocalBlobUrls([hint.LocalFilePath]);
    return;
  }
  if (hint?.SourceType === 'YouTube' && hint.YouTubeVideoId) {
    void prefetchSetlistQueue(store.setlist);
  }
}

function sourceLabel(source: ApSourceType) {
  return AP_SOURCE_LABEL[source] || source;
}

function sourceClass(source: ApSourceType) {
  if (source === 'Spotify') return 'is-spotify';
  if (source === 'YouTube') return 'is-youtube';
  if (source === 'Text') return 'is-text';
  if (source === 'Local') return 'is-local';
  return '';
}

function statusLabel(status: ApSessionStatus) {
  return AP_STATUS_LABEL[status];
}

function wishTitle(wish: ApWish) {
  return wishLabel(wish);
}

function canDrag(item: ApSetlistItem) {
  return !item.Locked && item.Status !== 'Played' && item.Status !== 'Skipped';
}

function canHold(item: ApSetlistItem) {
  return item.Status === 'Queued' || item.Status === 'Held';
}

function goBack() {
  const id = eventId.value;
  if (id == null) return;
  void router.push({ name: 'event_manage', params: { id } });
}

function openFloor() {
  const id = eventId.value;
  if (id == null) return;
  void router.push(afterpartyFloorPath(id));
}

function openDisplay() {
  const id = eventId.value;
  if (id == null) return;
  window.open(`/event/${id}/afterparty/display`, '_blank', 'noopener');
}

async function guard<T>(task: () => Promise<T>) {
  if (busy.value) return;
  busy.value = true;
  try {
    await task();
  } catch {
    /* toast */
  } finally {
    busy.value = false;
  }
}

async function boot() {
  const id = eventId.value;
  if (id == null) return;
  markFresh();
  try {
    await store.load(id);
  } catch {
    return;
  }
  if (store.callerRole === 'audience') {
    await router.replace({ name: 'afterparty-floor', params: { id } });
    return;
  }
  try {
    await connectToEventLive({
      eventId: id,
      eventUserId: null,
      roleName: 'gamemaster',
      apChannels: true,
      apRole: 'dj',
    });
  } catch (error) {
    console.error('Afterparty DJ SignalR:', error);
  }
  if (store.callerRole === 'dj' && !store.session) {
    await guard(async () => {
      await store.change('Ap.EnsureSession', { Status: 'Draft' });
    });
  }
  void loadLibraryBasics();
}

const { markFresh } = useApResync(eventId, () => {
  const id = eventId.value;
  if (id == null) return;
  void store.load(id, { silent: true }).catch(() => undefined);
});

async function onTrackEnded() {
  if (store.status !== 'Active' || !store.nowPlaying) return;
  const id = store.nowPlaying.Id;
  followDeck.value = true;
  try {
    await store.change('Ap.MarkPlayed', { SetlistItemId: id, AutoAdvance: true });
  } catch {
    followDeck.value = false;
  }
}

async function playRow(item: ApSetlistItem) {
  primeDeck();
  followDeck.value = true;
  await guard(async () => {
    if (item.Status !== 'Playing') {
      await store.change('Ap.SetPlaying', { SetlistItemId: item.Id });
    }
    const live = store.nowPlaying?.Id === item.Id ? store.nowPlaying : item;
    await playDeckItem(store.enrichSetlistItemForPlay(live), store.crossfadeSeconds, onTrackEnded);
  });
}

function onDeckPlay() {
  const current = store.nowPlaying;
  if (current) {
    void playRow(current);
    return;
  }
  const next = rows.value.find((item) => item.Status === 'Queued');
  if (next) void playRow(next);
}

function onTogglePause() {
  primeDeck();
  toggleDeckPause();
}

async function onNext() {
  primeDeck();
  followDeck.value = true;
  if (!store.nowPlaying) {
    onDeckPlay();
    return;
  }
  const id = store.nowPlaying.Id;
  await guard(async () => {
    await store.change('Ap.MarkPlayed', {
      SetlistItemId: id,
      AutoAdvance: store.status === 'Active',
    });
  });
}

async function markCurrentPlayed() {
  if (!store.nowPlaying) return;
  const id = store.nowPlaying.Id;
  followDeck.value = false;
  stopDeck();
  await guard(async () => {
    await store.change('Ap.MarkPlayed', { SetlistItemId: id, AutoAdvance: false });
  });
}

function onVolume(event: Event) {
  const value = Number((event.target as HTMLInputElement).value);
  setDeckVolume(value / 100);
}

async function setStatus(status: ApSessionStatus) {
  await guard(async () => {
    await store.change('Ap.SetStatus', { Status: status });
    if (status !== 'Active') followDeck.value = false;
  });
}

function onDragStart(item: ApSetlistItem, event: DragEvent) {
  if (!canDrag(item)) {
    event.preventDefault();
    return;
  }
  dragId.value = item.Id;
  if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
}

function onDragOver(item: ApSetlistItem) {
  if (!canDrag(item) || dragId.value == null) return;
  dragOverId.value = item.Id;
}

async function onDrop(item: ApSetlistItem) {
  const from = dragId.value;
  dragId.value = null;
  dragOverId.value = null;
  if (from == null || !canDrag(item)) return;
  const ordered = reorderSkippingLocked(rows.value, from, item.Id);
  if (!ordered) return;
  await guard(async () => {
    await store.change('Ap.ReorderSetlist', { OrderedItemIds: ordered });
  });
}

async function skipRow(item: ApSetlistItem) {
  if (item.Status === 'Playing') {
    primeDeck();
    followDeck.value = true;
  }
  await guard(async () => {
    await store.change('Ap.Skip', {
      SetlistItemId: item.Id,
      AutoAdvance: item.Status === 'Playing' && store.status === 'Active',
    });
  });
}

async function holdRow(item: ApSetlistItem) {
  await guard(async () => {
    await store.change('Ap.SetHoldLock', { SetlistItemId: item.Id, Hold: item.Status !== 'Held' });
  });
}

async function lockRow(item: ApSetlistItem) {
  await guard(async () => {
    await store.change('Ap.SetHoldLock', { SetlistItemId: item.Id, Locked: !item.Locked });
  });
}

async function deleteRow(item: ApSetlistItem) {
  await guard(async () => {
    await store.change('Ap.DeleteSetlistItem', { SetlistItemId: item.Id });
  });
}

async function acceptWish(wish: ApWish) {
  await guard(async () => {
    await store.change('Ap.AcceptWish', {
      WishId: wish.Id,
      Title: wish.TrackTitle || undefined,
      Artist: wish.TrackArtist || undefined,
    });
  });
}

async function rejectWish(wish: ApWish) {
  await guard(async () => {
    await store.change('Ap.RejectWish', { WishId: wish.Id });
  });
}

async function poolCatalog(catalogTrackId: number) {
  await guard(async () => {
    await store.addCatalogToPool(catalogTrackId);
  });
}

async function setlistFromCatalog(catalogTrackId: number) {
  await guard(async () => {
    await store.addCatalogToSetlist(catalogTrackId);
    await warmCatalogPlaybackHintIfNeeded(catalogTrackId);
  });
}

async function setlistFromPool(poolItemId: number) {
  const poolItem = poolRows.value.find((row) => row.PoolId === poolItemId);
  await guard(async () => {
    await store.addPoolToSetlist(poolItemId);
    if (poolItem) await warmCatalogPlaybackHintIfNeeded(poolItem.CatalogTrackId);
  });
}

async function removePool(item: ApPoolItem) {
  await guard(async () => {
    await store.removeFromPool(item.PoolId, item.CatalogTrackId);
  });
}

async function movePool(item: ApPoolItem, delta: number) {
  const list = poolRows.value;
  const index = list.findIndex((row) => row.PoolId === item.PoolId);
  const target = index + delta;
  if (index < 0 || target < 0 || target >= list.length) return;
  const ordered = list.slice();
  const [moved] = ordered.splice(index, 1);
  if (!moved) return;
  ordered.splice(target, 0, moved);
  await guard(async () => {
    await store.reorderPool(ordered.map((row) => row.PoolId));
  });
}

function onTrackFile(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0] || null;
  selectedFile.value = file;
  uploadProgress.value = 0;
  if (!file) return;
  const invalid = validateApTrackFile(file);
  if (invalid) {
    Notify.create({ message: invalid, color: 'negative', position: 'top', timeout: 3200 });
    selectedFile.value = null;
    input.value = '';
    return;
  }
  if (!draft.Title.trim()) draft.Title = guessApTrackTitleFromFileName(file.name);
}

async function uploadLocalTrack() {
  const file = selectedFile.value;
  if (!file || uploadBusy.value) return;
  uploadBusy.value = true;
  uploadProgress.value = 0;
  try {
    await store.uploadLocalTrack(file, {
      title: draft.Title.trim() || undefined,
      artist: draft.Artist.trim() || undefined,
      addToSetlist: true,
      onProgress: (pct) => {
        uploadProgress.value = pct;
      },
    });
    Notify.create({
      message: 'A hangfájl feltöltve és a setlisthez adva.',
      color: 'positive',
      position: 'top',
      timeout: 2800,
    });
    draft.Title = '';
    draft.Artist = '';
    selectedFile.value = null;
    if (trackFileInput.value) trackFileInput.value.value = '';
  } catch {
    /* hibaüzenet az apApi-ból */
  } finally {
    uploadBusy.value = false;
    uploadProgress.value = 0;
  }
}

async function createStreamTrack() {
  const title = streamDraft.Title.trim();
  if (!title) return;
  await guard(async () => {
    await store.createAndAdd({
      Title: title,
      Artist: streamDraft.Artist.trim() || undefined,
      SourceType: streamDraft.SourceType,
      Url: streamDraft.Url.trim() || undefined,
    });
    streamDraft.Title = '';
    streamDraft.Artist = '';
    streamDraft.Url = '';
  });
}

async function saveSettings() {
  await guard(async () => {
    await store.change('Ap.UpdateSettings', {
      AllowReactions: settings.AllowReactions,
      AllowWishes: settings.AllowWishes,
      AllowWishVotes: settings.AllowWishVotes,
      MaxWishesPerUser: settings.MaxWishesPerUser,
      CrossfadeSeconds: settings.CrossfadeSeconds,
    });
  });
}

watch(ytHost, (el) => {
  mountDeckHost(el);
});

onMounted(() => {
  mountDeckHost(ytHost.value);
  void boot();
});

onUnmounted(() => {
  window.clearTimeout(catalogTimer);
  stopDeck();
});
</script>

<style scoped>
.ap-desk {
  box-sizing: border-box;
  min-height: 100dvh;
  padding: calc(16px + env(safe-area-inset-top)) 20px calc(24px + env(safe-area-inset-bottom));
}

.ap-desk__top,
.ap-desk__status,
.ap-desk__links,
.ap-track,
.ap-wish,
.ap-deck__controls,
.ap-track__actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  align-items: center;
}

.ap-desk__top {
  justify-content: space-between;
  margin-bottom: 16px;
}

.ap-desk h1,
.ap-deck h2 {
  margin: 0;
  letter-spacing: -0.04em;
}

.ap-desk h1 { font-size: 1.8rem; }
.ap-deck h2 { font-size: clamp(1.6rem, 3vw, 2.6rem); }

.ap-desk__status button,
.ap-link,
.ap-track__actions button,
.ap-deck__controls button,
.ap-form button,
.ap-catalog {
  border: 1px solid var(--ap-line);
  border-radius: 12px;
  background: rgba(255, 255, 255, 0.04);
  color: var(--ap-ink);
  padding: 0 12px;
}

.ap-desk__status button.is-on {
  background: linear-gradient(90deg, rgba(14, 165, 233, 0.9), rgba(20, 184, 166, 0.9));
  border: 0;
  color: white;
  font-weight: 750;
}

.ap-play {
  background: linear-gradient(95deg, var(--ap-gold), #e8a82a 42%, var(--ap-teal));
  border: 1px solid rgba(255, 247, 106, 0.45);
  color: #0b1220;
  font-weight: 800;
  font-size: 0.95rem;
  min-width: 88px;
  box-shadow: 0 8px 24px rgba(245, 185, 66, 0.28);
}

.ap-desk__grid {
  display: grid;
  grid-template-columns: minmax(0, 1.5fr) minmax(280px, 0.8fr);
  gap: 16px;
}

.ap-panel {
  min-width: 0;
  padding: 16px;
  border: 1px solid var(--ap-line);
  border-radius: 22px;
  background: rgba(16, 25, 43, 0.9);
}

.ap-deck {
  padding: 18px 18px 16px;
  border-radius: var(--ap-radius);
  margin-bottom: 12px;
}

.ap-deck--glow {
  border-radius: calc(var(--ap-radius) - 4px);
}

.ap-yt-note {
  margin: 4px 0 10px;
  font-size: 0.82rem;
  line-height: 1.45;
}

.ap-upload-exp {
  margin-top: 12px;
  border-radius: 14px;
  border: 1px solid var(--ap-line);
  background: rgba(7, 11, 20, 0.35);
  overflow: hidden;
}

.ap-upload-exp :deep(.q-item) {
  color: var(--ap-muted);
  font-size: 0.85rem;
  font-weight: 650;
}

.ap-upload-card {
  margin-top: 0;
  padding: 14px;
  border: 0;
  border-radius: 0;
  background: transparent;
  border-radius: 16px;
  border: 1px dashed rgba(255, 247, 106, 0.35);
  background: linear-gradient(145deg, rgba(255, 247, 106, 0.06), rgba(14, 165, 233, 0.04));
}

.ap-upload-card.is-busy {
  opacity: 0.92;
  pointer-events: none;
}

.ap-upload__lead {
  margin: 0 0 10px;
  font-size: 0.82rem;
  line-height: 1.45;
}

.ap-upload__pick {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  width: 100%;
  box-sizing: border-box;
  min-height: 52px;
  margin-bottom: 8px;
  padding: 10px 14px;
  border-radius: 14px;
  border: 1px solid rgba(255, 247, 106, 0.28);
  background: rgba(7, 11, 20, 0.55);
  color: var(--ap-gold);
  font-weight: 700;
  cursor: pointer;
}

.ap-upload__pick.has-file {
  color: var(--ap-ink);
  border-color: rgba(14, 165, 233, 0.45);
}

.ap-upload__prog {
  height: 6px;
  margin: 4px 0 10px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.08);
  overflow: hidden;
}

.ap-upload__bar {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: linear-gradient(90deg, var(--ap-gold), var(--ap-teal));
  transition: width 0.15s ease;
}

.ap-upload__go {
  width: 100%;
  margin-top: 4px;
}

.ap-section-label {
  margin: 18px 0 0;
  color: var(--ap-muted);
  font-size: 0.72rem;
  font-weight: 700;
  letter-spacing: 0.14em;
  text-transform: uppercase;
}

.ap-sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}

.ap-muted,
.ap-track span,
.ap-wish span,
.ap-catalog span {
  color: var(--ap-muted);
}

.ap-deck__msg {
  margin: 12px 0 0;
  padding: 10px 14px;
  border-radius: 12px;
  border: 1px solid rgba(245, 185, 66, 0.35);
  background: rgba(245, 185, 66, 0.1);
  color: var(--ap-gold-soft);
  font-size: 0.9rem;
  font-weight: 650;
  line-height: 1.45;
}

.ap-deck__msg.is-blocked {
  border-color: rgba(14, 165, 233, 0.4);
  background: rgba(14, 165, 233, 0.1);
  color: #7dd3fc;
}

.ap-deck__msg.is-error {
  border-color: rgba(251, 113, 133, 0.45);
  background: rgba(251, 113, 133, 0.12);
  color: #fda4af;
}

.ap-yt {
  display: none;
  margin-top: 12px;
  aspect-ratio: 16 / 9;
  max-height: 240px;
  overflow: hidden;
  border-radius: 16px;
  background: #000;
}

.ap-yt.is-on { display: block; }
.ap-yt__frame { width: 100%; height: 100%; }

.ap-vol {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--ap-muted);
  font-size: 0.85rem;
}

.ap-track {
  width: 100%;
  justify-content: space-between;
  margin-top: 10px;
  padding: 12px 14px;
  border: 1px solid var(--ap-line);
  border-radius: 16px;
  background: rgba(7, 11, 20, 0.45);
  text-align: left;
  transition: border-color 0.15s ease, background 0.15s ease, box-shadow 0.15s ease;
}

.ap-wish,
.ap-catalog {
  width: 100%;
  justify-content: space-between;
  margin-top: 10px;
  padding: 10px 0;
  border-top: 1px solid var(--ap-line);
  text-align: left;
}

.ap-catalog {
  border-left: 0;
  border-right: 0;
  border-bottom: 0;
  border-radius: 0;
  cursor: pointer;
}

.ap-track div,
.ap-wish div,
.ap-catalog {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.ap-track.is-playing {
  border-color: rgba(245, 185, 66, 0.55);
  background: linear-gradient(135deg, rgba(245, 185, 66, 0.12), rgba(14, 165, 233, 0.08));
  box-shadow: 0 0 0 1px rgba(255, 247, 106, 0.12);
}
.ap-track.is-held { opacity: 0.62; }
.ap-track.is-over { background: rgba(14, 165, 233, 0.08); }
.ap-pill {
  color: var(--ap-gold) !important;
  font-size: 0.72rem;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
}

.ap-pill.is-pool {
  color: var(--ap-teal) !important;
}

.ap-pill.ap-pill--pop {
  margin-left: 6px;
  color: var(--ap-teal) !important;
  font-variant-numeric: tabular-nums;
  text-transform: none;
  letter-spacing: 0;
}

.ap-lib-track-line {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
}

.ap-lib-source {
  font-size: 0.72rem;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 100%;
}

.ap-library {
  margin-top: 18px;
  padding: 14px;
  border-radius: 18px;
  border: 1px solid rgba(255, 247, 106, 0.22);
  background: linear-gradient(160deg, rgba(255, 247, 106, 0.05), rgba(7, 11, 20, 0.55));
}

.ap-lib-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 0;
  margin: 10px 0 12px;
  padding: 4px;
  border-radius: 14px;
  border: 1px solid var(--ap-line);
  background: rgba(7, 11, 20, 0.65);
}

.ap-lib-tabs .ap-touch {
  flex: 1 1 120px;
  border: 0;
  border-radius: 10px;
  background: transparent;
  color: var(--ap-muted);
  font-weight: 650;
}

.ap-lib-tabs .is-on {
  background: linear-gradient(95deg, rgba(245, 185, 66, 0.22), rgba(14, 165, 233, 0.18));
  color: var(--ap-gold-soft);
  box-shadow: inset 0 0 0 1px rgba(255, 247, 106, 0.25);
}

.ap-lib-filters {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
  margin-top: 4px;
}

.ap-lib-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-top: 8px;
  padding: 8px 10px;
  border-radius: 999px;
  border: 1px solid var(--ap-line);
  color: var(--ap-muted);
  font-size: 0.82rem;
  cursor: pointer;
}

.ap-field--inline {
  flex: 1 1 140px;
  min-width: 120px;
  margin-top: 8px;
}

.ap-lib-meta {
  margin: 8px 0 0;
  font-size: 0.78rem;
}

.ap-lib-row {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 8px;
  width: 100%;
  margin-top: 10px;
  padding: 10px 0;
  border-top: 1px solid var(--ap-line);
}

.ap-lib-row div:first-child {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}

.ap-lib-hint {
  margin: 0 0 10px;
  font-size: 0.82rem;
}

.ap-field,
.ap-form select {
  width: 100%;
  box-sizing: border-box;
  min-height: 44px;
  margin-top: 8px;
  padding: 0 12px;
  border: 1px solid var(--ap-line);
  border-radius: 12px;
  background: #0b1220;
  color: var(--ap-ink);
}

.ap-form label {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin-top: 8px;
  color: var(--ap-muted);
  font-size: 0.85rem;
}

.ap-desk__note { padding: 24px; }

@media (max-width: 980px) {
  .ap-desk__grid { grid-template-columns: 1fr; }
}
</style>
