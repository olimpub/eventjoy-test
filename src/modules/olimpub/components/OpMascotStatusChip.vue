<template>
  <div
    v-if="hasTeam"
    class="op-mascot-chip"
    role="status"
    :class="[
      chipClass,
      { 'is-compact': compact, 'is-tappable': tapRevealActions && status === 'ready', 'is-actions-open': actionsOpen },
    ]"
    :aria-label="ariaLabel"
    :tabindex="tapRevealActions && status === 'ready' ? 0 : undefined"
    @click="onChipTap"
    @keydown.enter.prevent="onChipTap"
    @keydown.space.prevent="onChipTap"
  >
    <div class="op-mascot-chip__row">
      <template v-if="status === 'ready'">
        <q-icon name="check_circle" size="16px" class="op-mascot-chip__icon op-mascot-chip__icon--ok" />
        <span class="op-mascot-chip__text">Animációk betöltve</span>
        <button
          v-if="tapRevealActions && actionsOpen"
          type="button"
          class="op-mascot-chip__btn"
          aria-label="Plüss animációk újratöltése"
          @click.stop="$emit('download')"
        >
          Letöltés
        </button>
      </template>

      <template v-else-if="status === 'partial'">
        <q-icon name="warning" size="16px" class="op-mascot-chip__icon op-mascot-chip__icon--warn" />
        <span class="op-mascot-chip__text">Animációk részben</span>
        <button
          type="button"
          class="op-mascot-chip__btn"
          aria-label="Plüss animációk letöltése"
          @click="$emit('download')"
        >
          Letöltés
        </button>
      </template>

      <template v-else-if="status === 'loading'">
        <span class="op-mascot-chip__text">
          Animációk töltődnek
          <template v-if="total > 0">{{ done }}/{{ total }}</template>
        </span>
      </template>

      <template v-else-if="status === 'error'">
        <span class="op-mascot-chip__text">Animációk nem töltöttek be</span>
        <button
          type="button"
          class="op-mascot-chip__btn"
          aria-label="Plüss animációk letöltése"
          @click="$emit('download')"
        >
          Letöltés
        </button>
      </template>

      <template v-else>
        <span class="op-mascot-chip__text">Animációk nincsenek letöltve</span>
        <button
          type="button"
          class="op-mascot-chip__btn"
          aria-label="Plüss animációk letöltése"
          @click="$emit('download')"
        >
          Letöltés
        </button>
      </template>

      <span v-if="playbackLabel" class="op-mascot-chip__playback">{{ playbackLabel }}</span>
    </div>

    <q-linear-progress
      v-if="status === 'loading'"
      class="op-mascot-chip__progress"
      :indeterminate="total < 1"
      :value="ratio"
      color="amber-5"
      track-color="grey-9"
      rounded
      size="4px"
      aria-hidden="true"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { OpMascotPlaybackOutcome } from './OpMascotVideo.vue';
import type { OpMascotPackStatusExtended } from '../useOpMascotPack';

const props = withDefaults(
  defineProps<{
    status: OpMascotPackStatusExtended;
    done: number;
    total: number;
    ratio: number;
    hasTeam: boolean;
    compact?: boolean;
    lastPlayback?: { outcome: OpMascotPlaybackOutcome; reason?: string } | null;
    /** Ready állapotban: érintésre megjelenik a letöltés / újratöltés gomb. */
    tapRevealActions?: boolean;
  }>(),
  { compact: false, lastPlayback: null, tapRevealActions: false }
);

const actionsOpen = ref(false);

watch(
  () => props.status,
  () => {
    actionsOpen.value = false;
  }
);

function onChipTap(ev?: Event) {
  if (!props.tapRevealActions || props.status !== 'ready') return;
  if (ev?.target && (ev.target as HTMLElement).closest('.op-mascot-chip__btn')) return;
  actionsOpen.value = !actionsOpen.value;
}

defineEmits<{
  download: [];
}>();

const chipClass = computed(() => ({
  'is-ready': props.status === 'ready',
  'is-partial': props.status === 'partial',
  'is-loading': props.status === 'loading',
  'is-error': props.status === 'error',
  'is-idle': props.status === 'idle',
}));

