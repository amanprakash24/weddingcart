// Venue OS money-out, step 2 (13 Dec 2026): supplier bills — what a business owes its suppliers — and the payments against them.
// Pure rules, tested in lib/venue/bill.test.ts; services/venueBill.service.ts applies them and the database keeps them too
// (migration 20261213200000: no deletes, no payment above what is owed, the paid total kept from the payments).

import { EXPENSE_CATEGORIES, EXPENSE_LIMITS, isDay, rupees, type ExpenseCategory, PAYMENT_METHODS, type PaymentMethod } from './expense';

const text = (v: unknown): string => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : '');
const optionalText = (v: unknown): string | null => text(v) || null;
const isCategory = (v: unknown): v is ExpenseCategory => (EXPENSE_CATEGORIES as readonly unknown[]).includes(v);
const isMethod = (v: unknown): v is PaymentMethod => (PAYMENT_METHODS as readonly unknown[]).includes(v);

export const BILL_LIMITS = { billNumberMax: 40, dueSoonDays: 7 } as const;

export interface BillInput {
  supplierId: string;
  billNumber: string | null;
  billDate: string; // YYYY-MM-DD
  dueDate: string | null;
  amount: number; // GST included
  gstAmount: number | null;
  category: ExpenseCategory;
  weddingId: string | null;
  note: string | null;
}
export type BillErrors = Partial<Record<keyof BillInput, string>>;

export function validateBill(input: Record<string, unknown>, today: string): { ok: true; value: BillInput } | { ok: false; errors: BillErrors } {
  const errors: BillErrors = {};
  const supplierId = text(input.supplierId);
  if (!supplierId) errors.supplierId = 'Please pick the supplier';

  const billNumber = optionalText(input.billNumber);
  if (billNumber && billNumber.length > BILL_LIMITS.billNumberMax) errors.billNumber = `Please keep this under ${BILL_LIMITS.billNumberMax} letters`;

  const billDate = input.billDate;
  if (!isDay(billDate)) errors.billDate = 'Please give the date on the bill';
  else if (billDate > today) errors.billDate = 'The bill date has not come yet';

  const dueRaw = optionalText(input.dueDate);
  if (dueRaw && !isDay(dueRaw)) errors.dueDate = 'Please pick a real date';
  else if (dueRaw && isDay(billDate) && dueRaw < billDate) errors.dueDate = 'The due date cannot be before the bill date';

  const amount = rupees(input.amount);
  if (amount === null || amount <= 0) errors.amount = 'Please give the bill’s total in rupees';
  else if (amount > EXPENSE_LIMITS.maxAmount) errors.amount = 'This amount looks too large — please check it';

  const gstRaw = input.gstAmount === undefined || input.gstAmount === null || input.gstAmount === '' ? null : rupees(input.gstAmount);
  if (gstRaw === null && !(input.gstAmount === undefined || input.gstAmount === null || input.gstAmount === '')) errors.gstAmount = 'Please give the GST in rupees';
  else if (gstRaw !== null && amount !== null && gstRaw > amount) errors.gstAmount = 'The GST cannot be more than the bill’s total';

  if (!isCategory(input.category)) errors.category = 'Please pick what it was for';

  const note = optionalText(input.note);
  if (note && note.length > EXPENSE_LIMITS.noteMax) errors.note = `Please keep the note under ${EXPENSE_LIMITS.noteMax} letters`;

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    value: { supplierId, billNumber, billDate: billDate as string, dueDate: dueRaw, amount: amount as number, gstAmount: gstRaw, category: input.category as ExpenseCategory, weddingId: optionalText(input.weddingId), note },
  };
}

export interface BillPaymentInput {
  date: string;
  amount: number;
  method: PaymentMethod;
  reference: string | null;
  note: string | null;
}
export type BillPaymentErrors = Partial<Record<keyof BillPaymentInput, string>>;

