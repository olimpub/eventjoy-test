<template>
  <div class="ap-scope ap-floor">
    <header class="ap-floor__bar">
      <button type="button" class="ap-touch ap-icon-btn" aria-label="Vissza" @click="goBack">
        <q-icon name="sym_r_arrow_back" size="22px" />
      </button>
      <div>
        <p class="ap-kicker">Afterparty</p>
        <h1>Tánctér</h1>
      </div>
    </header>

    <p v-if="store.loading && !store.loaded" class="ap-floor__wait">Betöltés…</p>
    <p v-else-if="store.error && !store.session" class="ap-floor__wait">{{ store.error }}</p>
    <section v-else-if="waiting" class="ap-floor__wait">
      <p class="ap-kicker">Várakozás</p>
      <h2>A DJ még készíti a listát</h2>
      <p>Amint a buli élőre vált, itt szavazhatsz és kívánhatsz.</p>
    </section>

    <template v-else>
      <p v-if="store.status === 'Paused'" class="ap-banner">Szünet — a szavazás és a kívánság most zárva.</p>
      <p v-else-if="store.status === 'Ended'" class="ap-banner">Az afterparty véget ért.</p>

      <section class="ap-now ap-now--hero" v-if="store.nowPlaying">
        <p class="ap-kicker">Most szól</p>
        <h2>{{ store.nowPlaying.Title }}</h2>
        <p class="ap-artist">{{ store.nowPlaying.Artist || 'Ismeretlen előadó' }}</p>
        <span class="ap-source" :class="sourceClass(store.nowPlaying.SourceType)">
          {{ sourceLabel(store.nowPlaying.SourceType) }}
        </span>
        <div class="ap-react">
          <button type="button" class="ap-touch ap-react__btn" :class="{ 'is-on': store.nowPlaying.MyReaction === 'Like' }" :disabled="!canReact" @click="react(store.nowPlaying, 'Like')">
            <q-icon name="sym_r_thumb_up" size="22px" />
            <span>{{ store.nowPlaying.LikeCount }}</span>
          </button>
          <button type="button" class="ap-touch ap-react__btn is-down" :class="{ 'is-on': store.nowPlaying.MyReaction === 'Dislike' }" :disabled="!canReact" @click="react(store.nowPlaying, 'Dislike')">
            <q-icon name="sym_r_thumb_down" size="22px" />
            <span>{{ store.nowPlaying.DislikeCount }}</span>
          </button>
        </div>
      </section>
      <section v-else class="ap-now ap-now--hero">
        <p class="ap-kicker">Most szól</p>
        <h2>Nincs aktuális szám</h2>
      </section>

      <section class="ap-block">
        <h3>Következik</h3>
        <p v-if="!upcoming.length" class="ap-muted">A lista itt folytatódik, amint a DJ sorba tesz valamit.</p>
        <article v-for="item in upcoming" :key="item.Id" class="ap-row" :class="{ 'is-held': item.Status === 'Held' }">
          <div class="ap-row__copy">
            <strong>{{ item.Title }}</strong>
            <span>{{ item.Artist || 'Ismeretlen előadó' }}</span>
            <span class="ap-source" :class="sourceClass(item.SourceType)">{{ sourceLabel(item.SourceType) }}</span>
          </div>
          <div class="ap-react">
            <button type="button" class="ap-touch ap-react__btn" :class="{ 'is-on': item.MyReaction === 'Like' }" :disabled="!canReact" @click="react(item, 'Like')">
              <q-icon name="sym_r_thumb_up" size="20px" />
              <span>{{ item.LikeCount }}</span>
            </button>
            <button type="button" class="ap-touch ap-react__btn is-down" :class="{ 'is-on': item.MyReaction === 'Dislike' }" :disabled="!canReact" @click="react(item, 'Dislike')">
              <q-icon name="sym_r_thumb_down" size="20px" />
              <span>{{ item.DislikeCount }}</span>
            </button>
          </div>
        </article>
      </section>

      <section class="ap-block">
        <div class="ap-block__head">
          <h3>Kívánság</h3>
          <span class="ap-count">{{ store.myWishCount }} / {{ wishLimitLabel }}</span>
        </div>
        <form v-if="canCompose" class="ap-compose" @submit.prevent="submitWish">
          <textarea v-model="wishText" rows="2" maxlength="500" placeholder="Szöveg, vagy Spotify / YouTube link" :disabled="busy" />
          <button type="submit" class="ap-touch ap-send" :disabled="busy || !wishText.trim()">Küldés</button>
        </form>
        <p v-else-if="store.session && !store.session.AllowWishes" class="ap-muted">A kívánságok most zárva vannak.</p>
        <p v-else-if="wishLimitReached" class="ap-muted">Elérted a kívánságkeretet.</p>
        <p v-if="duplicateNote" class="ap-banner">{{ duplicateNote }}</p>

        <article
          v-for="wish in store.wishes"
          :id="'ap-wish-' + wish.Id"
          :key="wish.Id"
          class="ap-wish"
          :class="{ 'is-hot': store.highlightWishId === wish.Id }"
        >
          <div>
            <strong>{{ wishTitle(wish) }}</strong>
            <span>{{ wish.TrackArtist || wish.RequestedByName || 'Valaki' }}</span>
            <span class="ap-source" :class="sourceClass(wish.SourceType)">{{ sourceLabel(wish.SourceType) }}</span>
          </div>
          <button
            type="button"
            class="ap-touch ap-vote"
            :class="{ 'is-on': wish.MyVote }"
            :disabled="!canVote(wish) || busy"
            @click="vote(wish)"
          >
            <q-icon name="sym_r_arrow_upward" size="20px" />
            <span>{{ wish.VoteCount }}</span>
          </button>
        </article>
        <p v-if="!store.wishes.length" class="ap-muted">Még nincs nyitott kívánság.</p>
      </section>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { connectToEventLive } from 'src/services/signalrService';
