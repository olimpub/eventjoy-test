/**
 * Általános OlimPub időmérés: csak `console.info('[OP trace]', ...)`, felhasználói felületi hatás nélkül.
 * Minden sor: `step`, `t` (Date.now(), epoch ms), `serverOffsetMs` (szerver - helyi óra, `null` ha még ismeretlen),
 * `where` (oldal). A telefon / kijelző / QM konzolsorai az `eventId`, `StateVersion`, `eventQuestionId` mezőkkel
 * párosíthatók; a `t` mezők összevetéséhez a `serverOffsetMs` ad támpontot a különböző eszközök óraeltéréséhez.
 */
import { getServerOffsetMs, isServerOffsetKnown, parseServerUtcMs } from './opClock';

type Body = Record<string, unknown> | null | undefined;

function where(): string {
  try {
    return typeof window !== 'undefined' ? window.location.pathname : '';
  } catch {
    return '';
  }
}

export function opTrace(step: string, meta: Record<string, unknown> = {}): number {
  const t = Date.now();
  console.info('[OP trace]', {
    step,
    t,
    serverOffsetMs: isServerOffsetKnown() ? getServerOffsetMs() : null,
    where: where(),
    ...meta,
  });
  return t;
}

/** A ping / GET törzsből a szerver ideje (epoch ms), ha van `ServerUtcNow`. */
export function opTraceServerNow(body: Body): number | null {
  if (!body || typeof body !== 'object') return null;
  return parseServerUtcMs(body.ServerUtcNow ?? body.serverUtcNow);
}

/**
 * Szerver → kliens késés: `Date.now() - (ServerUtcNow - serverOffsetMs)`. A (legkisebb késés alapján becsült)
 * eltolás levonása után az óraeltérés kiesik, a maradék a „szokásosnál” mennyivel lassabb ez az üzenet.
 * `null`, ha a törzs nem hordoz `ServerUtcNow`-t.
 */
export function opTraceServerToClientMs(body: Body): number | null {
  const server = opTraceServerNow(body);
  if (server == null) return null;
  return Date.now() - (server - getServerOffsetMs());
}

export function opTraceStateVersion(body: Body): number | null {
  if (!body || typeof body !== 'object') return null;
  const n = Number(body.StateVersion ?? body.stateVersion);
  return Number.isFinite(n) ? n : null;
}

export function opTraceEventQuestionId(body: Body): number | null {
  if (!body || typeof body !== 'object') return null;
  const n = Number(
    body.EventQuestionID ??
      body.EventQuestionId ??
      body.eventQuestionId ??
      body.ExtraQuestionID ??
      body.ExtraQuestionId ??
      body.QuestionID ??
      body.QuestionId
  );
  return Number.isFinite(n) && n > 0 ? n : null;
}
