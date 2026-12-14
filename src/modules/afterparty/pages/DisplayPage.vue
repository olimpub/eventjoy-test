<template>
  <div class="ap-scope ap-wall">
    <div v-if="booting" class="ap-wall__wait">
      <p class="ap-kicker">EventJoy · Afterparty</p>
      <h1>Kivetítő</h1>
    </div>

    <form v-else-if="needsPin" class="ap-wall__pin" @submit.prevent="connectWithPin">
      <p class="ap-kicker">EventJoy</p>
      <h1>Afterparty kivetítő</h1>
      <p>Add meg a kijelző PIN-jét. A fal csak néz, nem szólaltat meg semmit.</p>
      <div>
        <input v-model="pinInput" inputmode="numeric" maxlength="4" autocomplete="off" aria-label="Kijelző PIN" placeholder="PIN" />
        <button type="submit" :disabled="pinBusy || pinInput.replace(/\D/g, '').length !== 4">Csatlakozás</button>
      </div>
      <p v-if="pinError" class="ap-wall__err">{{ pinError }}</p>
    </form>

    <div v-else class="wall">
      <header class="wall__top">
        <p class="ap-kicker">EventJoy · Afterparty</p>
        <span v-if="store.status === 'Paused'" class="wall__flag">Szünet</span>
        <span v-else-if="store.status === 'Ended'" class="wall__flag">Lezárva</span>
        <span v-else-if="store.status === 'Active'" class="wall__flag is-live">Élő</span>
        <span v-else class="wall__flag">Hamarosan</span>
      </header>

      <!-- a) MOST SZÓL -->
      <section class="wall__now" aria-label="Most szól">
        <div class="wall__cover" :class="{ 'is-empty': !coverUrl }">
          <img v-if="coverUrl" :src="coverUrl" alt="" draggable="false" @error="onCoverError" />
          <q-icon v-else name="sym_r_album" class="wall__cover-ico" />
        </div>
        <div class="wall__now-copy">
          <p class="ap-kicker">Most szól</p>
          <template v-if="now">
            <h1 class="wall__title">{{ now.Title }}</h1>
            <p class="wall__artist">{{ now.Artist || 'Ismeretlen előadó' }}</p>
            <div v-if="progress" class="wall__progress" role="progressbar" :aria-valuenow="Math.round(progress.ratio * 100)" aria-valuemin="0" aria-valuemax="100">
              <div class="wall__bar"><span :style="{ width: `${progress.ratio * 100}%` }" /></div>
              <span class="wall__time">{{ progress.elapsed }} / {{ progress.total }}</span>
            </div>
          </template>
          <template v-else>
            <h1 class="wall__title is-soon">Hamarosan…</h1>
            <p class="wall__artist">{{ soonText }}</p>
          </template>
        </div>
      </section>

      <div class="wall__grid">
        <!-- b) KÖVETKEZŐ SZÁMOK -->
        <section class="wall__panel wall__next" aria-label="Következő számok">
          <p class="ap-kicker">Következő számok</p>
          <ol v-if="queue.length" class="wall__queue">
            <li v-for="(item, index) in queue" :key="item.Id" :class="{ 'is-held': item.Status === 'Held', 'is-first': index === 0 }">
              <span class="wall__idx">{{ index + 1 }}</span>
              <span class="wall__qcopy">
                <b>{{ item.Title }}</b>
                <span>{{ item.Artist || 'Ismeretlen előadó' }}</span>
              </span>
            </li>
          </ol>
          <p v-else class="wall__empty">A lista hamarosan folytatódik.</p>
        </section>

        <!-- d) KÉRT SZÁMOK -->
        <section class="wall__panel wall__wishes" aria-label="Kért számok">
          <p class="ap-kicker">Kért számok · szavazatok</p>
          <TransitionGroup v-if="topWishes.length" name="wish" tag="ol" class="wall__wlist">
            <li v-for="(wish, index) in topWishes" :key="wish.Id">
              <span class="wall__idx">{{ index + 1 }}</span>
              <span class="wall__qcopy">
                <b>{{ wishTitle(wish) }}</b>
                <span>
                  <template v-if="wish.TrackArtist">{{ wish.TrackArtist }} · </template>kérte: {{ wish.RequestedByName || 'Valaki' }}
                </span>
              </span>
              <span class="wall__votes">
                <span class="is-like"><q-icon name="sym_r_thumb_up" />{{ wish.LikeCount }}</span>
                <span class="is-dislike"><q-icon name="sym_r_thumb_down" />{{ wish.DislikeCount }}</span>
                <b class="wall__score" :class="{ 'is-neg': wish.Score < 0 }">{{ wish.Score > 0 ? '+' : '' }}{{ wish.Score }}</b>
              </span>
            </li>
          </TransitionGroup>
          <p v-else class="wall__empty">Még nincs kérés. Kérj a telefonoddal!</p>
        </section>

        <!-- c) QR -->
        <aside class="wall__panel wall__qr" aria-label="Csatlakozás telefonról">
          <h2>Kérj vagy Szavazz!</h2>
          <ApQrCode :value="phoneUrl" size="100%" label="QR kód a telefonos oldalhoz" />
          <p class="wall__qr-hint">Olvasd be a telefonoddal</p>
        </aside>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useAuthStore } from 'src/stores/auth';
