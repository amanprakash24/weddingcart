// Areas (10 Dec 2026): one list of localities per city, so the same place is always the same area. Pure: the picker, the APIs,
// the service and the tests share it.

export type AreaStatus = 'ACTIVE' | 'SUGGESTED' | 'MERGED';
export interface AreaLike {
  id: string;
  name: string;
  slug: string;
  aliases: string[];
  status?: AreaStatus;
}

type Result<T> = { ok: true; value: T } | { ok: false; error: string };

/** A city as one key: "Patna", " patna" and "PATNA" are the same city; "New Delhi" → "new-delhi". */
export function cityKey(city: string | null | undefined): string {
  return slugify(city ?? '');
}

/** "Saguna Mor" → "saguna-mor"; "Rajeev Nagar / Mica Colony" → "rajeev-nagar-mica-colony". */
export function slugify(s: string): string {
  return s
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** Spacing tidied and each word capitalised the way people write area names: "  saguna   mor " → "Saguna Mor". */
export function tidyName(s: string): string {
  return s
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/(^|[\s(/-])([a-z])/g, (_, a: string, b: string) => a + b.toUpperCase());
}

const NAME_ERROR = 'Please write the area name in 2 to 60 letters (for example “Rukanpura”).';

/** A name typed for a new area (by a vendor or the team): tidied, 2–60 characters, with at least two letters. */
export function checkAreaName(raw: unknown): Result<string> {
  if (typeof raw !== 'string') return { ok: false, error: NAME_ERROR };
  const name = tidyName(raw);
  if (name.length < 2 || name.length > 60 || !/[A-Za-z].*[A-Za-z]/.test(name) || !slugify(name)) return { ok: false, error: NAME_ERROR };
  if (/https?:|www\.|@|\d{6,}/i.test(name)) return { ok: false, error: NAME_ERROR }; // not a link, email or phone number
  return { ok: true, value: name };
}

/** Other spellings: tidied, without blanks, repeats or the name itself; at most 20. */
export function cleanAliases(raw: unknown, name: string): Result<string[]> {
  if (raw === undefined || raw === null) return { ok: true, value: [] };
  if (!Array.isArray(raw)) return { ok: false, error: 'Other spellings must be a list.' };
  const seen = new Set([key(name)]);
  const out: string[] = [];
  for (const r of raw) {
    if (typeof r !== 'string' || !r.trim()) continue;
    const c = checkAreaName(r);
    if (!c.ok) return { ok: false, error: `“${String(r).slice(0, 40)}”: ${NAME_ERROR}` };
    if (seen.has(key(c.value))) continue;
    seen.add(key(c.value));
    out.push(c.value);
  }
  if (out.length > 20) return { ok: false, error: 'Please keep it to 20 other spellings.' };
  return { ok: true, value: out };
}

// The comparable form of a name: letters and digits only ("Saguna-Mor" = "saguna mor" = "SagunaMor").
const key = (s: string) => slugify(s).replace(/-/g, '');

// Small typing differences: how many single-letter edits turn a into b (stops early past `max`).
function distance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      best = Math.min(best, cur[j]);
    }
    if (best > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

// How many edits still count as "the same name": none for short names (where one letter changes the place), one from 5 letters,
// two from 9 ("Rukunpura" ~ "Rukanpura", "Kankarbag" ~ "Kankarbagh").
const allowed = (len: number) => (len >= 9 ? 2 : len >= 5 ? 1 : 0);

/** The area that IS this name: its name or one of its other spellings, ignoring case, spaces and dashes. */
export function exactArea<T extends AreaLike>(name: string, areas: readonly T[]): T | null {
  const k = key(name);
  if (!k) return null;
  return areas.find((a) => key(a.name) === k || a.aliases.some((x) => key(x) === k)) ?? null;
}

/**
 * Areas to offer for what was typed, best first: an exact name or spelling, then names that start with it, then ones that contain
 * it, then ones a typing slip away ("Rukunpura" finds "Rukanpura"). Only areas people can pick (not merged ones).
 */
export function searchAreas<T extends AreaLike>(query: string, areas: readonly T[], limit = 8): T[] {
  const q = key(query);
  const pickable = areas.filter((a) => (a.status ?? 'ACTIVE') !== 'MERGED');
  if (!q) return [...pickable].sort((a, b) => a.name.localeCompare(b.name)).slice(0, limit);
  const scored: { a: T; score: number }[] = [];
  for (const a of pickable) {
    const names = [a.name, ...a.aliases].map(key).filter(Boolean);
    let score = Infinity;
    for (const n of names) {
      if (n === q) score = Math.min(score, 0);
      else if (n.startsWith(q)) score = Math.min(score, 1);
      else if (q.length >= 3 && n.includes(q)) score = Math.min(score, 2);
      else {
        // a slip in the whole name, or in the same-length start of it while still typing
        const whole = distance(q, n, allowed(n.length));
        if (whole <= allowed(n.length)) score = Math.min(score, 3 + whole);
        if (q.length >= 5 && q.length < n.length) {
          const start = distance(q, n.slice(0, q.length), allowed(q.length));
          if (start <= allowed(q.length)) score = Math.min(score, 3 + start);
        }
      }
    }
    if (score < Infinity) scored.push({ a, score });
  }
  return scored.sort((x, y) => x.score - y.score || x.a.name.localeCompare(y.a.name)).map((x) => x.a).slice(0, limit);
}

/** What a form sends for the area: one picked from the list, or a name typed when it is not there. Neither = no area. */
export interface AreaChoiceInput {
  areaId?: unknown;
  areaSuggestion?: unknown;
}
export type AreaChoice = { areaId: string; suggestion: '' } | { areaId: null; suggestion: string } | { areaId: null; suggestion: '' };

export function checkAreaChoice(input: AreaChoiceInput): Result<AreaChoice> {
  const id = typeof input.areaId === 'string' ? input.areaId.trim() : '';
  if (id) {
    if (!/^[0-9a-f-]{36}$/i.test(id)) return { ok: false, error: 'Please pick the area again.' };
    return { ok: true, value: { areaId: id, suggestion: '' } };
  }
  if (input.areaSuggestion === undefined || input.areaSuggestion === null || (typeof input.areaSuggestion === 'string' && !input.areaSuggestion.trim()))
    return { ok: true, value: { areaId: null, suggestion: '' } };
  const name = checkAreaName(input.areaSuggestion);
  if (!name.ok) return name;
  return { ok: true, value: { areaId: null, suggestion: name.value } };
}
