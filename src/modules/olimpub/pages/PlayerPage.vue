<template>
  <q-page class="op-scope op-player-page">
    <header v-if="!resetRejoin && !rejoinNeeded" class="op-player-top">
      <RoleSwitchChip
        v-if="hasMultipleRoles"
        class="op-player-top__role"
        :event-id="eventId"
        :current="enteredRole"
        :roles="enterableRoles"
      />
      <div
        v-if="connState === 'live'"
        class="op-player-top__row"
        role="status"
        aria-live="polite"
      >
        <div class="op-player-top__conn">
          <button
            type="button"
            class="op-live-conn__chip op-live-conn__chip--tap"
            :aria-expanded="connActionsOpen"
            aria-controls="op-conn-actions"
            @click="connActionsOpen = !connActionsOpen"
          >
            <i class="op-live-conn__dot" aria-hidden="true" />
            <span class="op-live-conn__label">{{ connLabel }}</span>
          </button>
          <button
            v-if="connActionsOpen"
            id="op-conn-actions"
            type="button"
            class="op-live-conn__action"
            :disabled="connBusy"
            @click="reconnectLive"
          >
            {{ connBusy ? 'Kapcsolódás…' : 'Csatlakozás újra' }}
          </button>
        </div>
        <OpMascotStatusChip
          v-if="mascotChipHasTeam"
          compact
          tap-reveal-actions
          :status="mascotPack.status.value"
          :done="mascotLoadDone"
          :total="mascotLoadTotal"
          :ratio="mascotLoadRatio"
          :has-team="mascotChipHasTeam"
          :last-playback="mascotChipPlayback"
          @download="forceMascotDownload"
        />
      </div>
      <div
        v-else-if="showConnCta"
        class="op-live-conn"
        :class="`is-${connState}`"
        role="status"
        aria-live="polite"
      >
        <button
          type="button"
          class="op-live-conn__cta"
          :disabled="connBusy"
          @click="reconnectLive"
        >
          <span class="op-live-conn__row">
            <i class="op-live-conn__dot" aria-hidden="true" />
            <span class="op-live-conn__label">{{ connLabel }}</span>
          </span>
          <span v-if="connState === 'offline'" class="op-live-conn__hint">
            Nem érkeznek élő frissítések. Érintsd meg az újracsatlakozáshoz.
          </span>
          <span v-else-if="connState === 'reconnecting'" class="op-live-conn__hint">
            Kapcsolódás folyamatban — újra is próbálhatod.
          </span>
          <span class="op-live-conn__btn">{{ connBusy ? 'Kapcsolódás…' : 'Csatlakozás újra' }}</span>
        </button>
      </div>
    </header>

    <OpPlayerMosaic
      v-if="!resetRejoin && showQuestionStage && mosaicLive && !resultLock"
      :topic="mosaicTopic"
      :sort-label="mosaicSort"
      :paused="mosaicHold"
      :mine="mosaicMine"
      :can-tip="mosaicCanTip"
      :busy="mosaicBusy"
      @tip="onBuzz"
    />
    <div v-else-if="!resetRejoin && showQuestionStage && stageQuestion">
      <OpPlayerStage
        :key="`${focusedQuestion?.id || 0}`"
        :question="stageQuestion"
        :media-url="playerImage"
        :remaining-ratio="resultLock ? 1 : remainingRatio"
        :remaining-sec="resultLock ? null : remainingSec"
        :skip-intro="skipQuizRead"
        :hold-read="quizReading && !resultLock"
        :submit-failed="submitFailed"
        :intro-ms="QUIZ_READ_MS"
        :paused="Boolean(resultLock) || answerPaused"
        :face="manualStage ? 'game' : 'quiz'"
        :listen-only="manualStage"
        :accepting="!resultLock && !quizReading && !answerPaused"
        :post-verdict="postVerdictForStage"
        :post-verdict-anim="resultLock?.animPick ?? 0"
        :already-sent="resultLock?.verdict === 'pending'"
        :mascot-video-src="resultMascotVideo"
        :mascot-poster="breakMascotPoster"
        :mascot-video-enabled="resultMascotEnabled"
        :next-info="resultNextInfo"
        :question-no="stageQuestionCounter.no"
        :question-total="stageQuestionCounter.total"
        :mascot-chip-status="mascotPack.status.value"
        :mascot-chip-done="mascotLoadDone"
        :mascot-chip-total="mascotLoadTotal"
        :mascot-chip-ratio="mascotLoadRatio"
        :mascot-chip-has-team="mascotChipHasTeam"
        :mascot-chip-playback="mascotChipPlayback"
        hide-pack-chip
        phase="play"
        @ready="onStageReady"
        @submitted="onSubmitted"
        @reacted="onReacted"
        @mascot-playback="onMascotPlayback"
        @mascot-chip-download="forceMascotDownload"
      />
    </div>

    <div v-else>
      <div class="op-glow" :class="{ 'is-stage': showWaitingRoom || showBreak }" aria-hidden="true" />
      <div class="op-inner" :class="{ 'is-wait': showWaitingRoom || showBreak }">
        <section v-if="!showWaitingRoom && !showBreak" class="manage-panel">
          <div class="manage-panel__brand">
            <img :src="brand.wordmark" alt="Olimpub" />
          </div>
          <h1 class="manage-panel__title">{{ eventName }}</h1>
        </section>

        <section
          v-if="rejoinNeeded"
          class="op-player-denied"
          :class="{ 'is-reset': resetRejoin }"
          role="alert"
        >
          <template v-if="resetRejoin">
            <q-icon name="sym_r_restart_alt" size="36px" />
            <p class="op-player-denied__title">Az esemény újraindult</p>
            <p class="op-player-denied__text">
              A játékosok kikerültek az eseményről. Csatlakozz újra.
            </p>
            <button type="button" class="op-player-denied__btn" @click="rejoin">Csatlakozás újra</button>
          </template>
          <template v-else>
            <q-icon name="sym_r_lock" size="32px" />
            <p class="op-player-denied__title">Nem érjük el az estét</p>
            <p class="op-player-denied__text">
              A belépésed lejárt, vagy ehhez az eseményhez nincs jogod ezzel a fiókkal. Csatlakozz újra.
            </p>
            <button type="button" class="op-player-denied__btn" @click="rejoin">Újracsatlakozás</button>
          </template>
        </section>
        <OpPlayerBreak
          v-else-if="showBreak"
          :type-label="breakInfo?.typeLabel || ''"
          :remaining="breakInfo?.remaining ?? 0"
          :position="breakInfo?.position ?? null"
          :total="breakInfo?.total ?? null"
          :topic="breakInfo?.topic || ''"
          :video-src="breakMascotVideo"
          :poster="breakMascotPoster"
          :video-enabled="breakMascotVideoEnabled"
        />
        <OpPlayerWaitingRoom
          v-else-if="showWaitingRoom && myTeam"
          :event-name="eventName"
          :team-name="myTeam.Name || ''"
          :image-url="waitingImage"
          :member-count="waitingMemberCount"
          :mates="teammates"
          :leaving="leaving"
          :error="joinError"
          @change-team="onLeaveTeam"
        />
        <OpPlayerLobby
          v-else
          :phase="playPhase"
          :nickname="nickname"
          :teams="lobbyTeams"
          :kabalas="store.kabalas"
          :max-team-size="maxTeamSize"
          :my-team-id="myTeamId"
          :joining="joining"
          :mascot-loading="mascotLoadVisible"
          :error="joinError"
          @join="onJoinTeam"
        />
      </div>
    </div>
  </q-page>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { OLIMPUB_BRAND } from 'src/assets/brand/olimpub';
import RoleSwitchChip from 'src/components/event/RoleSwitchChip.vue';
import {
  joinOpTeam,
  resolveOpMascotsConfig,
  leaveOpTeam,
  mosaicBuzzOp,
  reactOp,
  submitOpAnswer,
} from '../opApi';
import { applyFetchedOpCurrent, fetchOpCurrent, readOpDeviceSession } from '../opDevice';
import {
  kabalaImageOf,
  opQuestionImageUrl,
  opQuestionTopic,
  buildOpAnswerItems,
  parseOpUtcMs,
  previewModelFromQuestion,
  teamsFromKabalaIds,
  type OpEventQuestion,
} from '../opData';
import { readOpNextCue } from '../opDisplayChannel';
import {
  isNoOptionsType,
  normalizeOpTypeCode,
  normalizeRoundTypeCode,
  stageMarkForRound,
  opDefaultTimeSec,
  opTypeLabel,
} from '../constants';
import { resolveOpMediaUrl } from '../opMediaCache';
import { useOpLiveResync } from '../useOpLiveResync';
import { useOpWakeLock } from '../useOpWakeLock';
import { mosaicTrace, mosaicTraceEqId, mosaicTraceStateVersion } from '../opMosaicTrace';
import { opTrace } from '../opTrace';
import { useOpMascotPack, type OpMascotPackStatusExtended } from '../useOpMascotPack';
import type { OpMascotPlaybackOutcome } from '../components/OpMascotVideo.vue';
import { verdictFromRatio } from '../opLocalGrade';
import {
  connectToEventLive,
  eventLiveJoinedId,
  eventLiveJoinDenied,
  eventLiveState,
  signalRService,
} from 'src/services/signalrService';
import { resolveEventLiveJoin } from 'src/utils/eventEnter';
import OpPlayerBreak from '../components/OpPlayerBreak.vue';
import OpPlayerLobby from '../components/OpPlayerLobby.vue';
import OpPlayerWaitingRoom from '../components/OpPlayerWaitingRoom.vue';
import OpPlayerMosaic from '../components/OpPlayerMosaic.vue';
import OpPlayerStage from '../components/OpPlayerStage.vue';
import OpMascotStatusChip from '../components/OpMascotStatusChip.vue';
import { useAuthStore } from 'src/stores/auth';
import { useEventStore, type EnterableEventRole } from 'src/stores/event';
import { useMasterDataStore } from 'src/stores/masterData';
import { useOlimpubStore } from 'src/stores/olimpub';
import { nullableNumericId, readAxiosErrorMessage } from 'src/utils/apiPayload';
import { eventPlayPhase, type EventPlayPhase } from 'src/utils/eventFlow';
import { eventJoinPath, fetchEventJoinPreview, pickEventUid } from 'src/utils/eventJoin';
import { eventDatasheetKind } from 'src/utils/eventRoleNav';
import '../theme.css';

const brand = OLIMPUB_BRAND;
const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const eventStore = useEventStore();
const masterDataStore = useMasterDataStore();
const store = useOlimpubStore();
const mascotPack = useOpMascotPack();
const mascotPackTeamKey = ref('');
const lastMascotPlayback = ref<{
  reaction: string;
  outcome: OpMascotPlaybackOutcome;
  reason?: string;
  at: number;
} | null>(null);

function mascotPackIsPlayable(status: OpMascotPackStatusExtended) {
  return status === 'ready' || status === 'partial';
}

const mascotChipPlayback = computed(() => {
  const row = lastMascotPlayback.value;
  if (!row) return null;
  return { outcome: row.outcome, reason: row.reason };
});

function onMascotPlayback(payload: {
  reaction: string;
  outcome: OpMascotPlaybackOutcome;
  reason?: string;
}) {
  const entry = { ...payload, at: Date.now() };
  lastMascotPlayback.value = entry;
  console.info('[OP mascot]', {
    reaction: entry.reaction,
    outcome: entry.outcome,
    reason: entry.reason,
    packStatus: mascotPack.status.value,
    readiness: mascotPack.readiness.value,
  });
}

