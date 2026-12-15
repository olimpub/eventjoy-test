<template>
  <q-dialog
    :model-value="modelValue"
    persistent
    transition-show="scale"
    transition-hide="scale"
    @update:model-value="onModel"
    @hide="onHide"
  >
    <q-card class="op-reset-dlg" role="alertdialog" aria-labelledby="op-reset-dlg-title">
      <div class="op-reset-dlg__icon" aria-hidden="true">
        <q-icon name="sym_r_delete_forever" size="28px" />
      </div>
      <h2 id="op-reset-dlg-title" class="op-reset-dlg__title">Teljes visszaállítás</h2>
      <p class="op-reset-dlg__intro">Ez az esemény OlimPub játékállapotát véglegesen alaphelyzetbe állítja:</p>
      <ul class="op-reset-dlg__list">
        <li v-for="line in LINES" :key="line.text">
          <q-icon :name="line.icon" size="18px" aria-hidden="true" />
          <span>{{ line.text }}</span>
        </li>
      </ul>
      <p class="op-reset-dlg__warn">
        <q-icon name="sym_r_warning" size="18px" aria-hidden="true" />
        Nem visszavonható!
      </p>

      <label class="op-reset-dlg__field" for="op-reset-dlg-input">
        A megerősítéshez gépeld be: <b>{{ CONFIRM_WORD }}</b>
      </label>
      <input
        id="op-reset-dlg-input"
        v-model="typed"
        class="op-reset-dlg__input"
        :class="{ 'is-match': matches }"
        type="text"
        inputmode="text"
        autocomplete="off"
        autocapitalize="characters"
        autocorrect="off"
        spellcheck="false"
        :placeholder="CONFIRM_WORD"
        :disabled="busy"
        @keydown.enter.prevent="submit"
      />

      <div class="op-reset-dlg__actions">
        <button type="button" class="op-reset-dlg__btn is-ghost" :disabled="busy" @click="cancel">
          Mégse
        </button>
        <button
          type="button"
          class="op-reset-dlg__btn is-danger"
          :disabled="!matches || busy"
          @click="submit"
        >
          <q-spinner v-if="busy" size="16px" color="white" />
          <span>{{ busy ? 'Visszaállítás…' : 'Végleges visszaállítás' }}</span>
        </button>
      </div>
    </q-card>
  </q-dialog>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useQuasar } from 'quasar';
import { readAxiosErrorMessage, readAxiosHttpStatus } from 'src/utils/apiPayload';
import { resetOpEvent, type OpResetEventResult } from '../opApi';

const props = defineProps<{ modelValue: boolean; eventId: number }>();
const emit = defineEmits<{
  'update:modelValue': [value: boolean];
  done: [result: OpResetEventResult];
}>();

const CONFIRM_WORD = 'RESET';
const LINES = [
  { icon: 'sym_r_restart_alt', text: 'Minden forduló és játék alapállapotba áll' },
  { icon: 'sym_r_scoreboard', text: 'A pontok és a válaszok törlődnek' },
  { icon: 'sym_r_group_remove', text: 'Minden játékos kikerül a csapatából és leválik' },
  { icon: 'sym_r_tv_off', text: 'Minden kijelző leválik' },
  { icon: 'sym_r_person_remove', text: 'A játékosok kikerülnek az eseményről, újra kell csatlakozniuk' },
  { icon: 'sym_r_verified_user', text: 'A kérdésbank, a kvízmester és a szervező hozzáférése megmarad' },
];

const $q = useQuasar();
const typed = ref('');
const busy = ref(false);
/** Dupla kattintás / Enter elleni védelem: a `busy` ref csak a következő renderben tiltja a gombot. */
let submitting = false;

/** Pontosan `RESET` (kis/nagybetű számít), a szélső szóközök nem. */
const matches = computed(() => typed.value.trim() === CONFIRM_WORD);

watch(
  () => props.modelValue,
  (open) => {
    if (open) typed.value = '';
  }
);

function onModel(value: boolean) {
  if (!value && busy.value) return;
  emit('update:modelValue', value);
}

function onHide() {
  typed.value = '';
}

function cancel() {
  if (busy.value) return;
  emit('update:modelValue', false);
}

