<template>
  <div
    class="op-play"
    :class="[`is-${phase}`, face === 'game' ? 'is-game' : 'is-quiz', { 'is-hot': shownRatio < 0.22, 'is-intro': !!intro }]"
    :style="{ '--c': frameColor, '--p': shownRatio }"
  >
    <div class="op-play__mesh" aria-hidden="true" />
    <p class="op-play__live">
      <b>{{ face === 'game' ? 'Játék' : 'Kvíz' }}</b>
      <em v-if="topic">{{ topic }}</em>
      <span v-if="questionTotal > 0" class="op-play__qcount">{{ questionNo }}. kérdés / {{ questionTotal }}</span>
      <small v-if="face === 'game'">Csak a leggyorsabb helyes kap pontot.</small>
    </p>
    <div v-if="mascotChipHasTeam && !hidePackChip" class="op-play__pack-chip">
      <OpMascotStatusChip
        compact
        :status="mascotChipStatus"
        :done="mascotChipDone"
        :total="mascotChipTotal"
        :ratio="mascotChipRatio"
        :has-team="mascotChipHasTeam"
        :last-playback="mascotChipPlayback"
        @download="$emit('mascot-chip-download')"
      />
    </div>
    <div
      v-if="!intro && !spoken"
      class="op-play__frame"
      :style="{ '--p': shownRatio, '--c': frameColor }"
      aria-hidden="true"
    />

    <header v-if="!intro && !displayVerdict && phase !== 'wait' && !spoken" class="op-play__top">
      <div class="op-play__meta">
        <span class="op-play__kind">{{ typeLabel }}</span>
      </div>
    </header>

    <section v-if="phase === 'wait'" class="op-play__wait">
      <p>Várj a kvízmesterre</p>
      <small>A kérdés akkor jön, amikor elindítja.</small>
    </section>

    <section v-else-if="intro === 'read'" class="op-play__hero">
      <p class="op-play__prompt is-hero">{{ question?.prompt }}</p>
      <div v-if="hasQuestionMedia" class="op-play__media">
        <img :src="mediaSrc" alt="" />
      </div>
    </section>

    <section
      v-else-if="displayVerdict"
      :key="resultRevealKey"
      class="op-play__result"
      :class="[`is-${displayVerdict}`, postVerdictAnim >= 0 ? `is-anim-${postVerdictAnim % 3}` : '']"
    >
      <!-- 1. Helyes / Helytelen -->
      <p class="op-play__result-title">{{ resultTitle }}</p>

      <!-- 2. Kabala animáció: kicsi, középre igazítva -->
      <div
        v-if="showResultMascot"
        class="op-play__result-mascot"
        :class="{ 'is-tap-retry': resultMascotTapRetry }"
        role="presentation"
        @click="onResultMascotTap"
      >
        <OpMascotVideo
          ref="resultMascotVideoRef"
          :src="showMascotVideo ? mascotVideoSrc : null"
          :poster="mascotPoster"
          :loop="false"
          @playback="onResultMascotPlayback"
        />
      </div>
      <div v-else class="op-play__stamp">
        <q-icon :name="resultStampIcon" size="56px" />
      </div>

      <!-- 3. Emoji beküldése, kicsi számlálóval -->
      <div v-if="showReacts" class="op-play__reacts-wrap">
        <div class="op-play__reacts">
          <button
            v-for="row in reacts"
            :key="row.id"
            type="button"
            class="op-play__react"
            :class="{ 'is-on': reaction === row.id, 'is-dim': reactTapsLeft <= 0 }"
            :disabled="reactTapsLeft <= 0"
            :aria-label="row.label"
            @click="pickReact(row.id)"
          >
            {{ row.glyph }}
          </button>
        </div>
        <span class="op-play__reacts-left" aria-live="polite">
          {{ reactTapsLeft > 0 ? `${reactTapsLeft}×` : '✓' }}
        </span>
      </div>

      <!-- 4. Következő kérdés: addig marad, amíg a kvízmester nem indítja -->
      <div class="op-play__next">
        <span class="op-play__next-label">Következő kérdés</span>
        <b v-if="nextInfo && nextInfo.position && nextInfo.total">
          {{ nextInfo.position }}/{{ nextInfo.total }}
          <template v-if="nextInfo.typeLabel"> · {{ nextInfo.typeLabel }}</template>
        </b>
        <b v-else-if="nextInfo && nextInfo.typeLabel">{{ nextInfo.typeLabel }}</b>
        <small>Várj a kvízmesterre</small>
      </div>
    </section>

    <template v-else>
      <div class="op-play__stage">
        <div class="op-play__answers">
          <p class="op-play__prompt">{{ question?.prompt }}</p>
          <p v-if="listen" class="op-play__listen">Szóban válaszoltok.</p>
          <template v-else>
          <div v-if="type === 'freetext'" class="op-play__free">
            <input
              ref="freeInput"
              v-model="freeText"
              type="text"
              inputmode="text"
              autocomplete="off"
              enterkeyhint="send"
              placeholder="Írd ide…"
              :disabled="locked"
              @keydown.enter.prevent="send"
            />
          </div>
          <div v-else-if="type === 'match'" class="op-play__match">
            <div class="op-play__col">
              <button
                v-for="row in options"
                :key="`l-${row.i}`"
                type="button"
                class="op-play__opt"
                :class="[`c-${row.i % 4}`, { 'is-on': pickLeft === row.i, 'is-pair': matchBind[row.i] != null }]"
                :disabled="locked"
                @click="tapLeft(row.i)"
              >
                {{ row.text }}
              </button>
            </div>
            <div class="op-play__col">
              <button
                v-for="right in rights"
                :key="`r-${right.i}`"
                type="button"
                class="op-play__opt"
                :class="rightClass(right.i)"
                :disabled="locked"
                @click="tapRight(right.i)"
              >
                {{ right.text }}
              </button>
            </div>
          </div>
          <div v-else-if="type === 'category'" class="op-play__cats">
            <div class="op-play__catrow">
              <button
                v-for="(cat, n) in cats"
                :key="`cat-${cat}-${n}`"
                type="button"
                class="op-play__cat"
                :class="[`k-${n % 2}`, { 'is-on': pickCat === cat }]"
                :disabled="locked"
                @click="tapCat(cat)"
              >
                {{ cat }}
              </button>
            </div>
            <div class="op-play__split" aria-hidden="true" />
            <div class="op-play__catlist">
              <button
                v-for="(row, n) in catItems"
                :key="`it-${row.i}`"
                type="button"
                class="op-play__opt"
                :class="[`c-${n % 6}`, { 'is-on': !!itemCat[row.i] }]"
                :disabled="locked"
                @click="tapCatItem(row.i)"
              >
                <span class="op-play__opt-text">{{ row.text }}</span>
                <span v-if="itemCat[row.i]" class="op-play__opt-chip">{{ itemCat[row.i] }}</span>
              </button>
            </div>
          </div>
          <div v-else-if="type === 'order'" class="op-play__order">
            <button
              v-for="row in orderRows"
              :key="`ord-${row.i}`"
              type="button"
              class="op-play__opt"
              :class="[`c-${orderColor(row.i)}`, { 'is-on': isPicked(row.i) }]"
              :disabled="locked"
              @click="tapOption(row.i)"
            >
              <span class="op-play__opt-text">{{ row.text }}</span>
              <span v-if="orderOf(row.i)" class="op-play__opt-chip is-num">{{ orderOf(row.i) }}</span>
            </button>
          </div>
          <div v-else class="op-play__grid" :class="{ 'is-wide': options.length > 4 }">
            <button
              v-for="(row, n) in options"
              :key="`o-${row.i}`"
              type="button"
              class="op-play__opt"
              :class="[`c-${n % 4}`, { 'is-on': isPicked(row.i) }]"
              :disabled="locked"
              @click="tapOption(row.i)"
            >
              {{ row.text }}
            </button>
          </div>
          <button
            v-if="!listen"
            type="button"
            class="op-play__send"
            :class="{ 'is-ready': canSend && !locked, 'is-done': locked }"
            :disabled="locked || !canSend"
            @click="send"
          >
            {{ locked ? 'Bent van' : 'Küldés' }}
          </button>
          </template>
        </div>

        <div class="op-play__media" :class="{ 'is-logo': !hasQuestionMedia }">
          <img :src="mediaSrc" alt="" />
        </div>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, watch } from 'vue';
