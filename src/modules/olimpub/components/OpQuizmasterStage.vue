<template>
  <div class="op-qm" :class="[started ? `is-${phase}` : 'is-gate', face === 'game' ? 'is-game' : 'is-quiz']">
    <div class="op-qm__wash" aria-hidden="true" />
    <header class="op-qm__top">
      <button v-if="showBack" type="button" class="op-qm__backnav" aria-label="Vissza" @click="leaveToList">
        <q-icon name="sym_r_arrow_back" size="22px" />
      </button>
      <div class="op-qm__id">
        <p class="op-qm__ord">{{ face === 'game' ? 'Játék' : 'Kvíz' }}</p>
        <p v-if="started" class="op-qm__topic">{{ [topic, sortLabel].filter(Boolean).join(' · ') }}</p>
        <button
          v-if="started && scoringInfo"
          type="button"
          class="op-qm__rules"
          aria-label="Pontozás"
          @click="rulesOpen = true"
        >
          <q-icon name="sym_r_calculate" size="18px" />
          Pontozás
        </button>
      </div>
      <div
        v-if="headerClockVisible"
        class="op-qm__hclock"
        :class="{ 'is-read': headerClockIsRead, 'is-urgent': headerClockUrgent }"
        aria-live="polite"
        :aria-label="
          headerClockIsRead ? `Felolvasás, ${clockSec} másodperc` : `Válaszidő, ${clockSec} másodperc`
        "
      >
        <template v-if="headerClockIsRead">
          <span class="op-qm__hclock-cap">{{ clockCaption }}</span>
          <b>{{ clockSec }}</b>
        </template>
        <template v-else>
          <b>{{ clockSec }}</b><span class="op-qm__hclock-unit"> mp</span>
        </template>
      </div>
      <button
        v-if="showSound"
        type="button"
        class="op-qm__tone"
        :class="{ 'is-on': soundOpen, 'is-live': audioPlaying, 'is-need-start': musicGate }"
        :aria-label="musicGate ? 'Hang — előbb indítsd el a zenét' : soundOpen ? 'Hang bezárása' : 'Hang'"
        :aria-expanded="soundOpen"
        @click="soundOpen = !soundOpen"
      >
        <q-icon name="sym_r_music_note" size="36px" />
      </button>
      <button type="button" class="op-qm__close" :class="{ 'is-end': !showSound }" aria-label="Bezárás" @click="closeNav">
        <q-icon name="close" size="22px" />
      </button>
    </header>
    <q-dialog v-model="rulesOpen" position="bottom" transition-show="slide-up" transition-hide="slide-down">
      <div class="op-qm__rules-sheet">
        <OpRoundScoring :code="roundTypeCode" card />
        <button type="button" class="op-qm__rules-close" @click="rulesOpen = false">Bezár</button>
      </div>
    </q-dialog>
    <Transition name="op-mixer">
      <div v-if="showSound && soundOpen" class="op-qm__mixer" @click.self="soundOpen = false">
        <div class="op-qm__mixer-card">
          <div class="op-qm__mixer-top">
            <b>Hang</b>
            <button type="button" aria-label="Hang bezárása" @click="soundOpen = false">
              <q-icon name="close" size="18px" />
            </button>
          </div>
          <button
            type="button"
            class="op-qm__cue"
            :class="{ 'is-need-start': musicGate }"
            :disabled="!audioUrl"
            :aria-label="audioUrl ? (audioPlaying ? 'Zene leállítása' : 'Zene indítása') : 'Zene betöltése'"
            @click="toggleCue"
          >
            <q-icon :name="audioPlaying ? 'sym_r_stop' : 'sym_r_play_arrow'" size="26px" />
            {{ audioPlaying ? 'Leállítás' : audioUrl ? 'Indítás' : 'Betöltés…' }}
          </button>
          <div class="op-qm__track" @pointerdown="onSeek">
            <i :style="{ width: `${seekPct}%` }" />
            <b :style="{ left: `${seekPct}%` }" />
          </div>
          <p class="op-qm__seek-time">{{ clockText(shownTime) }} / {{ clockText(audioDur) }}</p>
          <div class="op-qm__vol">
            <span>
              <q-icon :name="volume === 0 ? 'sym_r_volume_off' : 'sym_r_volume_up'" size="18px" />
              Hangerő
            </span>
            <b>{{ volume }}%</b>
          </div>
          <div class="op-qm__track is-vol" @pointerdown="onVolume">
            <i :style="{ width: `${volume}%` }" />
            <b :style="{ left: `${volume}%` }" />
          </div>
        </div>
      </div>
    </Transition>
    <audio
      v-if="audioUrl"
      ref="audioEl"
      :src="playUrl || undefined"
      preload="metadata"
      @loadedmetadata="onAudioMeta"
      @timeupdate="onAudioTime"
      @play="onAudioPlay"
      @pause="audioPlaying = false"
      @ended="audioPlaying = false"
      @error="onAudioError"
    />
    <div v-if="!started" class="op-qm__launch">
      <button type="button" class="op-qm__go" @click="startRound">
        {{ joinLiveQuestion ? 'Csatlakozás' : face === 'game' ? 'Játék indítása' : 'Kvíz indítása' }}
      </button>
      <p class="op-qm__signed">
        <strong>{{ signedIn }}</strong>
        <span>bejelentkező</span>
      </p>
    </div>
    <section v-if="!started" class="op-qm__gate">
      <h2>{{ topic || (face === 'game' ? 'Párbaj' : 'Forduló') }}</h2>
      <OpRoundScoring v-if="scoringInfo" class="op-qm__scoring" :code="roundTypeCode" card />
      <p v-if="resumeLabel" class="op-qm__resume">{{ resumeLabel }}</p>
      <div v-if="!showBack" class="op-qm__pick" role="tablist" aria-label="Indítás típusa">
        <button type="button" :class="{ 'is-on': face === 'quiz' }" @click="face = 'quiz'">Kvíz</button>
        <button type="button" :class="{ 'is-on': face === 'game' }" @click="face = 'game'">Játék</button>
      </div>
      <ul>
        <li v-for="team in teamList" :key="team.key" :style="{ background: team.color, color: team.ink }">
          <span>
            {{ team.name }}
            <small v-if="penaltyLabel(team.id)" class="op-qm__adj">{{ penaltyLabel(team.id) }}</small>
          </span>
          <b>{{ team.count }} fő</b>
        </li>
      </ul>
    </section>
    <div v-else class="op-qm__live">
    <div class="op-qm__board">
    <div class="op-qm__clockrow">
      <button
        v-if="canStep"
        type="button"
        class="op-qm__arrow"
        aria-label="Előző kérdés"
        :disabled="liveBusy || questionIndex <= 1"
        @click="askStep(-1)"
      >
        <q-icon name="sym_r_chevron_left" size="34px" />
      </button>
      <i v-else aria-hidden="true" />
      <section v-if="tipper" class="op-qm__judge">
        <p>{{ tipper.name }}</p>
        <span :style="{ color: tipper.color }">{{ tipper.team }}</span>
        <div class="op-qm__verdict">
          <button type="button" class="is-ok" :disabled="sending" @click="judge(true)">Jó</button>
          <button type="button" class="is-bad" :disabled="sending" @click="judge(false)">Rossz</button>
        </div>
      </section>
      <section
        v-else-if="!spoken"
        class="op-qm__clock"
        :class="{ 'is-read': phase === 'read' || (phase === 'paused' && pausedFrom === 'read') }"
        :style="{ '--p': clockRatio }"
      >
        <strong>{{ clockSec }}</strong>
        <span>{{ clockCaption }}</span>
      </section>
      <button
        v-if="canStep"
        type="button"
        class="op-qm__arrow"
        aria-label="Következő kérdés"
        :disabled="liveBusy || questionIndex >= (questionTotal || 0)"
        @click="askStep(1)"
      >
        <q-icon name="sym_r_chevron_right" size="34px" />
      </button>
      <i v-else aria-hidden="true" />
    </div>
    <p v-if="extraGameId !== 'EG2' && !spoken" class="op-qm__sent" aria-live="polite">
      <strong>{{ submitted }}</strong> / {{ roster }} beküldte
      <template v-if="correctCount != null"> · <strong>{{ correctCount }}</strong> jó</template>
    </p>

    <h2>{{ prompt || 'A kérdés szövege' }}</h2>
    <img v-if="mediaUrl" class="op-qm__pic" :src="mediaUrl" alt="" />
    <p class="op-qm__correct">
      <small>{{ spoken ? 'Megoldás (csak neked látszik)' : 'Helyes válasz' }}</small>
      <strong>{{ correct || '—' }}</strong>
    </p>
    </div>
    <div class="op-qm__emojis" aria-hidden="true">
      <span
        v-for="item in floaters"
        :key="item.id"
        :style="{ left: `${item.x}%`, animationDuration: `${item.dur}s` }"
      >{{ item.glyph }}</span>
    </div>

    <button
      type="button"
      class="op-qm__play"
      :class="{ 'is-next': mainAdvanceStyle && !canFinish, 'is-end': canFinish }"
      :disabled="playMainDisabled"
      :aria-disabled="playMainDisabled"
      :aria-label="playMainAriaLabel"
      @click="onMain"
    >
      <q-icon
        :name="canFinish ? 'sym_r_check' : mainAdvanceStyle ? 'sym_r_arrow_forward' : 'sym_r_play_arrow'"
        size="54px"
      />
      {{ mainLabel }}
    </button>
    <p v-if="musicGate" class="op-qm__music-hint">Előbb indítsd el a zenét</p>
    <p v-else-if="musicLoadWarn" class="op-qm__music-warn">A zene nem tölthető be — indítás zene nélkül</p>

    <div class="op-qm__row">
      <button
        type="button"
        class="op-qm__tool is-answer"
        :disabled="spoken ? phase === 'ready' : phase !== 'done'"
        @click="emit('revealAnswer')"
      >
        <q-icon name="sym_r_visibility" size="28px" />
        Válasz
      </button>
      <button type="button" class="op-qm__tool is-result" @click="openResults">
        <q-icon name="sym_r_leaderboard" size="28px" />
        Eredmény
      </button>
    </div>

    <div class="op-qm__row">
      <button type="button" class="op-qm__tool is-pause" :disabled="liveBusy || (phase !== 'read' && phase !== 'play')" @click="pause">
        <q-icon name="sym_r_pause" size="28px" />
        Szünet
      </button>
      <button
        type="button"
        class="op-qm__tool is-repeat"
        :disabled="liveBusy || (phase === 'ready' && !questionPlayed)"
        @click="repeat"
      >
        <q-icon name="sym_r_replay" size="26px" />
        Újra
      </button>
    </div>

    <div class="op-qm__row" :class="{ 'is-solo': rulesActive }">
      <button
        type="button"
        class="op-qm__tool is-adjust"
        aria-label="Pont hozzáadása vagy elvétele"
        @click="openAdjust"
      >
        <q-icon name="sym_r_exposure" size="28px" aria-hidden="true" />
        ± Pont
      </button>
      <button
        v-if="!rulesActive"
        type="button"
        class="op-qm__tool is-rules"
        :disabled="rulesBlocked || liveBusy"
        :title="rulesBlocked ? 'Kérdés közben nem vetíthető' : 'A játékszabály kivetítése a nagy képernyőre'"
        :aria-label="rulesBlocked ? 'Játékszabály (kérdés közben nem vetíthető)' : 'Játékszabály kivetítése'"
        @click="openGameRules"
      >
        <q-icon name="sym_r_menu_book" size="28px" aria-hidden="true" />
        Játékszabály
      </button>
    </div>
    <div v-if="rulesActive" class="op-qm__rulesbar" role="group" aria-label="Játékszabály vetítése">
      <p class="op-qm__rulesbar-status" aria-live="polite">
        <q-icon name="sym_r_menu_book" size="20px" aria-hidden="true" />
        Szabály a kivetítőn
      </p>
      <button
        type="button"
        class="op-qm__rulesbar-close"
        aria-label="Játékszabály bezárása, a kivetítő visszaáll"
        @click="emit('gameRules', 'close', phase)"
      >
        Bezárás
      </button>
    </div>
    <button v-if="!tipper" type="button" class="op-qm__sample" @click="incomingTip">Minta: tipp érkezett</button>

    <p v-if="jumped" class="op-qm__jump">Következő kérdés. A szerkesztőben ez a minta vége.</p>
    <p v-else-if="face === 'game'" class="op-qm__note">
      Párbaj: 5 kérdés, kérdésenként 10 mp. Az első három leggyorsabb helyes válasz kap pontot: 20 / 10 / 5. Nem várunk minden telefonra.
    </p>
    <p v-else class="op-qm__note">
      A ± Pont a csapatot küldi a szervernek, a pontot ő írja a játékmenet alapján.
      Tippnél az óra helyén látszik, ki tippelt.
    </p>
    <AppConfirmDialog
      :model-value="pendingStep != null"
      variant="warning"
      :title="pendingStep === -1 ? 'Vissza az előző kérdésre?' : 'Ugrás a következő kérdésre?'"
      message="A futó kérdés leáll, a beküldött válaszok megmaradnak. Az új kérdést te indítod el."
      ok-label="Léptetés"
      @update:model-value="(open: boolean) => { if (!open) pendingStep = null; }"
      @confirm="confirmStep"
    />
    <AppConfirmDialog
      :model-value="pendingAdvance != null"
      variant="warning"
      title="Biztosan folytatod?"
      :message="pendingAdvanceMessage"
      ok-label="Folytatás"
      @update:model-value="(open: boolean) => { if (!open) pendingAdvance = null; }"
      @confirm="confirmAdvance"
    />
    <!-- A rétegek a képernyőhöz rögzülnek (body), így a görgetett oldal tetejétől függetlenül az elejük látszik. -->
    <Teleport to="body">
      <div v-if="showResults" class="op-qm__results">
        <button type="button" class="op-qm__back" @click="closeResults">Vissza</button>
        <p v-if="eventId && resultLoading && !resultRows.length" class="op-qm__note">Eredmények betöltése…</p>
        <OpResultsBoard
          v-else
          :topic="topic"
          :face="face"
          :rows="eventId ? resultRows : undefined"
          :precise="resultPrecise"
          @cast="emit('castResults', $event)"
        />
      </div>
      <div
        v-if="adjust"
        class="op-qm__sheet"
        :class="adjust === 'minus' ? 'is-minus' : 'is-plus'"
        role="dialog"
        aria-modal="true"
        aria-label="Pont hozzáadása vagy elvétele"
      >
        <button type="button" class="op-qm__back" aria-label="Vissza" @click="adjust = null">
          <q-icon name="sym_r_arrow_back" size="18px" />
          Vissza
        </button>
        <p>± Pont</p>
        <span>Válaszd ki az irányt és a pontot, majd koppints a csapatra: azonnal elküldi. A lap nyitva marad, így több csapatnak is adhatsz vagy vehetsz pontot.</span>
        <div class="op-qm__dir" role="radiogroup" aria-label="Irány">
          <button
            type="button"
            role="radio"
            class="is-plus"
            :aria-checked="adjust === 'plus'"
            :class="{ 'is-on': adjust === 'plus' }"
            @click="adjust = 'plus'"
          >
            + Hozzáad
          </button>
          <button
            type="button"
            role="radio"
            class="is-minus"
            :aria-checked="adjust === 'minus'"
            :class="{ 'is-on': adjust === 'minus' }"
            @click="adjust = 'minus'"
          >
            − Elvesz
          </button>
        </div>
        <div class="op-qm__amounts" role="radiogroup" aria-label="Pont">
          <button
            v-for="value in ADJUST_AMOUNTS"
            :key="value"
            type="button"
            role="radio"
            :aria-checked="adjustPoints === value"
            :class="{ 'is-on': adjustPoints === value }"
            :disabled="sending"
            @click="adjustPoints = value"
          >
            {{ adjust === 'minus' ? '−' : '+' }}{{ value }}
          </button>
        </div>
        <span v-if="!teamList.length">Még egyetlen csapatban sincs belépett játékos.</span>
        <button
          v-for="team in teamList"
          :key="team.key"
          type="button"
          class="op-qm__team"
          :disabled="sending"
          :aria-label="`${team.name}: ${adjust === 'minus' ? '−' : '+'}${adjustPoints} pont`"
          @click="sendAdjust(team)"
        >
          <span class="op-qm__team-name">
            <i class="op-qm__team-dot" :style="{ background: team.color }" aria-hidden="true" />
            {{ team.name }}
          </span>
          <small class="op-qm__adj-count">{{ adjustCountLabel(team.id) }}</small>
        </button>
        <button type="button" class="is-cancel op-qm__done" :disabled="sending" @click="adjust = null">Kész</button>
      </div>
    </Teleport>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { useQuasar } from 'quasar';
