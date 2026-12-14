<template>
  <section
    class="op-scope op-rules"
    :class="`is-${variantKey}`"
    role="region"
    :aria-label="titleText"
  >
    <div class="op-rules__glow" aria-hidden="true" />
    <div class="op-rules__frame">
      <header class="op-rules__top">
        <p class="op-rules__kicker">
          <span class="op-rules__kicker-icon" aria-hidden="true">
            <q-icon :name="resolveOpRulesIcon(headerIcon)" size="1em" aria-hidden="true" />
          </span>
          <span class="op-rules__kicker-text">{{ titleText }}</span>
        </p>
        <p v-if="subtitleText" class="op-rules__subtitle">{{ subtitleText }}</p>
      </header>

      <div v-if="safeTiles.length" class="op-rules__tiles" :class="`has-${safeTiles.length}`">
        <article v-for="(tile, i) in safeTiles" :key="`tile-${i}`" class="op-rules__tile">
          <span v-if="tile.icon" class="op-rules__tile-icon" aria-hidden="true">
            <q-icon :name="resolveOpRulesIcon(tile.icon)" size="1em" aria-hidden="true" />
          </span>
          <b v-if="tile.value" class="op-rules__tile-value">{{ tile.value }}</b>
          <span class="op-rules__tile-label">{{ tile.label }}</span>
        </article>
      </div>
      <div v-else class="op-rules__tiles-spacer" aria-hidden="true" />

      <div v-if="hasScoring" class="op-rules__scoring">
        <ul v-if="safeBadges.length" class="op-rules__badges">
          <li v-for="(badge, i) in safeBadges" :key="`badge-${i}`" class="op-rules__badge">
            <span v-if="badge.icon" class="op-rules__badge-icon" aria-hidden="true">
              <q-icon :name="resolveOpRulesIcon(badge.icon)" size="1em" aria-hidden="true" />
            </span>
            <span class="op-rules__badge-label">{{ badge.label }}</span>
            <b v-if="badge.value" class="op-rules__badge-value">{{ badge.value }}</b>
          </li>
        </ul>

        <div v-if="safePlaces.length" class="op-rules__podium">
          <p v-if="podiumHeading" class="op-rules__podium-heading">
            <q-icon :name="resolveOpRulesIcon('sym_r_emoji_events')" size="1em" aria-hidden="true" />
            <span>{{ podiumHeading }}</span>
          </p>
          <ul class="op-rules__places">
            <li
              v-for="p in safePlaces"
              :key="`place-${p.place}`"
              class="op-rules__place"
              :class="placeClass(p.place)"
            >
              <b class="op-rules__medal">{{ p.place }}</b>
              <span class="op-rules__points">{{ p.points }}</span>
            </li>
            <li v-if="showTie" class="op-rules__tie" :title="TIE_TEXT">
              <q-icon :name="resolveOpRulesIcon('sym_r_equal')" size="1em" aria-hidden="true" />
              <span class="op-rules__sr">{{ TIE_TEXT }}</span>
            </li>
          </ul>
        </div>
      </div>

      <footer v-if="safeFlow.length" class="op-rules__flow">
        <template v-for="(step, i) in safeFlow" :key="`flow-${i}`">
          <q-icon
            v-if="i > 0"
            class="op-rules__flow-arrow"
            :name="resolveOpRulesIcon('sym_r_arrow_forward')"
            size="1em"
            aria-hidden="true"
          />
          <span class="op-rules__flow-step">
            <q-icon
              v-if="step.icon"
              class="op-rules__flow-icon"
              :name="resolveOpRulesIcon(step.icon)"
              size="1em"
              aria-hidden="true"
            />
            <span class="op-rules__flow-label">{{ step.label }}</span>
          </span>
        </template>
      </footer>
    </div>
  </section>
</template>

<script setup lang="ts">
/**
 * OlimPub kivetítő (TV) "Játékszabály" képernyő — egyetlen ikonos plakát, mondatok nélkül.
 * Tiszta megjelenítő komponens: nincs emit / store / API / SignalR. A hiányzó propot nem rajzolja ki.
 *
 * Példa props:
 *
 *   {
 *     title: 'Játékszabály',
 *     subtitle: 'Fő kvíz · Zene',
 *     variant: 'main_quiz',
 *     tiles: [
 *       { icon: 'sym_r_help', value: '10', label: 'kérdés' },
 *       { icon: 'sym_r_timer', value: '20 mp', label: 'válaszidő' },
 *       { icon: 'sym_r_groups', label: 'csapatban' },
 *     ],
 *     scoring: {
 *       badges: [{ icon: 'sym_r_bolt', label: 'Gyors', value: '+50' }],
 *       podium: {
 *         heading: 'Pont',
 *         places: [
 *           { place: 1, points: 100 },
 *           { place: 2, points: 70 },
 *           { place: 3, points: 50 },
 *         ],
 *       },
 *       tieNote: true,
 *     },
 *     flow: [
 *       { icon: 'sym_r_visibility', label: 'Kérdés' },
 *       { icon: 'sym_r_smartphone', label: 'Tipp' },
 *       { icon: 'sym_r_leaderboard', label: 'Állás' },
 *     ],
 *   }
 */