const eventId = computed(() => String(route.params.id));
const numericEventId = computed(() => nullableNumericId(eventId.value));
const nowMs = ref(Date.now());
const clockAt = ref<number | null>(null);
const submitFailed = ref(0);
const joining = ref(false);
const leaving = ref(false);
const joinError = ref('');
const remoteStatusName = ref('');
/** `GET /op/event` 401 / 403: a szerver nem enged be ebbe az eseménybe. */
const accessDenied = ref<number | null>(null);
const accessBlocked = computed(() => accessDenied.value != null || eventLiveJoinDenied.value != null);
/**
 * Op.EventReset után az érintett (játékos) résztvevő EventUser sora megszűnt: a telefon „Csatlakozz újra” állapotba
 * kerül. Magától NEM csatlakozik újra, különben a Reset célja (a régi userek eltávolítása) elveszne.
 */
const resetRejoin = ref(false);
const rejoinNeeded = computed(() => resetRejoin.value || accessBlocked.value);
const localTeamId = ref<number | null>(null);
let tick: number | null = null;

const game = computed(() => store.getGame(eventId.value));
const settings = computed(
  () => store.getSettingsForEvent(eventId.value) || eventStore.getOpSettingsForEvent(eventId.value)
);
const maxTeamSize = computed(() => settings.value?.MaxTeamSize ?? null);

const dbEvent = computed(() => {
  const targetId = eventId.value;
  return (
    eventStore.events?.find((e: any) => String(e.id) === targetId) ||
    eventStore.myEvents?.find((e: any) => String(e.id) === targetId) ||
    null
  );
});

const eventName = computed(() => {
  const e = dbEvent.value;
  if (e) return String(e.Title || e.EventName || e.Name || 'Olimpub');
  const session = readOpDeviceSession();
  if (session && String(session.eventId) === eventId.value && session.eventTitle) {
    return session.eventTitle;
  }
  return 'Olimpub';
});

const enterableRoles = computed(() => {
  const e = dbEvent.value;
  if (!e) return [];
  return eventStore.getEnterableRolesForEvent(e.id, e.EventTypeID ?? e.eventTypeId);
});

const hasMultipleRoles = computed(() => enterableRoles.value.length > 1);

const enteredRole = computed((): EnterableEventRole | null => {
  const roles = enterableRoles.value;
  const qUser = route.query.eventUserId;
  if (qUser != null && qUser !== '') {
    const byUser = roles.find((r) => String(r.eventUserId) === String(qUser));
    if (byUser) return byUser;
  }
  const qRole = route.query.eventRoleId;
  if (qRole != null && qRole !== '') {
    const byRole = roles.find((r) => String(r.eventRoleId) === String(qRole));
    if (byRole) return byRole;
  }
  return (
    roles.find((r) => eventDatasheetKind(r, eventId.value) === 'player') ||
    roles.find((r) => !r.isOrganizer) ||
    roles[0] ||
    null
  );
});

const eventUserId = computed(() => {
  const fromQuery = nullableNumericId(route.query.eventUserId);
  if (fromQuery != null) return fromQuery;
  const fromRole = nullableNumericId(enteredRole.value?.eventUserId);
  if (fromRole != null) return fromRole;
  const fromAuth = nullableNumericId(
    (auth.user as Record<string, unknown> | null)?.EventUserID ??
      (auth.user as Record<string, unknown> | null)?.EventUserId
  );
  if (fromAuth != null) return fromAuth;
  const session = readOpDeviceSession();
  if (session && String(session.eventId) === eventId.value) return session.eventUserId;
  return null;
});

const nickname = computed(() => {
  const session = readOpDeviceSession();
  if (session && String(session.eventId) === eventId.value && session.nickname) {
    return session.nickname;
  }
  return String(auth.currentUserDisplayName || '').trim();
});

const statusLabel = computed(() => {
  if (remoteStatusName.value) return remoteStatusName.value;
  const e = dbEvent.value;
  const fromEvent = String(
    e?.EventStatusName ?? e?.StatusName ?? e?.SName ?? e?.EventStatus ?? e?.statusName ?? ''
  ).trim();
  if (fromEvent) return fromEvent;
  const statusId = e
    ? nullableNumericId(e.EventStatusID ?? e.eventStatusID ?? e.StatusID ?? e.StatusId)
    : null;
  const fromMaster = masterDataStore.getEventStatusNameById(statusId, '');
  if (fromMaster) return fromMaster;
  const session = readOpDeviceSession();
  if (session && String(session.eventId) === eventId.value && session.statusName) {
    return session.statusName;
  }
  return '';
});

const playPhase = computed((): EventPlayPhase => eventPlayPhase(statusLabel.value));

const lobbyTeams = computed(() =>
  teamsFromKabalaIds(
    numericEventId.value,
    settings.value?.KabalaIds || [],
    store.kabalas,
    game.value.teams
  )
);

const teamKey = computed(() => {
  const userId = eventUserId.value;
  if (userId == null) return '';
  return `op_my_team_${eventId.value}_${userId}`;
});

const myTeamId = computed(() => {
  const userId = eventUserId.value;
  const fromMembers =
    userId != null
      ? game.value.teamMembers.find((row) => row.EventUserID === userId)?.TeamID
      : game.value.teamMembers[0]?.TeamID;
  return fromMembers ?? localTeamId.value;
});

const myTeam = computed(
  () => lobbyTeams.value.find((row) => row.id === myTeamId.value) || null
);

const nextBreak = computed(() => {
  const live = game.value.live;
  const roundId = live.ActiveRoundID;
  if (roundId == null && live.FocusedEventQuestionID == null && live.ActiveEventQuestionID == null) {
    return null;
  }
  const round =
    (roundId != null ? game.value.rounds.find((row) => row.id === roundId) : undefined) ||
    game.value.rounds.find((row) =>
      game.value.questions.some(
        (q) =>
          q.RoundID === row.id &&
          (q.id === live.FocusedEventQuestionID || q.id === live.ActiveEventQuestionID)
      )
    );
  if (round && String(round.StatusCode || '').toLowerCase() === 'closed') return null;
  const qs = game.value.questions
    .filter((row) => (round ? row.RoundID === round.id : !row.ExtraGameId) && !row.ExtraGameId)
    .sort((a, b) => a.SortIndex - b.SortIndex || a.id - b.id);
  const qStatus = String(live.QuestionStatus || '').toLowerCase();
  const currentId = live.ActiveEventQuestionID ?? live.FocusedEventQuestionID;
  /* A kvízmester kérdést is kihagyhat (léptetés előre): a nála korábbi sorszámú, de le nem játszott kérdés
     nem „következő" a játékosnak, és nem számít a hátralévők közé. */
  const currentSort = currentId != null ? qs.find((row) => row.id === currentId)?.SortIndex ?? null : null;
  const remaining = qs.filter((row) => {
    const st = String(row.StatusCode || '').toLowerCase();
    if (st === 'stopped' || st === 'closed') return false;
    if (qStatus === 'stopped' && currentId != null && row.id === currentId) return false;
    if (currentSort != null && currentSort > 0 && row.id !== currentId && row.SortIndex > 0 && row.SortIndex < currentSort) {
      return false;
    }
    return true;
  });
  if (qStatus === 'active') return null;
  /* A játékos a GET-ben csak az aktív és a lezárt kérdéseket kapja; a következő (pending) ismeretlen lehet.
     Ilyenkor nem az előző kérdés típusát írjuk ki, hanem üresen hagyjuk. */
  const next = remaining[0];
  /* A típus és a „X/Y" a kvízmester indításáig látszik (a `showBreak` aktív kérdésnél lekapcsol).
     Ha a telefon ismeri a következő sort, abból számol; különben a szerver `Next*` mezőiből. */
  const cue = readOpNextCue(game.value.displayCast);
  const serverTotal = live.RoundQuestionCount ?? null;
  const serverNo = live.NextQuestionNo ?? null;
  const serverType = String(live.NextTypeCode || '').trim();
  let position: number | null = null;
  let total: number | null = null;
  let typeCode = '';
  if (next) {
    typeCode = next.TypeCode || '';
    /* A játékos GET-je csak az aktív / fókuszban lévő kérdést adja (1–2 sor), ezért a helyi darabszám nem igaz:
       a sorszám a sor SortIndexe, az összes a szerver (vagy a QM jelzése) értéke. */
    if (serverTotal != null) {
      position = next.SortIndex > 0 ? next.SortIndex : serverNo;
      total = serverTotal;
    } else if (cue) {
      position = cue.no;
      total = cue.total;
    }
  } else if (cue) {
    position = cue.no;
    total = cue.total;
    typeCode = cue.typeCode;
  } else if (serverTotal != null) {
    position = serverNo;
    total = serverTotal;
    typeCode = serverType;
  }
  if (position != null && total != null && (position < 1 || position > total)) {
    position = null;
    total = null;
    typeCode = '';
  }
  return {
    /* Szóbeli feladatnál (no_options) a típus nem látszik. */
    typeLabel:
      typeCode && !isNoOptionsType(normalizeOpTypeCode(typeCode) || typeCode)
        ? opTypeLabel(normalizeOpTypeCode(typeCode) || typeCode)
        : '',
    remaining: remaining.length,
    position,
    total,
    topic: (next ? opQuestionTopic(next, game.value, store.topics) : '') || round?.TopicName || '',
  };
});

function playerFace() {
  return String(game.value.live.PlayerFace || '').trim().toLowerCase();
}

function liveInRound() {
  const live = game.value.live;
  if (live.ExtraRunID || live.ExtraGameId) return true;
  const roundId = live.ActiveRoundID;
  if (roundId != null) {
    const round = game.value.rounds.find((row) => row.id === roundId);
    if (round && String(round.StatusCode || '').toLowerCase() === 'closed') return false;
    return true;
  }
  return Boolean(live.FocusedEventQuestionID || live.ActiveEventQuestionID);
}

function qmOnCatalog() {
  return playerFace() === 'idle';
}

function questionIsActive() {
  return String(game.value.live.QuestionStatus || '').toLowerCase() === 'active';
}

/** A kérdés már aktív, de a telefon még nem tudja kirajzolni (a GET késve adja a sort). */
const inQuestionGap = computed(
  () =>
    questionIsActive() &&
    !stageRendered.value &&
    !mosaicOut.value &&
    liveInRound() &&
    playPhase.value !== 'ended' &&
    playPhase.value !== 'ceremony'
);

/** Az utolsó nem-kérdés képernyő: a rés alatt ugyanez marad látható, így semmi nem villan fel közte. */
const idleScreen = ref<'break' | 'wait' | ''>('');
const lastBreak = ref<typeof nextBreak.value>(null);

const showBreak = computed(() => {
  if (lockShown.value) return false;
  if (myTeamId.value == null) return false;
  if (qmOnCatalog()) return false;
  if (playPhase.value === 'ended' || playPhase.value === 'ceremony') return false;
  if (questionIsActive()) return inQuestionGap.value && idleScreen.value === 'break';
  return liveInRound();
});

const breakInfo = computed(() => (questionIsActive() ? lastBreak.value : nextBreak.value));

/** Beküldés / leállítás után zárolt eredmény-képernyő — nincs gamer interlude (§7.4). */
type ResultLock = {
  eventQuestionId: number;
  verdict: 'ok' | 'bad' | 'skip' | 'pending';
  animPick: number;
};
const resultLock = ref<ResultLock | null>(null);
const submittedEqIds = ref(new Set<number>());
/** Mozaik: a kérdésre már született helyes döntés (Op.MosaicJudge) — a Stop pingig nem lehet újra tippelni. */
const mosaicDecidedEqId = ref<number | null>(null);
/** Lezárás utáni eredmény-lekérés (GET újrapróbálkozás) időzítője; egyszerre csak egy fut. */
let verdictResolveTimer: number | null = null;
let verdictResolveTries = 0;
let verdictResolveEqId: number | null = null;
let verdictResolveBusy = false;
let verdictResolveUnmounted = false;

/** Külön függvény: így a TS nem szűkíti `null`-ra a `resultLock`-ot az `await` utáni ágakban. */
function hasResultLock() {
  return resultLock.value != null;
}

function cancelVerdictResolve() {
  if (verdictResolveTimer != null) {
    window.clearTimeout(verdictResolveTimer);
    verdictResolveTimer = null;
  }
  verdictResolveTries = 0;
  verdictResolveEqId = null;
}

