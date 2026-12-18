import type {
  OpRulesBadge,
  OpRulesFlowStep,
  OpRulesPlace,
  OpRulesScoring,
} from './components/OpDisplayRules.vue';

export type OpDisplayFace =
  | 'join'
  | 'topics'
  | 'draw'
  | 'lobby'
  | 'question'
  | 'results'
  | 'rules'
  | 'interlude';

export type OpDisplayClockPhase = '' | 'ready' | 'read' | 'play' | 'paused' | 'done';

export type OpRevealMode = 'off' | 'auto' | 'finale' | 'ceremony';

export interface OpDisplayTopic {
  id: string;
  title: string;
}

export interface OpDisplayRow {
  name: string;
  team: string;
  points: number;
  previousPoints: number;
}

export interface OpDisplayLobbyMember {
  nickname: string;
  /** false = a BE szerint nincs csatlakozva (szürke). Hiányzik = online. */
  online?: boolean;
}

export interface OpDisplayLobbyTeam {
  id: number;
  name: string;
  imageUrl: string;
  members: OpDisplayLobbyMember[];
}

export interface OpDisplayCommand {
  face: OpDisplayFace;
  kind: 'quiz' | 'game';
  nonce: number;
  title: string;
  board: string;
  roundId: number | null;
  extraGameId: string;
  scoreScope: 'round' | 'game' | 'total';
  topics: OpDisplayTopic[];
  prompt: string;
  sortLabel: string;
  rows: OpDisplayRow[];
  sample: boolean;
  clockPhase: OpDisplayClockPhase;
  clockTotalMs: number;
  clockLeftMs: number;
  clockEndsAt: number;
  clockHold: boolean;
  podiumStep: number;
  revealMode: OpRevealMode;
  revealCount: number;
  revealEveryMs: number;
  revealStartedAt: number;
  type: string;
  answers: string[];
  matches: string[];
  categories: string[];
  mediaUrl: string;
  timeSec: number;
  teams: OpDisplayLobbyTeam[];
  answerCount: number | null;
  rosterCount: number | null;
  reactGlyph: string;
  reactAt: number;
  scoreDecimals: number;
  showCorrect: boolean;
  corrects: boolean[];
  correctText: string;
  tipName: string;
  tipTeam: string;
  mosaicOutTeamIds: number[];
  /** `rules` face (egyoldalas ikonos plakát): cím (a cast `Title` mezője), alcím, variáns, csempék, pontsáv, folyamat. */
  rulesTitle: string;
  rulesSubtitle: string;
  rulesVariant: string;
  rulesTiles: OpRulesBadge[];
  rulesScoring: OpRulesScoring;
  rulesFlow: OpRulesFlowStep[];
  /** `Face === 'interlude'`: összefoglaló kártyák (ShowInterlude / DisplayCast). */
  interlude?: OpInterludeView | null;
}

export interface OpInterludeReactions {
  heart: number;
  laugh: number;
  fire: number;
  sad: number;
  poop: number;
}

export interface OpInterludeStatsBlock {
  correctPct: number | null;
  fastestElapsedSec: number | null;
  fastestNickname: string;
  fastestTeamName: string;
  reactions: OpInterludeReactions;
}

export interface OpInterludeView {
  topic: string;
  questionNo: number;
  roundQuestionCount: number;
  interludeNow: OpInterludeStatsBlock;
  interludeAllTime: OpInterludeStatsBlock;
  nextTypeLabel: string;
  showCorrect: boolean;
  correctAnswerText: string;
  fastestRecordBroken: boolean;
}