import { computed } from 'vue';
import { resolveOpRulesIcon } from '../opRulesIcons';

export interface OpRulesBadge {
  /** Material Symbols név (`sym_r_...`). */
  icon?: string;
  label: string;
  value?: string;
}

export interface OpRulesPlace {
  place: number;
  points: string | number;
}

export interface OpRulesPodium {
  heading?: string;
  places: OpRulesPlace[];
}

export interface OpRulesScoring {
  badges?: OpRulesBadge[];
  podium?: OpRulesPodium;
  /** Ha igaz, az azonos-pont-azonos-hely jelzés (`=` ikon) a dobogó mellett. */
  tieNote?: boolean;
}

export interface OpRulesFlowStep {
  icon?: string;
  label: string;
}

const MAX_TILES = 3;
const MAX_BADGES = 4;
const MAX_PLACES = 5;
const MAX_FLOW = 6;
const TIE_TEXT = 'Azonos = azonos hely';

const VARIANT_ICONS: Record<string, string> = {
  main_quiz: 'sym_r_quiz',
  duel: 'sym_r_swords',
  fast_5: 'sym_r_bolt',
  mozaik: 'sym_r_grid_view',
  karaoke: 'sym_r_mic',
  manual: 'sym_r_edit_note',
};
const DEFAULT_ICON = 'sym_r_menu_book';

const props = withDefaults(
  defineProps<{
    title?: string;
    subtitle?: string;
    /** main_quiz | duel | fast_5 | mozaik | karaoke | manual — csak finom akcent / fejléc-ikon. */
    variant?: string;
    /** Max 3 csempe: nagy ikon + érték + címke. */
    tiles?: OpRulesBadge[];
    scoring?: OpRulesScoring;
    /** Opcionális vékony ikonsor alul, nyilakkal összekötve. */
    flow?: OpRulesFlowStep[];
  }>(),
  {
    title: 'Játékszabály',
    subtitle: '',
    variant: '',
    tiles: () => [],
    scoring: undefined,
    flow: () => [],
  }
);

function clean(v: unknown): string {
  return v == null ? '' : String(v).trim();
}

function normBadge(raw: unknown): OpRulesBadge | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<OpRulesBadge>;
  const label = clean(r.label);
  const value = clean(r.value);
  const icon = clean(r.icon);
  if (!label && !value) return null;
  return { label, value: value || undefined, icon: icon || undefined };
}

const titleText = computed(() => clean(props.title) || 'Játékszabály');
const subtitleText = computed(() => clean(props.subtitle));

const variantKey = computed(() => clean(props.variant).toLowerCase().replace(/[^a-z0-9_]/g, '') || 'default');
const headerIcon = computed(() => VARIANT_ICONS[variantKey.value] ?? DEFAULT_ICON);

const safeTiles = computed<OpRulesBadge[]>(() =>
  (Array.isArray(props.tiles) ? props.tiles : [])
    .map(normBadge)
    .filter((t): t is OpRulesBadge => t !== null)
    .slice(0, MAX_TILES)
);

const safeBadges = computed<OpRulesBadge[]>(() =>
  (Array.isArray(props.scoring?.badges) ? props.scoring!.badges! : [])
    .map(normBadge)
    .filter((b): b is OpRulesBadge => b !== null)
    .slice(0, MAX_BADGES)
);

const safePlaces = computed<OpRulesPlace[]>(() => {
  const raw = props.scoring?.podium?.places;
  if (!Array.isArray(raw)) return [];
  const out: OpRulesPlace[] = [];
  for (const p of raw) {
    if (!p || typeof p !== 'object') continue;
    const place = Math.floor(Number((p as OpRulesPlace).place));
    const points = clean((p as OpRulesPlace).points);
    if (!Number.isFinite(place) || place < 1 || !points) continue;
    out.push({ place, points });
  }
  return out.slice(0, MAX_PLACES);
});