const playbackLabel = computed(() => {
  const row = props.lastPlayback;
  if (!row) return '';
  switch (row.outcome) {
    case 'playing':
      return '▶ lejátszva';
    case 'blocked':
      return '⚠ blokkolva — koppints';
    case 'error':
      return '⚠ videó hiba';
    case 'poster-only':
      return 'csak állókép (nincs klip)';
    default:
      return '';
  }
});

const ariaLabel = computed(() => {
  const play = playbackLabel.value;
  const playNote = play ? ` ${play}` : '';
  switch (props.status) {
    case 'ready':
      return `Plüss animációk betöltve.${playNote}`;
    case 'partial':
      return `Plüss animációk részben letöltve, letöltés újrapróbáláshoz.${playNote}`;
    case 'loading':
      return props.total > 0
        ? `Plüss animációk töltődnek, ${props.done} a ${props.total}-ból.${playNote}`
        : `Plüss animációk töltődnek.${playNote}`;
    case 'error':
      return `Plüss animációk nem töltöttek be, letöltés újrapróbáláshoz.${playNote}`;
    default:
      return `Plüss animációk nincsenek letöltve, letöltés indítása.${playNote}`;
  }
});
</script>

<style scoped>
.op-mascot-chip {
  flex: 1 1 120px;
  min-width: 0;
  max-width: 100%;
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 6px 10px;
  border-radius: 9999px;
  border: 1px solid rgba(148, 163, 184, 0.35);
  background: rgba(0, 0, 0, 0.22);
  font-size: 11px;
  font-weight: 700;
  line-height: 1.25;
  color: rgba(255, 248, 242, 0.88);
}

.op-mascot-chip.is-compact {
  flex: 1 1 auto;
  font-size: 10px;
  padding: 5px 8px;
  border-radius: 12px;
}

.op-mascot-chip__row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 8px;
  min-width: 0;
}

.op-mascot-chip.is-ready {
  border-color: rgba(74, 222, 128, 0.45);
  background: rgba(74, 222, 128, 0.1);
}

.op-mascot-chip.is-tappable {
  cursor: pointer;
}

.op-mascot-chip.is-actions-open.is-ready {
  border-radius: 14px;
}

.op-mascot-chip.is-partial {
  border-color: rgba(245, 185, 66, 0.5);
  background: rgba(245, 185, 66, 0.12);
}

.op-mascot-chip.is-loading {
  border-color: rgba(245, 185, 66, 0.4);
  background: rgba(245, 185, 66, 0.08);
  border-radius: 14px;
  padding: 8px 10px;
}

.op-mascot-chip.is-compact.is-loading {
  padding: 6px 8px;
}

.op-mascot-chip.is-error {
  border-color: rgba(251, 113, 133, 0.45);
  background: rgba(251, 113, 133, 0.12);
}

.op-mascot-chip.is-idle {
  border-color: rgba(245, 185, 66, 0.35);
  background: rgba(245, 185, 66, 0.06);
}

.op-mascot-chip__icon--ok {
  color: #4ade80;
  flex: none;
}

.op-mascot-chip__icon--warn {
  color: #f5b942;
  flex: none;
}

.op-mascot-chip__text {
  min-width: 0;
  flex: 0 1 auto;
}

.op-mascot-chip__playback {
  flex: 1 1 100%;
  font-size: 10px;
  font-weight: 800;
  color: rgba(255, 248, 242, 0.72);
}

.op-mascot-chip.is-compact .op-mascot-chip__playback {
  flex: 1 1 auto;
  font-size: 9px;
}

.op-mascot-chip__progress {
  width: 100%;
  margin: 0;
}

.op-mascot-chip__btn {
  flex: none;
  min-height: 44px;
  min-width: 44px;
  padding: 0 12px;
  margin: -4px -6px -4px 0;
  border: 0;
  border-radius: 9999px;
  background: rgba(245, 185, 66, 0.22);
  color: #f5b942;
  font-size: 12px;
  font-weight: 800;
  cursor: pointer;
}

.op-mascot-chip.is-compact .op-mascot-chip__btn {
  min-height: 36px;
  min-width: 36px;
  font-size: 11px;
  padding: 0 10px;
  margin: -2px -4px -2px 0;
}

.op-mascot-chip__btn:hover {
  background: rgba(245, 185, 66, 0.32);
}

.op-mascot-chip__btn:active {
  transform: scale(0.98);
}
</style>