<template>
  <section class="op-scope op-rules" role="region" :aria-label="titleText">
    <div class="op-rules__glow" aria-hidden="true" />
    <div class="op-rules__frame">
      <header class="op-rules__top">
        <div class="op-rules__titles">
          <p v-if="subtitleText" class="op-rules__mark">{{ subtitleText }}</p>
          <h1 class="op-rules__title">{{ titleText }}</h1>
        </div>
        <p v-if="totalCount > 0" class="op-rules__count">
          <q-icon name="sym_r_menu_book" size="1em" aria-hidden="true" />
          <span>{{ currentIndex + 1 }} / {{ totalCount }}</span>
        </p>
      </header>

      <div class="op-rules__stage">
        <Transition name="op-rules-swap" mode="out-in">
          <article
            v-if="current"
            :key="currentIndex"
            class="op-rules__card"
            :class="densityClass"
            aria-live="polite"
          >
            <header class="op-rules__card-top">
              <span class="op-rules__icon" aria-hidden="true">
                <q-icon :name="current.icon || DEFAULT_ICON" size="1em" aria-hidden="true" />
              </span>
              <h2 class="op-rules__section-title">{{ current.heading }}</h2>
            </header>

            <ol v-if="current.lines.length" class="op-rules__list">
              <li v-for="(line, n) in current.lines" :key="`${currentIndex}-${n}`" class="op-rules__item">
                <b class="op-rules__num" aria-hidden="true">{{ n + 1 }}</b>
                <span class="op-rules__text">{{ line }}</span>
              </li>
            </ol>

            <p v-if="current.note" class="op-rules__note">
              <span class="op-rules__note-icon" aria-hidden="true">
                <q-icon name="sym_r_lightbulb" size="1em" aria-hidden="true" />
              </span>
              <span class="op-rules__note-text">{{ current.note }}</span>
            </p>
          </article>
          <article v-else key="empty" class="op-rules__card is-empty" aria-live="polite">
            <p class="op-rules__empty">Hamarosan: a játékszabály itt jelenik meg.</p>
          </article>
        </Transition>
      </div>

      <footer v-if="totalCount > 0" class="op-rules__pager">
        <div class="op-rules__dots" aria-hidden="true">
          <span
            v-for="n in totalCount"
            :key="n"
            class="op-rules__dot"
            :class="{ 'is-on': n - 1 === currentIndex, 'is-done': n - 1 < currentIndex }"
          />
        </div>
        <p class="op-rules__page">{{ currentIndex + 1 }} / {{ totalCount }}</p>
      </footer>
    </div>
  </section>
</template>

<script setup lang="ts">
/**
 * OlimPub kivetítő (TV) "Játékszabály" oktató képernyő — tiszta megjelenítő komponens.
 * Nincs emit / store / API / SignalR. Az aktuális oldalt a `step` (0-tól indexelt) választja ki.
 *
 * Példa props (bekötéshez):
 *
 *   {
 *     title: 'Játékszabály',
 *     subtitle: 'Fő kvíz',
 *     step: 0,
 *     stepCount: 3, // opcionális, alapértelmezés: sections.length
 *     sections: [
 *       {
 *         heading: 'Hogyan játsszunk?',
 *         icon: 'sym_r_sports_esports',
 *         lines: [
 *           'Minden kérdésre a telefonotokon válaszoltok, a kivetítőn a kérdést látjátok.',
 *           'A csapat minden tagja külön tippel, a csapat pontját az együttes eredmény adja.',
 *           'A válaszidő lejárta után már nem lehet módosítani a tippet.',
 *         ],
 *         note: 'Tipp: gyorsan és pontosan válaszolj — a leggyorsabb helyes válasz többet ér!',
 *       },
 *       {
 *         heading: 'Hogyan pontozunk?',
 *         icon: 'sym_r_emoji_events',
 *         lines: ['Helyes válasz: 100 pont.', 'Gyorsasági bónusz: legfeljebb +50 pont.', 'Hibás válasz: 0 pont.'],
 *       },
 *       {
 *         heading: 'A forduló menete',
 *         icon: 'sym_r_timeline',
 *         lines: ['Kérdés a kivetítőn.', 'Tippelés a telefonon.', 'Megoldás és összefoglaló.', 'Állás a ranglistán.'],
 *       },
 *     ],
 *   }
 */
import { computed } from 'vue';

export interface OpRulesSection {
  heading: string;
  /** Material Symbols név (`sym_r_...`), pl. `sym_r_emoji_events`. Alapértelmezett: `sym_r_menu_book`. */
  icon?: string;
  lines: string[];
  note?: string;
}

const DEFAULT_ICON = 'sym_r_menu_book';
const MAX_PAGER_SEGMENTS = 16;

const props = withDefaults(
  defineProps<{
    title?: string;
    subtitle?: string;
    sections?: OpRulesSection[];
    /** 0-tól indexelt aktív szekció; érvénytelen értéknél 0, túl nagynál az utolsó. */
    step?: number;
    /** Pager szegmensek száma; alapértelmezés: sections.length. */
    stepCount?: number;
  }>(),
  {
    title: 'Játékszabály',
    subtitle: '',
    sections: () => [],
    step: 0,
    stepCount: undefined,
  }
);