import { opTrace } from '../opTrace';
import {
  isNoOptionsType,
  normalizeOpTypeCode,
  OP_REACT_MAX_TAPS_PER_QUESTION,
  OP_REACT_TAP_COOLDOWN_MS,
  opTypeLabel,
} from '../constants';
import type { OpQuestionPreviewModel } from '../opData';
import OpMascotVideo, { type OpMascotPlaybackOutcome } from './OpMascotVideo.vue';
import OpMascotStatusChip from './OpMascotStatusChip.vue';
import type { OpMascotPackStatusExtended } from '../useOpMascotPack';
import olimpubWordmark from 'src/assets/brand/modules/olimpub/olimpub_logo_full_knockout.png';

const props = withDefaults(
  defineProps<{
    question: OpQuestionPreviewModel | null;
    mediaUrl?: string | null;
    remainingRatio?: number;
    remainingSec?: number;
    phase?: 'wait' | 'play';
    demo?: boolean;
    face?: 'quiz' | 'game';
    questionNo?: number;
    questionTotal?: number;
    skipIntro?: boolean;
    holdRead?: boolean;
    introMs?: number;
    listenOnly?: boolean;
    accepting?: boolean;
    paused?: boolean;
    submitFailed?: number;
    /** Beküldés utáni helyi ítélet — a kérdésoldal zárolva marad a következő Indításig. */
    postVerdict?: 'ok' | 'bad' | 'skip' | null;
    postVerdictAnim?: number;
    /** A szerver szerint már beküldött válasz (pl. oldalfrissítés után): „Elküldve”, új beküldés nélkül. */
    alreadySent?: boolean;
    /** Csapat kabalája: manifest `correct` / `wrong` / `waiting` klip (object URL). */
    mascotVideoSrc?: string | null;
    mascotPoster?: string;
    mascotVideoEnabled?: boolean;
    /** „Következő kérdés” blokk a zárolt eredményképernyőn. */
    nextInfo?: { position: number | null; total: number | null; typeLabel: string; topic?: string } | null;
    mascotChipStatus?: OpMascotPackStatusExtended;
    mascotChipDone?: number;
    mascotChipTotal?: number;
    mascotChipRatio?: number;
    mascotChipHasTeam?: boolean;
    mascotChipPlayback?: { outcome: OpMascotPlaybackOutcome; reason?: string } | null;
    /** A szülő oldal sticky státuszsávjában van az animáció-chip. */
    hidePackChip?: boolean;
  }>(),
  {
    mediaUrl: null,
    remainingRatio: 1,
    remainingSec: 0,
    phase: 'play',
    demo: false,
    face: 'quiz',
    questionNo: 0,
    questionTotal: 0,
    skipIntro: false,
    holdRead: false,
    introMs: 3000,
    listenOnly: false,
    accepting: true,
    paused: false,
    submitFailed: 0,
    postVerdict: null,
    postVerdictAnim: 0,
    alreadySent: false,
    mascotVideoSrc: null,
    mascotPoster: '',
    mascotVideoEnabled: false,
    nextInfo: null,
    mascotChipStatus: 'idle',
    mascotChipDone: 0,
    mascotChipTotal: 0,
    mascotChipRatio: 0,
    mascotChipHasTeam: false,
    mascotChipPlayback: null,
    hidePackChip: false,
  }
);

