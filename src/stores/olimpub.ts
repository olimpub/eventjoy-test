import { defineStore } from 'pinia';
import { isNoOptionsType, isOpTextType } from 'src/modules/olimpub/constants';
import { castTipFields } from 'src/modules/olimpub/opDisplayChannel';
import {
  mosaicTrace,
  mosaicTraceEqId,
  mosaicTraceLiveEqId,
  mosaicTraceServerAt,
  mosaicTraceStateVersion,
} from 'src/modules/olimpub/opMosaicTrace';
import {
  getServerOffsetMs,
  noteServerUtc,
  opClockEndsAtMs,
  parseServerUtcMs,
} from 'src/modules/olimpub/opClock';
import {
  opTrace,
  opTraceEventQuestionId,
  opTraceServerToClientMs,
  opTraceStateVersion,
} from 'src/modules/olimpub/opTrace';
import {
  fetchOpEvent,
  fetchOpMaster,
  fetchOpQuestions,
} from 'src/modules/olimpub/opApi';
import {
  emptyOpLive,
  normalizeOpEventQuestions,
  opLiveQuestionStatus,
  sameOpLiveQuestion,
  type OpCatalogItem,
  type OpEventQuestion,
  type OpEventSettings,
  type OpLiveState,
  type OpPenalty,
  type OpRepoQuestion,
  type OpRound,
  type OpTeam,
  type OpTeamMember,
} from 'src/modules/olimpub/opData';

export interface OpGameState {
  rounds: OpRound[];
  questions: OpEventQuestion[];
  teams: OpTeam[];
  teamMembers: OpTeamMember[];
  penalties: OpPenalty[];
  live: OpLiveState;
  repoQuestions: OpRepoQuestion[];
  loadedAt: number;
  displayCast: Record<string, unknown> | null;
}

const emptyLive = (): OpLiveState => emptyOpLive();

const pingReloadTimers = new Map<string, number>();
const versionReloadTimers = new Map<string, number>();
const loadInflight = new Map<string, { dirty: boolean; promise: Promise<unknown> }>();
/** Játékos nézetben nyitott események, és amelyiknél a teljes (kérdéses) betöltés már megtörtént. */
const playerSync = new Set<string>();
const fullSynced = new Set<string>();
const recentPingKeys: { key: string; at: number }[] = [];

/**
 * Könnyű (`?scope=live`) válasznál a kérdéssorok helyben maradnak, ezért a státuszukat az élő állapotból frissítjük:
 * az aktív/lezárt kérdés a `QuestionStatus` szerint, a korábban aktív, de már nem aktív sor pedig `stopped`.
 */
function syncLocalQuestionStatuses(rows: OpEventQuestion[], live: OpLiveState): OpEventQuestion[] {
  const lower = (value: unknown) => String(value || '').toLowerCase();
  const mainId = live.ActiveEventQuestionID;
  const mainStatus = lower(live.QuestionStatus);
  const extraId = live.ActiveExtraQuestionID;
  const extraStatus = lower(live.ExtraQuestionStatus);
  return rows.map((row) => {
    const current = lower(row.StatusCode);
    const liveStatus = row.id === mainId ? mainStatus : row.id === extraId ? extraStatus : '';
    if ((liveStatus === 'active' || liveStatus === 'stopped') && current !== liveStatus) {
      return { ...row, StatusCode: liveStatus };
    }
    if (current === 'active' && row.id !== mainId && row.id !== extraId) {
      return { ...row, StatusCode: 'stopped' };
    }
    return row;
  });
}

function pingStrings(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => {
      if (typeof item === 'string') return item.trim();
      if (!item || typeof item !== 'object') return '';
      const row = item as Record<string, unknown>;
      return String(row.Text ?? row.text ?? row.Value ?? row.value ?? row.Name ?? row.name ?? '').trim();
    })
    .filter(Boolean);
}

