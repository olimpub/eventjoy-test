<template>
  <section class="sl" aria-label="Setlist">
    <header class="sl__head">
      <div>
        <h3>Setlist</h3>
        <p class="sl__sub">{{ queuedCount }} várakozik · a zárolt sor a helyén marad</p>
      </div>
      <div class="sl__head-actions">
        <button
          type="button"
          class="dk-icon"
          aria-label="Frissítés"
          title="Frissítés (a lejátszás nem szakad meg)"
          :disabled="refreshing"
          @click="emit('refresh')"
        >
          <q-icon name="sym_r_refresh" size="22px" :class="{ 'is-spinning': refreshing }" />
        </button>
        <span class="sl__head-sep" aria-hidden="true" />
        <button
          type="button"
          class="dk-btn sl__reset"
          aria-label="Setlist visszaállítása alaphelyzetbe"
          title="Minden szám várakozó, eredeti sorrend (nem töröl)"
          :disabled="!canReset || busy || refreshing"
          @click="emit('reset')"
        >
          <q-icon name="sym_r_restart_alt" size="20px" />
          Reset
        </button>
        <button
          type="button"
          class="dk-icon dk-icon--danger sl__clear"
          aria-label="Setlist törlése"
          title="Setlist törlése"
          :disabled="!canClear || busy || refreshing"
          @click="emit('clear')"
        >
          <q-icon name="sym_r_delete_sweep" size="22px" />
        </button>
        <button type="button" class="dk-btn dk-btn--accent" :disabled="busy" @click="emit('add')">
          <q-icon name="sym_r_add" size="20px" />
          Hozzáadás
        </button>
      </div>
    </header>

    <TransitionGroup name="sl-row" tag="div" class="sl__list">
      <article
        v-for="(item, index) in rows"
        :key="item.Id"
        class="sl-row"
        :class="{
          'is-playing': item.Status === 'Playing',
          'is-held': item.Status === 'Held',
          'is-locked': item.Locked,
          'is-done': item.Status === 'Played' || item.Status === 'Skipped',
        }"
      >
        <span class="sl-row__idx" aria-hidden="true">
          <span v-if="item.Status === 'Playing'" class="sl-eq"><i /><i /><i /></span>
          <template v-else>{{ index + 1 }}</template>
        </span>

        <div class="sl-row__main">
          <p class="sl-row__title" :title="trackLine(item)">{{ trackLine(item) }}</p>
          <div class="sl-row__meta">
            <span class="ap-source" :class="sourceClass(item.SourceType)">{{ sourceBadge(item.SourceType) }}</span>
            <span
              v-if="badgeOf(item)"
              class="sl-audio"
              :class="`is-${badgeOf(item)}`"
              :title="badgeTitle(badgeOf(item))"
              :data-audio-badge="badgeOf(item)"
            >{{ AP_AUDIO_BADGE_LABEL[badgeOf(item)!] }}</span>
            <span v-if="statusText(item)" class="ap-pill">{{ statusText(item) }}</span>
            <span v-if="item.Locked" class="ap-pill"><q-icon name="sym_r_lock" size="12px" /> Zárolt</span>
            <span class="sl-react" :aria-label="`${item.LikeCount} tetszik, ${item.DislikeCount} nem tetszik`">
              <span class="sl-react__chip is-like"><q-icon name="sym_r_thumb_up" size="14px" />{{ item.LikeCount }}</span>
              <span class="sl-react__chip is-dislike"><q-icon name="sym_r_thumb_down" size="14px" />{{ item.DislikeCount }}</span>
            </span>
          </div>
        </div>

        <div class="sl-row__actions">
          <button
            type="button"
            class="dk-icon sl-move-edge"
            aria-label="Ugrás a lista elejére"
            title="Ugrás a lista elejére"
            :disabled="busy || !canMoveEdge(item, 'start')"
            @click="emit('moveEdge', item, 'start')"
          >
            <q-icon name="sym_r_keyboard_double_arrow_up" size="24px" />
          </button>
          <div class="sl-move" role="group" aria-label="Sorrend">
            <button
              type="button"
              class="dk-icon"
              aria-label="Fel"
              title="Fel"
              :disabled="busy || !canMove(item, -1)"
              @click="emit('move', item, -1)"
            >
              <q-icon name="sym_r_keyboard_arrow_up" size="22px" />
            </button>
            <button
              type="button"
              class="dk-icon"
              aria-label="Le"
              title="Le"
              :disabled="busy || !canMove(item, 1)"
              @click="emit('move', item, 1)"
            >
              <q-icon name="sym_r_keyboard_arrow_down" size="22px" />
            </button>
          </div>
          <button
            type="button"
            class="dk-icon sl-move-edge"
            aria-label="Ugrás a lista végére"
            title="Ugrás a lista végére"
            :disabled="busy || !canMoveEdge(item, 'end')"
            @click="emit('moveEdge', item, 'end')"
          >
            <q-icon name="sym_r_keyboard_double_arrow_down" size="24px" />
          </button>

          <button
            type="button"
            class="dk-icon dk-icon--danger"
            aria-label="Törlés"
            title="Törlés"
            :disabled="busy || item.Status === 'Playing' || item.Locked"
            @click="emit('delete', item)"
          >
            <q-icon name="sym_r_delete" size="20px" />
          </button>
        </div>
      </article>
    </TransitionGroup>

    <div v-if="!rows.length" class="sl__empty">
      <q-icon name="sym_r_queue_music" size="34px" />
      <p>A setlist üres.</p>
      <button type="button" class="dk-btn dk-btn--accent" :disabled="busy" @click="emit('add')">
        <q-icon name="sym_r_add" size="20px" />
        Szám hozzáadása
      </button>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { decodeDisplayText } from 'src/utils/appVersions';