const emit = defineEmits<{
  submitted: [payload: Record<string, unknown>];
  ready: [];
  reacted: [id: string];
  'mascot-playback': [payload: { reaction: string; outcome: OpMascotPlaybackOutcome; reason?: string }];
  'mascot-chip-download': [];
}>();

const resultMascotVideoRef = ref<InstanceType<typeof OpMascotVideo> | null>(null);
const resultMascotTapRetry = ref(false);

function verdictReactionKey(): string {
  const v = displayVerdict.value;
  if (v === 'ok') return 'correct';
  if (v === 'bad') return 'wrong';
  return 'waiting';
}

function onResultMascotPlayback(payload: { outcome: OpMascotPlaybackOutcome; reason?: string }) {
  resultMascotTapRetry.value = payload.outcome === 'blocked';
  emit('mascot-playback', { reaction: verdictReactionKey(), ...payload });
}

function onResultMascotTap() {
  resultMascotVideoRef.value?.retryPlay();
}

const reacts = [
  { id: 'heart', glyph: '❤️', label: 'Szív' },
  { id: 'laugh', glyph: '😂', label: 'Röhög' },
  { id: 'fire', glyph: '🔥', label: 'Tűz' },
  { id: 'sad', glyph: '😢', label: 'Szomorú' },
  { id: 'poop', glyph: '💩', label: 'Kaki' },
] as const;

const mixSeed = ref(Math.floor(Math.random() * 1e9) + 1);
const intro = ref<'read' | null>(null);
const verdict = ref<'sent' | null>(null);

const displayVerdict = computed(() => props.postVerdict ?? (verdict.value === 'sent' ? 'sent' : null));

/** Újrarakja az eredmény DOM-ot, hogy a stamp/burst CSS animáció lefusson (sent→ok váltásnál egyébként kimarad). */
const resultRevealKey = computed(() => {
  const v = displayVerdict.value;
  if (!v) return 'none';
  if (props.postVerdict) {
    return `post-${props.postVerdict}-${props.postVerdictAnim}`;
  }
  return `local-${v}`;
});

const resultStampIcon = computed(() => {
  const v = displayVerdict.value;
  if (v === 'ok') return 'sym_r_check_circle';
  if (v === 'bad') return 'sym_r_cancel';
  if (v === 'skip') return 'sym_r_hourglass_empty';
  return 'sym_r_task_alt';
});

const resultTitle = computed(() => {
  const v = displayVerdict.value;
  if (v === 'ok') return 'Helyes válasz!';
  if (v === 'bad') return 'Helytelen válasz';
  if (v === 'skip') return 'Nem válaszoltál';
  return 'Elküldve';
});

const reaction = ref<string | null>(null);
const reactTapCount = ref(0);
const reactArmed = ref(false);
let lastReactTapAt = 0;
const reactTapsLeft = computed(() =>
  Math.max(0, OP_REACT_MAX_TAPS_PER_QUESTION - reactTapCount.value)
);
let introTimer: number | null = null;
const locked = ref(false);
const pickLeft = ref<number | null>(null);
const pickCat = ref('');
const freeText = ref('');
const freeInput = ref<HTMLInputElement | null>(null);
const picked = ref<number[]>([]);
const itemCat = reactive<Record<number, string>>({});
const matchBind = reactive<Record<number, number>>({});

const type = computed(
  () => normalizeOpTypeCode(String(props.question?.type || '')) || String(props.question?.type || 'single')
);
const typeLabel = computed(() => opTypeLabel(type.value));
/** Szóbeli feladat (no_options): csak az instrukció látszik, nincs típus, opció, tipp, bevezető és időkeret. */
const spoken = computed(() => isNoOptionsType(type.value));
const listen = computed(() => props.listenOnly || spoken.value);
const topic = computed(() => props.question?.topic?.trim() || '');
const hasQuestionMedia = computed(() => Boolean(props.mediaUrl));
const mediaSrc = computed(() => props.mediaUrl || olimpubWordmark);
const remainingRatio = computed(() => Math.max(0, Math.min(1, props.remainingRatio)));
const leftSec = computed(() =>
  props.remainingSec != null
    ? props.remainingSec
    : remainingRatio.value * (props.question?.timeSec || 0)
);
const showReacts = computed(
  () => displayVerdict.value === 'ok' || displayVerdict.value === 'bad' || displayVerdict.value === 'sent'
);
const showMascotVideo = computed(
  () => Boolean(props.mascotVideoEnabled && props.mascotVideoSrc && props.mascotPoster)
);
const showResultMascot = computed(
  /* A klip még töltődhet: ilyenkor is a kabala állóképe látszik (OpMascotVideo poster fallback), nem az ikon. */
  () => Boolean(props.postVerdict && props.postVerdict !== 'sent' && (showMascotVideo.value || props.mascotPoster))
);
const shownRatio = computed(() => (intro.value || spoken.value ? 1 : remainingRatio.value));
const frameColor = computed(() => {
  if (props.face === 'game') {
    if (shownRatio.value > 0.45) return '#22d3ee';
    if (shownRatio.value > 0.22) return '#818cf8';
    return '#34d399';
  }
  if (shownRatio.value > 0.45) return '#f5b942';
  if (shownRatio.value > 0.22) return '#ff8a2d';
  return '#ff2d6a';
});

