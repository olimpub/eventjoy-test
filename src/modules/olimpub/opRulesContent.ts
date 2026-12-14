/**
 * OlimPub "Játékszabály" kivetítő: az egyoldalas ikonos plakát tartalmának összeállítása.
 *
 * Tiszta, állapotmentes modul (nincs store / API): a bemenet a forduló típusa és az élő adatból ismert
 * számok, a kimenet a `rules` face (`OpDisplayRules`) `{ title, subtitle, variant, tiles, scoring, flow }` tartalma.
 * Nincs benne mondat: ikon + rövid címke (2-3 szó) + nagy érték. A pontértékek a szerver tényleges
 * pontozását tükrözik; belső képlet nincs benne, köztes (nem ismert) pontszámot nem találunk ki.
 * Ha egy szám (kérdésszám, időlimit) nem ismert, kimarad az érték, nem találunk ki értéket.
 */
import type {
  OpRulesBadge,
  OpRulesFlowStep,
  OpRulesPlace,
  OpRulesScoring,
} from './components/OpDisplayRules.vue';

export type OpRulesVariant = 'main_quiz' | 'duel' | 'fast_5' | 'mozaik' | 'karaoke' | 'manual';

export interface OpRulesContext {
  /** `RoundTypeCode`: `main_quiz` | `duel_speed` | `fast_5` | `manual_display`. Ismeretlen / üres: fő kvíz. */
  roundTypeCode?: string | null;
  /** Extra játék azonosító: `EG1` Párbaj, `EG2` Mozaik, `EG3` Karaoke. */
  extraGameId?: string | null;
  /** A forduló neve (téma), ha van. */
  roundName?: string | null;
  /** A fordulóban lévő kérdések száma, ha ismert. */
  questionCount?: number | null;
  /** Kérdésenkénti időlimit másodpercben, ha ismert. */
  timeSec?: number | null;
  /** A fordulóban előforduló kérdéstípusok száma, ha ismert (Párbajnál alapértelmezés: 1). */
  questionTypeCount?: number | null;
}

export interface OpRulesPoster {
  title: string;
  subtitle: string;
  variant: OpRulesVariant;
  /** Max 3 csempe. */
  tiles: OpRulesBadge[];
  scoring: OpRulesScoring;
  flow: OpRulesFlowStep[];
}

/** Az extra játék azonosítója a forduló típusából és (tartalékként) a nevéből; ha nem állapítható meg: ''. */
export function inferOpExtraGameId(roundTypeCode?: string | null, roundName?: string | null): string {
  const code = String(roundTypeCode || '').trim().toLowerCase();
  if (code === 'duel_speed') return 'EG1';
  if (code !== 'manual_display') return '';
  const name = String(roundName || '');
  if (/mozaik/i.test(name)) return 'EG2';
  if (/karaoke/i.test(name)) return 'EG3';
  return '';
}

export function resolveOpRulesVariant(ctx: OpRulesContext): OpRulesVariant {
  const code = String(ctx.roundTypeCode || '').trim().toLowerCase();
  const extra = String(ctx.extraGameId || '').trim().toUpperCase();
  if (code === 'duel_speed' || extra === 'EG1') return 'duel';
  if (code === 'fast_5') return 'fast_5';
  if (code === 'manual_display' || extra === 'EG2' || extra === 'EG3') {
    if (extra === 'EG2') return 'mozaik';
    if (extra === 'EG3') return 'karaoke';
    return 'manual';
  }
  return 'main_quiz';
}

const VARIANT_LABEL: Record<OpRulesVariant, string> = {
  main_quiz: 'Fő kvíz',
  duel: 'Párbaj',
  fast_5: 'Gyorsasági',
  mozaik: 'Mozaik',
  karaoke: 'Karaoke',
  manual: 'Extra játék',
};

function positive(value: number | null | undefined): number | null {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : null;
}

function subtitleFor(variant: OpRulesVariant, ctx: OpRulesContext): string {
  const label = VARIANT_LABEL[variant];
  const name = String(ctx.roundName || '').trim();
  if (!name || name.toLowerCase() === label.toLowerCase()) return label;
  return `${label} · ${name}`;
}

/** Csapatjáték csempe (Gyorsasági); a kérdésszám csak akkor kerül rá, ha ismert. */
function teamTile(ctx: OpRulesContext, withCount: boolean): OpRulesBadge {
  const count = withCount ? positive(ctx.questionCount) : null;
  return { icon: 'sym_r_groups', label: 'Csapatjáték', ...(count ? { value: `${count} kérdés` } : {}) };
}

/** Kérdésszám csempe; a szám csak akkor kerül rá, ha ismert. */
function questionsTile(ctx: OpRulesContext, label: string): OpRulesBadge {
  const count = positive(ctx.questionCount);
  return { icon: 'sym_r_help', label, ...(count ? { value: `${count} kérdés` } : {}) };
}

function phoneTile(): OpRulesBadge {
  return { icon: 'sym_r_smartphone', label: 'Telefonon válasz' };
}

function timeTile(ctx: OpRulesContext, knownLabel: string, unknownLabel: string): OpRulesBadge {
  const time = positive(ctx.timeSec);
  return time
    ? { icon: 'sym_r_timer', value: `${time} mp`, label: knownLabel }
    : { icon: 'sym_r_timer', label: unknownLabel };
}