import { useOlimpubStore } from 'src/stores/olimpub';
import { readAxiosErrorMessage } from 'src/utils/apiPayload';
import { opReactGlyph, roundScoringInfo } from '../constants';
import { mosaicTrace } from '../opMosaicTrace';
import { opTrace } from '../opTrace';
import {
  formatOpPenaltySum,
  liveAnswerCountFor,
  opTeamPlayerCount,
  opTeamsWithPlayers,
  parseOpUtcMs,
  sumOpPenaltiesByTeam,
  sumOpPenaltyPointsByTeam,
} from '../opData';
import {
  postOpGameChange,
  reopenOpQuestion,
  pauseOpQuestion,
  startOpClock,
  startOpQuestion,
  stopOpQuestion,
} from '../opApi';
import AppConfirmDialog from 'src/components/ui/AppConfirmDialog.vue';
import OpResultsBoard from './OpResultsBoard.vue';
import OpRoundScoring from './OpRoundScoring.vue';

const emit = defineEmits<{
  close: [];
  back: [];
  begin: [];
  advance: [];
  finish: [];
  results: [];
  step: [direction: -1 | 1];
  castResults: [mode: 'standings' | 'finale'];
  clock: [payload: { phase: Phase; totalMs: number; leftMs: number; endsAt: number; hold: boolean; tipName?: string; tipTeam?: string; outTeamIds?: number[] }];
  revealAnswer: [];
  /** Játékszabály vetítése: megnyitás, bezárás (visszaállítás) vagy elengedés (másik vetítés indult). */
  gameRules: [action: 'open' | 'close' | 'dismiss', phase: Phase];
}>();

const props = withDefaults(
  defineProps<{
    prompt: string;
    correct: string;
    timeSec: number;
    sortLabel: string;
    topic?: string;
    mediaUrl?: string | null;
    audioUrl?: string | null;
    hasAudio?: boolean;
    eventId?: number | null;
    showBack?: boolean;
    resumeLabel?: string;
    ender?: boolean;
    /** Szóbeli feladat (no_options): nincs óra, válaszszámláló és típus; csak instrukció, megoldás és pluszpont. */
    spoken?: boolean;
    initialFace?: 'quiz' | 'game';
    eventQuestionId?: number | null;
    roundId?: number | null;
    extraGameId?: string;
    /** A forduló típusa (OpRounds.RoundTypeCode): a pontozási leírás ebből jön. */
    roundTypeCode?: string;
    extraQuestionId?: number | null;
    extraRunId?: number | null;
    questionIndex?: number;
    questionTotal?: number | null;
    /** A szerver szerinti állapot: pending / active / stopped. Lejátszott kérdésnél az Újra nullázza a válaszokat. */
    questionStatus?: string;
    resultRows?: { name: string; points: number; previous?: number }[];
    resultLoading?: boolean;
    resultPrecise?: boolean;
    /** A Játékszabály épp ki van vetítve (a szülő állapota): a vezérlősáv látszik. */
    rulesActive?: boolean;
  }>(),
  {
    topic: '',
    mediaUrl: null,
    audioUrl: null,
    hasAudio: false,
    eventId: null,
    showBack: false,
    resumeLabel: '',
    ender: false,
    spoken: false,
    initialFace: 'quiz',
    eventQuestionId: null,
    roundId: null,
    extraGameId: '',
    roundTypeCode: '',
    extraQuestionId: null,
    extraRunId: null,
    questionIndex: 0,
    questionTotal: null,
    questionStatus: '',
    resultRows: () => [],
    resultLoading: false,
    resultPrecise: false,
    rulesActive: false,
  }
);

const $q = useQuasar();
const rulesOpen = ref(false);
const scoringInfo = computed(() => roundScoringInfo(props.roundTypeCode));
const store = useOlimpubStore();

type Phase = 'ready' | 'read' | 'play' | 'paused' | 'done';

interface QmTeam {
  key: string;
  id: number | null;
  name: string;
  color: string;
  ink: string;
  count: number;
}

const TEAM_TONES = [
  { color: '#ff4d6d', ink: '#2a0610' },
  { color: '#38bdf8', ink: '#042433' },
  { color: '#f5b942', ink: '#2a1c04' },
  { color: '#c084fc', ink: '#1c0730' },
  { color: '#4ade80', ink: '#052e16' },
  { color: '#fb923c', ink: '#2a1204' },
  { color: '#22d3ee', ink: '#083344' },
  { color: '#f472b6', ink: '#3b0764' },
  { color: '#e2e8f0', ink: '#1e293b' },
];

const NAMED_TONE: Record<string, number> = {
  Farkas: 0,
  Sas: 1,
  Medve: 2,
  Róka: 3,
  Hiúz: 4,
  Bagoly: 5,
  Vidra: 6,
  Gólya: 7,
  'Nincs csapat': 8,
};

function toneFor(name: string) {
  const named = NAMED_TONE[name];
  if (named != null) return TEAM_TONES[named] ?? TEAM_TONES[0];
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  return TEAM_TONES[hash % TEAM_TONES.length] ?? TEAM_TONES[0];
}

function asTeam(name: string, id: number | null, key: string, count: number): QmTeam {
  const tone = toneFor(name);
  return { key, id, name, color: tone.color, ink: tone.ink, count };
}

const SAMPLE_COUNTS = [5, 4, 6, 3, 4, 5, 4, 3, 2];

const SAMPLE_TEAMS: QmTeam[] = [
  'Farkas',
  'Sas',
  'Medve',
  'Róka',
  'Hiúz',
  'Bagoly',
  'Vidra',
  'Gólya',
  'Nincs csapat',
].map((name, index) => asTeam(name, null, name, SAMPLE_COUNTS[index] ?? 4));

const phase = ref<Phase>('ready');
const pausedFrom = ref<'read' | 'play' | null>(null);
const readLeft = ref(0);
const playLeft = ref(0);
const jumped = ref(false);
/** Utolsó kérdés: interlude már kiment a kijelzőre (Op.ShowInterlude) — utána jöhet a Vége. */
const lastInterludeDone = ref(false);
const showResults = ref(false);
const audioEl = ref<HTMLAudioElement | null>(null);
const audioPlaying = ref(false);
/** Zenés kérdésnél: true, ha a zene legalább egyszer elindult (latch). */
const musicStarted = ref(false);
const musicBypass = ref(false);
const musicLoadWarn = ref(false);
let musicLoadTimer: number | null = null;
const audioNow = ref(0);
const audioDur = ref(0);
const scrub = ref(0);
const scrubbing = ref(false);
const volume = ref(80);
const soundOpen = ref(false);
/* Éles eseménynél a már ismert, szűrt csapatlistából indul (nem a minta csapatokból); a minta csak eventId nélkül látszik. */
const teams = ref<QmTeam[]>(props.eventId ? teamsFromStore() : SAMPLE_TEAMS);
const face = ref<'quiz' | 'game'>(props.initialFace);
const started = ref(false);
const adjust = ref<'plus' | 'minus' | null>(null);
/* A QM által választható kézi pont; a szervernek `Points` mezőben megy (pozitív szám, az irányt a PenaltyTypeCode adja). */
const ADJUST_AMOUNTS = [1, 2, 5, 10, 20] as const;
const adjustPoints = ref<number>(1);
const sending = ref(false);
const liveBusy = ref(false);
const stoppedOnServer = ref(false);
const tipper = ref<{ name: string; team: string; teamId: number | null; color: string } | null>(null);
const mosaicOutTeams = ref<number[]>([]);
const teamList = computed(() =>
  [...teams.value].sort((a, b) => a.name.localeCompare(b.name, 'hu'))
);
const penaltyByTeam = computed(() =>
  sumOpPenaltiesByTeam(props.eventId ? store.getGame(props.eventId).penalties : [])
);
const penaltyPoints = computed(() =>
  sumOpPenaltyPointsByTeam(props.eventId ? store.getGame(props.eventId).penalties : [])
);

function penaltyLabel(teamId: number | null) {
  if (teamId == null) return '';
  return formatOpPenaltySum(penaltyByTeam.value[teamId] || 0);
}

