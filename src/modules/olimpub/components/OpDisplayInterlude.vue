<template>
  <section class="op-scope op-interlude" aria-label="Kérdések közötti összefoglaló">
    <div class="op-glow" aria-hidden="true" />
    <div class="op-interlude__frame">
      <header class="op-interlude__head">
        <div class="op-interlude__titles">
          <p v-if="topicMark" class="op-interlude__mark">{{ topicMark }}</p>
          <h1>Összefoglaló</h1>
        </div>
        <p v-if="progressLabel" class="op-interlude__progress">{{ progressLabel }}</p>
      </header>

      <div class="op-interlude__grid" role="list">
        <article class="op-interlude__card is-pct" role="listitem">
          <p class="op-interlude__label">Helyes válaszok aránya</p>
          <div class="op-interlude__dual">
            <div class="op-interlude__row">
              <span class="op-interlude__row-tag">Most</span>
              <b class="op-interlude__row-value">{{ formatPct(interludeNow.correctPct) }}</b>
            </div>
            <div class="op-interlude__row">
              <span class="op-interlude__row-tag">All-time</span>
              <b class="op-interlude__row-value">{{ formatPct(interludeAllTime.correctPct) }}</b>
            </div>
          </div>
        </article>

        <article
          class="op-interlude__card is-fast"
          :class="{ 'is-record': fastestRecordBroken }"
          role="listitem"
        >
          <div v-if="fastestRecordBroken" class="op-interlude__record-fx" aria-hidden="true">
            <i v-for="n in 18" :key="n" :style="{ '--i': n }" />
          </div>
          <p v-if="fastestRecordBroken" class="op-interlude__record-badge">
            <span aria-hidden="true">⚡</span> Új rekord!
          </p>
          <p class="op-interlude__label">Leggyorsabb helyes</p>
          <div class="op-interlude__dual">
            <div class="op-interlude__row is-stack">
              <span class="op-interlude__row-tag">Most</span>
              <b class="op-interlude__row-value is-compact">{{ fastestLine(interludeNow) }}</b>
            </div>
            <div class="op-interlude__row is-stack">
              <span class="op-interlude__row-tag">All-time</span>
              <b class="op-interlude__row-value is-compact">{{ fastestLine(interludeAllTime) }}</b>
            </div>
          </div>
        </article>

        <article class="op-interlude__card is-react" role="listitem">
          <p class="op-interlude__label">Emojik</p>
          <div class="op-interlude__dual">
            <div class="op-interlude__react-band">
              <span class="op-interlude__row-tag">Most</span>
              <div class="op-interlude__react-row" role="list">
                <div
                  v-for="id in reactOrder"
                  :key="`now-${id}`"
                  class="op-interlude__react-cell"
                  role="listitem"
                >
                  <span class="op-interlude__glyph" aria-hidden="true">{{ OP_REACT_GLYPHS[id] }}</span>
                  <b>{{ interludeNow.reactions[id] }}</b>
                </div>
              </div>
            </div>
            <div class="op-interlude__react-band">
              <span class="op-interlude__row-tag">All-time</span>
              <div class="op-interlude__react-row" role="list">
                <div
                  v-for="id in reactOrder"
                  :key="`all-${id}`"
                  class="op-interlude__react-cell"
                  role="listitem"
                >
                  <span class="op-interlude__glyph" aria-hidden="true">{{ OP_REACT_GLYPHS[id] }}</span>
                  <b>{{ interludeAllTime.reactions[id] }}</b>
                </div>
              </div>
            </div>
          </div>
        </article>

        <article
          class="op-interlude__card is-next"
          :class="{ 'is-answer': showCorrectReveal }"
          role="listitem"
        >
          <p class="op-interlude__label">{{ fourthCardLabel }}</p>
          <p class="op-interlude__value is-compact">
            <b>{{ fourthCardPrimary }}</b>
          </p>
          <p class="op-interlude__hint">{{ fourthCardHint }}</p>
        </article>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { OP_REACT_GLYPHS } from '../constants';
