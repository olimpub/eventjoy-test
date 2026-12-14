<template>
  <section
    class="op-play__result op-interlude-verdict"
    :class="{
      'is-ok': verdict === 'ok',
      'is-bad': verdict === 'bad',
      'is-skip': verdict === 'skip',
      'is-pending': verdict === 'pending',
    }"
    aria-live="polite"
  >
    <div v-if="verdict === 'ok' || verdict === 'bad'" class="op-play__burst" aria-hidden="true">
      <i v-for="n in 14" :key="n" :style="{ '--i': n }" />
    </div>
    <div class="op-play__stamp" :class="{ 'is-pending-stamp': verdict === 'pending' }">
      <q-icon :name="stampIcon" size="84px" />
    </div>
    <p>{{ title }}</p>
    <small>{{ hint }}</small>
    <p v-if="correctText" class="op-interlude-verdict__answer">{{ correctText }}</p>
    <p v-if="typeLabel || (position && total)" class="op-interlude-verdict__next">
      <span v-if="position && total">{{ position }}/{{ total }}</span>
      <span v-if="typeLabel">{{ typeLabel }}</span>
    </p>
    <p class="op-interlude-verdict__cue">Várj a kvízmesterre</p>
  </section>
</template>

<script setup lang="ts">
import { computed } from 'vue';

const props = withDefaults(
  defineProps<{
    verdict: 'ok' | 'bad' | 'skip' | 'pending';
    correctText?: string;
    typeLabel?: string;
    position?: number | null;
    total?: number | null;
    topic?: string;
  }>(),
  {
    correctText: '',
    typeLabel: '',
    topic: '',
    position: null,
    total: null,
  }
);

const title = computed(() => {
  if (props.verdict === 'ok') return 'Jó!';
  if (props.verdict === 'bad') return 'Rossz!';
  if (props.verdict === 'pending') return 'Eredmény…';
  return 'Nem válaszoltál';
});

const hint = computed(() => {
  if (props.verdict === 'ok') return 'Szép volt — várj a következőre.';
  if (props.verdict === 'bad') return 'Most nem jött össze.';
  if (props.verdict === 'pending') return 'Számoljuk…';
  return 'A következő kérdésnél próbáld újra.';
});

const stampIcon = computed(() => {
  if (props.verdict === 'ok') return 'sym_r_check_circle';
  if (props.verdict === 'bad') return 'sym_r_cancel';
  if (props.verdict === 'pending') return 'sym_r_hourglass_top';
  return 'sym_r_hourglass_empty';
});
</script>

<style scoped>
.op-interlude-verdict {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-height: 62vh;
  padding:
    24px 20px calc(48px + env(safe-area-inset-bottom, 0px));
  text-align: center;
  color: #fff8f2;
  overflow: hidden;
}

.op-play__stamp {
  animation: op-stamp-in 0.55s cubic-bezier(0.18, 1.4, 0.32, 1) both;
}

.op-play__stamp.is-pending-stamp {
  animation: op-interlude-pulse 1.25s ease-in-out infinite;
  color: #7dd3fc;
  filter: drop-shadow(0 0 14px rgba(125, 211, 252, 0.45));
}

@keyframes op-interlude-pulse {
  0%,
  100% {
    opacity: 0.82;
    transform: scale(1);
  }
  50% {
    opacity: 1;
    transform: scale(1.04);
  }
}

.op-play__burst {
  position: absolute;
  inset: 18%;
  pointer-events: none;
}

.op-play__burst i {
  position: absolute;
  top: 50%;
  left: 50%;
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: #f5b942;
  opacity: 0;
}

.op-interlude-verdict.is-ok .op-play__burst i {
  animation: op-burst 0.9s calc(var(--i) * 28ms) ease-out both;
}

