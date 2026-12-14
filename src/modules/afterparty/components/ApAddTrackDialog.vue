<template>
  <q-dialog
    :model-value="modelValue"
    :maximized="isCompact"
    transition-show="slide-up"
    transition-hide="slide-down"
    @update:model-value="emit('update:modelValue', $event)"
    @show="onShow"
  >
    <q-card class="ap-add ap-dialog" flat bordered role="dialog" aria-label="Szám hozzáadása">
      <header class="ap-add__head">
        <div>
          <p class="ap-kicker">Setlist</p>
          <h3>Hozzáadás</h3>
        </div>
        <button type="button" class="dk-icon" aria-label="Bezár" @click="emit('update:modelValue', false)">
          <q-icon name="sym_r_close" size="22px" />
        </button>
      </header>

      <div class="ap-add__tabs" role="tablist">
        <button
          v-for="tab in tabs"
          :key="tab.id"
          type="button"
          role="tab"
          class="ap-add__tab"
          :class="{ 'is-on': mode === tab.id }"
          :aria-selected="mode === tab.id"
          @click="selectMode(tab.id)"
        >
          <q-icon :name="tab.icon" size="18px" />
          {{ tab.label }}
        </button>
      </div>

      <div class="ap-add__body">
        <!-- ============ KATALÓGUS ============ -->
        <div v-if="mode === 'catalog'" class="ap-add__pane ap-add__pane--catalog">
          <input
            v-model="catalogQuery"
            class="dk-field"
            type="search"
            placeholder="Keresés: előadó, cím, műfaj…"
            aria-label="Katalógus keresés"
            @input="onCatalogSearch"
          />
          <div class="ap-add__filters">
            <label class="ap-add__chip">
              <input v-model="catalogHungarianOnly" type="checkbox" @change="runCatalogSearch" />
              Magyar
            </label>
            <select v-model="catalogEra" class="dk-field ap-add__select" aria-label="Korszak" @change="runCatalogSearch">
              <option value="">Minden korszak</option>
              <option v-for="era in eraOptions" :key="era.Code" :value="era.Code">{{ era.LabelHu }}</option>
            </select>
            <select v-model="catalogGenre" class="dk-field ap-add__select" aria-label="Műfaj" @change="runCatalogSearch">
              <option value="">Minden műfaj</option>
              <option v-for="genre in genreOptions" :key="genre.Code" :value="genre.Code">{{ genre.LabelHu }}</option>
            </select>
            <select v-model="catalogSort" class="dk-field ap-add__select" aria-label="Rendezés" @change="runCatalogSearch">
              <option value="artist">Rendezés: alap</option>
              <option value="popularity">Rendezés: népszerűség</option>
            </select>
          </div>
          <p class="ap-add__meta">{{ store.catalogLoading ? 'Keresés…' : catalogMeta }}</p>

          <p
            v-if="!store.catalogLoading && store.catalogTotal > 0 && !store.catalog.length"
            class="ap-add__empty"
          >
            A szerver {{ store.catalogTotal }} találatot jelzett, de a sorok nem jeleníthetők meg. Frissítsd a
            keresést; ha továbbra is üres, jelezd.
          </p>
          <p v-else-if="!store.catalogLoading && !store.catalog.length" class="ap-add__empty">
            Nincs találat a szűrőkre.
          </p>

          <div class="ap-add__list" role="list" aria-label="Katalógus találatok">
            <article v-for="track in store.catalog" :key="track.Id" class="ap-add-row" role="listitem">
              <div class="ap-add-row__main">
                <p class="ap-add-row__title">{{ catalogLine(track) }}</p>
                <p class="ap-add-row__sub">
                  {{ track.EraLabelHu }} · {{ track.GenreLabelHu }}
                  <span v-if="track.PopularityScore != null" class="ap-pill ap-pill--pop">{{ track.PopularityScore }}</span>
                  <span v-if="track.IsHungarian" class="ap-pill">HU</span>
                  <span v-if="track.InEventPool" class="ap-pill is-pool">Poolban</span>
                  <span v-if="track.MediaBlobUrl" class="ap-source is-local">Local</span>
                </p>
              </div>
              <div class="ap-add-row__actions">
                <button
                  type="button"
                  class="dk-btn"
                  :disabled="busy || track.InEventPool"
                  @click="run(() => store.addCatalogToPool(track.Id), 'Poolba téve.')"
                >
                  Poolba
                </button>
                <button type="button" class="dk-btn dk-btn--accent" :disabled="busy" @click="addCatalog(track.Id)">
                  <q-icon name="sym_r_playlist_add" size="20px" />
                  Setlistre
                </button>
              </div>
            </article>

            <button
              v-if="canLoadMoreCatalog"
              type="button"
              class="dk-btn ap-add__more"
              :disabled="busy || store.catalogLoading"
              @click="loadMoreCatalog"
            >
              További találatok ({{ store.catalog.length }} / {{ store.catalogTotal }})
            </button>
          </div>
        </div>

        <!-- ============ POOL ============ -->
        <div v-else-if="mode === 'pool'" class="ap-add__pane ap-add__pane--scroll">
          <p class="ap-add__meta">{{ store.poolLoading ? 'Pool betöltése…' : `${poolRows.length} szám az esemény poolban` }}</p>
          <p v-if="!store.poolLoading && !poolRows.length" class="ap-add__empty">
            Az esemény poolja üres. A katalógusból vehetsz fel számokat.
          </p>
          <article v-for="(item, index) in poolRows" :key="item.PoolId" class="ap-add-row">
            <div class="ap-add-row__main">
              <p class="ap-add-row__title">{{ poolLine(item) }}</p>
              <p class="ap-add-row__sub">
                {{ item.EraLabelHu }} · {{ item.GenreLabelHu }}
                <span v-if="item.InSetlist" class="ap-pill">Setlistben</span>
                <span v-if="item.MediaBlobUrl" class="ap-source is-local">Local</span>
              </p>
            </div>
            <div class="ap-add-row__actions">
              <button type="button" class="dk-icon" aria-label="Fel" :disabled="busy || index === 0" @click="movePool(item, -1)">
                <q-icon name="sym_r_keyboard_arrow_up" size="22px" />
              </button>
              <button
                type="button"
                class="dk-icon"
                aria-label="Le"
                :disabled="busy || index >= poolRows.length - 1"
                @click="movePool(item, 1)"
              >
                <q-icon name="sym_r_keyboard_arrow_down" size="22px" />
              </button>
              <button type="button" class="dk-btn dk-btn--accent" :disabled="busy" @click="addPool(item)">
                <q-icon name="sym_r_playlist_add" size="20px" />
                Setlistre
              </button>
              <button
                type="button"
                class="dk-icon dk-icon--danger"
                aria-label="Eltávolít a poolból"
                :disabled="busy"
                @click="run(() => store.removeFromPool(item.PoolId, item.CatalogTrackId))"
              >
                <q-icon name="sym_r_delete" size="20px" />
              </button>
            </div>
          </article>
        </div>

        <!-- ============ ÚJ SZÁM ============ -->
        <div v-else-if="mode === 'new'" class="ap-add__pane ap-add__pane--scroll">
          <p class="ap-add__meta">Alapértelmezett lejátszás: helyi katalógus / feltöltött hang (Local).</p>
          <form class="ap-add__form" @submit.prevent="createStreamTrack">
            <input v-model="streamDraft.Title" class="dk-field" required placeholder="Cím" />
            <input v-model="streamDraft.Artist" class="dk-field" placeholder="Előadó" />
            <select v-if="!AP_HIDE_YT_UI" v-model="streamDraft.SourceType" class="dk-field" aria-label="Forrás">
              <option value="YouTube">YT Music / YouTube</option>
              <option v-if="!AP_HIDE_SPOTIFY_UI" value="Spotify">Spotify</option>
              <option value="Text">Szöveg</option>
            </select>
            <input
              v-if="streamDraft.SourceType !== 'Text'"
              v-model="streamDraft.Url"
              class="dk-field"
              :placeholder="streamDraft.SourceType === 'Spotify' ? 'Spotify link' : 'YouTube link'"
            />
            <button type="submit" class="dk-btn dk-btn--accent" :disabled="busy || !streamDraft.Title.trim()">
              Hozzáadás a setlisthez
            </button>
          </form>

          <q-expansion-item class="ap-add__upload" dense expand-separator label="Haladó: saját hangfájl (Local)">
            <div class="ap-add__upload-card" :class="{ 'is-busy': uploadBusy }">
              <p class="ap-add__meta">MP3 vagy WAV (max. 20&nbsp;MB) – az EventJoy afterparty tárhelyére kerül.</p>
              <label class="ap-add__pick" :class="{ 'has-file': selectedFile }">
                <input
                  ref="trackFileInput"
                  type="file"
                  class="ap-add__sr"
                  accept=".mp3,.wav,audio/mpeg,audio/mp3,audio/wav,audio/x-wav"
                  :disabled="busy || uploadBusy"
                  @change="onTrackFile"
                />
                <q-icon name="sym_r_audio_file" size="24px" />
                <span>{{ selectedFile ? selectedFile.name : 'Hangfájl kiválasztása' }}</span>
              </label>
              <div
                v-if="uploadBusy"
                class="ap-add__prog"
                role="progressbar"
                :aria-valuenow="uploadProgress"
                aria-valuemin="0"
                aria-valuemax="100"
              >
                <span class="ap-add__bar" :style="{ width: uploadProgress + '%' }" />
              </div>
              <input v-model="draft.Title" class="dk-field" placeholder="Cím (üresen: fájlnévből)" :disabled="uploadBusy" />
              <input v-model="draft.Artist" class="dk-field" placeholder="Előadó" :disabled="uploadBusy" />
              <button
                type="button"
                class="dk-btn dk-btn--accent"
                :disabled="busy || uploadBusy || !selectedFile"
                @click="uploadLocalTrack"
              >
                {{ uploadBusy ? 'Feltöltés…' : 'Feltöltés és setlistre' }}
              </button>
            </div>
          </q-expansion-item>
        </div>
      </div>
    </q-card>
  </q-dialog>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, ref } from 'vue';
