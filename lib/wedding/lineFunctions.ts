import { FUNCTION_TYPES, FUNCTION_TYPE_LABELS, type FunctionType } from '@/lib/wedding/functions';

// Which wedding function, if any, each quotation line belongs to (PR A, corrected 26 Nov 2026). Pure, so the conversion and the tests
// share it.
//
// A FUNCTION is an occasion of the wedding — Engagement, Tilak, Haldi, Mehndi, Sangeet, Wedding, Reception … A SERVICE is what is
// provided — Accommodation, Catering, a hall, decoration. A service does not have to belong to a function: a line that names no
// function, or names something that is not an occasion ("Accommodation"), stays a service of the wedding with no function. A
// function is never made up from a service's name or category. Lines naming the same occasion on the same day share one function;
// an existing function of the wedding with that occasion and day is reused, never duplicated.

export interface LineForFunction {
  key: string; // the quotation line's id
  functionLabel: string | null;
  eventDate: Date | null;
}

export interface ExistingFunction {
  id: string;
  type: string;
  label: string | null;
  date: Date;
}

export interface NewFunction {
  type: FunctionType;
  date: Date; // UTC midnight of the India day
}

export type LineTarget = { existingId: string } | { newIndex: number } | null; // null = no function

// The occasions a quotation line can be for — every standard function except "Other" (which needs a name only staff can give it,
// on the wedding page).
export const LINE_FUNCTIONS: FunctionType[] = FUNCTION_TYPES.filter((t) => t !== 'OTHER');

// The India day of a stored date — older rows were saved at India midnight, newer ones at UTC midnight.
export function indiaDay(d: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(d);
}

const dayToDate = (day: string) => new Date(`${day}T00:00:00.000Z`);

// "haldi" → Haldi; "Griha Pravesh" → Griha Pravesh; blank, "Accommodation", "Catering" … → no function.
export function functionOf(label: string | null | undefined): FunctionType | null {
  const name = label?.trim().replace(/\s+/g, ' ').toLowerCase() ?? '';
  if (!name) return null;
  return (
    LINE_FUNCTIONS.find((t) => {
      const full = FUNCTION_TYPE_LABELS[t].toLowerCase();
      return full === name || full.split(' (')[0] === name; // "Griha Pravesh (Housewarming)" or just "Griha Pravesh"
    }) ?? null
  );
}

export function planLineFunctions(lines: LineForFunction[], weddingDate: Date, existing: ExistingFunction[] = []) {
  const created: NewFunction[] = [];
  const targets = new Map<string, LineTarget>();
  for (const line of lines) {
    const type = functionOf(line.functionLabel);
    if (!type) {
      targets.set(line.key, null);
      continue;
    }
    const day = indiaDay(line.eventDate ?? weddingDate);
    const found = existing.find((e) => e.type === type && indiaDay(e.date) === day);
    if (found) {
      targets.set(line.key, { existingId: found.id });
      continue;
    }
    let index = created.findIndex((c) => c.type === type && indiaDay(c.date) === day);
    if (index === -1) index = created.push({ type, date: dayToDate(day) }) - 1;
    targets.set(line.key, { newIndex: index });
  }
  return { created, targets };
}
