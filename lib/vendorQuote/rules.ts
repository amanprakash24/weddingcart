// The vendor quotation (PR B, 2 Dec 2026). Pure: no database.
//
// A vendor quotation is the vendor enquiry (availability request) with lines. Each line is copied from the couple's quotation line —
// what, which function, which day, how many — never its price. Staff offer OUR rate for a line, or leave it empty to ask the vendor's.
// The vendor answers each line on a private link: accept our rate (agreed), give their own rate, or decline. A rate the vendor gave
// is approved by staff (agreed) or countered (our new rate, back to the vendor). An agreed line is final.
//
// The vendor sees only their own lines and amounts: never the couple's name or contact details, the couple's price, our commission,
// or other vendors.
import { ValidationError, ConflictError } from '@/lib/errors';

export type LineStatus = 'WAITING' | 'VENDOR_PROPOSED' | 'AGREED' | 'DECLINED';

export const LINE_STATUS_LABEL: Record<LineStatus, string> = {
  WAITING: 'Waiting for the vendor',
  VENDOR_PROPOSED: 'Vendor gave a rate — approve or counter',
  AGREED: 'Agreed',
  DECLINED: 'Vendor declined',
};

// What the vendor sees for each state.
export const VENDOR_LINE_LABEL: Record<LineStatus, string> = {
  WAITING: 'Waiting for your answer',
  VENDOR_PROPOSED: 'Your rate is with Shaadi Shopping',
  AGREED: 'Agreed',
  DECLINED: 'You declined',
};

const RATE_MAX = 100_000_000;
const NOTE_MAX = 500;

export function rateOf(v: unknown, label = 'Rate'): number {
  const n = typeof v === 'string' ? Number(v.replace(/[,\s₹]/g, '')) : Number(v);
  if (!Number.isInteger(n) || n <= 0 || n > RATE_MAX) throw new ValidationError(`${label} must be a whole number of rupees above zero`);
  return n;
}

export function noteOf(v: unknown): string | null {
  if (v == null || v === '') return null;
  if (typeof v !== 'string') throw new ValidationError('Note must be text');
  const t = v.trim();
  if (t.length > NOTE_MAX) throw new ValidationError(`Note must be at most ${NOTE_MAX} characters`);
  return t || null;
}

export interface QuoteLine {
  id: string;
  status: LineStatus;
  quantity: number;
  ourRate: number | null;
  vendorRate: number | null;
  agreedRate: number | null;
}

// The change one action makes to a line — the caller writes exactly these fields.
export type LineChange = Partial<Pick<QuoteLine, 'status' | 'ourRate' | 'vendorRate' | 'agreedRate'>> & { vendorNote?: string | null; answered?: true; agreed?: 'vendor' | 'staff' };

// ---- staff ---------------------------------------------------------------------------------------------------------------------

// Staff set (or clear) our rate while the line waits for the vendor, before anything is sent or after the vendor has answered with
// a rate (then the new rate is a counter and the line goes back to the vendor). Agreed and declined lines stay as they are.
export function staffSetRate(line: QuoteLine, rate: number | null): LineChange | null {
  if (line.status === 'AGREED') throw new ConflictError('This line is agreed — its rate can no longer change');
  if (line.status === 'DECLINED') throw new ConflictError('The vendor declined this line');
  if (line.status === 'WAITING') return rate === line.ourRate ? null : { ourRate: rate };
  // VENDOR_PROPOSED: a new rate of ours is a counter
  if (rate == null) throw new ValidationError('Type our counter rate, or approve the vendor’s rate');
  return { status: 'WAITING', ourRate: rate };
}

export function staffApprove(line: QuoteLine): LineChange {
  if (line.status !== 'VENDOR_PROPOSED' || line.vendorRate == null) throw new ConflictError('There is no vendor rate on this line to approve');
  return { status: 'AGREED', agreedRate: line.vendorRate, agreed: 'staff' };
}

export function staffCounter(line: QuoteLine, rate: number): LineChange {
  if (line.status !== 'VENDOR_PROPOSED') throw new ConflictError('Counter a rate the vendor gave');
  if (rate === line.vendorRate) return staffApprove(line);
  return { status: 'WAITING', ourRate: rate };
}

// ---- the vendor ----------------------------------------------------------------------------------------------------------------

export type VendorAction = { lineId: string; action: 'ACCEPT' } | { lineId: string; action: 'PROPOSE'; rate: number; note: string | null } | { lineId: string; action: 'DECLINE'; note: string | null };