function tilesFor(variant: OpRulesVariant, ctx: OpRulesContext): OpRulesBadge[] {
  switch (variant) {
    case 'main_quiz':
      /* Az időlimit kérdésenként eltérhet: ismeretlen (nem fix) esetben a szokásos 20–40 mp sáv. */
      return [
        phoneTile(),
        {
          icon: 'sym_r_timer',
          value: positive(ctx.timeSec) ? `${positive(ctx.timeSec)} mp` : '20–40 mp',
          label: 'Kérdésenként',
        },
        questionsTile(ctx, 'Több kérdéstípus'),
      ];
    case 'duel':
      return [
        { icon: 'sym_r_timer', value: '15 mp', label: 'Egy kérdés' },
        { icon: 'sym_r_check_circle', value: '1', label: 'Jó válasz' },
        questionsTile(ctx, `${positive(ctx.questionTypeCount) ?? 1} kérdéstípus`),
      ];
    case 'fast_5':
      return [phoneTile(), timeTile(ctx, 'Azonnal indul', 'Azonnal indul'), teamTile(ctx, true)];
    case 'mozaik':
      return [
        { icon: 'sym_r_grid_view', label: 'Kép a kivetítőn' },
        { icon: 'sym_r_smartphone', label: 'Tipp telefonon' },
        { icon: 'sym_r_gavel', label: 'Kvízmester dönt' },
      ];
    case 'karaoke':
      /* Kimenő fellépő: csapata +10 (nem „pro” egyedi pont). */
      return [
        { icon: 'sym_r_mic', label: 'Kimész és énekelsz' },
        { icon: 'sym_r_groups', label: 'Csapatod kap pontot' },
        { icon: 'sym_r_theater_comedy', label: 'Show' },
      ];
    default:
      return [
        { icon: 'sym_r_sports_esports', label: 'Extra játék' },
        { icon: 'sym_r_gavel', label: 'Kvízmester dönt' },
        { icon: 'sym_r_groups', label: 'Csapatjáték' },
      ];
  }
}

function podium(heading: string, points: Array<number | string>): { heading: string; places: OpRulesPlace[] } {
  return { heading, places: points.map((p, i) => ({ place: i + 1, points: p })) };
}

function scoringFor(variant: OpRulesVariant): OpRulesScoring {
  switch (variant) {
    case 'main_quiz':
      /* Pontos köztes értéket helyezésenként nem ismerünk: csak az 1. hely (100) szerepel. */
      return {
        badges: [
          { icon: 'sym_r_bolt', label: 'Gyors' },
          { icon: 'sym_r_check_circle', label: 'Pontos' },
          { icon: 'sym_r_groups', label: 'Csapat bónusz' },
        ],
        podium: podium('Forduló végén', [100]),
        tieNote: true,
      };
    case 'duel':
      return {
        badges: [{ icon: 'sym_r_bolt', label: 'A leggyorsabb csapata' }],
        podium: podium('Minden kérdés után', [20, 10, 5]),
      };
    case 'fast_5':
      return {
        badges: [{ icon: 'sym_r_bolt', label: 'Leggyorsabb helyes' }],
        podium: podium('Forduló végén', [50, 40, 30, 20, 10]),
        tieNote: true,
      };
    case 'mozaik':
      return {
        badges: [
          { icon: 'sym_r_check_circle', label: 'Helyes', value: '+10' },
          { icon: 'sym_r_cancel', label: 'Téves', value: 'Kiesik' },
        ],
      };
    case 'karaoke':
      return { badges: [{ icon: 'sym_r_star', label: 'Fellépő csapata', value: '+10' }] };
    default:
      return { badges: [{ icon: 'sym_r_scoreboard', label: 'Kézi pont' }] };
  }
}

function flowFor(variant: OpRulesVariant): OpRulesFlowStep[] {
  switch (variant) {
    case 'main_quiz':
    case 'duel':
      /* Fő kvíz és Párbaj: nincs folyamat-ikonsor. */
      return [];
    case 'fast_5':
      return [
        { icon: 'sym_r_help', label: 'Kérdés' },
        { icon: 'sym_r_smartphone', label: 'Válasz' },
        { icon: 'sym_r_emoji_events', label: 'Eredmény' },
      ];
    case 'mozaik':
      return [
        { icon: 'sym_r_assignment', label: 'Feladat' },
        { icon: 'sym_r_smartphone', label: 'Tipp' },
        { icon: 'sym_r_gavel', label: 'Döntés' },
      ];
    case 'karaoke':
      return [
        { icon: 'sym_r_mic', label: 'Kimegy' },
        { icon: 'sym_r_mic', label: 'Énekel' },
        { icon: 'sym_r_star', label: '+10 csapatnak' },
      ];
    default:
      return [];
  }
}

/**
 * A "Játékszabály" egyoldalas plakát: csempék (max 3) + pontsáv (jelvények / dobogó) + folyamat-ikonsor.
 * Ismeretlen fordulótípusnál a fő kvíz plakátját adja.
 */
export function buildOpRulesPoster(ctx: OpRulesContext = {}): OpRulesPoster {
  const variant = resolveOpRulesVariant(ctx);
  return {
    title: 'Játékszabály',
    subtitle: subtitleFor(variant, ctx),
    variant,
    tiles: tilesFor(variant, ctx),
    scoring: scoringFor(variant),
    flow: flowFor(variant),
  };
}
