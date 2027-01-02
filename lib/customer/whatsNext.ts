// My Wedding home: "What's next?" (Client OS PR 1, 7 Dec 2026). Pure: everything here reads figures the server already worked out
// (services/clientPortal.service.ts) — it picks, sorts and counts; it never computes money. Shared by the home screen and its tests.
import { checklistGroup } from '@/lib/wedding/checklist';

type Fn = {
  id: string;
  name: string;
  day: string; // YYYY-MM-DD
  startTime: string | null;
  endTime: string | null;
  place: 'BOOKED_VENUE' | 'ELSEWHERE';
  spaceName: string | null;
  venueName: string | null;
  location: string;
  confirmation: 'CONFIRMED' | 'WAITING' | 'NOT_POSSIBLE';
};

/** Today in India, as YYYY-MM-DD. */
export const todayInIndia = (now: Date = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(now);

/** The next function from today on (today's included), earliest day then earliest start; one the venue could not take is skipped. */
export function nextFunction<F extends Fn>(functions: readonly F[], today: string): F | null {
  const ahead = functions
    .filter((f) => f.day >= today && f.confirmation !== 'NOT_POSSIBLE')
    .sort((a, b) => a.day.localeCompare(b.day) || (a.startTime ?? '99:99').localeCompare(b.startTime ?? '99:99'));
  return ahead[0] ?? null;
}

/** Where a function is, in words: the hall at the booked venue, the booked venue, or the place the couple typed. */
export function functionPlace(f: Fn): string | null {
  if (f.place === 'BOOKED_VENUE') return [f.spaceName, f.venueName].filter(Boolean).join(', ') || null;
  return f.location.trim() || null;
}

/** "6:30 pm" from "18:30". */
export function timeWords(hhmm: string): string {
  const [h, m] = hhmm.split(':').map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return hhmm;
  const pm = h >= 12;
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}${m ? `:${String(m).padStart(2, '0')}` : ''} ${pm ? 'pm' : 'am'}`;
}

export function timeRangeWords(start: string | null, end: string | null): string | null {
  if (!start) return null;
  return end ? `${timeWords(start)} – ${timeWords(end)}` : timeWords(start);
}

/** Whole days from today to a day (0 = today). */
export function daysUntil(day: string, today: string): number {
  return Math.round((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
}

export function whenWords(day: string, today: string): string {
  const d = daysUntil(day, today);
  if (d === 0) return 'Today';
  if (d === 1) return 'Tomorrow';
  return `In ${d} days`;
}

type Task = { id: string; title: string; dueDate: string | null; ready: boolean; done: boolean };

/** The checklist's own grouping (lib/wedding/checklist.ts), counted: overdue and this week's, and the first few to show. */
export function taskSummary<T extends Task>(items: readonly T[], today: string, show = 3) {
  const overdue = items.filter((i) => checklistGroup(i, today) === 'OVERDUE').sort(byDue);
  const thisWeek = items.filter((i) => checklistGroup(i, today) === 'THIS_WEEK').sort(byDue);
  const done = items.filter((i) => i.done).length;
  return { overdue: overdue.length, thisWeek: thisWeek.length, done, total: items.length, first: [...overdue, ...thisWeek].slice(0, show) };
}
const byDue = (a: Task, b: Task) => (a.dueDate ?? '').localeCompare(b.dueDate ?? '');

type GuestRow = { rsvpStatus: string };

export function rsvpSummary(guests: readonly GuestRow[]) {
  const coming = guests.filter((g) => g.rsvpStatus === 'ATTENDING').length;
  const declined = guests.filter((g) => g.rsvpStatus === 'NOT_ATTENDING').length;
  const waiting = guests.length - coming - declined;
  return { invited: guests.length, coming, declined, waiting, answeredPct: guests.length ? Math.round(((coming + declined) / guests.length) * 100) : 0 };
}

/** Payments the couple said they sent that could not be matched, still worth raising: sent in the last 14 days, and no payment has
 *  been received since (a later receipt usually means it was sorted out). Older ones stay listed under Payments. */
export function unmatchedClaimsToRaise(claims: readonly { status: string; submittedAt: string }[], receipts: readonly { paidAt: string }[], now: Date = new Date()): number {
  const lastReceipt = receipts.reduce((max, r) => (r.paidAt > max ? r.paidAt : max), '');
  const since = new Date(now.getTime() - 14 * 86_400_000).toISOString();
  return claims.filter((c) => c.status === 'REJECTED' && c.submittedAt >= since && c.submittedAt > lastReceipt).length;
}

/** Updates in order, newest first, with the same sentence on the same day said once ("× 3"). */
export function groupUpdates<A extends { id: string; summary: string; createdAt: string }>(activity: readonly A[], dayOf: (iso: string) => string, max = 5) {
  const out: { id: string; summary: string; createdAt: string; times: number }[] = [];
  for (const a of activity) {
    const last = out[out.length - 1];
    if (last && last.summary === a.summary && dayOf(last.createdAt) === dayOf(a.createdAt)) last.times += 1;
    else out.push({ id: a.id, summary: a.summary, createdAt: a.createdAt, times: 1 });
  }
  return out.slice(0, max);
}

/** What needs the couple, most urgent first. Each item links to where it is done. Money items only arrive for people who may see
 *  money: for anyone else the server has already emptied approvals, the payment plan and claims (forRole). */
export type NeedsYou = { key: string; text: string; href: string; urgent: boolean };

export function needsYou(input: {
  today: string;
  approvalsOpen: number;
  overdueTasks: number;
  next: { amount: number; label: string; dueDate: string | null } | null;
  rejectedClaims: number;
  functions: readonly Fn[];
  canPlan: boolean;
  food?: readonly { functionName: string | null; lastDate: string; teamNote: string | null }[]; // menus open for this person to choose
  amountWords: (n: number) => string;
  dayWords: (ymd: string) => string;
}): NeedsYou[] {
  const out: NeedsYou[] = [];
  const { today, next } = input;
  if (input.approvalsOpen > 0) out.push({ key: 'approvals', text: input.approvalsOpen === 1 ? '1 thing to approve' : `${input.approvalsOpen} things to approve`, href: '#waiting', urgent: true });
  if (next?.dueDate && next.dueDate < today) out.push({ key: 'pay-late', text: `${input.amountWords(next.amount)} was due on ${input.dayWords(next.dueDate)}`, href: '#payments', urgent: true });
  if (input.rejectedClaims > 0) out.push({ key: 'claim', text: 'A payment you sent could not be matched — please check it', href: '#payments', urgent: true });
  const notPossible = input.functions.filter((f) => f.confirmation === 'NOT_POSSIBLE' && f.day >= today);
  if (input.canPlan && notPossible.length > 0) out.push({ key: 'fn-no', text: notPossible.length === 1 ? `${notPossible[0].name} cannot be held as planned — please change it` : `${notPossible.length} functions cannot be held as planned`, href: '#functions', urgent: true });
  for (const f of input.food ?? []) {
    const what = f.functionName ? `food menu for ${f.functionName}` : 'food menu';
    out.push(f.teamNote ? { key: `food-${what}`, text: `Please change your ${what}`, href: '#food', urgent: true } : { key: `food-${what}`, text: `Choose your ${what} by ${input.dayWords(f.lastDate)}`, href: '#food', urgent: daysUntil(f.lastDate, today) <= 3 });
  }
  if (input.canPlan && input.overdueTasks > 0) out.push({ key: 'tasks', text: input.overdueTasks === 1 ? '1 to-do is overdue' : `${input.overdueTasks} to-dos are overdue`, href: '#checklist', urgent: false });
  if (next?.dueDate && next.dueDate >= today && daysUntil(next.dueDate, today) <= 7) out.push({ key: 'pay-soon', text: `${input.amountWords(next.amount)} due ${daysUntil(next.dueDate, today) === 0 ? 'today' : `by ${input.dayWords(next.dueDate)}`}`, href: '#payments', urgent: false });
  return out;
}

/** Quick actions on the home screen open a section's own "add" form (the section listens for this browser event). */
export const QUICK_ADD_EVENT = 'my-wedding:add';
export type QuickAdd = 'task' | 'function' | 'guest';