const titleText = computed(() => props.title.trim() || 'Játékszabály');
const subtitleText = computed(() => props.subtitle.trim());

const safeSections = computed<OpRulesSection[]>(() =>
  (Array.isArray(props.sections) ? props.sections : [])
    .filter((s): s is OpRulesSection => Boolean(s))
    .map((s) => ({
      heading: String(s.heading ?? '').trim(),
      icon: s.icon?.trim() || undefined,
      lines: (Array.isArray(s.lines) ? s.lines : [])
        .map((l) => String(l ?? '').trim())
        .filter((l) => l.length > 0),
      note: s.note?.trim() || undefined,
    }))
);

const totalCount = computed(() => {
  const declared = Number(props.stepCount);
  const base =
    Number.isFinite(declared) && declared >= 1 ? Math.floor(declared) : safeSections.value.length;
  return Math.min(base, MAX_PAGER_SEGMENTS);
});

const currentIndex = computed(() => {
  const raw = Number(props.step);
  const idx = Number.isFinite(raw) ? Math.floor(raw) : 0;
  const lastSection = Math.max(0, Math.min(safeSections.value.length, totalCount.value || safeSections.value.length) - 1);
  return Math.min(Math.max(idx, 0), lastSection);
});

const current = computed<OpRulesSection | null>(() => safeSections.value[currentIndex.value] ?? null);

/** Becsült vizuális sorszám alapján csökkenő betűméret (sok / hosszú sor esetén). */
const densityClass = computed(() => {
  const sec = current.value;
  if (!sec) return '';
  const visual =
    sec.lines.reduce((sum, l) => sum + Math.max(1, Math.ceil(l.length / 62)), 0) +
    (sec.note ? Math.max(1, Math.ceil(sec.note.length / 70)) : 0);
  if (visual > 11) return 'is-tight';
  if (visual > 7) return 'is-dense';
  return '';
});
</script>