import { useAfterpartyStore } from 'src/stores/afterparty';
import { nullableNumericId } from 'src/utils/apiPayload';
import {
  openPtaDisplaySession,
  readStoredDisplayToken,
} from 'src/modules/profitability/ptaDisplayApi';
import {
  connectToEventLive,
  disconnectEventLive,
  eventLiveHubState,
  eventLiveJoinedId,
  isEventLiveJoinRoute,
  setSignalRDisplayToken,
} from 'src/services/signalrService';
import { useApResync } from 'src/modules/afterparty/useApResync';
import { readApErrorStatus } from 'src/modules/afterparty/apApi';
import { apPhoneAbsoluteUrl } from 'src/modules/afterparty/apGuest';
import { wishLabel } from 'src/modules/afterparty/apState';
import type { ApWish } from 'src/modules/afterparty/types';
import ApQrCode from 'src/modules/afterparty/components/ApQrCode.vue';
import 'src/modules/afterparty/theme.css';

const QUEUE_LIMIT = 6;
const WISH_LIMIT = 8;
/** Biztonsági újratöltés: ha a SignalR él, minden 3. tickben; ha nem, minden tickben. */
const POLL_MS = 20_000;
const SAFETY_EVERY_TICKS = 3;

const route = useRoute();
const router = useRouter();
const authStore = useAuthStore();
const store = useAfterpartyStore();
const eventId = computed(() => nullableNumericId(route.params.id));
const pinInput = ref('');
const pinError = ref('');
const pinBusy = ref(false);
const needsPin = ref(false);
const booting = ref(true);
const displayToken = ref('');

const now = computed(() => store.nowPlaying);
const queue = computed(() =>
  store.setlist
    .filter((item) => item.Status === 'Queued' || item.Status === 'Held')
    .slice()
    .sort((a, b) => a.SortOrder - b.SortOrder)
    .slice(0, QUEUE_LIMIT)
);
const topWishes = computed(() =>
  // Csak nyitott (Pending) kérés szerepel a szavazási panelen; az elfogadott már a setlistben van.
  store.pendingWishes
    .filter((wish) => wish.Status === 'Pending')
    .sort((a, b) => b.Score - a.Score || a.CreatedAt.localeCompare(b.CreatedAt) || a.Id - b.Id)
    .slice(0, WISH_LIMIT)
);
const soonText = computed(() => {
  if (store.status === 'Paused') return 'Rövid szünet, mindjárt folytatjuk.';
  if (store.status === 'Ended') return 'Köszi, hogy itt voltatok!';
  return 'A következő szám mindjárt indul.';
});

const phoneUrl = computed(() => (eventId.value != null ? apPhoneAbsoluteUrl(router, eventId.value) : ''));

/* ---------- borító (csak ha van azonosítható kép) ---------- */
const badCovers = ref<Set<number>>(new Set());
const coverUrl = computed(() => {
  const item = now.value;
  if (!item?.YouTubeVideoId || badCovers.value.has(item.Id)) return '';
  return `https://i.ytimg.com/vi/${encodeURIComponent(item.YouTubeVideoId)}/mqdefault.jpg`;
});

function onCoverError() {
  const id = now.value?.Id;
  if (id == null) return;
  badCovers.value = new Set(badCovers.value).add(id);
}

/* ---------- haladássor (StartedAt + DurationSeconds + szerver óra) ---------- */
const tickNow = ref(Date.now());
const clockOffsetMs = ref(0);
let clockTimer: number | undefined;

function fmtClock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

const progress = computed(() => {
  const item = now.value;
  if (!item || store.status !== 'Active') return null;
  const total = Number(item.DurationSeconds) || 0;
  const started = item.StartedAt ? Date.parse(item.StartedAt) : NaN;
  if (total <= 0 || !Number.isFinite(started)) return null;
  const elapsed = Math.min(total, Math.max(0, (tickNow.value + clockOffsetMs.value - started) / 1000));
  return { ratio: elapsed / total, elapsed: fmtClock(elapsed), total: fmtClock(total) };
});