const postVerdictForStage = computed(() => {
  const lock = resultLock.value;
  const focus = focusedQuestion.value?.id;
  if (!lock || focus == null || lock.eventQuestionId !== focus) return null;
  /* `pending`: a stage a saját „Elküldve” állapotát mutatja, amíg nincs verdikt. */
  return lock.verdict === 'pending' ? null : lock.verdict;
});

/** „Következő kérdés” blokk a zárolt eredményképernyőn (aktív kérdés alatt is: szerver Next* mezők). */
const resultNextInfo = computed(() => {
  const br = nextBreak.value;
  if (br && (br.position != null || br.typeLabel)) {
    return { position: br.position, total: br.total, typeLabel: br.typeLabel, topic: br.topic };
  }
  const live = game.value.live;
  const position = live.NextQuestionNo ?? null;
  const total = live.RoundQuestionCount ?? null;
  const typeCode = String(live.NextTypeCode || '').trim();
  const typeLabel =
    typeCode && !isNoOptionsType(normalizeOpTypeCode(typeCode) || typeCode)
      ? opTypeLabel(normalizeOpTypeCode(typeCode) || typeCode)
      : '';
  if (position == null && !typeLabel) return null;
  return { position, total, typeLabel, topic: '' };
});

const resultMascotEnabled = computed(
  () => mascotPackIsPlayable(mascotPack.status.value) && Boolean(resultLock.value)
);

const resultMascotVideo = computed(() => {
  const lock = resultLock.value;
  if (!lock || !mascotPackIsPlayable(mascotPack.status.value)) return null;
  if (lock.verdict === 'pending') return null;
  const reaction =
    lock.verdict === 'ok' ? 'correct' : lock.verdict === 'bad' ? 'wrong' : 'waiting';
  return mascotPack.pickReactionBlobUrl(reaction, lock.animPick);
});

function armResultLock(eventQuestionId: number, verdict: 'ok' | 'bad' | 'skip' | 'pending') {
  if (isMosaicQuestion(focusedQuestion.value)) {
    console.info('[OP mosaic]', { step: 'lock verdict', eventQuestionId, verdict });
  }
  resultLock.value = {
    eventQuestionId,
    verdict,
    animPick: Math.floor(Math.random() * 3),
  };
}

function clearResultLock() {
  resultLock.value = null;
  mosaicDecidedEqId.value = null;
  submittedEqIds.value = new Set();
  cancelVerdictResolve();
}

/** Azok a kérdések, amelyeket ez a telefon ténylegesen futni látott — csak ezeknél lehet „Nem válaszoltál”. */
const seenActiveEqIds = ref(new Set<number>());

/** A zár csak akkor számít (és nyomja el a váróterem / szünet képernyőt), ha a kérdésoldal tényleg ki is rajzolódik. */
const lockShown = computed(() => {
  const lock = resultLock.value;
  if (!lock) return false;
  if (qmOnCatalog()) return false;
  if (playPhase.value === 'ended' || playPhase.value === 'ceremony') return false;
  if (!liveInRound()) return false;
  if (focusedQuestion.value?.id !== lock.eventQuestionId) return false;
  /* A kiesett (rosszul tippelő) csapat Mozaiknál is látja a saját „Helytelen válasz” eredményét. */
  return !mosaicOut.value || isMosaicQuestion(focusedQuestion.value);
});

/* A kérdés-indítást külön számláló jelzi: ha a StartQuestion után rögtön másik ping jön, a `lastPingAction`
   figyelő nem látná; a zár törlése viszont mindig kell. */
watch(
  () => store.startSeq,
  () => {
    if (store.lastPingEventId != null && String(store.lastPingEventId) !== eventId.value) return;
    clearResultLock();
  }
);

watch(
  () => store.lastPingAction,
  (action) => {
    if (
      action === 'Op.StartQuestion' ||
      action === 'Op.NextQuestion' ||
      action === 'Op.ReopenQuestion' ||
      action === 'Op.StartExtraQuestion'
    ) {
      clearResultLock();
    } else if (
      action === 'Op.EventReset' ||
      action === 'Op.ResetRound' ||
      action === 'Op.ResetExtra' ||
      action === 'Op.CloseRound' ||
      action === 'Op.StopExtra'
    ) {
      clearResultLock();
      seenActiveEqIds.value = new Set();
    } else if (action === 'Op.SetPlayerFace' && playerFace() === 'idle') {
      clearResultLock();
      seenActiveEqIds.value = new Set();
    }
  }
);

watch(
  () => playerFace(),
  (face) => {
    if (face === 'idle') {
      clearResultLock();
      seenActiveEqIds.value = new Set();
    }
  }
);

watch(
  () =>
    [
      String(game.value.live.QuestionStatus || '').toLowerCase(),
      game.value.live.ActiveEventQuestionID ?? game.value.live.FocusedEventQuestionID ?? null,
    ] as const,
  ([status, eqId]) => {
    if (eqId == null) return;
    if (status === 'active') {
      if (!seenActiveEqIds.value.has(eqId)) {
        const next = new Set(seenActiveEqIds.value);
        next.add(eqId);
        seenActiveEqIds.value = next;
      }
      return;
    }
    if (status !== 'stopped') return;
    /* „Nem válaszoltál” csak ha a kérdés ezen a telefonon futott, és csapattal játszunk — oldalbetöltéskor,
       resetkor vagy kívülről érkező „stopped” állapotnál nincs zár (marad a váróterem / szünet). */
    if (!seenActiveEqIds.value.has(eqId) || myTeamId.value == null) return;
    if (resultLock.value?.eventQuestionId === eqId) return;
    if (submittedEqIds.value.has(eqId)) return;
    /* Mozaiknál nincs beküldés (Op.MosaicBuzz a tipp): a „Nem válaszoltál” nem értelmezhető. A tippelő csapat
       eredményét az Op.MosaicJudge ping adja, a többiek a kérdés végén a szokásos szünet / váró képernyőre kerülnek. */
    const stoppedRow = game.value.questions.find((row) => row.id === eqId) ?? null;
    if (isMosaicQuestion(stoppedRow)) {
      console.info('[OP mosaic]', { step: 'skip lock suppressed (mosaic)', eqId });
      return;
    }
    armResultLock(eqId, 'skip');
  }
);

const showWaitingRoom = computed(
  () =>
    !lockShown.value &&
    myTeamId.value != null &&
    (mosaicOut.value ||
      /* A kérdés elindult, de még nincs mit kirajzolni: ha a váróból jöttünk, a váróterem marad (nem a csapatválasztó). */
      (inQuestionGap.value && idleScreen.value !== 'break') ||
      /* Van csapat, és nem fut sem kvíz, sem játék → váróterem (esemény-fázistól függetlenül;
         csak a vége / eredményhirdetés marad a lobby „A játék véget ért” üzenetnél). */
      (!questionIsActive() &&
        !showBreak.value &&
        (qmOnCatalog() || !liveInRound()) &&
        playPhase.value !== 'ended' &&
        playPhase.value !== 'ceremony'))
);

const waitingImage = computed(() =>
  myTeam.value ? kabalaImageOf(myTeam.value, store.kabalas, 'full') : ''
);

function manifestKeyForKabalaId(kabalaId: number | null | undefined): string | null {
  if (kabalaId == null) return null;
  const row = store.kabalas.find((item) => item.id === kabalaId);
  const key = row?.ManifestKey?.trim();
  return key || null;
}

function manifestKeyForTeam(team: { KabalaID: number | null } | null): string | null {
  if (!team) return null;
  return manifestKeyForKabalaId(team.KabalaID);
}

const breakMascotPoster = computed(() => mascotPack.posterUrl.value || waitingImage.value);
const breakMascotVideo = computed(() => mascotPack.waitingBlobUrl.value);
const breakMascotVideoEnabled = computed(
  () => mascotPackIsPlayable(mascotPack.status.value) && Boolean(breakMascotVideo.value)
);

const mascotLoadVisible = computed(() => mascotPack.status.value === 'loading');
const mascotChipHasTeam = computed(() => myTeamId.value != null);
const mascotLoadDone = computed(() => mascotPack.loadDone.value);
const mascotLoadTotal = computed(() => mascotPack.loadTotal.value);
const mascotLoadRatio = computed(() => mascotPack.loadRatio.value);

async function forceMascotDownload() {
  if (!myTeam.value || joining.value) return;
  if (mascotPack.status.value === 'loading') return;
  const resolved = await resolveManifestKeyForTeam(myTeam.value);
  if (resolved) await mascotPack.invalidatePackForManifest(resolved);
  mascotPackTeamKey.value = '';
  mascotPack.resetPack('manual');
  await syncMascotPackForTeam(myTeam.value, { force: true });
}

async function resolveManifestKeyForTeam(
  team: { KabalaID: number | null } | null
): Promise<string | null> {
  if (!team) return null;
  /* KabalaID ismert, de a katalógus még üres: ne töltsünk alapértelmezett manifesttel. */
  if (team.KabalaID != null && store.kabalas.length === 0) return null;
  const fromKabala = manifestKeyForTeam(team);
  if (fromKabala) return fromKabala;
  if (team.KabalaID != null) return null;
  const cfg = await resolveOpMascotsConfig();
  const fallback = cfg?.defaultManifestKey?.trim();
  return fallback || null;
}

async function syncMascotPackForTeam(
  team: { KabalaID: number | null; Name: string } | null,
  options?: { force?: boolean; resetReason?: string }
) {
  if (!team) {
    mascotPackTeamKey.value = '';
    mascotPack.resetPack(options?.resetReason || 'team-change');
    return;
  }
  if (team.KabalaID != null && store.kabalas.length === 0) return;

  mascotPack.setPosterFallback(kabalaImageOf(team, store.kabalas, 'full'));
  const resolvedManifestKey = await resolveManifestKeyForTeam(team);
  if (!resolvedManifestKey) return;

  const trimmed = resolvedManifestKey.trim();
  const packStatus = mascotPack.status.value;
  const sameManifest =
    trimmed === mascotPackTeamKey.value && trimmed === (mascotPack.manifestKey.value || '');
  if (
    !options?.force &&
    sameManifest &&
    (packStatus === 'ready' || packStatus === 'partial' || packStatus === 'loading')
  ) {
    return;
  }

  mascotPackTeamKey.value = trimmed;
  await mascotPack.prefetchAllClips(trimmed, options);
}

const teammates = computed(() => {
  const teamId = myTeamId.value;
  if (teamId == null) return [];
  const rows = game.value.teamMembers.filter((row) => row.TeamID === teamId);
  const list = rows.map((row) => {
    const isMe = eventUserId.value != null && row.EventUserID === eventUserId.value;
    const name = String(row.Nickname || '').trim() || (isMe ? nickname.value : '') || 'Játékos';
    return { eventUserId: row.EventUserID, name, isMe };
  });
  if (
    eventUserId.value != null &&
    nickname.value &&
    !list.some((row) => row.isMe)
  ) {
    list.unshift({ eventUserId: eventUserId.value, name: nickname.value, isMe: true });
  }
  return list.sort(
    (a, b) => Number(b.isMe) - Number(a.isMe) || a.name.localeCompare(b.name, 'hu')
  );
});

const waitingMemberCount = computed(() =>
  Math.max(myTeam.value?.MemberCount ?? 0, teammates.value.length)
);

function questionStatusOf(row: { id?: number; StatusCode?: string } | null) {
  const own = String(row?.StatusCode || '').toLowerCase();
  const live = game.value.live;
  if (row?.id != null && live.ActiveEventQuestionID != null && row.id !== live.ActiveEventQuestionID) {
    return own || 'pending';
  }
  const liveStatus = String(live.QuestionStatus || '').toLowerCase();
  /* A ping már aktívra váltotta az élő állapotot, de a sor még a régi (pending) státuszt hordozza: az élő állapot az irányadó. */
  if (row?.id != null && row.id === live.ActiveEventQuestionID && liveStatus === 'active' && own === 'pending') {
    return 'active';
  }
  return own || liveStatus;
}