function adjustCountLabel(teamId: number | null) {
  if (teamId == null) return adjust.value === 'minus' ? '−0' : '+0';
  const slot = penaltyPoints.value[teamId] || { plus: 0, minus: 0 };
  if (adjust.value === 'minus') return `−${slot.minus}`;
  return `+${slot.plus}`;
}
const signedIn = computed(() => teams.value.reduce((sum, team) => sum + team.count, 0));
const demoSubmitted = ref(0);
const roster = computed(() => {
  if (!props.eventId) return 6;
  const fromPing =
    store.lastPingEventId === props.eventId ? store.lastPingRosterCount : null;
  if (fromPing != null && fromPing > 0) return fromPing;
  const game = store.getGame(props.eventId);
  const seats = game.teams.reduce((sum, team) => sum + (team.MemberCount || 0), 0);
  return Math.max(1, signedIn.value, game.teamMembers.length, seats);
});
const submitted = computed(() => {
  if (!props.eventId) return demoSubmitted.value;
  const fromPing = store.lastPingEventId === props.eventId ? store.lastPingAnswerCount : null;
  const game = store.getGame(props.eventId);
  const fromLive = liveAnswerCountFor(game.live, fromPing, {
    eventQuestionId: props.eventQuestionId,
    extraQuestionId: props.extraQuestionId,
  });
  /* A kérdéssor saját AnswerCount értéke (GET /op/event) a már lezárt, korábbi kérdésekre is él. */
  const row = questionRow();
  const fromRow = row && String(row.StatusCode || '').toLowerCase() !== 'pending' ? row.AnswerCount || 0 : 0;
  return Math.max(fromLive, fromRow);
});

function questionRow() {
  if (!props.eventId || props.eventQuestionId == null || isExtra()) return null;
  return store.getGame(props.eventId).questions.find((item) => item.id === props.eventQuestionId) || null;
}

/** Jó választ beküldők száma a kérdéssorból (csak ha a BE küldi a CorrectCount mezőt). */
const correctCount = computed<number | null>(() => questionRow()?.CorrectCount ?? null);

/** Tartalék: a hub ping a fő forrás, futó kérdésnél pár másodpercenként a GET is igazít. */
let countTimer: number | null = null;
function stopCountSync() {
  if (countTimer != null) {
    window.clearInterval(countTimer);
    countTimer = null;
  }
}
watch(
  () => [started.value, phase.value, props.eventId] as const,
  ([isStarted, current, eventId]) => {
    stopCountSync();
    if (!isStarted || !eventId || current === 'ready') return;
    countTimer = window.setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      void store.loadGame(eventId).catch(() => undefined);
    }, 4000);
  },
  { immediate: true }
);
let tickTimer: number | null = null;
let answerClockSent = false;
/** Melyik kérdésre (`questionKey()`) küldött EZ a példány Op.StartClock-ot; az attach csak más kérdésnél nullázza az `answerClockSent`-et. */
let clockSentFor: string | null = null;
/** Lejárt / lezárt kérdés őre: a `tryAttachToLive` ugyanahhoz a kérdéshez nem csatlakozik vissza, amíg a szerver nem jelez újraindítást. */
interface ClosedGuard {
  key: string;
  startedMs: number | null;
  answerMs: number | null;
  stateVersion: number;
}
let closedGuard: ClosedGuard | null = null;
let lastTick = 0;
let answerGap = 0;
let runUntil = 0;

const noClock = computed(() => props.ender || props.spoken || props.timeSec === 0);
const answerMs = computed(() => {
  if (noClock.value) return 0;
  if (props.extraGameId === 'EG1' || face.value === 'game') return Math.max(5, props.timeSec || 10) * 1000;
  return Math.max(5, props.timeSec || 20) * 1000;
});
const readMs = 3000;

const clockSec = computed(() => {
  if (phase.value === 'read' || (phase.value === 'paused' && pausedFrom.value === 'read')) {
    return Math.ceil(readLeft.value / 1000);
  }
  if (phase.value === 'ready') return Math.ceil(answerMs.value / 1000);
  return Math.max(0, Math.ceil(playLeft.value / 1000));
});

const clockRatio = computed(() => {
  if (phase.value === 'read' || (phase.value === 'paused' && pausedFrom.value === 'read')) {
    return readMs ? readLeft.value / readMs : 0;
  }
  if (phase.value === 'ready') return 1;
  return answerMs.value ? Math.max(0, playLeft.value) / answerMs.value : 0;
});

const clockCaption = computed(() => {
  if (phase.value === 'read' || (phase.value === 'paused' && pausedFrom.value === 'read')) return 'Kérdés';
  return 'Válaszidő';
});

const headerClockVisible = computed(() => {
  if (!started.value || props.spoken || tipper.value) return false;
  const p = phase.value;
  return p === 'read' || p === 'play' || p === 'paused';
});

const headerClockIsRead = computed(
  () => phase.value === 'read' || (phase.value === 'paused' && pausedFrom.value === 'read')
);

const headerClockUrgent = computed(() => {
  if (headerClockIsRead.value) return false;
  const sec = clockSec.value;
  return sec > 0 && sec <= 5;
});

const playLabel = computed(() => (phase.value === 'paused' ? 'Folytatás' : 'Indítás'));
const shownTime = computed(() => (scrubbing.value ? scrub.value : audioNow.value));
const seekPct = computed(() => (audioDur.value > 0 ? Math.min(100, (shownTime.value / audioDur.value) * 100) : 0));
const showSound = computed(() => Boolean(props.audioUrl || props.hasAudio));

function clearMusicLoadTimer() {
  if (musicLoadTimer != null) {
    window.clearTimeout(musicLoadTimer);
    musicLoadTimer = null;
  }
}

function resetMusicGate() {
  musicStarted.value = false;
  musicBypass.value = false;
  musicLoadWarn.value = false;
  clearMusicLoadTimer();
}

function scheduleMusicUrlTimeout() {
  clearMusicLoadTimer();
  if (!props.hasAudio || props.audioUrl) return;
  musicLoadTimer = window.setTimeout(() => {
    musicLoadTimer = null;
    if (!showSound.value || musicStarted.value || props.audioUrl) return;
    musicBypass.value = true;
    musicLoadWarn.value = true;
  }, 8000);
}

/* Ha a szerver nem támogatja a Range kéréseket, a böngésző nem tud tekerni (elölről indul). Ilyenkor a fájlt
   egyszer letöltjük, és helyi blob URL-ről játsszuk, amely mindig tekerhető. */
const localAudioUrl = ref<string | null>(null);
const playUrl = computed(() => localAudioUrl.value || props.audioUrl || null);
let blobLoading = false;
let pendingSeek = 0;

function dropLocalAudio() {
  pendingSeek = 0;
  if (localAudioUrl.value) URL.revokeObjectURL(localAudioUrl.value);
  localAudioUrl.value = null;
  blobLoading = false;
}

async function switchToLocalAudio(resumeAt: number, resumePlaying: boolean) {
  const remote = props.audioUrl;
  if (!remote || localAudioUrl.value || blobLoading || remote.startsWith('blob:')) return;
  blobLoading = true;
  try {
    const response = await fetch(remote);
    if (!response.ok) return;
    const blob = await response.blob();
    if (props.audioUrl !== remote) return;
    localAudioUrl.value = URL.createObjectURL(blob);
    const el = audioEl.value;
    if (!el) return;
    el.addEventListener(
      'loadedmetadata',
      () => {
        /* Húzás közben a legutolsó kért pozícióra ugrunk. */
        const target = pendingSeek || resumeAt;
        el.currentTime = target;
        audioNow.value = target;
        if (resumePlaying) void el.play();
      },
      { once: true }
    );
  } catch {
    /* CORS vagy hálózati hiba: marad az eredeti forrás */
  } finally {
    blobLoading = false;
  }
}

watch(
  () => [props.audioUrl, props.eventQuestionId, props.extraQuestionId],
  () => {
    dropLocalAudio();
    audioPlaying.value = false;
    audioNow.value = 0;
    audioDur.value = 0;
    scrub.value = 0;
    soundOpen.value = false;
    resetMusicGate();
    scheduleMusicUrlTimeout();
  },
  { immediate: true }
);

watch(
  () => props.audioUrl,
  (url) => {
    if (url) clearMusicLoadTimer();
  }
);

watch(phase, (next, prev) => {
  if (next === 'ready' && prev !== 'ready') resetMusicGate();
  if ((next === 'read' || next === 'play') && (prev === 'ready' || prev === 'done')) {
    soundOpen.value = false;
  }
});

watch(
  () => questionKey(),
  () => {
    lastInterludeDone.value = false;
  }
);

function clockText(sec: number) {
  const safe = Number.isFinite(sec) ? Math.max(0, sec) : 0;
  const whole = Math.floor(safe);
  const min = Math.floor(whole / 60);
  const rest = whole % 60;
  return `${min}:${String(rest).padStart(2, '0')}`;
}

/** Válaszidő / futó kérdés (nem ready, nem read, nem read-szünet). */
const questionInProgress = computed(() => {
  if (props.extraGameId === 'EG2') {
    return phase.value !== 'ready' && phase.value !== 'read';
  }
  return (
    phase.value !== 'ready' &&
    phase.value !== 'read' &&
    !(phase.value === 'paused' && pausedFrom.value === 'read')
  );
});

/** Természetesen kész a léptetésre (idő lejárt vagy mindenki válaszolt; EG2 / szóbeli szabályok). */
const canNext = computed(() => {
  if (props.extraGameId === 'EG2') {
    return phase.value === 'done' || (phase.value !== 'ready' && playLeft.value <= 0);
  }
  if (!questionInProgress.value) return false;
  /* Szóbeli feladatnál nincs lejárat és beküldés: a kvízmester bármikor léptethet. */
  if (noClock.value) return props.spoken;
  return playLeft.value <= 0 || submitted.value >= roster.value;
});

const needsEarlyAdvanceConfirm = computed(
  () => questionInProgress.value && !canNext.value
);
const atLastQuestion = computed(() => {
  if (props.questionTotal == null || props.questionTotal <= 0) return Boolean(props.ender);
  return (props.questionIndex || 0) >= props.questionTotal;
});

/** Ugyanaz a szabály, mint OpQuizmasterHome `projectInterlude` (kvíz / Párbaj, nem színpad, nem szóbeli). */
const roundSupportsInterlude = computed(() => {
  if (props.spoken) return false;
  const code = String(props.roundTypeCode || '').trim().toLowerCase();
  if (code === 'manual_display') return false;
  const eg = String(props.extraGameId || '').trim().toUpperCase();
  if (eg === 'EG2' || eg === 'EG3') return false;
  if (isExtra()) return Boolean(eg);
  return code === 'main_quiz' || code === '';
});

const canLastInterlude = computed(
  () =>
    atLastQuestion.value &&
    questionInProgress.value &&
    roundSupportsInterlude.value &&
    !lastInterludeDone.value
);

const canFinish = computed(() => {
  if (!atLastQuestion.value) return false;
  let ready = false;
  if (noClock.value) ready = phase.value === 'play' || phase.value === 'done' || phase.value === 'paused';
  else ready = questionInProgress.value;
  if (!ready) return false;
  return !roundSupportsInterlude.value || lastInterludeDone.value;
});

/** Fő gomb „léptetés” kinézet (nyíl, Következő/Folytatás/Vége címke) — nem vár a szigorú canNext-re. */
const mainAdvanceStyle = computed(
  () =>
    canFinish.value ||
    canLastInterlude.value ||
    canNext.value ||
    questionInProgress.value
);

const mainLabel = computed(() => {
  if (canLastInterlude.value) return 'Folytatás';
  if (canFinish.value) return 'Vége';
  if (questionInProgress.value) return isExtra() ? 'Folytatás' : 'Következő';
  return playLabel.value;
});

/** Kliens UI-zár: a kérdés Indítása csak zene-előjátszás után (menekülő út: bypass hiba/időtúllépés után). */
const musicGate = computed(() => {
  if (!showSound.value || musicBypass.value || musicStarted.value) return false;
  if (liveIsThisQuestion()) return false;
  if (canFinish.value || canNext.value || questionInProgress.value) return false;
  if (phase.value === 'paused') return false;
  return phase.value === 'ready' || phase.value === 'done';
});

const playMainDisabled = computed(
  () =>
    liveBusy.value ||
    Boolean(tipper.value) ||
    musicGate.value ||
    (!canFinish.value &&
      !canLastInterlude.value &&
      !questionInProgress.value &&
      phase.value !== 'ready' &&
      phase.value !== 'paused')
);

const playMainAriaLabel = computed(() => {
  if (musicGate.value) return 'Kérdés indítása zárolva — előbb indítsd el a zenét';
  if (canLastInterlude.value) return 'Összefoglaló vetítése a kijelzőre';
  if (canFinish.value) return 'Forduló vége';
  if (questionInProgress.value) return isExtra() ? 'Következő feladat' : 'Következő kérdés';
  if (phase.value === 'paused') return 'Kérdés folytatása';
  return 'Kérdés indítása';
});

function stopTick() {
  if (tickTimer != null) {
    window.clearInterval(tickTimer);
    tickTimer = null;
  }
}

function emitClock() {
  const reading = phase.value === 'read' || (phase.value === 'paused' && pausedFrom.value === 'read');
  const totalMs = reading ? readMs : answerMs.value;
  const leftMs =
    phase.value === 'ready' ? answerMs.value : reading ? readLeft.value : playLeft.value;
  const running = phase.value === 'read' || phase.value === 'play';
  emit('clock', {
    phase: phase.value,
    totalMs,
    leftMs: Math.max(0, leftMs),
    endsAt: running ? runUntil : 0,
    hold: reading || phase.value === 'paused',
    tipName: tipper.value?.name || '',
    tipTeam: tipper.value?.team || '',
    outTeamIds: mosaicOutTeams.value,
  });
}

