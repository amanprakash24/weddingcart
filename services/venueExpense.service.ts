import { prisma } from '@/lib/prisma';
import { auditAs } from '@/lib/finance/audit';
import { ConflictError, NotFoundError } from '@/lib/errors';
import { ownBusinessId } from '@/lib/ownership/business';
import { effectiveScope } from '@/lib/ownership/scope';
import {
  EXPENSE_CATEGORY_LABELS,
  PAYMENT_METHOD_LABELS,
  expenseTotals,
  isMonth,
  istToday,
  monthLabel,
  monthRange,
  validateExpense,
  validateExpenseChange,
  validateReason,
  validateSupplier,
  type ExpenseCategory,
  type ExpenseErrors,
  type ExpenseTotals,
  type PaymentMethod,
  type SupplierErrors,
} from '@/lib/venue/expense';

// Venue OS money-out, step 1 (13 Dec 2026): a business's OWN suppliers and the money it spends ("Money → Spent", "Suppliers").
//
// Always called inside the business's scope (lib/ownership/venueEntry.ts, with view_financials / edit_financials). Supplier and
// Expense are owned records, so the database guard limits every query here to that business: another business's row is simply
// "not found", and a supplier or booking of another business cannot be linked. ownBusinessId() refuses Shaadi Shopping's own
// scope — this is a venue's book, not the platform's.
//
// Money rules (also enforced by the database, migration 20261213100000): an expense is never deleted and its amount never
// changes; a wrong one is reversed with a reason and stays listed, struck through. Every write names who did it in finance_events.

export interface SupplierView {
  id: string;
  name: string;
  phone: string | null;
  supplies: string | null;
  gstin: string | null;
  notes: string | null;
  archived: boolean;
  spent: number; // paid to them: expenses + payments on their bills, reversed ones left out
  expenseCount: number;
  owed: number; // still owed on their live bills
  billCount: number;
}

export interface ExpenseView {
  id: string;
  date: string; // YYYY-MM-DD
  amount: number;
  category: ExpenseCategory;
  categoryLabel: string;
  supplier: { id: string; name: string } | null;
  paidTo: string | null; // the supplier's name, or what was typed
  method: PaymentMethod;
  methodLabel: string;
  reference: string | null;
  note: string | null;
  booking: { id: string; label: string } | null;
  recordedBy: string | null;
  recordedAt: string;
  reversed: { at: string; by: string | null; reason: string } | null;
}

export interface BookingOption {
  id: string;
  label: string; // "Neha & Raj · 24 Jan 2027"
  date: string;
}

export interface SpentScreen {
  month: string;
  monthLabel: string;
  items: ExpenseView[];
  totals: ExpenseTotals;
  billPayments: { total: number; count: number }; // paid on supplier bills this month (Money → To pay); not in `totals`
  paidOut: number; // the month's money out: expenses + bill payments
  suppliers: { id: string; name: string }[]; // offered for a new entry: not archived
  bookings: BookingOption[];
  canEdit: boolean;
}

type Result<T, E> = T | { errors: E };

// Per supplier, from their live bills: paid (the database's own sum of live payments), still owed, and how many.
function billTotals(bills: { supplierId: string; amount: number; paidAmount: number }[]): Map<string, { paid: number; owed: number; count: number }> {
  const m = new Map<string, { paid: number; owed: number; count: number }>();
  for (const b of bills) {
    const x = m.get(b.supplierId) ?? { paid: 0, owed: 0, count: 0 };
    x.paid += b.paidAmount;
    x.owed += Math.max(0, b.amount - b.paidAmount);
    x.count += 1;
    m.set(b.supplierId, x);
  }
  return m;
}

const day = (d: Date) => d.toISOString().slice(0, 10); // a @db.Date column: its UTC day is the day
const istDay = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(d); // a wedding's primaryDate
const asDate = (ymd: string) => new Date(`${ymd}T00:00:00Z`);
const shortDay = (ymd: string) => new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(asDate(ymd));