function failureMessage(err: unknown): string {
  const status = readAxiosHttpStatus(err);
  if (status === 403) {
    return 'Az esemény visszaállításához kvízmester vagy szervező jogosultság kell.';
  }
  return readAxiosErrorMessage(err, 'Az eseményt a szerver nem állította vissza.');
}

async function submit() {
  if (!matches.value || submitting || busy.value) return;
  submitting = true;
  busy.value = true;
  try {
    const result = await resetOpEvent(props.eventId);
    const removed =
      (result.counts.eventUsersDeleted ?? 0) + (result.counts.eventUsersDeactivated ?? 0);
    $q.notify({
      type: 'positive',
      message: removed > 0 ? `Az esemény visszaállítva, ${removed} játékos eltávolítva` : 'Az esemény visszaállítva',
      position: 'top',
      timeout: 2400,
    });
    emit('update:modelValue', false);
    emit('done', result);
  } catch (err) {
    $q.notify({ type: 'negative', message: failureMessage(err), position: 'top' });
  } finally {
    busy.value = false;
    submitting = false;
  }
}
</script>

<style scoped>
.op-reset-dlg {
  width: min(100%, 400px);
  margin: 16px;
  padding: 22px 20px 18px;
  border-radius: 28px;
  background:
    radial-gradient(circle at 12% 0%, rgba(255, 77, 109, 0.22), transparent 45%),
    #170b10;
  border: 1px solid rgba(255, 77, 109, 0.45);
  box-shadow: 0 24px 48px rgba(0, 0, 0, 0.5);
  color: #fff8f2;
}

.op-reset-dlg__icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 52px;
  height: 52px;
  margin: 0 auto 10px;
  border-radius: 18px;
  background: rgba(255, 77, 109, 0.18);
  color: #ff8fa3;
}

.op-reset-dlg__title {
  margin: 0 0 8px;
  font-size: 22px;
  font-weight: 900;
  text-align: center;
  color: #ff8fa3;
}

.op-reset-dlg__intro {
  margin: 0 0 8px;
  font-size: 14px;
  font-weight: 700;
  line-height: 1.4;
  color: rgba(255, 248, 242, 0.85);
}

.op-reset-dlg__list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin: 0 0 10px;
  padding: 0;
  list-style: none;
}

.op-reset-dlg__list li {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 10px;
  border-radius: 12px;
  background: rgba(255, 248, 242, 0.08);
  font-size: 14px;
  font-weight: 700;
  line-height: 1.3;
}

.op-reset-dlg__list li .q-icon {
  flex-shrink: 0;
  color: #ff8fa3;
}

.op-reset-dlg__warn {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0 0 14px;
  font-size: 14px;
  font-weight: 900;
  color: #ffb4b4;
}

.op-reset-dlg__field {
  display: block;
  margin-bottom: 6px;
  font-size: 13px;
  font-weight: 700;
  color: rgba(255, 248, 242, 0.8);
}

.op-reset-dlg__field b {
  color: #ff8fa3;
  letter-spacing: 0.08em;
}

.op-reset-dlg__input {
  box-sizing: border-box;
  width: 100%;
  min-height: 48px;
  margin-bottom: 16px;
  padding: 0 14px;
  border: 2px solid rgba(255, 248, 242, 0.25);
  border-radius: 14px;
  background: rgba(0, 0, 0, 0.3);
  color: #fff8f2;
  font-size: 18px;
  font-weight: 900;
  letter-spacing: 0.1em;
  outline: none;
}

.op-reset-dlg__input:focus {
  border-color: rgba(255, 77, 109, 0.8);
}

.op-reset-dlg__input.is-match {
  border-color: #ff4d6d;
}

.op-reset-dlg__actions {
  display: grid;
  grid-template-columns: 1fr 1.4fr;
  gap: 10px;
}

.op-reset-dlg__btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-height: 48px;
  padding: 0 12px;
  border: 0;
  border-radius: 14px;
  font-size: 14px;
  font-weight: 900;
  cursor: pointer;
}

.op-reset-dlg__btn.is-ghost {
  background: rgba(255, 248, 242, 0.12);
  color: #fff8f2;
}

.op-reset-dlg__btn.is-danger {
  background: #e11d48;
  color: #fff;
}

.op-reset-dlg__btn:disabled {
  cursor: default;
  opacity: 0.4;
}
</style>
