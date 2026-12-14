<template>
  <div class="ap-scope ap-phone">
    <div v-if="phase === 'boot'" class="ap-phone__center">
      <q-spinner color="amber" size="38px" />
      <p>Csatlakozás…</p>
    </div>

    <ApGuestNickname
      v-else-if="phase === 'nickname'"
      :busy="nicknameBusy"
      :error="nicknameError"
      :initial="nicknameInitial"
      @submit="submitNickname"
    />

    <div v-else-if="phase === 'error'" class="ap-phone__center">
      <p class="ap-kicker">Afterparty</p>
      <h2>Nem sikerült csatlakozni</h2>
      <p class="ap-phone__muted">{{ fatalMessage }}</p>
      <button type="button" class="ap-touch ap-phone__retry" @click="boot">Újra</button>
    </div>

    <div v-else class="ph">
      <header class="ph__bar">
        <div class="ph__brand">
          <p class="ap-kicker">Afterparty</p>
          <h1>{{ tab === 'list' ? 'Zene lista' : 'Kérések' }}</h1>
        </div>
        <div class="ph__who">
          <div class="ph__badges">
            <span class="ph__conn" :class="`is-${connState}`" role="status" aria-live="polite">
              <i class="ph__dot" aria-hidden="true" />{{ connLabel }}
            </span>
            <button
              type="button"
              class="ap-touch ph__refresh"
              aria-label="Frissítés"
              title="Frissítés"
              :disabled="refreshing"
              @click="manualRefresh"
            >
              <q-icon name="sym_r_refresh" size="22px" :class="{ 'is-spinning': refreshing }" />
            </button>
            <span class="ph__status" :class="statusClass">{{ statusText }}</span>
          </div>
          <span v-if="nickname" class="ph__nick" :title="nickname">
            <q-icon name="sym_r_account_circle" size="18px" />{{ nickname }}
          </span>
        </div>
      </header>

      <main class="ph__main">
        <p v-if="store.status === 'Paused'" class="ph__banner">Szünet – a szavazás és a kérés most zárva.</p>
        <p v-else-if="store.status === 'Ended'" class="ph__banner">Az afterparty véget ért. Köszi, hogy itt voltál!</p>
        <p v-else-if="waiting" class="ph__banner">A DJ még készíti a listát. Amint a buli élőre vált, itt szavazhatsz és kérhetsz.</p>

        <ApPhoneSetlist v-show="tab === 'list'" @auth-expired="recoverGuest" />
        <ApPhoneRequests v-show="tab === 'requests'" @auth-expired="recoverGuest" @reload="reloadState" />
      </main>

      <nav class="ph__tabs" aria-label="Fő részek">
        <button
          type="button"
          class="ap-touch ph__tab"
          :class="{ 'is-on': tab === 'list' }"
          :aria-current="tab === 'list' ? 'page' : undefined"
          @click="selectTab('list')"
        >
          <q-icon name="sym_r_queue_music" size="28px" />
          <span>Zene lista</span>
        </button>
        <button
          type="button"
          class="ap-touch ph__tab"
          :class="{ 'is-on': tab === 'requests' }"
          :aria-current="tab === 'requests' ? 'page' : undefined"
          @click="selectTab('requests')"
        >
          <q-icon name="sym_r_library_add" size="28px" />
          <span>Kérések</span>
        </button>
      </nav>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { Notify } from 'quasar';
import { useRoute, useRouter } from 'vue-router';
import {
  connectToEventLive,
  disconnectEventLive,
  eventLiveHubState,
  eventLiveJoinDenied,
  eventLiveJoinedId,
  eventLiveState,
  setSignalRGuestToken,
} from 'src/services/signalrService';
import { nullableNumericId } from 'src/utils/apiPayload';
import { resetAppScroll } from 'src/utils/resetScroll';
import { ApGuestJoinError, joinApGuest, readApErrorStatus } from 'src/modules/afterparty/apApi';
import {
  dropApGuestToken,
  getApDeviceId,
  readApGuest,
  saveApGuest,
  type ApGuestRecord,
} from 'src/modules/afterparty/apGuest';
import { useApResync } from 'src/modules/afterparty/useApResync';
import ApGuestNickname from 'src/modules/afterparty/components/ApGuestNickname.vue';
import ApPhoneRequests from 'src/modules/afterparty/components/ApPhoneRequests.vue';
import ApPhoneSetlist from 'src/modules/afterparty/components/ApPhoneSetlist.vue';
import { useAfterpartyStore } from 'src/stores/afterparty';
import 'src/modules/afterparty/theme.css';