/** A VÁLASZ-óra kezdete (helyi idő). A 3 mp-es `read` fázis nem tartozik bele: olvasás alatt 0. */
let questionStartedAt = 0;
let pausedAt = 0;

function qmTraceMeta() {
  const live = props.eventId ? store.getGame(props.eventId).live : null;
  return {
    eventId: props.eventId ?? null,
    eventQuestionId: props.eventQuestionId ?? null,
    stateVersion: live?.StateVersion || null,
    phase: phase.value,
  };
}

/** Időmérés: egy HTTP hívás indulása / vége (`httpMs`) a QM oldalon. */
async function timedHttp<T>(step: string, run: () => Promise<T>): Promise<T> {
  const startedAt = opTrace(`QM ${step} http start`, qmTraceMeta());
  try {
    const result = await run();
    opTrace(`QM ${step} http end`, { ...qmTraceMeta(), httpMs: Date.now() - startedAt });
    return result;
  } catch (error) {
    opTrace(`QM ${step} http failed`, { ...qmTraceMeta(), httpMs: Date.now() - startedAt });
    throw error;
  }
}

/**
 * A szerver felé küldött maradék VÁLASZidő. Felolvasás (`read`, szünettel is) alatt a teljes `TimeSec`, mert a válaszidő
 * még nem indult; futó válaszórát a `runUntil` adja, szünetben a befagyasztott `playLeft`.
 */
function answerLeftMs() {
  if (phase.value === 'read' || (phase.value === 'paused' && pausedFrom.value === 'read')) return answerMs.value;
  if (phase.value === 'play') return Math.max(0, Math.min(answerMs.value, runUntil - Date.now()));
  if (phase.value === 'paused') return Math.max(0, Math.min(answerMs.value, playLeft.value));
  if (questionStartedAt) return Math.max(0, answerMs.value - (Date.now() - questionStartedAt));
  return answerMs.value;
}

function syncPause(hold: boolean) {
  if (!canCallLive() || noClock.value || props.extraGameId === 'EG2') return;
  const leftMs = answerLeftMs();
  void timedHttp(hold ? 'PauseQuestion' : 'ResumeQuestion', () =>
    pauseOpQuestion(props.eventId as number, {
      eventQuestionId: props.eventQuestionId,
      extraQuestionId: props.extraQuestionId,
      hold,
      leftMs,
    })
  ).catch(() => {
    /* a TV helyi Castja megy; a telefon akkor áll, ha a BE is ismeri */
  });
}

function begin(from: 'read' | 'play') {
  /* Explicit QM indítás (Start / Reopen kattintás): új futás, az őr és a StartClock-jelző nullázódik. */
  closedGuard = null;
  clockSentFor = null;
  answerClockSent = false;
  jumped.value = false;
  lastInterludeDone.value = false;
  demoSubmitted.value = 0;
  answerGap = 0;
  /* Felolvasással indulva a válasz-óra kezdete az `openAnswerClock`-ban áll be (a `read` nem számít a TimeSec-be). */
  questionStartedAt = from === 'play' ? Date.now() : 0;
  opTrace('QM begin()', { ...qmTraceMeta(), from });
  tipper.value = null;
  mosaicOutTeams.value = [];
  if (noClock.value) {
    playLeft.value = 1;
    readLeft.value = 0;
    phase.value = 'play';
    pausedFrom.value = null;
    runUntil = 0;
    stopTick();
    emitClock();
    return;
  }
  playLeft.value = answerMs.value;
  if (from === 'read') {
    readLeft.value = readMs;
    phase.value = 'read';
    runUntil = Date.now() + readMs;
  } else {
    readLeft.value = 0;
    phase.value = 'play';
    runUntil = Date.now() + answerMs.value;
  }
  pausedFrom.value = null;
  lastTick = Date.now();
  stopTick();
  tickTimer = window.setInterval(tick, 100);
  emitClock();
  if (from === 'play') void releaseServerClock('begin');
}

function tick() {
  const now = Date.now();
  const delta = now - lastTick;
  lastTick = now;
  if (phase.value === 'read') {
    readLeft.value = Math.max(0, runUntil - now);
    if (readLeft.value <= 0) void openAnswerClock(now);
    return;
  }
  if (phase.value !== 'play') return;
  playLeft.value = Math.max(0, runUntil - now);
  answerGap += delta;
  if (!props.eventId) {
    while (answerGap >= 1400 && demoSubmitted.value < roster.value && playLeft.value > 0) {
      answerGap -= 1400;
      demoSubmitted.value += 1;
    }
  }
  if (playLeft.value <= 0) {
    playLeft.value = 0;
    phase.value = 'done';
    stopTick();
    /* Lejárat-védelem: amíg a szerveren a kérdés még aktív (stopLive fut / a ping+GET újratölt), ne csatlakozzunk vissza. */
    markQuestionClosed('tick-expired');
    emitClock();
    void stopLive();
  }
}

function onAudioMeta() {
  const el = audioEl.value;
  audioDur.value = el && Number.isFinite(el.duration) ? el.duration : 0;
  if (el) el.volume = volume.value / 100;
}

function applyVolume() {
  const el = audioEl.value;
  if (el) el.volume = volume.value / 100;
}

function onVolume(event: PointerEvent) {
  const el = event.currentTarget as HTMLElement;
  el.setPointerCapture(event.pointerId);
  const move = (ev: PointerEvent) => {
    const rect = el.getBoundingClientRect();
    const ratio = (ev.clientX - rect.left) / rect.width;
    volume.value = Math.round(Math.min(1, Math.max(0, ratio)) * 100);
    applyVolume();
  };
  const end = () => {
    el.removeEventListener('pointermove', move);
    el.removeEventListener('pointerup', end);
    el.removeEventListener('pointercancel', end);
  };
  move(event);
  el.addEventListener('pointermove', move);
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
}

function onAudioTime() {
  const el = audioEl.value;
  if (!el || scrubbing.value) return;
  audioNow.value = el.currentTime || 0;
}

function onAudioPlay() {
  audioPlaying.value = true;
  musicStarted.value = true;
  musicLoadWarn.value = false;
}

function onAudioError() {
  audioPlaying.value = false;
  musicBypass.value = true;
  musicLoadWarn.value = true;
}

function toggleCue() {
  const el = audioEl.value;
  if (!el || !props.audioUrl) return;
  if (audioPlaying.value) {
    el.pause();
    return;
  }
  void el.play();
}

function seekTo(ratio: number) {
  const el = audioEl.value;
  if (!el || !(audioDur.value > 0)) return;
  const next = Math.min(audioDur.value, Math.max(0, ratio * audioDur.value));
  scrub.value = next;
  const ranges = el.seekable;
  const seekableEnd = ranges.length ? ranges.end(ranges.length - 1) : 0;
  if (!localAudioUrl.value && next > seekableEnd + 0.5) {
    /* A forrás nem tekerhető: átváltunk helyi blobra, és ott folytatjuk a kért pozíciótól. */
    pendingSeek = next;
    void switchToLocalAudio(next, audioPlaying.value);
    audioNow.value = next;
    return;
  }
  el.currentTime = next;
  audioNow.value = next;
}

function onSeek(event: PointerEvent) {
  if (!props.audioUrl || !(audioDur.value > 0)) return;
  const el = event.currentTarget as HTMLElement;
  el.setPointerCapture(event.pointerId);
  scrubbing.value = true;
  const move = (ev: PointerEvent) => {
    const rect = el.getBoundingClientRect();
    const ratio = (ev.clientX - rect.left) / rect.width;
    seekTo(Math.min(1, Math.max(0, ratio)));
  };
  const end = () => {
    scrubbing.value = false;
    el.removeEventListener('pointermove', move);
    el.removeEventListener('pointerup', end);
    el.removeEventListener('pointercancel', end);
  };
  move(event);
  el.addEventListener('pointermove', move);
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
}

function isExtra() {
  return Boolean(props.extraGameId);
}

function syncLastInterludeFromLive() {
  if (!props.eventId || !roundSupportsInterlude.value || !atLastQuestion.value) return;
  const live = store.getGame(props.eventId).live;
  if (String(live.Screen || '').trim().toLowerCase() !== 'interlude') return;
  const interludeEq = live.InterludeEventQuestionID;
  if (interludeEq != null && props.eventQuestionId != null && interludeEq === props.eventQuestionId) {
    lastInterludeDone.value = true;
  }
  if (
    isExtra() &&
    props.extraQuestionId != null &&
    interludeEq != null &&
    interludeEq === props.extraQuestionId
  ) {
    lastInterludeDone.value = true;
  }
}

function liveIsThisQuestion() {
  if (!props.eventId || props.eventQuestionId == null) return false;
  const live = store.getGame(props.eventId).live;
  return (
    live.ActiveEventQuestionID === props.eventQuestionId &&
    String(live.QuestionStatus || '').toLowerCase() === 'active'
  );
}

const joinLiveQuestion = computed(() => liveIsThisQuestion());

/** A kérdés azonosítója a lejárat-őrhöz és a StartClock-jelzőhöz (rendes kérdés / extra kérdés). */
function questionKey() {
  return `${props.eventQuestionId ?? ''}|${props.extraQuestionId ?? ''}`;
}

/**
 * A szerver szerinti maradék VÁLASZidő és a forrása.
 * - Futó szerver-óra (`ClockPaused` hamis + `AnswerStartedAtUtc`): `TimeSec*1000 - (szerver-most - AnswerStartedAtUtc)`.
 *   A `ClockLeftMs` futás közben a TELJES idő marad (csak pauzakor csökken), ezért ott nem használható.
 * - Pauzált óra: `ClockLeftMs`.
 * - Tartalék: a kérdés `StartedAtUtc`-jétől számolva (kvíznél +3 mp felolvasás).
 * Mindig 0..answerMs közé szorítva: lejárt idő -> 0, soha nem nagyobb a teljes időnél.
 */
function computeRemainingPlay(): { ms: number; source: string } {
  const total = answerMs.value;
  if (!props.eventId) return { ms: total, source: 'no-event' };
  const live = store.getGame(props.eventId).live;
  const clamp = (value: number) => Math.max(0, Math.min(total, value));
  const serverNow = Date.now() + store.serverOffsetMs;
  const answerStart = parseOpUtcMs(live.AnswerStartedAtUtc);
  if (!live.ClockPaused && answerStart != null) {
    return { ms: clamp(total - (serverNow - answerStart)), source: 'server-running-AnswerStartedAtUtc' };
  }
  if (live.ClockPaused && live.ClockLeftMs != null && live.ClockLeftMs >= 0) {
    return { ms: clamp(live.ClockLeftMs), source: 'paused-ClockLeftMs' };
  }
  const start = parseOpUtcMs(live.StartedAtUtc);
  if (start == null) return { ms: total, source: 'no-start-timestamp' };
  const read = isExtra() || face.value === 'game' ? 0 : readMs;
  return { ms: clamp(total + read - (serverNow - start)), source: 'StartedAtUtc-fallback' };
}

function remainingPlayMs() {
  return computeRemainingPlay().ms;
}

/** Lejárt / lezárt kérdés megjegyzése: ugyanahhoz a kérdéshez nincs automatikus visszacsatlakozás. */
function markQuestionClosed(reason: string) {
  if (!props.eventId) return;
  const live = store.getGame(props.eventId).live;
  closedGuard = {
    key: questionKey(),
    startedMs: parseOpUtcMs(live.StartedAtUtc),
    answerMs: parseOpUtcMs(live.AnswerStartedAtUtc),
    stateVersion: live.StateVersion || 0,
  };
  opTrace('QM attach decision', {
    ...qmTraceMeta(),
    decision: 'expired-guard-set',
    reason,
    guardKey: closedGuard.key,
    guardStartedMs: closedGuard.startedMs,
    guardAnswerMs: closedGuard.answerMs,
    guardStateVersion: closedGuard.stateVersion,
  });
}

function clearClosedGuard(reason: string) {
  if (!closedGuard) return;
  opTrace('QM attach decision', { ...qmTraceMeta(), decision: 'expired-guard-cleared', reason, guardKey: closedGuard.key });
  closedGuard = null;
}