export function parseVendorAnswers(raw: unknown): VendorAction[] {
  if (!Array.isArray(raw) || raw.length === 0) throw new ValidationError('Answer at least one line');
  if (raw.length > 100) throw new ValidationError('Too many lines');
  const seen = new Set<string>();
  return raw.map((r) => {
    const o = (r ?? {}) as Record<string, unknown>;
    if (typeof o.lineId !== 'string' || !/^[0-9a-f-]{36}$/i.test(o.lineId)) throw new ValidationError('Unknown line');
    if (seen.has(o.lineId)) throw new ValidationError('Each line can be answered once');
    seen.add(o.lineId);
    if (o.action === 'ACCEPT') return { lineId: o.lineId, action: 'ACCEPT' };
    if (o.action === 'PROPOSE') return { lineId: o.lineId, action: 'PROPOSE', rate: rateOf(o.rate, 'Your rate'), note: noteOf(o.note) };
    if (o.action === 'DECLINE') return { lineId: o.lineId, action: 'DECLINE', note: noteOf(o.note) };
    throw new ValidationError('Choose accept, your rate, or decline');
  });
}

// Only a line waiting for the vendor can be answered. Accepting needs our rate; the vendor's own rate equal to ours is an accept.
export function vendorAnswer(line: QuoteLine, a: VendorAction): LineChange {
  if (line.status !== 'WAITING') throw new ConflictError('This line was already answered — reload the page');
  if (a.action === 'ACCEPT') {
    if (line.ourRate == null) throw new ValidationError('Give your rate for this line');
    return { status: 'AGREED', agreedRate: line.ourRate, answered: true, agreed: 'vendor', vendorNote: null };
  }
  if (a.action === 'PROPOSE') {
    if (a.rate === line.ourRate) return { status: 'AGREED', agreedRate: a.rate, answered: true, agreed: 'vendor', vendorNote: a.note };
    return { status: 'VENDOR_PROPOSED', vendorRate: a.rate, answered: true, vendorNote: a.note };
  }
  return { status: 'DECLINED', answered: true, vendorNote: a.note };
}

// ---- totals, advance, and the enquiry's overall answer --------------------------------------------------------------------------

export const lineAmount = (rate: number | null, quantity: number) => (rate == null ? null : rate * quantity);

// The rate currently on the table for a line: the agreed one; the vendor's while staff decide; otherwise ours (after a counter, our
// counter — not the vendor's earlier ask), or the vendor's if we never offered one.
export function latestRate(l: QuoteLine): number | null {
  if (l.status === 'AGREED') return l.agreedRate;
  if (l.status === 'VENDOR_PROPOSED') return l.vendorRate;
  if (l.status === 'DECLINED') return null;
  return l.ourRate ?? l.vendorRate;
}

export function totals(lines: QuoteLine[]) {
  const live = lines.filter((l) => l.status !== 'DECLINED');
  const agreed = live.filter((l) => l.status === 'AGREED').reduce((s, l) => s + (l.agreedRate ?? 0) * l.quantity, 0);
  // what the vendor stands to get if every open line settles at the latest rate on the table
  const onTable = live.reduce((s, l) => s + (latestRate(l) ?? 0) * l.quantity, 0);
  return { agreed, onTable, open: live.filter((l) => l.status !== 'AGREED').length };
}

// The suggested vendor advance: 25% of the agreed total (founder's decision, 26 Nov 2026), rounded to the rupee. Staff type the real one.
export const SUGGESTED_ADVANCE_PERCENT = 25;
export const suggestedAdvance = (agreedTotal: number) => Math.round((agreedTotal * SUGGESTED_ADVANCE_PERCENT) / 100);

export function advanceOf(v: unknown): number | null {
  if (v == null || v === '') return null;
  return rateOf(v, 'Advance');
}

// The enquiry's overall answer, kept in step with its lines so the existing availability view and alerts still read right.
export function enquiryAnswer(lines: QuoteLine[]): { status: 'QUOTED' | 'NOT_AVAILABLE' | null; quotedAmount: number | null } {
  if (lines.length === 0 || lines.every((l) => l.status === 'WAITING')) return { status: null, quotedAmount: null };
  if (lines.every((l) => l.status === 'DECLINED')) return { status: 'NOT_AVAILABLE', quotedAmount: null };
  const t = totals(lines);
  return { status: 'QUOTED', quotedAmount: t.onTable > 0 ? t.onTable : null };
}

// ---- building lines from the couple's quotation ---------------------------------------------------------------------------------