import { nullableNumericId } from 'src/utils/apiPayload';
import { ApDuplicateWishError } from 'src/modules/afterparty/apApi';
import { useApResync } from 'src/modules/afterparty/useApResync';
import { AP_SOURCE_LABEL, audienceCanMutate, type ApReactionValue, type ApSourceType, type ApWish } from 'src/modules/afterparty/types';
import { wishLabel } from 'src/modules/afterparty/apState';
import { useAfterpartyStore } from 'src/stores/afterparty';
import 'src/modules/afterparty/theme.css';

const route = useRoute();
const router = useRouter();
const store = useAfterpartyStore();
const eventId = computed(() => nullableNumericId(route.params.id));
const wishText = ref('');
const busy = ref(false);
const duplicateNote = ref('');

const waiting = computed(() => !store.session || store.status === 'Draft');
const live = computed(() => audienceCanMutate(store.status));
const canReact = computed(() => live.value && store.session?.AllowReactions !== false);
const wishLimitReached = computed(() => {
  const max = store.session?.MaxWishesPerUser ?? 0;
  return max > 0 && store.myWishCount >= max;
});
const wishLimitLabel = computed(() => {
  const max = store.session?.MaxWishesPerUser ?? 0;
  return max > 0 ? String(max) : '∞';
});
const canCompose = computed(
  () => live.value && store.session?.AllowWishes !== false && !wishLimitReached.value
);
const upcoming = computed(() =>
  store.setlist.filter((item) => item.Status === 'Queued' || item.Status === 'Held')
);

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

function canVote(wish: ApWish) {
  return live.value && store.session?.AllowWishVotes !== false && wish.CanVote;
}

function goBack() {
  const id = eventId.value;
  if (id == null) {
    void router.push({ name: 'my_events' });
    return;
  }
  void router.push({ name: 'event_details', params: { id } });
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
  try {
    await connectToEventLive({
      eventId: id,
      eventUserId: null,
      roleName: 'participant',
      apChannels: true,
      apRole: 'audience',
    });
  } catch (error) {
    console.error('Afterparty tánctér SignalR:', error);
  }
}

const { markFresh } = useApResync(eventId, () => {
  const id = eventId.value;
  if (id == null) return;
  void store.load(id, { silent: true }).catch(() => undefined);
});

async function react(item: { Id: number; MyReaction: ApReactionValue | null }, value: ApReactionValue) {
  if (!canReact.value || busy.value) return;
  busy.value = true;
  try {
    const next = item.MyReaction === value ? null : value;
    await store.change('Ap.SetReaction', { SetlistItemId: item.Id, Value: next });
  } catch {
    /* a toast a hívásban készül */
  } finally {
    busy.value = false;
  }
}