export function emptyOpDisplayCommand(): OpDisplayCommand {
  return {
    face: 'topics',
    kind: 'quiz',
    nonce: 0,
    title: '',
    board: '',
    roundId: null,
    extraGameId: '',
    scoreScope: 'total',
    topics: [],
    prompt: '',
    sortLabel: '',
    rows: [],
    sample: false,
    clockPhase: '',
    clockTotalMs: 0,
    clockLeftMs: 0,
    clockEndsAt: 0,
    clockHold: false,
    podiumStep: -1,
    revealMode: 'off',
    revealCount: 0,
    revealEveryMs: 0,
    revealStartedAt: 0,
    type: '',
    answers: [],
    matches: [],
    categories: [],
    mediaUrl: '',
    timeSec: 0,
    teams: [],
    answerCount: null,
    rosterCount: null,
    reactGlyph: '',
    reactAt: 0,
    scoreDecimals: 0,
    showCorrect: false,
    corrects: [],
    correctText: '',
    tipName: '',
    tipTeam: '',
    mosaicOutTeamIds: [],
    rulesTitle: '',
    rulesSubtitle: '',
    rulesVariant: '',
    rulesTiles: [],
    rulesScoring: {},
    rulesFlow: [],
    interlude: null,
  };
}

export function emptyOpInterludeStatsBlock(): OpInterludeStatsBlock {
  return {
    correctPct: null,
    fastestElapsedSec: null,
    fastestNickname: '',
    fastestTeamName: '',
    reactions: { heart: 0, laugh: 0, fire: 0, sad: 0, poop: 0 },
  };
}

function interludeReactionCount(block: Record<string, unknown>, key: keyof OpInterludeReactions): number {
  const cap = key.charAt(0).toUpperCase() + key.slice(1);
  const bag = asRecord(block.Reactions) || asRecord(block.reactions);
  const fromBag = bag ? Number(bag[cap] ?? bag[key]) : NaN;
  if (Number.isFinite(fromBag)) return Math.max(0, fromBag);
  const flat = Number(block[`React${cap}`] ?? block[`react${cap}`]);
  return Number.isFinite(flat) ? Math.max(0, flat) : 0;
}

function parseInterludeStatsBlock(raw: unknown): OpInterludeStatsBlock {
  const block = asRecord(raw) || {};
  const fastest = asRecord(block.Fastest) || asRecord(block.fastest);
  const sec = Number(
    block.FastestElapsedSec ??
      block.fastestElapsedSec ??
      fastest?.ElapsedSec ??
      fastest?.elapsedSec
  );
  return {
    correctPct: Number.isFinite(Number(block.CorrectPct ?? block.correctPct))
      ? Number(block.CorrectPct ?? block.correctPct)
      : null,
    fastestElapsedSec: Number.isFinite(sec) ? sec : null,
    fastestNickname: String(
      block.FastestNickname ?? block.fastestNickname ?? fastest?.Nickname ?? fastest?.nickname ?? ''
    ).trim(),
    fastestTeamName: String(
      block.FastestTeamName ?? block.fastestTeamName ?? fastest?.TeamName ?? fastest?.teamName ?? ''
    ).trim(),
    reactions: {
      heart: interludeReactionCount(block, 'heart'),
      laugh: interludeReactionCount(block, 'laugh'),
      fire: interludeReactionCount(block, 'fire'),
      sad: interludeReactionCount(block, 'sad'),
      poop: interludeReactionCount(block, 'poop'),
    },
  };
}

function interludeFastestRecordBroken(
  src: Record<string, unknown>,
  now: OpInterludeStatsBlock,
  allTime: OpInterludeStatsBlock
): boolean {
  const flag = src.FastestRecordBroken ?? src.fastestRecordBroken ?? src.RecordBroken ?? src.recordBroken;
  if (flag === true || flag === 1 || flag === '1' || String(flag).toLowerCase() === 'true') return true;
  const nowSec = now.fastestElapsedSec;
  const allSec = allTime.fastestElapsedSec;
  if (nowSec == null || nowSec < 0 || !now.fastestNickname) return false;
  const prev = Number(
    src.PreviousAllTimeFastestElapsedSec ??
      src.previousAllTimeFastestElapsedSec ??
      src.AllTimeFastestBeforeSec ??
      src.allTimeFastestBeforeSec
  );
  if (Number.isFinite(prev) && prev > 0 && nowSec < prev - 0.0005) return true;
  if (allSec == null || allSec < 0) return true;
  /* A frissített AllTime már a mostani győztest mutatja; a korábbi rekord lassabb volt. */
  if (allSec < nowSec - 0.0005) return false;
  return true;
}