const focusedQuestion = computed(() => {
  const live = game.value.live;
  const running = String(live.QuestionStatus || '').toLowerCase() === 'active' && live.ActiveEventQuestionID != null;
  const id = running
    ? live.ActiveEventQuestionID
    : live.FocusedEventQuestionID ?? live.ActiveEventQuestionID;
  if (id != null) {
    const hit = game.value.questions.find((row) => row.id === id);
    if (hit) return hit;
  }
  return game.value.questions.find((row) => row.StatusCode === 'active') || null;
});

/* Elavult zár (a fókusz máshová került, pl. reset után) ne ragadjon be és ne hagyjon üres képernyőt. */
watch(
  () => [resultLock.value?.eventQuestionId ?? null, focusedQuestion.value?.id ?? null] as const,
  ([lockEq, focusEq]) => {
    if (lockEq != null && focusEq !== lockEq) clearResultLock();
  }
);

/* ---- Késleltetett eredmény (szerver: a saját ítélet csak a kérdés lezárása után olvasható az OpLive-ból) ---- */

/** Lezárás utáni GET újrapróbák: az első a store saját (220 ms-os) GET-je után, utána ~1,5 mp-enként. */
const VERDICT_RESOLVE_MAX_TRIES = 5;
let verdictResolveSig = '';

function isClosedStatus(value: unknown) {
  const status = String(value ?? '').trim().toLowerCase();
  return status === 'stopped' || status === 'closed';
}

/** A zárolt kérdés a szerver szerint lezárt-e (stop / korai lezárás / interlude). */
function lockQuestionClosed(eqId: number): boolean {
  const live = game.value.live;
  if (live.Screen === 'interlude' && live.InterludeEventQuestionID === eqId) return true;
  const row = game.value.questions.find((item) => item.id === eqId) ?? null;
  if (live.ActiveExtraQuestionID === eqId || row?.ExtraGameId) {
    if (isClosedStatus(live.ExtraQuestionStatus)) return live.ActiveExtraQuestionID === eqId;
    return isClosedStatus(row?.StatusCode);
  }
  if (focusedQuestion.value?.id === eqId && isClosedStatus(live.QuestionStatus)) return true;
  return isClosedStatus(row?.StatusCode);
}

/** Csak az adott `eventQuestionId` GET-ből érkezett, lezárás utáni eredménye; különben `null` (nem találunk ki ítéletet). */
function readServerVerdictFor(eqId: number): 'ok' | 'bad' | null {
  const live = game.value.live;
  if (!live.MyAnswerSubmitted) return null;
  if (!(live.MyAnswerEventQuestionIDs || []).includes(eqId)) return null;
  /* A szerver a Correct/Ratio mezőket csak lezárt célkérdésnél tölti ki (aktív / pending: null), ezért a jelenléte maga a lezárás jele. */
  if (live.MyAnswerCorrect === true) return 'ok';
  if (live.MyAnswerCorrect === false) return 'bad';
  if (live.MyAnswerRatio != null) return verdictFromRatio(live.MyAnswerRatio);
  return null;
}

function scheduleVerdictResolve(eqId: number) {
  if (verdictResolveUnmounted || verdictResolveTimer != null || verdictResolveBusy) return;
  if (verdictResolveTries >= VERDICT_RESOLVE_MAX_TRIES) return;
  const delay =
    verdictResolveTries === 0
      ? 600 + Math.floor(Math.random() * 800)
      : 1200 + Math.floor(Math.random() * 600);
  verdictResolveTimer = window.setTimeout(() => {
    verdictResolveTimer = null;
    void runVerdictResolve(eqId);
  }, delay);
}

async function runVerdictResolve(eqId: number) {
  const lock = resultLock.value;
  const eventId = numericEventId.value;
  if (!lock || lock.eventQuestionId !== eqId || lock.verdict !== 'pending' || eventId == null) return;
  verdictResolveTries += 1;
  verdictResolveBusy = true;
  try {
    await store.loadGame(String(eventId));
  } catch {
    /* hálózati hiba: a következő próba újra megpróbálja */
  } finally {
    verdictResolveBusy = false;
  }
  syncPendingVerdict();
}

/** Pending zár: ha a szerver már közölte az eredményt, azt állítja be; ha a kérdés lezárt, de még nincs eredmény, korlátozottan újratölt. */
function syncPendingVerdict() {
  const lock = resultLock.value;
  if (!lock || lock.verdict !== 'pending') {
    if (verdictResolveTimer != null || verdictResolveEqId != null) cancelVerdictResolve();
    return;
  }
  const eqId = lock.eventQuestionId;
  if (verdictResolveEqId !== eqId) {
    cancelVerdictResolve();
    verdictResolveEqId = eqId;
    verdictResolveSig = '';
  }
  const verdict = readServerVerdictFor(eqId);
  if (verdict) {
    cancelVerdictResolve();
    resultLock.value = { ...lock, verdict };
    return;
  }
  if (!lockQuestionClosed(eqId)) return;
  const live = game.value.live;
  const sig = `${live.QuestionStatus}|${live.ExtraQuestionStatus}|${live.Screen}|${live.InterludeEventQuestionID ?? ''}`;
  if (sig !== verdictResolveSig) {
    verdictResolveSig = sig;
    verdictResolveTries = 0;
  }
  scheduleVerdictResolve(eqId);
}

watch(
  () => {
    const live = game.value.live;
    return [
      resultLock.value?.eventQuestionId ?? null,
      resultLock.value?.verdict ?? null,
      focusedQuestion.value?.id ?? null,
      live.QuestionStatus,
      live.ExtraQuestionStatus,
      live.Screen,
      live.InterludeEventQuestionID ?? null,
      live.MyAnswerSubmitted ?? false,
      live.MyAnswerCorrect ?? null,
      live.MyAnswerRatio ?? null,
      (live.MyAnswerEventQuestionIDs || []).join(','),
    ].join('|');
  },
  () => syncPendingVerdict(),
  { immediate: true }
);

/* Oldalfrissítés / újracsatlakozás: ha a szerver szerint az aktív kérdésre már beküldtünk, „Elküldve” állapot, új beküldés nélkül. */
watch(
  () => {
    const live = game.value.live;
    return [
      focusedQuestion.value?.id ?? null,
      live.QuestionStatus,
      live.ExtraQuestionStatus,
      live.MyAnswerSubmitted ?? false,
      (live.MyAnswerEventQuestionIDs || []).join(','),
    ].join('|');
  },
  () => {
    if (resultLock.value) return;
    const q = focusedQuestion.value;
    if (!q || isMosaicQuestion(q) || questionStatusOf(q) !== 'active') return;
    const live = game.value.live;
    if (!live.MyAnswerSubmitted || !(live.MyAnswerEventQuestionIDs || []).includes(q.id)) return;
    markAlreadySubmitted(q.id);
  },
  { immediate: true }
);

/** A szerver szerint (GET vagy ALREADY_ANSWERED) már van beküldött válasz: semleges „Elküldve” zár, az eredmény lezáráskor jön. */
function markAlreadySubmitted(eqId: number) {
  if (focusedQuestion.value?.id !== eqId) return;
  if (!submittedEqIds.value.has(eqId)) {
    const next = new Set(submittedEqIds.value);
    next.add(eqId);
    submittedEqIds.value = next;
  }
  if (!resultLock.value) armResultLock(eqId, 'pending');
}

function readOpErrorCode(error: unknown): string {
  const data = (error as { response?: { data?: unknown } } | null)?.response?.data;
  if (!data || typeof data !== 'object') return '';
  const row = data as Record<string, unknown>;
  return String(row.ErrorCode ?? row.errorCode ?? '').trim().toUpperCase();
}

function questionWindowSec(q: { TimeSec?: number; QuestionID?: number | null; TypeCode?: string; Prompt?: string; id?: number } | null) {
  if (q?.QuestionID != null) {
    const repo = game.value.repoQuestions.find((item) => item.id === q.QuestionID);
    if (repo?.TimeSec != null && repo.TimeSec > 0) return repo.TimeSec;
  }
  if (q?.TimeSec != null && q.TimeSec > 0) return q.TimeSec;
  if (q?.TypeCode) return opDefaultTimeSec(q.TypeCode);
  return 20;
}

/** V2: a Mozaik egy `manual_display` forduló (a cím alapján elkülönítve a Karaoke-tól); az OpLive Extra* mezői üresek. */
function isMosaicQuestion(row: OpEventQuestion | null | undefined) {
  if (!row) return false;
  const round = game.value.rounds.find((item) => item.id === row.RoundID);
  if (!round) return false;
  const title = round.TopicName || opQuestionTopic(row, game.value, store.topics);
  const code = normalizeRoundTypeCode(round.RoundTypeCode);
  return stageMarkForRound(code, title) === 'EG2';
}

const mosaicLive = computed(() => {
  const row = focusedQuestion.value;
  return isMosaicQuestion(row) && questionStatusOf(row) !== 'stopped';
});

function lockOnFocus() {
  const lock = resultLock.value;
  const focus = focusedQuestion.value?.id;
  return Boolean(lock && focus != null && lock.eventQuestionId === focus);
}

const mosaicBusy = ref(false);
const mosaicTipTeamId = ref<number | null>(null);
const mosaicTipUserId = ref<number | null>(null);
const mosaicOutTeamIds = ref<number[]>([]);
const mosaicOutTeamNames = ref<string[]>([]);
const mosaicFrozenSec = ref<number | null>(null);
const mosaicResume = ref<{ at: number; leftSec: number } | null>(null);

/** A friss tippet (saját vagy érkező Op.MosaicBuzz) ennyi ideig nem írja felül egy régebbi „play” Cast. */
const MOSAIC_BUZZ_GRACE_MS = 4000;
let lastMosaicBuzzAt = 0;
/** Időmérés: a saját Op.MosaicBuzz kérés elküldésének ideje (t0), a visszaérkező ping-hez viszonyításhoz. */
let ownBuzzSentAt = 0;

let mosaicReleaseTimer: number | null = null;

/** A QM Castja (GET-ből) újra „play” fázist mutat és nincs tippelő: a hold véget ért.
 *  A CastDisplay ping a BE-ben vékony, ezért ez a megbízható feloldás. A friss tipp védelmi ideje után is ellenőrzünk. */
function releaseMosaicHoldIfPlaying() {
  if (mosaicReleaseTimer != null) {
    window.clearTimeout(mosaicReleaseTimer);
    mosaicReleaseTimer = null;
  }
  if (!mosaicLive.value) return;
  if (mosaicTipTeamId.value == null && mosaicFrozenSec.value == null) return;
  const live = game.value.live;
  if (String(live.DisplayClockPhase || '').toLowerCase() !== 'play' || live.MosaicTipName) return;
  const wait = MOSAIC_BUZZ_GRACE_MS - (Date.now() - lastMosaicBuzzAt);
  if (wait > 0) {
    mosaicReleaseTimer = window.setTimeout(releaseMosaicHoldIfPlaying, wait + 50);
    return;
  }
  resumeMosaicClock(live.ClockLeftMs != null ? live.ClockLeftMs / 1000 : null);
}

function resetMosaicHold() {
  mosaicTipTeamId.value = null;
  mosaicTipUserId.value = null;
  mosaicFrozenSec.value = null;
  mosaicResume.value = null;
}

function resetMosaicQuestion() {
  resetMosaicHold();
  mosaicOutTeamIds.value = [];
  mosaicOutTeamNames.value = [];
}

function markTeamOut(teamId: number | null, teamName = '') {
  if (teamId != null && teamId > 0 && !mosaicOutTeamIds.value.includes(teamId)) {
    mosaicOutTeamIds.value = [...mosaicOutTeamIds.value, teamId];
  }
  const name = String(teamName || '').trim().toLowerCase();
  if (name && !mosaicOutTeamNames.value.includes(name)) {
    mosaicOutTeamNames.value = [...mosaicOutTeamNames.value, name];
  }
}

