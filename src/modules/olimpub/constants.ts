import { useMasterDataStore } from 'src/stores/masterData';
import { eventTypeHasOpFlag, eventTypeIdOf as typeIdOf } from './opData';

export { eventTypeHasOpFlag };

/** Csak fallback, amíg a típus nincs a masterben. A döntés: EventTypes.OPFlg. */
export const OP_EVENT_TYPE_ID = 43;

export const OP_DURATION_MINUTES = [60, 90, 120, 150, 180, 210, 240] as const;

export const OP_PUBLIC_SITE = 'www.eventjoy.hu';

export const OP_REACT_GLYPHS = {
  heart: '❤️',
  laugh: '😂',
  fire: '🔥',
  sad: '😢',
  poop: '💩',
} as const;

/** Verdict alatti emojik: összes kattintás / kérdés (több ugyanarra is mehet). */
export const OP_REACT_MAX_TAPS_PER_QUESTION = 8;
/** Dupla-tap és szerver terhelés ellen (ms). */
export const OP_REACT_TAP_COOLDOWN_MS = 350;

export type OpReactId = keyof typeof OP_REACT_GLYPHS;

export function opReactGlyph(id: string): string {
  return OP_REACT_GLYPHS[id as OpReactId] || '';
}

export function opJoinAbsoluteUrl(): string {
  if (typeof window === 'undefined') return '/olimpub/join';
  const base = String(process.env.VUE_ROUTER_BASE || '/').replace(/\/+$/, '');
  return `${window.location.origin}${base}/olimpub/join`;
}

export const OP_EXTRA_GAMES = [
  { id: 'EG1', title: 'Párbaj', total: 5 },
  { id: 'EG2', title: 'Mozaik', total: 6 },
  { id: 'EG3', title: 'Karaoke', total: null },
  { id: 'EG4', title: 'Fordított', total: 5 },
  { id: 'EG5', title: 'Generációk', total: 5 },
  { id: 'EG6', title: 'Műsorvezető', total: 5 },
  { id: 'EG7', title: 'Filmguru', total: 5 },
  { id: 'EG8', title: 'Ki beszél?', total: 5 },
] as const;

function foldExtraKey(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');
}

export const OP_ROUND_TYPES = [
  { code: 'main_quiz', title: 'Fő kvíz', kind: 'quiz' },
  { code: 'duel_speed', title: 'Párbaj', kind: 'game' },
  { code: 'fast_5', title: 'Gyorsasági', kind: 'game' },
  { code: 'manual_display', title: 'Színpad', kind: 'game' },
] as const;

export type OpRoundTypeCode = (typeof OP_ROUND_TYPES)[number]['code'];

export const OP_PENALTY_LABELS: Record<string, string> = {
  mozaik_correct: 'Mozaik helyes válasz',
  mozaik_wrong: 'Mozaik kiesés',
  karaoke_pro: 'Karaoke',
  cheat: 'Csalás',
  manual_plus: 'Kézi plusz',
  manual_minus: 'Kézi mínusz',
};

export interface OpRoundScoringInfo {
  summary: string;
  rows: { label: string; text: string }[];
  note?: string;
}

/** Kvízmesternek: hogyan számol a szerver fordulótípusonként (docs/olimpub-v2-struktura-fe.md, 2. pont). Csak tájékoztatás, a számítás a BE-n fut. */
export const OP_ROUND_SCORING: Record<OpRoundTypeCode, OpRoundScoringInfo> = {
  main_quiz: {
    summary: 'Csapatátlag és sebesség, a forduló végén helyezés szerinti pont.',
    rows: [
      { label: 'Nyers pont', text: 'Csapatátlag + sebesség' },
      { label: 'Mikor jár az F pont', text: 'A forduló lezárásakor' },
      { label: 'F pont skála', text: 'Dinamikus: 100-tól lefelé, a résztvevő csapatok számától függően' },
    ],
    note: 'Csak az a csapat számít résztvevőnek, amelyik legalább 1 választ beküldött. A többi csapat 0 F pontot kap, és a legutolsó helyezést.',
  },
  duel_speed: {
    summary: 'A leggyorsabb helyes válasz nyer, az F pont kérdésenként azonnal jár.',
    rows: [
      { label: 'Nyers pont', text: 'A leggyorsabb helyes csapattag ideje alapján (100000 − ms)' },
      { label: 'Mikor jár az F pont', text: 'Minden kérdés leállításakor, azonnal' },
      { label: 'F pont skála', text: 'Fix: 1. hely 20, 2. hely 10, 3. hely 5' },
    ],
  },
  fast_5: {
    summary: 'A leggyorsabb válasz számít, az F pont a forduló végén jár.',
    rows: [
      { label: 'Nyers pont', text: 'A leggyorsabb helyes válasz ideje alapján (100000 − ms)' },
      { label: 'Mikor jár az F pont', text: 'A forduló lezárásakor' },
      { label: 'F pont skála', text: 'Fix: 1–5. hely 50, 40, 30, 20, 10' },
    ],
    note: 'Csak az a csapat számít résztvevőnek, amelyik legalább 1 választ beküldött. A többi csapat 0 F pontot kap, és a legutolsó helyezést.',
  },
  manual_display: {
    summary: 'Nincs automatikus pontozás, te adod a pontokat a ± Pont gombbal.',
    rows: [
      { label: 'Nyers pont', text: 'Nincs' },
      { label: 'F pont', text: 'Nincs, nem zárul helyezéssel' },
      { label: 'Mozaik', text: 'Helyes tipp: +10, kiesés: nem jár pont' },
      { label: 'Karaoke', text: 'Karaoke pro: +20' },
      { label: 'Kézi', text: '± Pont (Hozzáad / Elvesz): a választott érték (1, 2, 5, 10 vagy 20). Csalás: −10' },
    ],
    note: 'A pontok a kvíz F pontjaihoz adódnak hozzá, a főtáblán látszanak.',
  },
};

