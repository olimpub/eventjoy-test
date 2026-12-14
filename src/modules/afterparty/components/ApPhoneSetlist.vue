<template>
  <div class="ps">
    <section class="ap-now ap-now--hero ps__now">
      <p class="ap-kicker">Most szól</p>
      <template v-if="store.nowPlaying">
        <h2>{{ store.nowPlaying.Title }}</h2>
        <p class="ps__artist">{{ store.nowPlaying.Artist || 'Ismeretlen előadó' }}</p>
        <div class="ps__react">
          <button
            type="button"
            class="ap-touch ps__btn"
            :class="{ 'is-on': store.nowPlaying.MyReaction === 'Like' }"
            :disabled="!canReact || busyId === store.nowPlaying.Id"
            aria-label="Tetszik"
            @click="react(store.nowPlaying, 'Like')"
          >
            <q-icon name="sym_r_thumb_up" size="24px" />
            <span>{{ store.nowPlaying.LikeCount }}</span>
          </button>
          <button
            type="button"
            class="ap-touch ps__btn is-down"
            :class="{ 'is-on': store.nowPlaying.MyReaction === 'Dislike' }"
            :disabled="!canReact || busyId === store.nowPlaying.Id"
            aria-label="Nem tetszik"
            @click="react(store.nowPlaying, 'Dislike')"
          >
            <q-icon name="sym_r_thumb_down" size="24px" />
            <span>{{ store.nowPlaying.DislikeCount }}</span>
          </button>
        </div>
      </template>
      <template v-else>
        <h2>Hamarosan…</h2>
        <p class="ps__artist">A következő szám mindjárt indul.</p>
      </template>
    </section>

    <section class="ps__block">
      <div class="ps__head">
        <h3>Következik</h3>
        <span v-if="upcomingAll.length" class="ps__count">{{ upcomingAll.length }} szám</span>
      </div>
      <p v-if="!upcoming.length" class="ps__muted">A lista itt folytatódik, amint a DJ sorba tesz valamit.</p>
      <article v-for="(item, index) in upcoming" :key="item.Id" class="ps__row" :class="{ 'is-held': item.Status === 'Held' }">
        <span class="ps__idx">{{ index + 1 }}</span>
        <div class="ps__copy">
          <strong>{{ item.Title }}</strong>
          <span>{{ item.Artist || 'Ismeretlen előadó' }}</span>
          <span v-if="item.Status === 'Held'" class="ps__tag">Tartva</span>
        </div>
        <div class="ps__react ps__react--sm">
          <button
            type="button"
            class="ap-touch ps__btn"
            :class="{ 'is-on': item.MyReaction === 'Like' }"
            :disabled="!canReact || busyId === item.Id"
            aria-label="Tetszik"
            @click="react(item, 'Like')"
          >
            <q-icon name="sym_r_thumb_up" size="20px" />
            <span>{{ item.LikeCount }}</span>
          </button>
          <button
            type="button"
            class="ap-touch ps__btn is-down"
            :class="{ 'is-on': item.MyReaction === 'Dislike' }"
            :disabled="!canReact || busyId === item.Id"
            aria-label="Nem tetszik"
            @click="react(item, 'Dislike')"
          >
            <q-icon name="sym_r_thumb_down" size="20px" />
            <span>{{ item.DislikeCount }}</span>
          </button>
        </div>
      </article>
      <p v-if="hiddenCount > 0" class="ps__muted ps__more">+ még {{ hiddenCount }} szám a listán</p>
    </section>

    <section v-if="played.length" class="ps__block">
      <button type="button" class="ap-touch ps__toggle" :aria-expanded="showPlayed" @click="showPlayed = !showPlayed">
        <span>Lejátszottak ({{ played.length }})</span>
        <q-icon :name="showPlayed ? 'sym_r_expand_less' : 'sym_r_expand_more'" size="24px" />
      </button>
      <template v-if="showPlayed">
        <article v-for="item in played" :key="item.Id" class="ps__row is-played">
          <div class="ps__copy">
            <strong>{{ item.Title }}</strong>
            <span>{{ item.Artist || 'Ismeretlen előadó' }}</span>
          </div>
        </article>
      </template>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { ApRequestError } from 'src/modules/afterparty/apApi';
import type { ApReactionValue, ApSetlistItem } from 'src/modules/afterparty/types';
import { audienceCanMutate } from 'src/modules/afterparty/types';
import { useAfterpartyStore } from 'src/stores/afterparty';

/** A „Következik” blokkban ennyi számot mutatunk. */
const UPCOMING_LIMIT = 10;
const PLAYED_LIMIT = 15;

