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

const props = withDefaults(
  defineProps<{
    src?: string | null;
    poster?: string;
    loop?: boolean;
  }>(),
  { src: null, poster: '', loop: true }
);

const fallback = ref(false);
const videoEl = ref<HTMLVideoElement | null>(null);

/** Első érintés / kattintás: a telefon (iOS Alacsony fogyasztás, Android adatkímélő) a némított autoplay-t is blokkolhatja. */
const GESTURE_EVENTS = ['touchstart', 'pointerdown', 'click', 'keydown'] as const;
let gestureArmed = false;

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
  } catch {
    armGesture();
    return;
  }
  if (result && typeof result.then === 'function') {
    result.then(disarmGesture).catch(() => armGesture());
  }
}

function onVisible() {
  if (document.visibilityState === 'visible') tryPlay();
}

function onError() {
  fallback.value = true;
  disarmGesture();
}

watch(
  () => props.src,
  () => {
    fallback.value = false;
    void nextTick(tryPlay);
  }
);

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