type Phase = 'boot' | 'nickname' | 'ready' | 'error';

const route = useRoute();
const router = useRouter();
const store = useAfterpartyStore();
const eventId = computed(() => nullableNumericId(route.params.id));

const phase = ref<Phase>('boot');
const tab = ref<'list' | 'requests'>('list');
const guest = ref<ApGuestRecord | null>(null);
const nicknameBusy = ref(false);
const nicknameError = ref('');
const nicknameInitial = ref('');
const fatalMessage = ref('');

const nickname = computed(() => guest.value?.nickname || store.guestNickname || '');
const waiting = computed(() => !store.session || store.status === 'Draft');
const statusText = computed(() => {
  if (store.status === 'Active') return 'Élő';
  if (store.status === 'Paused') return 'Szünet';
  if (store.status === 'Ended') return 'Lezárva';
  return 'Hamarosan';
});
const statusClass = computed(() => ({
  'is-live': store.status === 'Active',
  'is-off': store.status === 'Ended',
}));

function selectTab(next: 'list' | 'requests') {
  if (tab.value === next) return;
  tab.value = next;
  resetAppScroll();
}

/* ---------- vendég belépés ---------- */
function adopt(id: number, record: ApGuestRecord) {
  guest.value = record;
  saveApGuest(id, record);
  setSignalRGuestToken(record.token);
}

/** Belépés / visszacsatlakozás. Ismert eszköznél a becenév nem kell (Rejoined). */
async function joinAs(id: number, name?: string | null): Promise<ApGuestRecord> {
  const result = await joinApGuest(id, getApDeviceId(), name);
  const record: ApGuestRecord = {
    token: result.Token,
    nickname: result.Nickname,
    expiresAtUtc: result.ExpiresAtUtc,
  };
  adopt(id, record);
  return record;
}

function isNicknameProblem(error: unknown): error is ApGuestJoinError {
  return error instanceof ApGuestJoinError && (error.code === 'InvalidNickname' || error.code === 'NicknameTaken');
}

/** Az utolsó sikeres állapot-frissítés (GET vagy SignalR ping) ideje – a polling-tartalék ehhez igazodik. */
let lastFreshAt = Date.now();

async function loadState(id: number, silent: boolean) {
  await store.load(id, {
    silent,
    guestToken: guest.value?.token || null,
    guestNickname: guest.value?.nickname || '',
  });
  lastFreshAt = Date.now();
}

/** Részletes, kereshető diagnosztika a SignalR join / negotiate hibához (nincs unhandled rejection). */
function describeLiveError(error: unknown): Record<string, unknown> {
  const err = error as {
    name?: unknown;
    message?: unknown;
    code?: unknown;
    statusCode?: unknown;
    response?: { status?: unknown; data?: unknown };
  } | null;
  const data = err?.response?.data;
  return {
    name: err?.name ?? typeof error,
    message: String(err?.message ?? error ?? ''),
    code: err?.code ?? null,
    httpStatus: err?.response?.status ?? err?.statusCode ?? null,
    serverMessage:
      data && typeof data === 'object'
        ? ((data as Record<string, unknown>).ReturnDescription ?? (data as Record<string, unknown>).Message ?? null)
        : (data ?? null),
  };
}

/** Épül-e éppen a vendég hub kapcsolat (a fejléc ilyenkor „Újracsatlakozás…”, nem „Offline”). */
const connecting = ref(false);