export function validateBillPayment(input: Record<string, unknown>, ctx: { today: string; billDate: string; owed: number }): { ok: true; value: BillPaymentInput } | { ok: false; errors: BillPaymentErrors } {
  const errors: BillPaymentErrors = {};
  const date = input.date;
  if (!isDay(date)) errors.date = 'Please pick the date it was paid';
  else if (date > ctx.today) errors.date = 'This date has not come yet — record it once it is paid';

  const amount = rupees(input.amount);
  if (amount === null || amount <= 0) errors.amount = 'Please give the amount in rupees';
  else if (amount > ctx.owed) errors.amount = `Only ₹${ctx.owed.toLocaleString('en-IN')} is still owed on this bill`;

  if (!isMethod(input.method)) errors.method = 'Please pick how it was paid';
  const reference = optionalText(input.reference);
  if (reference && reference.length > EXPENSE_LIMITS.referenceMax) errors.reference = `Please keep this under ${EXPENSE_LIMITS.referenceMax} letters`;
  const note = optionalText(input.note);
  if (note && note.length > EXPENSE_LIMITS.noteMax) errors.note = `Please keep the note under ${EXPENSE_LIMITS.noteMax} letters`;

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return { ok: true, value: { date: date as string, amount: amount as number, method: input.method as PaymentMethod, reference, note } };
}

// ---- Where a bill stands -----------------------------------------------------------------------------------------------

export type BillState = 'CANCELLED' | 'PAID' | 'PART_PAID' | 'UNPAID';

export const BILL_STATE_LABELS: Record<BillState, string> = { CANCELLED: 'Cancelled', PAID: 'Paid', PART_PAID: 'Part paid', UNPAID: 'Not paid' };

export interface BillStanding {
  state: BillState;
  owed: number; // 0 when paid or cancelled
  overdue: boolean; // past its due date with money still owed
  dueSoon: boolean; // due within the next 7 days (today included) with money still owed
  daysLate: number | null; // days past the due date, when overdue
}

const dayNumber = (ymd: string) => Math.round(Date.parse(`${ymd}T00:00:00Z`) / 86_400_000);

export function billStanding(b: { amount: number; paidAmount: number; cancelled: boolean; dueDate: string | null }, today: string): BillStanding {
  if (b.cancelled) return { state: 'CANCELLED', owed: 0, overdue: false, dueSoon: false, daysLate: null };
  const owed = Math.max(0, b.amount - b.paidAmount);
  const state: BillState = owed === 0 ? 'PAID' : b.paidAmount > 0 ? 'PART_PAID' : 'UNPAID';
  if (owed === 0 || !b.dueDate) return { state, owed, overdue: false, dueSoon: false, daysLate: null };
  const diff = dayNumber(b.dueDate) - dayNumber(today);
  return { state, owed, overdue: diff < 0, dueSoon: diff >= 0 && diff < BILL_LIMITS.dueSoonDays, daysLate: diff < 0 ? -diff : null };
}

// Most urgent first: overdue (longest late first), then by due date (no due date last), then the oldest bill; paid and
// cancelled after everything still owed.
export function compareBills(
  a: { standing: BillStanding; dueDate: string | null; billDate: string },
  b: { standing: BillStanding; dueDate: string | null; billDate: string },
): number {
  const rank = (x: typeof a) => (x.standing.owed === 0 ? 2 : x.standing.overdue ? 0 : 1);
  return (
    rank(a) - rank(b) ||
    (a.dueDate ?? '9999-99-99').localeCompare(b.dueDate ?? '9999-99-99') ||
    a.billDate.localeCompare(b.billDate)
  );
}

export interface ToPaySummary {
  owed: number; // everything still owed on live bills
  overdue: number;
  overdueCount: number;
  dueSoon: number; // due in the next 7 days
  dueSoonCount: number;
  // Vivah OS vendors the business still owes (22 Dec 2026) — in `owed` too; they have no pay-by date, so never overdue or due soon
  vendorOwed?: number;
  vendorCount?: number;
}

export function toPaySummary(standings: readonly BillStanding[]): ToPaySummary {
  const s: ToPaySummary = { owed: 0, overdue: 0, overdueCount: 0, dueSoon: 0, dueSoonCount: 0 };
  for (const x of standings) {
    s.owed += x.owed;
    if (x.overdue) {
      s.overdue += x.owed;
      s.overdueCount += 1;
    }
    if (x.dueSoon) {
      s.dueSoon += x.owed;
      s.dueSoonCount += 1;
    }
  }
  return s;
}