function resolvePingTeamId() {
  if (store.lastPingTeamId != null) return store.lastPingTeamId;
  const uid = store.lastPingEventUserId;
  if (uid != null) {
    const member = game.value.teamMembers.find((row) => row.EventUserID === uid);
    if (member?.TeamID) return member.TeamID;
  }
  const name = String(store.lastPingTeamName || '').trim().toLowerCase();
  if (!name) return null;
  const fromGame = game.value.teams.find((row) => row.Name.trim().toLowerCase() === name);
  if (fromGame?.id != null) return fromGame.id;
  const fromLobby = lobbyTeams.value.find((row) => row.Name.trim().toLowerCase() === name);
  return fromLobby?.id ?? null;
}

const showQuestionStage = computed(() => {
  if (mosaicOut.value && !(lockOnFocus() && isMosaicQuestion(focusedQuestion.value))) return false;
  const focus = focusedQuestion.value;
  const lock = resultLock.value;
  if (lock && focus?.id === lock.eventQuestionId) {
    if (qmOnCatalog() || playPhase.value === 'ended' || playPhase.value === 'ceremony' || !liveInRound()) {
      return false;
    }
    return true;
  }
  return questionStatusOf(focus) === 'active';
});

function questionCounterForRow(q: OpEventQuestion | null): { no: number; total: number } {
  if (!q) return { no: 0, total: 0 };
  const live = game.value.live;

  if (q.ExtraGameId) {
    const extraQs = game.value.questions
      .filter((row) => row.ExtraGameId === q.ExtraGameId)
      .sort((a, b) => a.SortIndex - b.SortIndex || a.id - b.id);
    const total = extraQs.length;
    let no = q.SortIndex > 0 ? q.SortIndex : 0;
    if (no < 1 && total > 0) {
      const idx = extraQs.findIndex((row) => row.id === q.id);
      if (idx >= 0) no = idx + 1;
    }
    if (no < 1 || total < 1 || no > total) return { no: 0, total: 0 };
    return { no, total };
  }

  const roundId = q.RoundID;
  if (roundId == null) return { no: 0, total: 0 };

  const lock = resultLock.value;
  const interlude = live.Interlude;
  if (lock?.eventQuestionId === q.id && interlude?.questionNo && interlude.roundQuestionCount) {
    const no = interlude.questionNo;
    const total = interlude.roundQuestionCount;
    if (no >= 1 && no <= total) return { no, total };
  }

  const serverTotal = live.RoundQuestionCount ?? null;
  let total = serverTotal ?? 0;
  let no = q.SortIndex > 0 ? q.SortIndex : 0;

  const roundQs = game.value.questions
    .filter((row) => row.RoundID === roundId && !row.ExtraGameId)
    .sort((a, b) => a.SortIndex - b.SortIndex || a.id - b.id);

  if (no < 1 && roundQs.length) {
    const idx = roundQs.findIndex((row) => row.id === q.id);
    if (idx >= 0) no = idx + 1;
  }
  if (!total && roundQs.length) total = roundQs.length;

  if (no < 1 || total < 1 || no > total) return { no: 0, total: 0 };
  return { no, total };
}

const stageQuestionCounter = computed(() => {
  if (!showQuestionStage.value) return { no: 0, total: 0 };
  return questionCounterForRow(focusedQuestion.value);
});

const manualStage = computed(() => {
  const row = focusedQuestion.value;
  if (!row) return false;
  const round = game.value.rounds.find((item) => item.id === row.RoundID);
  return String(round?.RoundTypeCode || '') === 'manual_display';
});

/** Párbaj (duel_speed) és Gyorsasági (fast_5): az óra azonnal indul, nincs 3 mp felolvasás. A fő kvíz megtartja a bevezetőt (main_quiz). */
const noReadingRound = computed(() => {
  const row = focusedQuestion.value;
  if (!row) return false;
  const round = game.value.rounds.find((item) => item.id === row.RoundID);
  const code = normalizeRoundTypeCode(round?.RoundTypeCode);
  return code === 'duel_speed' || code === 'fast_5';
});

const stageQuestion = computed(() => {
  const row = focusedQuestion.value;
  if (!row || !showQuestionStage.value) return null;
  return {
    ...previewModelFromQuestion(row),
    timeSec: questionWindowSec(row),
    topic: opQuestionTopic(row, game.value, store.topics),
  };
});
/** Igaz, ha a sablon tényleg a kérdésoldalt (Mozaik vagy OpPlayerStage) rajzolja ki. */
const stageRendered = computed(
  () => showQuestionStage.value && (mosaicLive.value || stageQuestion.value != null)
);
const playerImage = ref<string | null>(null);

watch(
  focusedQuestion,
  async (row) => {
    const direct = row ? opQuestionImageUrl(row) : null;
    if (direct && /^https?:\/\//i.test(direct)) {
      playerImage.value = direct;
      return;
    }
    playerImage.value = row ? await resolveOpMediaUrl(eventId.value, row.ImageKey, direct) : null;
  },
  { immediate: true }
);

const QUIZ_READ_MS = 3000;

const startedAtMs = computed(() => {
  const q = focusedQuestion.value;
  return parseOpUtcMs(q?.StartedAtUtc) ?? parseOpUtcMs(game.value.live.StartedAtUtc);
});

function readSeenKey(questionId: number) {
  return `opPlayerRead:${eventId.value}:${questionId}`;
}

function sawQuizRead(questionId: number | null | undefined) {
  if (questionId == null) return false;
  try {
    return sessionStorage.getItem(readSeenKey(questionId)) === '1';
  } catch {
    return false;
  }
}

function markQuizRead(questionId: number | null | undefined) {
  if (questionId == null) return;
  try {
    sessionStorage.setItem(readSeenKey(questionId), '1');
  } catch {
    /* a 3 mp akkor is lejátszható */
  }
}

const answerStartedMs = computed(() => parseOpUtcMs(game.value.live.AnswerStartedAtUtc));

/** Felolvasás: a szerver még nem indította a válaszidőt (`AnswerStartedAtUtc` üres). */
const quizReading = computed(() => {
  const q = focusedQuestion.value;
  if (!q || q.ExtraGameId || manualStage.value || noReadingRound.value) return false;
  if (questionStatusOf(q) !== 'active') return false;
  return game.value.live.ClockPaused && answerStartedMs.value == null;
});

/** Szünet a válaszidő közben. A felolvasás ClockPaused értéke nem ez. */
const answerPaused = computed(() => game.value.live.ClockPaused && answerStartedMs.value != null);

const skipQuizRead = computed(() => {
  const q = focusedQuestion.value;
  if (!q || q.ExtraGameId || noReadingRound.value) return true;
  if (sawQuizRead(q.id)) return true;
  const start = startedAtMs.value;
  if (start == null) return false;
  nowMs.value;
  /* `StartedAtUtc` szerveridő: a helyi „most”-ot a szerver szerinti időre váltjuk. */
  return Date.now() + store.serverOffsetMs - start > QUIZ_READ_MS + 2500;
});

/** A Mozaik kérdésnél a QM stage nem küld Op.StartClock-ot, így a StartQuestion ClockPaused=1 értéke
 *  végig megmarad. Ez nem tipp: csak az elindult válaszidő alatti szünet számít szünetnek. */
function serverClockPaused() {
  const live = game.value.live;
  if (!live.ClockPaused) return false;
  return !(mosaicLive.value && answerStartedMs.value == null);
}

const clockPaused = computed(() => {
  if (serverClockPaused()) return true;
  if (game.value.live.DisplayClockPhase === 'paused') return true;
  if (store.lastPingEventId != null && String(store.lastPingEventId) !== eventId.value) return false;
  if (store.lastPingAction === 'Op.MosaicBuzz') return true;
  if (store.lastPingAction === 'Op.PauseQuestion' && store.lastPingHold === true) return true;
  /* A QM stage a 3 mp-es felolvasás alatt is hold=true Castot küld; ez nem tipp. */
  return (
    store.lastPingAction === 'Op.CastDisplay' &&
    store.lastPingClockPhase !== 'read' &&
    (store.lastPingHold === true || store.lastPingClockPhase === 'paused')
  );
});

function playRemainingSec() {
  const q = focusedQuestion.value;
  if (!q || !showQuestionStage.value) return 0;
  if (questionStatusOf(q) === 'stopped') return 0;
  const total = questionWindowSec(q);
  if (total <= 0) return 0;
  const answerStart = q.ExtraGameId ? startedAtMs.value : answerStartedMs.value;
  const started = answerStart ?? clockAt.value;
  if (started == null) return total;
  if (game.value.live.ClockPaused && game.value.live.ClockLeftMs != null && answerStartedMs.value != null) {
    return Math.max(0, game.value.live.ClockLeftMs / 1000);
  }
  /* A szerver-időbélyeg (AnswerStartedAtUtc / StartedAtUtc) szerver szerinti „most”-hoz képest telik; a helyi
     tartalék óra (`clockAt`) helyi idő, ahhoz nem kell eltolás. A szerveridő-eltolás 0, amíg nincs ServerUtcNow. */
  const now = answerStart != null ? nowMs.value + store.serverOffsetMs : nowMs.value;
  return Math.max(0, total - (now - started) / 1000);
}

function freezeMosaicClock(leftSec?: number | null) {
  mosaicResume.value = null;
  if (mosaicFrozenSec.value != null) return;
  if (leftSec != null && Number.isFinite(leftSec)) {
    mosaicFrozenSec.value = Math.max(0, leftSec);
    return;
  }
  mosaicFrozenSec.value = playRemainingSec();
}

function resumeMosaicClock(leftSec?: number | null) {
  const left = leftSec != null && Number.isFinite(leftSec) ? leftSec : mosaicFrozenSec.value;
  mosaicTipTeamId.value = null;
  mosaicTipUserId.value = null;
  mosaicFrozenSec.value = null;
  mosaicResume.value =
    left != null && Number.isFinite(left) ? { at: Date.now(), leftSec: Math.max(0, left) } : null;
}

function frozenLeftSec() {
  if (mosaicFrozenSec.value != null) return mosaicFrozenSec.value;
  const leftMs = game.value.live.ClockLeftMs ?? store.lastPingLeftMs;
  if (leftMs != null) return Math.max(0, leftMs / 1000);
  return playRemainingSec();
}

const remainingSec = computed(() => {
  if (
    mosaicFrozenSec.value != null ||
    mosaicTipTeamId.value != null ||
    (mosaicLive.value && clockPaused.value) ||
    (!mosaicLive.value && answerPaused.value)
  ) {
    return frozenLeftSec();
  }
  if (mosaicResume.value) {
    return Math.max(0, mosaicResume.value.leftSec - (nowMs.value - mosaicResume.value.at) / 1000);
  }
  return playRemainingSec();
});