const podiumHeading = computed(() => clean(props.scoring?.podium?.heading));
const showTie = computed(() => Boolean(props.scoring?.tieNote) && safePlaces.value.length > 0);
const hasScoring = computed(() => safeBadges.value.length > 0 || safePlaces.value.length > 0);

const safeFlow = computed<OpRulesFlowStep[]>(() =>
  (Array.isArray(props.flow) ? props.flow : [])
    .map((s): OpRulesFlowStep | null => {
      if (!s || typeof s !== 'object') return null;
      const label = clean(s.label);
      const icon = clean(s.icon);
      if (!label && !icon) return null;
      return { label, icon: icon || undefined };
    })
    .filter((s): s is OpRulesFlowStep => s !== null)
    .slice(0, MAX_FLOW)
);

function placeClass(place: number): string {
  if (place === 1) return 'is-gold';
  if (place === 2) return 'is-silver';
  if (place === 3) return 'is-bronze';
  return 'is-plain';
}
</script>

<style scoped>
.op-rules {
  --op-rules-accent: var(--op-gold, #f5b942);
  --op-rules-accent-soft: rgba(245, 185, 66, 0.22);
  position: relative;
  box-sizing: border-box;
  width: 100%;
  height: 100vh;
  height: 100dvh;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background:
    radial-gradient(circle at 14% 16%, rgba(255, 77, 109, 0.2), transparent 32%),
    radial-gradient(circle at 86% 14%, rgba(56, 189, 248, 0.18), transparent 28%),
    radial-gradient(circle at 72% 88%, rgba(245, 185, 66, 0.2), transparent 30%),
    #120814;
  color: var(--op-cream, #fff6e8);
}

/* finom variáns-akcent */
.op-rules.is-duel {
  --op-rules-accent: #ff6b81;
  --op-rules-accent-soft: rgba(255, 107, 129, 0.22);
}
.op-rules.is-fast_5 {
  --op-rules-accent: #b8ff3c;
  --op-rules-accent-soft: rgba(184, 255, 60, 0.18);
}
.op-rules.is-mozaik {
  --op-rules-accent: #38bdf8;
  --op-rules-accent-soft: rgba(56, 189, 248, 0.2);
}
.op-rules.is-karaoke {
  --op-rules-accent: #e879f9;
  --op-rules-accent-soft: rgba(232, 121, 249, 0.2);
}

.op-rules__glow {
  position: absolute;
  inset: 0;
  pointer-events: none;
  background:
    radial-gradient(ellipse 80% 42% at 50% -8%, var(--op-rules-accent-soft), transparent 58%),
    radial-gradient(circle at 90% 70%, rgba(245, 185, 66, 0.08), transparent 36%);
  animation: op-rules-breathe 7s ease-in-out infinite;
}

.op-rules__frame {
  position: relative;
  z-index: 1;
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: clamp(12px, 2.4vh, 32px);
  padding-top: calc(clamp(24px, 4.5vh, 60px) + env(safe-area-inset-top, 0px));
  padding-bottom: calc(clamp(20px, 4vh, 52px) + env(safe-area-inset-bottom, 0px));
  padding-left: calc(5vw + env(safe-area-inset-left, 0px));
  padding-right: calc(5vw + env(safe-area-inset-right, 0px));
}

/* ---------- fejléc ---------- */
.op-rules__top {
  flex: 0 0 auto;
  margin: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 24px;
  animation: op-rules-in 0.22s ease-out both;
}

.op-rules__kicker {
  margin: 0;
  min-width: 0;
  display: inline-flex;
  align-items: center;
  gap: 0.55em;
  font-size: 3vw;
  font-size: clamp(24px, min(3vw, 5.4vh), 54px);
  font-weight: 900;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--op-rules-accent);
}

.op-rules__kicker-icon {
  flex: 0 0 auto;
  display: grid;
  place-items: center;
  width: 1.7em;
  height: 1.7em;
  font-size: 1em;
  border-radius: 30%;
  color: #1a1408;
  background: linear-gradient(135deg, #ffe39a, var(--op-rules-accent));
  box-shadow: 0 6px 20px var(--op-rules-accent-soft);
}

.op-rules__kicker-icon :deep(.q-icon) {
  font-size: 1.05em;
}

/*
 * Inline SVG ikonok: explicit méret (a Quasar alap `.q-icon` szabályától függetlenül), hogy semmilyen
 * böngészőben ne nőhessenek meg. Szándékosan nincs `:has()` / modern szelektor: a régi TV böngészők
 * érvénytelen szelektornál az egész szabályt eldobják.
 */
.op-rules :deep(.q-icon) {
  width: 1em;
  height: 1em;
  line-height: 1;
  overflow: hidden;
}

.op-rules :deep(.q-icon svg) {
  display: block;
  width: 100%;
  height: 100%;
  fill: currentColor;
}

.op-rules__kicker-text {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.op-rules__subtitle {
  flex: 0 1 auto;
  min-width: 0;
  margin: 0;
  font-size: 2.4vw;
  font-size: clamp(20px, min(2.4vw, 4.4vh), 44px);
  font-weight: 800;
  text-align: right;
  color: #ffe8c2;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* ---------- csempék ---------- */
.op-rules__tiles,
.op-rules__tiles-spacer {
  flex: 1 1 0;
  min-height: 0;
}

.op-rules__tiles {
  display: flex;
  align-items: stretch;
  justify-content: center;
  gap: clamp(14px, 2vw, 36px);
  animation: op-rules-in 0.22s ease-out 0.03s both;
}

.op-rules__tile {
  /* 1 / 2 / 3 csempe: arányos, középre igazított szélesség */
  flex: 0 1 calc((100% - 2 * clamp(14px, 2vw, 36px)) / 3);
  min-width: 0;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: clamp(4px, 1.2vh, 16px);
  overflow: hidden;
  padding: clamp(12px, 2vh, 32px) clamp(14px, 1.6vw, 32px);
  text-align: center;
  border-radius: var(--op-radius, 22px);
  background: rgba(12, 16, 28, 0.78);
  border: 1px solid rgba(255, 246, 232, 0.12);
  box-shadow:
    0 0 0 1px var(--op-rules-accent-soft) inset,
    0 18px 48px rgba(0, 0, 0, 0.38);
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
}

.op-rules__tiles.has-1 .op-rules__tile {
  flex-basis: 46%;
}

.op-rules__tiles.has-2 .op-rules__tile {
  flex-basis: calc((100% - clamp(14px, 2vw, 36px)) / 2 * 0.85);
}

.op-rules__tile-icon {
  flex: 0 1 auto;
  display: grid;
  place-items: center;
  font-size: 6.4vw;
  font-size: clamp(44px, min(6.4vw, 11vh), 130px);
  line-height: 1;
  color: var(--op-rules-accent);
  filter: drop-shadow(0 0 18px var(--op-rules-accent-soft));
}

.op-rules__tile-icon :deep(.q-icon) {
  font-size: 1em;
}

.op-rules__tile-value {
  font-size: 6.6vw;
  font-size: clamp(44px, min(6.6vw, 12vh), 140px);
  font-weight: 900;
  line-height: 1;
  letter-spacing: -0.02em;
  font-variant-numeric: tabular-nums;
  color: var(--op-cream, #fff6e8);
  overflow-wrap: anywhere;
}

.op-rules__tile-label {
  max-width: 100%;
  font-size: 2.5vw;
  font-size: clamp(20px, min(2.5vw, 4.4vh), 48px);
  font-weight: 800;
  line-height: 1.1;
  color: #ffe8c2;
  overflow-wrap: break-word;
  text-wrap: balance;
}

/* ---------- pontsáv ---------- */
.op-rules__scoring {
  flex: 0 0 auto;
  box-sizing: border-box;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: clamp(16px, 2.4vw, 44px);
  padding: clamp(10px, 1.8vh, 26px) clamp(16px, 2vw, 40px);
  border-radius: var(--op-radius, 22px);
  background: rgba(12, 16, 28, 0.78);
  border: 1px solid rgba(255, 246, 232, 0.12);
  box-shadow:
    0 0 0 1px var(--op-rules-accent-soft) inset,
    0 14px 36px rgba(0, 0, 0, 0.34);
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
  animation: op-rules-in 0.22s ease-out 0.06s both;
}

.op-rules__badges {
  flex: 1 1 auto;
  min-width: 0;
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: clamp(8px, 1.4vh, 18px) clamp(10px, 1.2vw, 22px);
}

.op-rules__badge {
  display: inline-flex;
  align-items: center;
  gap: 0.5em;
  padding: 0.35em 0.9em 0.35em 0.45em;
  font-size: 2.1vw;
  font-size: clamp(18px, min(2.1vw, 3.9vh), 40px);
  border-radius: 999px;
  background: var(--op-rules-accent-soft);
  border: 1px solid rgba(255, 246, 232, 0.18);
}

.op-rules__badge-icon {
  flex: 0 0 auto;
  display: grid;
  place-items: center;
  width: 1.6em;
  height: 1.6em;
  border-radius: 50%;
  color: #1a1408;
  background: linear-gradient(135deg, #a5f3fc, #38bdf8);
}

.op-rules__badge-icon :deep(.q-icon) {
  font-size: 1em;
}

.op-rules__badge-label {
  font-weight: 800;
  line-height: 1.1;
  color: var(--op-cream, #fff6e8);
}

.op-rules__badge-value {
  font-weight: 900;
  line-height: 1.1;
  font-variant-numeric: tabular-nums;
  color: var(--op-rules-accent);
}

/* ---------- dobogó ---------- */
.op-rules__podium {
  flex: 0 0 auto;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: clamp(4px, 1vh, 12px);
  margin-left: auto;
}

.op-rules__podium-heading {
  margin: 0;
  display: inline-flex;
  align-items: center;
  gap: 0.4em;
  font-size: 1.8vw;
  font-size: clamp(16px, min(1.8vw, 3.2vh), 32px);
  font-weight: 900;
  letter-spacing: 0.05em;
  text-transform: uppercase;
  color: var(--op-rules-accent);
}

.op-rules__places {
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  align-items: stretch;
  gap: clamp(8px, 1vw, 18px);
}

.op-rules__place {
  display: flex;
  align-items: center;
  gap: 0.45em;
  padding: 0.25em 0.8em 0.25em 0.3em;
  font-size: 3vw;
  font-size: clamp(22px, min(3vw, 5.6vh), 60px);
  border-radius: 999px;
  background: rgba(255, 246, 232, 0.07);
  border: 1px solid rgba(255, 246, 232, 0.14);
}

.op-rules__medal {
  flex: 0 0 auto;
  display: grid;
  place-items: center;
  width: 1.5em;
  height: 1.5em;
  border-radius: 50%;
  font-size: 0.8em;
  font-weight: 900;
  line-height: 1;
  color: #e9e2d2;
  background: rgba(255, 246, 232, 0.14);
}

.op-rules__points {
  font-weight: 900;
  line-height: 1;
  font-variant-numeric: tabular-nums;
  color: var(--op-cream, #fff6e8);
  white-space: nowrap;
}

.op-rules__place.is-gold .op-rules__medal {
  background: linear-gradient(145deg, #fff4c2, #f5b942 45%, #b45309);
  color: #2a1c04;
  box-shadow: 0 0 16px rgba(245, 185, 66, 0.8);
}

.op-rules__place.is-silver .op-rules__medal {
  background: linear-gradient(145deg, #ffffff, #cbd5e1 50%, #64748b);
  color: #0f172a;
  box-shadow: 0 0 14px rgba(226, 232, 240, 0.6);
}

.op-rules__place.is-bronze .op-rules__medal {
  background: linear-gradient(145deg, #fdba74, #ea580c 48%, #7c2d12);
  color: #2a1204;
  box-shadow: 0 0 14px rgba(251, 146, 60, 0.7);
}

.op-rules__place.is-gold {
  border-color: rgba(245, 185, 66, 0.55);
}

.op-rules__tie {
  display: grid;
  place-items: center;
  align-self: center;
  width: 1.7em;
  height: 1.7em;
  font-size: 3vw;
  font-size: clamp(22px, min(3vw, 5.6vh), 60px);
  border-radius: 50%;
  color: var(--op-rules-accent);
  background: var(--op-rules-accent-soft);
  border: 1px dashed var(--op-rules-accent);
}

.op-rules__tie :deep(.q-icon) {
  font-size: 1em;
}

.op-rules__sr {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  padding: 0;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}

/* ---------- folyamat ---------- */
.op-rules__flow {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-wrap: wrap;
  gap: clamp(8px, 1vw, 20px);
  font-size: 2vw;
  font-size: clamp(18px, min(2vw, 3.6vh), 38px);
  color: var(--op-muted, #c4b8a0);
  animation: op-rules-in 0.22s ease-out 0.08s both;
}

.op-rules__flow-step {
  display: inline-flex;
  align-items: center;
  gap: 0.4em;
  font-weight: 800;
  color: var(--op-cream, #fff6e8);
}

.op-rules__flow-icon {
  color: var(--op-rules-accent);
  font-size: 1.2em;
}

.op-rules__flow-arrow {
  font-size: 1.1em;
  opacity: 0.7;
}

@keyframes op-rules-in {
  from {
    opacity: 0;
    transform: translateY(14px);
  }
  to {
    opacity: 1;
    transform: none;
  }
}

@keyframes op-rules-breathe {
  0%,
  100% {
    opacity: 0.85;
  }
  50% {
    opacity: 1;
  }
}

@media (prefers-reduced-motion: reduce) {
  .op-rules__glow,
  .op-rules__top,
  .op-rules__tiles,
  .op-rules__scoring,
  .op-rules__flow {
    animation: none;
  }
}
</style>