export function roundScoringInfo(code: unknown): OpRoundScoringInfo | null {
  const key = normalizeRoundTypeCode(code);
  return key ? OP_ROUND_SCORING[key] : null;
}

export function normalizeRoundTypeCode(raw: unknown): OpRoundTypeCode | '' {
  const key = String(raw || '').trim().toLowerCase();
  const hit = OP_ROUND_TYPES.find((row) => row.code === key);
  return hit ? hit.code : '';
}

export function roundTypeTitle(code: string): string {
  return OP_ROUND_TYPES.find((row) => row.code === code)?.title || 'Forduló';
}

export function roundTypeKind(code: string): 'quiz' | 'game' {
  return code && code !== 'main_quiz' ? 'game' : 'quiz';
}

/** A színpadi felület régi jelzése. A szervernek nem megy ki. */
export function stageMarkForRound(code: string, title = ''): string {
  /* Színpadi játék tipp nélkül (Karaoke, Folytasd): EG3. Minden más `manual_display` forduló Mozaik (EG2, tippelős).
     Ideiglenes, cím alapú jelzés, amíg a szerver nem ad forduló-szintű „tipp engedélyezve” jelzést. */
  if (code === 'manual_display') return /karaoke|folytasd/i.test(title) ? 'EG3' : 'EG2';
  if (code === 'duel_speed') return 'EG1';
  return '';
}

export function roundTypeFromImportGame(raw: string): OpRoundTypeCode {
  const folded = foldExtraKey(raw);
  if (!folded) return 'main_quiz';
  if (folded === 'eg1' || folded.includes('parbaj') || folded.includes('duel')) return 'duel_speed';
  if (
    folded === 'eg2' ||
    folded === 'eg3' ||
    folded.includes('mozaik') ||
    folded.includes('karaoke') ||
    folded.includes('manual')
  ) {
    return 'manual_display';
  }
  if (folded === 'mainquiz' || folded.includes('fokviz') || folded === 'quiz') return 'main_quiz';
  return 'fast_5';
}

export function matchOpExtraGame(
  ...values: Array<string | null | undefined>
): (typeof OP_EXTRA_GAMES)[number] | null {
  for (const value of values) {
    const text = String(value || '').trim();
    if (!text) continue;
    const folded = foldExtraKey(text);
    const numbered = text.toUpperCase().match(/\bEG\s*([1-8])\b/) || folded.match(/eg([1-8])/);
    if (numbered) {
      const id = `EG${numbered[1]}` as (typeof OP_EXTRA_GAMES)[number]['id'];
      const byId = OP_EXTRA_GAMES.find((row) => row.id === id);
      if (byId) return byId;
    }
    const hit = OP_EXTRA_GAMES.find((row) => {
      const title = foldExtraKey(row.title);
      const idFold = foldExtraKey(row.id);
      if (folded === idFold || folded === title) return true;
      return title.length >= 5 && folded.includes(title);
    });
    if (hit) return hit;
  }
  return null;
}

export function eventTypeIdOf(event: Record<string, unknown> | null | undefined): number | null {
  return typeIdOf(event);
}

export function isOlimpubEventType(eventTypeId: number | string | null | undefined): boolean {
  if (eventTypeId == null || eventTypeId === '') return false;
  const n = Number(eventTypeId);
  if (!Number.isFinite(n)) return false;
  if (n === OP_EVENT_TYPE_ID) return true;
  const type = useMasterDataStore().getEventTypeById(n);
  if (!type) return false;
  if (eventTypeHasOpFlag(type as Record<string, unknown>)) return true;
  const name = String(
    (type as { TypeName?: string; Name?: string }).TypeName ??
      (type as { Name?: string }).Name ??
      ''
  ).toLowerCase();
  return name.includes('olimpub') || name.includes('olimpu');
}

export function isOlimpubRouteName(name: unknown): boolean {
  return String(name || '').startsWith('olimpub-');
}

