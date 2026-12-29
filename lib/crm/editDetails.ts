// "Edit details" on a lead (29 Dec 2026). Pure: no database.
//
// While a deal is being discussed the customer changes their mind: the quotation in a parent's name, another date, fewer guests. Staff
// change the lead itself — never a new lead. The names and the guest count are read live by the customer's page. A quotation's lines are
// frozen once sent, so a new day (every dated line moves by the same number of days) or new counts go into a new revision for staff to
// check and send; a draft is changed in place.
import { ConflictError, ValidationError } from '@/lib/errors';
import { isPlausibleDate, resolveSourceDate } from '@/lib/quotation/booking';

export interface LeadDetails {
  name: string;
  quotationName: string | null; // whose name the quotation, agreement and invoice carry; null = the contact's own
  date: string | null; // as stored — free text on old enquiries
  guestCount: number | null;
}

export interface EditDetailsInput {
  name?: unknown;
  quotationName?: unknown;
  date?: unknown; // YYYY-MM-DD
  guestCount?: unknown;
  lineIds?: unknown; // quotation lines whose count becomes the new guest count
}

export interface DetailsChanges {
  name?: string;
  quotationName?: string | null;
  date?: string;
  guestCount?: number;
}

const NAME_MAX = 120;
const GUESTS_MAX = 100_000;
const DAY = 86_400_000;
const tidy = (v: unknown, label: string): string => {
  if (typeof v !== 'string') throw new ValidationError(`${label} must be text`);
  const t = v.trim().replace(/\s+/g, ' ');
  if (t.length > NAME_MAX) throw new ValidationError(`${label} is too long (${NAME_MAX} characters at most)`);
  return t;
};

// Only what really changes. Absent fields stay as they are.
export function readChanges(was: LeadDetails, input: EditDetailsInput): DetailsChanges {
  const out: DetailsChanges = {};
  if (input.name !== undefined) {
    const name = tidy(input.name, 'The contact name');
    if (name.length < 2) throw new ValidationError('Type the contact name');
    if (name !== was.name) out.name = name;
  }
  if (input.quotationName !== undefined) {
    const typed = input.quotationName === null ? '' : tidy(input.quotationName, 'The name on the quotation');
    if (typed.length === 1) throw new ValidationError('Type the full name for the quotation, or leave it empty');
    const value = typed || null;
    if (value !== was.quotationName) out.quotationName = value;
  }
  if (input.date !== undefined && input.date !== null && input.date !== '' && input.date !== was.date) {
    const d = typeof input.date === 'string' ? resolveSourceDate(input.date) : null;
    if (!d || !isPlausibleDate(d)) throw new ValidationError('That event date does not look right — please check it');
    out.date = input.date as string;
  }
  if (input.guestCount !== undefined && input.guestCount !== null && input.guestCount !== '') {
    const n = Number(input.guestCount);
    if (!Number.isInteger(n) || n < 1 || n > GUESTS_MAX) throw new ValidationError('Guests must be a whole number, 1 or more');
    if (n !== was.guestCount) out.guestCount = n;
  }
  return out;
}

// How many days the event moves: null when it does not, or when the old date was never a clear one (then no line can be moved).
export function daysMoved(was: string | null, now: string | undefined): number | null {
  const a = resolveSourceDate(was);
  const b = resolveSourceDate(now);
  if (!a || !b || a.getTime() === b.getTime()) return null;
  return Math.round((b.getTime() - a.getTime()) / DAY);
}

export interface EditableLine {
  id: string;
  quantity: number;
  eventDate: Date | null;
}

// The quotation's lines after the change, or null when no line changes. `setTo` is the count for the chosen lines.
export function editLines<T extends EditableLine>(lines: T[], days: number | null, lineIds: string[], setTo: number | null): T[] | null {
  const chosen = new Set(lineIds);
  if ([...chosen].some((id) => !lines.some((l) => l.id === id))) throw new ConflictError('The quotation changed meanwhile — reload the page and try again');
  if (chosen.size > 0 && setTo == null) throw new ValidationError('Type the number of guests first');
  let changed = false;
  const next = lines.map((l) => {
    const eventDate = days && l.eventDate ? new Date(l.eventDate.getTime() + days * DAY) : l.eventDate;
    const quantity = chosen.has(l.id) ? setTo! : l.quantity;
    if (quantity !== l.quantity || eventDate?.getTime() !== l.eventDate?.getTime()) changed = true;
    return { ...l, eventDate, quantity };
  });
  return changed ? next : null;
}

// The timeline's words: "Guests: 300 → 250".
export function changeWords(was: LeadDetails, c: DetailsChanges): string[] {
  const words: string[] = [];
  if (c.name !== undefined) words.push(`Contact name: ${was.name} → ${c.name}`);
  if (c.quotationName !== undefined) words.push(`Quotation in the name of: ${was.quotationName ?? was.name} → ${c.quotationName ?? c.name ?? was.name}`);
  if (c.date !== undefined) words.push(`Event date: ${was.date || 'none'} → ${c.date}`);
  if (c.guestCount !== undefined) words.push(`Guests: ${was.guestCount ?? 'none'} → ${c.guestCount}`);
  return words;
}