const mosaicHold = computed(
  () =>
    mosaicLive.value &&
    (mosaicTipTeamId.value != null ||
      mosaicFrozenSec.value != null ||
      clockPaused.value ||
      Boolean(game.value.live.MosaicTipName))
);
const mosaicOut = computed(() => {
  if (
    myTeamId.value != null &&
    game.value.penalties.some(
      (row) => row.TeamID === myTeamId.value && row.PenaltyTypeCode === 'mozaik_wrong' && row.UndoOfID == null
    )
  ) {
    return true;
  }
  if (myTeamId.value != null && mosaicOutTeamIds.value.includes(myTeamId.value)) return true;
  const name = String(myTeam.value?.Name || '').trim().toLowerCase();
  return Boolean(name && mosaicOutTeamNames.value.includes(name));
});
const mosaicMine = computed(
  () =>
    mosaicHold.value &&
    !mosaicOut.value &&
    ((mosaicTipUserId.value != null && mosaicTipUserId.value === eventUserId.value) ||
      (mosaicTipUserId.value == null &&
        mosaicTipTeamId.value != null &&
        mosaicTipTeamId.value === myTeamId.value))
);
const mosaicTopic = computed(
  () => stageQuestion.value?.topic || opQuestionTopic(focusedQuestion.value, game.value, store.topics)
);
const mosaicSort = computed(() => {
  const row = focusedQuestion.value;
  if (!row) return '';
  /* A játékos listája szűkített, ezért a forduló összes kérdését a szerver adja (ha van). */
  const counted = game.value.questions.filter((item) => item.RoundID === row.RoundID).length;
  const total = Math.max(counted, game.value.live.RoundQuestionCount ?? 0);
  const index = row.SortIndex || 1;
  return total > 0 ? `${index}/${total}` : String(index);
});
const mosaicCanTip = computed(
  () =>
    mosaicLive.value &&
    showQuestionStage.value &&
    !mosaicOut.value &&
    !mosaicHold.value &&
    !mosaicBusy.value &&
    mosaicDecidedEqId.value !== (focusedQuestion.value?.id ?? null)
);

/* Az azonnali watch minden függőségét (mosaicOut, stageRendered) azok deklarációja UTÁN kell létrehozni,
   különben oldalfrissítéskor (csapattal) "Cannot access ... before initialization" hiba jön. */
watch(
  [showBreak, showWaitingRoom, nextBreak],
  () => {
    if (questionIsActive()) return;
    idleScreen.value = showBreak.value ? 'break' : showWaitingRoom.value ? 'wait' : '';
    if (showBreak.value) lastBreak.value = nextBreak.value;
  },
  { immediate: true }
);

function armAnswerClock() {
  if (answerStartedMs.value != null || clockAt.value != null) return;
  clockAt.value = Date.now();
}

function onStageReady() {
  markQuizRead(focusedQuestion.value?.id);
  if (quizReading.value) return;
  armAnswerClock();
}

/** Ugyanaz a kérdés újranyílt (Op.ReopenQuestion): a régi helyi óra nem érvényes, a tipp visszaszámlálása újra indul. */
watch(quizReading, (reading, was) => {
  if (!reading || reading === was) return;
  clockAt.value = null;
  submitFailed.value = 0;
});

watch(
  () => showQuestionStage.value && !quizReading.value && !answerPaused.value,
  (open) => {
    if (open) armAnswerClock();
  }
);

watch(
  () => focusedQuestion.value?.id ?? null,
  (id, prev) => {
    if (id === prev) return;
    clockAt.value = null;
    submitFailed.value = 0;
    if (showQuestionStage.value && !quizReading.value && !answerPaused.value) armAnswerClock();
  }
);

watch(
  () => (mosaicLive.value ? focusedQuestion.value?.id ?? null : null),
  (id, prev) => {
    if (id == null || id === prev) return;
    resetMosaicQuestion();
  }
);

watch(mosaicHold, (on) => {
  if (on) freezeMosaicClock(store.lastPingLeftMs != null ? store.lastPingLeftMs / 1000 : null);
}, { flush: 'sync' });

watch(
  () =>
    [
      game.value.live.ClockPaused,
      game.value.live.DisplayClockPhase,
      game.value.live.ClockLeftMs,
      game.value.live.MosaicTipTeam,
      game.value.live.MosaicTipName,
      (game.value.live.MosaicOutTeamIds || []).join(','),
    ] as const,
  ([paused, phase, leftMs, tipTeam, tipName, outKey]) => {
    if (!mosaicLive.value) return;
    if (serverClockPaused() || phase === 'paused' || tipName) {
      freezeMosaicClock(leftMs != null ? leftMs / 1000 : null);
      if (mosaicTipTeamId.value == null && tipTeam) {
        const name = String(tipTeam).trim().toLowerCase();
        const team =
          game.value.teams.find((row) => row.Name.trim().toLowerCase() === name) ||
          lobbyTeams.value.find((row) => row.Name.trim().toLowerCase() === name);
        if (team?.id != null) mosaicTipTeamId.value = team.id;
      }
    } else {
      releaseMosaicHoldIfPlaying();
    }
    const outIds = game.value.live.MosaicOutTeamIds || [];
    mosaicOutTeamIds.value = [...outIds];
    if (!outIds.length) mosaicOutTeamNames.value = [];
    else for (const id of outIds) markTeamOut(id);
    void outKey;
  }
);

watch(clockPaused, (paused) => {
  if (paused && mosaicLive.value) {
    freezeMosaicClock(store.lastPingLeftMs != null ? store.lastPingLeftMs / 1000 : null);
  }
}, { flush: 'sync' });

/** Kvíz kérdésnél a mozaik fagyasztás nem élhet: az óra a StartClock / AnswerStartedAtUtc alapján fut. */
watch(
  () => [focusedQuestion.value?.id ?? null, mosaicLive.value] as const,
  ([, mosaic]) => {
    if (!mosaic) resetMosaicHold();
  },
  { immediate: true }
);

const remainingRatio = computed(() => {
  const total = questionWindowSec(focusedQuestion.value) || 1;
  return Math.max(0, Math.min(1, remainingSec.value / total));
});

/** A csapattagság megszűnt (QM kiléptetés vagy teljes reset): a helyi csapat-emlék törlődik, újra csapatot kell választani. */
function forgetLocalTeam() {
  localTeamId.value = null;
  if (teamKey.value) localStorage.removeItem(teamKey.value);
  joinError.value = '';
}

let lobbyInFlight = false;

/** OP eszköz-token (becenéves belépés): a join oldalon át lehet újra belépni. */
const isDeviceUser = computed(() => auth.user?.TokenKind === 'OpDevice');

/**
 * Az Op.ResetEvent csak a játékos résztvevőket távolítja el. Kvízmester / szervező (aki a játékos nézetet nyitotta meg)
 * EventUser sora megmarad, ő nem kap „Csatlakozz újra” állapotot.
 */
const resetRemovesViewer = computed(() => {
  if (isDeviceUser.value) return true;
  const role = enteredRole.value;
  return role != null && eventDatasheetKind(role, eventId.value) === 'player';
});

/**
 * Op.EventReset: a szerver mindent nullázott és leválasztotta a játékosokat. A store már kiürítette a tagságot és a
 * játékállapotot (`applyEventReset`); itt a helyi csapat-emlék, a mozaik tipp és a szünet/váró képernyő emléke törlődik,
 * majd friss betöltés jön. Külön számláló figyeli, mert a `lastPingAction` egy következő ping után felülíródhat.
 */
watch(
  () => store.resetSeq,
  () => {
    if (store.resetEventId == null || String(store.resetEventId) !== eventId.value) return;
    forgetLocalTeam();
    submitFailed.value = 0;
    mosaicBusy.value = false;
    resetMosaicQuestion();
    idleScreen.value = '';
    lastBreak.value = null;
    void syncMascotPackForTeam(null, { resetReason: 'store-reset' });
    /* A játékos EventUser sora megszűnt: nincs mit lekérdezni (a GET 401 / 403 lenne), a játékos a gombbal csatlakozik. */
    if (resetRemovesViewer.value) {
      resetRejoin.value = true;
      return;
    }
    void refreshLobby('reset');
  }
);

watch(
  () => store.pingAt,
  () => {
    if (store.lastPingEventId != null && String(store.lastPingEventId) !== eventId.value) return;
    const action = store.lastPingAction;
    if (action === 'Op.ClearTeamMembers') {
      /* A kvízmester mindenkit kiléptetett: a helyi csapat-emlék is törlődik, a játékos újra csapatot választ. */
      forgetLocalTeam();
      return;
    }
    if (action === 'Op.StartExtraQuestion' || action === 'Op.StartExtra') {
      resetMosaicQuestion();
      return;
    }
    if (action === 'Op.MosaicBuzz') {
      lastMosaicBuzzAt = Date.now();
      const buzz = store.lastBuzz;
      mosaicTrace('player buzz ping handled', {
        eqId: buzz?.eqId ?? null,
        stateVersion: buzz?.stateVersion ?? null,
        nickname: store.lastPingNickname,
        teamName: store.lastPingTeamName,
        pingReceivedAt: buzz?.receivedAt ?? null,
        sinceOwnSendMs: ownBuzzSentAt ? Date.now() - ownBuzzSentAt : null,
      });
      freezeMosaicClock(store.lastPingLeftMs != null ? store.lastPingLeftMs / 1000 : null);
      const teamId = resolvePingTeamId();
      if (teamId != null && mosaicOutTeamIds.value.includes(teamId)) return;
      if (mosaicTipTeamId.value == null) {
        mosaicTipTeamId.value = teamId;
        mosaicTipUserId.value = store.lastPingEventUserId;
      }
      return;
    }
    if (action === 'Op.CastDisplay') {
      const outIds = game.value.live.MosaicOutTeamIds || [];
      if (!store.lastPingHold && store.lastPingClockPhase === 'play' && !outIds.length) {
        resetMosaicQuestion();
        return;
      }
      const readingCast = store.lastPingClockPhase === 'read';
      if ((store.lastPingHold && !readingCast) || store.lastPingClockPhase === 'paused') {
        freezeMosaicClock(store.lastPingLeftMs != null ? store.lastPingLeftMs / 1000 : null);
        if (mosaicTipTeamId.value == null) {
          mosaicTipTeamId.value = resolvePingTeamId();
          mosaicTipUserId.value = store.lastPingEventUserId;
        }
      }
      mosaicOutTeamIds.value = [...outIds];
      if (!outIds.length) mosaicOutTeamNames.value = [];
      /* Rossz tipp után a QM „play” Castja (a bővített ping hordozza a fázist) oldja a holdot, a kiesett csapat listájával. */
      if (!store.lastPingHold && store.lastPingClockPhase === 'play') releaseMosaicHoldIfPlaying();
      return;
    }
    if (action === 'Op.PauseQuestion') {
      if (store.lastPingHold) {
        freezeMosaicClock(store.lastPingLeftMs != null ? store.lastPingLeftMs / 1000 : null);
      } else if (mosaicTipTeamId.value == null) {
        resumeMosaicClock(store.lastPingLeftMs != null ? store.lastPingLeftMs / 1000 : null);
      }
      return;
    }
    if (action === 'Op.MosaicJudge') {
      const correct = store.lastPingCorrectFlg === true;
      /* A tartott tippelő a reset előtt még ismert: ha a ping nem hordoz csapatot, ebből azonosítjuk. */
      const heldTeamId = mosaicTipTeamId.value;
      const heldUserId = mosaicTipUserId.value;
      const teamId = resolvePingTeamId() ?? heldTeamId;
      const row = focusedQuestion.value;
      const mine =
        (myTeamId.value != null && teamId != null && teamId === myTeamId.value) ||
        (store.lastPingEventUserId != null && store.lastPingEventUserId === eventUserId.value) ||
        (teamId == null && heldUserId != null && heldUserId === eventUserId.value);
      console.info('[OP mosaic]', {
        step: 'judge ping',
        correct,
        teamId,
        teamName: store.lastPingTeamName,
        mine,
        eqId: row?.id ?? null,
        status: row ? questionStatusOf(row) : null,
      });
      if (correct) {
        resetMosaicQuestion();
        mosaicDecidedEqId.value = row?.id ?? null;
      } else {
        markTeamOut(teamId, store.lastPingTeamName);
        resumeMosaicClock(store.lastPingLeftMs != null ? store.lastPingLeftMs / 1000 : null);
      }
      /* Csak a döntéssel érintett (tippelő) csapat kap eredmény-zárat: helyes → „Helyes válasz!”, helytelen →
         „Helytelen válasz”. A sorrend a Stop pinghez képest tetszőleges: a zár felülírja az esetleges korábbit,
         Mozaiknál pedig skip zár egyáltalán nem készül. */
      if (mine && row && isMosaicQuestion(row)) {
        armResultLock(row.id, correct ? 'ok' : 'bad');
      }
    }
  }
);