async function connectLive(id: number) {
  const token = guest.value?.token;
  if (!token) return;
  setSignalRGuestToken(token);
  connecting.value = true;
  try {
    await connectToEventLive({
      eventId: id,
      eventUserId: null,
      roleName: 'participant',
      apChannels: true,
      apRole: 'audience',
      guestToken: token,
    });
  } catch (error) {
    // A SignalR szolgáltatás watchdogja tovább próbálkozik; közben a polling-tartalék frissít.
    console.warn(
      `[Afterparty telefon] SignalR csatlakozás / join sikertelen (esemény ${id}). ` +
        'A kapcsolat a háttérben újrapróbálkozik, közben 30 mp-enként frissül a nézet.',
      {
        eventId: id,
        hubState: eventLiveHubState.value,
        joinedEventId: eventLiveJoinedId.value,
        joinDeniedStatus: eventLiveJoinDenied.value,
        error: describeLiveError(error),
      }
    );
  } finally {
    connecting.value = false;
  }
}

/* ---------- kapcsolat-jelző + kézi / automatikus frissítés ---------- */
const connState = computed<'live' | 'reconnecting' | 'offline'>(() => {
  if (connecting.value) return 'reconnecting';
  const state = eventLiveState.value;
  if (state === 'live' && eventLiveJoinedId.value !== eventId.value) return 'reconnecting';
  return state;
});
const connLabel = computed(() => {
  if (connState.value === 'live') return 'Élő';
  if (connState.value === 'reconnecting') return 'Újracsatlakozás…';
  return 'Offline';
});

let loadsInFlight = 0;
const refreshing = ref(false);

/** Csendes újratöltés (resync, polling, kézi gomb, hibás szavazás után). Hiba esetén nem dob tovább. */
async function reloadState(): Promise<boolean> {
  const id = eventId.value;
  if (id == null || phase.value !== 'ready') return false;
  loadsInFlight += 1;
  refreshing.value = true;
  try {
    await loadState(id, true);
    return true;
  } catch (error) {
    if (readApErrorStatus(error) === 401) void recoverGuest();
    else console.warn('[Afterparty telefon] Csendes frissítés sikertelen:', describeLiveError(error));
    return false;
  } finally {
    loadsInFlight -= 1;
    if (loadsInFlight <= 0) {
      loadsInFlight = 0;
      refreshing.value = false;
    }
  }
}

async function manualRefresh() {
  if (refreshing.value) return;
  const ok = await reloadState();
  markFresh();
  if (!ok && phase.value === 'ready') {
    Notify.create({
      message: 'A frissítés most nem sikerült. Ellenőrizd a kapcsolatot.',
      color: 'dark',
      textColor: 'amber-4',
      position: 'top',
      timeout: 2400,
    });
  }
}

/* ---------- polling-tartalék ---------- */
/** Ennyi időnként nézzük meg, kell-e frissíteni. */
const POLL_TICK_MS = 30_000;
/** Élő SignalR mellett csak akkor töltünk, ha az utolsó frissítés ennél régebbi (a tick-jitter miatt 55 mp ≈ 60 mp). */
const LIVE_MAX_AGE_MS = 55_000;
let pollTimer: number | undefined;

function pollTick() {
  if (phase.value !== 'ready' || eventId.value == null) return;
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
  const age = Date.now() - lastFreshAt;
  if (connState.value === 'live' && age < LIVE_MAX_AGE_MS) return;
  // A useApResync 800 ms-es throttle-ján keresztül: nem lesz dupla betöltés egy resync mellett.
  refresh();
}

// Egy SignalR ping (új StateVersion) is friss állapotot jelent.
watch(
  () => store.stateVersion,
  () => {
    lastFreshAt = Date.now();
  }
);

async function enter(id: number) {
  await loadState(id, false);
  phase.value = 'ready';
  markFresh();
  void connectLive(id);
}

function fail(error: unknown) {
  fatalMessage.value =
    error instanceof Error && error.message ? error.message : 'Ellenőrizd a kapcsolatot, és próbáld újra.';
  phase.value = 'error';
}

