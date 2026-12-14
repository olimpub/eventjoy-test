/**
 * Mozaik tipp-késés mérés: csak `console.info` időbélyeges naplók, felhasználói felületi hatás nélkül.
 * Minden sor `[OP mosaic]` előtaggal, `t` (= Date.now() epoch ms) és `where` (oldal) mezővel megy ki, hogy a
 * telefon, a kijelző és a kvízmester konzolsorai az `eqId` + `StateVersion` + `nickname` alapján párosíthatók legyenek.
 */

type Body = Record<string, unknown> | null | undefined;

/** A tipp kérdés-azonosítója a ping / cast / HTTP válasz törzsből (`ExtraQuestionID` Mozaiknál). */
export function mosaicTraceEqId(body: Body): number | null {
  if (!body || typeof body !== 'object') return null;
  const raw =
    body.ExtraQuestionID ??
    body.ExtraQuestionId ??
    body.extraQuestionId ??
    body.EventQuestionID ??
    body.EventQuestionId ??
    body.eventQuestionId ??
    body.QuestionID ??
    body.QuestionId;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/**
 * Az Op.MosaicBuzz ping törzse nem hordoz kérdés-azonosítót, ezért az élő állapotból (OpLive) pótoljuk:
 * Mozaiknál (extra játék) az aktív extra kérdés, különben az aktív eseménykérdés.
 */
export function mosaicTraceLiveEqId(
  live: { ActiveExtraQuestionID?: number | null; ActiveEventQuestionID?: number | null; ExtraGameId?: string | null } | null | undefined
): number | null {
  if (!live) return null;
  const extra = Number(live.ActiveExtraQuestionID);
  const main = Number(live.ActiveEventQuestionID);
  const hasExtra = Number.isFinite(extra) && extra > 0;
  const hasMain = Number.isFinite(main) && main > 0;
  if (live.ExtraGameId && hasExtra) return extra;
  if (hasMain) return main;
  return hasExtra ? extra : null;
}

export function mosaicTraceStateVersion(body: Body): number | null {
  if (!body || typeof body !== 'object') return null;
  const n = Number(body.StateVersion ?? body.stateVersion);
  return Number.isFinite(n) ? n : null;
}

const SERVER_TIME_KEYS = [
  'ServerUtcNow',
  'ServerUtc',
  'ServerTimeUtc',
  'ServerTime',
  'ServerAt',
  'ServerTs',
  'SentAtUtc',
  'SentAt',
  'CreatedAtUtc',
  'CreatedAt',
  'TimestampUtc',
  'Timestamp',
  'UtcNow',
  'Utc',
  'At',
  'Ts',
] as const;

/** Szerver oldali időbélyeg epoch ms-ben, ha a ping hordoz ilyet (ISO string vagy szám); különben `null`. */
export function mosaicTraceServerAt(body: Body): { key: string; ms: number } | null {
  if (!body || typeof body !== 'object') return null;
  for (const key of SERVER_TIME_KEYS) {
    const value = body[key] ?? body[key.charAt(0).toLowerCase() + key.slice(1)];
    if (value == null || value === '') continue;
    if (typeof value === 'number' && Number.isFinite(value)) {
      /* másodperc / ms felismerés */
      return { key, ms: value < 1e11 ? value * 1000 : value };
    }
    const parsed = Date.parse(String(value));
    if (Number.isFinite(parsed)) return { key, ms: parsed };
  }
  return null;
}

function where(): string {
  try {
    return typeof window !== 'undefined' ? window.location.pathname : '';
  } catch {
    return '';
  }
}

/** Egységes `[OP mosaic]` sor: `t` epoch ms + oldal. */
export function mosaicTrace(step: string, data: Record<string, unknown> = {}): number {
  const t = Date.now();
  console.info('[OP mosaic]', { step, t, where: where(), ...data });
  return t;
}
