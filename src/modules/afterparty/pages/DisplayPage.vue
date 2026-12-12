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

    <div v-else-if="waiting" class="ap-wall__wait">
      <p class="ap-kicker">EventJoy · Afterparty</p>
      <h1>A buli mindjárt indul</h1>
    </div>

    <div v-else class="ap-wall__sheet">
      <header class="ap-wall__top">
        <p class="ap-kicker">EventJoy · Afterparty</p>
        <span v-if="store.status === 'Paused'" class="ap-wall__flag">Szünet</span>
        <span v-else-if="store.status === 'Ended'" class="ap-wall__flag">Lezárva</span>
        <span v-else class="ap-wall__flag is-live">Élő</span>
      </header>

      <section class="ap-wall__now ap-wall__now--spotlight">
        <p class="ap-kicker">Most szól</p>
        <h1>{{ now?.Title || 'Nincs aktuális szám' }}</h1>
        <p class="ap-wall__artist">{{ now?.Artist || ' ' }}</p>
        <div class="ap-wall__meta" v-if="now">
          <span class="ap-source" :class="sourceClass(now.SourceType)">{{ sourceLabel(now.SourceType) }}</span>
          <span class="ap-wall__count is-like">{{ now.LikeCount }} like</span>
          <span class="ap-wall__count is-dislike">{{ now.DislikeCount }} dislike</span>
        </div>
      </section>

      <section class="ap-wall__next" v-if="nextHero">
        <p class="ap-kicker">Következik</p>
        <h2>{{ nextHero.Title }}</h2>
        <p>{{ nextHero.Artist }}</p>
      </section>

      <ol class="ap-wall__queue">
        <li v-for="item in queue" :key="item.Id" :class="{ 'is-held': item.Status === 'Held', 'is-next': item.Id === nextHero?.Id }">
          <span class="ap-wall__title">{{ item.Title }}</span>
          <span>{{ item.Artist }}</span>
          <span class="ap-source" :class="sourceClass(item.SourceType)">{{ sourceLabel(item.SourceType) }}</span>
        </li>
      </ol>

      <footer class="ap-wall__wishes" v-if="topWishes.length">
        <span class="ap-kicker">Kívánságok</span>
        <span v-for="wish in topWishes" :key="wish.Id" class="ap-wall__chip">
          {{ wishTitle(wish) }}
          <b>{{ wish.VoteCount }}</b>
        </span>
      </footer>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useAuthStore } from 'src/stores/auth';
import { useAfterpartyStore } from 'src/stores/afterparty';
import { nullableNumericId, readAxiosHttpStatus } from 'src/utils/apiPayload';
import {
  openPtaDisplaySession,
  readStoredDisplayToken,
} from 'src/modules/profitability/ptaDisplayApi';
import {
  connectToEventLive,
  disconnectEventLive,
  isEventLiveJoinRoute,
  setSignalRDisplayToken,
} from 'src/services/signalrService';
import { useApResync } from 'src/modules/afterparty/useApResync';
import { wishLabel } from 'src/modules/afterparty/apState';
import { AP_SOURCE_LABEL, type ApSourceType, type ApWish } from 'src/modules/afterparty/types';
import 'src/modules/afterparty/theme.css';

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

const waiting = computed(() => store.loaded && (!store.session || store.status === 'Draft'));
const now = computed(() => store.nowPlaying);
const queue = computed(() =>
  store.setlist
    .filter((item) => item.Status === 'Queued' || item.Status === 'Held')
    .slice()
    .sort((a, b) => a.SortOrder - b.SortOrder)
);
const nextHero = computed(() => queue.value.find((item) => item.Status === 'Queued') || null);
const topWishes = computed(() => store.pendingWishes.slice(0, 6));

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

function wishTitle(wish: ApWish) {
  return wishLabel(wish);
}

async function loadWall() {
  const id = eventId.value;
  if (id == null) return;
  markFresh();
  try {
    await store.load(id, { displayToken: displayToken.value || null });
    needsPin.value = false;
  } catch (error) {
    const status = readAxiosHttpStatus(error);
    if (!authStore.isAuthenticated && (status === 401 || status === 403 || !displayToken.value)) {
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
  void loadWall();
});

onMounted(() => {
  void boot();
});

onUnmounted(() => {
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
.ap-wall__wait h1,
.ap-wall__now h1 {
  margin: 8px 0 0;
  font-size: clamp(2.4rem, 6vw, 6.4rem);
  line-height: 0.95;
  letter-spacing: -0.045em;
  font-weight: 800;
}

.ap-wall__pin p,
.ap-wall__artist {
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

.ap-wall__sheet {
  box-sizing: border-box;
  min-height: 100dvh;
  display: grid;
  grid-template-rows: auto auto auto minmax(0, 1fr) auto;
  gap: 18px;
  padding: 36px 48px 28px;
}

.ap-wall__top,
.ap-wall__meta,
.ap-wall__wishes {
  display: flex;
  align-items: center;
  gap: 14px;
  flex-wrap: wrap;
}

.ap-wall__flag {
  margin-left: auto;
  padding: 6px 12px;
  border-radius: 999px;
  background: rgba(255, 247, 106, 0.16);
  color: #fff76a;
  font-weight: 800;
  letter-spacing: 0.12em;
  text-transform: uppercase;
}

.ap-wall__flag.is-live {
  background: rgba(52, 211, 153, 0.16);
  color: #6ee7b7;
}

.ap-wall__now h1 {
  max-width: 16ch;
}

.ap-wall__count {
  font-size: clamp(1.2rem, 2vw, 2rem);
  font-weight: 750;
}

.ap-wall__count.is-like { color: #6ee7b7; }
.ap-wall__count.is-dislike { color: #fda4af; }

.ap-wall__next h2 {
  margin: 0;
  font-size: clamp(1.8rem, 3vw, 3rem);
  letter-spacing: -0.03em;
}

.ap-wall__next p {
  margin: 4px 0 0;
  color: #cbd5e1;
  font-size: 1.3rem;
}

.ap-wall__queue {
  list-style: none;
  margin: 0;
  padding: 0;
  overflow: hidden;
}

.ap-wall__queue li {
  display: grid;
  grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr) auto;
  gap: 18px;
  align-items: baseline;
  padding: 10px 0;
  border-top: 1px solid rgba(248, 250, 252, 0.12);
  font-size: clamp(1.05rem, 1.7vw, 1.6rem);
}

.ap-wall__queue li.is-held {
  opacity: 0.38;
}

.ap-wall__title {
  font-weight: 700;
}

.ap-wall__wishes {
  align-items: center;
  padding-top: 8px;
  border-top: 1px solid rgba(248, 250, 252, 0.12);
}

.ap-wall__chip {
  display: inline-flex;
  gap: 8px;
  align-items: center;
  max-width: 28ch;
  padding: 6px 10px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.06);
  font-size: 0.95rem;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.ap-wall__chip b {
  color: #fff76a;
}
</style>