async function boot() {
  const id = eventId.value;
  if (id == null) {
    fatalMessage.value = 'Hibás vagy hiányzó esemény azonosító.';
    phase.value = 'error';
    return;
  }
  phase.value = 'boot';
  nicknameError.value = '';
  const saved = readApGuest(id);
  try {
    if (saved?.token) {
      guest.value = saved;
      setSignalRGuestToken(saved.token);
      try {
        await enter(id);
        return;
      } catch (error) {
        const status = readApErrorStatus(error);
        if (status !== 401 && status !== 403) throw error;
        dropApGuestToken(id);
        guest.value = null;
        setSignalRGuestToken(null);
      }
    }
    // Lejárt vagy hiányzó token: csendes újracsatlakozás (ismert eszköz -> Rejoined, becenév nélkül is).
    try {
      await joinAs(id, saved?.nickname || null);
    } catch (error) {
      if (isNicknameProblem(error)) {
        nicknameInitial.value = saved?.nickname || '';
        nicknameError.value = saved?.nickname ? error.message : '';
        phase.value = 'nickname';
        return;
      }
      throw error;
    }
    await enter(id);
  } catch (error) {
    fail(error);
  }
}

async function submitNickname(name: string) {
  const id = eventId.value;
  if (id == null || nicknameBusy.value) return;
  nicknameBusy.value = true;
  nicknameError.value = '';
  try {
    await joinAs(id, name);
    await enter(id);
  } catch (error) {
    nicknameError.value =
      error instanceof Error && error.message ? error.message : 'A belépés nem sikerült. Próbáld újra.';
  } finally {
    nicknameBusy.value = false;
  }
}

/* ---------- lejárt vendég token: csendes újracsatlakozás ---------- */
let recovering = false;
let lastRecoverAt = 0;

async function recoverGuest() {
  const id = eventId.value;
  if (id == null || recovering || phase.value !== 'ready') return;
  if (Date.now() - lastRecoverAt < 15_000) return;
  recovering = true;
  lastRecoverAt = Date.now();
  try {
    const name = guest.value?.nickname || null;
    dropApGuestToken(id);
    await joinAs(id, name);
    await loadState(id, true);
    void connectLive(id);
  } catch (error) {
    if (isNicknameProblem(error)) {
      nicknameInitial.value = guest.value?.nickname || '';
      nicknameError.value = error.message;
      phase.value = 'nickname';
    } else {
      Notify.create({
        message: 'A kapcsolat megszakadt. Próbáld újra kicsit később.',
        color: 'dark',
        textColor: 'amber-4',
        position: 'top',
        timeout: 2800,
      });
    }
  } finally {
    recovering = false;
  }
}

watch(eventLiveJoinDenied, (status) => {
  if (status === 401 && phase.value === 'ready') void recoverGuest();
});

/* ---------- élő állapot: StateVersion rés / újracsatlakozás / app visszatérés ---------- */
const { markFresh, refresh } = useApResync(
  eventId,
  () => {
    void reloadState();
  },
  { foreground: true }
);

watch(eventId, (next, prev) => {
  if (next == null || next === prev) return;
  disconnectEventLive();
  guest.value = null;
  setSignalRGuestToken(null);
  void boot();
});

onMounted(() => {
  pollTimer = window.setInterval(pollTick, POLL_TICK_MS);
  void boot();
});

onUnmounted(() => {
  if (pollTimer != null) window.clearInterval(pollTimer);
  // A vendég token csak erre az oldalra érvényes; a hub eseménykezelők a leállításkor `.off()`-olódnak.
  setSignalRGuestToken(null);
  store.useGuest(null);
  const name = String(router.currentRoute.value.name || '');
  if (name !== 'afterparty-phone') disconnectEventLive();
});
</script>

<style scoped>
.ap-phone {
  box-sizing: border-box;
}

.ap-phone__center {
  min-height: 100dvh;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: calc(24px + env(safe-area-inset-top)) 24px calc(24px + env(safe-area-inset-bottom));
  text-align: center;
}

.ap-phone__center h2 {
  margin: 0;
  font-size: 1.6rem;
}

.ap-phone__muted {
  margin: 0;
  max-width: 28ch;
  color: var(--ap-muted);
}

