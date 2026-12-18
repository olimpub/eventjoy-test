/**
 * Szerveridő-kompenzáció (OlimPub). Nincs Vue / store függősége, hogy az `opTrace` is használhassa.
 *
 * Jelölés: `offset = serverNow - clientNow` (ms). A szerver-időbélyeget (pl. `AnswerStartedAtUtc`) a helyi órára
 * `serverMs - offset` váltja át; a helyi időből a szerver szerinti idő `Date.now() + offset`.
 *
 * Minden minta `ServerUtcNow - Date.now()` (a fogadás pillanatában) = valódi eltolás - átviteli késés. A késés soha nem
 * negatív, ezért a legnagyobb minták állnak legközelebb a valósághoz: a legjobb (legnagyobb) harmad mediánját vesszük,
 * és az érték csak korlátozott lépésekben mozog (ne ugráljon a kijelzett óra).
 */

const WINDOW_SIZE = 16;
const MAX_AGE_MS = 5 * 60_000;
/** Ennyi eltérésnél a helyi óra átállt (NTP-ugrás, ébredés): a régi mintákat eldobjuk. */
const RESET_JUMP_MS = 1500;
/** Felfelé (kisebb késésű minta) gyorsabban, lefelé lassabban követünk. */
const MAX_STEP_UP_MS = 250;
const MAX_STEP_DOWN_MS = 60;
const DEADBAND_MS = 25;

interface Sample {
  offset: number;
  at: number;
  source: string;
}

let samples: Sample[] = [];
let outliers: number[] = [];
let current = 0;
let known = false;
let lastSource = '';

/** ISO (Z-vel vagy anélkül) vagy epoch ms → epoch ms. A zóna nélküli idő UTC-nek számít. */
export function parseServerUtcMs(value: unknown): number | null {
  if (value == null || value === '') return null;
  if (typeof value === 'number') return Number.isFinite(value) ? (value < 1e11 ? value * 1000 : value) : null;
  const text = String(value).trim();
  if (!text) return null;
  const iso = text.includes('T') ? text : text.replace(' ', 'T');
  const hasZone = /[zZ]|[+-]\d{2}:?\d{2}$/.test(iso);
  const ms = Date.parse(hasZone ? iso : `${iso}Z`);
  return Number.isFinite(ms) ? ms : null;
}

export function getServerOffsetMs(): number {
  return current;
}

export function isServerOffsetKnown(): boolean {
  return known;
}

export function getServerOffsetSource(): string {
  return lastSource;
}

/** Szerver szerinti „most” (epoch ms). */
export function serverNowMs(): number {
  return Date.now() + current;
}

/** Szerver-időbélyeg (epoch ms) → helyi óra szerinti idő. */
export function serverMsToClientMs(serverMs: number): number {
  return serverMs - current;
}

/**
 * A válaszidő vége a HELYI órán: `answerStartedMs + timeSec * 1000 - serverOffsetMs`.
 * `null`, ha nincs érvényes kezdés.
 */
export function opClockEndsAtMs(
  answerStartedAtUtc: string | null | undefined,
  timeSec: number,
  offsetMs = current
): number | null {
  const started = parseServerUtcMs(answerStartedAtUtc);
  if (started == null || !(timeSec > 0)) return null;
  return started + timeSec * 1000 - offsetMs;
}

/**
 * Új minta: `serverMs` a szerver ideje, `receivedAt` a (becsült) fogadási idő helyi órán.
 * Visszaadja az aktuális (simított) eltolást és a minta nyers értékét.
 */
export function noteServerUtc(
  serverMs: number,
  source: string,
  receivedAt = Date.now()
): { offsetMs: number; sampleMs: number; changed: boolean } {
  const sampleMs = serverMs - receivedAt;
  const now = Date.now();
  samples = samples.filter((row) => now - row.at <= MAX_AGE_MS);
  if (known && Math.abs(sampleMs - current) > RESET_JUMP_MS) {
    /* Magasabb a legjobbnál: a helyi óra állt át hátra → azonnal új alap. Alacsonyabb: vagy egyszeri extrém késés
       (figyelmen kívül hagyjuk), vagy a helyi óra ugrott előre: 3 egymás melletti kilógó mintánál új alap. */
    const best = samples.length ? Math.max(...samples.map((row) => row.offset)) : current;
    if (sampleMs > best + RESET_JUMP_MS) {
      samples = [];
      outliers = [];
    } else {
      outliers.push(sampleMs);
      if (outliers.length > 3) outliers.shift();
      const spread = outliers.length ? Math.max(...outliers) - Math.min(...outliers) : 0;
      if (outliers.length < 3 || spread > 500) return { offsetMs: current, sampleMs, changed: false };
      samples = [];
      outliers = [];
    }
  } else {
    outliers = [];
  }
  samples.push({ offset: sampleMs, at: now, source });
  if (samples.length > WINDOW_SIZE) samples = samples.slice(samples.length - WINDOW_SIZE);
  const sorted = samples.map((row) => row.offset).sort((a, b) => b - a);
  const topCount = Math.max(1, Math.ceil(sorted.length / 3));
  const top = sorted.slice(0, topCount);
  const estimate = top[Math.floor(top.length / 2)] as number;
  const before = current;
  if (!known || samples.length === 1) {
    current = Math.round(estimate);
    known = true;
  } else {
    const diff = estimate - current;
    if (Math.abs(diff) > DEADBAND_MS) {
      current = Math.round(current + Math.max(-MAX_STEP_DOWN_MS, Math.min(MAX_STEP_UP_MS, diff)));
    }
  }
  lastSource = source;
  return { offsetMs: current, sampleMs, changed: current !== before };
}

/** Teszt / reset: új esemény vagy hibás állapot után. */
export function resetServerOffset() {
  samples = [];
  outliers = [];
  current = 0;
  known = false;
  lastSource = '';
}
