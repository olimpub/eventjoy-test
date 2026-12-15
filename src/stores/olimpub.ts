import { defineStore } from 'pinia';
import { isOpTextType } from 'src/modules/olimpub/constants';
import {
  mosaicTrace,
  mosaicTraceEqId,
  mosaicTraceLiveEqId,
  mosaicTraceServerAt,
  mosaicTraceStateVersion,
} from 'src/modules/olimpub/opMosaicTrace';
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
  ].join('|');
}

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
    /** POST /api/signalr/join ServerUtcNow (óra-kompenzáció később). */
    serverUtcNow: '',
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
      const duplicatePing = isDuplicatePing(pingKey(eventId, action, body));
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
      this.pingAt = Date.now();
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
      const left = Number(body.LeftMs ?? body.leftMs ?? body.ClockLeftMs ?? body.clockLeftMs);
      this.lastPingLeftMs = Number.isFinite(left) ? left : null;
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
      const paused =
        isOpStartAction(action)
          ? true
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
              ? String(body.AnswerStartedAtUtc ?? body.answerStartedAtUtc ?? '') || new Date().toISOString()
              : isOpStartAction(action)
                ? null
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
          /* A bővített Op.CastDisplay ping hordozza a tippelőt (üres TipName = nincs tippelő), ezért felülírja a korábbit. */
          MosaicTipName:
            action === 'Op.MosaicJudge' || isOpStartAction(action)
              ? ''
              : action === 'Op.CastDisplay' && clockPhase
                ? this.lastPingNickname
                : action === 'Op.MosaicBuzz'
                  ? this.lastPingNickname || prevGame?.live.MosaicTipName || ''
                  : /* Más ping (Join, Presence, React…) is hordozhat Nickname-et: az nem tippelő. */
                    prevGame?.live.MosaicTipName || '',
          MosaicTipTeam:
            action === 'Op.MosaicJudge' || isOpStartAction(action)
              ? ''
              : action === 'Op.CastDisplay' && clockPhase
                ? this.lastPingTeamName
                : action === 'Op.MosaicBuzz'
                  ? this.lastPingTeamName || prevGame?.live.MosaicTipTeam || ''
                  : prevGame?.live.MosaicTipTeam || '',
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
      pingReloadTimers.set(
        key,
        window.setTimeout(() => {
          pingReloadTimers.delete(key);
          /* Reset után az eltávolított játékosnál ez 401 / 403: az oldal külön „csatlakozz újra” állapotot mutat. */
          if (eventId != null) void this.loadGame(eventId).catch(() => undefined);
        }, 220)
      );
    },
    /**
     * Join HTTP 200 StateVersion: egyezéskor nincs GET. Eltérés vagy ismeretlen helyi verzió:
     * egy GET, 0–800 ms véletlen késleltetéssel.
     */
    noteJoinClock(eventId: number | string, stateVersion: number | null, serverUtcNow = '') {
      if (serverUtcNow) this.serverUtcNow = serverUtcNow;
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
      const payload = await fetchOpEvent(eventId, { live: lightRequest });
      this.replaceSettings(payload.settings);
      const prev = this.games[key];
      /* Könnyű válasznál (nincs / üres OpEventQuestions) a már betöltött kérdések és fordulók maradnak. */
      const keepLocalQuestions = !payload.hasQuestionsDataset || (lightRequest && payload.questions.length === 0);
      const questions = keepLocalQuestions
        ? syncLocalQuestionStatuses(prev?.questions || [], payload.live)
        : payload.questions;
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
      const live = {
        ...payload.live,
        AnswerStartedAtUtc:
          samePing && this.lastPingAction === 'Op.StartClock'
            ? prev?.live.AnswerStartedAtUtc || payload.live.AnswerStartedAtUtc || new Date().toISOString()
            : samePing && isOpStartAction(this.lastPingAction)
              ? serverStartsClock
                ? payload.live.AnswerStartedAtUtc || null
                : null
              : payload.live.AnswerStartedAtUtc || prev?.live.AnswerStartedAtUtc || null,
        ClockPaused:
          samePing && isOpStartAction(this.lastPingAction)
            ? serverStartsClock && payload.live.AnswerStartedAtUtc
              ? Boolean(payload.live.ClockPaused)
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
