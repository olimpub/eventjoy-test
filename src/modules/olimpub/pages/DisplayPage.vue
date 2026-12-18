<template>
  <div class="op-scope op-wall">
    <div v-if="detached" class="op-wall__idle">
      <div class="op-glow" aria-hidden="true" />
      <div class="op-watermark" aria-hidden="true">
        <img :src="brand.iconTransparent" alt="" />
      </div>
      <div class="relative z-10 text-center px-6">
        <img :src="brand.logoDark" alt="Olimpub" class="h-20 mx-auto mb-6 object-contain" />
        <p class="text-xl m-0" style="color: var(--op-cream)">Leválasztva</p>
        <p class="text-base m-0 mt-2" style="color: var(--op-muted)">
          A kvízmester leválasztotta ezt a kijelzőt. Új PIN-nel csatlakozhatsz újra.
        </p>
        <form class="op-wall__pin" @submit.prevent="reconnectWithPin">
          <input
            v-model="pinInput"
            type="text"
            inputmode="numeric"
            maxlength="4"
            autocomplete="off"
            placeholder="PIN"
            aria-label="Kijelző PIN"
          />
          <button type="submit" :disabled="pinBusy || pinInput.replace(/\D/g, '').length !== 4">Csatlakozás</button>
        </form>
        <p v-if="pinError" class="text-base m-0 mt-3" style="color: #ffb4b4">{{ pinError }}</p>
      </div>
    </div>

    <div v-else-if="!command" class="op-wall__idle">
      <div class="op-glow" aria-hidden="true" />
      <div class="op-watermark" aria-hidden="true">
        <img :src="brand.iconTransparent" alt="" />
      </div>
      <div class="relative z-10 text-center px-6">
        <img :src="brand.logoDark" alt="Olimpub" class="h-20 mx-auto mb-6 object-contain" />
        <p class="text-lg m-0" style="color: var(--op-muted)">Kivetítő — várakozás a kvízmesterre</p>
      </div>
    </div>

    <OpJoinSplash
      v-else-if="command.face === 'join'"
      :key="`join-${command.nonce}`"
      :event-name="command.title"
      :join-url="command.prompt"
    />

    <OpWaitingRoom
      v-else-if="command.face === 'lobby'"
      :key="`lobby-${command.nonce}`"
      :topic="command.title"
      :face="command.kind"
      :teams="lobbyTeams"
    />

    <OpDisplayInterlude
      v-else-if="command.face === 'interlude' && command.interlude"
      :key="`interlude-${command.nonce}`"
      :topic="command.interlude.topic"
      :question-no="command.interlude.questionNo"
      :round-question-count="command.interlude.roundQuestionCount"
      :interlude-now="command.interlude.interludeNow"
      :interlude-all-time="command.interlude.interludeAllTime"
      :next-type-label="command.interlude.nextTypeLabel"
      :show-correct="command.interlude.showCorrect"
      :correct-answer-text="command.interlude.correctAnswerText"
      :fastest-record-broken="command.interlude.fastestRecordBroken"
    />

    <OpDisplayQuestion
      v-else-if="command.face === 'question'"
      :key="questionKey"
      :demo-loop="false"
      :prompt="command.prompt"
      :sort-label="command.sortLabel"
      :topic="command.title"
      :face="command.kind"
      :time-sec="command.timeSec || (command.kind === 'game' ? 10 : 20)"
      :type="command.type || 'single'"
      :answers="command.answers"
      :matches="command.matches"
      :categories="command.categories"
      :media-url="command.mediaUrl || null"
      :clock-phase="command.clockPhase"
      :clock-total-ms="command.clockTotalMs"
      :clock-left-ms="command.clockLeftMs"
      :clock-ends-at="command.clockEndsAt"
      :clock-hold="command.clockHold"
      :answer-count="command.answerCount"
      :roster-count="command.rosterCount"
      :react-glyph="command.reactGlyph"
      :react-at="command.reactAt"
      :show-correct="command.showCorrect"
      :corrects="command.corrects"
      :correct-text="command.correctText"
      :tip-name="command.tipName"
      :tip-team="command.tipTeam"
    />

    <OpDisplayRules
      v-else-if="command.face === 'rules'"
      :title="command.rulesTitle || command.title || 'Játékszabály'"
      :subtitle="command.rulesSubtitle"
      :variant="command.rulesVariant"
      :tiles="command.rulesTiles"
      :scoring="command.rulesScoring"
      :flow="command.rulesFlow"
    />

    <OpResultsBoard
      v-else-if="command.face === 'results' && (command.revealMode === 'auto' || command.revealMode === 'finale')"
      :key="`res-${command.revealMode}-${command.revealStartedAt}-${command.nonce}`"
      wall
      :round-over="command.revealMode === 'finale'"
      :topic="command.title"
      :face="command.kind"
      :precise="command.scoreDecimals === 2"
      :rows="boardRows"
    />

    <section v-else class="op-wall__sheet" :class="command.kind === 'game' ? 'is-game' : 'is-quiz'">
      <p v-if="command.sample" class="op-wall__sample">minta</p>
      <p class="op-wall__kicker">{{ kicker }}</p>

      <div v-if="command.face === 'draw'" class="op-wall__lottery" :class="drawLive ? 'is-spin' : 'is-landed'">
        <div class="op-wall__reel">
          <strong :key="drawnTitle">{{ drawnTitle }}</strong>
        </div>
        <p v-if="drawnTitle && !drawLive && command.topics.length" class="op-wall__landed">Ez a kör jön</p>
        <ul v-if="command.topics.length" class="op-wall__chips">
          <li
            v-for="row in command.topics"
            :key="row.id"
            :class="{ 'is-on': !drawLive && row.title === drawnTitle }"
          >
            {{ row.title }}
          </li>
        </ul>
      </div>

      <ul
        v-else-if="command.face === 'topics'"
        class="op-wall__tiles"
        :style="{ '--cols': String(topicCols) }"
      >
        <li v-for="(row, index) in command.topics" :key="row.id" :style="{ '--i': index }">
          <b>{{ index + 1 }}</b>
          <span>{{ row.title }}</span>
        </li>
        <li v-if="!command.topics.length" class="is-empty">Nincs nyitott kör.</li>
      </ul>

      <div
        v-else-if="command.revealMode === 'ceremony' || command.podiumStep >= 0"
        class="op-wall__finale"
        :class="{ 'is-hero': !!ceremonyHero }"
      >
        <p v-if="command.revealCount === 0 && command.podiumStep <= 0" class="op-wall__cue">A helyezések jönnek</p>
        <Transition v-else-if="ceremonyHero" name="op-hero" mode="out-in">
          <article :key="ceremonyHero.rank" class="op-wall__hero">
            <p class="op-wall__hero-kicker">{{ ceremonyHero.rank }}. hely</p>
            <h2>{{ ceremonyHero.name }}</h2>
            <p v-if="ceremonyHero.team" class="op-wall__hero-team">{{ ceremonyHero.team }}</p>
            <strong>{{ formatWallScore(ceremonyHero.points) }}</strong>
          </article>
        </Transition>
        <template v-else>
          <TransitionGroup name="op-rise" tag="ol" class="op-wall__tail">
            <li v-for="row in ceremonyTail" :key="row.rank">
              <b>{{ row.rank }}</b>
              <span>
                {{ row.name }}
                <small v-if="row.team">{{ row.team }}</small>
              </span>
              <strong>{{ formatWallScore(row.points) }}</strong>
            </li>
          </TransitionGroup>
          <div class="op-wall__podium" :class="{ 'is-with-tail': ceremonyTail.length > 0 }">
            <article
              v-for="place in podiumOrder"
              :key="place"
              class="op-wall__stand"
              :class="[`is-${place}`, { 'is-in': podiumVisible(place) }]"
            >
              <div v-if="podiumVisible(place) && podiumRow(place)" class="op-wall__card">
                <b>{{ place }}</b>
                <span>
                  {{ podiumRow(place)?.name }}
                  <small v-if="podiumRow(place)?.team">{{ podiumRow(place)?.team }}</small>
                </span>
                <strong>{{ formatWallScore(podiumRow(place)?.points) }}</strong>
              </div>
            </article>
          </div>
        </template>
      </div>

      <ol v-else class="op-wall__scores">
        <li v-for="(row, index) in command.rows" :key="`${row.name}-${index}`">
          <b>{{ index + 1 }}</b>
          <span>
            {{ row.name }}
            <small v-if="row.team">{{ row.team }}</small>
          </span>
          <strong>{{ formatWallScore(row.points) }}</strong>
          <i
            v-if="wallGain(row.points, row.previousPoints) > 0"
            class="op-wall__delta is-up"
          >
            {{ formatWallDelta(wallGain(row.points, row.previousPoints)) }}
          </i>
        </li>
        <li v-if="!command.rows.length" class="is-empty">Nincs megjeleníthető eredmény.</li>
      </ol>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { OLIMPUB_BRAND } from 'src/assets/brand/olimpub';
import {
  clearDisplayToken,
  openPtaDisplaySession,
  readStoredDisplayId,
  readStoredDisplayToken,
} from 'src/modules/profitability/ptaDisplayApi';
import { readAxiosHttpStatus } from 'src/utils/apiPayload';
import {
  connectToEventLive,
  disconnectEventLive,
  eventLiveJoinedId,
  isEventLiveJoinRoute,
  setSignalRDisplayToken,
} from 'src/services/signalrService';
import { useAuthStore } from 'src/stores/auth';
import { useOlimpubStore } from 'src/stores/olimpub';
import OpDisplayInterlude from '../components/OpDisplayInterlude.vue';
import OpDisplayQuestion from '../components/OpDisplayQuestion.vue';
import OpDisplayRules from '../components/OpDisplayRules.vue';
import OpJoinSplash from '../components/OpJoinSplash.vue';
import OpResultsBoard from '../components/OpResultsBoard.vue';
import OpWaitingRoom from '../components/OpWaitingRoom.vue';
import { opReactGlyph } from '../constants';
import { fetchOpLeaderboard } from '../opApi';
import { castCarriesTip, commandFromCast, displayScoreScope, type OpDisplayCommand } from '../opDisplayChannel';
import { parseOpUtcMs } from '../opData';
import { opTrace, opTraceEventQuestionId, opTraceStateVersion } from '../opTrace';
import type { OpPingEntry } from 'src/stores/olimpub';
import { fetchOpMediaManifest } from '../opMedia';
import { resolveOpQuestionImageUrl } from '../opMediaCache';
import { useOpLiveResync } from '../useOpLiveResync';
import { mosaicTrace, mosaicTraceEqId, mosaicTraceLiveEqId, mosaicTraceStateVersion } from '../opMosaicTrace';
import '../theme.css';

