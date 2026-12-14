/**
 * OlimPub "Játékszabály" kivetítő: a TV-n megjelenő szöveg összeállítása.
 *
 * Tiszta, állapotmentes modul (nincs store / API): a bemenet a forduló típusa és az élő adatból ismert
 * számok, a kimenet a `rules` face (`OpDisplayRules`) `{ title, subtitle, sections[] }` tartalma.
 * A szöveg a szerver tényleges pontozását tükrözi, köznyelven; belső képlet nincs benne.
 * Ha egy szám (kérdésszám, időlimit) nem ismert, a mondat szám nélkül szól, nem találunk ki értéket.
 */
import type { OpDisplayRulesSection } from './opDisplayChannel';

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
}

export interface OpRulesContent {
  title: string;
  subtitle: string;
  sections: OpDisplayRulesSection[];
}

export const OP_RULES_STEP_COUNT = 3;

const ICON_PLAY = 'sym_r_sports_esports';
const ICON_SCORE = 'sym_r_scoreboard';
const ICON_FLOW = 'sym_r_route';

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

/** Kérdésszám + időlimit mondat (csak az ismert részekből); üres, ha egyik sem ismert. */
function countAndTime(ctx: OpRulesContext, withTime: boolean): string {
  const count = positive(ctx.questionCount);
  const time = withTime ? positive(ctx.timeSec) : null;
  if (count && time) return `${count} kérdés lesz, kérdésenként ${time} másodperc a válaszra.`;
  if (count) return `${count} kérdés lesz, kérdésenként korlátozott idővel.`;
  if (time) return `Kérdésenként ${time} másodperc van a válaszra.`;
  return '';
}

function compact(lines: Array<string | false | null | undefined>): string[] {
  return lines.filter((line): line is string => typeof line === 'string' && line.trim().length > 0);
}

const PHONE_LINE = 'A kérdés a nagy képernyőn jelenik meg, a választ a saját telefonotokon adjátok meg.';
const TIE_LINE = 'Azonos pontszám azonos helyezést ad.';

function howToPlay(variant: OpRulesVariant, ctx: OpRulesContext): OpDisplayRulesSection {
  const heading = 'Hogyan játszunk?';
  if (variant === 'main_quiz') {
    const count = positive(ctx.questionCount);
    return {
      heading,
      icon: ICON_PLAY,
      lines: compact([
        PHONE_LINE,
        'Csapatban játszotok: a csapat teljesítménye számít.',
        'Először felolvasási idő van, ilyenkor még nem lehet válaszolni.',
        'Utána a kvízmester elindítja az órát: a lejárta előtt küldjétek be a választ.',
        count ? `Ebben a fordulóban ${count} kérdés lesz.` : 'Kérdésenként korlátozott idő van a válaszra.',
      ]),
    };
  }
  if (variant === 'duel' || variant === 'fast_5') {
    return {
      heading,
      icon: ICON_PLAY,
      lines: compact([
        PHONE_LINE,
        'Csapatban játszotok: a csapat teljesítménye számít.',
        'A kérdés megjelenésekor azonnal indul az idő, ezért a gyorsaság sokat számít.',
        countAndTime(ctx, true) || 'Kérdésenként korlátozott idő van a válaszra.',
      ]),
    };
  }
  if (variant === 'mozaik') {
    return {
      heading,
      icon: ICON_PLAY,
      lines: compact([
        'A feladat a nagy képernyőn jelenik meg, a tippet a saját telefonotokon adjátok meg.',
        'Csapatban játszotok: a csapat teljesítménye számít.',
        'A kvízmester dönti el, hogy a tipp jó-e.',
      ]),
    };
  }
  if (variant === 'karaoke') {
    return {
      heading,
      icon: ICON_PLAY,
      lines: compact([
        'A feladat a nagy képernyőn jelenik meg.',
        'Csapatban játszotok: a csapat teljesítménye számít.',
        'A kvízmester figyeli az előadást, és ő pontoz.',
      ]),
    };
  }
  return {
    heading,
    icon: ICON_PLAY,
    lines: compact([
      'A feladat a nagy képernyőn jelenik meg.',
      'Csapatban játszotok: a csapat teljesítménye számít.',
      'A kvízmester vezeti a játékot, és ő dönt a pontokról.',
    ]),
  };
}