import { Notify, useQuasar } from 'quasar';
import { decodeDisplayText } from 'src/utils/appVersions';
import { AP_HIDE_SPOTIFY_UI, AP_HIDE_YT_UI } from 'src/modules/afterparty/apFlags';
import { guessApTrackTitleFromFileName, validateApTrackFile } from 'src/modules/afterparty/apApi';
import type { ApCatalogTrack, ApPoolItem, ApSourceType } from 'src/modules/afterparty/types';
import { useAfterpartyStore } from 'src/stores/afterparty';

defineProps<{ modelValue: boolean }>();

const emit = defineEmits<{
  'update:modelValue': [value: boolean];
  /** Katalógus/pool tétel a setlistre került – a hívó előtöltheti a lejátszási tippet. */
  'catalog-added': [catalogTrackId: number];
}>();

type Mode = 'catalog' | 'pool' | 'new';

const $q = useQuasar();
const store = useAfterpartyStore();
const isCompact = computed(() => $q.screen.lt.md);

const tabs: Array<{ id: Mode; label: string; icon: string }> = [
  { id: 'catalog', label: 'Katalógus', icon: 'sym_r_library_music' },
  { id: 'pool', label: 'Esemény pool', icon: 'sym_r_playlist_play' },
  { id: 'new', label: 'Új szám', icon: 'sym_r_add_circle' },
];

