<template>
  <q-page class="sa-page-pad" :style-fn="pageStyle">
    <div class="sa-stack">
      <div class="sa-head">
        <h1>Zenetár</h1>
      </div>

      <div class="sa-tabs" role="tablist" aria-label="Zenetár">
        <button
          type="button"
          role="tab"
          class="sa-tab"
          :class="{ 'is-on': tab === 'library' }"
          :aria-selected="tab === 'library'"
          @click="tab = 'library'"
        >
          Könyvtár
        </button>
        <button
          type="button"
          role="tab"
          class="sa-tab"
          :class="{ 'is-on': tab === 'import' }"
          :aria-selected="tab === 'import'"
          @click="tab = 'import'"
        >
          Import
        </button>
      </div>

      <template v-if="tab === 'library'">
        <q-input
          v-model="catalogQuery"
          dense
          outlined
          dark
          debounce="300"
          placeholder="Keresés: előadó, cím, műfaj…"
          class="sa-search"
          hide-bottom-space
          clearable
          @update:model-value="onCatalogSearch"
        >
          <template #prepend>
            <q-icon name="search" />
          </template>
        </q-input>

        <div class="sa-filters">
          <label class="sa-chip">
            <input v-model="catalogHungarianOnly" type="checkbox" @change="runCatalogSearch" />
            Magyar
          </label>
          <q-select
            v-model="catalogEra"
            dense
            outlined
            dark
            emit-value
            map-options
            options-dense
            class="sa-select"
            label="Korszak"
            :options="eraSelectOptions"
            @update:model-value="runCatalogSearch"
          />
          <q-select
            v-model="catalogGenre"
            dense
            outlined
            dark
            emit-value
            map-options
            options-dense
            class="sa-select"
            label="Műfaj"
            :options="genreSelectOptions"
            @update:model-value="runCatalogSearch"
          />
          <q-select
            v-model="catalogSort"
            dense
            outlined
            dark
            emit-value
            map-options
            options-dense
            class="sa-select"
            label="Rendezés"
            :options="sortOptions"
            @update:model-value="runCatalogSearch"
          />
        </div>

        <p v-if="catalogLoading && !catalogItems.length" class="sa-empty">
          <q-spinner color="amber" size="28px" />
        </p>
        <p v-else-if="loadError" class="sa-empty">
          {{ loadError }}
          <q-btn flat dense color="amber" label="Újra" class="q-mt-sm" @click="runCatalogSearch" />
        </p>
        <p v-else class="sa-muted sa-meta">{{ catalogMeta }}</p>

        <div v-if="catalogItems.length" class="sa-list">
          <article v-for="track in catalogItems" :key="track.Id" class="sa-row sa-row--static">
            <div class="sa-row__text">
              <div class="sa-name">{{ track.Title }}</div>
              <div class="sa-muted">
                {{ track.Artist }} · {{ track.EraLabelHu }} · {{ track.GenreLabelHu }}
                <span v-if="track.PopularityScore != null" class="sa-pill">{{ track.PopularityScore }}</span>
                <span v-if="track.IsHungarian" class="sa-pill sa-pill--hu">HU</span>
              </div>
              <div v-if="track.SourceFileName" class="sa-source" :title="track.SourceFileName">
                {{ catalogSourceHint(track.SourceFileName) }}
              </div>
            </div>
          </article>
        </div>

        <div v-if="canLoadMore" class="sa-more">
          <q-btn
            outline
            color="amber-8"
            text-color="amber-3"
            :loading="catalogLoading"
            label="Több betöltése"
            @click="loadMoreCatalog"
          />
        </div>
      </template>

      <template v-else>
        <p class="sa-muted">
          JSON tömb, soronként egy objektum, vagy <code>{ "Mode", "Rows" }</code>. Példa fájl:
          <code>scripts/dj-catalog-final-enriched.json</code>
        </p>
        <q-select
          v-model="importMode"
          dense
          outlined
          dark
          emit-value
          map-options
          options-dense
          class="sa-select"
          label="Import mód"
          :options="importModeOptions"
        />
        <textarea
          v-model="importJson"
          class="sa-json"
          rows="8"
          placeholder='[{"Artist":"…","Title":"…","Era":"80-as évek","Genre":"Pop"}]'
        />
        <label class="sa-file-pick">
          <input type="file" class="sa-file" accept=".json,application/json" @change="onImportFile" />
          <q-icon name="sym_r_upload_file" size="18px" />
          JSON fájl kiválasztása
        </label>
        <q-btn
          unelevated
          color="amber-8"
          text-color="dark"
          :disable="importBusy || !importJson.trim()"
          :loading="importBusy"
          label="Import indítása"
          class="sa-import-go"
          @click="runImport"
        />
      </template>
    </div>
  </q-page>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { Notify } from 'quasar';
