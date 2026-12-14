<template>
  <video
    v-if="src && !fallback"
    :key="src"
    class="op-mascot-video"
    :src="src"
    :poster="poster || undefined"
    autoplay
    muted
    :loop="loop"
    playsinline
    preload="auto"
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
import { ref, watch } from 'vue';

const props = withDefaults(
  defineProps<{
    src?: string | null;
    poster?: string;
    loop?: boolean;
  }>(),
  { src: null, poster: '', loop: true }
);

const fallback = ref(false);

watch(
  () => props.src,
  () => {
    fallback.value = false;
  }
);

function onError() {
  fallback.value = true;
}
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