export function opInterludeFromCast(raw: unknown): OpInterludeView | null {
  const src = flattenCast(raw);
  const face = String(src.Face ?? src.face ?? src.Screen ?? src.screen ?? '').trim().toLowerCase();
  if (face !== 'interlude') return null;
  const now = parseInterludeStatsBlock(asRecord(src.Now) || asRecord(src.now) || src);
  const allTime = parseInterludeStatsBlock(asRecord(src.AllTime) || asRecord(src.allTime) || src);
  const next = asRecord(src.Next) || asRecord(src.next);
  const questionNo = Number(src.QuestionNo ?? src.questionNo ?? next?.No ?? next?.no) || 0;
  const roundQuestionCount =
    Number(src.RoundQuestionCount ?? src.roundQuestionCount ?? next?.Total ?? next?.total) || 0;
  return {
    topic: String(src.TopicName ?? src.topicName ?? src.Title ?? src.title ?? '').trim(),
    questionNo,
    roundQuestionCount,
    interludeNow: now,
    interludeAllTime: allTime,
    nextTypeLabel: String(
      src.NextTypeLabel ?? src.nextTypeLabel ?? next?.TypeLabel ?? next?.typeLabel ?? ''
    ).trim(),
    showCorrect: Boolean(src.ShowCorrect ?? src.showCorrect),
    correctAnswerText: String(src.CorrectAnswerText ?? src.correctAnswerText ?? '').trim(),
    fastestRecordBroken: interludeFastestRecordBroken(src, now, allTime),
  };
}

function asCommand(value: Partial<OpDisplayCommand> | null | undefined): OpDisplayCommand | null {
  if (!value || !value.face) return null;
  return {
    ...emptyOpDisplayCommand(),
    ...value,
    topics: value.topics || [],
    rows: (value.rows || []).map((row) => ({
      name: row.name,
      team: row.team || '',
      points: Number(row.points) || 0,
      previousPoints: Number(row.previousPoints) || 0,
    })),
    answers: value.answers || [],
    matches: value.matches || [],
    categories: value.categories || [],
    corrects: value.corrects || [],
    teams: value.teams || [],
    mosaicOutTeamIds: value.mosaicOutTeamIds || [],
    rulesTiles: value.rulesTiles || [],
    rulesScoring: value.rulesScoring || {},
    rulesFlow: value.rulesFlow || [],
    board: String(value.board || ''),
    roundId: value.roundId ?? null,
    extraGameId: String(value.extraGameId || '').trim().toUpperCase(),
    scoreScope:
      value.scoreScope === 'round' || value.scoreScope === 'game' || value.scoreScope === 'total'
        ? value.scoreScope
        : value.roundId
          ? 'round'
          : String(value.extraGameId || '').trim()
            ? 'game'
            : 'total',
  };
}