import type { ApCatalogImportRow, ApCatalogTrack } from 'src/modules/afterparty/types';
import {
  adminErrorMessage,
  fetchSysadminApCatalog,
  fetchSysadminApCatalogLookups,
  importSysadminApCatalog,
} from '../api';

const PAGE_SIZE = 50;

const tab = ref<'library' | 'import'>('library');
const lookups = ref<Awaited<ReturnType<typeof fetchSysadminApCatalogLookups>> | null>(null);

const catalogQuery = ref('');
const catalogEra = ref('');
const catalogGenre = ref('');
const catalogHungarianOnly = ref(false);
const catalogSort = ref<'artist' | 'popularity'>('artist');
const catalogItems = ref<ApCatalogTrack[]>([]);
const catalogTotal = ref(0);
const catalogLoading = ref(false);
const loadError = ref('');

const importJson = ref('');
const importMode = ref<'upsert' | 'skip'>('upsert');
const importBusy = ref(false);

const sortOptions = [
  { label: 'Alapértelmezett (előadó)', value: 'artist' },
  { label: 'Népszerűség', value: 'popularity' },
];
const importModeOptions = [
  { label: 'Upsert (frissít / felvesz)', value: 'upsert' },
  { label: 'Skip (meglévő kihagyása)', value: 'skip' },
];

const eraSelectOptions = computed(() => [
  { label: 'Minden korszak', value: '' },
  ...(lookups.value?.Eras ?? []).map((era) => ({ label: era.LabelHu, value: era.Code })),
]);
const genreSelectOptions = computed(() => [
  { label: 'Minden műfaj', value: '' },
  ...(lookups.value?.Genres ?? []).map((genre) => ({ label: genre.LabelHu, value: genre.Code })),
]);

const catalogMeta = computed(() => {
  const shown = catalogItems.value.length;
  const total = catalogTotal.value;
  if (!shown && !catalogLoading.value) return 'Nincs találat.';
  if (total > shown) return `${shown} / ${total} szám megjelenítve.`;
  return `${total} szám.`;
});

const canLoadMore = computed(
  () => catalogItems.value.length > 0 && catalogItems.value.length < catalogTotal.value
);

function pageStyle() {
  return { minHeight: '0' };
}

function catalogSearchParams(skip: number) {
  return {
    q: catalogQuery.value,
    era: catalogEra.value || undefined,
    genre: catalogGenre.value || undefined,
    hungarian: catalogHungarianOnly.value ? true : undefined,
    sort: catalogSort.value === 'popularity' ? ('popularity' as const) : undefined,
    skip,
    take: PAGE_SIZE,
  };
}

function catalogSourceHint(fileName: string, maxLen = 48): string {
  const text = fileName.trim();
  if (text.length <= maxLen) return text;
  return `…${text.slice(-maxLen)}`;
}

function onCatalogSearch() {
  void runCatalogSearch();
}

async function runCatalogSearch() {
  loadError.value = '';
  catalogLoading.value = true;
  try {
    const result = await fetchSysadminApCatalog(catalogSearchParams(0));
    catalogTotal.value = result.total;
    catalogItems.value = result.items;
  } catch (error) {
    catalogItems.value = [];
    catalogTotal.value = 0;
    loadError.value = adminErrorMessage(error, 'A zenetár nem tölthető be.');
  } finally {
    catalogLoading.value = false;
  }
}