export interface CoupleLine {
  id: string;
  vendorId: string | null;
  description: string;
  category: string | null;
  functionLabel: string | null;
  eventDate: Date | null;
  quantity: number;
  sortOrder: number;
}

export interface NewQuoteLine {
  quotationItemId: string;
  position: number;
  functionLabel: string | null;
  eventDate: Date | null;
  category: string | null;
  description: string;
  quantity: number;
  ourRate: number | null;
}

// A vendor quotation line as it stands, for comparing with the couple's current quotation.
export interface PreviousLine extends QuoteLine {
  description: string;
  functionLabel: string | null;
  eventDate: Date | null;
}

// One difference between the vendor quotation and the couple's current quotation, for staff to read.
export interface LineDifference {
  kind: 'added' | 'changed' | 'removed';
  description: string;
  functionLabel: string | null;
  text: string; // "300 → 250" / "new, × 100" / "no longer on the quotation"
}

export interface LinePlan {
  keep: { id: string; quotationItemId: string; position: number; category: string | null }[]; // same question: every rate and answer stays
  create: (NewQuoteLine & { vendorRate: number | null })[]; // new, or its count or day changed: the vendor is asked (again)
  remove: string[]; // the lines replaced or no longer quoted
  differences: LineDifference[]; // empty = the vendor quotation is up to date
}

const dayKey = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : '');
const dayText = (d: Date | null) => (d ? d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : 'no date');

// Bring a vendor's lines in step with the couple's current quotation (founder, 29 Dec 2026: the vendor quotation must always show what
// the latest quotation says). A line that still asks the same thing — words, function, day and count — keeps its rates and answer, agreed
// included. A line whose count or day changed is asked again, starting from the rate already agreed (or offered). The rest is added or removed.
export function planLines(vendorId: string, items: CoupleLine[], previous: PreviousLine[]): LinePlan {
  const words = (l: { description: string; functionLabel: string | null }) => `${l.description.trim().toLowerCase()}|${(l.functionLabel ?? '').trim().toLowerCase()}`;
  const exact = (l: { description: string; functionLabel: string | null; eventDate: Date | null; quantity: number }) => `${words(l)}|${dayKey(l.eventDate)}|${l.quantity}`;
  const mine = items.filter((i) => i.vendorId === vendorId).sort((a, b) => a.sortOrder - b.sortOrder);
  const left = [...previous];
  const take = (match: (p: PreviousLine) => boolean) => {
    const at = left.findIndex(match);
    return at < 0 ? null : left.splice(at, 1)[0];
  };
  // exact matches first, so a changed line never takes the row of an unchanged one with the same words
  const same = mine.map((i) => take((p) => exact(p) === exact(i)));
  const plan: LinePlan = { keep: [], create: [], remove: [], differences: [] };
  mine.forEach((i, position) => {
    const category = i.category?.trim() || null;
    const kept = same[position];
    if (kept) {
      plan.keep.push({ id: kept.id, quotationItemId: i.id, position, category });
      return;
    }
    const was = take((p) => words(p) === words(i));
    const functionLabel = i.functionLabel?.trim() || null;
    plan.create.push({
      quotationItemId: i.id,
      position,
      functionLabel,
      eventDate: i.eventDate,
      category,
      description: i.description,
      quantity: i.quantity,
      ourRate: was ? (was.agreedRate ?? was.ourRate) : null,
      vendorRate: was?.vendorRate ?? null,
    });
    if (was) plan.remove.push(was.id);
    plan.differences.push({
      kind: was ? 'changed' : 'added',
      description: i.description,
      functionLabel,
      text: was
        ? [was.quantity !== i.quantity ? `${was.quantity} → ${i.quantity}` : null, dayKey(was.eventDate) !== dayKey(i.eventDate) ? `${dayText(was.eventDate)} → ${dayText(i.eventDate)}` : null].filter(Boolean).join(', ')
        : i.quantity > 1 ? `new, × ${i.quantity}` : 'new',
    });
  });
  for (const p of left) {
    plan.remove.push(p.id);
    plan.differences.push({ kind: 'removed', description: p.description, functionLabel: p.functionLabel, text: 'no longer on the quotation' });
  }
  return plan;
}

// ---- what the vendor may see on the link (explicit allow-list) ------------------------------------------------------------------

export interface VendorQuoteView {
  vendorName: string;
  closed: boolean; // no longer needed: shown read-only, nothing to answer
  facts: { eventDate: string | null; city: string | null; guestCount: number | null; eventType: string | null };
  note: string | null;
  advance: number | null;
  sentAt: string | null;
  lines: {
    id: string;
    functionLabel: string | null;
    eventDate: string | null;
    category: string | null;
    description: string;
    quantity: number;
    ourRate: number | null;
    yourRate: number | null;
    agreedRate: number | null;
    status: LineStatus;
    statusLabel: string;
    note: string | null;
  }[];
  totals: { agreed: number; onTable: number; open: number };
}

