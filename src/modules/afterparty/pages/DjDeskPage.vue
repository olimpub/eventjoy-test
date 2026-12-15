<template>
  <div class="ap-scope ap-desk">
    <header class="ap-desk__top">
      <div>
        <p class="ap-kicker">EventJoy · Afterparty</p>
        <h1>DJ pult</h1>
        <p
          class="ap-conn"
          :class="`is-${connection.level}`"
          role="status"
          aria-live="polite"
          :title="connection.title"
        >
          <i class="ap-conn__dot" aria-hidden="true" />
          {{ connection.label }}
        </p>
      </div>
      <div class="ap-desk__status" role="group" aria-label="Szesszió állapota">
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
        <button type="button" class="dk-btn" @click="openFloor">Telefon</button>
        <button type="button" class="dk-btn" @click="openDisplay">Kivetítő</button>
        <button
          type="button"
          class="dk-icon"
          aria-label="Beállítások"
          title="Beállítások"
          :disabled="!store.session"
          @click.stop="openSettings"
        >
          <q-icon name="sym_r_tune" size="22px" />
        </button>
        <button type="button" class="dk-btn" @click="goBack">Vissza</button>
      </div>
    </header>

    <p v-if="store.loading && !store.loaded" class="ap-desk__note">Betöltés…</p>
    <p v-else-if="store.error && !store.session" class="ap-desk__note">{{ store.error }}</p>

    <div v-else class="ap-desk__grid">
      <!-- ============ BAL: KEVERŐPULT (>= 50%) ============ -->
      <section class="ap-desk__mixer" aria-label="Keverőpult">
        <ApMixerConsole
          :deck-state="deckState"
          :now-playing="store.nowPlaying"
          :next-track="nextQueued"
          :crossfade-seconds="store.crossfadeSeconds"
          :spotify-connected="spotifyState.connected"
          :spotify-status="spotifyStatusText"
          :vu-level="vuLevel.master"
          :vu-deck="vuDeck"
          :crossfader="mixState.crossfader"
          :crossfading="mixState.crossfading"
          :active-deck="mixState.activeDeck"
          :gain-a="mixState.trim.a"
          :gain-b="mixState.trim.b"
          :slots="deckSlots"
          :progress="progress"
          :disabled="busy"
          @play="onMixerPlay"
          @pause="onTogglePause"
          @next="onNext"
          @volume="setDeckVolume"
          @crossfader="setCrossfader"
          @seek="onSeek"
          @cue="onCue"
          @deck-play="onDeckButton"
          @retry="onDeckRetry"
          @gain-a="setDeckTrim($event, 'a')"
          @gain-b="setDeckTrim($event, 'b')"
          @spotify-connect="onSpotifyConnect"
          @yt-host="mountDeckHost"
        />
        <template v-if="!AP_HIDE_SPOTIFY_UI">
          <p v-if="spotifyState.premiumHint" class="ap-deck__msg is-blocked" role="note">{{ PREMIUM_NOTE }}</p>
          <p v-else-if="spotifyNeeded && !spotifyState.connected" class="ap-deck__msg is-blocked" role="note">
            A setlistben Spotify szám van – csatlakozz a keverőpulton a lejátszáshoz (Spotify Premium fiók kell).
          </p>
        </template>
        <div class="ap-desk__mixer-extra">
          <button type="button" class="dk-btn" :disabled="busy || !store.nowPlaying" @click="markCurrentPlayed">
            Lejátszva
          </button>
          <span class="ap-muted">A lejátszás csak ezen a gépen szól.</span>
        </div>
      </section>

      <!-- ============ JOBB: TABOK ============ -->
      <section class="ap-desk__side ap-glass">
        <div class="ap-tabs" role="tablist" aria-label="DJ lista">
          <button
            id="ap-tab-setlist"
            type="button"
            role="tab"
            class="ap-tabs__tab"
            :class="{ 'is-on': activeTab === 'setlist' }"
            :aria-selected="activeTab === 'setlist'"
            aria-controls="ap-panel-setlist"
            @click="activeTab = 'setlist'"
          >
            <q-icon name="sym_r_queue_music" size="20px" />
            Setlist
            <span class="ap-tabs__count">{{ rows.length }}</span>
          </button>
          <button
            id="ap-tab-wishes"
            type="button"
            role="tab"
            class="ap-tabs__tab"
            :class="{ 'is-on': activeTab === 'wishes' }"
            :aria-selected="activeTab === 'wishes'"
            aria-controls="ap-panel-wishes"
            @click="activeTab = 'wishes'"
          >
            <q-icon name="sym_r_favorite" size="20px" />
            Kívánságok
            <span class="ap-tabs__count" :class="{ 'is-alert': store.pendingWishes.length }">
              {{ store.pendingWishes.length }}
            </span>
          </button>
        </div>

        <div
          v-if="activeTab === 'setlist'"
          id="ap-panel-setlist"
          class="ap-desk__panel"
          role="tabpanel"
          aria-labelledby="ap-tab-setlist"
        >
          <ApSetlistPanel
            :rows="rows"
            :audio-badges="audioBadges"
            :busy="busy"
            :refreshing="reloading"
            :can-clear="setlistClearable"
            :can-reset="setlistResetable"
            @add="openAddDialog"
            @refresh="manualRefresh"
            @reset="requestResetSetlist"
            @clear="requestClearSetlist"
            @delete="deleteRow"
            @move="moveRow"
            @move-edge="moveRowToEdge"
          />
        </div>

        <div
          v-else
          id="ap-panel-wishes"
          class="ap-desk__panel"
          role="tabpanel"
          aria-labelledby="ap-tab-wishes"
        >
          <ApWishesPanel
            :wishes="store.pendingWishes"
            :availability="wishAvailability"
            :busy="busy"
            @reject="rejectWish"
            @add="addWish"
            @accept="acceptTextWish"
          />
        </div>
      </section>
    </div>

    <ApAddTrackDialog v-model="addOpen" @catalog-added="warmCatalogPlaybackHintIfNeeded" />
    <ApDeskSettings v-model="settingsOpen" :value="settings" :busy="busy" @save="saveSettings" />

    <AppConfirmDialog
      :model-value="clearSetlistConfirm"
      variant="danger"
      icon="sym_r_delete_sweep"
      title="Setlist törlése"
      message="Biztosan törölni szeretnéd a teljes setlistet? Az előzmények is törlődnek. Ez nem visszavonható."
      ok-label="Törlés"
      :busy="busy"
      @update:model-value="(open: boolean) => { if (!open) clearSetlistConfirm = false; }"
      @confirm="confirmClearSetlist"
    />

    <AppConfirmDialog
      :model-value="resetSetlistConfirm"
      variant="warning"
      icon="sym_r_restart_alt"
      title="Setlist visszaállítása alaphelyzetbe?"
      :message="resetSetlistMessage"
      ok-label="Visszaállítás"
      :busy="busy"
      @update:model-value="(open: boolean) => { if (!open) resetSetlistConfirm = false; }"
      @confirm="confirmResetSetlist"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, watch } from 'vue';