<style scoped>
.op-rules {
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

.op-rules__glow {
  position: absolute;
  inset: 0;
  pointer-events: none;
  background:
    radial-gradient(ellipse 80% 42% at 50% -8%, rgba(245, 185, 66, 0.26), transparent 58%),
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
  gap: clamp(14px, 2vh, 28px);
  padding-top: calc(clamp(24px, 4vh, 56px) + env(safe-area-inset-top, 0px));
  padding-bottom: calc(clamp(20px, 3.4vh, 44px) + env(safe-area-inset-bottom, 0px));
  padding-left: calc(5vw + env(safe-area-inset-left, 0px));
  padding-right: calc(5vw + env(safe-area-inset-right, 0px));
}

/* ---------- fejléc ---------- */
.op-rules__top {
  flex: 0 0 auto;
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 24px;
}

.op-rules__mark {
  margin: 0 0 clamp(6px, 1vh, 12px);
  font-size: clamp(18px, 1.6vw, 28px);
  font-weight: 800;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: #ffe8c2;
}

.op-rules__title {
  margin: 0;
  font-size: clamp(40px, min(5vw, 9vh), 84px);
  font-weight: 900;
  line-height: 1;
  letter-spacing: -0.02em;
  text-wrap: balance;
}

.op-rules__count {
  flex: 0 0 auto;
  margin: 0;
  display: inline-flex;
  align-items: center;
  gap: 0.5em;
  padding: 0.5em 1em;
  border-radius: 999px;
  background: rgba(245, 185, 66, 0.18);
  border: 1px solid rgba(245, 185, 66, 0.4);
  color: var(--op-gold, #f5b942);
  font-size: clamp(18px, 1.7vw, 30px);
  font-weight: 900;
  white-space: nowrap;
}

/* ---------- színpad + kártya ---------- */
.op-rules__stage {
  flex: 1;
  min-height: 0;
  display: flex;
}

.op-rules__card {
  --op-rules-fs: clamp(22px, min(2.6vw, 4.6vh), 48px);
  flex: 1;
  min-width: 0;
  min-height: 0;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: clamp(14px, 2.4vh, 32px);
  overflow: hidden;
  padding: clamp(20px, min(2.4vw, 4vh), 44px) clamp(24px, 3vw, 56px);
  border-radius: var(--op-radius, 22px);
  background: rgba(12, 16, 28, 0.78);
  border: 1px solid rgba(255, 246, 232, 0.12);
  box-shadow:
    0 0 0 1px rgba(245, 185, 66, 0.08) inset,
    0 18px 48px rgba(0, 0, 0, 0.38);
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
}

.op-rules__card.is-dense {
  --op-rules-fs: clamp(20px, min(2.1vw, 3.8vh), 40px);
}

.op-rules__card.is-tight {
  --op-rules-fs: clamp(18px, min(1.75vw, 3.1vh), 34px);
}

.op-rules__card-top {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: clamp(14px, 1.6vw, 28px);
}

.op-rules__icon {
  flex: 0 0 auto;
  display: grid;
  place-items: center;
  width: 1.9em;
  height: 1.9em;
  font-size: clamp(34px, min(3.6vw, 6.4vh), 66px);
  border-radius: 28%;
  color: #1a1408;
  background: linear-gradient(135deg, #ffd978, var(--op-gold, #f5b942));
  box-shadow: 0 8px 24px rgba(245, 185, 66, 0.35);
}

.op-rules__icon :deep(.q-icon) {
  font-size: 1em;
}

.op-rules__section-title {
  margin: 0;
  min-width: 0;
  font-size: clamp(30px, min(3.6vw, 6.4vh), 64px);
  font-weight: 900;
  line-height: 1.08;
  letter-spacing: -0.01em;
  color: var(--op-gold, #f5b942);
  overflow-wrap: break-word;
  text-wrap: balance;
}

/* ---------- lista ---------- */
.op-rules__list {
  flex: 1 1 auto;
  min-height: 0;
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: clamp(10px, 1.8vh, 24px);
}

.op-rules__item {
  display: flex;
  align-items: flex-start;
  gap: 0.7em;
  font-size: var(--op-rules-fs);
}

.op-rules__num {
  flex: 0 0 auto;
  display: grid;
  place-items: center;
  width: 1.55em;
  height: 1.55em;
  border-radius: 50%;
  font-size: 0.9em;
  font-weight: 900;
  line-height: 1;
  color: #1a1408;
  background: linear-gradient(135deg, #a5f3fc, #38bdf8);
  /* az első szövegsor közepéhez igazítva */
  margin-top: calc((1.3em - 1.55em * 0.9) / 2);
}

.op-rules__text {
  min-width: 0;
  font-weight: 700;
  line-height: 1.3;
  color: var(--op-cream, #fff6e8);
  overflow-wrap: break-word;
  text-wrap: pretty;
}

/* ---------- kiemelt megjegyzés ---------- */
.op-rules__note {
  flex: 0 0 auto;
  margin: 0;
  display: flex;
  align-items: flex-start;
  gap: 0.7em;
  padding: 0.7em 1em;
  font-size: calc(var(--op-rules-fs) * 0.92);
  border-radius: var(--op-radius-sm, 14px);
  background: rgba(184, 255, 60, 0.1);
  border: 1px solid rgba(184, 255, 60, 0.45);
  box-shadow: 0 0 0 1px rgba(184, 255, 60, 0.08) inset;
}

.op-rules__note-icon {
  flex: 0 0 auto;
  color: #b8ff3c;
  font-size: 1.15em;
  line-height: 1.13;
}

.op-rules__note-text {
  min-width: 0;
  font-weight: 800;
  line-height: 1.3;
  color: #f4ffd6;
  overflow-wrap: break-word;
  text-wrap: pretty;
}

.op-rules__empty {
  margin: auto;
  font-size: clamp(24px, 2.6vw, 44px);
  font-weight: 800;
  text-align: center;
  color: var(--op-muted, #c4b8a0);
}

/* ---------- pager ---------- */
.op-rules__pager {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: clamp(14px, 1.6vw, 28px);
}

.op-rules__dots {
  display: flex;
  align-items: center;
  gap: clamp(8px, 0.8vw, 14px);
}

.op-rules__dot {
  width: clamp(28px, 3.4vw, 64px);
  height: clamp(8px, 1vh, 12px);
  border-radius: 999px;
  background: rgba(255, 246, 232, 0.2);
  transform-origin: center;
  transition: opacity 0.25s ease;
}

.op-rules__dot.is-done {
  background: rgba(245, 185, 66, 0.55);
}

.op-rules__dot.is-on {
  background: var(--op-gold, #f5b942);
  box-shadow: 0 0 16px rgba(245, 185, 66, 0.6);
  transform: scaleY(1.35);
}

.op-rules__page {
  margin: 0;
  font-size: clamp(18px, 1.7vw, 30px);
  font-weight: 900;
  font-variant-numeric: tabular-nums;
  color: var(--op-cream, #fff6e8);
  white-space: nowrap;
}

/* ---------- átmenet (<= 350 ms összesen) ---------- */
.op-rules-swap-enter-active {
  transition:
    opacity 0.18s ease-out,
    transform 0.18s ease-out;
}

.op-rules-swap-leave-active {
  transition:
    opacity 0.12s ease-in,
    transform 0.12s ease-in;
}

.op-rules-swap-enter-from {
  opacity: 0;
  transform: translateX(32px);
}

.op-rules-swap-leave-to {
  opacity: 0;
  transform: translateX(-32px);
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
  .op-rules__glow {
    animation: none;
  }

  .op-rules-swap-enter-active,
  .op-rules-swap-leave-active,
  .op-rules__dot {
    transition: none;
  }

  .op-rules-swap-enter-from,
  .op-rules-swap-leave-to {
    opacity: 1;
    transform: none;
  }
}
</style>