const brand = OLIMPUB_BRAND;
const podiumOrder = [2, 1, 3] as const;

function formatWallScore(value: number | null | undefined) {
  const n = Number(value);
  const decimals = command.value?.scoreDecimals === 2 ? 2 : 0;
  if (!Number.isFinite(n)) return decimals ? '0.00' : '0';
  return decimals ? n.toFixed(2) : String(Math.round(n));
}

function formatWallDelta(value: number) {
  const n = Number(value);
  const decimals = command.value?.scoreDecimals === 2 ? 2 : 0;
  if (!Number.isFinite(n) || n <= 0) return decimals ? '0.00' : '0';
  const abs = decimals ? n.toFixed(2) : String(Math.round(n));
  return `+${abs}`;
}

function wallGain(points: number, previousPoints: number | null | undefined) {
  const current = Number(points) || 0;
  const previous = Number(previousPoints);
  const prior = Number.isFinite(previous) ? previous : 0;
  const baseline = prior > current ? 0 : prior;
  return current - baseline;
}
const route = useRoute();
const router = useRouter();
const store = useOlimpubStore();
const authStore = useAuthStore();
const command = ref<OpDisplayCommand | null>(null);
/** A kvízmester leválasztotta ezt a kijelzőt (vagy a token érvénytelen): nincs újracsatlakozás, csak új PIN. */
const detached = ref(false);
const pinInput = ref('');
const pinBusy = ref(false);
const pinError = ref('');
const connectError = ref('');
const drawnTitle = ref('');
const drawLive = ref(false);
const revealShown = ref(0);
const standingPlayed = ref(false);
const standingRanked = ref(false);
let drawTimer = 0;
let revealTimer = 0;
let standingTimer = 0;
let lastCastKey = '';

const eventId = computed(() => {
  const id = Number(route.params.id);
  return Number.isFinite(id) ? id : 0;
});

const lobbyTeams = computed(() => {
  const current = command.value;
  if (!current || current.face !== 'lobby') return undefined;
  if (current.sample && !current.teams.length) return undefined;
  return current.teams.map((team) => ({
    name: team.name,
    imageUrl: team.imageUrl,
    people: team.members.map((member) => ({
      name: String(member.nickname || '').trim() || 'Játékos',
      online: member.online !== false,
    })),
  }));
});

const kicker = computed(() => {
  const current = command.value;
  if (!current) return '';
  if (current.face === 'topics') {
    return `${current.kind === 'game' ? 'Játék' : 'Kvíz'} · még nem kezdett körök`;
  }
  if (current.face === 'draw') return 'Sorsolás';
  if (current.face === 'rules') return 'Játékszabály';
  return current.title;
});

const topicCols = computed(() => {
  const n = command.value?.topics.length || 0;
  if (n <= 1) return 1;
  if (n <= 4) return 2;
  return 3;
});

function podiumRow(place: number) {
  return command.value?.rows[place - 1];
}

function podiumVisible(place: number) {
  const step = command.value?.podiumStep ?? -1;
  if (place === 3) return step >= 1;
  if (place === 2) return step >= 2;
  return step >= 3;
}

const ceremonyLong = computed(() => (command.value?.rows.length || 0) > 6);

const ceremonyHero = computed(() => {
  const current = command.value;
  if (!current || current.revealMode !== 'ceremony' || !ceremonyLong.value) return null;
  if (current.podiumStep > 0 || current.revealCount <= 0) return null;
  const rank = current.rows.length - current.revealCount + 1;
  const row = current.rows[rank - 1];
  if (!row) return null;
  return { rank, name: row.name, team: row.team, points: row.points };
});

function revealedSlice(rows: OpDisplayCommand['rows'], count: number, tailOnly: boolean) {
  const revealed: { name: string; team: string; points: number; rank: number }[] = [];
  for (let index = 0; index < count; index += 1) {
    const place = rows.length - 1 - index;
    if (place < 0) break;
    if (tailOnly && place < 3) break;
    const row = rows[place];
    if (!row) continue;
    revealed.push({ name: row.name, team: row.team, points: row.points, rank: place + 1 });
  }
  return revealed.sort((a, b) => a.rank - b.rank);
}

function placeBy(list: { previous: number; points: number; name: string }[], key: 'previous' | 'points') {
  const sorted = [...list].sort((a, b) => b[key] - a[key] || a.name.localeCompare(b.name, 'hu'));
  let place = 1;
  return sorted.map((row, index) => {
    if (index > 0 && row[key] < sorted[index - 1][key]) place = index + 1;
    return { ...row, place };
  });
}

const boardRows = computed(() =>
  (command.value?.rows || []).map((row) => ({
    name: row.name,
    points: Number(row.points) || 0,
    previous: Number.isFinite(Number(row.previousPoints)) ? Number(row.previousPoints) : 0,
  }))
);

const standingRows = computed(() => {
  const current = command.value;
  if (!current || current.revealMode !== 'auto') return [];
  const list = current.rows.map((row) => {
    const previous = Number(row.previousPoints);
    const prior = Number.isFinite(previous) ? previous : 0;
    const points = Number(row.points) || 0;
    const baseline = prior > points ? 0 : prior;
    return {
      name: row.name,
      team: row.team,
      points,
      previous: baseline,
      delta: points - baseline,
    };
  });
  return placeBy(list, standingRanked.value ? 'points' : 'previous');
});

const finaleRows = computed(() => {
  const current = command.value;
  if (!current || current.revealMode !== 'finale') return [];
  const ranked = current.rows.map((row, index) => ({
    name: row.name,
    team: row.team,
    points: row.points,
    rank: index + 1,
  }));
  const rest = ranked.filter((row) => row.rank > 5);
  const top = ranked.filter((row) => row.rank <= 5).sort((a, b) => b.rank - a.rank);
  return [...rest, ...top.slice(0, revealShown.value)].sort((a, b) => a.rank - b.rank);
});

const ceremonyTail = computed(() => {
  const current = command.value;
  if (!current || current.revealMode !== 'ceremony' || ceremonyLong.value) return [];
  return revealedSlice(current.rows, current.revealCount, true);
});

function stopReveal() {
  window.clearTimeout(revealTimer);
  revealTimer = 0;
}

function stopStanding() {
  window.clearTimeout(standingTimer);
  standingTimer = 0;
}

function syncStanding() {
  stopStanding();
  standingPlayed.value = false;
  standingRanked.value = false;
  const current = command.value;
  if (!current || current.face !== 'results' || current.revealMode !== 'auto') return;
  const startedAt = current.revealStartedAt;
  const hasPrior = current.rows.some((row) => {
    const previous = Number(row.previousPoints);
    const points = Number(row.points) || 0;
    const prior = Number.isFinite(previous) ? previous : 0;
    return prior > 0 && prior <= points;
  });
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduce || !hasPrior) {
    standingPlayed.value = true;
    standingRanked.value = true;
    return;
  }
  standingTimer = window.setTimeout(() => {
    if (command.value?.revealStartedAt !== startedAt) return;
    standingPlayed.value = true;
    standingTimer = window.setTimeout(() => {
      if (command.value?.revealStartedAt !== startedAt) return;
      standingRanked.value = true;
    }, 1400);
  }, 900);
}

function syncReveal() {
  stopReveal();
  const current = command.value;
  if (!current || current.face !== 'results' || current.revealMode !== 'finale') {
    revealShown.value = 0;
    return;
  }
  revealShown.value = 0;
  const startedAt = current.revealStartedAt;
  const every = current.revealEveryMs > 0 ? current.revealEveryMs : 3000;
  const total = Math.min(5, current.rows.length);
  const step = () => {
    if (command.value?.revealStartedAt !== startedAt) return;
    const elapsed = Date.now() - startedAt;
    const count = Math.min(total, 1 + Math.floor(Math.max(0, elapsed) / every));
    revealShown.value = count;
    if (count < total) revealTimer = window.setTimeout(step, Math.max(40, every - (elapsed % every)));
  };
  revealTimer = window.setTimeout(step, 40);
}

/**
 * A kérdés-komponens stabil kulcsa: `kérdésazonosító-indítás-nonce`. Nem függ a ping / GET / Cast alapú slide
 * `title` / `sortLabel` / `prompt` eltéréseitől (a GET nem adja a Title-t / SortLabel-t), így ugyanannak a kérdésnek
 * a frissítése (resync, kép-patch, újracast) nem építi újra a komponenst. Új kulcs: másik kérdés, vagy Reopen.
 */
const questionKey = ref('q-0');
let questionKeyEqId: number | null = null;
let questionKeyPrompt = '';
let questionKeyNonce = 0;

function liveQuestionEqId(): number | null {
  const id = eventId.value;
  return id ? mosaicTraceLiveEqId(store.getGame(id).live) : null;
}

/** Az új slide ugyanaz a kérdés-e, mint ami most látszik (azonos azonosító; ha a prompt mindkét oldalon ismert, az is). */
function sameDisplayedQuestion(next: OpDisplayCommand, eqId: number | null): boolean {
  const current = command.value;
  if (current?.face !== 'question') return false;
  const eqSame = eqId != null && questionKeyEqId != null ? eqId === questionKeyEqId : eqId == null && questionKeyEqId == null;
  const promptSame = !next.prompt || !questionKeyPrompt || next.prompt === questionKeyPrompt;
  return eqSame && promptSame;
}