import { Notify } from 'quasar';
import { useRoute, useRouter } from 'vue-router';
import { fetchApCatalogPlaybackHint } from 'src/modules/afterparty/apApi';
import { connectToEventLive, eventLiveState } from 'src/services/signalrService';
import { nullableNumericId } from 'src/utils/apiPayload';
import { apPhoneAbsoluteUrl } from 'src/modules/afterparty/apGuest';
import {
  isAwaitingAudio,
  isAwaitingAudioSource,
  itemAudioBadge,
  neighborMovableId,
  playableHttpUrl,
  reorderSkippingLocked,
  reorderToEdge,
  type ApAudioBadge,
} from 'src/modules/afterparty/apState';
import { decodeDisplayText } from 'src/utils/appVersions';
import AppConfirmDialog from 'src/components/ui/AppConfirmDialog.vue';
import ApAddTrackDialog from 'src/modules/afterparty/components/ApAddTrackDialog.vue';
import ApDeskSettings from 'src/modules/afterparty/components/ApDeskSettings.vue';
import ApMixerConsole from 'src/modules/afterparty/components/ApMixerConsole.vue';
import ApSetlistPanel from 'src/modules/afterparty/components/ApSetlistPanel.vue';
import ApWishesPanel from 'src/modules/afterparty/components/ApWishesPanel.vue';
import {
  DECK_IDS,
  clearBlobCache,
  deckSlots,
  deckState,
  getDeckProgress,
  getDeckVuLevels,
  isBlobCached,
  mixState,
  mountDeckHost,
  playDeckItem,
  prefetchLocalBlobUrls,
  prefetchSetlistQueue,
  primeDeck,
  retryDeckItem,
  seekDeck,
  setCrossfader,
  setDeckCrossfadeSeconds,
  setDeckNextProvider,
  setDeckTrim,
  setDeckVolume,
  stopDeck,
  toggleDeckPause,
  type DeckId,
} from 'src/modules/afterparty/apDeck';
import {
  PREMIUM_NOTE,
  activateSpotifyElement,
  loadSpotifyConfig,
  spotifyState,
  startSpotifyConnect,
  syncSpotifyConnection,
  teardownSpotifyPlayer,
} from 'src/modules/afterparty/apSpotify';
import { AP_HIDE_SPOTIFY_UI } from 'src/modules/afterparty/apFlags';
import { useApResync } from 'src/modules/afterparty/useApResync';
import {
  useApWishAvailability,
  wishArtistTitle,
  type ApWishAvailability,
  type ApWishSourceOption,
} from 'src/modules/afterparty/apWishAvailability';
import {
  AP_STATUS_LABEL,
  type ApDeskSettingsValue,
  type ApSessionStatus,
  type ApSetlistItem,
  type ApWish,
} from 'src/modules/afterparty/types';
import { useAfterpartyStore } from 'src/stores/afterparty';
import 'src/modules/afterparty/theme.css';

const route = useRoute();
const router = useRouter();
const store = useAfterpartyStore();
const eventId = computed(() => nullableNumericId(route.params.id));
const busy = ref(false);

/* ---------- kapcsolatjelző: böngésző online + SignalR + utolsó sikeres szinkron ---------- */
const lastSyncAt = ref(0);
const clockMs = ref(Date.now());
const browserOnline = ref(typeof navigator === 'undefined' ? true : navigator.onLine);
let clockTimer = 0;

function markSynced() {
  lastSyncAt.value = Date.now();
}

