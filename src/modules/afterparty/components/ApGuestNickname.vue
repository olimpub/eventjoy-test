<template>
  <form class="gn" @submit.prevent="submit">
    <div class="gn__card">
      <p class="ap-kicker">EventJoy · Afterparty</p>
      <h1>Hogy hívjunk?</h1>
      <p class="gn__hint">
        Ezen a néven jelennek meg a kéréseid a kivetítőn. Később nem kell újra megadnod.
      </p>
      <input
        ref="inputEl"
        v-model="name"
        class="gn__input"
        type="text"
        inputmode="text"
        enterkeyhint="go"
        autocomplete="nickname"
        autocapitalize="words"
        autocorrect="off"
        spellcheck="false"
        maxlength="20"
        placeholder="Becenév"
        aria-label="Becenév"
        :disabled="busy"
      />
      <p class="gn__count" aria-hidden="true">{{ name.trim().length }} / 20</p>
      <p v-if="shownError" class="gn__err" role="alert">{{ shownError }}</p>
      <button type="submit" class="ap-touch gn__go" :disabled="busy || !canSubmit">
        {{ busy ? 'Belépés…' : 'Belépés' }}
      </button>
    </div>
  </form>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';

const props = defineProps<{
  busy: boolean;
  /** Szerver / belépési hiba szöveg (pl. foglalt becenév). */
  error?: string;
  initial?: string;
}>();

const emit = defineEmits<{ submit: [nickname: string] }>();

const name = ref(props.initial || '');
const localError = ref('');
const inputEl = ref<HTMLInputElement | null>(null);

const canSubmit = computed(() => name.value.trim().length >= 2);
const shownError = computed(() => localError.value || props.error || '');

watch(name, () => {
  localError.value = '';
});

function submit() {
  const value = name.value.trim().replace(/\s+/g, ' ');
  if (value.length < 2 || value.length > 20) {
    localError.value = 'A becenév 2 és 20 karakter közötti legyen.';
    return;
  }
  localError.value = '';
  emit('submit', value);
}

onMounted(() => {
  inputEl.value?.focus({ preventScroll: true });
});
</script>

<style scoped>
.gn {
  box-sizing: border-box;
  min-height: 100dvh;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: calc(20px + env(safe-area-inset-top)) calc(18px + env(safe-area-inset-right))
    calc(20px + env(safe-area-inset-bottom)) calc(18px + env(safe-area-inset-left));
}

.gn__card {
  width: 100%;
  max-width: 420px;
  padding: 24px 20px;
  border: 1px solid rgba(245, 185, 66, 0.2);
  border-radius: 26px;
  background: rgba(12, 16, 28, 0.9);
  box-shadow: 0 18px 48px rgba(0, 0, 0, 0.42);
}

.gn__card h1 {
  margin: 6px 0 8px;
  font-size: 2rem;
  line-height: 1.1;
}

.gn__hint {
  margin: 0 0 18px;
  color: var(--ap-muted);
  font-size: 0.95rem;
  line-height: 1.45;
}

.gn__input {
  width: 100%;
  box-sizing: border-box;
  min-height: 64px;
  padding: 0 18px;
  border: 2px solid var(--ap-line);
  border-radius: 18px;
  background: rgba(3, 6, 14, 0.7);
  color: var(--ap-ink);
  /* 16px felett: iOS ne nagyítson rá fókuszkor */
  font-size: 1.5rem;
  font-weight: 700;
  text-align: center;
}

.gn__input:focus {
  outline: none;
  border-color: rgba(245, 185, 66, 0.7);
  box-shadow: 0 0 0 4px rgba(245, 185, 66, 0.14);
}

.gn__count {
  margin: 6px 4px 0;
  text-align: right;
  color: var(--ap-muted);
  font-size: 0.78rem;
}

.gn__err {
  margin: 10px 0 0;
  padding: 10px 12px;
  border-radius: 12px;
  background: rgba(251, 113, 133, 0.14);
  color: #fecdd3;
  font-weight: 650;
  font-size: 0.95rem;
}

.gn__go {
  width: 100%;
  min-height: 60px;
  margin-top: 16px;
  border: 0;
  border-radius: 18px;
  background: linear-gradient(95deg, var(--ap-gold), #e8a82a 45%, var(--ap-teal));
  color: #0b1220;
  font-size: 1.2rem;
  font-weight: 800;
  cursor: pointer;
}

.gn__go:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
</style>