const emit = defineEmits<{ authExpired: [] }>();

const store = useAfterpartyStore();
const busyId = ref<number | null>(null);
const showPlayed = ref(false);

const canReact = computed(() => audienceCanMutate(store.status) && store.session?.AllowReactions !== false);

const upcomingAll = computed(() =>
  store.setlist
    .filter((item) => item.Status === 'Queued' || item.Status === 'Held')
    .slice()
    .sort((a, b) => a.SortOrder - b.SortOrder)
);
const upcoming = computed(() => upcomingAll.value.slice(0, UPCOMING_LIMIT));
const hiddenCount = computed(() => Math.max(0, upcomingAll.value.length - UPCOMING_LIMIT));
const played = computed(() => store.recentlyPlayed.slice(0, PLAYED_LIMIT));

async function react(item: ApSetlistItem, value: ApReactionValue) {
  if (!canReact.value || busyId.value != null) return;
  busyId.value = item.Id;
  try {
    const next = item.MyReaction === value ? null : value;
    await store.change('Ap.SetReaction', { SetlistItemId: item.Id, Value: next });
  } catch (error) {
    if (error instanceof ApRequestError && error.status === 401) emit('authExpired');
    /* egyéb hibánál a toast már megjelent */
  } finally {
    busyId.value = null;
  }
}
</script>

<style scoped>
.ps {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.ps__now,
.ps__block {
  padding: 18px;
  border: 1px solid var(--ap-line);
  border-radius: 22px;
  background: rgba(16, 25, 43, 0.88);
}

.ps__now.ap-now--hero {
  background: linear-gradient(160deg, rgba(245, 185, 66, 0.12), rgba(14, 165, 233, 0.08) 42%, rgba(12, 16, 28, 0.94));
}

.ps__now h2 {
  margin: 4px 0 0;
  font-size: clamp(1.5rem, 6vw, 1.9rem);
  line-height: 1.12;
  overflow-wrap: anywhere;
}

.ps__artist {
  margin: 6px 0 0;
  color: var(--ap-muted);
}

.ps__head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  margin-bottom: 6px;
}

.ps__head h3,
.ps__toggle span {
  margin: 0;
  font-size: 0.95rem;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}

.ps__count {
  color: var(--ap-gold);
  font-weight: 700;
  font-size: 0.85rem;
}

.ps__muted {
  margin: 8px 0 0;
  color: var(--ap-muted);
  font-size: 0.95rem;
}

.ps__more {
  text-align: center;
}

.ps__row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 0;
  border-top: 1px solid var(--ap-line);
}

.ps__row.is-held {
  opacity: 0.55;
}

.ps__row.is-played {
  opacity: 0.6;
}

.ps__idx {
  min-width: 1.4em;
  color: var(--ap-gold);
  font-weight: 800;
  text-align: center;
}

.ps__copy {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.ps__copy strong {
  font-size: 1.02rem;
  overflow-wrap: anywhere;
}

.ps__copy span {
  color: var(--ap-muted);
  font-size: 0.9rem;
  overflow-wrap: anywhere;
}

.ps__tag {
  align-self: flex-start;
  padding: 1px 8px;
  border-radius: 999px;
  background: rgba(255, 247, 106, 0.12);
  color: var(--ap-gold-soft) !important;
  font-size: 0.7rem !important;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.06em;
}

.ps__react {
  display: flex;
  gap: 10px;
  margin-top: 14px;
}

.ps__react--sm {
  margin-top: 0;
  gap: 8px;
}

.ps__btn {
  flex: 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-width: 52px;
  min-height: 48px;
  padding: 0 14px;
  border: 1px solid var(--ap-line);
  border-radius: 14px;
  background: rgba(255, 255, 255, 0.05);
  color: var(--ap-ink);
  font-weight: 700;
  font-size: 1rem;
  cursor: pointer;
  transition: transform 0.12s ease, background 0.12s ease, border-color 0.12s ease;
}

.ps__react--sm .ps__btn {
  flex: 0 0 auto;
  min-height: 46px;
}

.ps__btn:not(:disabled):active {
  transform: scale(0.96);
}

.ps__btn.is-on {
  background: rgba(52, 211, 153, 0.18);
  color: var(--ap-like);
  border-color: rgba(52, 211, 153, 0.45);
}

.ps__btn.is-down.is-on {
  background: rgba(251, 113, 133, 0.16);
  color: var(--ap-dislike);
  border-color: rgba(251, 113, 133, 0.45);
}

.ps__btn:disabled {
  opacity: 0.45;
}

.ps__toggle {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--ap-ink);
  cursor: pointer;
}
</style>