function stopIntro() {
  if (introTimer != null) {
    window.clearTimeout(introTimer);
    introTimer = null;
  }
}

function focusFreeInput() {
  if (type.value !== 'freetext' || locked.value || props.phase === 'wait' || intro.value || verdict.value) return;
  void nextTick(() => {
    const el = freeInput.value;
    if (!el || el.disabled) return;
    el.focus({ preventScroll: true });
  });
}

function finishIntro() {
  stopIntro();
  intro.value = null;
  emit('ready');
  focusFreeInput();
}

function startIntro() {
  stopIntro();
  if (props.postVerdict || props.alreadySent) {
    intro.value = null;
    return;
  }
  if (props.holdRead && !spoken.value && props.phase !== 'wait' && props.question?.prompt && props.face !== 'game') {
    intro.value = 'read';
    return;
  }
  const hold = Math.max(0, Number(props.introMs) || 0);
  if (
    props.phase === 'wait' ||
    !props.question?.prompt ||
    props.face === 'game' ||
    props.skipIntro ||
    spoken.value ||
    hold <= 0
  ) {
    intro.value = null;
    if (props.question?.prompt && props.phase !== 'wait') emit('ready');
    return;
  }
  intro.value = 'read';
  introTimer = window.setTimeout(finishIntro, hold);
}

function mixList<T>(list: T[], seed: number): T[] {
  const out = [...list];
  let s = (seed || 1) >>> 0;
  for (let i = out.length - 1; i > 0; i -= 1) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    const j = s % (i + 1);
    const keep = out[i];
    out[i] = out[j] as T;
    out[j] = keep as T;
  }
  return out;
}

const rawOptions = computed(() =>
  (props.question?.answers || [])
    .map((item, i) => ({
      i,
      text: String(item || '').trim(),
      match: String(props.question?.matches?.[i] || '').trim(),
    }))
    .filter((row) => row.text)
);

const options = computed(() => mixList(rawOptions.value, mixSeed.value));

const rights = computed(() => {
  const fromMatch = rawOptions.value
    .map((row) => ({ i: row.i, text: row.match }))
    .filter((row) => row.text);
  const source = fromMatch.length ? fromMatch : rawOptions.value.map((row) => ({ i: row.i, text: row.text }));
  return mixList(source, mixSeed.value + 97);
});

const cats = computed(() => {
  const listed = (props.question?.categories || []).map((item) => String(item || '').trim()).filter(Boolean);
  if (listed.length) return [...new Set(listed)].slice(0, 2);
  const named = options.value.map((row) => row.match).filter(Boolean);
  return [...new Set(named)].slice(0, 2);
});

const catItems = computed(() => mixList(options.value.slice(0, 6), mixSeed.value + 13));
const orderItems = computed(() => mixList(rawOptions.value.slice(0, 5), mixSeed.value + 29));
const orderRows = computed(() => orderItems.value);

const canSend = computed(() => {
  if (!props.accepting || listen.value) return false;
  if (type.value === 'freetext') return Boolean(freeText.value.trim());
  if (type.value === 'category') {
    return options.value.length > 0 && options.value.every((row) => itemCat[row.i]);
  }
  if (type.value === 'match') {
    return options.value.length > 0 && options.value.every((row) => matchBind[row.i] != null);
  }
  if (type.value === 'order') {
    return orderItems.value.length > 0 && picked.value.length === orderItems.value.length;
  }
  return picked.value.length > 0;
});


function send() {
  if (locked.value || !canSend.value) return;
  if ((props.remainingSec ?? 1) <= 0 || props.paused) return;
  locked.value = true;
  /* Amíg nincs ítélet (szerver válasz), semleges „Elküldve” látszik, nem találgatunk jó/rossz között. */
  if (!props.postVerdict) verdict.value = 'sent';
  reactArmed.value = leftSec.value >= 3;
  emit('submitted', {
    TypeCode: type.value,
    Indexes: picked.value.slice(),
    Text: freeText.value.trim(),
    Buckets: { ...itemCat },
    Matches: { ...matchBind },
  });
}

watch(
  () => props.submitFailed,
  (n, prev) => {
    if (!n || n === prev) return;
    locked.value = false;
    verdict.value = null;
  }
);

watch(
  () => props.postVerdict,
  (v) => {
    if (v) verdict.value = null;
  }
);

/* A szerver már fogadta a választ (pl. oldalfrissítés után érkező OpLive): semleges „Elküldve”, nincs újabb beküldés. */
watch(
  () => props.alreadySent,
  (sent) => {
    if (!sent || props.postVerdict) return;
    locked.value = true;
    verdict.value = 'sent';
  }
);

function pickReact(id: string) {
  if (reactTapCount.value >= OP_REACT_MAX_TAPS_PER_QUESTION) return;
  const now = Date.now();
  if (now - lastReactTapAt < OP_REACT_TAP_COOLDOWN_MS) return;
  lastReactTapAt = now;
  reactTapCount.value += 1;
  reaction.value = id;
  emit('reacted', id);
}

function isPicked(index: number) {
  return picked.value.includes(index);
}

function orderOf(index: number) {
  const at = picked.value.indexOf(index);
  return at >= 0 ? String(at + 1) : '';
}

