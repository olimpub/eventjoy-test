<template>
  <video
    v-if="src && !fallback"
    ref="videoEl"
    :key="src"
    class="op-mascot-video"
    :src="src"
    :poster="poster || undefined"
    autoplay
    muted
    :loop="loop"
    playsinline
    webkit-playsinline
    preload="auto"
    @loadeddata="tryPlay"
    @canplay="tryPlay"
    @playing="onPlaying"
    @error="onError"
  />
  <img
    v-else-if="poster"
    class="op-mascot-video op-mascot-video--poster"
    :src="poster"
    alt=""
    draggable="false"
  />
</template>

<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';

export type OpMascotPlaybackOutcome = 'playing' | 'blocked' | 'error' | 'poster-only';

const props = withDefaults(
  defineProps<{
    src?: string | null;
    poster?: string;
    loop?: boolean;
  }>(),
  { src: null, poster: '', loop: true }
);

const emit = defineEmits<{
  playback: [payload: { outcome: OpMascotPlaybackOutcome; reason?: string }];
}>();

const fallback = ref(false);
const videoEl = ref<HTMLVideoElement | null>(null);

/** Első érintés / kattintás: a telefon (iOS Alacsony fogyasztás, Android adatkímélő) a némított autoplay-t is blokkolhatja. */
const GESTURE_EVENTS = ['touchstart', 'pointerdown', 'click', 'keydown'] as const;
let gestureArmed = false;

function emitPlayback(outcome: OpMascotPlaybackOutcome, reason?: string) {
  emit('playback', { outcome, reason });
}

function disarmGesture() {
  if (!gestureArmed) return;
  gestureArmed = false;
  for (const name of GESTURE_EVENTS) document.removeEventListener(name, onGesture, true);
}

function armGesture() {
  if (gestureArmed) return;
  gestureArmed = true;
  for (const name of GESTURE_EVENTS) document.addEventListener(name, onGesture, { capture: true, passive: true });
}

function onGesture() {
  disarmGesture();
  tryPlay();
}

function onPlaying() {
  emitPlayback('playing');
}

function reportPosterOnly() {
  if ((!props.src || fallback.value) && props.poster) emitPlayback('poster-only');
}

/**
 * A Vue a `muted`-et DOM propertyként állítja, az attribútum nem kerül ki: iOS Safari ilyenkor nem engedi az
 * autoplay-t. Ezért indításkor minden lejátszási feltételt kézzel is beállítunk, és a `play()` elutasítása esetén
 * az első érintésre újrapróbáljuk.
 */
function tryPlay() {
  const el = videoEl.value;
  if (!el || fallback.value) return;
  el.muted = true;
  el.defaultMuted = true;
  el.setAttribute('muted', '');
  el.setAttribute('playsinline', '');
  el.setAttribute('webkit-playsinline', '');
  if (!el.paused && !el.ended) {
    disarmGesture();
    return;
  }
  let result: Promise<void> | undefined;
  try {
    result = el.play();
  } catch (error) {
    const name = error instanceof Error ? error.name : '';
    if (name === 'NotAllowedError') emitPlayback('blocked', name);
    armGesture();
    return;
  }
  if (result && typeof result.then === 'function') {
    result
      .then(disarmGesture)
      .catch((error: unknown) => {
        const name = error instanceof Error ? error.name : '';
        if (name === 'NotAllowedError') emitPlayback('blocked', name);
        armGesture();
      });
  }
}

function onVisible() {
  if (document.visibilityState === 'visible') tryPlay();
}

function onError() {
  const el = videoEl.value;
  const code = el?.error?.code;
  emitPlayback('error', code != null ? String(code) : undefined);
  fallback.value = true;
  disarmGesture();
  void nextTick(reportPosterOnly);
}

watch(
  () => props.src,
  () => {
    fallback.value = false;
    void nextTick(() => {
      tryPlay();
      reportPosterOnly();
    });
  }
);

watch([() => props.src, () => props.poster, fallback], () => reportPosterOnly(), { immediate: true });

onMounted(() => {
  document.addEventListener('visibilitychange', onVisible);
  window.addEventListener('pageshow', onVisible);
  void nextTick(tryPlay);
});

onBeforeUnmount(() => {
  document.removeEventListener('visibilitychange', onVisible);
  window.removeEventListener('pageshow', onVisible);
  disarmGesture();
});

defineExpose({ retryPlay: tryPlay });
</script>

<style scoped>
.op-mascot-video {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: contain;
  object-position: center bottom;
  background: #fff;
  user-select: none;
  pointer-events: none;
}

.op-mascot-video--poster {
  background: #fff;
}
</style>