import {
  AP_AUDIO_BADGE_LABEL,
  edgeMovableId,
  isMovableRow,
  neighborMovableId,
  type ApAudioBadge,
} from 'src/modules/afterparty/apState';
import { AP_SOURCE_BADGE, type ApSetlistItem, type ApSourceType } from 'src/modules/afterparty/types';

const props = defineProps<{
  /** SortOrder szerint rendezett setlist */
  rows: ApSetlistItem[];
  /** Tétel Id → hangállapot-jelvény (apState.itemAudioBadge); hiányzó / null = nincs jelvény. */
  audioBadges?: Record<number, ApAudioBadge | null>;
  busy?: boolean;
  /** Csendes újratöltés folyamatban (forgó ikon, tiltott gomb). */
  refreshing?: boolean;
  /** Van setlist / előzmény / most szóló tétel – a teljes törlés gomb engedélyezése. */
  canClear?: boolean;
  /** Van legalább egy setlist tétel – a visszaállítás gomb engedélyezése. */
  canReset?: boolean;
}>();

const emit = defineEmits<{
  add: [];
  refresh: [];
  reset: [];
  clear: [];
  delete: [item: ApSetlistItem];
  move: [item: ApSetlistItem, direction: -1 | 1];
  moveEdge: [item: ApSetlistItem, edge: 'start' | 'end'];
}>();

const queuedCount = computed(() => props.rows.filter((row) => row.Status === 'Queued' || row.Status === 'Held').length);

/** "Előadó: Cím" – a megjelenítés mindig dekódolt szöveg. */
function trackLine(item: ApSetlistItem): string {
  const artist = decodeDisplayText(item.Artist || '').trim();
  const title = decodeDisplayText(item.Title || '').trim() || 'Névtelen szám';
  return artist ? `${artist}: ${title}` : title;
}

function sourceBadge(source: ApSourceType): string {
  return AP_SOURCE_BADGE[source] || source;
}

function sourceClass(source: ApSourceType): string {
  if (source === 'Spotify') return 'is-spotify';
  if (source === 'YouTube') return 'is-youtube';
  if (source === 'Text') return 'is-text';
  if (source === 'Local') return 'is-local';
  return '';
}

function statusText(item: ApSetlistItem): string {
  switch (item.Status) {
    case 'Playing': return 'Szól';
    case 'Held': return 'Hold';
    case 'Played': return 'Lejátszva';
    case 'Skipped': return 'Kihagyva';
    default: return '';
  }
}

function isDone(item: ApSetlistItem): boolean {
  return item.Status === 'Played' || item.Status === 'Skipped';
}

/** Hangjelvény csak várakozó / hold / szóló soron (a lejátszott / átugrott soron nincs). */
function badgeOf(item: ApSetlistItem): ApAudioBadge | null {
  if (isDone(item)) return null;
  return props.audioBadges?.[item.Id] ?? null;
}