function orderColor(index: number) {
  const at = orderItems.value.findIndex((row) => row.i === index);
  return (at >= 0 ? at : index) % 5;
}

function tapOption(index: number) {
  if (type.value === 'single') {
    picked.value = [index];
    return;
  }
  if (type.value === 'multi') {
    picked.value = picked.value.includes(index)
      ? picked.value.filter((item) => item !== index)
      : [...picked.value, index];
    return;
  }
  if (type.value === 'order') {
    picked.value = picked.value.includes(index)
      ? picked.value.filter((item) => item !== index)
      : [...picked.value, index];
  }
}

function leftOfRight(rightIndex: number) {
  const found = Object.entries(matchBind).find(([, right]) => right === rightIndex);
  return found ? Number(found[0]) : null;
}

function rightClass(rightIndex: number) {
  const left = leftOfRight(rightIndex);
  if (left == null) return ['c-ghost'];
  return [`c-${left % 4}`, 'is-pair'];
}

function unpairLeft(leftIndex: number) {
  delete matchBind[leftIndex];
  if (pickLeft.value === leftIndex) pickLeft.value = null;
}

function tapLeft(index: number) {
  if (locked.value) return;
  if (matchBind[index] != null) {
    unpairLeft(index);
    return;
  }
  pickLeft.value = pickLeft.value === index ? null : index;
}

function tapRight(rightIndex: number) {
  if (locked.value) return;
  const owner = leftOfRight(rightIndex);
  if (owner != null) {
    unpairLeft(owner);
    return;
  }
  if (pickLeft.value == null) return;
  matchBind[pickLeft.value] = rightIndex;
  pickLeft.value = null;
}

function tapCat(cat: string) {
  if (locked.value) return;
  pickCat.value = pickCat.value === cat ? '' : cat;
}

function tapCatItem(index: number) {
  if (locked.value) return;
  if (itemCat[index]) {
    delete itemCat[index];
    return;
  }
  if (!pickCat.value) return;
  itemCat[index] = pickCat.value;
}

let seededPrompt: string | null = null;
watch(
  () => `${props.phase}\0${props.question?.prompt || ''}`,
  () => {
    /* Új kérdésnél új sorrend; ugyanazon a kérdésen belül (kattintás, fázisváltás) a sorrend állandó. */
    const prompt = props.question?.prompt || '';
    if (prompt !== seededPrompt) {
      seededPrompt = prompt;
      mixSeed.value = Math.floor(Math.random() * 1e9) + 1;
    }
    if (props.postVerdict) {
      locked.value = true;
    } else if (props.alreadySent) {
      locked.value = true;
      verdict.value = 'sent';
    } else {
      locked.value = false;
      verdict.value = null;
    }
    reaction.value = null;
    reactTapCount.value = 0;
    lastReactTapAt = 0;
    reactArmed.value = false;
    picked.value = [];
    pickLeft.value = null;
    pickCat.value = cats.value[0] || '';
    freeText.value = '';
    Object.keys(itemCat).forEach((key) => delete itemCat[Number(key)]);
    Object.keys(matchBind).forEach((key) => delete matchBind[Number(key)]);
    startIntro();
    if (!intro.value) focusFreeInput();
  },
  { immediate: true }
);

/**
 * Felolvasás tartása (`holdRead`): a szerver még nem indította a válaszidőt.
 * - Feloldáskor (Op.StartClock) a felolvasó nézet véget ér, és megjelennek az opciók.
 * - Újranyitáskor (Op.ReopenQuestion ugyanarra a kérdésre) a nézet visszalép a felolvasásra, és a korábbi tipp törlődik.
 */
watch(
  () => props.holdRead,
  (hold, was) => {
    if (hold === was) return;
    if (!hold) {
      if (intro.value === 'read' && introTimer == null) finishIntro();
      return;
    }
    if (props.phase === 'wait' || !props.question?.prompt || props.face === 'game') return;
    locked.value = false;
    verdict.value = null;
    reaction.value = null;
    reactTapCount.value = 0;
    lastReactTapAt = 0;
    reactArmed.value = false;
    picked.value = [];
    pickLeft.value = null;
    pickCat.value = cats.value[0] || '';
    freeText.value = '';
    Object.keys(itemCat).forEach((key) => delete itemCat[Number(key)]);
    Object.keys(matchBind).forEach((key) => delete matchBind[Number(key)]);
    startIntro();
  }
);

watch(
  () => props.remainingSec,
  (sec) => {
    if ((props.question?.timeSec || 0) <= 0) return;
    if (sec != null && sec <= 0 && !verdict.value && !intro.value) locked.value = true;
  }
);

onMounted(() => {
  /* Időmérés: a kérdésoldal mikor épült fel ezen a telefonon (a `key` kérdésenként stabil, így újraépülés = új kérdés). */
  opTrace('OpPlayerStage mounted', {
    prompt: (props.question?.prompt || '').slice(0, 40),
    timeSec: props.question?.timeSec ?? null,
    holdRead: props.holdRead,
    remainingSec: props.remainingSec ?? null,
  });
});
onUnmounted(stopIntro);
</script>

<style scoped>
.op-play {
  position: relative;
  isolation: isolate;
  display: flex;
  flex-direction: column;
  min-height: 560px;
  height: 100%;
  overflow: hidden;
  border-radius: 24px;
  background: #07030f;
  color: #fff8f2;
}

.op-play__mesh {
  position: absolute;
  inset: 0;
  z-index: 0;
  background:
    radial-gradient(ellipse 80% 50% at 20% -10%, rgba(255, 45, 106, 0.35), transparent 55%),
    radial-gradient(ellipse 70% 40% at 100% 10%, rgba(45, 226, 255, 0.22), transparent 50%),
    radial-gradient(ellipse 60% 40% at 50% 110%, rgba(245, 185, 66, 0.18), transparent 50%);
}