function wishTitle(wish: ApWish) {
  return wishLabel(wish);
}

function syncClock() {
  const server = Date.parse(store.serverUtcNow || '');
  if (Number.isFinite(server)) clockOffsetMs.value = server - Date.now();
}

async function loadWall(options?: { silent?: boolean }) {
  const id = eventId.value;
  if (id == null) return;
  markFresh();
  try {
    await store.load(id, { displayToken: displayToken.value || null, silent: options?.silent });
    syncClock();
    needsPin.value = false;
  } catch (error) {
    const status = readApErrorStatus(error);
    if (!authStore.isAuthenticated && (status === 401 || status === 403 || (!displayToken.value && !store.loaded))) {
      needsPin.value = true;
    }
  }
}

async function joinDisplay() {
  const id = eventId.value;
  if (id == null) return;
  const token = displayToken.value;
  if (token) setSignalRDisplayToken(token);
  await connectToEventLive({
    eventId: id,
    eventUserId: null,
    roleName: 'organizer',
    displayOnly: true,
    displayToken: token || null,
    apChannels: true,
    apRole: 'display',
  });
}

async function connectWithPin() {
  const id = eventId.value;
  const pin = pinInput.value.replace(/\D/g, '');
  if (!id || pin.length !== 4 || pinBusy.value) return;
  pinBusy.value = true;
  pinError.value = '';
  try {
    const session = await openPtaDisplaySession({ eventId: id, pin, module: 'op' });
    displayToken.value = session.token;
    const query = { ...route.query };
    delete query.pin;
    await router.replace({ name: 'afterparty-display', params: { id }, query });
    await joinDisplay();
    await loadWall();
  } catch (error) {
    pinError.value = error instanceof Error && error.message ? error.message : 'Érvénytelen vagy lejárt PIN.';
    needsPin.value = true;
  } finally {
    pinBusy.value = false;
  }
}

async function boot() {
  const id = eventId.value;
  if (!id) {
    booting.value = false;
    return;
  }
  markFresh();
  const pin = String(route.query.pin || '').replace(/\D/g, '');
  try {
    displayToken.value = readStoredDisplayToken(id);
    if (pin.length === 4) {
      const session = await openPtaDisplaySession({ eventId: id, pin, module: 'op' });
      displayToken.value = session.token;
      const query = { ...route.query };
      delete query.pin;
      await router.replace({ name: 'afterparty-display', params: { id }, query });
    }
    if (!displayToken.value && !authStore.isAuthenticated) {
      needsPin.value = true;
      booting.value = false;
      return;
    }
    await joinDisplay();
    await loadWall();
  } catch (error) {
    console.error('Afterparty kivetítő:', error);
    needsPin.value = !authStore.isAuthenticated;
    pinError.value = error instanceof Error ? error.message : '';
  } finally {
    booting.value = false;
  }
}

const { markFresh } = useApResync(eventId, () => {
  void loadWall({ silent: true });
});

/* ---------- biztonsági újratöltés (polling fallback) ---------- */
let pollTimer: number | undefined;
let pollTicks = 0;

function pollTick() {
  const id = eventId.value;
  if (id == null || needsPin.value || booting.value) return;
  pollTicks += 1;
  const live = eventLiveHubState.value === 'Connected' && eventLiveJoinedId.value === id;
  // Szakadt kapcsolatnál minden tickben töltünk (a SignalR watchdog közben újracsatlakozik).
  if (!live || pollTicks % SAFETY_EVERY_TICKS === 0) {
    void loadWall({ silent: true });
  }
}

onMounted(() => {
  clockTimer = window.setInterval(() => {
    tickNow.value = Date.now();
  }, 1000);
  pollTimer = window.setInterval(pollTick, POLL_MS);
  void boot();
});

onUnmounted(() => {
  if (clockTimer != null) window.clearInterval(clockTimer);
  if (pollTimer != null) window.clearInterval(pollTimer);
  const name = String(router.currentRoute.value.name || '');
  if (name !== 'afterparty-display') setSignalRDisplayToken(null);
  if (name !== 'afterparty-display' && !isEventLiveJoinRoute(name) && !name.startsWith('afterparty-')) {
    disconnectEventLive();
  }
});
</script>

<style scoped>
.ap-wall {
  min-height: 100vh;
  min-height: 100dvh;
  color: #f8fafc;
}

.ap-wall__pin,
.ap-wall__wait {
  min-height: 100dvh;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  padding: 32px;
}