function formatAge(seconds: number): string {
  if (seconds < 5) return 'most';
  if (seconds < 60) return `${seconds} mp-e`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)} perce`;
  return `${Math.floor(seconds / 3600)} órája`;
}

const connection = computed(() => {
  const age = lastSyncAt.value ? Math.max(0, Math.floor((clockMs.value - lastSyncAt.value) / 1000)) : null;
  const fresh = age == null ? 'még nem frissült' : `frissítve ${formatAge(age)}`;
  if (!browserOnline.value) {
    return {
      level: 'bad',
      label: `Offline · ${fresh}`,
      title: 'Nincs internetkapcsolat. A szóló zene tovább megy, az új adatok a kapcsolat visszatértekor frissülnek.',
    };
  }
  const live = eventLiveState.value;
  if (live === 'offline') {
    return {
      level: 'warn',
      label: `Nincs élő kapcsolat · ${fresh}`,
      title: 'A SignalR kapcsolat megszakadt; a kliens automatikusan újracsatlakozik. A pult közben időnként frissít.',
    };
  }
  if (live === 'reconnecting') {
    return {
      level: 'warn',
      label: `Újracsatlakozás… · ${fresh}`,
      title: 'A SignalR kapcsolat épül / újraépül.',
    };
  }
  return { level: 'ok', label: `Online · ${fresh}`, title: 'Böngésző online, élő SignalR kapcsolat.' };
});

function onBrowserOnline() {
  browserOnline.value = true;
  // Kapcsolat visszatért: csendes frissítés + a következő számok előtöltésének újrapróbája (nincs deck-érintés).
  if (!busy.value) void silentReload({ quiet: true });
  void prefetchSetlistQueue(store.setlist);
}

function onBrowserOffline() {
  browserOnline.value = false;
}

const followDeck = ref(false);
const activeTab = ref<'setlist' | 'wishes'>('setlist');
const addOpen = ref(false);
const settingsOpen = ref(false);

/*
 * Keverőpult állapot: a crossfader / trim / A-B deck állapot az apDeck-ből jön (`mixState`, `deckSlots`),
 * a lapon csak a képkockánként frissített VU és a deckenkénti haladás él.
 */
const vuLevel = reactive({ master: 0, a: 0, b: 0 });
const vuDeck = computed(() => ({ a: vuLevel.a, b: vuLevel.b }));
const progress = reactive<Record<DeckId, { positionSec: number; durationSec: number; canSeek: boolean }>>({
  a: { positionSec: 0, durationSec: 0, canSeek: false },
  b: { positionSec: 0, durationSec: 0, canSeek: false },
});
/** Ha a DJ egy konkrét deck gombját nyomta: a következő indítás erre a deckre megy. */
let deckOverride: DeckId | null = null;
let rafId = 0;

const statuses: ApSessionStatus[] = ['Draft', 'Active', 'Paused', 'Ended'];
const settings = reactive<ApDeskSettingsValue>({
  AllowReactions: true,
  AllowWishes: true,
  AllowWishVotes: true,
  MaxWishesPerUser: 3,
  CrossfadeSeconds: 6,
});

const rows = computed(() => store.setlist.slice().sort((a, b) => a.SortOrder - b.SortOrder));
const setlistClearable = computed(
  () => !!(store.nowPlaying || store.setlist.length || store.recentlyPlayed.length)
);
const setlistResetable = computed(
  () => !!(store.nowPlaying || store.setlist.length || store.recentlyPlayed.length)
);
const clearSetlistConfirm = ref(false);
const resetSetlistConfirm = ref(false);

const resetSetlistMessage = computed(() => {
  const chunks = [
    'Minden szám újra várakozó lesz (a lejátszott és kihagyott jelölések törlődnek), a zárolások és a Hold megszűnnek, és az eredeti (hozzáadási) sorrend áll vissza. Ez nem vonható vissza.',
  ];
  const allItems = [
    ...(store.nowPlaying ? [store.nowPlaying] : []),
    ...store.setlist,
    ...store.recentlyPlayed,
  ];
  const doneCount = allItems.filter((item) => item.Status === 'Played' || item.Status === 'Skipped').length;
  if (doneCount > 0) chunks.push(`${doneCount} szám lejátszva/kihagyva.`);
  if (store.nowPlaying || allItems.some((item) => item.Status === 'Playing')) {
    chunks.push('A most szóló szám leáll.');
  }
  return chunks.join(' ');
});
const nextQueued = computed(() => rows.value.find((item) => item.Status === 'Queued') ?? null);
const spotifyNeeded = computed(() =>
  rows.value.some(
    (item) =>
      (item.Status === 'Queued' || item.Status === 'Playing') &&
      Boolean(item.SpotifyTrackId) &&
      !playableHttpUrl(item.LocalFilePath)
  )
);
const spotifyStatusText = computed(() => {
  if (spotifyState.connecting) return 'Átirányítás a Spotify-hoz…';
  if (spotifyState.error) return spotifyState.error;
  if (spotifyState.connected && spotifyState.ready) return spotifyState.status;
  if (spotifyState.connected) return 'Csatlakoztatva – a lejátszó az első Spotify számnál indul';
  if (spotifyState.configLoaded && !spotifyState.configured) return 'A Spotify nincs beállítva ennél az eseménynél';
  return 'Nincs csatlakoztatva – Spotify Premium fiókkal csatlakozz';
});

/* Kívánság → elérhető források (Local / Spotify / YT) a TrackId + katalógus alapján. */
const pendingWishes = computed(() => store.pendingWishes);
const {
  availability: wishAvailability,
  refresh: refreshWishAvailability,
  dispose: disposeWishAvailability,
} = useApWishAvailability(pendingWishes, () => ({
  eventId: eventId.value,
  setlist: [...(store.nowPlaying ? [store.nowPlaying] : []), ...store.setlist, ...store.recentlyPlayed],
  catalog: store.catalog,
  poolItems: store.poolItems,
}));

/** A kívánság-feloldáshoz szükséges katalógus/pool betöltése (a hozzáadó dialógus külön keres). */
async function loadLibraryBasics() {
  try {
    await store.ensureCatalogLookups();
    await store.searchCatalog({ q: '' });
    await store.loadPool();
  } catch {
    /* toast az apApi-ból */
  }
  refreshWishAvailability();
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
    // Másik deck szól → a motor átúsztat (crossfade); egy előzőleg CUE-zott tétel a betöltött decken indul.
    void playDeckItem(store.enrichSetlistItemForPlay(store.nowPlaying), store.crossfadeSeconds, onTrackEnded, {
      deck: deckOverride ?? undefined,
      mode: 'crossfade',
    });
  }
);

watch(() => store.crossfadeSeconds, (seconds) => setDeckCrossfadeSeconds(seconds), { immediate: true });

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

function statusLabel(status: ApSessionStatus) {
  return AP_STATUS_LABEL[status];
}

function goBack() {
  const id = eventId.value;
  if (id == null) return;
  void router.push({ name: 'event_manage', params: { id } });
}

function openFloor() {
  const id = eventId.value;
  if (id == null) return;
  // Nyilvános telefonos oldal új fülön (a DJ pult nyitva marad; a vendég mód külön tokennel fut).
  window.open(apPhoneAbsoluteUrl(router, id), '_blank', 'noopener');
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
    markSynced();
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
  void store
    .load(id, { silent: true })
    .then(markSynced)
    .catch(() => undefined);
});

// SignalR-ből érkező állapotléptetés (StateVersion) is friss adatnak számít a kapcsolatjelzőn.
watch(() => store.stateVersion, markSynced);

/*
 * Csendes háttérfrissítés a letöltésre váró (YouTube) számok miatt.
 * A lokális audio worker közvetlenül a DB-be írja a LocalFilePath-ot (SourceType -> Local), SignalR és
 * StateVersion-lépés nélkül – ezt csak újratöltéssel látjuk. A DJ pult nem frissíthet oldalt (onnan szól a zene),
 * ezért `store.load(..., { silent: true })` fut:
 *  - a szóló / szünetelő decket NEM érinti: a deck csak `playDeckItem`-re (explicit lejátszás / `nowPlaying.Id`
 *    váltás) épül újra, a csendes betöltés csak a store-t cseréli; az `Id` változatlan, így a watch nem lő.
 *    Egyetlen kivétel az `autoRetryDecks` (lásd lent): csak `blocked` / `error` decket készít újra, amikor a
 *    tétel hangja elkészült;
 *  - a store elavult (alacsonyabb StateVersion-ű) snapshotot nem ír vissza (`store.load` védelem);
 *  - a signature-watch csak a prefetchet futtatja (MP3 cache / YT cue).
 * Poll: 8 mp, csak látható fülnél és ha nincs `busy` (a letöltésre váró szám miatt, vagy ha a most szóló tétel hangja hiányzik).
 */
const AWAITING_POLL_MS = 8_000;
const reloading = ref(false);
let awaitingTimer: number | undefined;

async function silentReload(options?: { quiet?: boolean }): Promise<boolean> {
  const id = eventId.value;
  if (id == null || reloading.value || store.loading) return false;
  reloading.value = true;
  markFresh();
  try {
    await store.load(id, { silent: true, quiet: options?.quiet });
    markSynced();
    return true;
  } catch {
    return false;
  } finally {
    reloading.value = false;
  }
}

/** Kézi „Frissítés” gomb a setlist fejlécében – soha nem tölti újra az oldalt. */
async function manualRefresh() {
  await silentReload();
}

const awaitingAudioCount = computed(() => rows.value.filter(isAwaitingAudio).length);
/** Poll kell: van letöltésre váró (Queued/Held) szám, vagy a most szóló tétel hangja még hiányzik. */
const needsAudioPoll = computed(
  () => awaitingAudioCount.value > 0 || (store.nowPlaying != null && isAwaitingAudioSource(store.nowPlaying))
);

function pollAwaiting() {
  if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
  if (busy.value) return;
  void silentReload({ quiet: true });
}

function onDeskVisible() {
  if (document.visibilityState === 'visible' && awaitingTimer != null) pollAwaiting();
}

// Csak addig fut, amíg van letöltésre váró szám (vagy hiányzó hangú most szóló tétel); utána leáll.
watch(
  () => needsAudioPoll.value,
  (active) => {
    if (active && awaitingTimer == null) {
      awaitingTimer = window.setInterval(pollAwaiting, AWAITING_POLL_MS);
    } else if (!active && awaitingTimer != null) {
      window.clearInterval(awaitingTimer);
      awaitingTimer = undefined;
    }
  },
  { immediate: true }
);

/* Toast, amikor egy letöltésre váró szám lejátszhatóvá válik. */
const awaitingLabels = new Map<number, string>();

function awaitingLabel(item: ApSetlistItem): string {
  const artist = decodeDisplayText(item.Artist || '').trim();
  const title = decodeDisplayText(item.Title || '').trim() || 'Névtelen szám';
  return artist ? `${artist} – ${title}` : title;
}

function syncAwaitingToasts() {
  const items = [...(store.nowPlaying ? [store.nowPlaying] : []), ...store.setlist];
  const byId = new Map(items.map((item) => [item.Id, item] as const));
  for (const [id, label] of [...awaitingLabels]) {
    const item = byId.get(id);
    if (!item) {
      awaitingLabels.delete(id);
    } else if (playableHttpUrl(item.LocalFilePath) && (item.Status === 'Queued' || item.Status === 'Held')) {
      awaitingLabels.delete(id);
      Notify.create({
        message: `${label} hangja elkészült, lejátszható.`,
        icon: 'sym_r_check_circle',
        color: 'dark',
        textColor: 'green-4',
        position: 'top',
        timeout: 3600,
      });
    } else if (!isAwaitingAudio(item)) {
      awaitingLabels.delete(id);
    }
  }
  for (const item of items) {
    if (isAwaitingAudio(item)) awaitingLabels.set(item.Id, awaitingLabel(item));
  }
}

watch(() => store.setlist, syncAwaitingToasts, { immediate: true });

/* ---------- hangállapot-jelvények a setlist soraihoz ---------- */
const audioBadges = computed(() => {
  const map: Record<number, ApAudioBadge | null> = {};
  for (const item of rows.value) {
    const slots = DECK_IDS.map((id) => deckSlots[id]).filter((slot) => slot.itemId === item.Id && slot.phase !== 'idle');
    const deck = slots.find((slot) => slot.phase === 'error') ?? slots[0] ?? null;
    map[item.Id] = itemAudioBadge(item, deck, isBlobCached(playableHttpUrl(item.LocalFilePath)));
  }
  return map;
});

/** A decken lévő tétel (most szóló vagy a setlistben). */
function findSetlistItem(itemId: number | null): ApSetlistItem | null {
  if (itemId == null) return null;
  if (store.nowPlaying?.Id === itemId) return store.nowPlaying;
  return rows.value.find((item) => item.Id === itemId) ?? null;
}

/*
 * Automatikus újrapróba, ha a hang elkészül: egy `blocked` / `error` deck olyan tételre, amelynek most már van
 * lejátszható http(s) hangja, és a deck még nem ezzel az URL-lel próbálkozott (`slot.sourceUrl !== url`; így egy
 * már hibázott URL-t nem ismételgetünk végtelenül).
 *  - a most szóló (`nowPlaying`) tétel: aktív session + a DJ már indított lejátszást ezen a gépen (`followDeck`) esetén
 *    a deck indul is; egyébként csak cue,
 *  - várakozó / hold tétel: csak cue,
 *  - szóló / szünetelő másik deck hangját soha nem szakítja meg (a retryDeckItem ilyenkor csak cue-zik),
 *  - dupla indítás ellen: deckenként egy futó újrapróba + a retryDeckItem `launching` / állapot-ellenőrzése.
 */
const autoRetryBusy = new Set<DeckId>();

async function autoRetryDeck(id: DeckId) {
  const slot = deckSlots[id];
  if ((slot.phase !== 'blocked' && slot.phase !== 'error') || slot.itemId == null) return;
  const item = findSetlistItem(slot.itemId);
  if (!item || (item.Status !== 'Playing' && item.Status !== 'Queued' && item.Status !== 'Held')) return;
  const enriched = store.enrichSetlistItemForPlay(item);
  const url = playableHttpUrl(enriched.LocalFilePath);
  if (!url || slot.sourceUrl === url) return;
  const start = store.nowPlaying?.Id === item.Id && store.status === 'Active' && followDeck.value;
  autoRetryBusy.add(id);
  try {
    await retryDeckItem(id, enriched, store.crossfadeSeconds, onTrackEnded, { start, manual: false });
  } catch (error) {
    console.warn('[Afterparty deck] automatikus újrapróba hiba', error);
  } finally {
    autoRetryBusy.delete(id);
  }
}

function autoRetryDecks() {
  if (busy.value) return;
  for (const id of DECK_IDS) {
    if (!autoRetryBusy.has(id)) void autoRetryDeck(id);
  }
}

watch(
  () =>
    [
      DECK_IDS.map((id) => `${deckSlots[id].phase}:${deckSlots[id].itemId}:${deckSlots[id].sourceUrl ?? ''}`).join('|'),
      rows.value.map((item) => `${item.Id}:${item.Status}:${item.LocalFilePath ?? ''}`).join('|'),
      store.nowPlaying?.Id ?? '',
      store.status ?? '',
      followDeck.value,
      busy.value,
    ].join('#'),
  autoRetryDecks
);

/** Kézi „Újra” a keverőpulton: a deck ugyanarra a tételre újra előkészül (cue / a most szóló tételnél indítás). */
const lastManualRetryAt: Record<DeckId, number> = { a: 0, b: 0 };

async function onDeckRetry(id: DeckId) {
  // Dupla koppintás ellen (nem a teljes betöltés idejére zár: az elakadt újrapróba újra megnyomható).
  const now = Date.now();
  if (now - lastManualRetryAt[id] < 1500) return;
  lastManualRetryAt[id] = now;
  primeDeck();
  const slot = deckSlots[id];
  const item = findSetlistItem(slot.itemId);
  if (!item || item.Status === 'Played' || item.Status === 'Skipped') {
    Notify.create({
      message: 'Ez a tétel már nem várakozik – a deck nem készíthető újra.',
      color: 'dark',
      textColor: 'amber-4',
      position: 'top',
      timeout: 2400,
    });
    return;
  }
  const isNow = store.nowPlaying?.Id === item.Id;
  if (isNow) followDeck.value = true;
  try {
    await retryDeckItem(id, store.enrichSetlistItemForPlay(item), store.crossfadeSeconds, onTrackEnded, {
      start: isNow,
      manual: true,
    });
  } catch (error) {
    console.warn('[Afterparty deck] kézi újrapróba hiba', error);
  }
}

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
  // A `busy` zár csak a szerveres lépésre (SetPlaying) vonatkozik. A deck betöltése (letöltés, akár több mp / újrapróba)
  // nem tarthatja lezárva a pultot – különben a „Betöltés… / Újra” gomb elakadt betöltésnél sem lenne elérhető.
  const target: { item: ApSetlistItem | null } = { item: null };
  await guard(async () => {
    if (item.Status !== 'Playing') {
      await store.change('Ap.SetPlaying', { SetlistItemId: item.Id });
    }
    target.item = store.nowPlaying?.Id === item.Id ? store.nowPlaying : item;
  });
  if (!target.item) return;
  await playDeckItem(store.enrichSetlistItemForPlay(target.item), store.crossfadeSeconds, onTrackEnded, {
    deck: deckOverride ?? undefined,
    mode: 'crossfade',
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

function onMixerPlay() {
  primeDeck();
  if (!AP_HIDE_SPOTIFY_UI) activateSpotifyElement();
  const phases = DECK_IDS.map((id) => deckSlots[id].phase);
  if (phases.includes('paused') && !phases.includes('playing')) {
    toggleDeckPause();
    return;
  }
  onDeckPlay();
}

function onSeek(seconds: number, id: DeckId) {
  if (seekDeck(seconds, id)) progress[id].positionSec = seconds;
}

function toastNoTrack() {
  Notify.create({ message: 'Nincs várakozó szám a setlistben.', color: 'dark', textColor: 'amber-4', position: 'top', timeout: 2200 });
}

/** A decken (betöltés alatt / cue-zva / szól / szünetel) lévő tételek azonosítói. */
function loadedItemIds(): Set<number> {
  const ids = new Set<number>();
  for (const id of DECK_IDS) {
    const slot = deckSlots[id];
    if (slot.itemId != null && slot.phase !== 'idle' && slot.phase !== 'blocked' && slot.phase !== 'error') {
      ids.add(slot.itemId);
    }
  }
  return ids;
}

/** A következő betölthető tétel: a (még nem betöltött) now-playing, majd a várakozók sorrendben. */
function nextLoadableItem(): ApSetlistItem | null {
  const loaded = loadedItemIds();
  const candidates = [store.nowPlaying, ...rows.value.filter((item) => item.Status === 'Queued')];
  return candidates.find((item): item is ApSetlistItem => item != null && !loaded.has(item.Id)) ?? null;
}

/**
 * CUE: a következő szám betöltése a (szabad) deckre, hang nélkül. A deck PLAY gombja vagy a setlist
 * lépése (Következő / auto-advance) a betöltött decken, átúszással indítja.
 */
async function onCue(id: DeckId) {
  primeDeck();
  const phase = deckSlots[id].phase;
  if (phase === 'playing' || phase === 'paused' || phase === 'loading') {
    Notify.create({
      message: `A Deck ${id.toUpperCase()} éppen szól – CUE a szabad decken lehetséges.`,
      color: 'dark',
      textColor: 'amber-4',
      position: 'top',
      timeout: 2200,
    });
    return;
  }
  const item = nextLoadableItem();
  if (!item) {
    toastNoTrack();
    return;
  }
  await playDeckItem(store.enrichSetlistItemForPlay(item), store.crossfadeSeconds, onTrackEnded, {
    deck: id,
    mode: 'cue',
  });
}

/**
 * Deck PLAY gomb. Szóló/szünetelő deck: szünet/folytatás. Cue-zott vagy üres deck: a tétel arra a deckre
 * indul – ha a másik deck szól, a motor a session crossfade idő alatt átúsztat (a fader nem ugrik).
 */
async function onDeckButton(id: DeckId) {
  primeDeck();
  if (!AP_HIDE_SPOTIFY_UI) activateSpotifyElement();
  const slot = deckSlots[id];
  if (slot.phase === 'playing' || slot.phase === 'paused') {
    toggleDeckPause(id);
    return;
  }
  if (slot.phase === 'loading') return;
  const cuedId = slot.phase === 'cued' ? slot.itemId : null;
  const cued =
    cuedId == null
      ? null
      : (rows.value.find((item) => item.Id === cuedId) ??
        (store.nowPlaying?.Id === cuedId ? store.nowPlaying : null));
  const item = cued ?? nextLoadableItem();
  if (!item) {
    toastNoTrack();
    return;
  }
  deckOverride = id;
  try {
    await playRow(item);
  } finally {
    deckOverride = null;
  }
}

/** Egy képkockánként: VU szintek + deckenkénti lejátszási pozíció az apDeck-ből. */
function frameTick() {
  const vu = getDeckVuLevels();
  vuLevel.master = vu.master;
  vuLevel.a = vu.a;
  vuLevel.b = vu.b;
  for (const id of DECK_IDS) {
    const p = getDeckProgress(id);
    const target = progress[id];
    if (Math.abs(p.positionSec - target.positionSec) >= 0.05) target.positionSec = p.positionSec;
    if (p.durationSec !== target.durationSec) target.durationSec = p.durationSec;
    if (p.canSeek !== target.canSeek) target.canSeek = p.canSeek;
  }
  rafId = requestAnimationFrame(frameTick);
}

async function onSpotifyConnect() {
  primeDeck();
  const id = eventId.value;
  if (id == null) return;
  if (!spotifyState.configLoaded) await loadSpotifyConfig(id);
  if (!spotifyState.configured) {
    Notify.create({
      message: spotifyState.error || 'A Spotify nincs beállítva ennél az eseménynél.',
      color: 'negative',
      position: 'top',
      timeout: 3200,
    });
    return;
  }
  try {
    await startSpotifyConnect(id, route.fullPath);
  } catch (error) {
    Notify.create({
      message: error instanceof Error ? error.message : 'A Spotify csatlakozás nem indítható.',
      color: 'negative',
      position: 'top',
      timeout: 3200,
    });
  }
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

async function setStatus(status: ApSessionStatus) {
  await guard(async () => {
    await store.change('Ap.SetStatus', { Status: status });
    if (status !== 'Active') followDeck.value = false;
  });
}

/** Fel/Le gomb: a szomszédos mozgatható sorral cserél (zárolt sorok a helyükön maradnak). */
async function moveRow(item: ApSetlistItem, direction: -1 | 1) {
  const neighbor = neighborMovableId(rows.value, item.Id, direction);
  if (neighbor == null) return;
  const ordered = reorderSkippingLocked(rows.value, item.Id, neighbor);
  if (!ordered) return;
  await guard(async () => {
    await store.change('Ap.ReorderSetlist', { OrderedItemIds: ordered });
  });
}

/** Dupla nyíl: a sort a mozgatható sorok elejére / végére viszi (zárolt fix). */
async function moveRowToEdge(item: ApSetlistItem, edge: 'start' | 'end') {
  const ordered = reorderToEdge(rows.value, item.Id, edge);
  if (!ordered) return;
  await guard(async () => {
    await store.change('Ap.ReorderSetlist', { OrderedItemIds: ordered });
  });
}

async function deleteRow(item: ApSetlistItem) {
  await guard(async () => {
    await store.change('Ap.DeleteSetlistItem', { SetlistItemId: item.Id });
  });
}

function requestClearSetlist() {
  if (!setlistClearable.value || busy.value || reloading.value) return;
  clearSetlistConfirm.value = true;
}

async function confirmClearSetlist() {
  clearSetlistConfirm.value = false;
  followDeck.value = false;
  stopDeck();
  await guard(async () => {
    await store.clearSetlist();
    Notify.create({
      message: 'Setlist és előzmények törölve.',
      color: 'dark',
      textColor: 'green-4',
      position: 'top',
      timeout: 2200,
    });
  });
}

function requestResetSetlist() {
  if (!setlistResetable.value || busy.value || reloading.value) return;
  resetSetlistConfirm.value = true;
}

async function confirmResetSetlist() {
  resetSetlistConfirm.value = false;
  followDeck.value = false;
  stopDeck();
  await guard(async () => {
    await store.change('Ap.ResetSetlist', {});
    Notify.create({
      message: 'Setlist visszaállítva.',
      color: 'dark',
      textColor: 'green-4',
      position: 'top',
      timeout: 2200,
    });
  });
}

/** Egyetlen lépés: elfogadás + setlistre a DJ által választott forrással (nincs külön Accept és Add). */
async function addWish(wish: ApWish, option: ApWishSourceOption, availability: ApWishAvailability) {
  const fallback = wishArtistTitle(wish);
  const title = (availability.title || fallback.title || wish.RawQuery || 'Kívánság').trim();
  const artist = (availability.artist || fallback.artist).trim();
  await guard(async () => {
    await store.acceptWishWithSource(
      wish,
      {
        source: option.source,
        trackId: option.trackId,
        localFilePath: option.localFilePath,
        spotifyTrackId: option.spotifyTrackId,
        youTubeVideoId: option.youTubeVideoId,
      },
      { title, artist }
    );
    if (option.catalogTrackId != null) await warmCatalogPlaybackHintIfNeeded(option.catalogTrackId);
  });
}

/**
 * Szöveges kívánság (Deezer / kézi / katalógus) elfogadása: Ap.AcceptWish { AutoResolve: true }.
 * A szerver először a katalógusban keres (letöltött hang → Local), különben várakozó számot hoz létre
 * AudioSearchQuery-vel, amit a helyi audio worker tölt le.
 */
async function acceptTextWish(wish: ApWish) {
  await guard(async () => {
    const { outcome } = await store.acceptWishAuto(wish);
    Notify.create({
      message:
        outcome === 'catalog'
          ? 'Katalógusból a setlistre került.'
          : 'A setlistre került, a hang letöltésre vár (a helyi worker tölti le).',
      color: 'dark',
      textColor: 'green-4',
      position: 'top',
      timeout: 3600,
      classes: 'border border-emerald-500/30 rounded-xl q-px-lg q-py-md font-bold text-[13px] mt-4',
    });
  });
}

async function rejectWish(wish: ApWish) {
  await guard(async () => {
    await store.change('Ap.RejectWish', { WishId: wish.Id });
  });
}

function openSettings() {
  void nextTick(() => {
    settingsOpen.value = true;
  });
}

function openAddDialog() {
  void nextTick(() => {
    addOpen.value = true;
  });
}

async function saveSettings(value: ApDeskSettingsValue) {
  await guard(async () => {
    await store.change('Ap.UpdateSettings', {
      AllowReactions: value.AllowReactions,
      AllowWishes: value.AllowWishes,
      AllowWishVotes: value.AllowWishVotes,
      MaxWishesPerUser: value.MaxWishesPerUser,
      CrossfadeSeconds: value.CrossfadeSeconds,
    });
    settingsOpen.value = false;
  });
}

onMounted(() => {
  const id = eventId.value;
  if (!AP_HIDE_SPOTIFY_UI) {
    syncSpotifyConnection();
    if (id != null) void loadSpotifyConfig(id);
  }
  // Korai auto-crossfade: csak aktív session és van következő várakozó szám esetén indul a vég előtt.
  setDeckNextProvider(() => store.status === 'Active' && nextQueued.value != null);
  rafId = requestAnimationFrame(frameTick);
  document.addEventListener('visibilitychange', onDeskVisible);
  browserOnline.value = navigator.onLine;
  window.addEventListener('online', onBrowserOnline);
  window.addEventListener('offline', onBrowserOffline);
  clockTimer = window.setInterval(() => {
    clockMs.value = Date.now();
  }, 1000);
  void boot();
});

onUnmounted(() => {
  cancelAnimationFrame(rafId);
  document.removeEventListener('visibilitychange', onDeskVisible);
  window.removeEventListener('online', onBrowserOnline);
  window.removeEventListener('offline', onBrowserOffline);
  if (clockTimer) window.clearInterval(clockTimer);
  clockTimer = 0;
  clearBlobCache();
  if (awaitingTimer != null) {
    window.clearInterval(awaitingTimer);
    awaitingTimer = undefined;
  }
  disposeWishAvailability();
  setDeckNextProvider(null);
  stopDeck();
  if (!AP_HIDE_SPOTIFY_UI) teardownSpotifyPlayer();
});
</script>

<style scoped>
.ap-desk {
  box-sizing: border-box;
  min-height: 100dvh;
  padding: calc(14px + env(safe-area-inset-top)) calc(16px + env(safe-area-inset-right))
    calc(20px + env(safe-area-inset-bottom)) calc(16px + env(safe-area-inset-left));
}

.ap-desk h1 {
  margin: 0;
  font-size: 1.6rem;
  letter-spacing: -0.04em;
}

.ap-desk__top {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px 16px;
  margin-bottom: 14px;
}

/* Kapcsolatjelző: zöld = online + élő kapcsolat, sárga = SignalR megszakadt / újracsatlakozik, piros = offline. */
.ap-conn {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  margin: 4px 0 0;
  padding: 3px 10px;
  border-radius: 999px;
  border: 1px solid transparent;
  font-size: 0.76rem;
  font-weight: 750;
  font-variant-numeric: tabular-nums;
}

.ap-conn__dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: currentColor;
}

.ap-conn.is-ok {
  color: #86efac;
  border-color: rgba(74, 222, 128, 0.4);
  background: rgba(22, 101, 52, 0.28);
}

.ap-conn.is-warn {
  color: #fde68a;
  border-color: rgba(251, 191, 36, 0.6);
  background: rgba(146, 64, 14, 0.42);
}

.ap-conn.is-bad {
  color: #fecdd3;
  border-color: rgba(251, 113, 133, 0.7);
  background: rgba(159, 18, 57, 0.5);
}

.ap-conn.is-warn .ap-conn__dot,
.ap-conn.is-bad .ap-conn__dot {
  animation: ap-conn-blink 1.2s ease-in-out infinite;
}

@keyframes ap-conn-blink {
  50% {
    opacity: 0.3;
  }
}

@media (prefers-reduced-motion: reduce) {
  .ap-conn.is-warn .ap-conn__dot,
  .ap-conn.is-bad .ap-conn__dot {
    animation: none;
  }
}

.ap-desk__status,
.ap-desk__links {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.ap-desk__status {
  padding: 4px;
  border-radius: 14px;
  border: 1px solid var(--ap-line);
  background: rgba(7, 11, 20, 0.6);
}

.ap-desk__status button {
  padding: 0 14px;
  border: 0;
  border-radius: 10px;
  background: transparent;
  color: var(--ap-muted);
  font-size: 0.82rem;
  font-weight: 700;
  cursor: pointer;
  transition: background 0.15s ease, color 0.15s ease;
}

.ap-desk__status button.is-on {
  background: linear-gradient(90deg, rgba(14, 165, 233, 0.9), rgba(20, 184, 166, 0.9));
  color: white;
  font-weight: 800;
  box-shadow: 0 4px 16px rgba(14, 165, 233, 0.3);
}

.ap-desk__status button:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.ap-desk__note {
  padding: 24px;
}

.ap-muted {
  color: var(--ap-muted);
}

/* ---------- elrendezés: mobil álló = keverő felül, tabok alatta ---------- */
.ap-desk__grid {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.ap-desk__mixer {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
}

.ap-desk__mixer > .ap-deck__msg {
  box-sizing: border-box;
  width: 100%;
  max-width: 560px;
  margin: 0 auto;
}

.ap-desk__mixer-extra {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  width: 100%;
  max-width: 560px;
  margin: 0 auto;
}

.ap-desk__mixer-extra .ap-muted {
  font-size: 0.78rem;
}

.ap-desk__side {
  display: flex;
  flex-direction: column;
  min-width: 0;
  padding: 12px;
  border-radius: 24px;
}

.ap-desk__panel {
  padding: 14px 2px 4px;
}

.ap-deck__msg {
  margin: 0;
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

/* ---------- tabok ---------- */
.ap-tabs {
  position: sticky;
  top: 0;
  z-index: 2;
  display: flex;
  gap: 4px;
  padding: 4px;
  border-radius: 16px;
  border: 1px solid var(--ap-line);
  background: rgba(7, 11, 20, 0.85);
  backdrop-filter: blur(10px);
  -webkit-backdrop-filter: blur(10px);
}

.ap-tabs__tab {
  display: inline-flex;
  flex: 1;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-height: 46px;
  border: 0;
  border-radius: 12px;
  background: transparent;
  color: var(--ap-muted);
  font-size: 0.9rem;
  font-weight: 750;
  cursor: pointer;
  transition: background 0.15s ease, color 0.15s ease, box-shadow 0.15s ease;
}

.ap-tabs__tab:hover {
  color: var(--ap-ink);
}

.ap-tabs__tab:focus-visible {
  outline: 2px solid var(--ap-gold-soft);
  outline-offset: 2px;
}

.ap-tabs__tab.is-on {
  background: linear-gradient(95deg, rgba(245, 185, 66, 0.24), rgba(14, 165, 233, 0.18));
  color: var(--ap-gold-soft);
  box-shadow: inset 0 0 0 1px rgba(255, 247, 106, 0.25);
}

.ap-tabs__count {
  min-width: 22px;
  padding: 1px 7px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.08);
  font-size: 0.72rem;
  font-weight: 800;
  font-variant-numeric: tabular-nums;
  text-align: center;
}

.ap-tabs__count.is-alert {
  background: var(--ap-gold);
  color: #0b1220;
}

/* ---------- >= ~900px (tablet fekvő + asztali): bal >= 50% keverő, jobb tabok ---------- */
@media (min-width: 900px) {
  .ap-desk {
    display: flex;
    flex-direction: column;
    height: 100dvh;
    min-height: 0;
    overflow: hidden;
  }

  .ap-desk__grid {
    display: grid;
    flex: 1;
    grid-template-columns: minmax(0, 11fr) minmax(0, 9fr);
    gap: 16px;
    min-height: 0;
  }

  .ap-desk__mixer,
  .ap-desk__side {
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
    scrollbar-width: thin;
    scrollbar-color: rgba(245, 185, 66, 0.35) transparent;
  }

  .ap-desk__mixer {
    padding-right: 4px;
  }

  .ap-desk__mixer > .ap-deck__msg,
  .ap-desk__mixer-extra {
    max-width: none;
  }
}

@media (max-width: 520px) {
  .ap-desk {
    padding-left: calc(10px + env(safe-area-inset-left));
    padding-right: calc(10px + env(safe-area-inset-right));
  }
  .ap-tabs__tab {
    font-size: 0.82rem;
    gap: 6px;
  }
}
</style>