export const OP_QUESTION_TYPES = [
  { code: 'single', label: 'Egyválasztós', timeSec: 20 },
  { code: 'multi', label: 'Többválasztós', timeSec: 25 },
  { code: 'order', label: 'Sorrendezés', timeSec: 30 },
  { code: 'match', label: 'Párosítás', timeSec: 30 },
  { code: 'category', label: 'Kategorizálás', timeSec: 30 },
  { code: 'freetext', label: 'Szabad szöveg', timeSec: 40 },
  { code: 'no_options', label: 'Szóbeli (nincs válasz)', timeSec: 30 },
] as const;

export type OpQuestionTypeCode = (typeof OP_QUESTION_TYPES)[number]['code'];

/** Szóbeli feladat: a játékos nem válaszol és nem tippel, csak a megoldás (kvízmesternek) és a pluszpont van. */
export function isNoOptionsType(code: unknown): boolean {
  return String(code || '').trim().toLowerCase() === 'no_options';
}

/** Szöveges megoldású típus: a megoldás (szinonimák) az `Answer1`-ben, `|` jellel elválasztva. */
export function isOpTextType(code: unknown): boolean {
  const key = String(code || '').trim().toLowerCase();
  return key === 'freetext' || key === 'no_options';
}

const TYPE_ALIASES: Record<string, OpQuestionTypeCode> = {
  single: 'single',
  egyvalasztos: 'single',
  egyválasztós: 'single',
  'egy valasztos': 'single',
  feleletvalasztos: 'single',
  multi: 'multi',
  tobbvalasztos: 'multi',
  többválasztós: 'multi',
  'tobb valasztos': 'multi',
  order: 'order',
  sorrendezes: 'order',
  sorrendezés: 'order',
  sorrendezo: 'order',
  match: 'match',
  parositas: 'match',
  párosítás: 'match',
  parosito: 'match',
  pairing: 'match',
  category: 'category',
  kategorizalas: 'category',
  kategorizálás: 'category',
  kategorizalos: 'category',
  kategorizálós: 'category',
  kategoria: 'category',
  freetext: 'freetext',
  szabad: 'freetext',
  'szabad szoveg': 'freetext',
  'szabad szöveg': 'freetext',
  szabadszoveg: 'freetext',
  'free text': 'freetext',
  text: 'freetext',
  no_options: 'no_options',
  nooptions: 'no_options',
  szobeli: 'no_options',
  szóbeli: 'no_options',
  'szobeli feladat': 'no_options',
  'szóbeli feladat': 'no_options',
  'nincs valasz': 'no_options',
  'nincs válasz': 'no_options',
};

function foldTypeKey(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');
}

const TYPE_FOLD: Record<string, OpQuestionTypeCode> = {};
for (const [alias, code] of Object.entries(TYPE_ALIASES)) {
  TYPE_FOLD[foldTypeKey(alias)] = code;
}
for (const row of OP_QUESTION_TYPES) {
  TYPE_FOLD[foldTypeKey(row.code)] = row.code;
  TYPE_FOLD[foldTypeKey(row.label)] = row.code;
}

export function normalizeOpTypeCode(raw: string): OpQuestionTypeCode | null {
  const folded = foldTypeKey(raw);
  if (!folded) return null;
  if (TYPE_FOLD[folded]) return TYPE_FOLD[folded];
  const keys = Object.keys(TYPE_FOLD).sort((a, b) => b.length - a.length);
  for (const key of keys) {
    if (key.length < 6) continue;
    if (folded.includes(key)) return TYPE_FOLD[key];
  }
  return null;
}

export function opTypeLabel(code: string): string {
  return OP_QUESTION_TYPES.find((row) => row.code === code)?.label || code || 'Kérdés';
}

export function opTypeIcon(code: string): string {
  const key = String(code || '').toLowerCase();
  if (key === 'single') return 'sym_r_radio_button_checked';
  if (key === 'multi') return 'sym_r_checklist';
  if (key === 'order') return 'sym_r_format_list_numbered';
  if (key === 'match') return 'sym_r_join_inner';
  if (key === 'category') return 'sym_r_account_tree';
  if (key === 'freetext') return 'sym_r_text_fields';
  if (key === 'no_options') return 'sym_r_record_voice_over';
  return 'sym_r_help';
}

export function opDefaultTimeSec(code: string): number {
  return OP_QUESTION_TYPES.find((row) => row.code === code)?.timeSec ?? 20;
}

export function opRoundStatusLabel(code: string): string {
  const key = String(code || '').toLowerCase();
  if (key === 'active') return 'Folyamatban';
  if (key === 'closed') return 'Lezárva';
  if (key === 'published') return 'Közzétéve';
  return 'Előkészítés';
}

export function opQuestionStatusLabel(code: string): string {
  const key = String(code || '').toLowerCase();
  if (key === 'active') return 'Élő';
  if (key === 'stopped') return 'Leállítva';
  return 'Vár';
}