watch(
  () => store.pingAt,
  () => {
    if (store.lastPingEventId != null && String(store.lastPingEventId) !== eventId.value) return;
    /* A kérdés-pingek (indítás, óra, szünet, lezárás, léptetés, szünet-képernyő) nem indítanak 3 GET-es láncot
       (`/event/join/{uid}`, `/op/current`, `/op/event/{id}`): a kérdést és az órát a ping viszi, a store pedig
       maga tölt egy `/op/event/{id}`-t (összevonva, jitterrel). A beküldésszámláló ping (SubmitAnswer) sem érinti a
       lobbyt. A lánc marad: csapat / kapcsolat / reset változás, újracsatlakozás, resync, váróterem-képernyők. */
    if (
      store.lastPingAction === 'Op.MosaicBuzz' ||
      store.lastPingAction === 'Op.PauseQuestion' ||
      store.lastPingAction === 'Op.MosaicJudge' ||
      store.lastPingAction === 'Op.CastDisplay' ||
      store.lastPingAction === 'Op.React' ||
      store.lastPingAction === 'Op.Presence' ||
      store.lastPingAction === 'Op.StartQuestion' ||
      store.lastPingAction === 'Op.StartClock' ||
      store.lastPingAction === 'Op.StopQuestion' ||
      store.lastPingAction === 'Op.NextQuestion' ||
      store.lastPingAction === 'Op.ReopenQuestion' ||
      store.lastPingAction === 'Op.ShowInterlude' ||
      store.lastPingAction === 'Op.SubmitAnswer'
    ) {
      return;
    }
    if (lobbyInFlight) {
      opTrace('refreshLobby dropped (lobbyInFlight)', {
        eventId: eventId.value,
        reason: `ping ${store.lastPingAction}`,
      });
      return;
    }
    void refreshLobby(`ping ${store.lastPingAction}`);
  }
);

watch(showQuestionStage, (on, was) => {
  if (was && !on) void refreshLobby('question stage closed');
});

watch(
  teamKey,
  (key) => {
    if (!key) return;
    localTeamId.value = nullableNumericId(localStorage.getItem(key));
  },
  { immediate: true }
);

async function refreshLobby(reason = 'direct') {
  /* Reset után nincs tagság: nem pingeljük a szervert (nincs újrapróbálás, nincs hibaspam). */
  if (resetRejoin.value) return;
  if (lobbyInFlight) {
    opTrace('refreshLobby dropped (lobbyInFlight)', { eventId: eventId.value, reason });
    return;
  }
  lobbyInFlight = true;
  const lobbyT0 = opTrace('refreshLobby start', { eventId: eventId.value, reason });
  let stepAt = lobbyT0;
  const lobbyStep = (step: string, extra: Record<string, unknown> = {}) => {
    const now = Date.now();
    opTrace(`refreshLobby ${step}`, { eventId: eventId.value, reason, stepMs: now - stepAt, totalMs: now - lobbyT0, ...extra });
    stepAt = now;
  };
  try {
    const uid = pickEventUid(dbEvent.value);
    if (uid) {
      try {
        const preview = await fetchEventJoinPreview(uid);
        lobbyStep('join preview done');
        if (preview.EventStatusName) {
          remoteStatusName.value = preview.EventStatusName;
          if (numericEventId.value != null) {
            eventStore.applyOpLiveStatus({
              eventId: numericEventId.value,
              title: preview.Title,
              statusName: preview.EventStatusName,
              statusId: null,
            });
          }
        }
      } catch {
        /* a join preview opcionális */
      }
    }
    try {
      const current = await fetchOpCurrent();
      lobbyStep('op current done');
      if (current && String(current.eventId) === eventId.value) {
        remoteStatusName.value = current.statusName || remoteStatusName.value;
        await applyFetchedOpCurrent(current);
      }
    } catch {
      /* a státusz a store-ból marad */
    }
    try {
      await store.loadGame(eventId.value);
      accessDenied.value = null;
      lobbyStep('loadGame done');
    } catch (error) {
      const status = (error as { response?: { status?: unknown } } | null)?.response?.status;
      if (status === 401 || status === 403) accessDenied.value = status;
      lobbyStep('loadGame failed', { status: status ?? null });
      /* egyéb hibánál a váróterem státusz-szöveggel akkor is kell */
    }
  } finally {
    lobbyInFlight = false;
    lobbyStep('end');
  }
}

async function onSubmitted(payload: Record<string, unknown>) {
  const q = focusedQuestion.value;
  if (!q || numericEventId.value == null) return;
  /* Mozaiknál nincs szöveges beküldés: a tipp az Op.MosaicBuzz, a döntés az Op.MosaicJudge. */
  if (isMosaicQuestion(q)) return;
  if (questionStatusOf(q) !== 'active') return;
  if (q.ExtraGameId ? clockPaused.value : quizReading.value || answerPaused.value) return;
  const live = game.value.live;
  if (q.ExtraGameId && live.ActiveExtraQuestionID != null && q.id !== live.ActiveExtraQuestionID) return;
  if (!q.ExtraGameId && live.ActiveEventQuestionID != null && q.id !== live.ActiveEventQuestionID) return;
  const cap = Math.max(1, questionWindowSec(q) || 20) * 1000;
  const serverStarted = q.ExtraGameId ? startedAtMs.value : answerStartedMs.value;
  const started = serverStarted ?? clockAt.value;
  /* Szerver-időbélyegtől számolt eltelt idő a szerver szerinti „most”-tal (eltolás-kompenzált). */
  const nowForElapsed = serverStarted != null ? Date.now() + store.serverOffsetMs : Date.now();
  const elapsed = Math.max(0, nowForElapsed - (started ?? nowForElapsed));
  const eqId = q.id;
  /* Az első beküldés végleges: egyszer már beküldött (vagy a szerver szerint már beküldött) kérdésre nincs újabb küldés. */
  if (submittedEqIds.value.has(eqId) || hasResultLock()) return;
  const nextSubmitted = new Set(submittedEqIds.value);
  nextSubmitted.add(eqId);
  submittedEqIds.value = nextSubmitted;
  /* A szerver az egyetlen igazság, és az eredményt csak a kérdés lezárása után adja (OpLive.MyAnswer*):
     beküldés után semleges „Elküldve” (pending zár), a HTTP-válaszból nem állítunk jó/rossz ítéletet. */
  armResultLock(eqId, 'pending');
  try {
    await submitOpAnswer(numericEventId.value, {
      eventQuestionId: eqId,
      items: buildOpAnswerItems(q, payload),
      elapsedMs: Math.min(cap, Math.max(0, elapsed)),
      extra: Boolean(q.ExtraGameId),
    });
  } catch (error) {
    if (readOpErrorCode(error) === 'ALREADY_ANSWERED') {
      /* A szerver már fogadott választ erre a kérdésre: marad az „Elküldve” állapot, az eredmény lezáráskor jön. */
      markAlreadySubmitted(eqId);
      return;
    }
    submitFailed.value += 1;
    if (resultLock.value?.eventQuestionId === eqId) clearResultLock();
    else {
      const roll = new Set(submittedEqIds.value);
      roll.delete(eqId);
      submittedEqIds.value = roll;
    }
  }
}

async function onBuzz() {
  if (numericEventId.value == null || !mosaicCanTip.value || mosaicOut.value) return;
  mosaicBusy.value = true;
  lastMosaicBuzzAt = Date.now();
  const leftMs = Math.round(remainingSec.value * 1000);
  const traceEqId = focusedQuestion.value?.id ?? null;
  const traceNickname = nickname.value;
  const t0 = mosaicTrace('buzz send (t0)', {
    eqId: traceEqId,
    nickname: traceNickname,
    teamName: myTeam.value?.Name || '',
    leftMs,
  });
  ownBuzzSentAt = t0;
  try {
    const response = await mosaicBuzzOp(numericEventId.value, traceEqId, {
      leftMs,
      teamId: myTeamId.value,
      teamName: myTeam.value?.Name || '',
      nickname: traceNickname,
      eventUserId: eventUserId.value,
    });
    const responseBody =
      response && typeof response === 'object' ? (response as Record<string, unknown>) : null;
    mosaicTrace('buzz http response', {
      eqId: mosaicTraceEqId(responseBody) ?? traceEqId,
      stateVersion: mosaicTraceStateVersion(responseBody),
      nickname: traceNickname,
      t0,
      httpMs: Date.now() - t0,
    });
    /* A BE az első érvényes tippet fogadja el, a többit csendben eldobja (válasz mindkét esetben sikeres).
       Nyertest nem feltételezünk: az Op.MosaicBuzz ping jelzi, ki nyert. Ha a ping nem jön, a GET dönt. */
    if (mosaicTipTeamId.value == null) {
      await new Promise((resolve) => window.setTimeout(resolve, 800));
      if (mosaicTipTeamId.value == null && numericEventId.value != null) {
        await store.loadGame(String(numericEventId.value)).catch(() => undefined);
      }
    }
  } catch {
    mosaicTrace('buzz http error', { eqId: traceEqId, nickname: traceNickname, t0, httpMs: Date.now() - t0 });
    if (mosaicTipTeamId.value == null) resetMosaicHold();
  } finally {
    mosaicBusy.value = false;
  }
}

function onReacted(glyph: string) {
  if (numericEventId.value == null) return;
  void reactOp(numericEventId.value, glyph).catch(() => {
    /* a TV ping nélkül is megjeleníti a gombot; ne dobjuk a kérdést */
  });
}

async function onLeaveTeam() {
  if (leaving.value || joining.value || numericEventId.value == null) return;
  if (questionStatusOf(focusedQuestion.value) === 'active') {
    joinError.value = 'A kérdés alatt nem válthatsz csapatot.';
    return;
  }
  leaving.value = true;
  joinError.value = '';
  try {
    await leaveOpTeam(numericEventId.value);
    localTeamId.value = null;
    if (teamKey.value) localStorage.removeItem(teamKey.value);
    mascotPackTeamKey.value = '';
    mascotPack.resetPack('team-change');
    store.dropOwnTeam(eventId.value, eventUserId.value);
    await store.loadGame(eventId.value);
  } catch (error) {
    joinError.value = readAxiosErrorMessage(error, 'A csapatváltás nem sikerült.');
  } finally {
    leaving.value = false;
  }
}

async function onJoinTeam(teamId: number) {
  if (joining.value || numericEventId.value == null) return;
  if (myTeamId.value != null && myTeamId.value !== teamId) return;
  if (myTeamId.value === teamId) return;
  joining.value = true;
  joinError.value = '';
  const team = lobbyTeams.value.find((row) => row.id === teamId);
  const packTask = team
    ? syncMascotPackForTeam(team)
    : Promise.resolve();
  try {
    await joinOpTeam(numericEventId.value, teamId, team?.KabalaID);
    localTeamId.value = teamId;
    if (teamKey.value) localStorage.setItem(teamKey.value, String(teamId));
    await store.loadGame(eventId.value);
    await packTask;
  } catch (error) {
    joinError.value = readAxiosErrorMessage(error, 'A csapathoz csatlakozás nem sikerült.');
    mascotPackTeamKey.value = '';
    mascotPack.resetPack('team-change');
  } finally {
    joining.value = false;
  }
}
/* Belépéskor teljes betöltés (kérdések megoldással), utána a GET csak az állapotot kéri (`?scope=live`). */
store.startPlayerSync(eventId.value);
useOpWakeLock();
const { resyncNow } = useOpLiveResync(
  numericEventId,
  () => {
    /* Újracsatlakozás / csend után biztosan teljes szinkron, hogy a lokális kérdéslista friss legyen. */
    store.resetFullSync(eventId.value);
    return refreshLobby('resync');
  },
  {
    blocked: () => rejoinNeeded.value,
    quietMs: () => (showQuestionStage.value ? 10_000 : 30_000),
  }
);