.op-interlude-verdict.is-ok .op-play__burst i:nth-child(3n) { background: #b8ff3c; }
.op-interlude-verdict.is-ok .op-play__burst i:nth-child(3n + 1) { background: #2de2ff; }
.op-interlude-verdict.is-ok .op-play__burst i:nth-child(3n + 2) { background: #ff8a2d; }

.op-interlude-verdict.is-bad .op-play__burst i {
  width: 18px;
  height: 3px;
  border-radius: 2px;
  background: #ff2d6a;
  animation: op-burst 0.7s calc(var(--i) * 22ms) ease-out both;
}

.op-play__burst i:nth-child(1) { --x: 0px; --y: -130px; }
.op-play__burst i:nth-child(2) { --x: 70px; --y: -110px; }
.op-play__burst i:nth-child(3) { --x: 120px; --y: -50px; }
.op-play__burst i:nth-child(4) { --x: 130px; --y: 20px; }
.op-play__burst i:nth-child(5) { --x: 100px; --y: 90px; }
.op-play__burst i:nth-child(6) { --x: 40px; --y: 125px; }
.op-play__burst i:nth-child(7) { --x: -40px; --y: 125px; }
.op-play__burst i:nth-child(8) { --x: -100px; --y: 90px; }
.op-play__burst i:nth-child(9) { --x: -130px; --y: 20px; }
.op-play__burst i:nth-child(10) { --x: -120px; --y: -50px; }
.op-play__burst i:nth-child(11) { --x: -70px; --y: -110px; }
.op-play__burst i:nth-child(12) { --x: 20px; --y: -80px; }
.op-play__burst i:nth-child(13) { --x: 90px; --y: 40px; }
.op-play__burst i:nth-child(14) { --x: -90px; --y: 40px; }

@keyframes op-stamp-in {
  from {
    opacity: 0;
    transform: scale(0.3) rotate(-12deg);
  }
  60% {
    transform: scale(1.12) rotate(4deg);
  }
  to {
    opacity: 1;
    transform: none;
  }
}

@keyframes op-burst {
  0% {
    opacity: 1;
    transform: translate(-50%, -50%) scale(0.4);
  }
  100% {
    opacity: 0;
    transform: translate(calc(-50% + var(--x)), calc(-50% + var(--y))) scale(1.15);
  }
}

.op-interlude-verdict p {
  margin: 0;
  font-size: clamp(32px, 8vw, 48px);
  font-weight: 900;
  line-height: 1.05;
}

.op-interlude-verdict small {
  margin: 0;
  font-size: 17px;
  font-weight: 800;
  color: rgba(255, 248, 242, 0.78);
}

.op-interlude-verdict__answer {
  margin-top: 8px !important;
  max-width: min(28rem, 92vw);
  font-size: clamp(20px, 5vw, 28px) !important;
  font-weight: 800 !important;
  color: #b8ff3c;
  text-wrap: balance;
}

.op-interlude-verdict__next {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 10px;
  margin-top: 12px !important;
  font-size: 18px !important;
  font-weight: 800 !important;
  color: rgba(255, 248, 242, 0.82);
}

.op-interlude-verdict__next span {
  padding: 8px 14px;
  border-radius: 999px;
  background: rgba(255, 248, 242, 0.1);
}

.op-interlude-verdict__cue {
  margin-top: 16px !important;
  font-size: 16px !important;
  font-weight: 800 !important;
  color: #7dd3fc !important;
}

.op-interlude-verdict.is-ok p:first-of-type {
  color: #b8ff3c;
}

.op-interlude-verdict.is-bad p:first-of-type {
  color: #ff8a8a;
}

.op-interlude-verdict.is-skip p:first-of-type {
  color: #f5b942;
}

.op-interlude-verdict.is-pending p:first-of-type {
  color: #7dd3fc;
}

.op-interlude-verdict.is-ok .op-play__stamp {
  color: #b8ff3c;
  filter: drop-shadow(0 0 22px rgba(184, 255, 60, 0.65));
}

.op-interlude-verdict.is-bad .op-play__stamp {
  color: #ff2d6a;
  filter: drop-shadow(0 0 22px rgba(255, 45, 106, 0.65));
}

.op-interlude-verdict.is-skip .op-play__stamp {
  color: #f5b942;
}
</style>