export function toVendorQuoteView(e: {
  vendorName: string;
  eventDate: string | null;
  city: string | null;
  guestCount: number | null;
  eventType: string | null;
  quoteNote: string | null;
  vendorAdvance: number | null;
  quoteSentAt: Date | null;
  closed?: boolean;
  lines: (QuoteLine & { functionLabel: string | null; eventDate: Date | null; category: string | null; description: string; vendorNote: string | null; position: number })[];
}): VendorQuoteView {
  const lines = [...e.lines].sort((a, b) => a.position - b.position);
  return {
    vendorName: e.vendorName,
    closed: !!e.closed,
    facts: { eventDate: e.eventDate, city: e.city, guestCount: e.guestCount, eventType: e.eventType },
    note: e.quoteNote,
    advance: e.vendorAdvance,
    sentAt: e.quoteSentAt ? e.quoteSentAt.toISOString() : null,
    lines: lines.map((l) => ({
      id: l.id,
      functionLabel: l.functionLabel,
      eventDate: l.eventDate ? l.eventDate.toISOString().slice(0, 10) : null,
      category: l.category,
      description: l.description,
      quantity: l.quantity,
      ourRate: l.ourRate,
      yourRate: l.vendorRate,
      agreedRate: l.agreedRate,
      status: l.status,
      statusLabel: VENDOR_LINE_LABEL[l.status],
      note: l.vendorNote,
    })),
    totals: totals(lines),
  };
}

// ---- on a wedding (PR B part 2, 2 Dec 2026) ------------------------------------------------------------------------------------

export interface WeddingService {
  id: string; // the vendor booking
  quotationItemId: string | null;
  functionLabel: string | null;
  eventDate: Date | null;
  category: string | null;
  description: string;
  quantity: number;
}

// The vendor's services on the wedding, as quotation lines (in the order given). A rate staff already typed for the same service is kept.
export function linesFromServices(services: WeddingService[], previous: { vendorBookingId: string | null; ourRate: number | null }[] = []) {
  const kept = new Map(previous.filter((p) => p.vendorBookingId && p.ourRate != null).map((p) => [p.vendorBookingId!, p.ourRate]));
  return services.map((s, position) => ({
    vendorBookingId: s.id,
    quotationItemId: s.quotationItemId,
    position,
    functionLabel: s.functionLabel,
    eventDate: s.eventDate,
    category: s.category,
    description: s.description,
    quantity: s.quantity,
    ourRate: kept.get(s.id) ?? null,
  }));
}

// What an agreed vendor quotation does to the wedding's service it prices: becomes its fixed vendor price — once every line of that
// service is agreed (or declined), never on a closed service or one whose work order is issued (its amount is locked: adjustments),
// and never above what the couple pays for it (that is a loss the founder decides on, with a reason). Nothing is ever confirmed here.
export type ServicePricing = { kind: 'apply'; vendorPrice: number } | { kind: 'wait' } | { kind: 'skip'; reason: string };

export function servicePricing(
  lines: QuoteLine[],
  service: { status: string; clientPrice: number; workOrderIssued: boolean; vendorPrice: number | null; pricingModel: string | null }
): ServicePricing {
  const live = lines.filter((l) => l.status !== 'DECLINED');
  if (live.length === 0 || live.some((l) => l.status !== 'AGREED')) return { kind: 'wait' };
  const vendorPrice = live.reduce((s, l) => s + (l.agreedRate ?? 0) * l.quantity, 0);
  if (service.status === 'CANCELLED' || service.status === 'DECLINED' || service.status === 'COMPLETED') return { kind: 'skip', reason: 'the service is closed' };
  if (service.workOrderIssued) return { kind: 'skip', reason: 'its work order is already issued — use "Adjust the amount" if the vendor amount changes' };
  if (vendorPrice > service.clientPrice) return { kind: 'skip', reason: `the agreed ${`₹${vendorPrice.toLocaleString('en-IN')}`} is above what the couple pays (${`₹${service.clientPrice.toLocaleString('en-IN')}`}) — the founder sets the vendor price, with a reason` };
  if (service.pricingModel === 'FIXED' && service.vendorPrice === vendorPrice) return { kind: 'wait' }; // already so
  return { kind: 'apply', vendorPrice };
}