const connBusy = ref(false);
const connActionsOpen = ref(false);

/**
 * Nincs automatikus „zombi” / stale UI: váróteremben és kérdés közben is normális a ping-csend
 * (a WebSocket keep-alive nem növeli a pingAt-ot). A useOpLiveResync quiet GET továbbra is fut háttérben.
 */
const connState = computed<'live' | 'reconnecting' | 'offline'>(() => {
  if (rejoinNeeded.value) return 'offline';
  const state = eventLiveState.value;
  const id = numericEventId.value;
  if (state === 'live' && id != null && eventLiveJoinedId.value !== id) return 'reconnecting';
  return state;
});

const connLabel = computed(() => {
  if (connState.value === 'live') return 'Csatlakozva';
  if (connState.value === 'reconnecting') return 'Újracsatlakozás…';
  return 'Nincs kapcsolat';
});

/** Élő hub + join: kompakt zöld sáv. Egyébként nagy CTA (kivéve ha a panel már „újra belépés” állapotban van). */
const showConnCta = computed(
  () => connState.value !== 'live' && !rejoinNeeded.value
);

watch(connState, (s) => {
  if (s !== 'live') connActionsOpen.value = false;
});

async function reconnectLive() {
  if (connBusy.value || resetRejoin.value || rejoinNeeded.value) return;
  connBusy.value = true;
  try {
    resyncNow('conn-banner');
    await signalRService.resumeFromForeground({ fromNative: true });
    const join = resolveEventLiveJoin(eventId.value, enteredRole.value, route);
    if (join && connState.value !== 'live') {
      await connectToEventLive(join);
    }
  } catch {
    /* a következő resync / watchdog újra próbálja */
  } finally {
    connBusy.value = false;
  }
}

/**
 * Újracsatlakozás a meglévő belépési folyamattal (nincs új backend hívás, automatikus join sincs):
 * - OP eszköz-token (becenév): `/olimpub/join` (OlimPub JoinPage: `resumeOpDevice` / `joinOpDevice` → `POST /auth/device-join`),
 * - bejelentkezett játékos: `/join/:eventUid` (JoinPage: `joinEventByUid` → `POST /event/join` → `EJ.spJoinEvent`).
 */
function rejoin() {
  if (!isDeviceUser.value) {
    const uid = pickEventUid(dbEvent.value);
    if (uid) {
      void router.push(eventJoinPath(uid));
      return;
    }
  }
  void router.push({ name: 'olimpub-join' });
}

watch(
  () => String(dbEvent.value?.EventStatusID ?? ''),
  (next, prev) => {
    if (prev && next && next !== prev) void refreshLobby('event status changed');
  }
);

watch(
  () => [myTeamId.value, store.kabalas.length, joining.value] as const,
  ([teamId, kabalaCount, isJoining]) => {
    if (isJoining || teamId == null) return;
    const team = myTeam.value;
    if (!team) return;
    if (team.KabalaID != null && kabalaCount === 0) return;
    void syncMascotPackForTeam(team);
  },
  { immediate: true }
);

onMounted(() => {
  /* Telefon: a ping utáni GET 0–400 ms véletlen késleltetést kap, hogy az 50–100 telefon ne ugyanabban a ms-ben kérdezzen. */
  store.setPingReloadJitter(400);
  void store.loadMaster(true);
  void refreshLobby('mounted');
  tick = window.setInterval(() => {
    nowMs.value = Date.now();
  }, 200);
});

/** Időmérés: mikor és honnan (ping / GET) látta először ez a telefon a futó kérdést. */
watch(
  () => (showQuestionStage.value ? focusedQuestion.value?.id ?? null : null),
  (id) => {
    if (id == null) return;
    const live = game.value.live;
    opTrace('player question shown', {
      eventId: eventId.value,
      eventQuestionId: id,
      stateVersion: live.StateVersion || null,
      source: store.questionSources[String(id)] ?? 'unknown',
      lastPingAction: store.lastPingAction || null,
      answerStartedAtUtc: live.AnswerStartedAtUtc,
      clockPaused: live.ClockPaused,
      reading: quizReading.value,
    });
  },
  { immediate: true }
);

/* Ha a kérdés aktív, de a telefon még nem tud kirajzolni (a GET késve vagy üresen jött, a StartClock ping pedig nem tölt újra),
   addig kérdezzük újra a szervert, amíg a kérdés meg nem jelenik. */
let gapTimer: number | null = null;

function stopGapPolling() {
  if (gapTimer != null) window.clearInterval(gapTimer);
  gapTimer = null;
}

watch(
  inQuestionGap,
  (gap) => {
    stopGapPolling();
    if (!gap) return;
    let tries = 0;
    gapTimer = window.setInterval(() => {
      tries += 1;
      if (!inQuestionGap.value || tries > 20) {
        stopGapPolling();
        return;
      }
      /* Ha a kérdés itt azért nem rajzolható ki, mert a sor hiányzik a helyi listából, a teljes betöltés hozza meg. */
      store.resetFullSync(String(numericEventId.value));
      void store.loadGame(String(numericEventId.value)).catch(() => undefined);
    }, 700);
  },
  { immediate: true }
);

onUnmounted(() => {
  if (tick != null) window.clearInterval(tick);
  stopGapPolling();
  store.setPingReloadJitter(0);
  verdictResolveUnmounted = true;
  cancelVerdictResolve();
  store.stopPlayerSync(eventId.value);
});
</script>

<style scoped>
.op-player-page {
  padding: 0;
  min-height: 100vh;
  background: var(--op-page);
}

.op-player-top {
  position: sticky;
  top: 0;
  z-index: 24;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 8px;
  padding: calc(6px + env(safe-area-inset-top, 0px)) 12px 8px;
  pointer-events: none;
}

.op-player-top > * {
  pointer-events: auto;
}

.op-player-top__row {
  display: flex;
  flex-wrap: nowrap;
  align-items: center;
  gap: 8px 10px;
  min-width: 0;
}

.op-player-top__conn {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 6px;
  flex: none;
  max-width: 100%;
}

.op-player-top__row .op-live-conn__chip {
  flex: none;
}

.op-player-top__row .op-mascot-chip {
  flex: 1 1 auto;
  min-width: 0;
  max-width: 100%;
}

.op-player-top__role {
  align-self: flex-start;
}

.op-live-conn {
  width: 100%;
}

.op-live-conn__chip {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 4px 12px;
  border-radius: 999px;
  background: rgba(52, 211, 153, 0.16);
  color: #6ee7b7;
  font-size: 0.78rem;
  font-weight: 750;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.35);
}

.op-live-conn__chip--tap {
  margin: 0;
  border: 0;
  cursor: pointer;
  min-height: 44px;
  padding: 8px 14px;
  font: inherit;
  text-align: left;
}

.op-live-conn__chip--tap:hover {
  background: rgba(52, 211, 153, 0.22);
}

.op-live-conn__chip--tap[aria-expanded='true'] {
  background: rgba(52, 211, 153, 0.24);
}

.op-live-conn__action {
  min-height: 48px;
  padding: 0 14px;
  border: 1px solid rgba(110, 231, 183, 0.35);
  border-radius: 12px;
  background: rgba(255, 255, 255, 0.1);
  color: #a7f3d0;
  font-size: 0.95rem;
  font-weight: 800;
  cursor: pointer;
}

.op-live-conn__action:disabled {
  opacity: 0.85;
  cursor: wait;
}

.op-live-conn__cta {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 8px;
  width: 100%;
  margin: 0;
  padding: 12px 14px 14px;
  border: 1px solid transparent;
  border-radius: 14px;
  text-align: left;
  cursor: pointer;
  font: inherit;
  box-shadow: 0 8px 28px rgba(0, 0, 0, 0.45);
}

.op-live-conn__cta:disabled {
  opacity: 0.85;
  cursor: wait;
}

.op-live-conn.is-reconnecting .op-live-conn__cta {
  background: rgba(250, 204, 21, 0.12);
  border-color: rgba(253, 224, 71, 0.35);
  color: #fde047;
}

.op-live-conn.is-offline .op-live-conn__cta {
  background: rgba(251, 113, 133, 0.14);
  border-color: rgba(253, 164, 175, 0.4);
  color: #fda4af;
}

.op-live-conn__row {
  display: flex;
  align-items: center;
  gap: 10px;
}

.op-live-conn__dot {
  flex: none;
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: currentColor;
}

.op-live-conn.is-reconnecting .op-live-conn__dot {
  animation: op-conn-pulse 1.1s ease-in-out infinite;
}

.op-live-conn__label {
  font-size: 0.95rem;
  font-weight: 800;
  letter-spacing: 0.02em;
}

.op-live-conn__hint {
  font-size: 0.82rem;
  font-weight: 500;
  line-height: 1.35;
  opacity: 0.92;
}

.op-live-conn__btn {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 48px;
  margin-top: 2px;
  padding: 0 16px;
  border-radius: 12px;
  background: rgba(255, 255, 255, 0.14);
  color: inherit;
  font-size: 1rem;
  font-weight: 800;
}

@keyframes op-conn-pulse {
  50% {
    opacity: 0.35;
  }
}

@media (prefers-reduced-motion: reduce) {
  .op-live-conn.is-reconnecting .op-live-conn__dot {
    animation: none;
  }
}

.op-player-page :deep(.op-play) {
  min-height: 100vh;
  border-radius: 0;
}

.op-glow.is-stage {
  background:
    radial-gradient(ellipse 78% 52% at 50% 36%, rgba(245, 185, 66, 0.26), transparent 58%),
    radial-gradient(circle at 50% 92%, rgba(245, 185, 66, 0.1), transparent 42%),
    radial-gradient(circle at 88% 12%, rgba(245, 185, 66, 0.08), transparent 34%);
}

.op-inner.is-wait {
  padding-top: 0.75rem;
}

.manage-panel {
  position: relative;
  overflow: hidden;
  background: var(--op-panel);
  backdrop-filter: blur(18px);
  border: 1px solid rgba(245, 185, 66, 0.18);
  border-radius: var(--op-radius);
  padding: 16px 16px 18px;
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.35), 0 0 40px rgba(245, 185, 66, 0.06);
  margin-bottom: 16px;
}

.manage-panel__brand {
  display: flex;
  justify-content: center;
  margin: 4px 0 10px;
}

.manage-panel__brand img {
  height: 72px;
  width: auto;
  max-width: 380px;
  object-fit: contain;
  background: transparent;
}

.manage-panel__title {
  margin: 0;
  font-size: 1.35rem;
  font-weight: 800;
  line-height: 1.25;
  color: var(--op-cream);
  text-align: center;
}

.op-player-denied {
  display: grid;
  justify-items: center;
  gap: 8px;
  padding: 24px 20px;
  background: var(--op-panel);
  border: 1px solid rgba(251, 113, 133, 0.28);
  border-radius: var(--op-radius);
  color: #fb7185;
  text-align: center;
}

.op-player-denied__title {
  margin: 0;
  font-size: 1.15rem;
  font-weight: 800;
  color: var(--op-cream);
}

.op-player-denied__text {
  margin: 0;
  color: #cbd5e1;
  line-height: 1.4;
}

.op-player-denied.is-reset {
  gap: 10px;
  padding: 32px 20px calc(28px + env(safe-area-inset-bottom, 0px));
  border-color: rgba(245, 185, 66, 0.4);
  color: var(--op-gold, #f5b942);
}

.op-player-denied.is-reset .op-player-denied__title {
  font-size: 1.35rem;
}

.op-player-denied.is-reset .op-player-denied__btn {
  width: 100%;
  max-width: 320px;
  min-height: 56px;
  margin-top: 14px;
  font-size: 1.1rem;
}

.op-player-denied__btn {
  min-height: 44px;
  margin-top: 8px;
  padding: 10px 22px;
  border: 0;
  border-radius: 9999px;
  background: #f5b942;
  color: #120c18;
  font-weight: 800;
  cursor: pointer;
}
</style>