.op-play.is-game .op-play__mesh {
  background:
    radial-gradient(ellipse 80% 50% at 15% -10%, rgba(34, 211, 238, 0.42), transparent 55%),
    radial-gradient(ellipse 70% 45% at 100% 0%, rgba(99, 102, 241, 0.38), transparent 52%),
    radial-gradient(ellipse 60% 40% at 50% 110%, rgba(16, 185, 129, 0.22), transparent 50%);
}

.op-play__live {
  position: relative;
  z-index: 9;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin: 12px 56px 0 14px;
}

.op-play__live b {
  padding: 6px 12px;
  border-radius: 999px;
  background: #ff4d6d;
  color: #2a0610;
  font-size: 13px;
  font-weight: 900;
  letter-spacing: 0.06em;
  text-transform: uppercase;
}

.op-play.is-game .op-play__live b {
  background: #22d3ee;
  color: #042433;
}

.op-play__live .op-play__qcount {
  margin-left: auto;
  font-size: 14px;
  font-weight: 900;
  white-space: nowrap;
}

.op-play__pack-chip {
  position: relative;
  z-index: 9;
  margin: 0 14px 6px;
  padding-right: 48px;
  max-width: 100%;
}

.op-play__live em {
  font-style: normal;
  font-size: 14px;
  font-weight: 800;
  color: #ffe8c2;
}

.op-play.is-game .op-play__live em {
  color: #a5f3fc;
}

.op-play__live small {
  flex: 1 0 100%;
  font-size: 12px;
  font-weight: 800;
  color: #67e8f9;
}

.op-play.is-hot .op-play__mesh {
  background:
    radial-gradient(ellipse 90% 55% at 50% -10%, rgba(255, 45, 106, 0.5), transparent 58%),
    radial-gradient(ellipse 70% 40% at 100% 20%, rgba(255, 138, 45, 0.25), transparent 50%);
}

.op-play.is-game.is-hot .op-play__mesh {
  background:
    radial-gradient(ellipse 90% 55% at 50% -10%, rgba(34, 211, 238, 0.55), transparent 58%),
    radial-gradient(ellipse 70% 40% at 100% 20%, rgba(99, 102, 241, 0.4), transparent 50%);
}

.op-play__frame {
  position: absolute;
  inset: 5px;
  z-index: 5;
  pointer-events: none;
  border-radius: 20px;
  padding: 5px;
  background: conic-gradient(from -90deg, var(--c) calc(var(--p) * 100%), transparent 0);
  -webkit-mask:
    linear-gradient(#000 0 0) content-box,
    linear-gradient(#000 0 0);
  -webkit-mask-composite: xor;
  mask-composite: exclude;
  filter: drop-shadow(0 0 10px var(--c));
}

.op-play__top,
.op-play__stage,
.op-play__wait,
.op-play__hero,
.op-play__result {
  position: relative;
  z-index: 8;
}

.op-play__hero {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 16px;
  text-align: center;
  padding: 28px 32px 48px;
}

.op-play__hero .op-play__media {
  width: min(100%, 420px);
  max-height: 240px;
}

.op-play__prompt.is-hero {
  margin: 0;
  max-width: min(34rem, 92vw);
  font-size: clamp(28px, 6.4vw, 46px);
  line-height: 1.2;
  text-wrap: balance;
  animation: op-hero-in 0.75s cubic-bezier(0.16, 1, 0.3, 1) both;
}

@keyframes op-hero-in {
  from {
    opacity: 0;
    transform: translateY(22px) scale(0.9);
    filter: blur(10px);
  }
  55% {
    filter: blur(0);
  }
  to {
    opacity: 1;
    transform: none;
    filter: none;
  }
}

.op-play__top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 14px 14px 0;
}

.op-play__send {
  display: block;
  width: 100%;
  margin-top: 16px;
  min-height: 68px;
  padding: 0 22px;
  border: 0;
  border-radius: 20px;
  background: rgba(255, 248, 242, 0.12);
  color: rgba(255, 248, 242, 0.35);
  font-size: 22px;
  font-weight: 900;
}

.op-play__send.is-ghost {
  visibility: hidden;
}

.op-play__send.is-ready {
  background: #f5b942;
  color: #1a1408;
  animation: op-send-pulse 1s ease-in-out infinite;
}

.op-play__send.is-done {
  background: #b8ff3c;
  color: #101018;
  animation: none;
}

.op-play__send:disabled:not(.is-ready):not(.is-done) {
  cursor: default;
}

@keyframes op-send-pulse {
  0%,
  100% {
    transform: scale(1);
    box-shadow: 0 0 0 0 rgba(245, 185, 66, 0.55);
  }
  50% {
    transform: scale(1.06);
    box-shadow: 0 0 0 10px rgba(245, 185, 66, 0);
  }
}

.op-play__meta {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 10px;
  text-align: right;
}

.op-play__kind {
  font-size: 11px;
  font-weight: 800;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: rgba(255, 248, 242, 0.65);
}

.op-play__wait {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  padding: 24px;
}

.op-play__wait p {
  margin: 0;
  font-size: 22px;
  font-weight: 900;
}

.op-play__wait small {
  margin-top: 8px;
  color: rgba(255, 248, 242, 0.6);
}

.op-play__stage {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 8px 14px 16px;
}

.op-play__answers {
  flex: 0 1 auto;
}

.op-play__prompt {
  margin: 0 0 14px;
  font-size: 28px;
  font-weight: 900;
  line-height: 1.15;
}

.op-play__media {
  flex: 1 1 0;
  min-height: 120px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 18px;
  overflow: hidden;
  background: rgba(255, 255, 255, 0.06);
  border: 2px solid rgba(255, 248, 242, 0.16);
  box-shadow: inset 0 0 0 1px rgba(245, 185, 66, 0.12);
}

.op-play__media img {
  width: 100%;
  height: 100%;
  object-fit: contain;
}

.op-play__media.is-logo {
  background: transparent;
  border-color: rgba(245, 185, 66, 0.18);
  box-shadow: none;
}

.op-play__media.is-logo img {
  width: auto;
  height: auto;
  max-width: 88%;
  max-height: 70%;
}

.op-play__grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
}