function badgeTitle(badge: ApAudioBadge | null): string {
  switch (badge) {
    case 'ready': return 'A hang lejátszható, a betöltés indításkor történik.';
    case 'prefetched': return 'A hang előre letöltve / a decken betöltve – azonnal indítható.';
    case 'awaiting': return 'A hangfájl még nincs feltöltve; a lokális audio worker pár percen belül letölti. Addig nem játszható.';
    case 'none': return 'Ehhez a tételhez nincs lejátszható hangforrás.';
    case 'error': return 'A deck hibát jelzett erre a tételre – a keverőpulton az „Újra” gombbal próbálható újra.';
    default: return '';
  }
}

function canMove(item: ApSetlistItem, direction: -1 | 1): boolean {
  return isMovableRow(item) && neighborMovableId(props.rows, item.Id, direction) != null;
}

function canMoveEdge(item: ApSetlistItem, edge: 'start' | 'end'): boolean {
  if (!isMovableRow(item)) return false;
  const targetId = edgeMovableId(props.rows, edge);
  return targetId != null && targetId !== item.Id;
}
</script>

<style scoped>
.sl {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
}

.sl__head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.sl__head-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
}

.sl__head-sep {
  width: 1px;
  height: 28px;
  margin: 0 2px;
  background: var(--ap-line);
  flex-shrink: 0;
}

.sl__reset {
  min-height: 44px;
  border-color: rgba(245, 158, 11, 0.55);
  background: rgba(245, 158, 11, 0.08);
  color: #fbbf24;
  box-shadow: none;
}

.sl__reset:not(:disabled):hover {
  border-color: rgba(251, 191, 36, 0.85);
  background: rgba(245, 158, 11, 0.16);
  box-shadow: 0 4px 14px rgba(245, 158, 11, 0.18);
}

.sl__clear {
  width: 44px;
  height: 44px;
  min-width: 44px;
  min-height: 44px;
}

.sl__head .is-spinning {
  animation: sl-spin 0.8s linear infinite;
}

@keyframes sl-spin {
  to {
    transform: rotate(360deg);
  }
}

.sl__head h3 {
  margin: 0;
  font-size: 1.15rem;
}

.sl__sub {
  margin: 2px 0 0;
  color: var(--ap-muted);
  font-size: 0.76rem;
}