const mode = ref<Mode>('catalog');
const busy = ref(false);

const catalogQuery = ref('');
const catalogEra = ref('');
const catalogGenre = ref('');
const catalogHungarianOnly = ref(false);
const catalogSort = ref<'artist' | 'popularity'>('artist');
const catalogPageSize = 50;
let catalogTimer = 0;

const trackFileInput = ref<HTMLInputElement | null>(null);
const selectedFile = ref<File | null>(null);
const uploadBusy = ref(false);
const uploadProgress = ref(0);
const draft = reactive({ Title: '', Artist: '' });
const streamDraft = reactive({
  Title: '',
  Artist: '',
  SourceType: (AP_HIDE_YT_UI ? 'Text' : 'YouTube') as ApSourceType,
  Url: '',
});

const poolRows = computed(() =>
  store.poolItems.slice().sort((a, b) => a.SortOrder - b.SortOrder || a.PoolId - b.PoolId)
);
const eraOptions = computed(() => store.catalogLookups?.Eras ?? []);
const genreOptions = computed(() => store.catalogLookups?.Genres ?? []);
const catalogMeta = computed(() => {
  const total = store.catalogTotal;
  const shown = store.catalog.length;
  if (!shown && !store.catalogLoading && total <= 0) return 'Nincs találat.';
  if (!shown && !store.catalogLoading && total > 0) return `${total} találat (lista üres)`;
  if (total > shown) return `${shown} / ${total} találat`;
  return `${shown} találat`;
});

