<template>
  <section class="ws" aria-label="Kívánságok">
    <header class="ws__head">
      <div>
        <h3>Kívánságok</h3>
        <p class="ws__sub">
          {{ wishes.length }} függő · a szavazat csak jelzés, a sorrendet te döntöd el
        </p>
      </div>
    </header>

    <TransitionGroup name="ws-row" tag="div" class="ws__list">
      <article v-for="wish in wishes" :key="wish.Id" class="ws-row">
        <div class="ws-row__main">
          <p class="ws-row__title" :title="titleOf(wish)">{{ titleOf(wish) }}</p>
          <div class="ws-row__meta">
            <span class="ws-row__by">{{ wish.RequestedByName || 'Valaki' }}</span>
            <span class="ws-votes" :aria-label="`${wish.VoteCount} szavazat`">
              <q-icon name="sym_r_thumb_up" size="14px" />{{ wish.VoteCount }}
            </span>
          </div>
          <div class="ws-row__avail" aria-live="polite">
            <template v-if="stateOf(wish).loading && !stateOf(wish).options.length">
              <span class="ws-avail-note"><q-spinner-dots size="14px" /> Források keresése…</span>
            </template>
            <template v-else-if="stateOf(wish).options.length">
              <span
                v-for="option in stateOf(wish).options"
                :key="option.source"
                class="ap-source"
                :class="sourceClass(option.source)"
                :title="`Elérhető: ${badge(option.source)}`"
              >
                {{ badge(option.source) }}
              </span>
              <span v-if="stateOf(wish).loading" class="ws-avail-note"><q-spinner-dots size="14px" /></span>
            </template>
            <span v-else class="ws-avail-note is-none">
              <q-icon name="sym_r_music_off" size="14px" /> Nincs lejátszható forrás
            </span>
          </div>
        </div>

        <div class="ws-row__actions">
          <button
            type="button"
            class="dk-btn dk-btn--accent"
            :disabled="busy || !stateOf(wish).options.length"
            :title="stateOf(wish).options.length ? 'Hozzáadás a setlisthez' : 'Nincs elérhető forrás'"
            @click="openPicker(wish)"
          >
            <q-icon name="sym_r_playlist_add" size="20px" />
            Setlistre
          </button>
          <button
            type="button"
            class="dk-icon dk-icon--danger"
            aria-label="Elutasít"
            title="Elutasít"
            :disabled="busy"
            @click="emit('reject', wish)"
          >
            <q-icon name="sym_r_close" size="20px" />
          </button>
        </div>
      </article>
    </TransitionGroup>

    <div v-if="!wishes.length" class="ws__empty">
      <q-icon name="sym_r_favorite" size="32px" />
      <p>Nincs függő kívánság.</p>
    </div>

    <!-- Forrásválasztó: csak az elérhető források -->
    <q-dialog v-model="pickerOpen" @hide="pickWish = null">
      <q-card class="ws-pick ap-dialog" flat bordered>
        <p class="ap-kicker">Setlistre</p>
        <h3 class="ws-pick__title">{{ pickWish ? titleOf(pickWish) : '' }}</h3>
        <p class="ws-pick__lead">Válaszd ki, melyik forrásból szóljon a szám.</p>
        <div class="ws-pick__opts">
          <button
            v-for="option in pickOptions"
            :key="option.source"
            type="button"
            class="ws-opt"
            :class="sourceClass(option.source)"
            :disabled="busy"
            @click="choose(option)"
          >
            <q-icon :name="sourceIcon(option.source)" size="26px" />
            <span class="ws-opt__txt">
              <b>{{ badge(option.source) }}</b>
              <small>{{ optionHint(option) }}</small>
            </span>
            <q-icon name="sym_r_chevron_right" size="22px" />
          </button>
        </div>
        <button type="button" class="dk-btn ws-pick__cancel" @click="pickerOpen = false">Mégse</button>
      </q-card>
    </q-dialog>
  </section>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { decodeDisplayText } from 'src/utils/appVersions';
import { wishLabel } from 'src/modules/afterparty/apState';
import type { ApWishAvailability, ApWishSourceOption } from 'src/modules/afterparty/apWishAvailability';
import { AP_SOURCE_BADGE, type ApSourceType, type ApWish } from 'src/modules/afterparty/types';

const props = defineProps<{
  wishes: ApWish[];
  availability: Record<number, ApWishAvailability | undefined>;
  busy?: boolean;
}>();

const emit = defineEmits<{
  reject: [wish: ApWish];
  /** Elfogadás + setlistre a választott forrással. */
  add: [wish: ApWish, option: ApWishSourceOption, availability: ApWishAvailability];
}>();

const EMPTY: ApWishAvailability = { loading: true, resolved: false, options: [], title: '', artist: '' };

const pickerOpen = ref(false);
const pickWish = ref<ApWish | null>(null);

const pickOptions = computed(() => (pickWish.value ? stateOf(pickWish.value).options : []));

function stateOf(wish: ApWish): ApWishAvailability {
  return props.availability[wish.Id] ?? EMPTY;
}

function titleOf(wish: ApWish): string {
  const base = decodeDisplayText(wishLabel(wish));
  const artist = wish.TrackTitle && wish.TrackArtist ? decodeDisplayText(wish.TrackArtist) : '';
  return artist ? `${artist}: ${base}` : base;
}

function badge(source: ApSourceType): string {
  return AP_SOURCE_BADGE[source] || source;
}

function sourceClass(source: ApSourceType): string {
  if (source === 'Spotify') return 'is-spotify';
  if (source === 'YouTube') return 'is-youtube';
  if (source === 'Local') return 'is-local';
  return 'is-text';
}