.sl__list {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.sl-row {
  position: relative;
  display: grid;
  grid-template-columns: 30px minmax(0, 1fr) auto;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
  border-radius: 16px;
  border: 1px solid var(--ap-line);
  background:
    linear-gradient(180deg, rgba(255, 255, 255, 0.035), rgba(255, 255, 255, 0) 60%),
    rgba(7, 11, 20, 0.5);
  transition: border-color 0.18s ease, background 0.18s ease, box-shadow 0.18s ease, opacity 0.18s ease;
}

.sl-row.is-playing {
  border-color: rgba(245, 185, 66, 0.6);
  background:
    linear-gradient(120deg, rgba(245, 185, 66, 0.16), rgba(14, 165, 233, 0.1) 60%, rgba(7, 11, 20, 0.55));
  box-shadow:
    0 0 0 1px rgba(255, 247, 106, 0.14),
    0 10px 28px rgba(245, 185, 66, 0.14);
}

.sl-row.is-playing::before {
  content: '';
  position: absolute;
  left: 0;
  top: 10px;
  bottom: 10px;
  width: 3px;
  border-radius: 0 3px 3px 0;
  background: linear-gradient(180deg, var(--ap-gold-soft), var(--ap-gold));
  box-shadow: 0 0 10px var(--ap-gold);
}

.sl-row.is-held {
  opacity: 0.66;
}

.sl-row.is-done {
  opacity: 0.45;
}

.sl-row.is-locked {
  border-style: dashed;
}

.sl-row__idx {
  display: grid;
  place-items: center;
  height: 28px;
  border-radius: 8px;
  background: rgba(0, 0, 0, 0.32);
  color: var(--ap-muted);
  font-size: 0.78rem;
  font-weight: 800;
  font-variant-numeric: tabular-nums;
}

.sl-row.is-playing .sl-row__idx {
  color: var(--ap-gold-soft);
  background: rgba(245, 185, 66, 0.14);
}

.sl-eq {
  display: inline-flex;
  align-items: flex-end;
  gap: 2px;
  height: 14px;
}

.sl-eq i {
  width: 3px;
  height: 100%;
  border-radius: 2px;
  background: currentColor;
  transform-origin: bottom;
  animation: sl-eq 0.9s ease-in-out infinite;
}
.sl-eq i:nth-child(2) { animation-delay: -0.3s; }
.sl-eq i:nth-child(3) { animation-delay: -0.6s; }

@keyframes sl-eq {
  0%, 100% { transform: scaleY(0.3); }
  50% { transform: scaleY(1); }
}

.sl-row__main {
  min-width: 0;
}

.sl-row__title {
  margin: 0;
  overflow: hidden;
  font-size: 0.95rem;
  font-weight: 700;
  line-height: 1.25;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.sl-row__meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin-top: 5px;
}

/* Hangállapot-jelvény: kicsi, kontrasztos (sötét háttéren világos szöveg + színes keret). */
.sl-audio {
  display: inline-flex;
  align-items: center;
  min-height: 22px;
  padding: 0 8px;
  border-radius: 999px;
  border: 1px solid transparent;
  font-size: 0.72rem;
  font-weight: 800;
  letter-spacing: 0.02em;
  white-space: nowrap;
  cursor: default;
}
.sl-audio.is-ready { color: #86efac; border-color: rgba(74, 222, 128, 0.55); background: rgba(22, 101, 52, 0.35); }
.sl-audio.is-prefetched { color: #67e8f9; border-color: rgba(34, 211, 238, 0.6); background: rgba(14, 116, 144, 0.38); }
.sl-audio.is-awaiting { color: #fde68a; border-color: rgba(251, 191, 36, 0.6); background: rgba(146, 64, 14, 0.4); }
.sl-audio.is-none { color: #e2e8f0; border-color: rgba(148, 163, 184, 0.6); background: rgba(51, 65, 85, 0.6); }
.sl-audio.is-error { color: #fecdd3; border-color: rgba(251, 113, 133, 0.7); background: rgba(159, 18, 57, 0.5); }

.sl-react {
  display: inline-flex;
  gap: 4px;
  margin-left: auto;
}

/* Csak olvasható számláló – nem gomb (a reakció a közönségé). */
.sl-react__chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-height: 22px;
  padding: 0 8px;
  border-radius: 999px;
  border: 1px solid transparent;
  background: rgba(255, 255, 255, 0.04);
  font-size: 0.72rem;
  font-weight: 800;
  font-variant-numeric: tabular-nums;
  cursor: default;
  user-select: none;
}
.sl-react__chip.is-like { color: var(--ap-like); border-color: rgba(52, 211, 153, 0.22); }
.sl-react__chip.is-dislike { color: var(--ap-dislike); border-color: rgba(251, 113, 133, 0.22); }

.sl-row__actions {
  display: flex;
  align-items: center;
  gap: 4px;
}

.sl-move-edge {
  width: 44px;
  height: 44px;
  min-width: 44px;
  min-height: 44px;
  flex-shrink: 0;
}

.sl-move {
  display: flex;
  flex-direction: column;
  margin-right: 4px;
  border-radius: 12px;
  border: 1px solid var(--ap-line);
  background: rgba(0, 0, 0, 0.25);
  overflow: hidden;
}

.sl-move .dk-icon {
  width: 36px;
  height: 22px;
  min-height: 22px;
  min-width: 36px;
  border: 0;
  border-radius: 0;
  background: transparent;
}

.sl-move .dk-icon:first-child {
  border-bottom: 1px solid var(--ap-line);
}

.sl__empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 26px 12px;
  border: 1px dashed var(--ap-line);
  border-radius: 16px;
  color: var(--ap-muted);
  text-align: center;
}

.sl__empty p {
  margin: 0;
}

.sl-row-move,
.sl-row-enter-active,
.sl-row-leave-active {
  transition: transform 0.22s ease, opacity 0.22s ease;
}
.sl-row-enter-from,
.sl-row-leave-to {
  opacity: 0;
  transform: translateY(-6px);
}
.sl-row-leave-active {
  position: absolute;
  left: 0;
  right: 0;
}

/* Keskeny kijelző: a műveletek a cím alá kerülnek. */
@media (max-width: 760px) {
  .sl-row {
    grid-template-columns: 30px minmax(0, 1fr);
  }
  .sl-row__actions {
    grid-column: 1 / -1;
    flex-wrap: wrap;
    justify-content: flex-end;
  }
}

@media (prefers-reduced-motion: reduce) {
  .sl-eq i { animation: none; transform: scaleY(0.7); }
  .sl__head .is-spinning { animation: none; }
  .sl-row-move, .sl-row-enter-active, .sl-row-leave-active { transition: none; }
}
</style>
