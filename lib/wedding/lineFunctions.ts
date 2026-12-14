import { FUNCTION_TYPES, FUNCTION_TYPE_LABELS, type FunctionType } from '@/lib/wedding/functions';

// Which wedding function, if any, each quotation line belongs to (PR A, corrected 26 Nov 2026). Pure, so the conversion and the tests
// share it.
//
// A FUNCTION is an occasion of the wedding — Engagement, Tilak, Haldi, Mehndi, Sangeet, Wedding, Reception … A SERVICE is what is
// provided — Accommodation, Catering, a hall, decoration. A service does not have to belong to a function: a line that names no
// function, or names something that is not an occasion ("Accommodation"), stays a service of the wedding with no function. A
// function is never made up from a service's name or category. Lines naming the same occasion on the same day share one function;
// an existing function of the wedding with that occasion and day is reused, never duplicated.
// D6 (6 Dec 2026): a line may also be for a function with its own name ("Mayra", "Bhaat") — only when the line says so
// (customFunction); it becomes an "Other" function with that name. A name is never guessed to be a function.

export interface LineForFunction {
  key: string; // the quotation line's id
  functionLabel: string | null;
  eventDate: Date | null;
  customFunction?: boolean; // functionLabel is a custom-named function, not a standard occasion
}

export interface ExistingFunction {
  id: string;
  type: string;
  label: string | null;
  date: Date;
}

export interface NewFunction {
  type: FunctionType;
  label: string | null; // the name of an "Other" function; null for a standard one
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

export const CUSTOM_FUNCTION_MAX = 60;
const cleanName = (label: string | null | undefined) => label?.trim().replace(/\s+/g, ' ').slice(0, CUSTOM_FUNCTION_MAX) ?? '';

// The function a line is for: a standard occasion it names, or (only when the line says so) a function with its own name.
export function lineFunction(line: Pick<LineForFunction, 'functionLabel' | 'customFunction'>): { type: FunctionType; label: string | null } | null {
  const standard = functionOf(line.functionLabel);
  if (standard) return { type: standard, label: null }; // "Haldi" typed as a custom name is still Haldi
  const name = cleanName(line.functionLabel);
  return line.customFunction && name ? { type: 'OTHER', label: name } : null;
}

const sameName = (a: string | null, b: string | null) => (a ?? '').trim().toLowerCase() === (b ?? '').trim().toLowerCase();

export function planLineFunctions(lines: LineForFunction[], weddingDate: Date, existing: ExistingFunction[] = []) {
  const created: NewFunction[] = [];
  const targets = new Map<string, LineTarget>();
  for (const line of lines) {
    const fn = lineFunction(line);
    if (!fn) {
      targets.set(line.key, null);
      continue;
    }
    const { type, label } = fn;
    const day = indiaDay(line.eventDate ?? weddingDate);
    const same = (e: { type: string; label: string | null; date: Date }) => e.type === type && indiaDay(e.date) === day && (type !== 'OTHER' || sameName(e.label, label));
    const found = existing.find(same);
    if (found) {
      targets.set(line.key, { existingId: found.id });
      continue;
    }
    let index = created.findIndex(same);
    if (index === -1) index = created.push({ type, label, date: dayToDate(day) }) - 1;
    targets.set(line.key, { newIndex: index });
  }
  return { created, targets };
}
