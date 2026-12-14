<template>
  <div class="ap-qr" :style="{ width: size, height: size }">
    <img v-if="dataUrl" :src="dataUrl" :alt="label" class="ap-qr__img" draggable="false" />
    <span v-else class="ap-qr__ph" aria-hidden="true" />
  </div>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue';
import QRCode from 'qrcode';

const props = withDefaults(
  defineProps<{
    value: string;
    /** CSS méret (pl. "18vw", "240px"). */
    size?: string;
    label?: string;
  }>(),
  { size: '240px', label: 'QR kód' }
);

const dataUrl = ref('');
let seq = 0;

async function render() {
  const value = props.value.trim();
  const mine = ++seq;
  if (!value) {
    dataUrl.value = '';
    return;
  }
  try {
    const url = await QRCode.toDataURL(value, {
      width: 720,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: { dark: '#0b1220', light: '#ffffff' },
    });
    if (mine === seq) dataUrl.value = url;
  } catch (error) {
    console.error('QR generálás sikertelen:', error);
    if (mine === seq) dataUrl.value = '';
  }
}

watch(() => props.value, () => void render(), { immediate: true });
</script>

<style scoped>
.ap-qr {
  display: grid;
  place-items: center;
  box-sizing: border-box;
  padding: 3%;
  border-radius: 16px;
  background: #fff;
  aspect-ratio: 1 / 1;
}

.ap-qr__img {
  width: 100%;
  height: 100%;
  image-rendering: pixelated;
  user-select: none;
}

.ap-qr__ph {
  width: 40%;
  height: 40%;
  border-radius: 50%;
  background: rgba(11, 18, 32, 0.08);
}
</style>