function questionClockSummary(cmd: OpDisplayCommand | null) {
  return cmd?.face === 'question'
    ? { phase: cmd.clockPhase, clockEndsAt: cmd.clockEndsAt || null, leftMs: cmd.clockLeftMs, hold: cmd.clockHold }
    : null;
}

/** Időmérés: minden óra-írás a kijelzőn (régi és új `clockEndsAt`). */
function traceDisplayClock(
  source: string,
  before: OpDisplayCommand | null,
  after: OpDisplayCommand | null,
  meta: Record<string, unknown> = {}
) {
  const a = questionClockSummary(before);
  const b = questionClockSummary(after);
  if (!b || (a && a.phase === b.phase && a.clockEndsAt === b.clockEndsAt && a.leftMs === b.leftMs && a.hold === b.hold)) return;
  const live = eventId.value ? store.getGame(eventId.value).live : null;
  opTrace('display clock write', {
    source,
    eventId: eventId.value,
    eventQuestionId: liveQuestionEqId(),
    stateVersion: live?.StateVersion || null,
    answerStartedAtUtc: live?.AnswerStartedAtUtc ?? null,
    oldPhase: a?.phase ?? null,
    newPhase: b.phase,
    oldClockEndsAt: a?.clockEndsAt ?? null,
    newClockEndsAt: b.clockEndsAt,
    oldClockLeftMs: a?.leftMs ?? null,
    newClockLeftMs: b.leftMs,
    ...meta,
  });
}

/** Kérdés-slide kiírása a kijelzőn + a komponens kulcsának kezelése. `source`: ping / GET / cast / resync. */
function apply(
  next: OpDisplayCommand | null,
  source = 'cast',
  opts: { eventQuestionId?: number | null; fresh?: boolean } = {}
) {
  const before = command.value;
  if (next?.face === 'question') {
    const eqId = opts.eventQuestionId ?? liveQuestionEqId();
    const same = !opts.fresh && sameDisplayedQuestion(next, eqId);
    if (same && before?.face === 'question') {
      /* Ugyanaz a kérdés: a már ismert cím / sorszám megmarad (a GET és a ping nem hordozza). */
      if (!next.title && before.title) next.title = before.title;
      if (!next.sortLabel && before.sortLabel) next.sortLabel = before.sortLabel;
    } else {
      questionKeyNonce += 1;
      questionKey.value = `${eqId ?? 'p'}-${questionKeyNonce}`;
      opTrace('display question shown', {
        source,
        eventId: eventId.value,
        eventQuestionId: eqId,
        stateVersion: opTraceStateVersion(store.lastPingCast) ?? store.getGame(eventId.value).live.StateVersion ?? null,
        key: questionKey.value,
        phase: next.clockPhase,
        prompt: (next.prompt || '').slice(0, 40),
        fresh: Boolean(opts.fresh),
      });
    }
    questionKeyEqId = eqId;
    if (next.prompt) questionKeyPrompt = next.prompt;
  }
  command.value = next;
  traceDisplayClock(source, before, next);
  syncReveal();
  syncStanding();
}

function mapBoardRows(rows: { name: string; teamName?: string; points: number; previousPoints: number }[]) {
  return rows.map((row) => ({
    name: row.name,
    team: row.teamName || '',
    points: row.points,
    previousPoints: row.previousPoints,
  }));
}

async function scopedResultRows(next: OpDisplayCommand) {
  if (!eventId.value) return null;
  const scope = displayScoreScope(next);
  if (scope === 'game' || next.kind === 'game') {
    if (next.roundId == null) return null;
    const rows = await fetchOpLeaderboard(eventId.value, 'games', { roundId: next.roundId });
    return mapBoardRows(rows);
  }
  if (scope === 'round' || next.roundId) {
    if (next.roundId == null) return null;
    const rows = await fetchOpLeaderboard(eventId.value, 'quiz', { roundId: next.roundId });
    return mapBoardRows(rows);
  }
  return null;
}