/** Igaz, ha a lejárat-őr tiltja az újracsatlakozást (a szerver nem jelzett új indítást ugyanerre a kérdésre). */
function closedGuardBlocks(): boolean {
  const guard = closedGuard;
  if (!guard) return false;
  if (guard.key !== questionKey()) {
    clearClosedGuard('other-question');
    return false;
  }
  if (!props.eventId) return false;
  const live = store.getGame(props.eventId).live;
  const answerMs0 = parseOpUtcMs(live.AnswerStartedAtUtc);
  const startedMs0 = parseOpUtcMs(live.StartedAtUtc);
  const newerAnswer = answerMs0 != null && (guard.answerMs == null || answerMs0 > guard.answerMs);
  const newerStart = startedMs0 != null && (guard.startedMs == null || startedMs0 > guard.startedMs);
  if (newerAnswer || newerStart) {
    clearClosedGuard(newerAnswer ? 'newer-AnswerStartedAtUtc' : 'newer-StartedAtUtc');
    return false;
  }
  return true;
}

function attachFromLive(origin = 'direct') {
  started.value = true;
  stoppedOnServer.value = false;
  jumped.value = false;
  demoSubmitted.value = 0;
  /* Ha EZ a példány már küldött StartClock-ot erre a kérdésre, a jelző marad (nincs második küldés). */
  if (clockSentFor !== questionKey()) answerClockSent = false;
  tipper.value = null;
  if (!props.eventId) return;
  const live = store.getGame(props.eventId).live;
  const remaining = computeRemainingPlay();
  const left = remaining.ms;
  const startedAt = parseOpUtcMs(live.StartedAtUtc);
  const sinceStart = startedAt != null ? Date.now() + store.serverOffsetMs - startedAt : Number.POSITIVE_INFINITY;
  const quizRead = !isExtra() && face.value !== 'game';
  const decide = (decision: string) =>
    opTrace('QM attach decision', {
      ...qmTraceMeta(),
      ok: true,
      decision,
      origin,
      source: remaining.source,
      remainingMs: left,
      clockPaused: live.ClockPaused,
      clockLeftMs: live.ClockLeftMs,
      answerStartedAtUtc: live.AnswerStartedAtUtc,
      startedAtUtc: live.StartedAtUtc,
      sinceStartMs: Number.isFinite(sinceStart) ? sinceStart : null,
      answerMs: answerMs.value,
      serverOffsetMs: store.serverOffsetMs,
    });
  if (live.ClockPaused && quizRead && sinceStart >= 0 && sinceStart < readMs) {
    decide('attach-read');
    playLeft.value = answerMs.value;
    readLeft.value = Math.max(0, readMs - sinceStart);
    phase.value = 'read';
    pausedFrom.value = null;
    pausedAt = 0;
    runUntil = Date.now() + readLeft.value;
    lastTick = Date.now();
    stopTick();
    /* A read -> play átmenetet (és az Op.StartClock-ot) a `tick` -> `openAnswerClock` küldi. */
    if (!noClock.value) tickTimer = window.setInterval(tick, 100);
    emitClock();
    return;
  }
  if (live.ClockPaused && quizRead && left >= answerMs.value - 500) {
    /* A szerveren a válasz-óra még nem indult, a felolvasás ideje letelt / szünetelt: tisztán újracsatlakozásból NEM
       küldünk Op.StartClock-ot. Olvasás-szünetben maradunk; a Folytatás a rendes read -> play útvonalat futtatja. */
    decide('attach-paused-read-no-startclock');
    playLeft.value = answerMs.value;
    readLeft.value = readMs;
    phase.value = 'paused';
    pausedFrom.value = 'read';
    pausedAt = Date.now();
    runUntil = 0;
    stopTick();
    return;
  }
  if (live.ClockPaused) {
    decide('attach-paused-play');
    playLeft.value = left;
    readLeft.value = 0;
    phase.value = 'paused';
    pausedFrom.value = 'play';
    pausedAt = Date.now();
    runUntil = 0;
    stopTick();
    return;
  }
  if (left <= 0) {
    decide('attach-expired-done');
    playLeft.value = 0;
    readLeft.value = 0;
    phase.value = 'done';
    runUntil = 0;
    stopTick();
    markQuestionClosed('attach-expired');
    syncLastInterludeFromLive();
    return;
  }
  decide('attach-play');
  playLeft.value = left;
  readLeft.value = 0;
  phase.value = 'play';
  pausedFrom.value = null;
  pausedAt = 0;
  questionStartedAt = Date.now() - (answerMs.value - left);
  runUntil = Date.now() + left;
  lastTick = Date.now();
  stopTick();
  if (!noClock.value) tickTimer = window.setInterval(tick, 100);
}

function tryAttachToLive(origin = 'unknown') {
  if (!liveIsThisQuestion()) return;
  const skip = (reason: string) => {
    const remaining = computeRemainingPlay();
    opTrace('QM attach decision', {
      ...qmTraceMeta(),
      ok: false,
      decision: 'skip',
      reason,
      origin,
      source: remaining.source,
      remainingMs: remaining.ms,
    });
  };
  /* A `stopLive` / egy másik hívás közben a szerver még az „aktív” kérdést mutatja: nem csatlakozunk vissza. */
  if (liveBusy.value || stopInFlight) return skip(liveBusy.value ? 'liveBusy' : 'stopInFlight');
  /* A saját állapot a mérvadó: futó / szünetelő órát (olvasás alatti szünetet is) a visszhang-ping vagy egy GET
     nem írhat át (a `ClockPaused` alapján az `attachFromLive` az olvasás-szünetből `read`-et / `play`-t csinálna). */
  if (phase.value === 'play' || phase.value === 'read' || phase.value === 'paused') {
    return skip(`running-phase:${phase.value}`);
  }
  if (closedGuardBlocks()) return skip('expired-guard');
  attachFromLive(origin);
}

function canCallLive() {
  return props.eventId != null && props.eventQuestionId != null;
}

async function runLive(fallback: string, fn: () => Promise<unknown>): Promise<string | null> {
  if (!props.eventId) return null;
  liveBusy.value = true;
  try {
    await fn();
    return null;
  } catch (error) {
    const message = readAxiosErrorMessage(error, fallback);
    $q.notify({ type: 'negative', message, position: 'top' });
    return message;
  } finally {
    liveBusy.value = false;
  }
}

let stopInFlight: Promise<string | null> | null = null;

async function stopLive() {
  if (!canCallLive() || stoppedOnServer.value) return null;
  if (stopInFlight) return stopInFlight;
  stopInFlight = (async () => {
    try {
      opTrace('QM click/auto StopQuestion', qmTraceMeta());
      await timedHttp('StopQuestion', () =>
        stopOpQuestion(props.eventId as number, {
          eventQuestionId: props.eventQuestionId as number,
        })
      );
      stoppedOnServer.value = true;
      return null;
    } catch (error) {
      const message = readAxiosErrorMessage(error, 'A kérdés lezárása nem sikerült.');
      $q.notify({ type: 'negative', message, position: 'top' });
      return message;
    } finally {
      stopInFlight = null;
    }
  })();
  return stopInFlight;
}

/** A 3 mp felolvasás után a válaszidő magától indul, a telefonok az Op.StartClock-ra nyitnak. */
async function releaseServerClock(from: 'begin' | 'openAnswerClock' | 'attach') {
  if (!canCallLive() || isExtra() || answerClockSent) {
    if (canCallLive() && !isExtra()) opTrace('QM StartClock skipped', { ...qmTraceMeta(), from, reason: 'already-sent' });
    return;
  }
  answerClockSent = true;
  clockSentFor = questionKey();
  opTrace('QM StartClock send', { ...qmTraceMeta(), from });
  const error = await runLive('Az óra nem indult.', () =>
    timedHttp('StartClock', () => startOpClock(props.eventId as number, props.eventQuestionId as number))
  );
  if (error) {
    answerClockSent = false;
    clockSentFor = null;
  }
}

async function openAnswerClock(now: number) {
  if (phase.value === 'play' || phase.value === 'done') return;
  readLeft.value = 0;
  phase.value = 'play';
  pausedFrom.value = null;
  pausedAt = 0;
  playLeft.value = answerMs.value;
  runUntil = now + answerMs.value;
  /* A válasz-óra kezdete: innen számít a szerver felé küldött maradék idő (a felolvasás nem). */
  questionStartedAt = now;
  opTrace('QM openAnswerClock', { ...qmTraceMeta(), answerMs: answerMs.value, readLateMs: Date.now() - now });
  lastTick = now;
  stopTick();
  if (!noClock.value) tickTimer = window.setInterval(tick, 100);
  emitClock();
  await releaseServerClock('openAnswerClock');
}

function resumeAfterHold() {
  if (phase.value !== 'paused' || !pausedFrom.value) {
    emitClock();
    return;
  }
  const left = pausedFrom.value === 'read' ? readLeft.value : playLeft.value;
  if (pausedAt && questionStartedAt) questionStartedAt += Date.now() - pausedAt;
  pausedAt = 0;
  phase.value = pausedFrom.value;
  pausedFrom.value = null;
  runUntil = Date.now() + Math.max(0, left);
  lastTick = Date.now();
  stopTick();
  if (!noClock.value) tickTimer = window.setInterval(tick, 100);
  emitClock();
}

async function start() {
  if (liveBusy.value) return;
  if (musicGate.value) return;
  if (phase.value === 'paused' && pausedFrom.value) {
    const resumedFrom = pausedFrom.value;
    opTrace('QM click Resume', { ...qmTraceMeta(), resumedFrom });
    resumeAfterHold();
    /* Felolvasás alatti szünet vége: a válaszóra még nem indult, a folytatást az `openAnswerClock` → Op.StartClock
       adja. Hold=false ping itt a TV-t / telefonokat idő előtt `play`-be vinné (kettős újraindítás). */
    if (props.extraGameId !== 'EG2' && resumedFrom !== 'read') syncPause(false);
    return;
  }
  if (phase.value !== 'ready' && phase.value !== 'done') return;
  opTrace('QM click StartQuestion', qmTraceMeta());
  if (canCallLive()) {
    const error = await runLive('A kérdés nem indult.', () =>
      timedHttp('StartQuestion', () =>
        startOpQuestion(props.eventId as number, {
          eventQuestionId: props.eventQuestionId as number,
          roundId: props.roundId,
        })
      )
    );
    if (error) return;
    stoppedOnServer.value = false;
  }
  begin(face.value === 'game' || isExtra() ? 'play' : 'read');
}

function pause() {
  if (phase.value !== 'read' && phase.value !== 'play') return;
  opTrace('QM click Pause', qmTraceMeta());
  const left = Math.max(0, runUntil - Date.now());
  if (phase.value === 'read') readLeft.value = left;
  else playLeft.value = left;
  pausedFrom.value = phase.value;
  phase.value = 'paused';
  pausedAt = Date.now();
  stopTick();
  emitClock();
  syncPause(true);
}

const questionPlayed = computed(() =>
  ['active', 'stopped', 'closed', 'complete', 'completed', 'done', 'finished'].includes(
    String(props.questionStatus || '').toLowerCase()
  )
);
/* A Játék (párbaj, karaoke, extra körök) kérdései között nincs léptetés, csak a Kvíz fordulóiban. */
const canStep = computed(
  () =>
    started.value &&
    face.value !== 'game' &&
    !isExtra() &&
    props.questionTotal != null &&
    props.questionTotal > 1
);
const pendingStep = ref<-1 | 1 | null>(null);
type PendingAdvanceKind = 'next' | 'interlude' | 'finish';
const pendingAdvance = ref<PendingAdvanceKind | null>(null);

const pendingAdvanceMessage = computed(() => {
  const parts: string[] = [];
  if (!noClock.value && playLeft.value > 0) parts.push('Még fut a válaszidő.');
  if (roster.value > 0 && submitted.value < roster.value) {
    parts.push('Nem mindenki adott még választ.');
  }
  const detail = parts.length ? parts.join(' ') : 'A kérdés még nem ért véget.';
  return `${detail} Ha folytatod, a kérdés lezárul.`;
});

function askStep(direction: -1 | 1) {
  if (liveBusy.value) return;
  const running = phase.value === 'read' || phase.value === 'play' || phase.value === 'paused';
  if (running) {
    pendingStep.value = direction;
    return;
  }
  void doStep(direction);
}

function confirmStep() {
  const direction = pendingStep.value;
  pendingStep.value = null;
  if (direction != null) void doStep(direction);
}

/** Előre / hátra a kérdések között: a futó kérdést leállítja, az újat a kvízmester indítja (vagy az Újra nullázza). */
async function doStep(direction: -1 | 1) {
  if (liveBusy.value) return;
  const target = (props.questionIndex || 0) + direction;
  if (target < 1 || (props.questionTotal != null && target > props.questionTotal)) return;
  stopTick();
  const serverActive = String(props.questionStatus || '').toLowerCase() === 'active';
  if (phase.value !== 'ready' || serverActive) {
    const error = await stopLive();
    if (error) return;
  }
  tipper.value = null;
  emit('step', direction);
}