function howToScore(variant: OpRulesVariant): OpDisplayRulesSection {
  const heading = 'Hogyan pontozunk?';
  if (variant === 'main_quiz') {
    return {
      heading,
      icon: ICON_SCORE,
      lines: [
        'Minden kérdésnél a csapatok teljesítménye alapján rangsor készül.',
        'Számít, mennyire helyes a válasz: a részben jó válaszért is jár részpont.',
        'Az alappont a kérdés nehézségétől függ: a szöveges, összetett kérdés többet ér.',
        'Számít a gyorsaság: minél előbb válaszoltok, annál több pont jár.',
        'Számít, hányan válaszoltak jól a csapatból. Hibás válaszért nincs pontlevonás.',
        'A forduló végén helyezés szerint jár pont: a legjobb csapat 100-at kap, a többi arányosan kevesebbet.',
        'Csak az a csapat kap pontot, amelyik válaszolt. ' + TIE_LINE,
      ],
      note: 'Gyors és pontos = több pont. A kvízmester kézzel is javíthat a pontszámon.',
    };
  }
  if (variant === 'duel') {
    return {
      heading,
      icon: ICON_SCORE,
      lines: [
        'Minden kérdés után azonnal pont jár a három leggyorsabb helyes válaszadó csapatnak.',
        '1. hely: 20 pont',
        '2. hely: 10 pont',
        '3. hely: 5 pont',
        'Csak a helyes válasz számít, a sorrendet a gyorsaság dönti el.',
        TIE_LINE,
      ],
      note: 'Gyors és pontos = több pont.',
    };
  }
  if (variant === 'fast_5') {
    return {
      heading,
      icon: ICON_SCORE,
      lines: [
        'Minden csapat a legjobb, vagyis a leggyorsabb helyes válaszával verseng.',
        'A pont a forduló végén jár, helyezés szerint:',
        '1. hely: 50 pont · 2. hely: 40 pont · 3. hely: 30 pont',
        '4. hely: 20 pont · 5. hely: 10 pont',
        'Csak az a csapat kap pontot, amelyik válaszolt.',
        TIE_LINE,
      ],
      note: 'Gyors és pontos = több pont.',
    };
  }
  if (variant === 'mozaik') {
    return {
      heading,
      icon: ICON_SCORE,
      lines: [
        'A pontot a kvízmester adja kézzel.',
        'Helyes tipp: +10 pont a csapatnak.',
        'Téves tippnél a csapat kiesik az adott kérdésből.',
        'A többi csapat ilyenkor tovább tippelhet.',
        TIE_LINE,
      ],
      note: 'Gondold végig, mielőtt tippelsz: egy téves tipp kiejti a csapatot.',
    };
  }
  if (variant === 'karaoke') {
    return {
      heading,
      icon: ICON_SCORE,
      lines: [
        'A pontot a kvízmester adja kézzel, a teljesítmény alapján.',
        'A kiemelkedő, „pro” teljesítményért +20 pont jár.',
        TIE_LINE,
      ],
      note: 'Hozz egy igazi showt: a teljesítmény számít!',
    };
  }
  return {
    heading,
    icon: ICON_SCORE,
    lines: [
      'A kvízmester pontoz: a teljesítmény alapján ad pontot a csapatoknak.',
      'Nincs automatikus számolás, a pontokat a kvízmester írja jóvá.',
      TIE_LINE,
    ],
    note: 'A kvízmester kézzel is javíthat a pontszámon.',
  };
}

function flow(variant: OpRulesVariant, ctx: OpRulesContext): OpDisplayRulesSection {
  const heading = 'A forduló menete';
  if (variant === 'main_quiz') {
    const count = positive(ctx.questionCount);
    return {
      heading,
      icon: ICON_FLOW,
      lines: compact([
        'Először témaválasztás és sorsolás a nagy képernyőn.',
        'Megjelenik a kérdés, felolvassuk, majd elindul az óra: ilyenkor válaszoltok a telefonon.',
        'Lejár az idő: kiderül a helyes válasz.',
        'Statisztikát is láttok: „Most” és „All-time” százalék, leggyorsabb válaszadó, reakciók.',
        count
          ? `A kérdések a forduló végéig ismétlődnek (összesen ${count}).`
          : 'A kérdések a forduló végéig ismétlődnek.',
        'A forduló végén eredményhirdetés jön a tabellával: a helyezések pontot érnek.',
      ]),
    };
  }
  if (variant === 'duel') {
    const count = positive(ctx.questionCount);
    return {
      heading,
      icon: ICON_FLOW,
      lines: compact([
        'Megjelenik a kérdés, és azonnal indul az idő.',
        'Válaszoltok a telefonon: a leggyorsabb helyes válaszok számítanak.',
        'Minden kérdés után azonnal kiosztjuk a pontokat: 20 / 10 / 5.',
        count
          ? `A kérdések a Párbaj végéig követik egymást (összesen ${count}).`
          : 'A kérdések a Párbaj végéig követik egymást.',
      ]),
    };
  }
  if (variant === 'fast_5') {
    const count = positive(ctx.questionCount);
    return {
      heading,
      icon: ICON_FLOW,
      lines: compact([
        'Megjelenik a kérdés, és azonnal indul az idő.',
        'Válaszoltok a telefonon: a leggyorsabb helyes válasz számít.',
        count
          ? `A kérdések a forduló végéig követik egymást (összesen ${count}).`
          : 'A kérdések a forduló végéig követik egymást.',
        'A forduló végén helyezés szerint jár a pont: 50 / 40 / 30 / 20 / 10.',
      ]),
    };
  }
  if (variant === 'mozaik') {
    return {
      heading,
      icon: ICON_FLOW,
      lines: [
        'Megjelenik a feladat a nagy képernyőn.',
        'Aki úgy érzi, tudja, a telefonján tippel.',
        'A kvízmester eldönti, hogy a tipp jó-e, és pontot ad.',
        'Téves tipp után a csapat kiesik, a többiek folytathatják.',
      ],
    };
  }
  if (variant === 'karaoke') {
    return {
      heading,
      icon: ICON_FLOW,
      lines: [
        'A feladat a nagy képernyőn jelenik meg.',
        'A kvízmester vezeti a játékot, és figyeli az előadást.',
        'A kvízmester a teljesítmény alapján pontot ad.',
      ],
    };
  }
  return {
    heading,
    icon: ICON_FLOW,
    lines: [
      'A kvízmester vezeti a játékot, és közben jelzi, mi a feladat.',
      'A kvízmester dönti el, ki mennyi pontot kap.',
      'A pontok bekerülnek az összesített állásba.',
    ],
  };
}

/**
 * A "Játékszabály" képernyő három oldala: Hogyan játszunk? / Hogyan pontozunk? / A forduló menete.
 * Ismeretlen fordulótípusnál általános (fő kvíz alapú) szabályt ad.
 */
export function buildOpRulesSections(ctx: OpRulesContext = {}): OpRulesContent {
  const variant = resolveOpRulesVariant(ctx);
  return {
    title: 'Játékszabály',
    subtitle: subtitleFor(variant, ctx),
    sections: [howToPlay(variant, ctx), howToScore(variant), flow(variant, ctx)],
  };
}
