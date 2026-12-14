// Venue OS money-out, step 1 (13 Dec 2026): the rules for a business's own suppliers and expenses. Pure — no database here, so
// every rule is tested on its own (lib/venue/expense.test.ts). The service (services/venueExpense.service.ts) applies them.
//
// One fixed list of categories for every business (founder decision, 13 Dec 2026), so cost sheets and monthly totals line up.
// Money is whole rupees. Dates are calendar days in India (YYYY-MM-DD).

export const EXPENSE_CATEGORIES = ['FOOD', 'DECORATION', 'STAFF', 'ELECTRICITY', 'CLEANING', 'RENT_MAINTENANCE', 'MARKETING', 'OTHER'] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

export const EXPENSE_CATEGORY_LABELS: Record<ExpenseCategory, string> = {
  FOOD: 'Food & catering',
  DECORATION: 'Decoration',
  STAFF: 'Staff & labour',
  ELECTRICITY: 'Electricity & generator',
  CLEANING: 'Cleaning & housekeeping',
  RENT_MAINTENANCE: 'Rent & maintenance',
  MARKETING: 'Marketing',
  OTHER: 'Other',
};

export const PAYMENT_METHODS = ['CASH', 'UPI', 'BANK', 'CARD', 'CHEQUE', 'OTHER'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  CASH: 'Cash',
  UPI: 'UPI',
  BANK: 'Bank transfer',
  CARD: 'Card',
  CHEQUE: 'Cheque',
  OTHER: 'Other',
};

export const EXPENSE_LIMITS = {
  maxAmount: 10_000_000, // ₹1 crore for one entry: anything above is a typing slip
  nameMax: 80,
  suppliesMax: 80,
  paidToMax: 80,
  referenceMax: 60,
  noteMax: 500,
  reasonMin: 3,
  reasonMax: 300,
} as const;

const isCategory = (v: unknown): v is ExpenseCategory => (EXPENSE_CATEGORIES as readonly unknown[]).includes(v);
const isMethod = (v: unknown): v is PaymentMethod => (PAYMENT_METHODS as readonly unknown[]).includes(v);

// Today in India, as YYYY-MM-DD.
export const istToday = (now: Date): string => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(now);

const text = (v: unknown): string => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : '');
const optionalText = (v: unknown): string | null => text(v) || null;