const EXPENSE_SELECT = {
  id: true,
  date: true,
  amount: true,
  category: true,
  paidTo: true,
  method: true,
  reference: true,
  note: true,
  createdById: true,
  createdAt: true,
  reversedAt: true,
  reversedById: true,
  reversalReason: true,
  supplier: { select: { id: true, name: true } },
  wedding: { select: { id: true, weddingNumber: true, primaryDate: true, sourceBooking: { select: { name: true } } } },
} as const;

type ExpenseRow = {
  id: string;
  date: Date;
  amount: number;
  category: string;
  paidTo: string | null;
  method: string;
  reference: string | null;
  note: string | null;
  createdById: string | null;
  createdAt: Date;
  reversedAt: Date | null;
  reversedById: string | null;
  reversalReason: string | null;
  supplier: { id: string; name: string } | null;
  wedding: { id: string; weddingNumber: string; primaryDate: Date; sourceBooking: { name: string } | null } | null;
};

const bookingLabel = (w: { weddingNumber: string; primaryDate: Date; sourceBooking: { name: string } | null }) =>
  `${w.sourceBooking?.name ?? w.weddingNumber} · ${shortDay(istDay(w.primaryDate))}`;

export interface VenueExpenseDeps {
  db: typeof prisma;
  now: () => Date;
}

const defaultDeps = (): VenueExpenseDeps => ({ db: prisma, now: () => new Date() });