async function submitWish() {
  const query = wishText.value.trim();
  if (!query || !canCompose.value || busy.value) return;
  busy.value = true;
  duplicateNote.value = '';
  try {
    await store.change('Ap.SubmitWish', { Query: query });
    wishText.value = '';
  } catch (error) {
    if (error instanceof ApDuplicateWishError) {
      store.highlightWishId = error.existingWishId;
      duplicateNote.value = 'Ez a szám már a nyitott kívánságok között van. Szavazz rá.';
      await nextTick();
      document.getElementById(`ap-wish-${error.existingWishId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  } finally {
    busy.value = false;
  }
}

async function vote(wish: ApWish) {
  if (!canVote(wish) || busy.value) return;
  busy.value = true;
  try {
    await store.change('Ap.ToggleWishVote', { WishId: wish.Id });
  } catch {
    /* toast */
  } finally {
    busy.value = false;
  }
}

onMounted(() => {
  void boot();
});
</script>

<style scoped>
.ap-floor {
  box-sizing: border-box;
  max-width: 520px;
  margin: 0 auto;
  padding: calc(12px + env(safe-area-inset-top)) calc(16px + env(safe-area-inset-right))
    calc(28px + env(safe-area-inset-bottom)) calc(16px + env(safe-area-inset-left));
}

.ap-floor__bar {
  display: flex;
  align-items: center;
  gap: 12px;
}

.ap-floor__bar h1,
.ap-now h2,
.ap-floor__wait h2 {
  margin: 0;
  font-size: 1.55rem;
  line-height: 1.15;
  letter-spacing: -0.03em;
}

.ap-icon-btn,
.ap-send,
.ap-vote,
.ap-react__btn {
  border: 1px solid var(--ap-line);
  border-radius: 14px;
  background: rgba(255, 255, 255, 0.04);
  color: var(--ap-ink);
}

.ap-floor__wait,
.ap-now,
.ap-block,
.ap-banner {
  margin-top: 18px;
}

.ap-floor__wait,
.ap-now,
.ap-block {
  padding: 18px;
  border: 1px solid var(--ap-line);
  border-radius: 22px;
  background: rgba(16, 25, 43, 0.88);
}

.ap-artist,
.ap-muted,
.ap-row__copy span,
.ap-wish span {
  color: var(--ap-muted);
}

.ap-artist,
.ap-muted {
  margin: 6px 0 10px;
}

.ap-banner {
  padding: 12px 14px;
  border-radius: 14px;
  background: rgba(255, 247, 106, 0.12);
  color: var(--ap-gold);
  font-weight: 650;
}

.ap-react {
  display: flex;
  gap: 10px;
  margin-top: 14px;
}

.ap-react__btn,
.ap-vote,
.ap-send {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-width: 44px;
  min-height: 44px;
  padding: 0 16px;
  font-weight: 700;
}

.ap-react__btn {
  flex: 1;
  max-width: 160px;
}

.ap-react__btn.is-on {
  background: rgba(52, 211, 153, 0.18);
  color: var(--ap-like);
  border-color: rgba(52, 211, 153, 0.45);
}

.ap-react__btn.is-down.is-on {
  background: rgba(251, 113, 133, 0.16);
  color: var(--ap-dislike);
  border-color: rgba(251, 113, 133, 0.45);
}

.ap-react__btn:disabled,
.ap-vote:disabled,
.ap-send:disabled {
  opacity: 0.45;
}

.ap-block h3 {
  margin: 0 0 12px;
  font-size: 0.95rem;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}

.ap-block__head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
}

.ap-count {
  color: var(--ap-gold);
  font-weight: 700;
}

.ap-row,
.ap-wish {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 0;
  border-top: 1px solid var(--ap-line);
}

.ap-row.is-held {
  opacity: 0.55;
}

.ap-row__copy,
.ap-wish div {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}

.ap-row__copy strong,
.ap-wish strong {
  font-size: 1.02rem;
}

.ap-compose {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.ap-compose textarea {
  width: 100%;
  box-sizing: border-box;
  min-height: 76px;
  padding: 12px;
  border: 1px solid var(--ap-line);
  border-radius: 14px;
  background: rgba(7, 11, 20, 0.55);
  color: var(--ap-ink);
  font-size: 1rem;
  resize: vertical;
}

.ap-send {
  background: linear-gradient(90deg, rgba(14, 165, 233, 0.95), rgba(20, 184, 166, 0.95));
  border: 0;
}

.ap-vote.is-on {
  background: rgba(14, 165, 233, 0.2);
  color: #7dd3fc;
}

.ap-wish.is-hot {
  outline: 2px solid var(--ap-gold);
  border-radius: 12px;
  padding-inline: 8px;
}
</style>