function optionalCount(value: unknown): number | null {
  if (value == null || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function isPlayerFace(face: string) {
  return face === 'idle' || face === 'lobby' || face === 'results';
}

function isOpStartAction(action: string) {
  return (
    action === 'Op.StartQuestion' ||
    action === 'Op.StartExtraQuestion' ||
    action === 'Op.NextQuestion' ||
    action === 'Op.ReopenQuestion'
  );
}

function pingKey(eventId: number | string | null, action: string, body: Record<string, unknown>) {
  return [
    eventId ?? '',
    action,
    body.Glyph ?? body.glyph ?? '',
    body.AnswerCount ?? body.answerCount ?? body.SubmittedCount ?? '',
    body.EventUserID ?? body.eventUserID ?? body.UserID ?? '',
    body.TeamID ?? body.teamId ?? body.TeamId ?? '',
    body.Nickname ?? body.nickname ?? '',
    body.Hold ?? body.hold ?? '',
    body.Face ?? body.face ?? '',
    /* Két azonos kulcsú, de eltérő tartalmú ping egyike se vesszen el: verzió, óra-fázis, kérdés, tippelő. */
    body.StateVersion ?? body.stateVersion ?? '',
    body.ClockPhase ?? body.clockPhase ?? '',
    body.EventQuestionID ?? body.EventQuestionId ?? body.ExtraQuestionID ?? body.QuestionID ?? body.QuestionId ?? '',
    body.TipName ?? body.tipName ?? body.MosaicTipName ?? '',
  ].join('|');
}

/** A kérdés / óra állapotát író pingek: ezeknél a régebbi StateVersion-ű (elkésett) üzenetet eldobjuk. */
function isClockOrQuestionAction(action: string) {
  return (
    isOpStartAction(action) ||
    action === 'Op.StartClock' ||
    action === 'Op.PauseQuestion' ||
    action === 'Op.StopQuestion' ||
    action === 'Op.StopExtraQuestion'
  );
}

/** A sorrendhelyes feldolgozáshoz: a kérdés / óra pingek külön, sorszámozott naplóba is kerülnek. */
export interface OpPingEntry {
  seq: number;
  eventId: number | null;
  action: string;
  body: Record<string, unknown>;
  hold: boolean | null;
  leftMs: number | null;
  stateVersion: number | null;
  receivedAt: number;
}

const PING_LOG_MAX = 40;
const pingLog: OpPingEntry[] = [];
let pingSeqCounter = 0;
/** A pingből épített kérdés után a GET csak tartalék; a telefonoknál véletlen késleltetést kap (nem egyszerre kérdez mindenki). */
let pingReloadJitterMs = 0;

function isDuplicatePing(key: string) {
  const now = Date.now();
  const windowMs = 150;
  while (recentPingKeys.length && now - (recentPingKeys[0]?.at || 0) > windowMs) {
    recentPingKeys.shift();
  }
  if (recentPingKeys.some((row) => row.key === key && now - row.at < windowMs)) return true;
  recentPingKeys.push({ key, at: now });
  return false;
}

export const useOlimpubStore = defineStore('olimpub', {
  state: () => ({
    kabalas: [] as OpCatalogItem[],
    topics: [] as OpCatalogItem[],
    masterLoaded: false,
    eventSettings: [] as OpEventSettings[],
    games: {} as Record<string, OpGameState>,
    pingAt: 0,
    /** Az Op.MosaicBuzz saját számlálója: a pingAt egyetlen helyet jelez, két egyidejű ping közül az egyik elveszne. */
    buzzSeq: 0,
    lastBuzz: null as {
      eventId: number | null;
      nickname: string;
      teamName: string;
      teamId: number | null;
      eventUserId: number | null;
      leftMs: number | null;
      /** Időmérés (csak naplózáshoz): a ping érkezése (Date.now()), kérdés-azonosító, StateVersion, szerver időbélyeg. */
      receivedAt?: number;
      eqId?: number | null;
      /** Honnan van az `eqId`: a ping törzséből, vagy (ha ott nincs) az élő állapotból (ActiveExtraQuestionID / ActiveEventQuestionID). */
      eqIdSource?: 'ping' | 'live' | null;
      stateVersion?: number | null;
      serverAt?: number | null;
    } | null,
    lastPingAction: '',
    lastPingEventId: null as number | null,
    lastPingGlyph: '',
    lastPingAnswerCount: null as number | null,
    lastPingRosterCount: null as number | null,
    lastPingHold: null as boolean | null,
    lastPingLeftMs: null as number | null,
    lastPingTeamId: null as number | null,
    lastPingTeamName: '',
    lastPingNickname: '',
    lastPingFace: '',
    lastPingClockPhase: '',
    lastPingCorrectFlg: null as boolean | null,
    lastPingEventUserId: null as number | null,
    lastPingCast: null as Record<string, unknown> | null,
    /** POST /api/signalr/join ServerUtcNow. */
    serverUtcNow: '',
    /**
     * `serverUtcNow - Date.now()` (ms): a legkisebb késésű minták mediánja (`opClock.ts`). A szerver-időbélyegből
     * helyi időt `serverMs - serverOffsetMs` ad. 0, amíg nincs egyetlen `ServerUtcNow` minta sem (régi pingek).
     */
    serverOffsetMs: 0,
    /** Minden (nem duplikált) ping növeli; a `pingAt` mellett egyedi, két azonos ms-es ping sem olvad össze. */
    pingSeq: 0,
    /** Op.StartQuestion / NextQuestion / ReopenQuestion / StartExtraQuestion számláló (a `lastPingAction` felülíródhat). */
    startSeq: 0,
    /** Időmérés: honnan jött a kérdés először (`ping` / `GET`), `eventQuestionId` szerint. */
    questionSources: {} as Record<string, 'ping' | 'GET'>,
    /** Op.DisconnectDisplays: a kvízmester leválasztotta a kijelzőt (`null` DisplayID = az összeset). */
    detachSeq: 0,
    detachEventId: null as number | null,
    detachDisplayId: null as number | null,
    /** Op.EventReset: a QM teljes visszaállította az eseményt. Külön számláló, mert a közvetlenül utána érkező
        Op.ConnectionsChanged ping felülírná a `lastPingAction`-t, mielőtt a figyelők lefutnának. */
    resetSeq: 0,
    resetEventId: null as number | null,
    clearedExtraGames: {} as Record<string, string[]>,
  }),
  getters: {
    getSettingsForEvent: (state) => (eventId: number | string) => {
      const numId = Number(eventId);
      return (
        state.eventSettings.find(
          (row) => Number(row.EventID) === numId || String(row.EventID) === String(eventId)
        ) || null
      );
    },
    getGame: (state) => (eventId: number | string): OpGameState => {
      const row = state.games[String(eventId)];
      if (!row) {
        return {
          rounds: [],
          questions: [],
          teams: [],
          teamMembers: [],
          penalties: [],
          live: emptyLive(),
          repoQuestions: [],
          loadedAt: 0,
          displayCast: null,
        };
      }
      return {
        ...row,
        teamMembers: row.teamMembers || [],
        teams: row.teams || [],
        penalties: row.penalties || [],
      };
    },
  },
  actions: {
    replaceSettings(rows: OpEventSettings[]) {
      if (!rows.length) return;
      const next = [...this.eventSettings];
      for (const row of rows) {
        const idx = next.findIndex((item) => String(item.EventID) === String(row.EventID));
        if (idx >= 0) next[idx] = row;
        else next.push(row);
      }
      this.eventSettings = next;
    },
    notePing(eventId: number | string | null, action = '', payload: Record<string, unknown> | null = null) {
      const body = payload && typeof payload === 'object' ? payload : {};
      const pingReceivedAt = Date.now();
      /* Szerveridő-minta: a ping gyökerében lévő ServerUtcNow minden pingnél (duplikátumnál is) frissíti az eltolást. */
      const pingServerMs = parseServerUtcMs(body.ServerUtcNow ?? body.serverUtcNow);
      if (pingServerMs != null) this.noteServerSample(pingServerMs, 'ping', pingReceivedAt);
      const duplicatePing = isDuplicatePing(pingKey(eventId, action, body));
      const incomingVersionEarly = Number(body.StateVersion ?? body.stateVersion);
      const knownVersionEarly =
        eventId != null && eventId !== '' ? this.games[String(eventId)]?.live.StateVersion || 0 : 0;
      const staleClockPing =
        isClockOrQuestionAction(action) &&
        Number.isFinite(incomingVersionEarly) &&
        knownVersionEarly > 0 &&
        incomingVersionEarly < knownVersionEarly;
      if (action !== 'Op.Presence' && action !== 'Op.React') {
        opTrace('ping in', {
          eventId,
          action,
          stateVersion: opTraceStateVersion(body),
          knownStateVersion: knownVersionEarly || null,
          eventQuestionId: opTraceEventQuestionId(body),
          serverUtcNow: String(body.ServerUtcNow ?? body.serverUtcNow ?? '') || null,
          serverToClientMs: opTraceServerToClientMs(body),
          rawClientMinusServerMs: pingServerMs != null ? pingReceivedAt - pingServerMs : null,
          duplicate: duplicatePing,
          stale: staleClockPing,
          answerStartedAtUtc: body.AnswerStartedAtUtc ?? body.answerStartedAtUtc ?? null,
          clockLeftMs: body.ClockLeftMs ?? body.RemainingMs ?? null,
          hold: body.Hold ?? body.hold ?? null,
          clockPhase: body.ClockPhase ?? body.clockPhase ?? null,
        });
      }
      let buzzReceivedAt = 0;
      let buzzServerAt: number | null = null;
      if (action === 'Op.MosaicBuzz') {
        /* Időmérés: a ping megérkezése ezen a kliensen (telefon / kijelző / QM). Az `eqId` + `stateVersion` + `nickname`
           azonosítja ugyanazt a tippet a különböző eszközök konzolján. */
        const server = mosaicTraceServerAt(body);
        buzzServerAt = server?.ms ?? null;
        const liveEqId = eventId != null && eventId !== '' ? mosaicTraceLiveEqId(this.getGame(eventId).live) : null;
        buzzReceivedAt = mosaicTrace('ping Op.MosaicBuzz received', {
          eventId,
          eqId: mosaicTraceEqId(body) ?? liveEqId,
          eqIdSource: mosaicTraceEqId(body) != null ? 'ping' : liveEqId != null ? 'live' : null,
          stateVersion: mosaicTraceStateVersion(body),
          nickname: String(body.Nickname ?? body.nickname ?? ''),
          teamName: String(body.TeamName ?? body.teamName ?? ''),
          duplicate: duplicatePing,
          serverAtKey: server?.key ?? null,
          serverAt: buzzServerAt,
          serverToClientMs: buzzServerAt != null ? Date.now() - buzzServerAt : null,
          bodyKeys: Object.keys(body),
        });
      }
      if (duplicatePing) return;
      if (staleClockPing) {
        /* Elkésett (régebbi StateVersion-ű) kérdés / óra ping: a már ismert újabb állapotot nem írhatja vissza. */
        opTrace('ping dropped (stale StateVersion)', {
          eventId,
          action,
          stateVersion: incomingVersionEarly,
          knownStateVersion: knownVersionEarly,
          eventQuestionId: opTraceEventQuestionId(body),
        });
        return;
      }
      const key = eventId != null && eventId !== '' ? String(eventId) : '';
      /* Mindenkit kiléptettek: a helyi tagok azonnal törlődnek (az üres GET-válasz egyébként nem írná felül őket). */
      if (key && action === 'Op.ClearTeamMembers') this.clearTeamMembers(key);
      if (key && action === 'Op.EventReset') {
        this.applyEventReset(key, Number(body.StateVersion ?? body.stateVersion));
      }
      if (key && action === 'Op.DisconnectDisplays') {
        const displayId = Number(body.DisplayID ?? body.displayID ?? body.DisplayId ?? body.displayId);
        this.detachEventId = Number(eventId);
        this.detachDisplayId = Number.isFinite(displayId) && displayId > 0 ? displayId : null;
        this.detachSeq += 1;
      }
      const prevGame = key ? this.games[key] || this.getGame(eventId as number | string) : null;
      /* Az Op.MosaicBuzz-t a BE már csak az első érvényes tippnél küldi szét; a helyi ClockPaused alapján
         nem dobjuk el (egy beragadt ClockPaused elnyelte a tippet a kvízmesternél). */
      this.pingAt = Math.max(Date.now(), this.pingAt + 1);
      this.lastPingAction = action;
      this.lastPingEventId = eventId != null ? Number(eventId) : null;
      this.lastPingGlyph = String(body.Glyph ?? body.glyph ?? '');
      const answers = optionalCount(
        body.AnswerCount ?? body.answerCount ?? body.SubmittedCount ?? body.submittedCount
      );
      const roster = optionalCount(body.RosterCount ?? body.rosterCount);
      if (isOpStartAction(action)) {
        this.lastPingAnswerCount = 0;
      } else if (answers != null) {
        this.lastPingAnswerCount = Math.max(this.lastPingAnswerCount ?? 0, answers);
      } else if (action === 'Op.SubmitAnswer') {
        this.lastPingAnswerCount = (this.lastPingAnswerCount ?? 0) + 1;
      }
      if (roster != null) this.lastPingRosterCount = roster;
      const clockPhase = String(body.ClockPhase ?? body.clockPhase ?? '').trim().toLowerCase();
      if (action === 'Op.CastDisplay') this.lastPingClockPhase = clockPhase;
      /* A vékony Op.CastDisplay ping nem hordoz TipName kulcsot: az nem írhatja felül a buzz utáni tippelőt. */
      const castTip = action === 'Op.CastDisplay' ? castTipFields(body) : null;
      if (action === 'Op.MosaicBuzz') {
        this.lastPingHold = true;
      } else if (body.Hold != null || body.hold != null || body.ClockHold != null || body.clockHold != null) {
        this.lastPingHold = Boolean(body.Hold ?? body.hold ?? body.ClockHold ?? body.clockHold);
      } else if (action === 'Op.CastDisplay' && (clockPhase === 'paused' || clockPhase === 'read')) {
        this.lastPingHold = true;
      } else if (action === 'Op.CastDisplay' && (clockPhase === 'play' || clockPhase === 'done')) {
        this.lastPingHold = false;
      } else {
        this.lastPingHold = null;
      }
      const left = Number(body.LeftMs ?? body.leftMs ?? body.ClockLeftMs ?? body.clockLeftMs ?? body.RemainingMs);
      this.lastPingLeftMs = Number.isFinite(left) ? left : null;
      {
        /* Sorszámozott ping-napló: az azonos időben érkező pingek közül a figyelők egyiket se veszítsék el. */
        pingSeqCounter += 1;
        pingLog.push({
          seq: pingSeqCounter,
          eventId: eventId != null && eventId !== '' ? Number(eventId) : null,
          action,
          body,
          hold: this.lastPingHold,
          leftMs: this.lastPingLeftMs,
          stateVersion: Number.isFinite(incomingVersionEarly) ? incomingVersionEarly : null,
          receivedAt: pingReceivedAt,
        });
        if (pingLog.length > PING_LOG_MAX) pingLog.splice(0, pingLog.length - PING_LOG_MAX);
        this.pingSeq = pingSeqCounter;
        if (isOpStartAction(action)) this.startSeq += 1;
      }
      const teamId = Number(body.TeamID ?? body.teamId ?? body.TeamId);
      this.lastPingTeamId = Number.isFinite(teamId) && teamId > 0 ? teamId : null;
      this.lastPingTeamName = String(
        body.TeamName ?? body.teamName ?? body.TipTeam ?? body.tipTeam ?? ''
      );
      this.lastPingNickname = String(
        body.Nickname ?? body.nickname ?? body.Name ?? body.name ?? body.TipName ?? body.tipName ?? ''
      );
      const userId = Number(body.EventUserID ?? body.eventUserID ?? body.EventUserId ?? body.UserID);
      this.lastPingEventUserId = Number.isFinite(userId) && userId > 0 ? userId : null;
      if (action === 'Op.MosaicBuzz') {
        const pingEqId = mosaicTraceEqId(body);
        const buzzLiveEqId = pingEqId == null ? mosaicTraceLiveEqId(prevGame?.live) : null;
        this.lastBuzz = {
          eventId: eventId != null ? Number(eventId) : null,
          nickname: this.lastPingNickname,
          teamName: this.lastPingTeamName,
          teamId: this.lastPingTeamId,
          eventUserId: this.lastPingEventUserId,
          leftMs: this.lastPingLeftMs,
          receivedAt: buzzReceivedAt || Date.now(),
          eqId: pingEqId ?? buzzLiveEqId,
          eqIdSource: pingEqId != null ? 'ping' : buzzLiveEqId != null ? 'live' : null,
          stateVersion: mosaicTraceStateVersion(body),
          serverAt: buzzServerAt,
        };
        this.buzzSeq += 1;
      }
      const judged = body.CorrectFlg ?? body.correctFlg ?? body.Correct ?? body.correct;
      if (action === 'Op.MosaicJudge') {
        this.lastPingCorrectFlg =
          judged === true || judged === 1 || judged === '1' || String(judged || '').toLowerCase() === 'true';
      } else if (action === 'Op.MosaicBuzz' || isOpStartAction(action) || action === 'Op.StartExtraQuestion') {
        this.lastPingCorrectFlg = null;
      }
      const face = String(body.Face ?? body.face ?? '').trim().toLowerCase();
      const playerFace = action === 'Op.SetPlayerFace' && isPlayerFace(face) ? face : null;
      if (playerFace != null) this.lastPingFace = playerFace;
      const incomingVersion = Number(body.StateVersion ?? body.stateVersion);
      const knownVersion = prevGame?.live.StateVersion || 0;
      const versionGap =
        Number.isFinite(incomingVersion) && knownVersion > 0 && incomingVersion > knownVersion + 1;
      if (
        action === 'Op.CastDisplay' ||
        action === 'Op.ShowLeaderboard' ||
        action === 'Op.ShowLobby' ||
        action === 'Op.ShowInterlude' ||
        action === 'Op.ShowTopics' ||
        action === 'Op.ShowDraw' ||
        isOpStartAction(action) ||
        action === 'Op.StartClock' ||
        action === 'Op.PauseQuestion' ||
        action === 'Op.StopQuestion' ||
        action === 'Op.StopExtraQuestion'
      ) {
        this.lastPingCast = body;
      }
      /* A kapcsolatok változása és a kijelző leválasztása nem érinti a játék állapotát: nincs szükség GET-re. */
      if (action === 'Op.ConnectionsChanged' || action === 'Op.DisconnectDisplays') return;
      if (!key) return;
      if (action === 'Op.Presence' && !versionGap) {
        const game = prevGame || this.getGame(key);
        const userId = this.lastPingEventUserId;
        const flag = body.Online ?? body.online;
        const online = flag === true || flag === 1 || flag === '1' || String(flag).toLowerCase() === 'true';
        if (userId != null && game.teamMembers.some((member) => member.EventUserID === userId)) {
          this.games[key] = {
            ...game,
            teamMembers: game.teamMembers.map((member) =>
              member.EventUserID === userId ? { ...member, Online: online } : member
            ),
          };
          return;
        }
      }
      const nextCount = isOpStartAction(action)
        ? 0
        : Math.max(prevGame?.live.AnswerCount || 0, this.lastPingAnswerCount ?? 0);
      /* Idempotens szerver: ha az óra már fut, az Op.StartQuestion / Op.StartClock ping a jelenlegi (változatlan)
         AnswerStartedAtUtc-t hordozza. Ilyenkor nem kezdünk új olvasási fázist, a futó óra marad. */
      const pingStartedIso = String(body.AnswerStartedAtUtc ?? body.answerStartedAtUtc ?? '').trim();
      const pingStartedValid = pingStartedIso !== '' && parseServerUtcMs(pingStartedIso) != null;
      const pingClockPausedFlag = body.ClockPaused ?? body.clockPaused;
      const startClockRunning =
        isOpStartAction(action) &&
        pingStartedValid &&
        !(pingClockPausedFlag === true || pingClockPausedFlag === 1 || pingClockPausedFlag === '1' || String(pingClockPausedFlag ?? '').toLowerCase() === 'true');
      const paused =
        isOpStartAction(action)
          ? !startClockRunning
          : action === 'Op.StartClock'
            ? false
            : action === 'Op.StartExtra'
          ? false
          : action === 'Op.MosaicBuzz'
            ? true
            : action === 'Op.MosaicJudge'
              ? false
              : action === 'Op.CastDisplay' && this.lastPingHold === true
                ? true
                : action === 'Op.CastDisplay' && this.lastPingHold === false
                  ? false
                  : action === 'Op.PauseQuestion' && this.lastPingHold != null
                    ? this.lastPingHold
                    : Boolean(prevGame?.live.ClockPaused);
      const baseGame = prevGame || this.getGame(eventId as number | string);
      const sheetId = Number(
        body.EventQuestionID ??
          body.QuestionID ??
          body.QuestionId ??
          body.ExtraQuestionID ??
          body.ExtraQuestionId
      );
      const sheetPrompt = String(body.Prompt ?? body.prompt ?? '').trim();
      /* Folytatás (Hold=false): ha a ping nem hordozza az újraszámolt kezdést, a maradék időből számoljuk vissza. */
      let resumedStartedIso: string | null = null;
      if (
        action === 'Op.PauseQuestion' &&
        this.lastPingHold === false &&
        !pingStartedValid &&
        this.lastPingLeftMs != null &&
        prevGame?.live.AnswerStartedAtUtc &&
        !baseGame.live.ExtraGameId
      ) {
        const activeRow = baseGame.questions.find((row) => row.id === baseGame.live.ActiveEventQuestionID);
        const totalMs = (Number(baseGame.live.TimeSec) || activeRow?.TimeSec || 0) * 1000;
        if (totalMs > 0) {
          const left = Math.max(0, Math.min(totalMs, this.lastPingLeftMs));
          resumedStartedIso = new Date(Date.now() + getServerOffsetMs() - (totalMs - left)).toISOString();
        }
      }
      /* A játékos GET-je a pending kérdéssort nem adja, ezért az indító pingből építünk egy sort:
         a kérdés ugyanabban a pillanatban kirajzolható, nem kell köztes képernyő a következő GET-ig. */
      let startedRow: OpEventQuestion | undefined;
      if (
        isOpStartAction(action) &&
        Number.isFinite(sheetId) &&
        sheetId > 0 &&
        sheetPrompt &&
        !baseGame.questions.some((row) => row.id === sheetId)
      ) {
        const roundId =
          body.RoundID ??
          body.roundID ??
          baseGame.live.ActiveRoundID ??
          baseGame.questions[baseGame.questions.length - 1]?.RoundID;
        const answers = pingStrings(body.Answers ?? body.answers ?? body.Options);
        const matches = pingStrings(body.Matches ?? body.matches);
        const categories = pingStrings(body.Categories ?? body.categories);
        const built = normalizeOpEventQuestions(
          [
            {
              ...body,
              EventQuestionID: sheetId,
              EventID: eventId,
              RoundID: roundId,
              StatusCode: 'active',
              Prompt: sheetPrompt,
            },
          ],
          eventId
        )[0];
        if (built) {
          startedRow = {
            ...built,
            Answers: answers.length ? answers : built.Answers,
            Matches: matches.length ? matches : built.Matches,
            Categories: categories.length ? categories : built.Categories,
          };
        }
      }
      this.games[key] = {
        ...baseGame,
        questions:
          isOpStartAction(action) && Number.isFinite(sheetId) && sheetId > 0 && sheetPrompt
            ? baseGame.questions.map((row) =>
                row.id !== sheetId
                  ? row
                  : {
                      ...row,
                      Prompt: sheetPrompt,
                      TypeCode: String(body.TypeCode ?? body.Type ?? row.TypeCode),
                      TimeSec: Number(body.TimeSec ?? body.timeSec) || row.TimeSec,
                      Answers: pingStrings(body.Answers ?? body.answers ?? body.Options).length
                        ? pingStrings(body.Answers ?? body.answers ?? body.Options)
                        : row.Answers,
                      Matches: pingStrings(body.Matches ?? body.matches).length
                        ? pingStrings(body.Matches ?? body.matches)
                        : row.Matches,
                      Categories: pingStrings(body.Categories ?? body.categories).length
                        ? pingStrings(body.Categories ?? body.categories)
                        : row.Categories,
                      ImageUrl: String(body.ImageUrl ?? body.imageUrl ?? '') || row.ImageUrl,
                      ImageKey: String(body.ImageKey ?? body.imageKey ?? '') || row.ImageKey,
                      AudioUrl: String(body.AudioUrl ?? body.audioUrl ?? '') || row.AudioUrl,
                      MediaUrl: String(body.MediaUrl ?? body.mediaUrl ?? body.ImageUrl ?? body.imageUrl ?? '') || row.MediaUrl,
                      TopicName: String(body.TopicName ?? body.topicName ?? '') || row.TopicName,
                    }
              )
            : startedRow
              ? [...baseGame.questions, startedRow]
              : baseGame.questions,
        live: {
          ...baseGame.live,
          AnswerCount: nextCount,
          StateVersion: Math.max(
            knownVersion,
            Number.isFinite(incomingVersion) && !versionGap ? incomingVersion : 0
          ),
          PlayerFace: playerFace ?? prevGame?.live.PlayerFace ?? '',
          ClockPaused: paused,
          ActiveEventQuestionID:
            isOpStartAction(action) && Number.isFinite(sheetId) && sheetId > 0
              ? sheetId
              : baseGame.live.ActiveEventQuestionID,
          QuestionStatus: isOpStartAction(action)
            ? 'active'
            : action === 'Op.StopQuestion' ||
                action === 'Op.StopExtraQuestion' ||
                action === 'Op.ShowInterlude'
              ? 'stopped'
              : baseGame.live.QuestionStatus,
          AnswerStartedAtUtc:
            action === 'Op.StartClock'
              ? pingStartedValid
                ? pingStartedIso
                : prevGame?.live.AnswerStartedAtUtc || new Date(Date.now() + getServerOffsetMs()).toISOString()
              : isOpStartAction(action)
                ? startClockRunning
                  ? pingStartedIso
                  : null
                : /* Folytatásnál (Hold=false) a szerver újraszámolt kezdését vesszük át; ha a ping nem hordozza,
                     a maradék időből számoljuk vissza (csak futott válaszóránál, nem felolvasásnál). */
                  action === 'Op.PauseQuestion' && this.lastPingHold === false
                  ? pingStartedValid
                    ? pingStartedIso
                    : resumedStartedIso ?? prevGame?.live.AnswerStartedAtUtc ?? null
                  : prevGame?.live.AnswerStartedAtUtc ?? null,
          Screen: isOpStartAction(action)
            ? 'question'
            : action === 'Op.ShowLeaderboard'
              ? 'results'
              : action === 'Op.ShowLobby'
                ? 'lobby'
                : action === 'Op.ShowInterlude'
                  ? 'interlude'
                  : action === 'Op.ShowTopics'
                    ? 'topics'
                    : action === 'Op.ShowDraw'
                      ? 'draw'
                      : prevGame?.live.Screen || '',
          InterludeEventQuestionID:
            action === 'Op.ShowInterlude' && Number.isFinite(sheetId) && sheetId > 0
              ? sheetId
              : baseGame.live.InterludeEventQuestionID,
          Interlude:
            action === 'Op.ShowInterlude'
              ? {
                  correctText:
                    body.ShowCorrect === false || body.showCorrect === false
                      ? ''
                      : String(body.CorrectAnswerText ?? body.correctAnswerText ?? '').trim(),
                  nextTypeLabel: String(body.NextTypeLabel ?? body.nextTypeLabel ?? '').trim(),
                  questionNo: Number(body.QuestionNo ?? body.questionNo) || 0,
                  roundQuestionCount: Number(body.RoundQuestionCount ?? body.roundQuestionCount) || 0,
                  topic: String(body.TopicName ?? body.topicName ?? body.Title ?? body.title ?? '').trim(),
                }
              : baseGame.live.Interlude,
          ClockLeftMs:
            this.lastPingLeftMs != null &&
            (action === 'Op.MosaicBuzz' ||
              action === 'Op.PauseQuestion' ||
              action === 'Op.StartClock' ||
              (isOpStartAction(action) && startClockRunning) ||
              (action === 'Op.CastDisplay' && this.lastPingLeftMs != null))
              ? this.lastPingLeftMs
              : prevGame?.live.ClockLeftMs ?? null,
          DisplayClockPhase:
            action === 'Op.CastDisplay' && clockPhase
              ? clockPhase
              : action === 'Op.MosaicBuzz'
                ? 'paused'
                : action === 'Op.MosaicJudge' || isOpStartAction(action)
                  ? ''
                  : prevGame?.live.DisplayClockPhase || '',
          /* Op.CastDisplay: üres TipName kulcs csak futó play-nél törli; paused/hold/read-nél a korábbi marad. */
          MosaicTipName: (() => {
            if (action === 'Op.MosaicJudge' || isOpStartAction(action)) return '';
            if (action === 'Op.MosaicBuzz') {
              return this.lastPingNickname || prevGame?.live.MosaicTipName || '';
            }
            if (action === 'Op.CastDisplay' && clockPhase) {
              if (!castTip?.carries) return prevGame?.live.MosaicTipName || '';
              if (castTip.name) return castTip.name;
              const castHold =
                this.lastPingHold === true || clockPhase === 'paused' || clockPhase === 'read';
              if (clockPhase === 'play' && !castHold) return '';
              return prevGame?.live.MosaicTipName || '';
            }
            return prevGame?.live.MosaicTipName || '';
          })(),
          MosaicTipTeam: (() => {
            if (action === 'Op.MosaicJudge' || isOpStartAction(action)) return '';
            if (action === 'Op.MosaicBuzz') {
              return this.lastPingTeamName || prevGame?.live.MosaicTipTeam || '';
            }
            if (action === 'Op.CastDisplay' && clockPhase) {
              if (!castTip?.carries) return prevGame?.live.MosaicTipTeam || '';
              if (castTip.name) return castTip.team || this.lastPingTeamName;
              const castHold =
                this.lastPingHold === true || clockPhase === 'paused' || clockPhase === 'read';
              if (clockPhase === 'play' && !castHold) return '';
              return prevGame?.live.MosaicTipTeam || '';
            }
            return prevGame?.live.MosaicTipTeam || '';
          })(),
          MosaicOutTeamIds: (() => {
            const prevOut = prevGame?.live.MosaicOutTeamIds || [];
            if (isOpStartAction(action) || action === 'Op.StartExtra') return [];
            if (action === 'Op.MosaicJudge' && this.lastPingCorrectFlg === true) return [];
            const extra = body.MosaicOutTeamIds ?? body.mosaicOutTeamIds ?? body.outTeamIds;
            const listed = (Array.isArray(extra) ? extra : String(extra ?? '').split(','))
              .map((item) => Number(item))
              .filter((id) => Number.isFinite(id) && id > 0);
            if (action === 'Op.CastDisplay' && extra != null) return [...new Set(listed)];
            const next = [...prevOut];
            if (action === 'Op.MosaicJudge' && this.lastPingTeamId != null && !next.includes(this.lastPingTeamId)) {
              next.push(this.lastPingTeamId);
            }
            for (const id of listed) {
              if (!next.includes(id)) next.push(id);
            }
            return next;
          })(),
        },
      };
      const writtenGame = this.games[key];
      if (writtenGame && isOpStartAction(action) && Number.isFinite(sheetId) && sheetId > 0) {
        if (!this.questionSources[String(sheetId)] || startedRow) {
          this.questionSources = { ...this.questionSources, [String(sheetId)]: 'ping' };
        }
      }
      if (writtenGame) {
        this.traceClockWrite('ping', key, action, prevGame, writtenGame, {
          stateVersion: opTraceStateVersion(body),
          eventQuestionId: Number.isFinite(sheetId) && sheetId > 0 ? sheetId : null,
        });
      }
      /* A kérdés-indító ping minden megjelenítéshez szükséges mezőt hordoz-e? Ha igen, a GET csak (késleltetett)
         tartalék; ha nem, a következő GET teljes (kérdéseket is hozó) legyen, egyetlen kéréssel. */
      const pingType = String(body.TypeCode ?? body.Type ?? '').trim();
      const pingHasOptions =
        pingStrings(body.Answers ?? body.answers ?? body.Options).length > 0 ||
        pingStrings(body.Matches ?? body.matches).length > 0 ||
        pingStrings(body.Categories ?? body.categories).length > 0 ||
        isNoOptionsType(pingType) ||
        isOpTextType(pingType) ||
        pingType.toLowerCase() === 'mosaic';
      const startPingComplete =
        isOpStartAction(action) &&
        Number.isFinite(sheetId) &&
        sheetId > 0 &&
        sheetPrompt !== '' &&
        pingType !== '' &&
        pingHasOptions;
      if (isOpStartAction(action) && !startPingComplete) {
        opTrace('ping incomplete (question fields missing) → full GET fallback', {
          eventId,
          action,
          stateVersion: opTraceStateVersion(body),
          eventQuestionId: Number.isFinite(sheetId) && sheetId > 0 ? sheetId : null,
          hasPrompt: sheetPrompt !== '',
          typeCode: pingType || null,
          hasOptions: pingHasOptions,
          bodyKeys: Object.keys(body),
        });
        this.resetFullSync(key);
      }
      if (
        !versionGap &&
        (action === 'Op.React' ||
        action === 'Op.MosaicBuzz' ||
        (action === 'Op.MosaicJudge' && this.lastPingCorrectFlg === false) ||
        (action === 'Op.CastDisplay' && (this.lastPingHold || clockPhase === 'paused' || clockPhase === 'play')) ||
        action === 'Op.StartClock' ||
        action === 'Op.PauseQuestion' ||
        action === 'Op.ShowInterlude')
      ) {
        return;
      }
      const prev = pingReloadTimers.get(key);
      /* Beküldött válasznál nem kell azonnal újratölteni (a darabszám a pingből jön). Sok játékosnál ez minden
         kliensnél egy teljes GET-et jelentett válaszonként, ezért itt lassabb, nem újraindított időzítő fut. */
      if (action === 'Op.SubmitAnswer' && !versionGap) {
        if (prev) return;
        pingReloadTimers.set(
          key,
          window.setTimeout(() => {
            pingReloadTimers.delete(key);
            if (eventId != null) void this.loadGame(eventId).catch(() => undefined);
          }, 1500)
        );
        return;
      }
      if (prev) window.clearTimeout(prev);
      /* Kérdés-indító ping teljes mezőkkel: a pingből épített kérdés az elsődleges, a GET csak lassú tartalék
         (telefononként szórva). Egyéb pingnél a 220 ms-os összevonás marad, telefonon 0–400 ms jitterrel. */
      const reloadDelay =
        startPingComplete && !versionGap
          ? 1500 + Math.floor(Math.random() * (pingReloadJitterMs > 0 ? 3000 : 500))
          : 220 + (pingReloadJitterMs > 0 ? Math.floor(Math.random() * (pingReloadJitterMs + 1)) : 0);
      pingReloadTimers.set(
        key,
        window.setTimeout(() => {
          pingReloadTimers.delete(key);
          /* Reset után az eltávolított játékosnál ez 401 / 403: az oldal külön „csatlakozz újra” állapotot mutat. */
          if (eventId != null) void this.loadGame(eventId).catch(() => undefined);
        }, reloadDelay)
      );
    },
    /** Telefon: a ping utáni GET 0..`maxMs` ms véletlen jittert kap (0 = kikapcsolva, kijelző / QM). */
    setPingReloadJitter(maxMs: number) {
      pingReloadJitterMs = Math.max(0, Math.floor(maxMs) || 0);
    },
    /** A ping-napló (sorrendhelyes feldolgozáshoz): a `seq`-nél újabb bejegyzések, érkezési sorrendben. */
    pingsSince(seq: number, eventId?: number | string | null): OpPingEntry[] {
      const want = eventId != null && eventId !== '' ? Number(eventId) : null;
      return pingLog.filter((row) => row.seq > seq && (want == null || row.eventId == null || row.eventId === want));
    },
    /** Szerveridő-minta (ping / GET / join): frissíti a `serverOffsetMs`-t. */
    noteServerSample(serverMs: number, source: string, receivedAt = Date.now()) {
      const result = noteServerUtc(serverMs, source, receivedAt);
      if (result.offsetMs !== this.serverOffsetMs) {
        opTrace('serverOffset updated', {
          source,
          from: this.serverOffsetMs,
          to: result.offsetMs,
          sampleMs: result.sampleMs,
        });
        this.serverOffsetMs = result.offsetMs;
      }
    },
    /** Időmérés: az óra-mezők (AnswerStartedAtUtc / ClockPaused / ClockLeftMs) írása, régi és új `clockEndsAt`. */
    traceClockWrite(
      source: string,
      key: string,
      action: string,
      before: OpGameState | undefined | null,
      after: OpGameState,
      meta: Record<string, unknown> = {}
    ) {
      const a = before?.live;
      const b = after.live;
      if (
        a &&
        a.AnswerStartedAtUtc === b.AnswerStartedAtUtc &&
        a.ClockPaused === b.ClockPaused &&
        a.ClockLeftMs === b.ClockLeftMs &&
        a.ActiveEventQuestionID === b.ActiveEventQuestionID &&
        a.QuestionStatus === b.QuestionStatus
      ) {
        return;
      }
      const endsAtOf = (game: OpGameState | undefined | null) => {
        const live = game?.live;
        if (!live) return null;
        const row = game.questions.find((item) => item.id === live.ActiveEventQuestionID);
        const timeSec = Number(live.TimeSec) || row?.TimeSec || 0;
        return opClockEndsAtMs(live.AnswerStartedAtUtc, timeSec, this.serverOffsetMs);
      };
      opTrace('clock write', {
        source,
        eventId: key,
        action,
        ...meta,
        oldAnswerStartedAtUtc: a?.AnswerStartedAtUtc ?? null,
        newAnswerStartedAtUtc: b.AnswerStartedAtUtc,
        oldClockEndsAt: endsAtOf(before),
        newClockEndsAt: endsAtOf(after),
        oldClockPaused: a?.ClockPaused ?? null,
        newClockPaused: b.ClockPaused,
        oldClockLeftMs: a?.ClockLeftMs ?? null,
        newClockLeftMs: b.ClockLeftMs,
        questionStatus: b.QuestionStatus,
        activeEventQuestionId: b.ActiveEventQuestionID,
      });
    },
    /**
     * Join HTTP 200 StateVersion: egyezéskor nincs GET. Eltérés vagy ismeretlen helyi verzió:
     * egy GET, 0–800 ms véletlen késleltetéssel.
     */
    noteJoinClock(eventId: number | string, stateVersion: number | null, serverUtcNow = '') {
      if (serverUtcNow) {
        this.serverUtcNow = serverUtcNow;
        const joinServerMs = parseServerUtcMs(serverUtcNow);
        if (joinServerMs != null) this.noteServerSample(joinServerMs, 'join');
      }
      opTrace('join clock', { eventId, stateVersion, serverUtcNow: serverUtcNow || null });
      this.scheduleVersionReload(eventId, stateVersion);
    },
    scheduleVersionReload(eventId: number | string, remoteVersion: number | null) {
      const key = String(eventId);
      const local = this.getGame(eventId).live.StateVersion || 0;
      const pending = versionReloadTimers.get(key);
      if (remoteVersion != null && remoteVersion > 0 && local > 0 && remoteVersion === local) {
        if (pending) {
          window.clearTimeout(pending);
          versionReloadTimers.delete(key);
        }
        return;
      }
      if (pending) window.clearTimeout(pending);
      const delay = Math.floor(Math.random() * 801);
      versionReloadTimers.set(
        key,
        window.setTimeout(() => {
          versionReloadTimers.delete(key);
          void this.loadGame(eventId);
        }, delay)
      );
    },
    async loadMaster(force = false) {
      if (this.masterLoaded && !force && this.kabalas.length) return;
      try {
        const catalog = await fetchOpMaster();
        if (catalog.kabalas.length) this.kabalas = catalog.kabalas;
        if (catalog.topics.length) this.topics = catalog.topics;
        this.masterLoaded = this.kabalas.length > 0 || this.topics.length > 0;
      } catch {
        this.masterLoaded = false;
      }
    },
    mergeKabalas(rows: OpCatalogItem[]) {
      if (!rows.length) return;
      const byId = new Map(this.kabalas.map((row) => [row.id, row]));
      for (const row of rows) byId.set(row.id, row);
      this.kabalas = [...byId.values()];
      this.masterLoaded = this.masterLoaded || this.kabalas.length > 0;
    },
    replaceTeams(eventId: number | string | null | undefined, teams: OpTeam[]) {
      if (eventId == null || eventId === '' || !teams.length) return;
      const key = String(eventId);
      const prev = this.getGame(eventId);
      this.games[key] = { ...prev, teams };
    },
    clearTeamMembers(eventId: number | string) {
      const key = String(eventId);
      const prev = this.getGame(eventId);
      this.games[key] = {
        ...prev,
        teamMembers: [],
        teams: prev.teams.map((team) => ({ ...team, MemberCount: 0 })),
      };
    },
    /**
     * Op.EventReset: a szerver minden játékállapotot nullázott. A GET-válasz üres tag-/csapatlistája egyébként nem
     * írná felül a helyi másolatot, ezért itt azonnal kiürítünk mindent, ami a korábbi játékból maradt, és a következő
     * betöltés megint teljes lesz. A reset után a szerver StateVersion-je nő, így a `Math.max` őrök nem akadályozzák.
     */
    applyEventReset(eventId: number | string, stateVersion: number) {
      const key = String(eventId);
      const prev = this.getGame(eventId);
      const knownVersion = prev.live.StateVersion || 0;
      const nextVersion = Number.isFinite(stateVersion) && stateVersion > 0 ? stateVersion : knownVersion;
      const timer = pingReloadTimers.get(key);
      if (timer) {
        window.clearTimeout(timer);
        pingReloadTimers.delete(key);
      }
      this.games[key] = {
        ...prev,
        questions: prev.questions.map((row) => ({ ...row, StatusCode: 'pending' })),
        teamMembers: [],
        teams: prev.teams.map((team) => ({ ...team, MemberCount: 0 })),
        penalties: [],
        live: { ...emptyLive(), DisplayState: 'idle', Screen: 'idle', PlayerFace: 'idle', StateVersion: nextVersion },
        displayCast: null,
      };
      const rest = { ...this.clearedExtraGames };
      delete rest[key];
      this.clearedExtraGames = rest;
      this.lastPingAnswerCount = 0;
      this.lastPingRosterCount = null;
      this.lastPingHold = null;
      this.lastPingLeftMs = null;
      this.lastPingClockPhase = '';
      this.lastPingCorrectFlg = null;
      this.lastPingFace = '';
      this.lastPingCast = null;
      this.lastBuzz = null;
      this.questionSources = {};
      this.resetFullSync(key);
      this.resetEventId = Number(eventId);
      this.resetSeq += 1;
    },
    dropOwnTeam(eventId: number | string, eventUserId: number | null) {
      const key = String(eventId);
      const prev = this.getGame(eventId);
      const mine =
        eventUserId != null
          ? prev.teamMembers.find((row) => row.EventUserID === eventUserId)
          : prev.teamMembers[0];
      this.games[key] = {
        ...prev,
        teamMembers:
          eventUserId == null
            ? []
            : prev.teamMembers.filter((row) => row.EventUserID !== eventUserId),
        teams: prev.teams.map((team) =>
          mine && team.id === mine.TeamID
            ? { ...team, MemberCount: Math.max(0, team.MemberCount - 1) }
            : team
        ),
      };
    },
    replaceRepoQuestions(eventId: number | string, rows: OpRepoQuestion[]) {
      const key = String(eventId);
      const prev = this.getGame(eventId);
      this.games[key] = { ...prev, repoQuestions: rows };
    },
    patchEventQuestion(
      eventId: number | string,
      questionId: number,
      patch: Partial<OpEventQuestion>
    ) {
      const key = String(eventId);
      const prev = this.getGame(eventId);
      const repoId = patch.QuestionID ?? questionId;
      this.games[key] = {
        ...prev,
        questions: prev.questions.map((row) =>
          row.id === questionId ? { ...row, ...patch } : row
        ),
        repoQuestions: prev.repoQuestions.map((row) =>
          row.id === repoId
            ? {
                ...row,
                Prompt: patch.Prompt ?? row.Prompt,
                TimeSec: patch.TimeSec ?? row.TimeSec,
                TypeCode: patch.TypeCode ?? row.TypeCode,
                Answers: patch.Answers ?? row.Answers,
                IsCorrect: patch.IsCorrect ?? row.IsCorrect,
                MediaUrl: patch.MediaUrl ?? row.MediaUrl,
                ImageKey: patch.ImageKey ?? row.ImageKey,
                ImageUrl: patch.ImageUrl ?? row.ImageUrl,
                AudioKey: patch.AudioKey ?? row.AudioKey,
                AudioUrl: patch.AudioUrl ?? row.AudioUrl,
              }
            : row
        ),
      };
    },
    /* Egyszerre egy GET fut eseményenként. Ha közben újabb kérés jön, az nem indul párhuzamosan: a futó betöltés
       végén egyetlen friss betöltés követi (a kérések összevonódnak). */
    loadEvent(eventId: number | string): Promise<unknown> {
      const key = String(eventId);
      const running = loadInflight.get(key);
      if (running) {
        running.dirty = true;
        return running.promise;
      }
      const slot: { dirty: boolean; promise: Promise<unknown> } = {
        dirty: false,
        promise: Promise.resolve(null),
      };
      slot.promise = (async () => {
        try {
          let result: unknown;
          do {
            slot.dirty = false;
            result = await this.loadEventNow(eventId);
          } while (slot.dirty);
          return result;
        } finally {
          loadInflight.delete(key);
        }
      })();
      loadInflight.set(key, slot);
      return slot.promise;
    },
    /** Játékos: belépéskor teljes betöltés (kérdések megoldással), utána csak az állapotot kérjük. */
    startPlayerSync(eventId: number | string) {
      const key = String(eventId);
      playerSync.add(key);
      fullSynced.delete(key);
    },
    stopPlayerSync(eventId: number | string) {
      const key = String(eventId);
      playerSync.delete(key);
      fullSynced.delete(key);
    },
    /** A következő betöltés megint teljes (újracsatlakozás, hiányzó kérdés). */
    resetFullSync(eventId: number | string) {
      fullSynced.delete(String(eventId));
    },
    async loadEventNow(eventId: number | string) {
      const key = String(eventId);
      const lightRequest = playerSync.has(key) && fullSynced.has(key);
      const scope = lightRequest ? 'live' : 'full';
      const loadStartedAt = opTrace('loadEventNow start', {
        eventId,
        scope,
        knownStateVersion: this.games[key]?.live.StateVersion || null,
        lastPingAction: this.lastPingAction || null,
      });
      let payload: Awaited<ReturnType<typeof fetchOpEvent>>;
      try {
        payload = await fetchOpEvent(eventId, { live: lightRequest });
      } catch (error) {
        opTrace('loadEventNow failed', {
          eventId,
          scope,
          totalMs: Date.now() - loadStartedAt,
          status: (error as { response?: { status?: unknown } } | null)?.response?.status ?? null,
        });
        throw error;
      }
      this.replaceSettings(payload.settings);
      const prev = this.games[key];
      /* GET-ből is jöhet óramintázás (ha a válasz hordoz ServerUtcNow-t): csak gyors válasznál, a kérés
         felezőpontjához kötve (a hiba legfeljebb a RTT fele). */
      const getServerMs = parseServerUtcMs(payload.serverUtcNow);
      if (getServerMs != null && payload.httpStartedAt != null && payload.httpEndedAt != null) {
        const rtt = payload.httpEndedAt - payload.httpStartedAt;
        if (rtt <= 600) this.noteServerSample(getServerMs, 'GET', Math.round((payload.httpStartedAt + payload.httpEndedAt) / 2));
      }
      /* Elavult GET: a válasz régebbi StateVersion-ű, mint amit már ismerünk (közben ping érkezett). Az óra- és
         kérdés-állapotot nem írhatja felül. A reset utáni betöltésnél a verzió nő, így az nem akad el. */
      const prevVersion = prev?.live.StateVersion || 0;
      const incomingVersion = payload.live.StateVersion || 0;
      const staleGet = prevVersion > 0 && incomingVersion > 0 && incomingVersion < prevVersion;
      opTrace('loadEventNow end', {
        eventId,
        scope,
        httpMs: payload.httpEndedAt != null && payload.httpStartedAt != null ? payload.httpEndedAt - payload.httpStartedAt : null,
        totalMs: Date.now() - loadStartedAt,
        bytes: payload.bytes ?? null,
        stateVersion: incomingVersion || null,
        knownStateVersion: prevVersion || null,
        stale: staleGet,
        questionStatus: payload.live.QuestionStatus || null,
        activeEventQuestionId: payload.live.ActiveEventQuestionID,
        answerStartedAtUtc: payload.live.AnswerStartedAtUtc,
        clockPaused: payload.live.ClockPaused,
        serverUtcNow: payload.serverUtcNow || null,
      });
      /* Könnyű válasznál (nincs / üres OpEventQuestions) a már betöltött kérdések és fordulók maradnak. */
      const keepLocalQuestions = !payload.hasQuestionsDataset || (lightRequest && payload.questions.length === 0);
      const questionsFromPayload = keepLocalQuestions
        ? syncLocalQuestionStatuses(prev?.questions || [], payload.live)
        : payload.questions;
      /* Elavult GET-nél a kérdéssorok státusza az ismert (újabb) állapot szerint marad. */
      const questions = staleGet
        ? questionsFromPayload.map((row) => {
            const known = prev?.questions.find((item) => item.id === row.id);
            return known && known.StatusCode !== row.StatusCode ? { ...row, StatusCode: known.StatusCode } : row;
          })
        : questionsFromPayload;
      const rounds = payload.rounds.length || !lightRequest ? payload.rounds : prev?.rounds || [];
      if (playerSync.has(key) && !lightRequest && payload.hasQuestionsDataset && payload.questions.length > 0) {
        fullSynced.add(key);
      }
      const incomingStatus = opLiveQuestionStatus(payload.live);
      const questionChanged = Boolean(prev?.live) && !sameOpLiveQuestion(payload.live, prev.live);
      const pingCount =
        this.lastPingEventId != null && String(this.lastPingEventId) === key
          ? this.lastPingAnswerCount ?? 0
          : 0;
      if (incomingStatus === 'pending' && this.lastPingEventId != null && String(this.lastPingEventId) === key) {
        this.lastPingAnswerCount = 0;
      }
      const pingFace =
        this.lastPingAction === 'Op.SetPlayerFace' &&
        this.lastPingEventId != null &&
        String(this.lastPingEventId) === key &&
        isPlayerFace(this.lastPingFace)
          ? this.lastPingFace
          : '';
      const cleared = this.clearedExtraGames[key] || [];
      const extraId = String(payload.live.ExtraGameId || '').toUpperCase();
      const samePing = this.lastPingEventId != null && String(this.lastPingEventId) === key;
      const holdPing =
        samePing &&
        (this.lastPingAction === 'Op.MosaicBuzz' ||
          (this.lastPingAction === 'Op.PauseQuestion' && this.lastPingHold === true) ||
          (this.lastPingAction === 'Op.CastDisplay' &&
            (this.lastPingHold === true || this.lastPingClockPhase === 'paused')));
      const keepMosaicHold =
        Boolean(prev?.live.ClockPaused) &&
        extraId === 'EG2' &&
        String(payload.live.ExtraQuestionStatus || '').toLowerCase() === 'active' &&
        this.lastPingAction !== 'Op.MosaicJudge' &&
        this.lastPingAction !== 'Op.StartExtraQuestion' &&
        this.lastPingAction !== 'Op.StartExtra' &&
        !(this.lastPingAction === 'Op.CastDisplay' && this.lastPingHold === false);
      const frozen = holdPing || keepMosaicHold;
      const castPhase = String(payload.live.DisplayClockPhase || '').toLowerCase();
      /* Párbajnál (duel_speed) nincs felolvasási fázis és Op.StartClock: a BE indításkor elindítja a válaszórát. */
      const startedQuestion = questions.find((row) => row.id === payload.live.ActiveEventQuestionID);
      const startedRound = rounds.find((row) => row.id === startedQuestion?.RoundID);
      const serverStartsClock = String(startedRound?.RoundTypeCode || '').toLowerCase() === 'duel_speed';
      const liveBuilt = {
        ...payload.live,
        AnswerStartedAtUtc:
          samePing && this.lastPingAction === 'Op.StartClock'
            ? prev?.live.AnswerStartedAtUtc ||
              payload.live.AnswerStartedAtUtc ||
              new Date(Date.now() + getServerOffsetMs()).toISOString()
            : samePing && isOpStartAction(this.lastPingAction)
              ? serverStartsClock
                ? payload.live.AnswerStartedAtUtc || null
                : /* Idempotens újraindítás: ha a start ping már futó órát hordozott, az megmarad. */
                  prev?.live.AnswerStartedAtUtc || null
              : payload.live.AnswerStartedAtUtc || prev?.live.AnswerStartedAtUtc || null,
        ClockPaused:
          samePing && isOpStartAction(this.lastPingAction)
            ? serverStartsClock && payload.live.AnswerStartedAtUtc
              ? Boolean(payload.live.ClockPaused)
              : prev?.live.AnswerStartedAtUtc
                ? Boolean(prev.live.ClockPaused)
                : true
            : samePing && this.lastPingAction === 'Op.StartClock'
              ? false
              : samePing && this.lastPingAction === 'Op.PauseQuestion' && this.lastPingHold === true
                ? true
                : samePing && this.lastPingAction === 'Op.PauseQuestion' && this.lastPingHold === false
                  ? false
                  : frozen
                    ? true
                    : payload.live.ClockPaused,
        ClockLeftMs:
          frozen || castPhase === 'paused'
            ? (this.lastPingLeftMs ?? payload.live.ClockLeftMs ?? prev?.live.ClockLeftMs)
            : payload.live.ClockLeftMs,
        PlayerFace: pingFace || payload.live.PlayerFace || '',
        ExtraQuestionStatus:
          extraId === 'EG2' &&
          this.lastPingAction === 'Op.MosaicJudge' &&
          this.lastPingCorrectFlg === false
            ? prev?.live.ExtraQuestionStatus || 'active'
            : payload.live.ExtraQuestionStatus,
        ActiveExtraQuestionID:
          extraId === 'EG2' &&
          this.lastPingAction === 'Op.MosaicJudge' &&
          this.lastPingCorrectFlg === false
            ? prev?.live.ActiveExtraQuestionID ?? payload.live.ActiveExtraQuestionID
            : payload.live.ActiveExtraQuestionID,
        MosaicOutTeamIds:
          extraId === 'EG2' && questionChanged
            ? []
            : extraId === 'EG2'
              ? [...new Set([...(prev?.live.MosaicOutTeamIds || []), ...(payload.live.MosaicOutTeamIds || [])])]
              : payload.live.MosaicOutTeamIds || [],
        AnswerCount:
          incomingStatus === 'pending'
            ? 0
            : questionChanged
              ? Math.max(payload.live.AnswerCount || 0, pingCount)
              : Math.max(payload.live.AnswerCount || 0, prev?.live.AnswerCount || 0, pingCount),
        ...(cleared.includes(extraId)
          ? {
              ExtraGameId: null,
              ExtraRunID: null,
              ActiveExtraQuestionID: null,
              ExtraQuestionStatus: '',
              AnswerCount: 0,
              TimeSec: null,
            }
          : {}),
      };
      const live: OpLiveState =
        staleGet && prev
          ? {
              ...liveBuilt,
              StateVersion: prevVersion,
              AnswerStartedAtUtc: prev.live.AnswerStartedAtUtc,
              ClockPaused: prev.live.ClockPaused,
              ClockLeftMs: prev.live.ClockLeftMs,
              DisplayClockPhase: prev.live.DisplayClockPhase,
              QuestionStatus: prev.live.QuestionStatus,
              ActiveRoundID: prev.live.ActiveRoundID,
              ActiveEventQuestionID: prev.live.ActiveEventQuestionID,
              FocusedEventQuestionID: prev.live.FocusedEventQuestionID,
              StartedAtUtc: prev.live.StartedAtUtc,
              TimeSec: prev.live.TimeSec,
              Screen: prev.live.Screen,
              ExtraQuestionStatus: prev.live.ExtraQuestionStatus,
              ActiveExtraQuestionID: prev.live.ActiveExtraQuestionID,
              PlayerFace: prev.live.PlayerFace || liveBuilt.PlayerFace,
              Interlude: prev.live.Interlude,
              InterludeEventQuestionID: prev.live.InterludeEventQuestionID,
            }
          : liveBuilt;
      /* A játékos GET-je az éppen induló kérdést késve adja: ha a pingből épített aktív sor a válaszban még nincs benn,
         megtartjuk, különben a kérdésoldal eltűnne (váróterem villanás) a következő GET-ig. */
      const activeId = live.ActiveEventQuestionID;
      const carriedRow =
        activeId != null &&
        String(live.QuestionStatus || '').toLowerCase() === 'active' &&
        !questions.some((row) => row.id === activeId)
          ? prev?.questions.find((row) => row.id === activeId && String(row.StatusCode || '').toLowerCase() === 'active')
          : undefined;
      this.games[key] = {
        rounds,
        questions: (carriedRow ? [...questions, carriedRow] : questions).map((row) => {
          const kept = prev?.questions.find((item) => item.id === row.id);
          if (!kept) return row;
          const incomingKey = (row.IsCorrect || []).some(Boolean);
          const keptKey = (kept.IsCorrect || []).some(Boolean);
          const freetext = isOpTextType(row.TypeCode);
          const lostSynonyms = freetext && !(row.Answers || []).some(Boolean) && (kept.Answers || []).some(Boolean);
          if (incomingKey && row.CorrectJson && !lostSynonyms) return row;
          return {
            ...row,
            IsCorrect: incomingKey || !keptKey ? row.IsCorrect : kept.IsCorrect,
            CorrectJson: row.CorrectJson || kept.CorrectJson,
            Answers: lostSynonyms ? kept.Answers : row.Answers,
          };
        }),
        teams: payload.teams.length ? payload.teams : prev?.teams || [],
        teamMembers: payload.teamMembers.length ? payload.teamMembers : prev?.teamMembers || [],
        penalties: payload.hasPenaltiesDataset ? payload.penalties : prev?.penalties || [],
        live,
        repoQuestions: payload.repoQuestions.length
          ? payload.repoQuestions
          : prev?.repoQuestions || [],
        loadedAt: Date.now(),
        displayCast: payload.displayCast || prev?.displayCast || null,
      };
      const loadedGame = this.games[key];
      if (loadedGame) {
        const activeKey = live.ActiveEventQuestionID != null ? String(live.ActiveEventQuestionID) : '';
        if (activeKey && String(live.QuestionStatus || '').toLowerCase() === 'active' && !this.questionSources[activeKey]) {
          this.questionSources = { ...this.questionSources, [activeKey]: 'GET' };
        }
        this.traceClockWrite('GET', key, 'loadEventNow', prev, loadedGame, {
          stateVersion: live.StateVersion || null,
          eventQuestionId: live.ActiveEventQuestionID,
          stale: staleGet,
          scope,
        });
      }
      return payload.settings[0] || this.getSettingsForEvent(eventId);
    },
    async loadGame(eventId: number | string) {
      await this.loadEvent(eventId);
      return this.getGame(eventId);
    },
    resetExtraLocalState(eventId: number | string, extraGameId: string) {
      const key = String(eventId);
      const prev = this.getGame(eventId);
      const extraId = String(extraGameId || '').trim().toUpperCase();
      if (!extraId) return;
      const cleared = [...new Set([...(this.clearedExtraGames[key] || []), extraId])];
      this.clearedExtraGames = { ...this.clearedExtraGames, [key]: cleared };
      if (String(this.lastPingEventId) === key) this.lastPingAnswerCount = 0;
      this.games[key] = {
        ...prev,
        live:
          !prev.live.ExtraGameId || String(prev.live.ExtraGameId).toUpperCase() === extraId
            ? {
                ...prev.live,
                ExtraGameId: null,
                ExtraRunID: null,
                ActiveExtraQuestionID: null,
                ExtraQuestionStatus: '',
                AnswerCount: 0,
                TimeSec: null,
              }
            : prev.live,
      };
    },
    reviveExtraGame(eventId: number | string, extraGameId: string) {
      const key = String(eventId);
      const extraId = String(extraGameId || '').trim().toUpperCase();
      const next = (this.clearedExtraGames[key] || []).filter((id) => id !== extraId);
      const rest = { ...this.clearedExtraGames };
      if (next.length) rest[key] = next;
      else delete rest[key];
      this.clearedExtraGames = rest;
    },
    setPlayerFace(eventId: number | string, face: string) {
      const key = String(eventId);
      const prev = this.games[key] || this.getGame(eventId);
      const next = String(face || '').trim().toLowerCase();
      this.lastPingFace = next;
      this.lastPingEventId = Number(eventId) || this.lastPingEventId;
      this.games[key] = { ...prev, live: { ...prev.live, PlayerFace: next } };
    },
    async loadRepoQuestions(eventId: number | string) {
      try {
        const rows = await fetchOpQuestions(eventId);
        if (rows.length) this.replaceRepoQuestions(eventId, rows);
        return this.getGame(eventId).repoQuestions;
      } catch {
        return this.getGame(eventId).repoQuestions;
      }
    },
  },
});