export function createVenueExpenseService(deps: VenueExpenseDeps = defaultDeps()) {
  const { db } = deps;
  const actor = (): string | null => {
    const s = effectiveScope();
    return s.kind === 'BUSINESS' ? (s.userId ?? null) : null;
  };
  const canEdit = (): boolean => {
    const s = effectiveScope();
    if (s.kind !== 'BUSINESS') return false;
    return s.role === 'OWNER' || (s.permissions ?? []).includes('edit_financials');
  };

  // Names of the people who recorded or reversed, from the business's members (a removed member keeps their name here).
  async function names(ids: (string | null)[]): Promise<Map<string, string>> {
    const wanted = [...new Set(ids.filter((x): x is string => !!x))];
    if (wanted.length === 0) return new Map();
    const users = await db.user.findMany({ where: { id: { in: wanted }, businessMemberships: { some: { businessId: ownBusinessId() } } }, select: { id: true, name: true } });
    return new Map(users.map((u) => [u.id, u.name?.trim() || 'Team member']));
  }

  function view(r: ExpenseRow, who: Map<string, string>): ExpenseView {
    return {
      id: r.id,
      date: day(r.date),
      amount: r.amount,
      category: r.category as ExpenseCategory,
      categoryLabel: EXPENSE_CATEGORY_LABELS[r.category as ExpenseCategory] ?? r.category,
      supplier: r.supplier,
      paidTo: r.supplier?.name ?? r.paidTo,
      method: r.method as PaymentMethod,
      methodLabel: PAYMENT_METHOD_LABELS[r.method as PaymentMethod] ?? r.method,
      reference: r.reference,
      note: r.note,
      booking: r.wedding ? { id: r.wedding.id, label: bookingLabel(r.wedding) } : null,
      recordedBy: r.createdById ? (who.get(r.createdById) ?? null) : null,
      recordedAt: r.createdAt.toISOString(),
      reversed: r.reversedAt ? { at: r.reversedAt.toISOString(), by: r.reversedById ? (who.get(r.reversedById) ?? null) : null, reason: r.reversalReason ?? '' } : null,
    };
  }

  async function bookings(): Promise<BookingOption[]> {
    ownBusinessId();
    const rows = await db.wedding.findMany({
      where: { status: { not: 'CANCELLED' } },
      select: { id: true, weddingNumber: true, primaryDate: true, sourceBooking: { select: { name: true } } },
      orderBy: { primaryDate: 'desc' },
      take: 300,
    });
    return rows.map((w) => ({ id: w.id, label: bookingLabel(w), date: istDay(w.primaryDate) }));
  }

  // The links an entry makes must be this business's own, and a supplier must not be archived for a NEW link.
  async function checkLinks(
    input: { supplierId: string | null; weddingId: string | null },
    keep: { supplierId: string | null; weddingId: string | null } | null,
  ): Promise<ExpenseErrors> {
    const errors: ExpenseErrors = {};
    if (input.supplierId) {
      const s = await db.supplier.findFirst({ where: { id: input.supplierId }, select: { archivedAt: true } });
      if (!s) errors.supplierId = 'This supplier was not found';
      else if (s.archivedAt && input.supplierId !== keep?.supplierId) errors.supplierId = 'This supplier is archived — bring it back first';
    }
    if (input.weddingId) {
      const w = await db.wedding.findFirst({ where: { id: input.weddingId }, select: { id: true } });
      if (!w) errors.weddingId = 'This booking was not found';
    }
    return errors;
  }

  async function loadExpense(id: string): Promise<ExpenseRow> {
    const row = await db.expense.findFirst({ where: { id }, select: EXPENSE_SELECT });
    if (!row) throw new NotFoundError('Expense', id);
    return row as ExpenseRow;
  }

  async function oneView(id: string): Promise<ExpenseView> {
    const row = await loadExpense(id);
    return view(row, await names([row.createdById, row.reversedById]));
  }

  return {
    // ---- Spent -----------------------------------------------------------------------------------------------------------

    // One month of spending, newest first, with the month's totals (reversed ones listed but not counted). Filters are optional.
    async spent(query: { month?: unknown; category?: unknown; supplierId?: unknown; weddingId?: unknown }): Promise<SpentScreen> {
      ownBusinessId();
      const month = isMonth(query.month) ? query.month : istToday(deps.now()).slice(0, 7);
      const { from, to } = monthRange(month);
      const where = {
        date: { gte: asDate(from), lte: asDate(to) },
        ...(typeof query.category === 'string' && query.category in EXPENSE_CATEGORY_LABELS ? { category: query.category as ExpenseCategory } : {}),
        ...(typeof query.supplierId === 'string' && query.supplierId ? { supplierId: query.supplierId } : {}),
        ...(typeof query.weddingId === 'string' && query.weddingId ? { weddingId: query.weddingId } : {}),
      };
      const [rows, suppliers, options, billAgg] = await Promise.all([
        db.expense.findMany({ where, select: EXPENSE_SELECT, orderBy: [{ date: 'desc' }, { createdAt: 'desc' }], take: 1000 }),
        db.supplier.findMany({ where: { archivedAt: null }, select: { id: true, name: true }, orderBy: { name: 'asc' } }),
        bookings(),
        db.billPayment.aggregate({ where: { reversedAt: null, date: { gte: asDate(from), lte: asDate(to) } }, _sum: { amount: true }, _count: { _all: true } }),
      ]);
      const who = await names(rows.flatMap((r) => [r.createdById, r.reversedById]));
      const items = (rows as ExpenseRow[]).map((r) => view(r, who));
      const totals = expenseTotals(items.map((i) => ({ amount: i.amount, category: i.category, reversed: i.reversed !== null })));
      const billPayments = { total: billAgg._sum.amount ?? 0, count: billAgg._count._all };
      return {
        month,
        monthLabel: monthLabel(month),
        items,
        totals,
        billPayments,
        paidOut: totals.total + billPayments.total,
        suppliers,
        bookings: options,
        canEdit: canEdit(),
      };
    },

    async record(input: Record<string, unknown>): Promise<Result<ExpenseView, ExpenseErrors>> {
      const businessId = ownBusinessId();
      const checked = validateExpense(input, istToday(deps.now()));
      if (!checked.ok) return { errors: checked.errors };
      const v = checked.value;
      const linkErrors = await checkLinks(v, null);
      if (Object.keys(linkErrors).length > 0) return { errors: linkErrors };
      const by = actor();
      const id = await db.$transaction(async (tx) => {
        await auditAs(tx, by, 'expense recorded');
        const made = await tx.expense.create({
          data: { businessId, date: asDate(v.date), amount: v.amount, category: v.category, supplierId: v.supplierId, paidTo: v.paidTo, method: v.method, reference: v.reference, note: v.note, weddingId: v.weddingId, createdById: by },
          select: { id: true },
        });
        return made.id;
      });
      return oneView(id);
    },

    // Change what an expense says — never its amount (reverse it and record the right one).
    async change(id: string, input: Record<string, unknown>): Promise<Result<ExpenseView, ExpenseErrors>> {
      ownBusinessId();
      const before = await db.expense.findFirst({ where: { id }, select: { reversedAt: true, supplierId: true, weddingId: true } });
      if (!before) throw new NotFoundError('Expense', id);
      if (before.reversedAt) throw new ConflictError('This expense was reversed — it cannot be changed');
      const checked = validateExpenseChange(input, istToday(deps.now()));
      if (!checked.ok) return { errors: checked.errors };
      const v = checked.value;
      const linkErrors = await checkLinks(v, before);
      if (Object.keys(linkErrors).length > 0) return { errors: linkErrors };
      await db.$transaction(async (tx) => {
        await auditAs(tx, actor(), 'expense changed');
        const changed = await tx.expense.updateMany({
          where: { id, reversedAt: null },
          data: { date: asDate(v.date), category: v.category, supplierId: v.supplierId, paidTo: v.paidTo, method: v.method, reference: v.reference, note: v.note, weddingId: v.weddingId },
        });
        if (changed.count === 0) throw new ConflictError('This expense was reversed — it cannot be changed');
      });
      return oneView(id);
    },

    // A wrong entry: kept, struck through, with who reversed it and why. Not counted in any total from then on.
    async reverse(id: string, reasonInput: unknown): Promise<Result<ExpenseView, { reason: string }>> {
      ownBusinessId();
      const reason = validateReason(reasonInput);
      if (!reason.ok) return { errors: { reason: reason.error } };
      const by = actor();
      await db.$transaction(async (tx) => {
        await auditAs(tx, by, reason.value);
        const changed = await tx.expense.updateMany({ where: { id, reversedAt: null }, data: { reversedAt: deps.now(), reversedById: by, reversalReason: reason.value } });
        if (changed.count === 0) {
          const exists = await tx.expense.findFirst({ where: { id }, select: { id: true } });
          if (!exists) throw new NotFoundError('Expense', id);
          throw new ConflictError('This expense is already reversed');
        }
      });
      return oneView(id);
    },

    // ---- Suppliers -------------------------------------------------------------------------------------------------------

    async suppliers(): Promise<{ items: SupplierView[]; canEdit: boolean }> {
      ownBusinessId();
      const [rows, sums, bills] = await Promise.all([
        db.supplier.findMany({ select: { id: true, name: true, phone: true, supplies: true, gstin: true, notes: true, archivedAt: true }, orderBy: [{ archivedAt: { sort: 'asc', nulls: 'first' } }, { name: 'asc' }] }),
        db.expense.groupBy({ by: ['supplierId'], where: { supplierId: { not: null }, reversedAt: null }, _sum: { amount: true }, _count: { _all: true } }),
        db.supplierBill.findMany({ where: { cancelledAt: null }, select: { supplierId: true, amount: true, paidAmount: true } }),
      ]);
      const bySupplier = new Map(sums.map((s) => [s.supplierId, { spent: s._sum.amount ?? 0, count: s._count._all }]));
      const billsOf = billTotals(bills);
      return {
        items: rows.map((r) => ({
          id: r.id,
          name: r.name,
          phone: r.phone,
          supplies: r.supplies,
          gstin: r.gstin,
          notes: r.notes,
          archived: r.archivedAt !== null,
          spent: (bySupplier.get(r.id)?.spent ?? 0) + (billsOf.get(r.id)?.paid ?? 0),
          expenseCount: bySupplier.get(r.id)?.count ?? 0,
          owed: billsOf.get(r.id)?.owed ?? 0,
          billCount: billsOf.get(r.id)?.count ?? 0,
        })),
        canEdit: canEdit(),
      };
    },

    // One supplier with everything spent with them, newest first.
    async supplier(id: string): Promise<{ supplier: SupplierView; expenses: ExpenseView[]; canEdit: boolean }> {
      ownBusinessId();
      const r = await db.supplier.findFirst({ where: { id }, select: { id: true, name: true, phone: true, supplies: true, gstin: true, notes: true, archivedAt: true } });
      if (!r) throw new NotFoundError('Supplier', id);
      const rows = (await db.expense.findMany({ where: { supplierId: id }, select: EXPENSE_SELECT, orderBy: [{ date: 'desc' }, { createdAt: 'desc' }], take: 500 })) as ExpenseRow[];
      const who = await names(rows.flatMap((x) => [x.createdById, x.reversedById]));
      const expenses = rows.map((x) => view(x, who));
      const live = expenses.filter((e) => !e.reversed);
      const bills = billTotals(await db.supplierBill.findMany({ where: { supplierId: id, cancelledAt: null }, select: { supplierId: true, amount: true, paidAmount: true } })).get(id);
      const billCount = await db.supplierBill.count({ where: { supplierId: id } });
      return {
        supplier: {
          id: r.id,
          name: r.name,
          phone: r.phone,
          supplies: r.supplies,
          gstin: r.gstin,
          notes: r.notes,
          archived: r.archivedAt !== null,
          spent: live.reduce((s, e) => s + e.amount, 0) + (bills?.paid ?? 0),
          expenseCount: live.length,
          owed: bills?.owed ?? 0,
          billCount,
        },
        expenses,
        canEdit: canEdit(),
      };
    },

    async addSupplier(input: Record<string, unknown>): Promise<Result<{ id: string }, SupplierErrors>> {
      const businessId = ownBusinessId();
      const checked = validateSupplier(input);
      if (!checked.ok) return { errors: checked.errors };
      if (await db.supplier.findFirst({ where: { name: { equals: checked.value.name, mode: 'insensitive' } }, select: { id: true } })) {
        return { errors: { name: 'You already have a supplier with this name' } };
      }
      const by = actor();
      const id = await db.$transaction(async (tx) => {
        await auditAs(tx, by, 'supplier added');
        return (await tx.supplier.create({ data: { ...checked.value, businessId, createdById: by }, select: { id: true } })).id;
      });
      return { id };
    },

    async changeSupplier(id: string, input: Record<string, unknown>): Promise<Result<{ id: string }, SupplierErrors>> {
      ownBusinessId();
      const checked = validateSupplier(input);
      if (!checked.ok) return { errors: checked.errors };
      if (await db.supplier.findFirst({ where: { id: { not: id }, name: { equals: checked.value.name, mode: 'insensitive' } }, select: { id: true } })) {
        return { errors: { name: 'You already have a supplier with this name' } };
      }
      await db.$transaction(async (tx) => {
        await auditAs(tx, actor(), 'supplier changed');
        const changed = await tx.supplier.updateMany({ where: { id }, data: checked.value });
        if (changed.count === 0) throw new NotFoundError('Supplier', id);
      });
      return { id };
    },

    // Archive (no longer offered for new entries; its history stays) or bring back.
    async setArchived(id: string, archived: boolean): Promise<{ id: string }> {
      ownBusinessId();
      const by = actor();
      await db.$transaction(async (tx) => {
        await auditAs(tx, by, archived ? 'supplier archived' : 'supplier brought back');
        const changed = await tx.supplier.updateMany({ where: { id }, data: archived ? { archivedAt: deps.now(), archivedById: by } : { archivedAt: null, archivedById: null } });
        if (changed.count === 0) throw new NotFoundError('Supplier', id);
      });
      return { id };
    },

    // Only a supplier nothing was ever recorded against; one with history is archived instead.
    async removeSupplier(id: string): Promise<void> {
      ownBusinessId();
      await db.$transaction(async (tx) => {
        await auditAs(tx, actor(), 'supplier removed');
        if ((await tx.expense.count({ where: { supplierId: id } })) > 0 || (await tx.supplierBill.count({ where: { supplierId: id } })) > 0) {
          throw new ConflictError('This supplier has payments or bills on record — archive it instead');
        }
        const removed = await tx.supplier.deleteMany({ where: { id } });
        if (removed.count === 0) throw new NotFoundError('Supplier', id);
      });
    },

    bookings,
  };
}

export const venueExpenseService = createVenueExpenseService();