.ap-phone__retry {
  min-width: 140px;
  min-height: 52px;
  margin-top: 8px;
  border: 0;
  border-radius: 16px;
  background: linear-gradient(95deg, var(--ap-gold), #e8a82a 45%, var(--ap-teal));
  color: #0b1220;
  font-size: 1.05rem;
  font-weight: 800;
  cursor: pointer;
}

.ph {
  box-sizing: border-box;
  max-width: 560px;
  min-height: 100dvh;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
}

.ph__bar {
  position: sticky;
  top: 0;
  z-index: 5;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: calc(10px + env(safe-area-inset-top)) calc(16px + env(safe-area-inset-right)) 10px
    calc(16px + env(safe-area-inset-left));
  background: rgba(7, 10, 20, 0.9);
  backdrop-filter: blur(14px);
  -webkit-backdrop-filter: blur(14px);
  border-bottom: 1px solid var(--ap-line);
}

.ph__brand h1 {
  margin: 0;
  font-size: 1.45rem;
  line-height: 1.1;
}

.ph__who {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 4px;
  min-width: 0;
}

.ph__brand {
  min-width: 0;
}

.ph__badges {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: 4px 6px;
}

.ph__conn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 2px 10px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.06);
  color: var(--ap-muted);
  font-size: 0.72rem;
  font-weight: 750;
  white-space: nowrap;
}

.ph__dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: currentColor;
}

.ph__conn.is-live {
  background: rgba(52, 211, 153, 0.14);
  color: #6ee7b7;
}

.ph__conn.is-reconnecting {
  background: rgba(250, 204, 21, 0.14);
  color: #fde047;
}

.ph__conn.is-reconnecting .ph__dot {
  animation: ph-pulse 1.1s ease-in-out infinite;
}

.ph__conn.is-offline {
  background: rgba(251, 113, 133, 0.16);
  color: #fda4af;
}

.ph__refresh {
  display: inline-grid;
  place-items: center;
  border: 0;
  border-radius: 12px;
  background: transparent;
  color: var(--ap-muted);
  cursor: pointer;
}

.ph__refresh:disabled {
  opacity: 0.7;
  cursor: default;
}

.ph__refresh .is-spinning {
  animation: ph-spin 0.8s linear infinite;
}

@keyframes ph-spin {
  to {
    transform: rotate(360deg);
  }
}

@keyframes ph-pulse {
  50% {
    opacity: 0.3;
  }
}

@media (prefers-reduced-motion: reduce) {
  .ph__refresh .is-spinning,
  .ph__conn.is-reconnecting .ph__dot {
    animation: none;
  }
}

.ph__status {
  padding: 2px 10px;
  border-radius: 999px;
  background: rgba(255, 247, 106, 0.14);
  color: var(--ap-gold-soft);
  font-size: 0.7rem;
  font-weight: 800;
  letter-spacing: 0.1em;
  text-transform: uppercase;
}

.ph__status.is-live {
  background: rgba(52, 211, 153, 0.16);
  color: #6ee7b7;
}

.ph__status.is-off {
  background: rgba(148, 163, 184, 0.16);
  color: var(--ap-muted);
}

.ph__nick {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  max-width: 40vw;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--ap-muted);
  font-size: 0.85rem;
  font-weight: 650;
}

.ph__main {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 14px calc(16px + env(safe-area-inset-right)) 24px calc(16px + env(safe-area-inset-left));
}

.ph__banner {
  margin: 0;
  padding: 12px 14px;
  border-radius: 14px;
  background: rgba(255, 247, 106, 0.12);
  color: var(--ap-gold);
  font-weight: 650;
  line-height: 1.4;
}

.ph__tabs {
  position: sticky;
  bottom: 0;
  z-index: 5;
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
  padding: 8px calc(12px + env(safe-area-inset-right)) calc(8px + env(safe-area-inset-bottom))
    calc(12px + env(safe-area-inset-left));
  background: rgba(7, 10, 20, 0.94);
  backdrop-filter: blur(14px);
  -webkit-backdrop-filter: blur(14px);
  border-top: 1px solid var(--ap-line);
}

.ph__tab {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  min-height: 60px;
  border: 1px solid transparent;
  border-radius: 16px;
  background: transparent;
  color: var(--ap-muted);
  font-size: 0.82rem;
  font-weight: 700;
  cursor: pointer;
  transition: background 0.15s ease, color 0.15s ease;
}

.ph__tab.is-on {
  border-color: rgba(245, 185, 66, 0.4);
  background: rgba(245, 185, 66, 0.14);
  color: var(--ap-gold-soft);
}

.ph__tab:focus-visible {
  outline: 2px solid var(--ap-gold-soft);
  outline-offset: 2px;
}
</style>