import {
  emptyOpInterludeStatsBlock,
  type OpInterludeReactions,
  type OpInterludeStatsBlock,
} from '../opDisplayChannel';

const reactOrder: (keyof OpInterludeReactions)[] = ['heart', 'laugh', 'fire', 'sad', 'poop'];

const props = withDefaults(
  defineProps<{
    topic?: string;
    questionNo?: number;
    roundQuestionCount?: number;
    interludeNow?: OpInterludeStatsBlock;
    interludeAllTime?: OpInterludeStatsBlock;
    nextTypeLabel?: string;
    showCorrect?: boolean;
    correctAnswerText?: string;
    fastestRecordBroken?: boolean;
  }>(),
  {
    topic: '',
    questionNo: 0,
    roundQuestionCount: 0,
    interludeNow: () => emptyOpInterludeStatsBlock(),
    interludeAllTime: () => emptyOpInterludeStatsBlock(),
    nextTypeLabel: '',
    showCorrect: false,
    correctAnswerText: '',
    fastestRecordBroken: false,
  }
);

const topicMark = computed(() => {
  const topic = props.topic.trim();
  return topic ? `Kvíz · ${topic}` : '';
});

const progressLabel = computed(() => {
  const no = Math.max(0, props.questionNo);
  const total = Math.max(0, props.roundQuestionCount);
  if (!no && !total) return '';
  if (total > 0) return `${no} / ${total} kérdés`;
  if (no > 0) return `${no}. kérdés`;
  return '';
});

const nextLabel = computed(() => {
  const label = props.nextTypeLabel.trim();
  return label || 'Forduló vége';
});

const nextHint = computed(() =>
  props.nextTypeLabel.trim() ? 'következő kérdéstípus' : 'nincs több kérdés ebben a fordulóban'
);

const showCorrectReveal = computed(
  () => props.showCorrect && Boolean(props.correctAnswerText.trim())
);

const fourthCardLabel = computed(() => (showCorrectReveal.value ? 'Helyes megoldás' : 'Következő'));

const fourthCardPrimary = computed(() =>
  showCorrectReveal.value ? props.correctAnswerText.trim() : nextLabel.value
);

const fourthCardHint = computed(() => {
  if (showCorrectReveal.value) {
    const next = props.nextTypeLabel.trim();
    return next ? `Következő: ${next}` : nextHint.value;
  }
  return nextHint.value;
});

