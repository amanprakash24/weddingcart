import { uniqueDishes, type FoodSection } from './menuScript';

// The client's food menu (2 Jan 2027, Client OS) — when it opens and what may be sent. Pure; the server and the screens share it.
// Founder's rules: it opens only when the booking is confirmed (25% received) AND the event is a month away or less (the team may open
// it sooner, never without the 25%); choices are due 10 days before unless the team says otherwise; both dates follow the event's date.

export const LAST_DATE_DAYS_BEFORE = 10;

export type FoodStatus = 'CHOOSING' | 'SENT' | 'CHANGES_ASKED' | 'CONFIRMED';
export type FoodStage = 'NOT_CONFIRMED' | 'NOT_YET' | 'PREPARING' | 'OPEN' | 'LATE' | 'SENT' | 'CONFIRMED' | 'OVER';

const at = (ymd: string) => new Date(`${ymd}T00:00:00Z`);
const ymdOf = (d: Date) => d.toISOString().slice(0, 10);

/** One calendar month before (31 March → 28 February). */
export function opensOn(eventDay: string): string {
  const d = at(eventDay);
  const lastOfMonthBefore = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 0));
  return ymdOf(new Date(Date.UTC(lastOfMonthBefore.getUTCFullYear(), lastOfMonthBefore.getUTCMonth(), Math.min(d.getUTCDate(), lastOfMonthBefore.getUTCDate()))));
}
export const lastDateOf = (eventDay: string, daysBefore: number = LAST_DATE_DAYS_BEFORE) => ymdOf(new Date(at(eventDay).getTime() - daysBefore * 86_400_000));

export function foodStage(x: { booked: boolean; today: string; eventDay: string; menu: { status: FoodStatus; openedEarly: boolean; lastDaysBefore: number; ready?: boolean } | null }): FoodStage {
  if (x.menu?.status === 'CONFIRMED') return 'CONFIRMED'; // what was agreed stays visible
  if (!x.booked) return 'NOT_CONFIRMED'; // the 25% is not in (or a payment was reversed)
  if (x.today > x.eventDay) return 'OVER';
  if (x.menu?.status === 'SENT') return 'SENT';
  if (x.menu?.status === 'CHANGES_ASKED') return 'OPEN'; // the team asked for it: the last date does not stop it
  if (x.today < opensOn(x.eventDay) && !x.menu?.openedEarly) return 'NOT_YET';
  if (!x.menu || x.menu.ready === false) return 'PREPARING'; // no menu yet, or nobody has set how many they may choose
  return x.today > lastDateOf(x.eventDay, x.menu.lastDaysBefore) ? 'LATE' : 'OPEN';
}

// Each client has their own number per course (what their quotation says); 0 = this course is not in their menu.
export const offered = (sections: readonly FoodSection[]) => sections.filter((s) => s.choose > 0);

export type Picks = Record<string, string[]>; // course → dishes

/** Only real dishes of this menu, each once, never more than the limit. */
export function cleanPicks(sections: readonly FoodSection[], raw: unknown): Picks {
  const src = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return Object.fromEntries(sections.map((s) => {
    const asked = Array.isArray(src[s.title]) ? (src[s.title] as unknown[]) : [];
    return [s.title, s.dishes.filter((d) => asked.includes(d)).slice(0, s.choose)];
  }));
}
export const missing = (sections: readonly FoodSection[], picks: Picks) => sections.filter((s) => (picks[s.title]?.length ?? 0) !== s.choose).map((s) => ({ title: s.title, left: s.choose - (picks[s.title]?.length ?? 0) }));

export const MENU_MAX = { courses: 40, dishes: 400, name: 80, request: 500, included: 20 } as const;

export interface FoodMenuForm {
  name: string;
  sections: FoodSection[];
  included: string[];
}

const words = (v: unknown) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : '');

