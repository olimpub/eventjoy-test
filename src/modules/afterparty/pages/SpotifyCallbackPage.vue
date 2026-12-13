<template>
  <div class="ap-scope ap-spcb">
    <div class="ap-spcb__card ap-glass">
      <p class="ap-kicker">EventJoy · Afterparty</p>
      <h1>Spotify csatlakozás</h1>
      <p v-if="!failed" class="ap-muted" role="status">Egy pillanat, a Spotify fiók összekapcsolása folyamatban…</p>
      <template v-else>
        <p class="ap-spcb__err" role="alert">{{ message }}</p>
        <button type="button" class="ap-touch ap-play" @click="goBack">Vissza a DJ pulthoz</button>
      </template>
    </div>
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { completeSpotifyCallback } from 'src/modules/afterparty/apSpotify';
import 'src/modules/afterparty/theme.css';

const route = useRoute();
const router = useRouter();
const failed = ref(false);
const message = ref('');
let returnPath = '/';

function goBack() {
  void router.replace(returnPath || '/');
}

onMounted(async () => {
  const result = await completeSpotifyCallback(route.query as Record<string, unknown>);
  returnPath = result.returnPath;
  if (result.ok) {
    await router.replace(returnPath);
    return;
  }
  message.value = result.message;
  failed.value = true;
});
</script>

<style scoped>
.ap-spcb {
  box-sizing: border-box;
  display: grid;
  place-items: center;
  min-height: 100dvh;
  padding: calc(16px + env(safe-area-inset-top)) 20px calc(24px + env(safe-area-inset-bottom));
}

.ap-spcb__card {
  width: min(100%, 420px);
  padding: 24px;
  border: 1px solid var(--ap-line);
  border-radius: 22px;
  background: rgba(16, 25, 43, 0.9);
}

.ap-spcb h1 {
  margin: 4px 0 10px;
  font-size: 1.5rem;
  letter-spacing: -0.03em;
}

.ap-spcb__err {
  margin: 0 0 14px;
  color: #fda4af;
  line-height: 1.45;
}
</style>