async function repeat() {
  if (liveBusy.value || (phase.value === 'ready' && !questionPlayed.value)) return;
  if (canCallLive() && !isExtra()) {
    opTrace('QM click ReopenQuestion', qmTraceMeta());
    const error = await runLive('A kérdés újranyitása nem sikerült.', () =>
      timedHttp('ReopenQuestion', () =>
        reopenOpQuestion(props.eventId as number, {
          eventQuestionId: props.eventQuestionId as number,
        })
      )
    );
    if (error) return;
    stoppedOnServer.value = false;
  }
  begin(face.value === 'game' || isExtra() ? 'play' : 'read');
}

function confirmAdvance() {
  const kind = pendingAdvance.value;
  pendingAdvance.value = null;
  if (!kind) return;
  if (kind === 'finish') void leaveToList();
  else void jump();
}

function onMain() {
  if (canFinish.value) {
    if (needsEarlyAdvanceConfirm.value) {
      pendingAdvance.value = 'finish';
      return;
    }
    void leaveToList();
    return;
  }
  if (canLastInterlude.value) {
    if (needsEarlyAdvanceConfirm.value) {
      pendingAdvance.value = 'interlude';
      return;
    }
    void jump();
    return;
  }
  if (canNext.value) {
    void jump();
    return;
  }
  if (questionInProgress.value) {
    pendingAdvance.value = 'next';
    return;
  }
  if (musicGate.value) return;
  void start();
}

/** Kilépés a fordulóból: a futó kérdést lezárja, majd a Home a játékosokat a váróba, a kijelzőt az alap képernyőre teszi. */
async function leaveToList(): Promise<boolean> {
  if (liveBusy.value) return false;
  /* Csak elindított kérdést zárunk le. Ha a kvízmester belépett, de nem indított, a kérdés pending marad
     (különben a forduló „Folyamatban” állapotba kerülne, és a második kérdésnél járna). */
  const wasStarted = phase.value !== 'ready' || liveIsThisQuestion();
  stopTick();
  if (wasStarted) {
    phase.value = 'done';
    markQuestionClosed('leave');
    const stopError = await stopLive();
    if (stopError) return false;
  }
  emit('back');
  return true;
}

async function closeNav() {
  if (await leaveToList()) emit('close');
}

function startRound() {
  if (liveIsThisQuestion()) {
    attachFromLive();
    return;
  }
  started.value = true;
  emit('begin');
}

function closeResults() {
  showResults.value = false;
}

function openResults() {
  showResults.value = true;
  emit('results');
}

async function jump() {
  if (liveBusy.value) return;
  stopTick();
  phase.value = 'done';
  markQuestionClosed('jump');
  if (props.eventId && isExtra()) {
    const stopError = await stopLive();
    if (stopError) return;
  } else if (props.eventId && props.roundId != null) {
    const stopError = await stopLive();
    if (stopError) return;
  }
  jumped.value = true;
  if (atLastQuestion.value && roundSupportsInterlude.value) lastInterludeDone.value = true;
  emit('advance');
}

/** Egységes ± pont lap: alap irány a plusz, az irányt a lapon lehet váltani; az `adjust` nyitott = irány. */
function openAdjust() {
  adjust.value = 'plus';
  adjustPoints.value = props.extraGameId === 'EG3' ? 10 : 1;
}

/* Játékszabály a kivetítőn: futó kérdés (felolvasás / válaszidő) alatt nem vetíthető, mert a kérdés eltűnne a TV-ről.
   A cast és a visszaállítás a szülőben (OpQuizmasterHome) van, ahol a vetítések állapota ismert. */
const rulesBlocked = computed(() => phase.value === 'read' || phase.value === 'play');

function openGameRules() {
  if (rulesBlocked.value || liveBusy.value) return;
  /* Szüneteltetett kérdésnél a visszaállításhoz a szülő a legfrissebb óraállapotot kapja (mozaiknál a szülő ilyenkor castol, ezért ott nem). */
  if (phase.value === 'paused' && props.extraGameId !== 'EG2') emitClock();
  emit('gameRules', 'open', phase.value);
}

/* Ha a kvízmester közben új kérdést / órát indít, a TV már mást mutat: a vezérlősáv záródik, visszaállítás nélkül. */
watch(phase, (next) => {
  if (props.rulesActive && (next === 'read' || next === 'play')) emit('gameRules', 'dismiss', next);
});

function applyBuzzTip(name: string, teamName: string, teamId: number | null, source = 'unknown') {
  const traceBuzz = store.lastBuzz;
  const traceMeta = () => ({
    source,
    eqId: traceBuzz?.eqId ?? null,
    stateVersion: traceBuzz?.stateVersion ?? null,
    sinceBuzzPingMs: traceBuzz?.receivedAt ? Date.now() - traceBuzz.receivedAt : null,
  });
  const skip = (reason: string) => {
    mosaicTrace('applyBuzzTip skipped', { reason, name, teamName, teamId, phase: phase.value, ...traceMeta() });
  };
  if (props.extraGameId !== 'EG2') return skip('not EG2');
  if (tipper.value) return skip('already has tipper');
  if (teamId != null && mosaicOutTeams.value.includes(teamId)) return skip('team is out');
  const team =
    (teamId != null ? teams.value.find((row) => row.id === teamId) : undefined) ||
    teams.value.find((row) => row.name === teamName);
  tipper.value = {
    name: name || 'Játékos',
    team: team?.name || teamName || 'Csapat',
    teamId: team?.id ?? teamId,
    color: team?.color || '#38bdf8',
  };
  mosaicTrace('applyBuzzTip applied', {
    tipName: tipper.value.name,
    tipTeam: tipper.value.team,
    teamId: tipper.value.teamId,
    phase: phase.value,
    ...traceMeta(),
  });
  audioEl.value?.pause();
  if (phase.value === 'play' || phase.value === 'read') pause();
  else emitClock();
}

function incomingTip() {
  const team = teams.value.find((row) => row.name === 'Sas') ?? teamList.value[0];
  applyBuzzTip('Csilla', team?.name || 'Sas', team?.id ?? null);
}

const floaters = ref<{ id: number; glyph: string; x: number; dur: number }[]>([]);
let floaterId = 0;

function spawnReact(glyph: string) {
  const item = {
    id: ++floaterId,
    glyph,
    x: 8 + Math.random() * 84,
    dur: 2.2 + Math.random() * 1.4,
  };
  floaters.value = [...floaters.value, item].slice(-16);
  window.setTimeout(() => {
    floaters.value = floaters.value.filter((row) => row.id !== item.id);
  }, item.dur * 1000);
}

watch(
  () => store.pingAt,
  () => {
    if (store.lastPingEventId !== props.eventId) return;
    if (store.lastPingAction === 'Op.React') {
      const glyph = opReactGlyph(store.lastPingGlyph) || store.lastPingGlyph;
      if (glyph) spawnReact(glyph);
      return;
    }
  }
);

/** Önálló számláló: akkor is megérkezik a tipp, ha egy másik ping (Presence, Cast) ugyanabban a tickben érkezett. */
watch(
  () => store.buzzSeq,
  () => {
    const buzz = store.lastBuzz;
    if (!buzz || buzz.eventId !== props.eventId) return;
    if (props.extraGameId !== 'EG2') return;
    mosaicTrace('buzz received (QM watch)', { ...buzz, sinceBuzzPingMs: buzz.receivedAt ? Date.now() - buzz.receivedAt : null });
    applyBuzzTip(buzz.nickname, buzz.teamName, buzz.teamId, 'buzz ping');
  }
);

/** Tartalék: ha az Op.MosaicBuzz ping elveszne vagy összeolvadna egy másikkal (a pingAt egyetlen helyet jelez),
 *  a BE-ben mentett tippelő (OpLive / bővített Cast) akkor is megérkezik a kvízmesterhez. */
watch(
  () => {
    if (!props.eventId) return '';
    const live = store.getGame(props.eventId).live;
    return `${live.MosaicTipName}|${live.MosaicTipTeam}`;
  },
  (key) => {
    if (props.extraGameId !== 'EG2' || tipper.value) return;
    const [name, team] = key.split('|');
    if (!name && !team) return;
    if (phase.value === 'ready' || phase.value === 'done') return;
    applyBuzzTip(name, team, null, 'live state');
  }
);

function teamsFromStore(): QmTeam[] {
  if (!props.eventId) return SAMPLE_TEAMS;
  const game = store.getGame(props.eventId);
  /* Csak azok a csapatok, ahol legalább 1 játékos belépett; üres szobában üres a lista. */
  return opTeamsWithPlayers(
    game.teams.filter((team) => team.Name.trim()),
    game.teamMembers
  ).map((team) =>
    asTeam(team.Name, team.id, String(team.id), opTeamPlayerCount(team, game.teamMembers))
  );
}

async function loadTeams() {
  if (!props.eventId) {
    teams.value = SAMPLE_TEAMS;
    return;
  }
  /* Előbb a Pinia szűrt listája (a hálózati hívás előtt), hogy ne villanjon fel a teljes lista. */
  teams.value = teamsFromStore();
  try {
    await store.loadEvent(props.eventId);
  } catch {
    /* a Pinia marad */
  }
  teams.value = teamsFromStore();
}

async function sendAdjust(team: QmTeam) {
  if (!props.eventId || team.id == null) {
    $q.notify({
      type: 'warning',
      message: 'Minta csapat: a szerver nem kapott hívást.',
      position: 'top',
    });
    adjust.value = null;
    return;
  }
  sending.value = true;
  try {
    await postOpGameChange({
      EventID: props.eventId,
      Action: 'Op.AdjustTeam',
      Payload: {
        TeamID: team.id,
        PenaltyTypeCode: adjust.value === 'minus' ? 'manual_minus' : 'manual_plus',
        Points: adjustPoints.value,
      },
    });
    try {
      await store.loadEvent(props.eventId);
    } catch {
      /* a SignalR GET hozza */
    }
  } catch (error) {
    $q.notify({
      type: 'negative',
      message: readAxiosErrorMessage(error, 'A pontot a szerver nem vette át.'),
      position: 'top',
    });
  } finally {
    sending.value = false;
  }
}

function applyMosaicJudge(correct: boolean, who: { teamId: number | null }) {
  tipper.value = null;
  if (correct) {
    mosaicOutTeams.value = [];
    jumped.value = false;
    stopTick();
    phase.value = 'done';
    playLeft.value = 0;
    pausedFrom.value = null;
    markQuestionClosed('mosaic-judge-correct');
    emitClock();
    return;
  }
  if (who.teamId != null && !mosaicOutTeams.value.includes(who.teamId)) {
    mosaicOutTeams.value = [...mosaicOutTeams.value, who.teamId];
  }
  audioEl.value?.play();
  resumeAfterHold();
}

async function judge(correct: boolean) {
  const who = tipper.value;
  if (!who) return;
  if (!props.eventId || who.teamId == null) {
    applyMosaicJudge(correct, who);
    if (correct) emit('advance');
    $q.notify({
      type: 'warning',
      message: correct ? 'Jó. Minta, a szerver nem kapott hívást.' : 'Rossz. Minta, a szerver nem kapott hívást.',
      position: 'top',
    });
    return;
  }
  sending.value = true;
  try {
    await postOpGameChange({
      EventID: props.eventId,
      Action: 'Op.AdjustTeam',
      Payload: {
        TeamID: who.teamId,
        PenaltyTypeCode: correct
          ? props.extraGameId === 'EG3'
            ? 'karaoke_pro'
            : 'mozaik_correct'
          : 'mozaik_wrong',
      },
    });
    if (correct) {
      applyMosaicJudge(true, who);
      await stopLive();
      return;
    }
    applyMosaicJudge(false, who);
  } catch (error) {
    $q.notify({
      type: 'negative',
      message: readAxiosErrorMessage(error, 'Az értékelést a szerver nem vette át.'),
      position: 'top',
    });
  } finally {
    sending.value = false;
  }
}

onMounted(() => {
  void loadTeams();
  tryAttachToLive('mount');
});

watch(
  () => props.eventId,
  () => {
    void loadTeams();
  }
);

watch(
  () => store.pingAt,
  () => {
    if (store.lastPingEventId !== props.eventId) return;
    if (store.lastPingAction === 'Op.AdjustTeam' || store.lastPingAction === 'Op.ClearTeamMembers') {
      teams.value = teamsFromStore();
      return;
    }
    if (store.lastPingAction !== 'Op.JoinTeam' && store.lastPingAction !== 'Op.LeaveTeam') return;
    void loadTeams();
  }
);

watch(
  () => (props.eventId ? store.getGame(props.eventId).loadedAt : 0),
  () => {
    if (props.eventId) teams.value = teamsFromStore();
    tryAttachToLive('store-loadedAt');
  }
);