function formatPct(value: number | null | undefined): string {
  if (value == null || Number.isNaN(value)) return '—';
  return `${value.toLocaleString('hu-HU', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
}

function formatElapsedSec(sec: number | null | undefined): string {
  if (sec == null || Number.isNaN(sec) || sec < 0) return '—';
  return `${sec.toLocaleString('hu-HU', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}\u00a0s`;
}

function fastestLine(block: OpInterludeStatsBlock): string {
  const name = block.fastestNickname.trim();
  const team = block.fastestTeamName.trim();
  const time = formatElapsedSec(block.fastestElapsedSec);
  if (!name && time === '—') return '—';
  const parts: string[] = [];
  if (name) parts.push(name);
  if (team) parts.push(team);
  if (time !== '—') parts.push(time);
  return parts.join(' · ') || '—';
}
</script>

<style scoped>
.op-interlude {
  position: relative;
  min-height: 100vh;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background:
    radial-gradient(circle at 14% 16%, rgba(255, 77, 109, 0.22), transparent 32%),
    radial-gradient(circle at 86% 14%, rgba(56, 189, 248, 0.18), transparent 28%),
    radial-gradient(circle at 72% 88%, rgba(245, 185, 66, 0.2), transparent 30%),
    #120814;
  color: var(--op-cream, #fff6e8);
}

.op-interlude__frame {
  position: relative;
  z-index: 1;
  flex: 1;
  display: flex;
  flex-direction: column;
  min-height: 0;
  padding:
    calc(clamp(48px, 5vh, 72px) + env(safe-area-inset-top, 0px)) clamp(32px, 4vw, 64px)
    calc(clamp(32px, 4vh, 48px) + env(safe-area-inset-bottom, 0px));
  padding-left: calc(clamp(32px, 4vw, 64px) + env(safe-area-inset-left, 0px));
  padding-right: calc(clamp(32px, 4vw, 64px) + env(safe-area-inset-right, 0px));
}

.op-interlude__head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 24px;
  margin-bottom: clamp(28px, 3.5vh, 48px);
  flex: 0 0 auto;
}

.op-interlude__mark {
  margin: 0 0 10px;
  font-size: clamp(16px, 1.35vw, 22px);
  font-weight: 800;
  color: #ffe8c2;
  letter-spacing: 0.02em;
}

.op-interlude__head h1 {
  margin: 0;
  font-size: clamp(40px, 4.8vw, 72px);
  font-weight: 900;
  line-height: 1;
  letter-spacing: -0.02em;
}

.op-interlude__progress {
  margin: 0;
  padding: 12px 22px;
  border-radius: 999px;
  background: rgba(245, 185, 66, 0.18);
  border: 1px solid rgba(245, 185, 66, 0.35);
  color: var(--op-gold, #f5b942);
  font-size: clamp(18px, 1.6vw, 28px);
  font-weight: 900;
  white-space: nowrap;
}

.op-interlude__grid {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  grid-auto-rows: minmax(0, 1fr);
  gap: clamp(16px, 1.8vw, 28px);
  align-content: stretch;
}

@media (max-width: 900px) {
  .op-interlude__grid {
    grid-template-columns: minmax(0, 1fr);
    grid-auto-rows: auto;
  }
}

.op-interlude__card {
  display: flex;
  flex-direction: column;
  justify-content: center;
  min-height: clamp(160px, 24vh, 280px);
  padding: clamp(20px, 2.2vw, 32px) clamp(22px, 2.4vw, 36px);
  border-radius: var(--op-radius, 22px);
  background: rgba(12, 16, 28, 0.72);
  border: 1px solid rgba(255, 246, 232, 0.1);
  box-shadow:
    0 0 0 1px rgba(245, 185, 66, 0.06) inset,
    0 18px 48px rgba(0, 0, 0, 0.35);
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
}

.op-interlude__card.is-pct b {
  color: var(--op-gold, #f5b942);
}

.op-interlude__card.is-fast {
  position: relative;
  overflow: hidden;
}

.op-interlude__card.is-fast b {
  color: #a5f3fc;
}

.op-interlude__card.is-fast.is-record {
  border-color: rgba(245, 185, 66, 0.55);
  box-shadow:
    0 0 0 1px rgba(245, 185, 66, 0.25) inset,
    0 0 40px rgba(245, 185, 66, 0.2),
    0 18px 48px rgba(0, 0, 0, 0.35);
  animation: op-interlude-record-pulse 1.8s ease-in-out infinite;
}

.op-interlude__record-badge {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  margin: 0 0 10px;
  padding: 6px 14px;
  border-radius: 999px;
  background: linear-gradient(90deg, rgba(245, 185, 66, 0.35), rgba(255, 138, 45, 0.35));
  border: 1px solid rgba(255, 248, 242, 0.35);
  font-size: clamp(14px, 1.8vw, 18px);
  font-weight: 900;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: #fff8f2;
  animation: op-interlude-badge-pop 0.55s cubic-bezier(0.18, 1.4, 0.32, 1) both;
}

.op-interlude__record-fx {
  position: absolute;
  inset: 0;
  pointer-events: none;
  overflow: hidden;
}

.op-interlude__record-fx i {
  position: absolute;
  left: 50%;
  top: 42%;
  width: 8px;
  height: 14px;
  border-radius: 2px;
  background: #f5b942;
  opacity: 0;
  transform: translate(-50%, -50%) rotate(calc(var(--i) * 20deg)) translateY(0);
  animation: op-interlude-spark 1.1s ease-out calc(var(--i) * 0.04s) infinite;
}

.op-interlude__record-fx i:nth-child(3n) {
  background: #ff8a2d;
  width: 6px;
  height: 10px;
}

.op-interlude__record-fx i:nth-child(3n + 1) {
  background: #b8ff3c;
}

.op-interlude__record-fx i:nth-child(3n + 2) {
  background: #2de2ff;
}

@keyframes op-interlude-record-pulse {
  0%,
  100% {
    transform: scale(1);
  }
  50% {
    transform: scale(1.015);
  }
}

@keyframes op-interlude-badge-pop {
  from {
    opacity: 0;
    transform: scale(0.82) translateY(8px);
  }
  to {
    opacity: 1;
    transform: scale(1) translateY(0);
  }
}

@keyframes op-interlude-spark {
  0% {
    opacity: 0;
    transform: translate(-50%, -50%) rotate(calc(var(--i) * 20deg)) translateY(0) scale(0.6);
  }
  25% {
    opacity: 0.9;
  }
  100% {
    opacity: 0;
    transform: translate(-50%, -50%) rotate(calc(var(--i) * 20deg)) translateY(-72px) scale(1);
  }
}

.op-interlude__card.is-next b {
  color: #ffe8c2;
}

.op-interlude__card.is-next.is-answer {
  border-color: rgba(184, 255, 60, 0.42);
  box-shadow:
    0 0 0 1px rgba(184, 255, 60, 0.12) inset,
    0 18px 48px rgba(0, 0, 0, 0.35);
}

.op-interlude__card.is-next.is-answer b {
  color: #b8ff3c;
  font-size: clamp(22px, 2.6vw, 40px);
  line-height: 1.15;
  font-weight: 900;
}

.op-interlude__card.is-react {
  border-color: rgba(255, 77, 109, 0.32);
}

.op-interlude__label {
  margin: 0 0 14px;
  font-size: clamp(15px, 1.25vw, 22px);
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.08em;
  color: var(--op-muted, #c4b8a0);
}

.op-interlude__dual {
  display: flex;
  flex-direction: column;
  gap: clamp(14px, 1.6vh, 22px);
  flex: 1;
  justify-content: center;
}

.op-interlude__row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 16px;
}

.op-interlude__row.is-stack {
  flex-direction: column;
  align-items: flex-start;
  gap: 6px;
}

.op-interlude__row-tag {
  flex: 0 0 auto;
  font-size: clamp(14px, 1.1vw, 18px);
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: rgba(196, 184, 160, 0.9);
}

.op-interlude__row-value {
  margin: 0;
  font-size: clamp(32px, 3.6vw, 56px);
  font-weight: 900;
  line-height: 1.05;
  color: var(--op-cream, #fff6e8);
}

.op-interlude__row-value.is-compact {
  font-size: clamp(22px, 2.2vw, 36px);
  line-height: 1.2;
  font-weight: 800;
}

.op-interlude__react-band {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.op-interlude__react-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: clamp(10px, 1.2vw, 18px);
}

.op-interlude__react-cell {
  display: flex;
  align-items: center;
  gap: clamp(6px, 0.6vw, 10px);
}

.op-interlude__react-cell b {
  font-size: clamp(22px, 2.2vw, 36px);
  font-weight: 900;
  color: var(--op-cream, #fff6e8);
}

.op-interlude__glyph {
  font-size: clamp(28px, 3vw, 48px);
  line-height: 1;
}

.op-interlude__value {
  margin: 0;
  font-size: clamp(36px, 4.2vw, 64px);
  font-weight: 900;
  line-height: 1.05;
  color: var(--op-cream, #fff6e8);
}

.op-interlude__value.is-compact {
  font-size: clamp(26px, 2.8vw, 44px);
  line-height: 1.15;
}

.op-interlude__value b {
  font-weight: 900;
}

.op-interlude__hint {
  margin: 10px 0 0;
  font-size: clamp(16px, 1.35vw, 22px);
  font-weight: 700;
  color: rgba(196, 184, 160, 0.85);
}
</style>