const canLoadMoreCatalog = computed(
  () => store.catalog.length > 0 && store.catalogTotal > store.catalog.length
);

function catalogSearchParams(skip = 0) {
  return {
    q: catalogQuery.value,
    era: catalogEra.value || undefined,
    genre: catalogGenre.value || undefined,
    hungarian: catalogHungarianOnly.value ? true : undefined,
    sort: catalogSort.value === 'popularity' ? ('popularity' as const) : undefined,
    skip,
    take: catalogPageSize,
  };
}

function line(artist: string, title: string): string {
  const a = decodeDisplayText(artist || '').trim();
  const t = decodeDisplayText(title || '').trim();
  return a ? `${a}: ${t}` : t;
}
const catalogLine = (track: ApCatalogTrack) => line(track.Artist, track.Title);
const poolLine = (item: ApPoolItem) => line(item.Artist, item.Title);

function runCatalogSearch() {
  void store.searchCatalog(catalogSearchParams(0)).catch(() => undefined);
}

function loadMoreCatalog() {
  void store
    .searchCatalog(catalogSearchParams(store.catalog.length), { append: true })
    .catch(() => undefined);
}

function onCatalogSearch() {
  window.clearTimeout(catalogTimer);
  catalogTimer = window.setTimeout(runCatalogSearch, 300);
}

async function onShow() {
  try {
    await store.ensureCatalogLookups();
  } catch {
    /* toast az apApi-ból */
  }
  runCatalogSearch();
  void store.loadPool().catch(() => undefined);
}

function selectMode(next: Mode) {
  mode.value = next;
  if (next === 'pool') void store.loadPool().catch(() => undefined);
}

function toast(message: string) {
  Notify.create({ message, color: 'positive', position: 'top', timeout: 1800 });
}

async function run(task: () => Promise<unknown>, success?: string) {
  if (busy.value) return;
  busy.value = true;
  try {
    await task();
    if (success) toast(success);
  } catch {
    /* toast az apApi-ból */
  } finally {
    busy.value = false;
  }
}

async function addCatalog(catalogTrackId: number) {
  await run(async () => {
    await store.addCatalogToSetlist(catalogTrackId);
    emit('catalog-added', catalogTrackId);
  }, 'Hozzáadva a setlisthez.');
}

async function addPool(item: ApPoolItem) {
  await run(async () => {
    await store.addPoolToSetlist(item.PoolId);
    emit('catalog-added', item.CatalogTrackId);
  }, 'Hozzáadva a setlisthez.');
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
  await run(() => store.reorderPool(ordered.map((row) => row.PoolId)));
}