watch(
  () => store.pingAt,
  () => {
    if (store.lastPingEventId !== props.eventId) return;
    if (
      store.lastPingAction === 'Op.StartQuestion' ||
      store.lastPingAction === 'Op.StartExtraQuestion' ||
      store.lastPingAction === 'Op.NextQuestion' ||
      store.lastPingAction === 'Op.ReopenQuestion' ||
      store.lastPingAction === 'Op.PauseQuestion'
    ) {
      /* Újraindítást jelző ping (Start / Reopen / Next): ha a szerver újabb StateVersion-nel ugyanezt a kérdést aktívnak
         mutatja, a lejárat-őr feloldódik (egy másik QM felület ReopenQuestion-je is legitim újranyitás). */
      const restart =
        store.lastPingAction !== 'Op.PauseQuestion' &&
        closedGuard != null &&
        props.eventId != null &&
        liveIsThisQuestion() &&
        (store.getGame(props.eventId).live.StateVersion || 0) > closedGuard.stateVersion;
      if (restart) clearClosedGuard(`restart-ping:${store.lastPingAction}`);
      tryAttachToLive(`ping:${store.lastPingAction}`);
    }
  }
);

watch(
  () => props.sortLabel,
  (next, prev) => {
    if (!started.value || !prev || next === prev) return;
    closedGuard = null;
    stopTick();
    phase.value = 'ready';
    pausedFrom.value = null;
    readLeft.value = 0;
    playLeft.value = answerMs.value;
    demoSubmitted.value = 0;
    jumped.value = false;
    runUntil = 0;
    stoppedOnServer.value = true;
    tipper.value = null;
    mosaicOutTeams.value = [];
    resetMusicGate();
    scheduleMusicUrlTimeout();
  }
);

onUnmounted(() => {
  audioEl.value?.pause();
  stopTick();
  stopCountSync();
  clearMusicLoadTimer();
});
</script>

<style scoped>
.op-qm {
  position: relative;
  min-height: 100%;
  padding: 16px 16px 28px;
  overflow: hidden;
  color: #fff8f2;
  background:
    radial-gradient(circle at 0% 0%, rgba(255, 77, 109, 0.55), transparent 36%),
    radial-gradient(circle at 100% 8%, rgba(56, 189, 248, 0.45), transparent 32%),
    radial-gradient(circle at 80% 100%, rgba(245, 185, 66, 0.4), transparent 34%),
    #1a0b24;
}

.op-qm.is-game {
  background:
    radial-gradient(circle at 0% 0%, rgba(34, 211, 238, 0.5), transparent 36%),
    radial-gradient(circle at 100% 8%, rgba(99, 102, 241, 0.45), transparent 32%),
    radial-gradient(circle at 80% 100%, rgba(16, 185, 129, 0.35), transparent 34%),
    #06141c;
}

.op-qm.is-game .op-qm__ord {
  background: #22d3ee;
  color: #042433;
}

.op-qm__gate {
  position: relative;
  z-index: 1;
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-height: calc(100vh - 100px);
}

.op-qm__kicker {
  margin: 0;
  font-size: 13px;
  font-weight: 900;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: #fda4af;
}

.op-qm.is-game .op-qm__kicker {
  color: #67e8f9;
}

.op-qm__gate h2 {
  margin: 0;
  font-size: 40px;
  line-height: 1;
}

.op-qm__pick {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}

.op-qm__pick button {
  min-height: 44px;
  border: 0;
  border-radius: 14px;
  background: rgba(255, 248, 242, 0.08);
  color: #fff8f2;
  font-size: 15px;
  font-weight: 900;
  cursor: pointer;
}

.op-qm__pick button.is-on {
  background: #ff4d6d;
  color: #2a0610;
}

.op-qm.is-game .op-qm__pick button.is-on {
  background: #22d3ee;
  color: #042433;
}

.op-qm__gate ul {
  flex: 1;
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 8px;
  overflow: auto;
}

.op-qm__gate li {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  min-height: 56px;
  padding: 0 16px;
  border-radius: 16px;
  font-size: 18px;
  font-weight: 900;
}

.op-qm__adj {
  margin-left: 8px;
  font-size: 14px;
  font-weight: 900;
  opacity: 0.88;
}

.op-qm__go {
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: center;
  gap: 8px;
  width: auto;
  min-height: 64px;
  margin: 0;
  border: 0;
  border-radius: 18px;
  font-size: 20px;
  font-weight: 900;
  cursor: pointer;
}

.op-qm__go {
  background: #f5b942;
  color: #2a1c04;
}

.op-qm.is-game .op-qm__go {
  background: #22d3ee;
  color: #042433;
}

.op-qm__launch {
  position: relative;
  z-index: 2;
  display: flex;
  align-items: stretch;
  gap: 10px;
  margin: 0 0 14px;
}

.op-qm__signed {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  min-width: 108px;
  margin: 0;
  padding: 8px 12px;
  border-radius: 18px;
  background: rgba(255, 248, 242, 0.12);
}

.op-qm__signed strong {
  font-size: 28px;
  font-weight: 900;
  line-height: 1;
}

.op-qm__signed span {
  margin-top: 2px;
  font-size: 12px;
  font-weight: 800;
}

.op-qm__wash {
  position: absolute;
  inset: 18% auto auto 20%;
  width: 180px;
  height: 180px;
  border-radius: 999px;
  background: rgba(192, 132, 252, 0.35);
  filter: blur(8px);
  pointer-events: none;
}

.op-qm.is-game .op-qm__wash {
  background: rgba(34, 211, 238, 0.35);
}

.op-qm__top,
.op-qm__clock,
.op-qm h2,
.op-qm__pic,
.op-qm__correct,
.op-qm__sent,
.op-qm__play,
.op-qm__row,
.op-qm__judge,
.op-qm__sample,
.op-qm__note,
.op-qm__jump {
  position: relative;
}

.op-qm__top {
  position: relative;
  z-index: 7;
  display: flex;
  align-items: center;
  gap: 10px;
  margin: 0 0 14px;
}

.op-qm__close {
  flex: 0 0 auto;
  width: 40px;
  height: 40px;
  border: 0;
  border-radius: 12px;
  background: rgba(0, 0, 0, 0.45);
  color: #fff8f2;
  cursor: pointer;
}

.op-qm__backnav {
  flex: 0 0 auto;
  width: 40px;
  height: 40px;
  border: 0;
  border-radius: 12px;
  background: rgba(255, 248, 242, 0.1);
  color: #fff8f2;
  cursor: pointer;
}

.op-qm__resume {
  margin: 0;
  font-size: 16px;
  font-weight: 800;
  color: #7dd3fc;
}

.op-qm__end {
  min-height: 52px;
  padding: 0 18px;
  border: 0;
  border-radius: 16px;
  background: #fb923c;
  color: #2a1204;
  font-size: 16px;
  font-weight: 900;
  cursor: pointer;
}