async function loadMoreCatalog() {
  if (catalogLoading.value || !canLoadMore.value) return;
  catalogLoading.value = true;
  try {
    const result = await fetchSysadminApCatalog(catalogSearchParams(catalogItems.value.length));
    catalogTotal.value = result.total;
    catalogItems.value = [...catalogItems.value, ...result.items];
  } catch (error) {
    Notify.create({
      message: adminErrorMessage(error, 'További sorok betöltése sikertelen.'),
      color: 'negative',
      position: 'top',
    });
  } finally {
    catalogLoading.value = false;
  }
}

function mapImportRow(rec: Record<string, unknown>): ApCatalogImportRow | null {
  const artist = String(rec.Artist || rec.artist || '').trim();
  const title = String(rec.Title || rec.title || '').trim();
  if (!artist || !title) return null;
  const out: ApCatalogImportRow = { Artist: artist, Title: title };
  if (rec.IsHungarian !== undefined) out.IsHungarian = rec.IsHungarian as ApCatalogImportRow['IsHungarian'];
  const era = String(rec.Era || rec.era || rec.EraCode || '').trim();
  const genre = String(rec.Genre || rec.genre || rec.GenreCode || '').trim();
  if (era) out.Era = era;
  if (genre) out.Genre = genre;
  if (Object.prototype.hasOwnProperty.call(rec, 'Popularity')) {
    out.Popularity = rec.Popularity as ApCatalogImportRow['Popularity'];
  }
  if (Object.prototype.hasOwnProperty.call(rec, 'PopularityScore')) {
    out.PopularityScore = rec.PopularityScore as ApCatalogImportRow['PopularityScore'];
  }
  if (Object.prototype.hasOwnProperty.call(rec, 'FileName')) {
    out.FileName = rec.FileName as ApCatalogImportRow['FileName'];
  }
  if (Object.prototype.hasOwnProperty.call(rec, 'SourceFileName')) {
    out.SourceFileName = rec.SourceFileName as ApCatalogImportRow['SourceFileName'];
  }
  return out;
}

function parseImportPayload(text: string): { mode: 'upsert' | 'skip'; rows: ApCatalogImportRow[] } {
  const raw = text.trim();
  if (!raw) return { mode: importMode.value, rows: [] };
  const data = JSON.parse(raw) as unknown;
  let mode = importMode.value;
  let list: unknown[];
  if (Array.isArray(data)) {
    list = data;
  } else if (data && typeof data === 'object') {
    const rec = data as Record<string, unknown>;
    const nestedRows = rec.Rows ?? rec.rows;
    if (Array.isArray(nestedRows)) {
      list = nestedRows;
      const m = String(rec.Mode ?? rec.mode ?? '').toLowerCase();
      if (m === 'upsert' || m === 'skip') mode = m;
    } else {
      list = [data];
    }
  } else {
    return { mode, rows: [] };
  }
  const rows = list
    .map((row) => (row && typeof row === 'object' ? mapImportRow(row as Record<string, unknown>) : null))
    .filter((row): row is ApCatalogImportRow => row != null);
  return { mode, rows };
}

function onImportFile(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    importJson.value = String(reader.result || '');
  };
  reader.readAsText(file);
  input.value = '';
}

async function runImport() {
  let parsed: { mode: 'upsert' | 'skip'; rows: ApCatalogImportRow[] };
  try {
    parsed = parseImportPayload(importJson.value);
  } catch {
    Notify.create({ message: 'Érvénytelen JSON.', color: 'negative', position: 'top', timeout: 3200 });
    return;
  }
  if (!parsed.rows.length) {
    Notify.create({
      message: 'Nincs importálható sor (Artist + Title kötelező).',
      color: 'warning',
      position: 'top',
    });
    return;
  }
  importBusy.value = true;
  try {
    const result = await importSysadminApCatalog(parsed.rows, parsed.mode);
    Notify.create({
      message: `Import: ${result.imported} új/frissített, ${result.skipped} átugorva.`,
      color: 'positive',
      position: 'top',
      timeout: 4500,
    });
    if (result.errors.length) {
      Notify.create({
        message: `Hibák (${result.errors.length}): ${result.errors.slice(0, 2).join(' · ')}`,
        color: 'warning',
        position: 'top',
        timeout: 6000,
      });
    }
    importJson.value = '';
    tab.value = 'library';
    await runCatalogSearch();
  } catch (error) {
    Notify.create({
      message: adminErrorMessage(error, 'A zenetár import sikertelen.'),
      color: 'negative',
      position: 'top',
    });
  } finally {
    importBusy.value = false;
  }
}

