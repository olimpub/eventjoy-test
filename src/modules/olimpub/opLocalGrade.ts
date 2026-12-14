import { isOpTextType } from './constants';
import { matchOpFreetext } from './freetextMatch';
import {
  buildOpAnswerItems,
  extractOpFreetextSynonyms,
  readListItems,
  type OpEventQuestion,
} from './opData';

type SubmittedItem = {
  optionId: number | null;
  matchOptionId: number | null;
  sortIndex: number | null;
  textValue: string;
};

type OptionRec = { id: number; listType: string; value: string; sortIndex: number };

type CorrectRec = {
  optionId: number | null;
  matchOptionId: number | null;
  sortIndex: number | null;
  textValue: string | null;
};

function clampRatio(ratio: number) {
  const rounded = Math.round(ratio * 10000) / 10000;
  return Math.max(0, Math.min(1, rounded));
}

function isRightListType(listType: string) {
  const t = listType.trim().toLowerCase();
  return t === 'right' || t === 'cats' || t === 'categories';
}

function parseCorrectJson(raw: unknown): CorrectRec[] {
  if (raw == null || raw === '') return [];
  let parsed: unknown = raw;
  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(parsed)) return [];
  const out: CorrectRec[] = [];
  for (const item of parsed) {
    if (item == null || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    out.push({
      optionId: numOrNull(rec.OptionID ?? rec.optionId ?? rec.OptionId),
      matchOptionId: numOrNull(rec.MatchOptionID ?? rec.matchOptionId ?? rec.MatchOptionId),
      sortIndex: numOrNull(rec.SortIndex ?? rec.sortIndex),
      textValue: strOrNull(rec.TextValue ?? rec.textValue ?? rec.Value ?? rec.value),
    });
  }
  return out;
}