.ap-wall__pin h1,
.ap-wall__wait h1 {
  margin: 8px 0 0;
  font-size: clamp(2.4rem, 6vw, 6.4rem);
  line-height: 0.95;
  letter-spacing: -0.045em;
  font-weight: 800;
}

.ap-wall__pin p {
  color: #cbd5e1;
  font-size: clamp(1.1rem, 2vw, 1.8rem);
}

.ap-wall__pin div {
  display: flex;
  gap: 12px;
  margin-top: 18px;
}

.ap-wall__pin input,
.ap-wall__pin button {
  min-height: 56px;
  border-radius: 14px;
  font-size: 1.2rem;
  font-weight: 800;
}

.ap-wall__pin input {
  width: 8.5rem;
  border: 2px solid rgba(248, 250, 252, 0.28);
  background: rgba(255, 255, 255, 0.06);
  color: white;
  text-align: center;
  letter-spacing: 0.35em;
}

.ap-wall__pin button {
  padding: 0 22px;
  border: 0;
  background: #fff76a;
  color: #1a1408;
  cursor: pointer;
}

.ap-wall__err {
  color: #fecdd3;
}

/* ============ KIVETÍTŐ ELRENDEZÉS (távolról olvasható, vw / vh alapú méretek) ============ */
.wall {
  box-sizing: border-box;
  height: 100dvh;
  min-height: 100dvh;
  display: grid;
  grid-template-rows: auto auto minmax(0, 1fr);
  gap: clamp(10px, 1.6vh, 22px);
  padding: clamp(14px, 2.6vh, 36px) clamp(18px, 2.8vw, 56px) clamp(14px, 2.4vh, 32px);
  overflow: hidden;
}

.wall__top {
  display: flex;
  align-items: center;
  gap: 14px;
}

.wall__top .ap-kicker {
  font-size: clamp(0.8rem, 1.1vw, 1.3rem);
}

.wall__flag {
  margin-left: auto;
  padding: 0.35em 0.9em;
  border-radius: 999px;
  background: rgba(255, 247, 106, 0.16);
  color: #fff76a;
  font-size: clamp(0.8rem, 1.1vw, 1.3rem);
  font-weight: 800;
  letter-spacing: 0.12em;
  text-transform: uppercase;
}

.wall__flag.is-live {
  background: rgba(52, 211, 153, 0.16);
  color: #6ee7b7;
}

/* a) most szól */
.wall__now {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  align-items: center;
  gap: clamp(16px, 2.4vw, 44px);
  padding: clamp(12px, 2vh, 28px) clamp(14px, 2vw, 36px);
  border-radius: 28px;
  border: 1px solid rgba(245, 185, 66, 0.22);
  background: linear-gradient(135deg, rgba(245, 185, 66, 0.14), rgba(14, 165, 233, 0.08) 50%, rgba(12, 16, 28, 0.9));
  box-shadow: 0 18px 48px rgba(0, 0, 0, 0.4);
}

.wall__cover {
  width: clamp(120px, 17vh, 240px);
  aspect-ratio: 1 / 1;
  border-radius: 20px;
  overflow: hidden;
  background: rgba(255, 255, 255, 0.06);
  display: grid;
  place-items: center;
  box-shadow: 0 10px 30px rgba(0, 0, 0, 0.45);
}

.wall__cover img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.wall__cover-ico {
  font-size: clamp(3.4rem, 8vh, 7rem);
  color: rgba(245, 185, 66, 0.7);
  animation: wall-spin 9s linear infinite;
}

@keyframes wall-spin {
  to {
    transform: rotate(360deg);
  }
}

.wall__now-copy {
  min-width: 0;
}

.wall__now-copy .ap-kicker {
  font-size: clamp(0.85rem, 1.2vw, 1.4rem);
}