.op-play__grid.is-wide {
  grid-template-columns: 1fr 1fr;
}

.op-play__match {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
}

.op-play__col,
.op-play__cats {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.op-play__catrow {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
}

.op-play__cat {
  width: 100%;
  min-height: 56px;
  border: 0;
  border-radius: 16px;
  padding: 10px 14px;
  font-size: 16px;
  font-weight: 800;
  color: #fff8f2;
}

.op-play__cat.k-0 { background: #2a2140; }
.op-play__cat.k-1 { background: #16302c; }

.op-play__cat.is-on {
  outline: 4px solid #fff8f2;
  animation: op-opt-pick 0.38s cubic-bezier(0.18, 1.35, 0.32, 1);
}

.op-play__split {
  height: 1px;
  margin: 4px 2px;
  background: linear-gradient(
    90deg,
    transparent,
    rgba(245, 185, 66, 0.55),
    rgba(255, 248, 242, 0.35),
    rgba(245, 185, 66, 0.55),
    transparent
  );
}

.op-play__catlist,
.op-play__order {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.op-play__opt,
.op-play__free input {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  min-height: 84px;
  border: 0;
  border-radius: 18px;
  padding: 16px 18px;
  font-size: 18px;
  font-weight: 800;
  color: #101018;
  text-align: left;
  cursor: pointer;
}

.op-play__opt-text {
  min-width: 0;
  flex: 1;
}

.op-play__opt-chip {
  flex-shrink: 0;
  margin-left: auto;
  padding: 6px 10px;
  border-radius: 999px;
  background: rgba(16, 16, 24, 0.62);
  color: #fff8f2;
  font-size: 12px;
  font-weight: 800;
  line-height: 1.1;
}

.op-play__opt-chip.is-num {
  min-width: 36px;
  padding: 8px 12px;
  font-size: 20px;
  text-align: center;
}

.op-play__opt.c-0 { background: #ff9ad6; }
.op-play__opt.c-1 { background: #b8ff3c; }
.op-play__opt.c-2 { background: #2de2ff; }
.op-play__opt.c-3 { background: #ff8a2d; }
.op-play__opt.c-4 { background: #ffe566; }
.op-play__opt.c-5 { background: #c9b6ff; }
.op-play__opt.c-ghost { background: rgba(255, 255, 255, 0.14); color: #fff8f2; }

.op-play__grid:has(.is-on) .op-play__opt:not(.is-on),
.op-play__cats:has(.is-on) .op-play__opt:not(.is-on) {
  opacity: 0.7;
}

.op-play__opt.is-pair {
  outline: 3px solid rgba(255, 248, 242, 0.55);
}

.op-play__opt.is-on {
  outline: 6px solid #fff8f2;
  outline-offset: 0;
  box-shadow: 0 0 0 3px rgba(7, 3, 15, 0.55), 0 0 22px rgba(255, 248, 242, 0.45);
  animation: op-opt-pick 0.38s cubic-bezier(0.18, 1.35, 0.32, 1);
  z-index: 1;
}

@keyframes op-opt-pick {
  0% {
    transform: scale(0.94);
  }
  55% {
    transform: scale(1.05);
  }
  100% {
    transform: scale(1);
  }
}

.op-play__n {
  display: inline-flex;
  width: 22px;
  margin-right: 6px;
}

.op-play__free input {
  width: 100%;
  background: #fff8f2;
}

.op-play__result {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  gap: 14px;
  padding: 20px 20px calc(20px + env(safe-area-inset-bottom, 0px));
  overflow: hidden;
}

.op-play__result p {
  margin: 12px 0 0;
  font-size: clamp(36px, 8vw, 56px);
  font-weight: 900;
  line-height: 1;
}

.op-play__result p.op-play__result-title {
  margin: 0;
  font-size: clamp(30px, 9vw, 42px);
}

.op-play__result .op-play__stamp {
  margin: 0;
}

.op-play__next {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  margin-top: 6px;
  padding: 10px 18px;
  border-radius: 16px;
  background: rgba(255, 248, 242, 0.08);
  z-index: 2;
}

.op-play__next-label {
  font-size: 12px;
  font-weight: 900;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: rgba(255, 248, 242, 0.62);
}

.op-play__next b {
  font-size: 20px;
  font-weight: 900;
  color: #fff8f2;
}

.op-play__next small {
  margin: 0;
  font-size: 14px;
  font-weight: 800;
  color: #7dd3fc;
}

.op-play__result small {
  margin-top: 10px;
  font-size: 16px;
  font-weight: 800;
  color: rgba(255, 248, 242, 0.7);
}

.op-play__reacts-wrap {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  margin-top: 4px;
  z-index: 2;
}

.op-play__reacts-left {
  min-width: 26px;
  padding: 2px 6px;
  border-radius: 999px;
  background: rgba(255, 248, 242, 0.12);
  font-size: 11px;
  font-weight: 900;
  line-height: 1.4;
  color: rgba(255, 248, 242, 0.72);
}

.op-play__reacts-hint {
  margin: 0 0 10px;
  font-size: 13px;
  font-weight: 800;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: rgba(255, 248, 242, 0.62);
}

.op-play__reacts {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  z-index: 2;
}

.op-play__react {
  width: 44px;
  height: 44px;
  border: 0;
  border-radius: 14px;
  background: rgba(255, 248, 242, 0.1);
  font-size: 24px;
  line-height: 1;
  cursor: pointer;
  animation: op-react-in 0.42s cubic-bezier(0.18, 1.4, 0.32, 1) both;
}

.op-play__react:nth-child(1) { animation-delay: 0.02s; }
.op-play__react:nth-child(2) { animation-delay: 0.07s; }
.op-play__react:nth-child(3) { animation-delay: 0.12s; }
.op-play__react:nth-child(4) { animation-delay: 0.17s; }
.op-play__react:nth-child(5) { animation-delay: 0.22s; }

.op-play__react.is-on {
  background: #f5b942;
  transform: scale(1.14);
  box-shadow: 0 0 0 4px rgba(245, 185, 66, 0.35);
}

.op-play__react.is-dim {
  opacity: 0.28;
  transform: scale(0.92);
}

.op-play__react:disabled {
  cursor: default;
}

@keyframes op-react-in {
  from {
    opacity: 0;
    transform: translateY(16px) scale(0.7);
  }
  to {
    opacity: 1;
    transform: none;
  }
}

.op-play__result.is-ok p {
  color: #b8ff3c;
}

.op-play__result.is-bad p {
  color: #ff2d6a;
}

.op-play__stamp {
  animation: op-stamp-in 0.55s cubic-bezier(0.18, 1.4, 0.32, 1) both;
}

.op-play__result.is-sent .op-play__stamp {
  color: #f5b942;
  filter: drop-shadow(0 0 22px rgba(245, 185, 66, 0.55));
}

.op-play__result.is-sent p {
  color: #fff8f2;
  animation: op-hero-in 0.55s 0.08s both;
}

.op-play__result.is-ok .op-play__stamp {
  color: #b8ff3c;
  filter: drop-shadow(0 0 22px rgba(184, 255, 60, 0.65));
}

.op-play__result.is-bad .op-play__stamp {
  color: #ff2d6a;
  filter: drop-shadow(0 0 22px rgba(255, 45, 106, 0.65));
  animation: op-stamp-in 0.45s cubic-bezier(0.18, 1.4, 0.32, 1) both, op-bad-shake 0.45s 0.2s ease-in-out;
}

.op-play__result.is-ok p {
  animation: op-hero-in 0.55s 0.08s both;
}

.op-play__result.is-bad p {
  animation: op-bad-shake 0.5s 0.12s both;
}

.op-play__result.is-skip .op-play__stamp {
  color: #f5b942;
  filter: drop-shadow(0 0 18px rgba(245, 185, 66, 0.45));
}

.op-play__result.is-skip p {
  color: #f5b942;
  animation: op-hero-in 0.55s 0.08s both;
}

.op-play__result-cue {
  margin: 12px 0 0;
  font-size: 16px;
  font-weight: 800;
  color: #7dd3fc;
}

/* A kabala klip 9:16 álló: a doboz is az, a videó `contain` — így a plüss teteje sem vágódik le. */
.op-play__result-mascot {
  width: min(32vw, 128px);
  aspect-ratio: 9 / 16;
  margin: 0 auto;
  border-radius: 16px;
  overflow: hidden;
  background: #fff;
  box-shadow:
    0 8px 24px rgba(0, 0, 0, 0.4),
    0 0 0 1px rgba(255, 255, 255, 0.12);
  cursor: default;
}

.op-play__result-mascot.is-tap-retry {
  cursor: pointer;
  box-shadow:
    0 8px 24px rgba(0, 0, 0, 0.4),
    0 0 0 2px rgba(245, 185, 66, 0.55);
}

.op-play__result.is-anim-0 .op-play__stamp {
  animation-duration: 0.5s;
}

.op-play__result.is-anim-1 .op-play__stamp {
  animation-duration: 0.62s;
  animation-timing-function: cubic-bezier(0.22, 1.45, 0.28, 1);
}

.op-play__result.is-anim-2 .op-play__stamp {
  animation-duration: 0.48s;
  transform-origin: 50% 60%;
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

.op-play__result.is-ok .op-play__burst i {
  animation: op-burst 0.9s calc(var(--i) * 28ms) ease-out both;
}

.op-play__result.is-ok .op-play__burst i:nth-child(3n) { background: #b8ff3c; }
.op-play__result.is-ok .op-play__burst i:nth-child(3n + 1) { background: #2de2ff; }
.op-play__result.is-ok .op-play__burst i:nth-child(3n + 2) { background: #ff8a2d; }

.op-play__result.is-bad .op-play__burst i {
  width: 18px;
  height: 3px;
  border-radius: 2px;
  background: #ff2d6a;
  animation: op-burst 0.7s calc(var(--i) * 22ms) ease-out both;
}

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

@keyframes op-bad-shake {
  0%,
  100% {
    transform: translateX(0);
  }
  20% {
    transform: translateX(-10px);
  }
  40% {
    transform: translateX(10px);
  }
  60% {
    transform: translateX(-6px);
  }
  80% {
    transform: translateX(6px);
  }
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

</style>