/** A Cast kifejezetten hordozott kérdésazonosítója (csak Event/ExtraQuestionID; a `QuestionID` tárház-azonosító lehet). */
function castEventQuestionId(raw: unknown): number | null {
  if (!raw || typeof raw !== 'object') return null;
  const body = raw as Record<string, unknown>;
  const n = Number(body.EventQuestionID ?? body.eventQuestionId ?? body.ExtraQuestionID ?? body.extraQuestionId);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** Újabb vetítés érvényteleníti a még töltő régebbit (a ShowLeaderboard GET ne írja felül a QM animált tábláját). */
let castSeq = 0;

async function applyCast(raw: unknown, source = 'cast') {
  const next = commandFromCast(raw);
  if (!next) return;
  const seq = ++castSeq;
  if (next.face !== 'results') {
    apply(next, source, { eventQuestionId: castEventQuestionId(raw) });
    return;
  }
  const current = command.value;
  if (
    next.face === 'results' &&
    current?.face === 'results' &&
    next.nonce > 0 &&
    next.nonce === current.nonce &&
    next.revealStartedAt === current.revealStartedAt &&
    current.rows.length
  ) {
    return;
  }
  try {
    const scoped = await scopedResultRows(next);
    if (scoped) next.rows = scoped;
    else if (next.board === 'raw' && eventId.value) {
      /* Forduló közbeni állás: a válaszpontok a `raw` listán vannak, a `quiz` lista (F pont) csak a forduló zárásakor tölt.
         A ping Payload hordozza a RoundID-t; az aktív forduló csak régebbi pingek tartaléka. */
      const roundId = next.roundId ?? store.getGame(eventId.value).live.ActiveRoundID ?? null;
      if (roundId != null) {
        const rows = await fetchOpLeaderboard(eventId.value, 'raw', { roundId });
        if (rows.length) {
          next.rows = mapBoardRows(rows);
          next.scoreDecimals = 2;
        }
      }
    } else if (!next.rows.length && eventId.value) {
      const board =
        next.board === 'games' || next.kind === 'game'
          ? 'games'
          : next.board === 'shadow'
            ? 'shadow'
            : next.board === 'main'
              ? 'main'
              : 'quiz';
      const rows = await fetchOpLeaderboard(eventId.value, board);
      next.rows = mapBoardRows(rows);
    }
  } catch {
    /* a helyi Cast sorai maradnak */
  }
  if (seq !== castSeq) return;
  apply(next, source);
}

function applyPingCast() {
  if (store.lastPingEventId !== eventId.value) return;
  const action = store.lastPingAction;
  const raw = store.lastPingCast;
  if (action === 'Op.ShowLeaderboard') {
    const body = raw || {};
    const extra = String(body.ExtraGameId ?? body.extraGameId ?? '').trim();
    const round = Number(body.RoundID ?? body.roundId ?? body.RoundId);
    const current = command.value;
    if (
      !extra &&
      !(Number.isFinite(round) && round > 0) &&
      current?.face === 'results' &&
      (current.extraGameId || current.roundId)
    ) {
      return;
    }
    /* A kvízmester az `Op.ShowLeaderboard` után azonnal küldi a teljes `Op.CastDisplay` vetítést (sorok, reveal).
       A ShowLeaderboard önmagában nyers listát adna (0 pontos sorokkal), ami felvillanna: ezért késleltetjük.
       Ha a CastDisplay megérkezik, az újraütemezi a betöltést; ha elmarad, a késleltetett GET a tartalék. */
    scheduleFullCast(1400);
    return;
  }
  if (action !== 'Op.CastDisplay') return;
  applyDisplayCast(raw);
}

function castKey(raw: unknown) {
  try {
    return JSON.stringify(raw ?? null);
  } catch {
    return '';
  }
}

/** A ping nem viszi a teljes vetítést (csak face / óra): a tartalom a mentett `DisplayCast`-ban van. */
function isThinCast(next: OpDisplayCommand | null) {
  if (!next) return false;
  if (next.face === 'interlude') return !next.interlude;
  if (next.face === 'question') return !next.prompt;
  if (next.face === 'draw' || next.face === 'topics') return !next.topics.length;
  if (next.face === 'lobby') return !next.teams.length;
  /* A rules face tartalma (Tiles / Scoring) a mentett Castban van; üres pingnél a GET hozza. */
  if (next.face === 'rules') {
    const scoring = next.rulesScoring;
    return !next.rulesTiles.length && !scoring.badges?.length && !scoring.podium?.places.length;
  }
  /* A CastDisplay ping results-nál is csak Face/Screen: a sorok, a reveal mód és a nonce a mentett Castban vannak. */
  if (next.face === 'results') return !next.rows.length;
  return false;
}

let fullCastTimer = 0;
function scheduleFullCast(delayMs = 250) {
  window.clearTimeout(fullCastTimer);
  fullCastTimer = window.setTimeout(() => {
    fullCastTimer = 0;
    void resyncDisplay().catch(() => undefined);
  }, delayMs);
}

function clockEndsAtFrom(next: OpDisplayCommand, fallback: number) {
  if (next.clockPhase === 'paused' || next.clockPhase === 'done') return 0;
  if (next.clockHold && next.clockPhase !== 'read') return 0;
  if (next.clockEndsAt > 0) return next.clockEndsAt;
  if ((next.clockPhase === 'play' || next.clockPhase === 'read') && next.clockLeftMs > 0) {
    return Date.now() + next.clockLeftMs;
  }
  return fallback;
}

/** Vékony cast: üres TipName csak futó play-nél törli a tippelőt; paused/hold/read-nél a meglévő marad. */
function mergeThinCastTip(
  raw: unknown,
  current: OpDisplayCommand,
  next: OpDisplayCommand
): { tipName: string; tipTeam: string } {
  if (!castCarriesTip(raw)) {
    return { tipName: current.tipName, tipTeam: current.tipTeam };
  }
  const name = String(next.tipName || '').trim();
  if (name) {
    return { tipName: name, tipTeam: next.tipTeam || '' };
  }
  const playRunning = next.clockPhase === 'play' && !next.clockHold;
  if (playRunning) {
    return { tipName: '', tipTeam: '' };
  }
  return { tipName: current.tipName, tipTeam: current.tipTeam };
}

/**
 * Op.CastDisplay ping és a GET `displayCast` közös útja.
 * Vékony pingnél (`fromServer` = false) az óra azonnal frissül, a tartalom a mentett Castból jön.
 */
function applyDisplayCast(raw: unknown, fromServer = false) {
  lastCastKey = castKey(raw);
  const next = commandFromCast(raw);
  const current = command.value;
  /* A QM Castja kifejezetten hordoz tippelőt: az az irányadó, a tárolt szerver-tipp fölösleges. */
  if (pendingTip && next?.face === 'question' && castCarriesTip(raw) && next.tipName) {
    dropPendingTip('cast carries tip', { tipName: next.tipName });
  }
  if (next?.face === 'question' && !next.prompt) {
    if (current?.face === 'question') {
      const thinSource = fromServer ? 'GET cast (thin)' : 'cast (thin)';
      command.value = {
        ...current,
        clockPhase: next.clockPhase || current.clockPhase,
        clockHold: next.clockHold,
        clockLeftMs: next.clockLeftMs || current.clockLeftMs,
        clockTotalMs: next.clockTotalMs || current.clockTotalMs,
        clockEndsAt: clockEndsAtFrom(next, current.clockEndsAt),
        ...mergeThinCastTip(raw, current, next),
        mediaUrl: next.mediaUrl || current.mediaUrl,
      };
      traceDisplayClock(thinSource, current, command.value);
      const castBody = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : null;
      const buzzTrace = store.lastBuzz;
      mosaicTrace('display cast received', {
        source: fromServer ? 'GET displayCast' : 'Op.CastDisplay ping (QM cast)',
        eqId: mosaicTraceEqId(castBody) ?? buzzTrace?.eqId ?? null,
        stateVersion: mosaicTraceStateVersion(castBody) ?? buzzTrace?.stateVersion ?? null,
        phase: next.clockPhase,
        hold: next.clockHold,
        tipName: next.tipName,
        tipTeam: next.tipTeam,
        carriesTip: castCarriesTip(raw),
        sinceBuzzPingMs: buzzTrace?.receivedAt ? Date.now() - buzzTrace.receivedAt : null,
      });
    } else if (!fromServer) {
      scheduleFullCast();
    }
    return;
  }
  if (!fromServer && isThinCast(next)) {
    scheduleFullCast();
    return;
  }
  void applyCast(raw, fromServer ? 'GET cast' : 'cast');
}

function stopDraw() {
  window.clearTimeout(drawTimer);
  drawTimer = 0;
}

function spinDraw() {
  stopDraw();
  const current = command.value;
  if (!current || current.face !== 'draw') {
    drawLive.value = false;
    return;
  }
  const topics = current.topics;
  if (!topics.length) {
    drawnTitle.value = 'Nincs nyitott kör.';
    drawLive.value = false;
    return;
  }
  const winner = topics[Math.floor(Math.random() * topics.length)]?.title || '';
  let step = 0;
  const total = 16 + topics.length;
  drawLive.value = true;
  const tick = () => {
    step += 1;
    if (step >= total) {
      drawnTitle.value = winner;
      drawLive.value = false;
      return;
    }
    drawnTitle.value = topics[step % topics.length]?.title || winner;
    drawTimer = window.setTimeout(tick, 50 + step * 16);
  };
  drawnTitle.value = topics[0]?.title || '';
  drawTimer = window.setTimeout(tick, 50);
}

watch(
  () => [command.value?.face, command.value?.nonce] as const,
  () => spinDraw()
);

/**
 * A válaszidő vége a HELYI órán, a szerveridő-eltolással kompenzálva. Ha nincs érvényes `AnswerStartedAtUtc`,
 * a mostani időponttól számol (a régi viselkedés). `serverOffsetMs` = 0, amíg nincs ServerUtcNow minta.
 */
function clockEndsAtLocal(answerStartedAtUtc: unknown, timeSec: number): number {
  const started = parseOpUtcMs(answerStartedAtUtc == null ? null : String(answerStartedAtUtc));
  const startedLocal = started != null ? started - store.serverOffsetMs : Date.now();
  return startedLocal + timeSec * 1000;
}

function questionSlide(body: Record<string, unknown>, phase: 'read' | 'play' | 'paused' | 'done') {
  const timeSec = Number(body.TimeSec ?? body.timeSec) || command.value?.timeSec || 20;
  /* A szerver által adott kezdés (UTC, Z nélkül is) a helyi órára váltva: `started + timeSec*1000 - serverOffsetMs`. */
  const endsAt = phase === 'play' ? clockEndsAtLocal(body.AnswerStartedAtUtc ?? body.answerStartedAtUtc, timeSec) : 0;
  const image = String(body.ImageUrl ?? body.imageUrl ?? body.MediaUrl ?? body.mediaUrl ?? '');
  return commandFromCast({
    ...body,
    Face: 'question',
    Type: body.TypeCode ?? body.Type ?? body.type ?? command.value?.type,
    MediaUrl: image || command.value?.mediaUrl || '',
    TimeSec: timeSec,
    ClockPhase: phase,
    ClockHold: phase === 'read',
    ClockTotalMs: timeSec * 1000,
    ClockLeftMs: phase === 'paused' ? Number(body.ClockLeftMs ?? body.LeftMs ?? body.leftMs) || 0 : 0,
    ClockEndsAt: endsAt,
  });
}

/**
 * Mozaik: a szerver által ismert tippelő (Op.MosaicBuzz ping / OpLive) megjelenítése a kivetítőn, ha a
 * kvízmester Castja (TipName/TipTeam) még nem érkezett meg. A kérdés órája is megáll a tippnél.
 */
interface PendingTip {
  name: string;
  team: string;
  leftMs: number | null;
  /** A tipp érkezése (Date.now()); a buzz pingnél a ping érkezése. */
  receivedAt: number;
  eqId: number | null;
  /** Az `eqId` a ping törzséből jött (megbízható a kérdés-egyezéshez); különben csak az élő állapotból becsült. */
  eqIdFromPing: boolean;
  stateVersion: number | null;
  source: string;
}

/** Ennyi ideig élő a tárolt tipp: utána biztosan elavult (másik kérdés / lezárt kör). */
const PENDING_TIP_TTL_MS = 60_000;
/** Két, tipp miatt kért kényszerített resync közti minimum idő. */
const TIP_RESYNC_MIN_GAP_MS = 2500;
let pendingTip: PendingTip | null = null;
let lastTipResyncAt = 0;

function liveEqIdNow(): number | null {
  const id = eventId.value;
  return id ? mosaicTraceLiveEqId(store.getGame(id).live) : null;
}

function liveQuestionSnapshot() {
  const id = eventId.value;
  const live = id ? store.getGame(id).live : null;
  return {
    serverScreen: live ? String(live.Screen || '') : null,
    serverQuestionStatus: live ? String(live.QuestionStatus || '') : null,
    serverExtraQuestionStatus: live ? String(live.ExtraQuestionStatus || '') : null,
    serverEqId: live ? mosaicTraceLiveEqId(live) : null,
  };
}

/** A szerver szerint (OpLive) fut-e még kérdés (főkérdés vagy extra kérdés `active`). */
function serverQuestionActive(): boolean {
  const id = eventId.value;
  if (!id) return false;
  const live = store.getGame(id).live;
  return (
    String(live.QuestionStatus || '').toLowerCase() === 'active' ||
    String(live.ExtraQuestionStatus || '').toLowerCase() === 'active'
  );
}

/** A szerver szerint a kérdés lezárt (a főkérdés `stopped`, és nincs aktív extra kérdés): a tipp elavult. */
function serverQuestionStopped(): boolean {
  const id = eventId.value;
  if (!id) return false;
  const live = store.getGame(id).live;
  return (
    String(live.QuestionStatus || '').toLowerCase() === 'stopped' &&
    String(live.ExtraQuestionStatus || '').toLowerCase() !== 'active'
  );
}

function dropPendingTip(reason: string, extra: Record<string, unknown> = {}) {
  const pending = pendingTip;
  if (!pending) return;
  pendingTip = null;
  mosaicTrace('display pending tip dropped', {
    reason,
    tipName: pending.name,
    tipTeam: pending.team,
    eqId: pending.eqId,
    stateVersion: pending.stateVersion,
    ageMs: Date.now() - pending.receivedAt,
    ...extra,
  });
}

function stashPendingTip(name: string, team: string, leftMs: number | null, source: string, reason: string) {
  const buzz = source === 'buzz ping' ? store.lastBuzz : null;
  const live = eventId.value ? store.getGame(eventId.value).live : null;
  pendingTip = {
    name,
    team,
    leftMs,
    receivedAt: buzz?.receivedAt || Date.now(),
    eqId: buzz ? (buzz.eqId ?? null) : liveEqIdNow(),
    eqIdFromPing: buzz?.eqIdSource === 'ping',
    stateVersion: buzz ? (buzz.stateVersion ?? null) : (live?.StateVersion ?? null),
    source,
  };
  mosaicTrace('display tip PENDING stored', {
    reason,
    source,
    tipName: name,
    tipTeam: team,
    eqId: pendingTip.eqId,
    eqIdFromPing: pendingTip.eqIdFromPing,
    stateVersion: pendingTip.stateVersion,
    sinceBuzzPingMs: Date.now() - pendingTip.receivedAt,
  });
}

/**
 * A tárolt tipp alkalmazása, ha a kijelző nézete már az élő (nem lezárt) question face-en áll.
 * Elavult tippet nem alkalmaz: lejárat, másik kérdés (ping-es eqId), vagy a szerver szerint lezárt kérdés → eldobás.
 */
function tryApplyPendingTip(trigger: string) {
  const pending = pendingTip;
  if (!pending) return;
  const ageMs = Date.now() - pending.receivedAt;
  if (ageMs > PENDING_TIP_TTL_MS) {
    dropPendingTip('expired', { trigger, ttlMs: PENDING_TIP_TTL_MS });
    return;
  }
  if (pending.eqIdFromPing && pending.eqId != null) {
    const nowEq = liveEqIdNow();
    if (nowEq != null && nowEq !== pending.eqId) {
      dropPendingTip('question changed', { trigger, liveEqId: nowEq });
      return;
    }
  }
  if (serverQuestionStopped()) {
    dropPendingTip('server question stopped', { trigger, ...liveQuestionSnapshot() });
    return;
  }
  const current = command.value;
  if (current?.face !== 'question' || current.clockPhase === 'done') return;
  mosaicTrace('display pending tip applying', { trigger, ageMs, tipName: pending.name, eqId: pending.eqId });
  showServerTip(pending.name, pending.team, pending.leftMs, `pending (${trigger})`, pending);
}

/** A kijelző elakadt egy lezárt / nem question nézeten, miközben a szerver szerint fut a kérdés: friss GET + újrapróba. */
function resyncForPendingTip(reason: string) {
  if (!serverQuestionActive()) return;
  const now = Date.now();
  if (now - lastTipResyncAt < TIP_RESYNC_MIN_GAP_MS) return;
  lastTipResyncAt = now;
  mosaicTrace('display tip resync requested', { reason, ...liveQuestionSnapshot() });
  void resyncDisplay({ liveExtraQuestion: true })
    .catch(() => undefined)
    .finally(() => tryApplyPendingTip('after resync'));
}

function showServerTip(
  name: string,
  team: string,
  leftMs: number | null,
  source: string,
  fromPending: PendingTip | null = null
) {
  const current = command.value;
  const tipName = String(name || '').trim();
  const tipTeam = String(team || '').trim();
  const buzzTrace = store.lastBuzz;
  const traceMeta = {
    source,
    eqId: fromPending?.eqId ?? buzzTrace?.eqId ?? liveEqIdNow(),
    stateVersion: fromPending?.stateVersion ?? buzzTrace?.stateVersion ?? null,
    tipName,
    tipTeam,
    sinceBuzzPingMs: buzzTrace?.receivedAt ? Date.now() - buzzTrace.receivedAt : null,
  };
  const rejectReason = !tipName
    ? 'no tip name'
    : !current
      ? 'no display command'
      : current.face !== 'question'
        ? 'face is not question'
        : current.clockPhase === 'done'
          ? 'clock phase done'
          : '';
  if (rejectReason || !current) {
    mosaicTrace('display tip REJECTED', {
      ...traceMeta,
      reason: rejectReason,
      face: current?.face ?? null,
      clockPhase: current?.clockPhase ?? null,
      commandNonce: current?.nonce ?? null,
      fromPending: Boolean(fromPending),
      ...liveQuestionSnapshot(),
    });
    /* A tipp ne vesszen el: a kijelző nézete még nem az élő question (régi `done` kérdés / más face). */
    if (!fromPending && tipName && !serverQuestionStopped()) {
      stashPendingTip(tipName, tipTeam, leftMs, source, rejectReason);
      resyncForPendingTip(rejectReason);
    }
    return;
  }
  if (pendingTip) {
    /* Ez a tipp (vagy egy frissebb) most megjelenik: a tárolt másolat fölösleges. */
    pendingTip = null;
  }
  if (current.tipName === tipName && current.tipTeam === tipTeam) {
    /* Már látszik (pl. a QM Castja előbb érkezett): a forrás sorrendje a méréshez hasznos. */
    mosaicTrace('display tip already shown', traceMeta);
    return;
  }
  const running = current.clockPhase === 'play' || current.clockPhase === 'read';
  const left =
    leftMs != null && Number.isFinite(leftMs)
      ? Math.max(0, leftMs)
      : current.clockEndsAt > 0
        ? Math.max(0, current.clockEndsAt - Date.now())
        : current.clockLeftMs;
  mosaicTrace('display tip from server (showServerTip)', {
    ...traceMeta,
    running,
    fromPending: Boolean(fromPending),
    pendingAgeMs: fromPending ? Date.now() - fromPending.receivedAt : null,
  });
  command.value = {
    ...current,
    tipName,
    tipTeam,
    ...(running
      ? { clockPhase: 'paused' as const, clockHold: true, clockLeftMs: left, clockEndsAt: 0 }
      : {}),
  };
}

/** GET / Cast után az OpLive-ban tárolt tippelő is megjelenik (pl. újracsatlakozás, elmaradt QM Cast). */
watch(
  () => {
    const id = eventId.value;
    if (!id) return '';
    const live = store.getGame(id).live;
    return `${live.MosaicTipName || ''}|${live.MosaicTipTeam || ''}`;
  },
  (key) => {
    const [name, team] = key.split('|');
    if (!name) return;
    const live = store.getGame(eventId.value).live;
    if (String(live.QuestionStatus || '').toLowerCase() === 'stopped') {
      mosaicTrace('display tip REJECTED', {
        source: 'live state',
        reason: 'server question stopped',
        tipName: name,
        tipTeam: team || '',
        face: command.value?.face ?? null,
        clockPhase: command.value?.clockPhase ?? null,
        ...liveQuestionSnapshot(),
      });
      return;
    }
    showServerTip(name, team || '', live.ClockLeftMs ?? null, 'live state');
  }
);

/** A kijelző nézete változott (resync GET, QM Cast, Start ping): a tárolt tipp most már megjelenhet. */
watch(
  () => [command.value?.face, command.value?.clockPhase, command.value?.nonce] as const,
  () => {
    if (pendingTip) tryApplyPendingTip('display command');
  }
);

/** A kérdés / óra pingek, amelyeket a sorszámozott ping-napló alapján, érkezési sorrendben dolgozunk fel. */
function isClockQuestionAction(action: string) {
  return (
    action === 'Op.StartQuestion' ||
    action === 'Op.NextQuestion' ||
    action === 'Op.ReopenQuestion' ||
    action === 'Op.StartExtraQuestion' ||
    action === 'Op.StartClock' ||
    action === 'Op.PauseQuestion' ||
    action === 'Op.StopQuestion' ||
    action === 'Op.StopExtraQuestion'
  );
}

function bodyFlag(value: unknown): boolean {
  return value === true || value === 1 || value === '1' || String(value ?? '').toLowerCase() === 'true';
}

/**
 * Egy kérdés-indító / óra / szünet / lezáró ping feldolgozása a ping saját törzsével (nem a `lastPing*` mezőkkel),
 * így egy keretben érkező két ping közül (pl. StartQuestion + StartClock) egyik sem vész el.
 */
function handleClockPing(entry: OpPingEntry) {
  const action = entry.action;
  const body = entry.body;
  const current = command.value;
  if (pendingTip && action !== 'Op.StartClock' && action !== 'Op.PauseQuestion') {
    /* Elavult tippet nem tartunk meg: lezárás / új kérdés ürít. Ha a tárolt tipp újabb a pingnél
       (felcserélt érkezési sorrend), megmarad. */
    const pingVersion = entry.stateVersion;
    const newer = pendingTip.stateVersion != null && pingVersion != null && pendingTip.stateVersion > pingVersion;
    if (!newer) dropPendingTip(action, { pingStateVersion: pingVersion });
  }
  if (
    action === 'Op.StartQuestion' ||
    action === 'Op.NextQuestion' ||
    action === 'Op.ReopenQuestion' ||
    action === 'Op.StartExtraQuestion'
  ) {
    /* Idempotens szerver: futó óránál a ping a jelenlegi AnswerStartedAtUtc-t hordozza → nem olvasási fázis. */
    const running = parseOpUtcMs(String(body.AnswerStartedAtUtc ?? body.answerStartedAtUtc ?? '')) != null &&
      !bodyFlag(body.ClockPaused ?? body.clockPaused);
    const next = questionSlide(body, running ? 'play' : 'read');
    if (next?.prompt || next?.mediaUrl) {
      /* A ping minden megjelenítéshez szükséges mezőt hordoz: nincs azonnali GET (a store késleltetett tartaléka marad). */
      apply(next, 'ping', {
        eventQuestionId: opTraceEventQuestionId(body),
        fresh: action === 'Op.ReopenQuestion',
      });
    } else {
      opTrace('display start ping without question fields → resync', {
        eventId: eventId.value,
        action,
        stateVersion: entry.stateVersion,
        bodyKeys: Object.keys(body),
      });
      void resyncDisplay().catch(() => undefined);
    }
    return;
  }
  if (action === 'Op.StartClock') {
    const timeSec = Number(body.TimeSec ?? body.timeSec) || current?.timeSec || 20;
    const liveStarted = eventId.value ? store.getGame(eventId.value).live.AnswerStartedAtUtc : null;
    const endsAt = clockEndsAtLocal(body.AnswerStartedAtUtc ?? body.answerStartedAtUtc ?? liveStarted, timeSec);
    if (current?.face === 'question') {
      if (current.clockPhase === 'play' && !current.clockHold && Math.abs(current.clockEndsAt - endsAt) < 60) {
        /* Ismételt (idempotens) StartClock: ugyanaz a vég → az óra nem indul újra. */
        opTrace('display StartClock no-op (same clockEndsAt)', {
          eventId: eventId.value,
          stateVersion: entry.stateVersion,
          clockEndsAt: endsAt,
        });
        return;
      }
      const nextCommand: OpDisplayCommand = {
        ...current,
        clockPhase: 'play',
        clockHold: false,
        clockTotalMs: timeSec * 1000,
        clockLeftMs: timeSec * 1000,
        clockEndsAt: endsAt,
        timeSec,
      };
      traceDisplayClock('ping StartClock', current, nextCommand, { stateVersion: entry.stateVersion });
      command.value = nextCommand;
    } else {
      const next = questionSlide(body, 'play');
      if (next) apply(next, 'ping', { eventQuestionId: opTraceEventQuestionId(body) });
    }
    return;
  }
  if (action === 'Op.PauseQuestion') {
    if (current?.face !== 'question') return;
    const hold = entry.hold !== false;
    const hasStart = parseOpUtcMs(String(body.AnswerStartedAtUtc ?? body.answerStartedAtUtc ?? '')) != null;
    /* Felolvasás alatti szünet vége: a válaszóra még nem indult (nincs AnswerStartedAtUtc), a QM még olvas, az
       Op.StartClock indítja az órát — a kijelző ne ugorjon közben `play`-be (kettős újraindítás). */
    if (!hold && current.clockPhase === 'read' && !hasStart) {
      opTrace('display resume ping ignored (still reading)', { eventId: eventId.value, stateVersion: entry.stateVersion });
      return;
    }
    const left = Number(body.ClockLeftMs ?? body.LeftMs ?? body.leftMs ?? body.RemainingMs) || current.clockLeftMs;
    /* Folytatásnál a szerver újraszámolt kezdéséből számolunk (szerveridő-kompenzálva); anélkül a maradék időből. */
    const timeSec = Number(body.TimeSec ?? body.timeSec) || current.timeSec || 20;
    const endsAt = hold
      ? 0
      : hasStart
        ? clockEndsAtLocal(body.AnswerStartedAtUtc ?? body.answerStartedAtUtc, timeSec)
        : Date.now() + left;
    const nextCommand: OpDisplayCommand = {
      ...current,
      clockPhase: hold ? 'paused' : 'play',
      clockHold: false,
      clockLeftMs: left,
      clockEndsAt: endsAt,
    };
    traceDisplayClock('ping PauseQuestion', current, nextCommand, { hold, stateVersion: entry.stateVersion });
    command.value = nextCommand;
    return;
  }
  if (action === 'Op.StopQuestion' || action === 'Op.StopExtraQuestion') {
    if (current?.face !== 'question') return;
    const nextCommand: OpDisplayCommand = {
      ...current,
      clockPhase: 'done',
      clockHold: false,
      clockLeftMs: 0,
      clockEndsAt: 0,
      tipName: '',
      tipTeam: '',
    };
    traceDisplayClock('ping StopQuestion', current, nextCommand, { stateVersion: entry.stateVersion });
    command.value = nextCommand;
  }
}

let handledPingSeq = store.pingSeq;

/**
 * Önálló számláló (mint a kvízmesternél): a tipp akkor is megérkezik, ha a buzz után azonnal
 * Op.CastDisplay / Presence ping jön, és a `lastPingAction` már nem Op.MosaicBuzz.
 * A QM Castja késhet vagy elmaradhat: a szerver pingjéből (tippelő) a kivetítő maga is megmutatja.
 */
watch(
  () => store.buzzSeq,
  () => {
    const buzz = store.lastBuzz;
    if (!buzz || buzz.eventId !== eventId.value) return;
    showServerTip(buzz.nickname, buzz.teamName, buzz.leftMs, 'buzz ping');
  }
);

watch(
  () => store.pingSeq,
  () => {
    /* A kérdés / óra pingeket mind, érkezési sorrendben dolgozzuk fel (egy keretben jövő pingek egyike se vész el). */
    const fresh = store.pingsSince(handledPingSeq, eventId.value);
    handledPingSeq = store.pingSeq;
    for (const entry of fresh) {
      if (isClockQuestionAction(entry.action)) handleClockPing(entry);
    }
    const current = command.value;
    if (store.lastPingEventId !== eventId.value) return;
    const action = store.lastPingAction;
    if (isClockQuestionAction(action)) return;
    const body = (store.lastPingCast || {}) as Record<string, unknown>;
    if (pendingTip) {
      if (action === 'Op.MosaicJudge') {
        dropPendingTip('Op.MosaicJudge');
      } else if (action === 'Op.StartExtra') {
        const pingVersion = mosaicTraceStateVersion(body);
        const newer =
          pendingTip.stateVersion != null && pingVersion != null && pendingTip.stateVersion > pingVersion;
        if (!newer) dropPendingTip(action, { pingStateVersion: pingVersion });
      }
    }
    /* Az Op.MosaicBuzz-t a `store.buzzSeq` watch kezeli (megbízhatóan, akkor is, ha utána CastDisplay / Presence jön). */
    if (action === 'Op.MosaicBuzz') return;
    if (action === 'Op.MosaicJudge') {
      /* Tipp feloldva (helyes → vége, helytelen → kiesik): a felirat eltűnik. A QM Castja hozza a további órát. */
      if (current?.face === 'question' && (current.tipName || current.tipTeam)) {
        console.info('[OP mosaic]', {
          step: 'display tip cleared (judge)',
          correct: store.lastPingCorrectFlg,
        });
        command.value = { ...current, tipName: '', tipTeam: '' };
      }
      return;
    }
    if (action === 'Op.ShowInterlude') {
      const next = commandFromCast({ ...body, Face: 'interlude' });
      if (next) apply(next);
      else void resyncDisplay().catch(() => undefined);
      return;
    }
    if (action === 'Op.ShowLobby' || action === 'Op.ShowTopics' || action === 'Op.ShowDraw') {
      const face = action === 'Op.ShowLobby' ? 'lobby' : action === 'Op.ShowTopics' ? 'topics' : 'draw';
      const next = commandFromCast({ ...body, Face: face });
      if (next) apply(next);
      return;
    }
    if (action === 'Op.CastDisplay' || action === 'Op.ShowLeaderboard') {
      applyPingCast();
      return;
    }
    if (!current || current.face !== 'question') return;
    if (store.lastPingAction === 'Op.SubmitAnswer') {
      command.value = {
        ...current,
        answerCount: Math.max(
          current.answerCount ?? 0,
          store.lastPingAnswerCount ?? 0,
          store.getGame(eventId.value).live.AnswerCount || 0
        ),
        rosterCount: Math.max(current.rosterCount ?? 0, store.lastPingRosterCount ?? 0),
      };
      return;
    }
    if (store.lastPingAction === 'Op.React') {
      const glyph = opReactGlyph(store.lastPingGlyph) || store.lastPingGlyph;
      if (!glyph) return;
      command.value = {
        ...current,
        reactGlyph: glyph,
        reactAt: Date.now(),
      };
    }
  }
);

/** GET után a szerveren tárolt Cast; ugyanazt a vetítést nem indítja újra (óra, reveal, sorsolás). */
async function resyncDisplay(opts: { liveExtraQuestion?: boolean } = {}) {
  const id = eventId.value;
  if (!id || detached.value) return;
  try {
    await store.loadGame(id);
  } catch (error) {
    /* Érvénytelenített kijelző-token (leválasztás után): nem próbálkozunk tovább, új PIN kell. */
    const status = readAxiosHttpStatus(error);
    if ((status === 401 || status === 403) && !authStore.isAuthenticated) detach();
    throw error;
  }
  if (detached.value) return;
  const game = store.getGame(id);
  const live = game.live;
  const qid = live.ActiveEventQuestionID;
  const question = qid != null ? game.questions.find((row) => row.id === qid) : undefined;
  /* A szerver `Screen` mezője dönti el, mi van kint. A lezárt kérdés `stopped` állapota nem jelenti azt, hogy a
     kérdés még kivetítve van: állás / lobby / sorsolás alatt a GET-ből nem épülhet vissza a kérdés. */
  const screen = String(live.Screen || '').trim().toLowerCase();
  if (screen === 'interlude') {
    const cast = game.displayCast;
    const next = commandFromCast(cast || { Face: 'interlude' });
    if (next) {
      apply(next, 'resync');
      return;
    }
  }
  const questionOnScreen = screen === 'question' || screen === '';
  /* Mozaik (EG2): a futó kérdés az ExtraQuestion mezőkben van. Az általános ág a főkérdést (ActiveEventQuestionID /
     QuestionStatus) építené vissza, ami az előző, lezárt kérdés `done` állapota lehet. Csak a tipp miatt kért
     resync használja (a szokásos poll útja változatlan), hogy a kijelző az élő Mozaik kérdésre álljon át. */
  const extraQid = live.ActiveExtraQuestionID;
  const extraQuestion = extraQid != null ? game.questions.find((row) => row.id === extraQid) : undefined;
  if (
    opts.liveExtraQuestion &&
    extraQuestion &&
    questionOnScreen &&
    String(live.ExtraGameId || '').toUpperCase() === 'EG2' &&
    String(live.ExtraQuestionStatus || '').toLowerCase() === 'active'
  ) {
    const phase = live.AnswerStartedAtUtc ? (live.ClockPaused ? 'paused' : 'play') : 'read';
    const prevCmd = command.value;
    const next = questionSlide(
      {
        Prompt: 'Tippeljetek!',
        TypeCode: 'mosaic',
        Kind: 'game',
        Title: prevCmd?.face === 'question' ? prevCmd.title : '',
        SortLabel: prevCmd?.face === 'question' ? prevCmd.sortLabel : '',
        ExtraGameId: 'EG2',
        TimeSec: live.TimeSec || extraQuestion.TimeSec,
        AnswerStartedAtUtc: live.AnswerStartedAtUtc,
        ClockLeftMs: live.ClockLeftMs,
        ImageUrl: '',
        MediaUrl: '',
        MosaicOutTeamIds: live.MosaicOutTeamIds || [],
        ...(live.MosaicTipName ? { TipName: live.MosaicTipName, TipTeam: live.MosaicTipTeam || '' } : {}),
      },
      phase
    );
    if (next) {
      next.mediaUrl = '';
      mosaicTrace('display resync to live mosaic question', {
        eqId: extraQid,
        phase,
        previousFace: prevCmd?.face ?? null,
        previousClockPhase: prevCmd?.clockPhase ?? null,
        tipName: live.MosaicTipName || '',
      });
      apply(next, 'resync', { eventQuestionId: extraQid });
      return;
    }
  }
  if (
    question &&
    questionOnScreen &&
    (live.Screen === 'question' || live.QuestionStatus === 'active' || live.QuestionStatus === 'stopped')
  ) {
    const phase = live.QuestionStatus === 'stopped'
      ? 'done'
      : live.AnswerStartedAtUtc
        ? live.ClockPaused
          ? 'paused'
          : 'play'
        : 'read';
    const resolvedImage =
      (await resolveOpQuestionImageUrl(
        id,
        question,
        command.value?.face === 'question' ? command.value.mediaUrl : null
      )) ||
      question.ImageUrl ||
      question.MediaUrl ||
      '';
    const next = questionSlide(
      {
        Prompt: question.Prompt,
        TypeCode: question.TypeCode,
        TimeSec: live.TimeSec || question.TimeSec,
        Answers: question.Answers,
        Matches: question.Matches,
        Categories: question.Categories,
        ImageUrl: resolvedImage,
        MediaUrl: resolvedImage,
        TopicName: question.TopicName,
        AnswerStartedAtUtc: live.AnswerStartedAtUtc,
        ClockLeftMs: live.ClockLeftMs,
        /* Újratöltés / újracsatlakozás közben a szerveren tárolt tippelő ne vesszen el. */
        ...(phase !== 'done' && live.MosaicTipName
          ? { TipName: live.MosaicTipName, TipTeam: live.MosaicTipTeam || '' }
          : {}),
      },
      phase
    );
    if (next) {
      apply(next, 'resync', { eventQuestionId: qid });
      return;
    }
  }
  const cast = game.displayCast;
  if (!cast) return;
  const key = castKey(cast);
  if (key && key === lastCastKey) return;
  const next = commandFromCast(cast);
  const current = command.value;
  if (
    next &&
    current &&
    next.nonce > 0 &&
    next.nonce === current.nonce &&
    next.face === current.face &&
    next.prompt === current.prompt &&
    next.revealStartedAt === current.revealStartedAt
  ) {
    lastCastKey = key;
    if (current.face === 'question') {
      command.value = { ...current, answerCount: Math.max(current.answerCount ?? 0, game.live.AnswerCount || 0) };
    }
    return;
  }
  applyDisplayCast(cast, true);
}

/** A kvízmester leválasztotta a kijelzőt: token törlés, SignalR leállítás, nincs automatikus újracsatlakozás. */
function detach() {
  if (detached.value) return;
  detached.value = true;
  const id = eventId.value;
  if (id) clearDisplayToken(id);
  setSignalRDisplayToken(null);
  disconnectEventLive();
  window.clearTimeout(fullCastTimer);
  stopDraw();
  stopReveal();
  stopStanding();
  command.value = null;
  lastCastKey = '';
  pendingTip = null;
}

watch(
  () => store.detachSeq,
  () => {
    if (store.detachEventId !== eventId.value) return;
    const target = store.detachDisplayId;
    /* DisplayID nélkül az összes kijelzőt leválasztották; egyébként csak a megadottat. */
    if (target == null || target === readStoredDisplayId(eventId.value)) detach();
  }
);

/**
 * Op.EventReset: a szerver alaphelyzetbe állította az eseményt és érvénytelenítette a kijelző tokeneket.
 * PIN-es kivetítő: a leválasztott (újra PIN) nézetre vált, a helyi cast törlődik. Bejelentkezett (staff) kivetítő
 * nem használ tokent, ezért ott csak a helyi cast-állapot törlődik és friss betöltés jön.
 */
watch(
  () => store.resetSeq,
  () => {
    if (store.resetEventId !== eventId.value) return;
    if (!authStore.isAuthenticated) {
      detach();
      return;
    }
    window.clearTimeout(fullCastTimer);
    stopDraw();
    stopReveal();
    stopStanding();
    command.value = null;
    lastCastKey = '';
    pendingTip = null;
    void resyncDisplay().catch(() => undefined);
  }
);

async function reconnectWithPin() {
  const id = eventId.value;
  const pin = pinInput.value.replace(/\D/g, '');
  if (!id || pin.length !== 4 || pinBusy.value) return;
  pinBusy.value = true;
  pinError.value = '';
  try {
    await router.replace({ name: 'olimpub-display', params: { id }, query: { ...route.query, pin } });
    detached.value = false;
    const ok = await connectDisplayLive();
    if (!ok) {
      detached.value = true;
      pinError.value = connectError.value || 'Érvénytelen vagy lejárt PIN.';
      return;
    }
    pinInput.value = '';
    await resyncDisplay().catch(() => undefined);
  } finally {
    pinBusy.value = false;
  }
}

/** TV = `display` csatorna. Staff JWT-vel, vagy PIN-nel / tárolt kivetítő tokennel (Module 'op'). */
async function connectDisplayLive(): Promise<boolean> {
  const id = eventId.value;
  if (!id) return false;
  connectError.value = '';
  const pin = String(route.query.pin || '').replace(/\D/g, '');
  let token = '';
  try {
    if (pin.length === 4) {
      token = (await openPtaDisplaySession({ eventId: id, pin, module: 'op' })).token;
      const query = { ...route.query };
      delete query.pin;
      await router.replace({ name: 'olimpub-display', params: { id }, query });
    } else if (!authStore.isAuthenticated) {
      token = readStoredDisplayToken(id);
    }
    if (!token && !authStore.isAuthenticated) return false;
    setSignalRDisplayToken(token || null);
    await connectToEventLive({
      eventId: id,
      eventUserId: null,
      roleName: 'organizer',
      displayOnly: true,
      displayToken: token || null,
    });
    return true;
  } catch (err) {
    console.error('Olimpub kivetítő: SignalR csatlakozás sikertelen:', err);
    connectError.value = err instanceof Error && err.message ? err.message : '';
    /* Tárolt, de érvénytelenített token (leválasztás után): nincs újrapróbálkozás. */
    const status = readAxiosHttpStatus(err);
    if (pin.length !== 4 && (status === 401 || status === 403) && !authStore.isAuthenticated) detach();
    return false;
  }
}

useOpLiveResync(eventId, resyncDisplay);

let displayMediaToken = 0;

/** A mentett Cast gyakran üres MediaUrl-t hordoz, miközben a kérdés sorában megvan az ImageKey — manifestből pótoljuk. */
watch(
  () => {
    const id = eventId.value;
    const cmd = command.value;
    if (!id || cmd?.face !== 'question') return '';
    const game = store.getGame(id);
    const qid = game.live.ActiveEventQuestionID;
    const q = qid != null ? game.questions.find((row) => row.id === qid) : undefined;
    return [id, qid, q?.ImageKey, q?.ImageUrl, cmd.mediaUrl, cmd.prompt, cmd.nonce].join('|');
  },
  async () => {
    const token = ++displayMediaToken;
    const id = eventId.value;
    const cmd = command.value;
    if (!id || cmd?.face !== 'question') return;
    const game = store.getGame(id);
    const qid = game.live.ActiveEventQuestionID;
    const q = qid != null ? game.questions.find((row) => row.id === qid) : undefined;
    const next = await resolveOpQuestionImageUrl(id, q, cmd.mediaUrl || null);
    if (token !== displayMediaToken || command.value?.face !== 'question') return;
    if (next && command.value.mediaUrl !== next) {
      command.value = { ...command.value, mediaUrl: next };
    }
  },
  { immediate: true }
);

onMounted(() => {
  void (async () => {
    if (eventId.value) void fetchOpMediaManifest(eventId.value).catch(() => undefined);
    await connectDisplayLive();
    if (eventLiveJoinedId.value !== eventId.value) await resyncDisplay().catch(() => undefined);
  })();
});

onUnmounted(() => {
  window.clearTimeout(fullCastTimer);
  stopDraw();
  stopReveal();
  stopStanding();
  if (!isEventLiveJoinRoute(router.currentRoute.value.name)) {
    disconnectEventLive();
    setSignalRDisplayToken(null);
  }
});
</script>

<style scoped>
.op-wall {
  min-height: 100vh;
  padding: 0;
  background: #120814;
  color: #fff8f2;
}

.op-wall__pin {
  display: flex;
  justify-content: center;
  gap: 12px;
  margin-top: 28px;
}

.op-wall__pin input {
  width: 9rem;
  min-height: 56px;
  padding: 0 16px;
  border: 2px solid rgba(255, 248, 242, 0.25);
  border-radius: 14px;
  background: rgba(255, 255, 255, 0.08);
  color: var(--op-cream);
  font-size: 1.6rem;
  font-weight: 800;
  letter-spacing: 0.4em;
  text-align: center;
}

.op-wall__pin button {
  min-height: 56px;
  padding: 0 22px;
  border: 0;
  border-radius: 14px;
  background: var(--op-gold);
  color: #1a1408;
  font-size: 1.1rem;
  font-weight: 800;
  cursor: pointer;
}

.op-wall__pin button:disabled {
  opacity: 0.5;
  cursor: default;
}

.op-wall__idle {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 100vh;
  overflow: hidden;
}

.op-wall__sheet {
  box-sizing: border-box;
  min-height: 100vh;
  padding: 48px 40px;
  background:
    radial-gradient(circle at 0% 0%, rgba(255, 77, 109, 0.45), transparent 36%),
    radial-gradient(circle at 100% 8%, rgba(56, 189, 248, 0.35), transparent 32%),
    #1a0b24;
}

.op-wall__sheet.is-game {
  background:
    radial-gradient(circle at 0% 0%, rgba(34, 211, 238, 0.45), transparent 36%),
    radial-gradient(circle at 100% 8%, rgba(99, 102, 241, 0.4), transparent 32%),
    #06141c;
}

.op-wall__sample {
  margin: 0 0 8px;
  font-size: 13px;
  font-weight: 800;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: #94a3b8;
}

.op-wall__kicker {
  margin: 0 0 24px;
  font-size: 18px;
  font-weight: 800;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: #f5b942;
}

.op-wall__lottery {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 22px;
}

.op-wall__reel {
  display: flex;
  align-items: center;
  justify-content: center;
  width: min(920px, 100%);
  min-height: 28vh;
  padding: 28px;
  border-radius: 36px;
  border: 4px solid rgba(245, 185, 66, 0.75);
  background: rgba(0, 0, 0, 0.32);
  box-shadow: 0 0 0 12px rgba(245, 185, 66, 0.12), 0 22px 0 rgba(0, 0, 0, 0.28);
}

.op-wall__reel strong {
  font-size: clamp(48px, 8vw, 112px);
  line-height: 0.95;
  font-weight: 900;
  text-align: center;
}

.op-wall__lottery.is-spin .op-wall__reel strong {
  animation: op-flick 0.12s linear infinite;
}

.op-wall__lottery.is-landed .op-wall__reel {
  animation: op-land 0.45s both;
}

.op-wall__landed {
  margin: 0;
  padding: 8px 18px;
  border-radius: 999px;
  background: #f5b942;
  color: #2a1c04;
  font-size: 18px;
  font-weight: 900;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}

.op-wall__chips {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 10px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.op-wall__chips li {
  max-width: min(100%, 280px);
  padding: 10px 16px;
  border-radius: 999px;
  background: rgba(255, 248, 242, 0.08);
  font-size: 18px;
  font-weight: 800;
  text-align: center;
  overflow-wrap: break-word;
  line-height: 1.2;
}

.op-wall__chips li.is-on {
  background: #fff8f2;
  color: #1a0b24;
}

.op-wall__tiles {
  margin: 0;
  padding: 0;
  list-style: none;
  display: grid;
  grid-template-columns: repeat(var(--cols, 2), minmax(0, 1fr));
  gap: 18px;
  align-content: start;
}

.op-wall__tiles li {
  display: flex;
  align-items: flex-start;
  gap: 16px;
  min-width: 0;
  min-height: 128px;
  padding: 18px 20px;
  border-radius: 28px;
  border: 3px solid rgba(255, 248, 242, 0.16);
  background: rgba(255, 248, 242, 0.08);
  box-shadow: 0 14px 0 rgba(0, 0, 0, 0.28);
  font-weight: 900;
  animation: op-pop 0.55s both;
  animation-delay: calc(var(--i) * 70ms);
}

.op-wall__tiles span {
  min-width: 0;
  flex: 1;
  overflow-wrap: break-word;
  word-break: break-word;
  line-height: 1.15;
  font-size: clamp(22px, 2.1vw, 34px);
}

.op-wall__tiles b {
  display: grid;
  place-items: center;
  width: 56px;
  height: 56px;
  flex: 0 0 56px;
  border-radius: 16px;
  background: #ff4d6d;
  color: #2a0610;
  font-size: 24px;
}

.op-wall__sheet.is-game .op-wall__tiles b {
  background: #22d3ee;
  color: #042433;
}

.op-wall__tiles li.is-empty {
  color: #94a3b8;
  font-size: 28px;
  box-shadow: none;
  animation: none;
}

@keyframes op-pop {
  from {
    opacity: 0;
    transform: translateY(24px) scale(0.92);
  }
  to {
    opacity: 1;
    transform: none;
  }
}

@keyframes op-flick {
  50% {
    opacity: 0.35;
    transform: translateY(-6px);
  }
}

@keyframes op-land {
  from {
    transform: scale(0.86);
  }
  to {
    transform: scale(1);
  }
}

.op-wall__podium {
  position: relative;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  gap: 16px;
  min-height: 68vh;
  margin-top: 12px;
  overflow: hidden;
}

.op-wall__finale {
  position: relative;
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  gap: 14px;
  min-height: 78vh;
  overflow: hidden;
}

.op-wall__finale.is-hero {
  justify-content: center;
  align-items: center;
}

.op-wall__hero {
  width: min(100%, 52rem);
  padding: clamp(28px, 5vh, 56px) clamp(24px, 4vw, 56px);
  border-radius: 28px;
  border: 1px solid rgba(245, 185, 66, 0.28);
  background: rgba(255, 248, 242, 0.08);
  text-align: center;
}

.op-wall__hero-kicker {
  margin: 0 0 12px;
  font-size: clamp(18px, 2.4vw, 28px);
  font-weight: 800;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: #f5b942;
}

.op-wall__hero h2 {
  margin: 0;
  font-size: clamp(48px, 8vw, 96px);
  font-weight: 900;
  line-height: 0.95;
}

.op-wall__hero-team {
  margin: 8px 0 0;
  font-size: clamp(18px, 2.4vw, 28px);
  font-weight: 700;
  color: #7dd3fc;
}

.op-wall__hero strong {
  display: block;
  margin-top: 18px;
  font-size: clamp(36px, 5vw, 64px);
  font-weight: 900;
  color: #f5b942;
}

.op-hero-enter-active {
  transition: opacity 0.45s ease, transform 0.55s cubic-bezier(0.16, 1, 0.3, 1);
}

.op-hero-leave-active {
  transition: opacity 0.28s ease, transform 0.28s ease;
}

.op-hero-enter-from {
  opacity: 0;
  transform: scale(0.88) translateY(28px);
}

.op-hero-leave-to {
  opacity: 0;
  transform: scale(1.04) translateY(-16px);
}

.op-wall__podium.is-with-tail {
  min-height: 42vh;
  margin-top: 0;
}

.op-wall__crawl,
.op-wall__tail {
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.op-wall__crawl {
  justify-content: flex-start;
  min-height: 0;
  max-height: calc(100vh - 140px);
  margin-top: 0;
  overflow: auto;
}

.op-wall__crawl li,
.op-wall__tail li {
  display: flex;
  align-items: center;
  gap: 16px;
  min-height: 72px;
  padding: 0 22px;
  border-radius: 20px;
  background: rgba(255, 248, 242, 0.1);
  font-size: clamp(22px, 3vw, 40px);
  font-weight: 900;
}

.op-wall__tail li {
  min-height: 58px;
  font-size: clamp(18px, 2.2vw, 30px);
}

.op-wall__crawl b,
.op-wall__tail b {
  width: 48px;
  color: #f5b942;
}

.op-wall__crawl li.is-gold b {
  color: #f5b942;
}

.op-wall__crawl li.is-silver b {
  color: #e2e8f0;
}

.op-wall__crawl li.is-bronze b {
  color: #fb923c;
}

.op-wall__crawl span,
.op-wall__tail span {
  flex: 1;
  display: flex;
  flex-direction: column;
}

.op-wall__crawl small,
.op-wall__tail small {
  font-size: 16px;
  font-weight: 700;
  color: #7dd3fc;
}

.op-rise-enter-from {
  opacity: 0;
  transform: translateY(120%);
}

.op-rise-enter-active,
.op-rise-move,
.op-rank-move {
  transition: transform 0.7s cubic-bezier(0.2, 0.8, 0.2, 1), opacity 0.35s ease;
}

.op-wall__crawl li.is-up {
  background: rgba(74, 222, 128, 0.16);
}

.op-wall__crawl li.is-down {
  background: rgba(251, 113, 133, 0.16);
}

.op-wall__crawl .op-wall__delta {
  min-width: 5ch;
  margin-left: 8px;
  font-size: clamp(22px, 2.8vw, 36px);
}

.op-wall__podium.is-with-tail .op-wall__stand.is-1 {
  min-height: 38vh;
}

.op-wall__podium.is-with-tail .op-wall__stand.is-2 {
  min-height: 28vh;
}

.op-wall__podium.is-with-tail .op-wall__stand.is-3 {
  min-height: 20vh;
}

.op-wall__cue {
  position: absolute;
  left: 0;
  right: 0;
  top: 12%;
  margin: 0;
  text-align: center;
  font-size: clamp(28px, 4vw, 56px);
  font-weight: 900;
}

.op-wall__stand {
  width: min(280px, 30vw);
  transform: translateY(120%);
  opacity: 0;
  transition: transform 0.7s cubic-bezier(0.2, 0.8, 0.2, 1), opacity 0.35s ease;
}

.op-wall__stand.is-in {
  transform: none;
  opacity: 1;
}

.op-wall__stand.is-1 {
  min-height: 56vh;
}

.op-wall__stand.is-2 {
  min-height: 42vh;
}

.op-wall__stand.is-3 {
  min-height: 30vh;
}

.op-wall__card {
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  height: 100%;
  min-height: inherit;
  padding: 22px 18px 16px;
  border-radius: 28px 28px 12px 12px;
  background: rgba(255, 248, 242, 0.1);
  box-shadow: 0 18px 0 rgba(0, 0, 0, 0.28);
}

.op-wall__stand.is-1 .op-wall__card {
  background: linear-gradient(180deg, rgba(245, 185, 66, 0.95), rgba(180, 110, 20, 0.9));
  color: #2a1c04;
}

.op-wall__stand.is-2 .op-wall__card {
  background: linear-gradient(180deg, rgba(226, 232, 240, 0.95), rgba(148, 163, 184, 0.9));
  color: #1e293b;
}

.op-wall__stand.is-3 .op-wall__card {
  background: linear-gradient(180deg, rgba(251, 146, 60, 0.95), rgba(180, 83, 9, 0.9));
  color: #2a1204;
}

.op-wall__card b {
  font-size: clamp(42px, 6vw, 84px);
  line-height: 0.9;
  font-weight: 900;
}

.op-wall__card span {
  display: flex;
  flex-direction: column;
  margin-top: 8px;
  font-size: clamp(22px, 3vw, 40px);
  font-weight: 900;
}

.op-wall__card small {
  font-size: 16px;
  font-weight: 700;
}

.op-wall__card strong {
  margin-top: auto;
  font-size: clamp(28px, 4vw, 48px);
  font-weight: 900;
}

.op-wall__scores {
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.op-wall__scores li {
  display: flex;
  align-items: center;
  gap: 16px;
  min-height: 84px;
  padding: 0 28px;
  border-radius: 22px;
  background: rgba(255, 248, 242, 0.08);
  font-size: clamp(28px, 4vw, 48px);
  font-weight: 900;
}

.op-wall__scores li.is-empty {
  color: #94a3b8;
  font-size: 28px;
}

.op-wall__scores b {
  width: 48px;
  color: #f5b942;
}

.op-wall__scores span {
  flex: 1;
  display: flex;
  flex-direction: column;
}

.op-wall__scores small {
  font-size: 16px;
  font-weight: 700;
  color: #7dd3fc;
}

.op-wall__scores strong {
  font-size: clamp(28px, 4vw, 48px);
}

.op-wall__delta {
  min-width: 4ch;
  font-size: clamp(18px, 2.2vw, 28px);
  font-style: normal;
  font-weight: 800;
  color: #94a3b8;
}

.op-wall__delta.is-up {
  color: #4ade80;
}

.op-wall__delta.is-down {
  color: #fb7185;
}
</style>