function numOrNull(value: unknown): number | null {
  if (value == null || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function strOrNull(value: unknown): string | null {
  if (value == null) return null;
  const s = String(value).trim();
  return s || null;
}

function optionsFromQuestion(q: OpEventQuestion): OptionRec[] {
  return readListItems(q.OptionsJson)
    .filter((row) => row.id != null)
    .map((row) => ({
      id: row.id as number,
      listType: row.listType,
      value: row.value,
      sortIndex: row.sortIndex,
    }));
}

/** Helyes válasz rekordok: CorrectJson, vagy IsCorrect + OptionsJson (§7.4 helyi értékelés). */
export function gradeContextFromQuestion(q: OpEventQuestion): {
  typeCode: string;
  options: OptionRec[];
  correct: CorrectRec[];
} | null {
  const typeCode = String(q.TypeCode || '')
    .trim()
    .toLowerCase();
  if (!typeCode || typeCode === 'no_options') return null;

  const options = optionsFromQuestion(q);
  let correct = parseCorrectJson(q.CorrectJson);
  if (!correct.length && (q.IsCorrect || []).some(Boolean)) {
    const left = readListItems(q.OptionsJson).filter((row) => !isRightListType(row.listType));
    correct = left
      .map((row, index) => ({
        optionId: row.id,
        matchOptionId: null as number | null,
        sortIndex: null as number | null,
        textValue: null as string | null,
        flag: Boolean(q.IsCorrect?.[index]),
      }))
      .filter((row) => row.flag && row.optionId != null)
      .map((row) => ({
        optionId: row.optionId,
        matchOptionId: null,
        sortIndex: null,
        textValue: null,
      }));

    if (typeCode === 'match' || typeCode === 'category') {
      correct = [];
      const rights = readListItems(q.OptionsJson).filter((row) => isRightListType(row.listType));
      left.forEach((leftRow, index) => {
        if (!q.IsCorrect?.[index] || leftRow.id == null) return;
        const matchText = String(q.Matches?.[index] || '').trim();
        const matchOpt = rights.find((r) => r.value === matchText) ?? rights[index];
        if (matchOpt?.id != null) {
          correct.push({
            optionId: leftRow.id,
            matchOptionId: matchOpt.id,
            sortIndex: null,
            textValue: null,
          });
        }
      });
    }
    if (typeCode === 'order') {
      correct = left
        .map((row, index) => ({
          optionId: row.id,
          matchOptionId: null,
          sortIndex: index + 1,
          textValue: null,
        }))
        .filter((row) => row.optionId != null);
    }
  }

  if (typeCode === 'freetext') {
    const synonyms = extractOpFreetextSynonyms(q as unknown as Record<string, unknown>);
    correct = synonyms.map((text) => ({
      optionId: null,
      matchOptionId: null,
      sortIndex: null,
      textValue: text,
    }));
  }

  if (!isOpTextType(typeCode) && !correct.length) return null;
  return { typeCode, options, correct };
}

function submittedFromPayload(q: OpEventQuestion, payload: Record<string, unknown>): SubmittedItem[] {
  return buildOpAnswerItems(q, payload).map((row) => ({
    optionId: numOrNull(row.OptionID),
    matchOptionId: numOrNull(row.MatchOptionID),
    sortIndex: numOrNull(row.SortIndex),
    textValue: strOrNull(row.TextValue) || '',
  }));
}

/** C# OlimpubAnswerEvaluator.Evaluate port — beküldéskor, nem interlude GET. */
export function evaluateOpPlayerAnswer(
  q: OpEventQuestion,
  payload: Record<string, unknown>
): { ratio: number; ok: boolean } | null {
  const ctx = gradeContextFromQuestion(q);
  if (!ctx) return null;
  const items = submittedFromPayload(q, payload);
  if (!items.length && !isOpTextType(ctx.typeCode)) return { ratio: 0, ok: false };

  const { typeCode, options, correct } = ctx;

  if (typeCode === 'single' || typeCode === 'multi') {
    const correctIds = new Set(correct.map((c) => c.optionId).filter((id): id is number => id != null));
    if (!correctIds.size) return null;
    const picked = [...new Set(items.map((i) => i.optionId).filter((id): id is number => id != null))];
    if (typeCode === 'single') {
      const ok = picked.length === 1 && correctIds.has(picked[0]);
      return { ok, ratio: ok ? 1 : 0 };
    }
    const selectedCorrect = picked.filter((id) => correctIds.has(id)).length;
    const selectedWrong = picked.filter((id) => !correctIds.has(id)).length;
    const ratio = clampRatio((selectedCorrect - selectedWrong) / correctIds.size);
    const ok = selectedCorrect === correctIds.size && selectedWrong === 0;
    return { ok, ratio };
  }

  if (typeCode === 'order') {
    const byOpt = new Map<number, number>();
    for (const c of correct) {
      if (c.optionId != null && c.sortIndex != null) byOpt.set(c.optionId, c.sortIndex);
    }
    if (!byOpt.size) return null;
    const seenOpt = new Set<number>();
    const seenPos = new Set<number>();
    let hits = 0;
    for (const item of items) {
      if (item.optionId == null || item.sortIndex == null) continue;
      if (seenOpt.has(item.optionId) || seenPos.has(item.sortIndex)) continue;
      seenOpt.add(item.optionId);
      seenPos.add(item.sortIndex);
      if (byOpt.get(item.optionId) === item.sortIndex) hits += 1;
    }
    const ratio = clampRatio(hits / byOpt.size);
    return { ok: hits === byOpt.size, ratio };
  }

  if (typeCode === 'match') {
    const byOpt = new Map<number, number>();
    for (const c of correct) {
      if (c.optionId != null && c.matchOptionId != null) byOpt.set(c.optionId, c.matchOptionId);
    }
    if (!byOpt.size) return null;
    const seenOpt = new Set<number>();
    let hits = 0;
    for (const item of items) {
      if (item.optionId == null || item.matchOptionId == null) continue;
      if (!seenOpt.add(item.optionId)) continue;
      if (byOpt.get(item.optionId) === item.matchOptionId) hits += 1;
    }
    const ratio = clampRatio(hits / byOpt.size);
    return { ok: hits === byOpt.size, ratio };
  }

  if (typeCode === 'category') {
    const byOpt = new Map<number, number>();
    for (const c of correct) {
      if (c.optionId != null && c.matchOptionId != null) byOpt.set(c.optionId, c.matchOptionId);
    }
    if (!byOpt.size) return null;
    const rightValueById = new Map<number, string>();
    for (const o of options) {
      if (isRightListType(o.listType)) rightValueById.set(o.id, o.value);
    }
    const seenOpt = new Set<number>();
    let hits = 0;
    for (const item of items) {
      if (item.optionId == null || item.matchOptionId == null) continue;
      if (!seenOpt.add(item.optionId)) continue;
      const expected = byOpt.get(item.optionId);
      if (expected == null) continue;
      const idExact = item.matchOptionId === expected;
      const subCat = rightValueById.get(item.matchOptionId);
      const expCat = rightValueById.get(expected);
      const sameLabel =
        !idExact &&
        subCat &&
        expCat &&
        subCat.localeCompare(expCat, undefined, { sensitivity: 'accent' }) === 0;
      if (idExact || sameLabel) hits += 1;
    }
    const ratio = clampRatio(hits / byOpt.size);
    return { ok: hits === byOpt.size, ratio };
  }

  if (typeCode === 'freetext') {
    const synonyms = correct.map((c) => c.textValue || '').filter(Boolean);
    const userText = items.map((i) => i.textValue).find((t) => t.trim()) || '';
    const ok = matchOpFreetext(userText, synonyms);
    return { ok, ratio: ok ? 1 : 0 };
  }

  return { ratio: 0, ok: false };
}

export function verdictFromRatio(ratio: number) {
  return ratio >= 1 ? 'ok' : 'bad';
}

/** SubmitAnswer HTTP: csak a beküldő kapja (nincs SignalR), interlude GET helyett. */
export function readSubmitAnswerVerdict(raw: unknown): 'ok' | 'bad' | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as Record<string, unknown>;
  const ratio = numOrNull(row.MyAnswerRatio ?? row.myAnswerRatio ?? row.Ratio ?? row.ratio);
  if (ratio != null) return verdictFromRatio(ratio);
  const correct = row.MyAnswerCorrect ?? row.myAnswerCorrect ?? row.CorrectFlg ?? row.correctFlg;
  if (correct === true || correct === 1 || correct === '1') return 'ok';
  if (correct === false || correct === 0 || correct === '0') return 'bad';
  return null;
}