onMounted(() => {
  void (async () => {
    try {
      lookups.value = await fetchSysadminApCatalogLookups();
    } catch (error) {
      Notify.create({
        message: adminErrorMessage(error, 'A korszak/műfaj listák nem tölthetők.'),
        color: 'warning',
        position: 'top',
      });
    }
    await runCatalogSearch();
  })();
});
</script>

<style scoped lang="scss">
.sa-page-pad {
  padding: 12px 16px 28px;
  max-width: 42rem;
  margin: 0 auto;
}
.sa-stack {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.sa-head h1 {
  margin: 0;
  font-size: 24px;
  font-weight: 800;
}
.sa-tabs {
  display: flex;
  gap: 8px;
}
.sa-tab {
  flex: 1;
  min-height: 40px;
  padding: 0 12px;
  border-radius: 14px;
  border: 1px solid rgba(255, 255, 255, 0.08);
  background: rgba(15, 23, 42, 0.55);
  color: #94a3b8;
  font-size: 13px;
  font-weight: 700;
  cursor: pointer;
  &.is-on {
    color: #fde68a;
    border-color: rgba(245, 158, 11, 0.35);
    background: rgba(245, 158, 11, 0.12);
  }
}
.sa-search :deep(.q-field__control) {
  background: rgba(11, 15, 25, 0.7);
}
.sa-filters {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.sa-chip {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  color: #e2e8f0;
  cursor: pointer;
}
.sa-select {
  width: 100%;
}
.sa-muted {
  color: #94a3b8;
  font-size: 13px;
  overflow-wrap: anywhere;
  code {
    font-size: 0.85em;
    color: #cbd5e1;
  }
}
.sa-meta {
  margin: 0;
}
.sa-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.sa-row {
  display: flex;
  gap: 12px;
  align-items: flex-start;
  padding: 12px 14px;
  border-radius: 16px;
  border: 1px solid rgba(255, 255, 255, 0.08);
  background: rgba(15, 23, 42, 0.65);
}
.sa-row__text {
  min-width: 0;
  flex: 1;
}
.sa-name {
  font-weight: 800;
  overflow-wrap: anywhere;
}
.sa-source {
  margin-top: 4px;
  font-size: 11px;
  color: #64748b;
  overflow-wrap: anywhere;
}
.sa-pill {
  display: inline-block;
  margin-left: 6px;
  padding: 1px 6px;
  border-radius: 8px;
  font-size: 10px;
  font-weight: 800;
  background: rgba(245, 158, 11, 0.18);
  color: #fde68a;
}
.sa-pill--hu {
  background: rgba(56, 189, 248, 0.15);
  color: #7dd3fc;
}
.sa-empty {
  padding: 24px;
  color: #94a3b8;
  text-align: center;
}
.sa-more {
  display: flex;
  justify-content: center;
  padding-top: 4px;
}
.sa-json {
  width: 100%;
  min-height: 140px;
  padding: 10px 12px;
  border-radius: 14px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  background: rgba(11, 15, 25, 0.75);
  color: #f8fafc;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 12px;
  line-height: 1.45;
  resize: vertical;
}
.sa-file {
  display: none;
}
.sa-file-pick {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-height: 44px;
  padding: 0 16px;
  border-radius: 14px;
  border: 1px dashed rgba(245, 158, 11, 0.35);
  color: #fde68a;
  font-size: 13px;
  font-weight: 700;
  cursor: pointer;
}
.sa-import-go {
  align-self: flex-start;
}
</style>