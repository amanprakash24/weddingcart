// Venue OS money-out, step 3 (13 Dec 2026): a booking's cost sheet and the business's month. Pure — tested in
// lib/venue/costSheet.test.ts; services/venueCostSheet.service.ts loads the rows.
//
// Two different questions, kept apart so neither misleads:
//   * what the booking EARNS (accrual): the agreed price against its costs — every live expense, and every live bill at its full
//     total whether paid yet or not. Estimated vs actual per category; the expected cost of a category is the larger of the two
//     (a category already over its estimate will not come back under it).
//   * what has MOVED (cash): money received from the customer against money actually paid out for the booking.

import { EXPENSE_CATEGORIES, EXPENSE_CATEGORY_LABELS, EXPENSE_LIMITS, rupees, type ExpenseCategory } from './expense';

export interface CostSheetInput {
  income: { agreed: number; received: number } | null; // null: no agreement on record
  estimates: { category: ExpenseCategory; amount: number }[];
  expenses: { category: ExpenseCategory; amount: number }[]; // live only
  bills: { category: ExpenseCategory; amount: number; paidAmount: number }[]; // live (not cancelled) only
  // Vivah OS vendors the business booked for this event (venue → vendor jobs, 22 Dec 2026): what their confirmed work costs, what is
  // paid and what is still owed (lib/venue/vendorJob.ts jobCost). They have no estimate of their own: their cost is what was agreed.
  vendors?: { count: number; cost: number; paid: number; owed: number };
}

export interface CostSheetRow {
  category: ExpenseCategory;
  label: string;
  estimate: number | null; // null: no estimate given
  actual: number; // expenses + bills (full total)
  paidOut: number; // expenses + what is paid on the bills
  stillOwed: number; // unpaid on the bills
  over: number; // actual above the estimate (0 when within it, or no estimate)
}

export interface CostSheet {
  rows: CostSheetRow[]; // in the fixed category order; only categories with an estimate or a cost
  vendors: { count: number; cost: number; paid: number; owed: number } | null; // null: no vendor jobs on this event
  totals: { estimate: number; actual: number; expected: number; paidOut: number; stillOwed: number };
  income: { agreed: number; received: number; stillToCome: number } | null;
  result: {
    soFar: number | null; // agreed − actual costs so far
    expected: number | null; // agreed − expected costs
    cash: number; // received − paid out
  };
}

export function buildCostSheet(input: CostSheetInput): CostSheet {
  const est = new Map<ExpenseCategory, number>();
  for (const e of input.estimates) est.set(e.category, e.amount);
  const actual = new Map<ExpenseCategory, { actual: number; paidOut: number; stillOwed: number }>();
  const add = (c: ExpenseCategory, a: number, paid: number) => {
    const x = actual.get(c) ?? { actual: 0, paidOut: 0, stillOwed: 0 };
    x.actual += a;
    x.paidOut += paid;
    x.stillOwed += a - paid;
    actual.set(c, x);
  };
  for (const e of input.expenses) add(e.category, e.amount, e.amount);
  for (const b of input.bills) add(b.category, b.amount, Math.min(b.paidAmount, b.amount));

  const rows: CostSheetRow[] = EXPENSE_CATEGORIES.filter((c) => est.has(c) || actual.has(c)).map((c) => {
    const a = actual.get(c) ?? { actual: 0, paidOut: 0, stillOwed: 0 };
    const estimate = est.has(c) ? (est.get(c) as number) : null;
    return { category: c, label: EXPENSE_CATEGORY_LABELS[c], estimate, ...a, over: estimate !== null ? Math.max(0, a.actual - estimate) : 0 };
  });

  const totals = rows.reduce(
    (t, r) => ({
      estimate: t.estimate + (r.estimate ?? 0),
      actual: t.actual + r.actual,
      expected: t.expected + Math.max(r.estimate ?? 0, r.actual),
      paidOut: t.paidOut + r.paidOut,
      stillOwed: t.stillOwed + r.stillOwed,
    }),
    { estimate: 0, actual: 0, expected: 0, paidOut: 0, stillOwed: 0 },
  );
  const vendors = input.vendors && (input.vendors.count > 0 || input.vendors.cost > 0) ? input.vendors : null;
  if (vendors) {
    totals.actual += vendors.cost;
    totals.expected += vendors.cost;
    totals.paidOut += vendors.paid;
    totals.stillOwed += vendors.owed;
  }

  const income = input.income ? { agreed: input.income.agreed, received: input.income.received, stillToCome: Math.max(0, input.income.agreed - input.income.received) } : null;
  return {
    rows,
    vendors,
    totals,
    income,
    result: {
      soFar: income ? income.agreed - totals.actual : null,
      expected: income ? income.agreed - totals.expected : null,
      cash: (income?.received ?? 0) - totals.paidOut,
    },
  };
}

// The estimate lines as typed on the screen: { category, amount } with amount blank = no estimate for that category.
export function validateEstimates(input: unknown): { ok: true; value: { category: ExpenseCategory; amount: number | null }[] } | { ok: false; errors: Partial<Record<ExpenseCategory, string>> } {
  const list = Array.isArray(input) ? input : [];
  const errors: Partial<Record<ExpenseCategory, string>> = {};
  const value: { category: ExpenseCategory; amount: number | null }[] = [];
  const seen = new Set<string>();
  for (const raw of list) {
    const line = (raw ?? {}) as { category?: unknown; amount?: unknown };
    const category = line.category as ExpenseCategory;
    if (!(EXPENSE_CATEGORIES as readonly unknown[]).includes(category) || seen.has(category)) continue;
    seen.add(category);
    const blank = line.amount === null || line.amount === undefined || (typeof line.amount === 'string' && line.amount.trim() === '');
    if (blank) {
      value.push({ category, amount: null });
      continue;
    }
    const amount = rupees(line.amount);
    if (amount === null) errors[category] = 'Whole rupees, please';
    else if (amount > EXPENSE_LIMITS.maxAmount) errors[category] = 'This looks too large — please check it';
    else value.push({ category, amount });
  }
  return Object.keys(errors).length > 0 ? { ok: false, errors } : { ok: true, value };
}

// The business's month in cash: received from its own customers against paid out (expenses + bill payments).
export function monthCash(input: { moneyIn: number; expenses: number; billPayments: number }): { moneyIn: number; moneyOut: number; result: number } {
  const moneyOut = input.expenses + input.billPayments;
  return { moneyIn: input.moneyIn, moneyOut, result: input.moneyIn - moneyOut };
}