.op-qm__id {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.op-qm__rules {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 36px;
  padding: 0 12px;
  border: 1px solid rgba(245, 185, 66, 0.35);
  border-radius: 999px;
  background: rgba(245, 185, 66, 0.14);
  color: #f5b942;
  font-size: 13px;
  font-weight: 800;
  cursor: pointer;
}

.op-qm__scoring {
  margin: 0 0 12px;
}

.op-qm__rules-sheet {
  display: flex;
  flex-direction: column;
  gap: 12px;
  width: min(560px, 100vw);
  padding: 16px 16px 20px;
  border-radius: 22px 22px 0 0;
  background: #1a1330;
}

.op-qm__rules-close {
  min-height: 48px;
  border: 0;
  border-radius: 14px;
  background: rgba(255, 248, 242, 0.12);
  color: #fff8f2;
  font-weight: 800;
  cursor: pointer;
}

.op-qm__topic {
  margin: 0;
  font-size: 15px;
  font-weight: 800;
}

.op-qm__ord {
  margin: 0;
  padding: 8px 12px;
  border-radius: 999px;
  background: #f5b942;
  color: #2a1c04;
  font-size: 14px;
  font-weight: 900;
}

.op-qm__close.is-end {
  margin-left: auto;
}

.op-qm__hclock {
  flex: 0 1 auto;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-height: 34px;
  max-width: min(32vw, 128px);
  padding: 4px 10px;
  border-radius: 999px;
  background: rgba(0, 0, 0, 0.45);
  border: 1px solid rgba(74, 222, 128, 0.35);
  color: #4ade80;
  font-size: 15px;
  font-weight: 900;
  line-height: 1;
  white-space: nowrap;
}

.op-qm__hclock.is-read {
  border-color: rgba(245, 185, 66, 0.4);
  color: #f5b942;
}

.op-qm__hclock-cap {
  font-size: 11px;
  font-weight: 800;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}

.op-qm__hclock-unit {
  font-size: 12px;
  font-weight: 800;
}

.op-qm__hclock.is-urgent {
  border-color: rgba(248, 113, 113, 0.45);
  color: #fb923c;
}

.op-qm__hclock.is-urgent b {
  color: #f87171;
}

.op-qm__tone {
  flex: 0 0 auto;
  width: 56px;
  height: 56px;
  margin-left: auto;
  border: 0;
  border-radius: 18px;
  background: rgba(192, 132, 252, 0.28);
  color: #f5d0fe;
  cursor: pointer;
  animation: op-tone-blink 0.7s ease-in-out infinite;
}

.op-qm__tone.is-live {
  color: #f5b942;
  background: rgba(245, 185, 66, 0.28);
  animation-duration: 0.45s;
}

.op-qm__tone.is-on {
  animation: none;
  background: #c084fc;
  color: #1c0730;
  box-shadow: none;
  filter: none;
  transform: none;
  opacity: 1;
}

@keyframes op-tone-blink {
  0%,
  100% {
    opacity: 1;
    transform: scale(1);
    box-shadow: 0 0 0 0 rgba(192, 132, 252, 0.9);
    filter: drop-shadow(0 0 10px rgba(245, 208, 254, 0.95));
  }
  50% {
    opacity: 0.12;
    transform: scale(0.78);
    box-shadow: 0 0 28px 10px rgba(192, 132, 252, 0.55);
    filter: drop-shadow(0 0 0 transparent);
  }
}

.op-qm__clock {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  width: 148px;
  height: 148px;
  margin: 18px auto 0;
  border-radius: 999px;
  background:
    radial-gradient(circle at center, #1a0b24 0 58%, transparent 60%),
    conic-gradient(#4ade80 calc(var(--p) * 1turn), rgba(255, 255, 255, 0.16) 0);
  box-shadow: 0 12px 30px rgba(0, 0, 0, 0.28);
}

.op-qm__clock.is-read {
  background:
    radial-gradient(circle at center, #1a0b24 0 58%, transparent 60%),
    conic-gradient(#f5b942 calc(var(--p) * 1turn), rgba(255, 255, 255, 0.16) 0);
}

.op-qm__clock strong {
  font-size: 48px;
  font-weight: 900;
  line-height: 1;
}

.op-qm__clock span {
  font-size: 12px;
  font-weight: 800;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: #fde68a;
}

.op-qm__judge {
  display: flex;
  flex-direction: column;
  align-items: center;
  margin-top: 12px;
}

.op-qm__judge p {
  margin: 0;
  font-size: 28px;
  font-weight: 900;
  line-height: 1.1;
}

.op-qm__judge > span {
  margin-top: 4px;
  font-size: 16px;
  font-weight: 800;
  color: #7dd3fc;
}

.op-qm__verdict {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
  width: 100%;
  margin-top: 12px;
}

.op-qm__verdict button {
  min-height: 84px;
  border: 0;
  border-radius: 22px;
  font-size: 22px;
  font-weight: 900;
  cursor: pointer;
}

.op-qm__verdict button:disabled {
  cursor: default;
  opacity: 0.6;
}

.op-qm__verdict .is-ok {
  background: #4ade80;
  color: #052e16;
}

.op-qm__verdict .is-bad {
  background: #ff4d6d;
  color: #2a0610;
}

.op-qm h2 {
  margin: 16px 0 0;
  font-size: 22px;
  font-weight: 900;
  line-height: 1.25;
}

.op-qm__pic {
  display: block;
  width: min(100%, 280px);
  max-height: 160px;
  margin: 12px auto 0;
  object-fit: contain;
  border-radius: 16px;
  background: rgba(0, 0, 0, 0.28);
}

.op-qm__correct {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin: 12px 0 0;
  padding: 12px 14px;
  border-radius: 16px;
  background: rgba(74, 222, 128, 0.14);
  color: #bbf7d0;
}

.op-qm__correct small {
  font-size: 12px;
  font-weight: 800;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: #86efac;
}

.op-qm__correct strong {
  font-size: clamp(18px, 3.2vw, 28px);
  font-weight: 900;
  line-height: 1.15;
  color: #f0fdf4;
}

.op-qm__mixer {
  position: absolute;
  left: 12px;
  right: 12px;
  top: 74px;
  z-index: 6;
}

.op-qm__mixer-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px 12px 14px;
  border-radius: 20px;
  background: rgba(18, 8, 28, 0.94);
  box-shadow: 0 18px 40px rgba(0, 0, 0, 0.45);
  backdrop-filter: blur(16px);
}

.op-qm__mixer-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.op-qm__mixer-top b {
  font-size: 15px;
  font-weight: 900;
}

.op-qm__mixer-top button {
  width: 32px;
  height: 32px;
  border: 0;
  border-radius: 10px;
  background: rgba(255, 248, 242, 0.1);
  color: #fff8f2;
  cursor: pointer;
}

.op-mixer-enter-active,
.op-mixer-leave-active {
  transition: opacity 0.2s ease;
}

.op-mixer-enter-active .op-qm__mixer-card,
.op-mixer-leave-active .op-qm__mixer-card {
  transition: transform 0.28s cubic-bezier(0.22, 1, 0.36, 1);
}

.op-mixer-enter-from,
.op-mixer-leave-to {
  opacity: 0;
}

.op-mixer-enter-from .op-qm__mixer-card,
.op-mixer-leave-to .op-qm__mixer-card {
  transform: translateY(-16px);
}

.op-qm__cue {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  width: 100%;
  min-height: 48px;
  border: 0;
  border-radius: 14px;
  background: #c084fc;
  color: #1c0730;
  font-size: 16px;
  font-weight: 900;
  cursor: pointer;
}

.op-qm__cue:disabled {
  opacity: 0.5;
  cursor: default;
}

.op-qm__cue.is-need-start,
.op-qm__tone.is-need-start {
  animation: op-qm-cue-pulse 1.15s ease-in-out infinite;
}

.op-qm__music-hint {
  margin: 8px 0 0;
  font-size: 13px;
  font-weight: 800;
  color: #f5b942;
  text-align: center;
}

.op-qm__music-warn {
  margin: 8px 0 0;
  font-size: 12px;
  font-weight: 800;
  color: #fb7185;
  text-align: center;
  line-height: 1.35;
}

@keyframes op-qm-cue-pulse {
  0%,
  100% {
    box-shadow: 0 0 0 2px rgba(245, 185, 66, 0.45);
  }
  50% {
    box-shadow: 0 0 0 7px rgba(245, 185, 66, 0.92);
  }
}

.op-qm__seek-time {
  margin: 0;
  font-size: 12px;
  font-weight: 800;
  color: #fde68a;
}

.op-qm__vol {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 12px;
  font-weight: 900;
}

.op-qm__vol span {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.op-qm__vol b {
  color: #fde68a;
}

.op-qm__track.is-vol {
  height: 36px;
  margin-top: 0;
}

.op-qm__track.is-vol i {
  background: #38bdf8;
}

.op-qm__track.is-vol b {
  width: 28px;
  height: 28px;
}

.op-qm__track {
  position: relative;
  height: 36px;
  margin: 0;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.14);
  touch-action: none;
  cursor: pointer;
}

.op-qm__track i {
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  border-radius: inherit;
  background: linear-gradient(90deg, #c084fc, #f5b942);
}

.op-qm__track b {
  position: absolute;
  top: 50%;
  width: 28px;
  height: 28px;
  border-radius: 999px;
  background: #fff8f2;
  box-shadow: 0 6px 16px rgba(0, 0, 0, 0.35);
  transform: translate(-50%, -50%);
}

.op-qm__sent {
  margin: 10px 0 0;
  text-align: center;
  font-size: 15px;
  font-weight: 800;
  color: #7dd3fc;
}

.op-qm__sent strong {
  font-size: 26px;
  font-weight: 900;
  font-variant-numeric: tabular-nums;
  color: #fff8f2;
}

.op-qm__emojis {
  position: relative;
  height: 0;
  min-height: 0;
  margin: 0;
  overflow: visible;
  pointer-events: none;
}

.op-qm__emojis > span {
  position: absolute;
  bottom: 4px;
  font-size: 32px;
  animation-name: op-qm-emoji;
  animation-timing-function: ease-out;
  animation-fill-mode: forwards;
}

@keyframes op-qm-emoji {
  0% { transform: translateY(16px) scale(0.4); opacity: 0; }
  20% { opacity: 1; }
  100% { transform: translateY(-10px) scale(1.05); opacity: 0; }
}

.op-qm__play {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  width: 100%;
  min-height: 92px;
  margin-top: 8px;
  border: 0;
  border-radius: 28px;
  background: linear-gradient(135deg, #ff4d6d, #f5b942 55%, #4ade80);
  color: #1a0b12;
  font-size: 28px;
  font-weight: 900;
  cursor: pointer;
  box-shadow: 0 14px 28px rgba(255, 77, 109, 0.35);
}

.op-qm__play.is-next {
  background: #4ade80;
  color: #052e16;
  box-shadow: 0 14px 28px rgba(74, 222, 128, 0.35);
}

.op-qm__play.is-end {
  background: linear-gradient(135deg, #f5b942, #ff4d6d);
  color: #2a0610;
  box-shadow: 0 14px 28px rgba(255, 77, 109, 0.35);
}

.op-qm__play:disabled {
  cursor: default;
  filter: saturate(0.7);
  opacity: 0.72;
}

.op-qm__row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
  margin-top: 12px;
}

.op-qm__row.is-solo {
  grid-template-columns: 1fr;
}

.op-qm__tool {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  min-height: 72px;
  border: 0;
  border-radius: 18px;
  color: #101018;
  font-size: 13px;
  font-weight: 900;
  cursor: pointer;
}

.op-qm__tool:disabled {
  cursor: default;
  opacity: 0.38;
}

.op-qm__tool.is-pause {
  background: #fb923c;
}

.op-qm__tool.is-repeat {
  background: #38bdf8;
}

.op-qm__clockrow {
  position: relative;
  display: grid;
  grid-template-columns: 56px minmax(0, 1fr) 56px;
  align-items: center;
  gap: 8px;
  margin-top: 18px;
}

.op-qm__clockrow .op-qm__clock {
  margin: 0 auto;
}

.op-qm__clockrow .op-qm__judge {
  margin-top: 0;
}

.op-qm__arrow {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 56px;
  height: 56px;
  padding: 0;
  border: 0;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.16);
  color: #fff8f2;
  cursor: pointer;
}

.op-qm__arrow:disabled {
  cursor: default;
  opacity: 0.3;
}

.op-qm__tool.is-answer {
  background: #86efac;
  color: #052e16;
}

.op-qm__tool.is-result {
  background: #f5b942;
  color: #2a1c04;
}

.op-qm__tool.is-adjust {
  background: #f5b942;
  color: #2a1c04;
}

.op-qm__tool.is-rules {
  background: #c4b5fd;
  color: #1e1033;
}

.op-qm__results {
  position: fixed;
  inset: 0;
  z-index: 2100;
  overflow: auto;
  color: #fff8f2;
  background: #14081c;
}

.op-qm__results :deep(.op-res) {
  min-height: 100%;
}

.op-qm__back {
  position: fixed;
  top: calc(12px + env(safe-area-inset-top, 0px));
  left: 12px;
  z-index: 2;
  min-height: 44px;
  padding: 0 14px;
  border: 0;
  border-radius: 10px;
  background: rgba(0, 0, 0, 0.45);
  color: #fff8f2;
  font-size: 14px;
  font-weight: 900;
  cursor: pointer;
}

.op-qm__rulesbar {
  position: relative;
  display: grid;
  grid-template-columns: 1fr;
  align-items: center;
  gap: 8px;
  margin-top: 8px;
  padding: 10px;
  border: 1px solid rgba(192, 132, 252, 0.45);
  border-radius: 18px;
  background: rgba(192, 132, 252, 0.16);
}

.op-qm__rulesbar-status {
  margin: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  font-size: 16px;
  font-weight: 900;
  color: #f5d0fe;
}

.op-qm__rulesbar-close {
  min-height: 48px;
  padding: 0 12px;
  border: 0;
  border-radius: 14px;
  font-size: 15px;
  font-weight: 900;
  cursor: pointer;
}

.op-qm__rulesbar-close {
  background: rgba(255, 248, 242, 0.14);
  color: #fff8f2;
}

.op-qm__sample {
  width: 100%;
  min-height: 44px;
  margin-top: 10px;
  border: 0;
  border-radius: 14px;
  background: rgba(255, 255, 255, 0.12);
  color: #fde68a;
  font-size: 14px;
  font-weight: 900;
  cursor: pointer;
}

.op-qm__sheet {
  position: fixed;
  inset: 0;
  z-index: 2100;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: calc(72px + env(safe-area-inset-top, 0px)) 16px calc(24px + env(safe-area-inset-bottom, 0px));
  overflow: auto;
  color: #fff8f2;
  background: #14081c;
}

.op-qm__sheet p {
  margin: 0;
  font-size: 24px;
  font-weight: 900;
}

.op-qm__sheet > span {
  margin-bottom: 8px;
  font-size: 14px;
  font-weight: 700;
  color: rgba(255, 248, 242, 0.75);
}

.op-qm__sheet button {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  min-height: 64px;
  padding: 0 18px;
  border: 0;
  border-radius: 16px;
  background: #f5b942;
  color: #2a1c04;
  font-size: 20px;
  font-weight: 900;
  cursor: pointer;
}

.op-qm__sheet .op-qm__back {
  justify-content: flex-start;
  gap: 6px;
  min-height: 44px;
  padding: 0 14px;
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.14);
  color: #fff8f2;
  font-size: 14px;
}

.op-qm__adj-count {
  font-size: 22px;
  font-weight: 900;
  font-variant-numeric: tabular-nums;
}

.op-qm__amounts {
  display: grid;
  grid-template-columns: repeat(5, 1fr);
  gap: 8px;
  margin-bottom: 8px;
}

.op-qm__sheet .op-qm__amounts button {
  justify-content: center;
  min-height: 52px;
  padding: 0;
  background: rgba(255, 255, 255, 0.14);
  color: #fff8f2;
  font-size: 20px;
  font-variant-numeric: tabular-nums;
}

.op-qm__sheet .op-qm__amounts button.is-on {
  background: #4ade80;
  color: #052e16;
  box-shadow: 0 0 0 3px rgba(74, 222, 128, 0.45);
}

.op-qm__sheet.is-minus .op-qm__amounts button.is-on {
  background: #fb7185;
  color: #2a0610;
  box-shadow: 0 0 0 3px rgba(251, 113, 133, 0.45);
}

/* Irány: kétgombos szegmens-kapcsoló (+ Hozzáad / − Elvesz). */
.op-qm__dir {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 4px;
  padding: 4px;
  border-radius: 18px;
  background: rgba(255, 255, 255, 0.1);
}

.op-qm__sheet .op-qm__dir button {
  justify-content: center;
  min-height: 52px;
  border-radius: 14px;
  background: transparent;
  color: rgba(255, 248, 242, 0.75);
  font-size: 18px;
}

.op-qm__sheet .op-qm__dir button.is-plus.is-on {
  background: #4ade80;
  color: #052e16;
}

.op-qm__sheet .op-qm__dir button.is-minus.is-on {
  background: #fb7185;
  color: #2a0610;
}

/* Csapatsor: az irány színe adja a hangulatot (plusz zöld, mínusz rózsaszín-piros), a csapat színe a pötty. */
.op-qm__sheet .op-qm__team {
  border: 2px solid rgba(74, 222, 128, 0.55);
  background: rgba(74, 222, 128, 0.14);
  color: #dcfce7;
}

.op-qm__sheet.is-minus .op-qm__team {
  border-color: rgba(251, 113, 133, 0.6);
  background: rgba(251, 113, 133, 0.16);
  color: #ffe4e6;
}

.op-qm__team-name {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.op-qm__team-dot {
  flex: 0 0 auto;
  width: 14px;
  height: 14px;
  border-radius: 999px;
  box-shadow: 0 0 0 2px rgba(255, 255, 255, 0.35);
}

.op-qm__sheet .op-qm__team .op-qm__adj-count {
  color: #4ade80;
}

.op-qm__sheet.is-minus .op-qm__team .op-qm__adj-count {
  color: #fb7185;
}

.op-qm__sheet .op-qm__done {
  position: sticky;
  bottom: calc(8px + env(safe-area-inset-bottom, 0px));
  z-index: 1;
  background: #fff8f2;
  color: #14081c;
  box-shadow: 0 -10px 24px rgba(20, 8, 28, 0.85);
}

.op-qm__sheet button:disabled {
  cursor: default;
  opacity: 0.55;
}

.op-qm__sheet .is-cancel {
  justify-content: center;
  margin-top: 8px;
  background: rgba(255, 255, 255, 0.14);
  color: #fff8f2;
}

.op-qm__note,
.op-qm__jump {
  margin: 14px 0 0;
  font-size: 13px;
  font-weight: 700;
  line-height: 1.4;
  color: rgba(255, 248, 242, 0.78);
}

.op-qm__jump {
  color: #fde68a;
}
</style>
