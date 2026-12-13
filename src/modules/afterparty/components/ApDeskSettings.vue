<template>
  <q-dialog
    :model-value="modelValue"
    @update:model-value="emit('update:modelValue', $event)"
    @show="syncDraft"
  >
    <q-card class="st ap-dialog" flat bordered>
      <q-card-section class="st__head">
        <div>
          <p class="ap-kicker">Afterparty</p>
          <h3>Beállítások</h3>
        </div>
        <button type="button" class="dk-icon" aria-label="Bezár" @click="close">
          <q-icon name="sym_r_close" size="22px" />
        </button>
      </q-card-section>

      <q-card-section>
        <form class="st__form" aria-label="Afterparty beállítások" @submit.prevent="save">
          <label class="st__check"><input v-model="draft.AllowReactions" type="checkbox" /> Reakciók</label>
          <label class="st__check"><input v-model="draft.AllowWishes" type="checkbox" /> Kívánságok</label>
          <label class="st__check"><input v-model="draft.AllowWishVotes" type="checkbox" /> Szavazás a kívánságokra</label>
          <label class="st__field">
            Kívánság keret / fő
            <input v-model.number="draft.MaxWishesPerUser" class="dk-field" type="number" min="0" />
          </label>
          <label class="st__field">
            Crossfade (mp)
            <input v-model.number="draft.CrossfadeSeconds" class="dk-field" type="number" min="0" max="30" />
          </label>

          <div class="st__actions">
            <button type="button" class="dk-btn" @click="close">Mégse</button>
            <button type="submit" class="dk-btn dk-btn--accent" :disabled="busy">Mentés</button>
          </div>
        </form>
      </q-card-section>
    </q-card>
  </q-dialog>
</template>

<script setup lang="ts">
import { reactive } from 'vue';
import type { ApDeskSettingsValue } from 'src/modules/afterparty/types';

const props = defineProps<{
  modelValue: boolean;
  value: ApDeskSettingsValue;
  busy?: boolean;
}>();

const emit = defineEmits<{
  'update:modelValue': [value: boolean];
  save: [value: ApDeskSettingsValue];
}>();

const draft = reactive<ApDeskSettingsValue>({ ...props.value });

function syncDraft() {
  Object.assign(draft, props.value);
}

function close() {
  emit('update:modelValue', false);
}

function save() {
  emit('save', { ...draft });
}
</script>

<style scoped>
.st {
  position: relative;
  z-index: 1;
  pointer-events: auto;
  display: flex;
  flex-direction: column;
  width: min(380px, calc(100vw - 32px));
  border-radius: 22px;
  border: 1px solid rgba(245, 185, 66, 0.28);
  background: rgb(12, 16, 28);
  box-shadow: 0 24px 64px rgba(0, 0, 0, 0.55);
}

.st__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-bottom: 0;
}

.st__head h3 {
  margin: 2px 0 0;
  font-size: 1.2rem;
}

.st__form {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.st__check {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 40px;
  font-size: 0.92rem;
}

.st__field {
  display: flex;
  flex-direction: column;
  gap: 6px;
  color: var(--ap-muted);
  font-size: 0.82rem;
}

.st__actions {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
  margin-top: 4px;
}
</style>