// A real calendar day written YYYY-MM-DD.
export function isDay(v: unknown): v is string {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

// A month written YYYY-MM.
export const isMonth = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(v);

// Whole rupees typed by a person: "12,500", "12500", 12500. Paise or anything else is not accepted.
export function rupees(v: unknown): number | null {
  if (typeof v === 'number') return Number.isInteger(v) ? v : null;
  if (typeof v !== 'string') return null;
  const cleaned = v.replace(/[₹,\s]/g, '');
  if (!/^\d+$/.test(cleaned)) return null;
  return Number(cleaned);
}

// ---- Suppliers ------------------------------------------------------------------------------------------------------------

export interface SupplierInput {
  name: string;
  phone: string | null;
  supplies: string | null;
  gstin: string | null;
  notes: string | null;
}
export type SupplierErrors = Partial<Record<keyof SupplierInput, string>>;

const GSTIN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

export function validateSupplier(input: Record<string, unknown>): { ok: true; value: SupplierInput } | { ok: false; errors: SupplierErrors } {
  const errors: SupplierErrors = {};
  const name = text(input.name);
  if (!name) errors.name = 'Please give the supplier’s name';
  else if (name.length > EXPENSE_LIMITS.nameMax) errors.name = `Please keep the name under ${EXPENSE_LIMITS.nameMax} letters`;

  const digits = text(input.phone).replace(/\D/g, '');
  const phone = digits.length === 12 && digits.startsWith('91') ? digits.slice(2) : digits;
  if (phone && !/^[6-9]\d{9}$/.test(phone)) errors.phone = 'Please give a 10-digit mobile number';

  const supplies = optionalText(input.supplies);
  if (supplies && supplies.length > EXPENSE_LIMITS.suppliesMax) errors.supplies = `Please keep this under ${EXPENSE_LIMITS.suppliesMax} letters`;

  const gstin = text(input.gstin).toUpperCase().replace(/\s/g, '') || null;
  if (gstin && !GSTIN.test(gstin)) errors.gstin = 'This does not look like a GST number (15 letters and numbers)';

  const notes = optionalText(input.notes);
  if (notes && notes.length > EXPENSE_LIMITS.noteMax) errors.notes = `Please keep notes under ${EXPENSE_LIMITS.noteMax} letters`;

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return { ok: true, value: { name, phone: phone || null, supplies, gstin, notes } };
}

// ---- Expenses -------------------------------------------------------------------------------------------------------------

export interface ExpenseInput {
  date: string; // YYYY-MM-DD
  amount: number;
  category: ExpenseCategory;
  supplierId: string | null;
  paidTo: string | null; // only when there is no supplier
  method: PaymentMethod;
  reference: string | null;
  note: string | null;
  weddingId: string | null;
}
export type ExpenseErrors = Partial<Record<keyof ExpenseInput, string>>;

// What may change after an expense is recorded: everything except the amount (a wrong amount is reversed and entered again).
export type ExpenseChange = Omit<ExpenseInput, 'amount'>;

function checkDetails(input: Record<string, unknown>, today: string, errors: ExpenseErrors): ExpenseChange | null {
  const date = input.date;
  if (!isDay(date)) errors.date = 'Please pick the date it was paid';
  else if (date > today) errors.date = 'This date has not come yet — record it once it is paid';

  if (!isCategory(input.category)) errors.category = 'Please pick what it was for';
  if (!isMethod(input.method)) errors.method = 'Please pick how it was paid';

  const supplierId = optionalText(input.supplierId);
  const paidTo = supplierId ? null : optionalText(input.paidTo);
  if (paidTo && paidTo.length > EXPENSE_LIMITS.paidToMax) errors.paidTo = `Please keep this under ${EXPENSE_LIMITS.paidToMax} letters`;

  const reference = optionalText(input.reference);
  if (reference && reference.length > EXPENSE_LIMITS.referenceMax) errors.reference = `Please keep this under ${EXPENSE_LIMITS.referenceMax} letters`;

  const note = optionalText(input.note);
  if (note && note.length > EXPENSE_LIMITS.noteMax) errors.note = `Please keep the note under ${EXPENSE_LIMITS.noteMax} letters`;

  if (Object.keys(errors).length > 0) return null;
  return {
    date: date as string,
    category: input.category as ExpenseCategory,
    supplierId,
    paidTo,
    method: input.method as PaymentMethod,
    reference,
    note,
    weddingId: optionalText(input.weddingId),
  };
}

export function validateExpense(input: Record<string, unknown>, today: string): { ok: true; value: ExpenseInput } | { ok: false; errors: ExpenseErrors } {
  const errors: ExpenseErrors = {};
  const amount = rupees(input.amount);
  if (amount === null || amount <= 0) errors.amount = 'Please give the amount in rupees';
  else if (amount > EXPENSE_LIMITS.maxAmount) errors.amount = 'This amount looks too large — please check it';
  const details = checkDetails(input, today, errors);
  if (!details || Object.keys(errors).length > 0) return { ok: false, errors };
  return { ok: true, value: { ...details, amount: amount as number } };
}

export function validateExpenseChange(input: Record<string, unknown>, today: string): { ok: true; value: ExpenseChange } | { ok: false; errors: ExpenseErrors } {
  const errors: ExpenseErrors = {};
  if (input.amount !== undefined) errors.amount = 'The amount cannot be changed. Reverse this expense and record the right amount.';
  const details = checkDetails(input, today, errors);
  if (!details || Object.keys(errors).length > 0) return { ok: false, errors };
  return { ok: true, value: details };
}

export function validateReason(v: unknown): { ok: true; value: string } | { ok: false; error: string } {
  const reason = text(v);
  if (reason.length < EXPENSE_LIMITS.reasonMin) return { ok: false, error: 'Please say why (a few words)' };
  if (reason.length > EXPENSE_LIMITS.reasonMax) return { ok: false, error: `Please keep the reason under ${EXPENSE_LIMITS.reasonMax} letters` };
  return { ok: true, value: reason };
}

// ---- Totals ---------------------------------------------------------------------------------------------------------------

export interface ExpenseForTotals {
  amount: number;
  category: ExpenseCategory;
  reversed: boolean;
}

export interface ExpenseTotals {
  total: number; // reversed expenses are not counted
  count: number;
  byCategory: { category: ExpenseCategory; label: string; amount: number }[]; // largest first; only categories with spending
}

export function expenseTotals(rows: readonly ExpenseForTotals[]): ExpenseTotals {
  const by = new Map<ExpenseCategory, number>();
  let total = 0;
  let count = 0;
  for (const r of rows) {
    if (r.reversed) continue;
    total += r.amount;
    count += 1;
    by.set(r.category, (by.get(r.category) ?? 0) + r.amount);
  }
  const byCategory = [...by.entries()]
    .map(([category, amount]) => ({ category, label: EXPENSE_CATEGORY_LABELS[category], amount }))
    .sort((a, b) => b.amount - a.amount || EXPENSE_CATEGORIES.indexOf(a.category) - EXPENSE_CATEGORIES.indexOf(b.category));
  return { total, count, byCategory };
}

// The first and last day of a month (YYYY-MM), as YYYY-MM-DD.
export function monthRange(month: string): { from: string; to: string } {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, '0')}` };
}

export function monthLabel(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, 1)));
}

// The month before / after (YYYY-MM).
export function shiftMonth(month: string, by: number): string {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}