function sourceIcon(source: ApSourceType): string {
  if (source === 'Local') return 'sym_r_audio_file';
  if (source === 'Spotify') return 'sym_r_graphic_eq';
  return 'sym_r_smart_display';
}

function optionHint(option: ApWishSourceOption): string {
  if (option.source === 'Local') return 'Katalógus MP3 – a deck közvetlenül játssza, tekerhető';
  if (option.source === 'Spotify') return 'Spotify Premium + csatlakozás kell a pulton';
  return 'YouTube Music / YouTube videó a keverőpult előnézetében';
}

function openPicker(wish: ApWish) {
  if (!stateOf(wish).options.length) return;
  pickWish.value = wish;
  pickerOpen.value = true;
}

function choose(option: ApWishSourceOption) {
  const wish = pickWish.value;
  if (!wish) return;
  const state = stateOf(wish);
  pickerOpen.value = false;
  emit('add', wish, option, state);
}
</script>

<style scoped>
.ws {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
}

.ws__head h3 {
  margin: 0;
  font-size: 1.15rem;
}

.ws__sub {
  margin: 2px 0 0;
  color: var(--ap-muted);
  font-size: 0.76rem;
}

.ws__list {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.ws-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 14px;
  border-radius: 16px;
  border: 1px solid var(--ap-line);
  background:
    linear-gradient(180deg, rgba(255, 255, 255, 0.035), rgba(255, 255, 255, 0) 60%),
    rgba(7, 11, 20, 0.5);
}

.ws-row__main {
  display: flex;
  flex-direction: column;
  gap: 5px;
  min-width: 0;
}

.ws-row__title {
  margin: 0;
  overflow: hidden;
  font-size: 0.95rem;
  font-weight: 700;
  line-height: 1.25;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ws-row__meta,
.ws-row__avail {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.ws-row__by {
  color: var(--ap-muted);
  font-size: 0.78rem;
}

/* Csak olvasható szavazat-számláló a DJ-nek. */
.ws-votes {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-height: 22px;
  padding: 0 8px;
  border-radius: 999px;
  border: 1px solid rgba(52, 211, 153, 0.22);
  background: rgba(52, 211, 153, 0.06);
  color: var(--ap-like);
  font-size: 0.74rem;
  font-weight: 800;
  font-variant-numeric: tabular-nums;
  cursor: default;
  user-select: none;
}

.ws-avail-note {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  color: var(--ap-muted);
  font-size: 0.72rem;
}

.ws-avail-note.is-none {
  color: #fda4af;
}

.ws-row__actions {
  display: flex;
  flex: none;
  align-items: center;
  gap: 6px;
}

.ws__empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 26px 12px;
  border: 1px dashed var(--ap-line);
  border-radius: 16px;
  color: var(--ap-muted);
}

.ws__empty p {
  margin: 0;
}

.ws-row-move,
.ws-row-enter-active,
.ws-row-leave-active {
  transition: transform 0.22s ease, opacity 0.22s ease;
}
.ws-row-enter-from,
.ws-row-leave-to {
  opacity: 0;
  transform: translateX(10px);
}
.ws-row-leave-active {
  position: absolute;
  left: 0;
  right: 0;
}

/* picker */
.ws-pick {
  position: relative;
  z-index: 1;
  pointer-events: auto;
  width: min(420px, calc(100vw - 32px));
  padding: 20px 18px 16px;
  font-family: 'Poppins', 'Inter', system-ui, sans-serif;
  border-radius: 22px;
  border: 1px solid rgba(245, 185, 66, 0.3);
  background: rgb(12, 16, 28);
  box-shadow: 0 24px 64px rgba(0, 0, 0, 0.55);
}

.ws-pick__title {
  margin: 4px 0 2px;
  font-size: 1.15rem;
  overflow-wrap: anywhere;
}

.ws-pick__lead {
  margin: 0 0 12px;
  color: var(--ap-muted);
  font-size: 0.85rem;
}

.ws-pick__opts {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.ws-opt {
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 56px;
  padding: 8px 12px;
  border-radius: 14px;
  border: 1px solid var(--ap-line);
  background: rgba(255, 255, 255, 0.04);
  color: var(--ap-ink);
  text-align: left;
  cursor: pointer;
  transition: transform 0.12s ease, border-color 0.15s ease, background 0.15s ease;
}

.ws-opt:not(:disabled):hover {
  background: rgba(255, 255, 255, 0.08);
}

.ws-opt:not(:disabled):active {
  transform: scale(0.98);
}

.ws-opt:disabled {
  opacity: 0.5;
}

.ws-opt__txt {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
}

.ws-opt__txt b {
  font-size: 0.95rem;
}

.ws-opt__txt small {
  color: var(--ap-muted);
  font-size: 0.72rem;
  line-height: 1.3;
}

.ws-opt.is-local { border-color: rgba(255, 247, 106, 0.32); color: var(--ap-gold-soft); }
.ws-opt.is-spotify { border-color: rgba(134, 239, 172, 0.32); color: #86efac; }
.ws-opt.is-youtube { border-color: rgba(253, 164, 175, 0.32); color: #fda4af; }
.ws-opt .ws-opt__txt b { color: inherit; }

.ws-pick__cancel {
  width: 100%;
  margin-top: 12px;
}

@media (max-width: 560px) {
  .ws-row {
    flex-direction: column;
    align-items: stretch;
  }
  .ws-row__actions {
    justify-content: flex-end;
  }
}

@media (prefers-reduced-motion: reduce) {
  .ws-row-move, .ws-row-enter-active, .ws-row-leave-active { transition: none; }
}
</style>