/** The team's menu, cleaned, or the first thing wrong with it. choose 0 = not in this client's menu. */
export function checkFoodMenu(raw: unknown): { ok: true; value: FoodMenuForm } | { ok: false; error: string } {
  const src = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const name = words(src.name);
  if (!name) return { ok: false, error: 'Give this menu a name (for example the venue’s name)' };
  if (name.length > MENU_MAX.name) return { ok: false, error: `Keep the name under ${MENU_MAX.name} characters` };
  const sections: FoodSection[] = [];
  const seen = new Set<string>();
  for (const s of Array.isArray(src.sections) ? (src.sections as Record<string, unknown>[]) : []) {
    const title = words(s?.title);
    const dishes = uniqueDishes(Array.isArray(s?.dishes) ? (s.dishes as unknown[]).filter((d): d is string => typeof d === 'string') : []);
    if (!title && !dishes.length) continue;
    if (!title) return { ok: false, error: `Give the course with “${dishes[0]}” a name` };
    if (!dishes.length) return { ok: false, error: `Add the dishes of ${title}` };
    if (title.length > MENU_MAX.name || dishes.some((d) => d.length > MENU_MAX.name)) return { ok: false, error: `A name in ${title.slice(0, 30)} is too long` };
    if (seen.has(title.toLowerCase())) return { ok: false, error: `${title} is there twice` };
    seen.add(title.toLowerCase());
    const choose = Number(s.choose ?? 0);
    if (!Number.isInteger(choose) || choose < 0) return { ok: false, error: `How many from ${title}? Type a whole number` };
    if (choose > dishes.length) return { ok: false, error: `${title} has only ${dishes.length} ${dishes.length === 1 ? 'dish' : 'dishes'}, so they cannot choose ${choose}` };
    sections.push({ title, choose, dishes });
  }
  if (!sections.length) return { ok: false, error: 'Add at least one course with its dishes' };
  if (sections.length > MENU_MAX.courses || sections.reduce((n, s) => n + s.dishes.length, 0) > MENU_MAX.dishes) return { ok: false, error: `A menu can have up to ${MENU_MAX.courses} courses and ${MENU_MAX.dishes} dishes` };
  const included = uniqueDishes(Array.isArray(src.included) ? (src.included as unknown[]).filter((d): d is string => typeof d === 'string') : []).map((d) => d.slice(0, MENU_MAX.name)).slice(0, MENU_MAX.included);
  return { ok: true, value: { name, sections, included } };
}

/** A stored menu read back safely. */
export function sectionsOf(raw: unknown): FoodSection[] {
  const c = checkFoodMenu({ name: 'x', sections: raw });
  return c.ok ? c.value.sections : [];
}

/** What the team should do about a menu now, or null. */
export function teamToDo(x: { stage: FoodStage; today: string; lastDate: string; opens: string; hasMenu: boolean; ready: boolean; changeRequest: string | null }): { text: string; urgent: boolean } | null {
  if (x.stage === 'OVER') return null;
  if (x.changeRequest) return { text: 'The client asks for a change', urgent: true };
  if (x.stage === 'SENT') return { text: 'Menu sent. Check and confirm it', urgent: true };
  if (x.stage === 'CONFIRMED' || x.stage === 'NOT_CONFIRMED') return null;
  if (x.stage === 'LATE') return { text: 'Last date passed, menu not sent. Call the client', urgent: true };
  const soon = ymdOf(new Date(at(x.today).getTime() + 7 * 86_400_000));
  if (!x.hasMenu) return x.opens <= soon ? { text: 'Add the food menu', urgent: x.stage === 'PREPARING' } : null;
  if (!x.ready) return x.opens <= soon ? { text: 'Set how many dishes they can choose', urgent: x.stage === 'PREPARING' } : null;
  const near = ymdOf(new Date(at(x.today).getTime() + 3 * 86_400_000));
  return x.stage === 'OPEN' && x.lastDate <= near ? { text: 'Last date is close, menu not sent yet', urgent: false } : null;
}
