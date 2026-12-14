<template>
  <section class="op-break">
    <div v-if="poster" class="op-break__mascot-wrap">
      <div class="op-break__mascot-card">
        <OpMascotVideo
          :src="showVideo ? videoSrc : null"
          :poster="poster"
          :loop="!reduceMotion"
        />
      </div>
    </div>
    <p class="op-break__kicker">{{ topic || 'Forduló' }}</p>
    <h1>Következő kérdés</h1>
    <p v-if="position && total" class="op-break__count">
      <strong>{{ position }}</strong>/{{ total }}
    </p>
    <p v-if="typeLabel" class="op-break__type">{{ typeLabel }}</p>
    <p v-if="!(position && total) && remaining > 0" class="op-break__left">
      Még <strong>{{ remaining }}</strong> kérdés van hátra
    </p>
    <p class="op-break__cue">Várj a kvízmesterre</p>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import OpMascotVideo from './OpMascotVideo.vue';

const props = withDefaults(
  defineProps<{
    typeLabel: string;
    remaining: number;
    position?: number | null;
    total?: number | null;
    topic?: string;
    videoSrc?: string | null;
    poster?: string;
    videoEnabled?: boolean;
  }>(),
  { topic: '', position: null, total: null, videoSrc: null, poster: '', videoEnabled: false }
);

const reduceMotion = ref(false);
let motionQuery: MediaQueryList | null = null;

function syncMotion() {
  reduceMotion.value = Boolean(motionQuery?.matches);
}

onMounted(() => {
  motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  syncMotion();
  motionQuery.addEventListener('change', syncMotion);
});

onUnmounted(() => {
  motionQuery?.removeEventListener('change', syncMotion);
});

/* "Kevesebb mozgás" (sok Android telefonon az akkumulátorkímélő / animáció-kikapcsolás is ez): a kabala klip akkor is
   lejátszódik, csak nem ismétlődik, így nem marad végig állókép. */
const showVideo = computed(() => Boolean(props.videoEnabled && props.videoSrc));
</script>

<style scoped>
.op-break {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  min-height: 70vh;
  padding: 24px 20px 80px;
  text-align: center;
  color: #fff8f2;
}

.op-break__mascot-wrap {
  width: min(44vw, 200px);
  margin: 0 0 8px;
}

.op-break__mascot-card {
  aspect-ratio: 9 / 16;
  width: 100%;
  border-radius: 20px;
  overflow: hidden;
  background: #fff;
  box-shadow:
    0 12px 40px rgba(0, 0, 0, 0.35),
    0 0 0 1px rgba(255, 255, 255, 0.12);
}

.op-break__kicker {
  margin: 0;
  font-size: 13px;
  font-weight: 800;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: #f5b942;
}

.op-break h1 {
  margin: 0;
  font-size: clamp(32px, 8vw, 52px);
  font-weight: 900;
  line-height: 0.95;
}

.op-break__count {
  margin: 4px 0 0;
  font-size: 26px;
  font-weight: 800;
  color: rgba(255, 248, 242, 0.78);
}

.op-break__count strong {
  font-size: 44px;
  font-weight: 900;
  color: #f5b942;
}

.op-break__type {
  margin: 8px 0 0;
  padding: 10px 18px;
  border-radius: 999px;
  background: rgba(255, 248, 242, 0.12);
  font-size: 20px;
  font-weight: 900;
}

.op-break__left {
  margin: 8px 0 0;
  font-size: 18px;
  font-weight: 800;
  color: rgba(255, 248, 242, 0.78);
}

.op-break__left strong {
  color: #f5b942;
  font-size: 28px;
}

.op-break__cue {
  margin: 18px 0 0;
  font-size: 16px;
  font-weight: 800;
  color: #7dd3fc;
}

</style>