.wall__title {
  margin: 0.1em 0 0;
  font-size: clamp(2.2rem, 5vw, 6.2rem);
  line-height: 1;
  letter-spacing: -0.04em;
  font-weight: 800;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.wall__title.is-soon {
  color: #fff76a;
}

.wall__artist {
  margin: 0.15em 0 0;
  color: #cbd5e1;
  font-size: clamp(1.2rem, 2.4vw, 3rem);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.wall__progress {
  display: flex;
  align-items: center;
  gap: 16px;
  margin-top: clamp(8px, 1.6vh, 20px);
}

.wall__bar {
  flex: 1;
  height: clamp(8px, 1.2vh, 14px);
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.12);
  overflow: hidden;
}

.wall__bar span {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: linear-gradient(90deg, #f5b942, #fff76a);
  transition: width 1s linear;
}

.wall__time {
  color: #cbd5e1;
  font-size: clamp(0.9rem, 1.4vw, 1.7rem);
  font-variant-numeric: tabular-nums;
}

/* alsó rács */
.wall__grid {
  min-height: 0;
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1.15fr) clamp(200px, 20vw, 380px);
  gap: clamp(12px, 1.6vw, 28px);
}

.wall__panel {
  min-height: 0;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: clamp(6px, 1vh, 14px);
  padding: clamp(12px, 1.8vh, 24px) clamp(14px, 1.6vw, 28px);
  border-radius: 24px;
  border: 1px solid rgba(248, 250, 252, 0.1);
  background: rgba(12, 16, 28, 0.78);
  overflow: hidden;
}

.wall__panel .ap-kicker {
  font-size: clamp(0.8rem, 1.1vw, 1.3rem);
}

.wall__queue,
.wall__wlist {
  list-style: none;
  margin: 0;
  padding: 0;
  position: relative;
  display: flex;
  flex-direction: column;
  min-height: 0;
}

.wall__queue li,
.wall__wlist li {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: clamp(10px, 1.2vw, 22px);
  padding: clamp(5px, 1vh, 12px) 0;
  border-top: 1px solid rgba(248, 250, 252, 0.1);
}

.wall__queue li {
  grid-template-columns: auto minmax(0, 1fr);
}

.wall__queue li.is-held {
  opacity: 0.4;
}

.wall__queue li.is-first b {
  color: #fff76a;
}

.wall__idx {
  min-width: 1.4em;
  text-align: center;
  color: #f5b942;
  font-size: clamp(1rem, 1.6vw, 2rem);
  font-weight: 800;
}

.wall__qcopy {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.wall__qcopy b {
  font-size: clamp(1.1rem, 1.8vw, 2.3rem);
  font-weight: 750;
  line-height: 1.15;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.wall__qcopy span {
  color: #94a3b8;
  font-size: clamp(0.85rem, 1.25vw, 1.6rem);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.wall__empty {
  margin: auto 0;
  color: #94a3b8;
  font-size: clamp(1rem, 1.5vw, 1.9rem);
  text-align: center;
}

/* szavazatok */
.wall__votes {
  display: inline-flex;
  align-items: center;
  gap: clamp(8px, 0.9vw, 16px);
  font-size: clamp(1rem, 1.5vw, 1.9rem);
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.wall__votes .is-like {
  color: #6ee7b7;
}

.wall__votes .is-dislike {
  color: #fda4af;
}

.wall__votes .is-like,
.wall__votes .is-dislike {
  display: inline-flex;
  align-items: center;
  gap: 0.25em;
}

.wall__score {
  min-width: 2.4em;
  padding: 0.1em 0.5em;
  border-radius: 999px;
  background: rgba(255, 247, 106, 0.16);
  color: #fff76a;
  text-align: center;
}

.wall__score.is-neg {
  background: rgba(251, 113, 133, 0.16);
  color: #fda4af;
}

/* c) QR */
.wall__qr {
  align-items: center;
  justify-content: center;
  text-align: center;
  background: linear-gradient(160deg, rgba(245, 185, 66, 0.16), rgba(12, 16, 28, 0.9));
  border-color: rgba(245, 185, 66, 0.3);
}

.wall__qr h2 {
  margin: 0;
  color: #fff76a;
  font-size: clamp(1.4rem, 2.4vw, 3.2rem);
  line-height: 1.05;
}

.wall__qr :deep(.ap-qr) {
  width: min(100%, 36vh) !important;
  height: auto !important;
}

.wall__qr-hint {
  margin: 0;
  color: #cbd5e1;
  font-size: clamp(0.85rem, 1.2vw, 1.5rem);
}

/* animált átrendezés */
.wish-move,
.wish-enter-active,
.wish-leave-active {
  transition: transform 0.7s ease, opacity 0.5s ease;
}

.wish-enter-from,
.wish-leave-to {
  opacity: 0;
  transform: translateX(24px);
}

.wish-leave-active {
  position: absolute;
  left: 0;
  right: 0;
}

@media (prefers-reduced-motion: reduce) {
  .wish-move,
  .wish-enter-active,
  .wish-leave-active,
  .wall__bar span {
    transition: none;
  }

  .wall__cover-ico {
    animation: none;
  }
}

/* álló / keskeny kijelző: egy oszlop */
@media (max-aspect-ratio: 1 / 1) {
  .wall {
    height: auto;
    min-height: 100dvh;
    overflow: visible;
  }

  .wall__grid {
    grid-template-columns: minmax(0, 1fr);
  }

  .wall__qr {
    order: -1;
  }
}
</style>