export function displayScoreScope(command: {
  scoreScope?: 'round' | 'game' | 'total';
  roundId?: number | null;
  extraGameId?: string;
}): 'round' | 'game' | 'total' {
  if (command.scoreScope === 'round' || command.scoreScope === 'game' || command.scoreScope === 'total') {
    return command.scoreScope;
  }
  if (command.roundId) return 'round';
  if (String(command.extraGameId || '').trim()) return 'game';
  return 'total';
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function flattenCast(raw: unknown): Record<string, unknown> {
  const cast = asRecord(raw) || {};
  const nested = asRecord(cast.Payload) || asRecord(cast.payload);
  let json: Record<string, unknown> | null = null;
  const blob = cast.PayloadJson ?? cast.payloadJson ?? nested?.PayloadJson ?? nested?.payloadJson;
  if (typeof blob === 'string' && blob.trim()) {
    try {
      json = asRecord(JSON.parse(blob));
    } catch {
      json = null;
    }
  } else {
    json = asRecord(blob);
  }
  return { ...cast, ...(nested || {}), ...(json || {}) };
}

/** A Cast / ping hordoz-e kifejezett tippelő mezőt (akkor is, ha üres: „nincs tippelő”). */
export function castCarriesTip(raw: unknown): boolean {
  const src = flattenCast(raw);
  return ['TipName', 'tipName', 'MosaicTipName', 'mosaicTipName'].some((key) => key in src);
}

/**
 * A Cast / ping tippelő mezői. `carries` = a kulcs jelen van (üres érték = szándékos „nincs tippelő”);
 * vékony pingnél `carries` false, és a hívó tartsa meg a korábbi tippelőt.
 */
export function castTipFields(raw: unknown): { carries: boolean; name: string; team: string } {
  const src = flattenCast(raw);
  const carries = castCarriesTip(raw);
  const name = String(src.TipName ?? src.tipName ?? src.MosaicTipName ?? src.mosaicTipName ?? '').trim();
  const team = String(src.TipTeam ?? src.tipTeam ?? src.MosaicTipTeam ?? src.mosaicTipTeam ?? '').trim();
  return { carries, name, team: name ? team : '' };
}

export interface OpNextCue {
  no: number;
  total: number;
  typeCode: string;
}

/**
 * A kvízmester a lobby Castban elküldi, hányadik kérdés jön és milyen típusú (`Next`).
 * A játékos a GET `DisplayCast` sorából olvassa, a pending kérdéseket ugyanis nem kapja meg.
 */
export function readOpNextCue(raw: unknown): OpNextCue | null {
  const src = flattenCast(raw);
  const face = String(src.Face ?? src.face ?? '').trim().toLowerCase();
  if (face !== 'lobby') return null;
  const next = asRecord(src.Next) || asRecord(src.next);
  if (!next) return null;
  const no = Number(next.No ?? next.no);
  const total = Number(next.Total ?? next.total);
  if (!Number.isFinite(no) || !Number.isFinite(total) || no < 1 || total < 1 || no > total) return null;
  return { no, total, typeCode: String(next.TypeCode ?? next.typeCode ?? '').trim() };
}

function castRows(raw: unknown): OpDisplayRow[] {
  const list = Array.isArray(raw) ? raw : [];
  return list
    .map((item) => {
      const row = asRecord(item);
      if (!row) return null;
      const name = String(row.Name ?? row.name ?? '').trim();
      if (!name) return null;
      return {
        name,
        team: String(row.Team ?? row.team ?? row.TeamName ?? row.teamName ?? '').trim(),
        points: Number(row.Points ?? row.points ?? row.F ?? row.f ?? 0) || 0,
        previousPoints: Number(row.PreviousPoints ?? row.previousPoints ?? 0) || 0,
      };
    })
    .filter((row): row is OpDisplayRow => Boolean(row));
}

function castStrings(raw: unknown): string[] {
  return Array.isArray(raw) ? raw.map((item) => String(item ?? '')) : [];
}

function castTopics(raw: unknown): OpDisplayTopic[] {
  const list = Array.isArray(raw) ? raw : [];
  return list
    .map((item) => {
      const row = asRecord(item);
      if (!row) return null;
      const title = String(row.title ?? row.Title ?? row.TopicName ?? '').trim();
      if (!title) return null;
      return { id: String(row.id ?? row.Id ?? row.ID ?? title), title };
    })
    .filter((row): row is OpDisplayTopic => Boolean(row));
}

function castTeams(raw: unknown): OpDisplayLobbyTeam[] {
  const list = Array.isArray(raw) ? raw : [];
  return list
    .map((item): OpDisplayLobbyTeam | null => {
      const row = asRecord(item);
      if (!row) return null;
      const members = (Array.isArray(row.members ?? row.Members) ? (row.members ?? row.Members) : []) as unknown[];
      return {
        id: Number(row.id ?? row.Id ?? row.ID ?? row.TeamID) || 0,
        name: String(row.name ?? row.Name ?? ''),
        imageUrl: String(row.imageUrl ?? row.ImageUrl ?? ''),
        members: members
          .map((member) => asRecord(member))
          .filter((member): member is Record<string, unknown> => Boolean(member))
          .map((member) => ({
            nickname: String(member.nickname ?? member.Nickname ?? ''),
            online: (member.online ?? member.Online) !== false,
          })),
      };
    })
    .filter((row): row is OpDisplayLobbyTeam => Boolean(row));
}

const RULES_MAX_TILES = 3;
const RULES_MAX_FLOW = 6;

function castText(raw: unknown): string {
  return raw == null || typeof raw === 'object' ? '' : String(raw).trim();
}

/** Csempe / jelvény: `{ Icon, Label, Value? }` (PascalCase + camelCase); címke és érték nélküli elem kiesik. */
function castRulesBadges(raw: unknown): OpRulesBadge[] {
  const list = Array.isArray(raw) ? raw : [];
  return list
    .map((item): OpRulesBadge | null => {
      const row = asRecord(item);
      if (!row) return null;
      const label = castText(row.Label ?? row.label);
      const value = castText(row.Value ?? row.value);
      const icon = castText(row.Icon ?? row.icon);
      if (!label && !value) return null;
      return { label, ...(icon ? { icon } : {}), ...(value ? { value } : {}) };
    })
    .filter((row): row is OpRulesBadge => Boolean(row));
}

function castRulesPlaces(raw: unknown): OpRulesPlace[] {
  const list = Array.isArray(raw) ? raw : [];
  return list
    .map((item): OpRulesPlace | null => {
      const row = asRecord(item);
      if (!row) return null;
      const place = Math.floor(Number(row.Place ?? row.place));
      const rawPoints = row.Points ?? row.points;
      const points = typeof rawPoints === 'number' && Number.isFinite(rawPoints) ? rawPoints : castText(rawPoints);
      if (!Number.isFinite(place) || place < 1 || points === '') return null;
      return { place, points };
    })
    .filter((row): row is OpRulesPlace => Boolean(row));
}

function castRulesScoring(raw: unknown): OpRulesScoring {
  const src = asRecord(raw);
  if (!src) return {};
  const badges = castRulesBadges(src.Badges ?? src.badges);
  const podiumSrc = asRecord(src.Podium ?? src.podium);
  const places = podiumSrc ? castRulesPlaces(podiumSrc.Places ?? podiumSrc.places) : [];
  const heading = podiumSrc ? castText(podiumSrc.Heading ?? podiumSrc.heading) : '';
  const tieRaw = src.TieNote ?? src.tieNote;
  const tieNote = tieRaw === true || tieRaw === 1 || String(tieRaw).toLowerCase() === 'true';
  return {
    ...(badges.length ? { badges } : {}),
    ...(places.length ? { podium: { ...(heading ? { heading } : {}), places } } : {}),
    ...(tieNote ? { tieNote: true } : {}),
  };
}

function castRulesFlow(raw: unknown): OpRulesFlowStep[] {
  const list = Array.isArray(raw) ? raw : [];
  return list
    .map((item): OpRulesFlowStep | null => {
      const row = asRecord(item);
      if (!row) return null;
      const label = castText(row.Label ?? row.label);
      const icon = castText(row.Icon ?? row.icon);
      if (!label && !icon) return null;
      return { label, ...(icon ? { icon } : {}) };
    })
    .filter((row): row is OpRulesFlowStep => Boolean(row))
    .slice(0, RULES_MAX_FLOW);
}

function castCount(raw: unknown): number | null {
  if (raw == null || raw === '') return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

export function commandToCastPayload(command: OpDisplayCommand): Record<string, unknown> {
  const extraGameId = String(command.extraGameId || '').trim().toUpperCase();
  const roundId = command.roundId != null && command.roundId > 0 ? command.roundId : null;
  const scoreScope = displayScoreScope(command);
  const board =
    command.board ||
    (scoreScope === 'game' || command.kind === 'game' ? 'games' : 'quiz');
  return {
    Face: command.face,
    face: command.face,
    Kind: command.kind,
    Board: board,
    ScoreScope: scoreScope,
    Scope: scoreScope === 'round' ? 'round' : 'total',
    RoundID: roundId || undefined,
    RoundId: roundId || undefined,
    ExtraGameId: extraGameId || undefined,
    extraGameId: extraGameId || undefined,
    Title: command.title,
    Prompt: command.prompt,
    SortLabel: command.sortLabel,
    Type: command.type,
    Rows: command.rows.map((row, index) => ({
      Name: row.name,
      Team: row.team,
      Points: row.points,
      PreviousPoints: row.previousPoints,
      Place: index + 1,
    })),
    RevealMode: command.revealMode,
    RevealCount: command.revealCount,
    RevealEveryMs: command.revealEveryMs,
    RevealStartedAt: command.revealStartedAt,
    PodiumStep: command.podiumStep,
    Sample: command.sample,
    ScoreDecimals: command.scoreDecimals,
    ClockPhase: command.clockPhase,
    ClockHold: command.clockHold,
    ClockLeftMs: command.clockLeftMs,
    ClockTotalMs: command.clockTotalMs,
    ClockEndsAt: command.clockEndsAt,
    TipName: command.tipName,
    TipTeam: command.tipTeam,
    MosaicOutTeamIds: command.mosaicOutTeamIds,
    Topics: command.topics,
    Teams: command.teams,
    Answers: command.answers,
    Matches: command.matches,
    Categories: command.categories,
    MediaUrl: command.mediaUrl,
    TimeSec: command.timeSec,
    AnswerCount: command.answerCount,
    RosterCount: command.rosterCount,
    ShowCorrect: command.showCorrect,
    Corrects: command.corrects,
    CorrectText: command.correctText,
    Nonce: command.nonce,
    ...(command.face === 'rules'
      ? {
          Title: command.rulesTitle || command.title,
          Subtitle: command.rulesSubtitle,
          Variant: command.rulesVariant || undefined,
          Tiles: command.rulesTiles.slice(0, RULES_MAX_TILES).map((tile) => ({
            Icon: tile.icon || undefined,
            Label: tile.label,
            Value: tile.value || undefined,
          })),
          Scoring: {
            Badges: (command.rulesScoring.badges || []).map((badge) => ({
              Icon: badge.icon || undefined,
              Label: badge.label,
              Value: badge.value || undefined,
            })),
            Podium: command.rulesScoring.podium
              ? {
                  Heading: command.rulesScoring.podium.heading || undefined,
                  Places: command.rulesScoring.podium.places.map((p) => ({ Place: p.place, Points: p.points })),
                }
              : undefined,
            TieNote: command.rulesScoring.tieNote ? true : undefined,
          },
          Flow: command.rulesFlow.slice(0, RULES_MAX_FLOW).map((step) => ({
            Icon: step.icon || undefined,
            Label: step.label,
          })),
        }
      : {}),
  };
}

export function commandFromCast(raw: unknown): OpDisplayCommand | null {
  const src = flattenCast(raw);
  const face = String(src.Face ?? src.face ?? '').trim().toLowerCase();
  if (!['join', 'topics', 'draw', 'lobby', 'question', 'results', 'rules', 'interlude'].includes(face)) {
    return null;
  }
  if (face === 'interlude') {
    const interlude = opInterludeFromCast(src);
    if (!interlude) return null;
    const kindRaw = String(src.Kind ?? src.kind ?? '').trim().toLowerCase();
    const kind: OpDisplayCommand['kind'] =
      kindRaw === 'game' || kindRaw === 'extra' ? 'game' : 'quiz';
    return asCommand({
      face: 'interlude',
      kind,
      title: interlude.topic,
      nonce: Number(src.Nonce ?? src.nonce) || Date.now(),
      interlude,
    });
  }
  const kind = String(src.Kind ?? src.kind ?? '').trim().toLowerCase() === 'game' ? 'game' : 'quiz';
  const board = String(src.Board ?? src.board ?? '').trim().toLowerCase();
  const extraGameId = String(src.ExtraGameId ?? src.extraGameId ?? src.ExtraGameID ?? '')
    .trim()
    .toUpperCase();
  const roundId = Number(src.RoundID ?? src.roundId ?? src.RoundId);
  const scopeRaw = String(src.ScoreScope ?? src.scoreScope ?? '')
    .trim()
    .toLowerCase();
  const scoreScope: OpDisplayCommand['scoreScope'] = extraGameId
    ? 'game'
    : Number.isFinite(roundId) && roundId > 0
      ? 'round'
      : scopeRaw === 'round' || scopeRaw === 'game' || scopeRaw === 'total'
        ? scopeRaw
        : 'total';
  return asCommand({
    face: face as OpDisplayFace,
    kind,
    board: board || (scoreScope === 'game' || kind === 'game' ? 'games' : 'quiz'),
    extraGameId,
    roundId: Number.isFinite(roundId) && roundId > 0 ? roundId : null,
    scoreScope,
    title: String(src.Title ?? src.title ?? ''),
    prompt: String(src.Prompt ?? src.prompt ?? ''),
    sortLabel: String(src.SortLabel ?? src.sortLabel ?? ''),
    type: String(src.Type ?? src.type ?? ''),
    rows: castRows(src.Rows ?? src.rows),
    sample: Boolean(src.Sample ?? src.sample),
    scoreDecimals: Number(src.ScoreDecimals ?? src.scoreDecimals) === 2 ? 2 : 0,
    revealMode: String(src.RevealMode ?? src.revealMode ?? 'off') as OpRevealMode,
    revealCount: Number(src.RevealCount ?? src.revealCount) || 0,
    revealEveryMs: Number(src.RevealEveryMs ?? src.revealEveryMs) || 0,
    revealStartedAt: Number(src.RevealStartedAt ?? src.revealStartedAt) || 0,
    podiumStep: Number(src.PodiumStep ?? src.podiumStep ?? -1),
    clockPhase: String(src.ClockPhase ?? src.clockPhase ?? '') as OpDisplayClockPhase,
    clockHold: Boolean(src.ClockHold ?? src.clockHold),
    clockLeftMs: Number(src.ClockLeftMs ?? src.clockLeftMs) || 0,
    clockTotalMs: Number(src.ClockTotalMs ?? src.clockTotalMs) || 0,
    clockEndsAt: Number(src.ClockEndsAt ?? src.clockEndsAt) || 0,
    tipName: String(src.TipName ?? src.tipName ?? ''),
    tipTeam: String(src.TipTeam ?? src.tipTeam ?? ''),
    mosaicOutTeamIds: (Array.isArray(src.MosaicOutTeamIds ?? src.mosaicOutTeamIds)
      ? ((src.MosaicOutTeamIds ?? src.mosaicOutTeamIds) as unknown[])
      : []
    )
      .map(Number)
      .filter((id) => Number.isFinite(id) && id > 0),
    topics: castTopics(src.Topics ?? src.topics),
    teams: castTeams(src.Teams ?? src.teams),
    answers: castStrings(src.Answers ?? src.answers),
    matches: castStrings(src.Matches ?? src.matches),
    categories: castStrings(src.Categories ?? src.categories),
    mediaUrl: String(src.MediaUrl ?? src.mediaUrl ?? ''),
    timeSec: Number(src.TimeSec ?? src.timeSec) || 0,
    answerCount: castCount(src.AnswerCount ?? src.answerCount),
    rosterCount: castCount(src.RosterCount ?? src.rosterCount),
    showCorrect: Boolean(src.ShowCorrect ?? src.showCorrect),
    corrects: (Array.isArray(src.Corrects ?? src.corrects) ? ((src.Corrects ?? src.corrects) as unknown[]) : []).map(
      (value) => value === true || value === 1 || value === '1' || String(value).toLowerCase() === 'true'
    ),
    correctText: String(src.CorrectText ?? src.correctText ?? ''),
    rulesTitle: face === 'rules' ? String(src.Title ?? src.title ?? '') : '',
    rulesSubtitle: String(src.Subtitle ?? src.subtitle ?? ''),
    /* A korábbi kliens `Sections[]` / `Step` / `StepCount` mezőit csendben figyelmen kívül hagyjuk. */
    rulesVariant: face === 'rules' ? castText(src.Variant ?? src.variant).toLowerCase() : '',
    rulesTiles: castRulesBadges(src.Tiles ?? src.tiles).slice(0, RULES_MAX_TILES),
    rulesScoring: castRulesScoring(src.Scoring ?? src.scoring),
    rulesFlow: castRulesFlow(src.Flow ?? src.flow),
    nonce: Number(src.Nonce ?? src.nonce) || 0,
    interlude: null,
  });
}

export type OpPlayerFace = 'idle' | 'lobby' | 'results' | '';