async function createStreamTrack() {
  const title = streamDraft.Title.trim();
  if (!title) return;
  await run(async () => {
    await store.createAndAdd({
      Title: title,
      Artist: streamDraft.Artist.trim() || undefined,
      SourceType: streamDraft.SourceType,
      Url: streamDraft.Url.trim() || undefined,
    });
    streamDraft.Title = '';
    streamDraft.Artist = '';
    streamDraft.Url = '';
  }, 'Hozzáadva a setlisthez.');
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
    toast('A hangfájl feltöltve és a setlisthez adva.');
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

onBeforeUnmount(() => window.clearTimeout(catalogTimer));
</script>

<style scoped>
.ap-add.q-card,
.ap-add {
  position: relative;
  z-index: 1;
  pointer-events: auto;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  width: min(760px, calc(100vw - 32px));
  height: min(760px, calc(100dvh - 48px));
  padding: 18px 18px 0;
  border-radius: 24px;
  border: 1px solid rgba(245, 185, 66, 0.28);
  background: rgb(12, 16, 28);
  box-shadow: 0 28px 72px rgba(0, 0, 0, 0.6);
  overflow: hidden;
}

.ap-add__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.ap-add__head h3 {
  margin: 2px 0 0;
  font-size: 1.3rem;
}

.ap-add__tabs {
  display: flex;
  gap: 4px;
  margin: 14px 0 12px;
  padding: 4px;
  border-radius: 14px;
  border: 1px solid var(--ap-line);
  background: rgba(7, 11, 20, 0.65);
}

.ap-add__tab {
  display: inline-flex;
  flex: 1;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 42px;
  border: 0;
  border-radius: 10px;
  background: transparent;
  color: var(--ap-muted);
  font-size: 0.82rem;
  font-weight: 700;
  cursor: pointer;
  transition: background 0.15s ease, color 0.15s ease;
}

.ap-add__tab.is-on {
  background: linear-gradient(95deg, rgba(245, 185, 66, 0.24), rgba(14, 165, 233, 0.18));
  color: var(--ap-gold-soft);
  box-shadow: inset 0 0 0 1px rgba(255, 247, 106, 0.25);
}

.ap-add__body {
  flex: 1 1 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  margin: 0 -18px;
  padding: 0 18px calc(18px + env(safe-area-inset-bottom));
  overflow: hidden;
}

.ap-add__pane--catalog {
  flex: 1 1 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

.ap-add__pane--scroll {
  flex: 1 1 0;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
}

.ap-add__list {
  flex: 1 1 0;
  min-height: 120px;
  margin-top: 4px;
  padding-right: 2px;
  overflow-x: hidden;
  overflow-y: auto;
  overscroll-behavior: contain;
  -webkit-overflow-scrolling: touch;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.ap-add__more {
  width: 100%;
  margin: 4px 0 2px;
}

.ap-add__pane {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-height: 0;
}

.ap-add__filters {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
}

.ap-add__select {
  flex: 1 1 140px;
  width: auto;
  min-width: 120px;
}

.ap-add__chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 44px;
  padding: 0 12px;
  border-radius: 999px;
  border: 1px solid var(--ap-line);
  color: var(--ap-muted);
  font-size: 0.82rem;
  cursor: pointer;
}

.ap-add__meta {
  margin: 2px 0;
  color: var(--ap-muted);
  font-size: 0.78rem;
}

.ap-add__empty {
  margin: 8px 0;
  padding: 22px 12px;
  border: 1px dashed var(--ap-line);
  border-radius: 14px;
  color: var(--ap-muted);
  text-align: center;
}

.ap-add-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 12px;
  padding: 10px 12px;
  border-radius: 14px;
  border: 1px solid var(--ap-line);
  background: rgba(7, 11, 20, 0.5);
}

.ap-add-row__main {
  flex: 1 1 220px;
  min-width: 0;
}

.ap-add-row__title {
  margin: 0;
  overflow: hidden;
  font-size: 0.92rem;
  font-weight: 700;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ap-add-row__sub {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin: 3px 0 0;
  color: var(--ap-muted);
  font-size: 0.76rem;
}

.ap-add-row__actions {
  display: flex;
  align-items: center;
  gap: 6px;
}

.ap-pill.is-pool {
  color: var(--ap-teal) !important;
}

.ap-pill.ap-pill--pop {
  color: var(--ap-teal) !important;
  text-transform: none;
  letter-spacing: 0;
}

.ap-add__form {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.ap-add__upload {
  margin-top: 10px;
  border-radius: 14px;
  border: 1px solid var(--ap-line);
  background: rgba(7, 11, 20, 0.35);
  overflow: hidden;
}

.ap-add__upload :deep(.q-item) {
  color: var(--ap-muted);
  font-size: 0.85rem;
  font-weight: 650;
}

.ap-add__upload-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 14px;
  border-top: 1px dashed rgba(255, 247, 106, 0.3);
}

.ap-add__upload-card.is-busy {
  opacity: 0.92;
  pointer-events: none;
}

.ap-add__pick {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  min-height: 52px;
  padding: 10px 14px;
  border-radius: 14px;
  border: 1px solid rgba(255, 247, 106, 0.28);
  background: rgba(7, 11, 20, 0.55);
  color: var(--ap-gold);
  font-weight: 700;
  cursor: pointer;
}

.ap-add__pick.has-file {
  color: var(--ap-ink);
  border-color: rgba(14, 165, 233, 0.45);
}

.ap-add__prog {
  height: 6px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.08);
  overflow: hidden;
}

.ap-add__bar {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: linear-gradient(90deg, var(--ap-gold), var(--ap-teal));
  transition: width 0.15s ease;
}

.ap-add__sr {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  padding: 0;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}

/* Mobil: teljes képernyő – safe-area betartása. */
@media (max-width: 1023px) {
  .ap-add {
    width: 100vw;
    height: 100dvh;
    padding-top: calc(18px + env(safe-area-inset-top));
    border-radius: 0;
  }
}

@media (max-width: 520px) {
  .ap-add__tab {
    flex-direction: column;
    gap: 2px;
    font-size: 0.7rem;
  }
  .ap-add-row__actions {
    width: 100%;
    justify-content: flex-end;
  }
}
</style>
