import { prisma } from '@/lib/prisma';
import type { Prisma } from '@/generated/prisma/client';
import { auditAs } from '@/lib/finance/audit';
import { ConflictError, NotFoundError } from '@/lib/errors';
import { ownBusinessId } from '@/lib/ownership/business';
import { effectiveScope } from '@/lib/ownership/scope';
import { EXPENSE_CATEGORY_LABELS, PAYMENT_METHOD_LABELS, istToday, monthRange, validateReason, type ExpenseCategory, type PaymentMethod } from '@/lib/venue/expense';
import {
  BILL_STATE_LABELS,
  billStanding,
  compareBills,
  toPaySummary,
  validateBill,
  validateBillPayment,
  type BillErrors,
  type BillPaymentErrors,
  type BillStanding,
  type ToPaySummary,
} from '@/lib/venue/bill';
import { venueExpenseService, type BookingOption } from '@/services/venueExpense.service';
import { venueVendorJobService, type OwedVendorJobs } from '@/services/venueVendorJob.service';

// Venue OS money-out, step 2 (13 Dec 2026): supplier bills — what the business owes — and the payments against them
// ("Money → To pay"). Always inside the business's scope (lib/ownership/venueEntry.ts); SupplierBill and BillPayment are owned
// records, so the database guard limits every query to that business. The money rules are also kept by the database
// (migration 20261213200000): a bill is cancelled, never deleted, and only while nothing is paid; a payment is reversed, never
// deleted or changed; no payment above what is still owed; the paid total is the database's own sum of the live payments.

export interface BillPaymentView {
  id: string;
  date: string;
  amount: number;
  method: PaymentMethod;
  methodLabel: string;
  reference: string | null;
  note: string | null;
  recordedBy: string | null;
  reversed: { at: string; by: string | null; reason: string } | null;
}

export interface BillView {
  id: string;
  supplier: { id: string; name: string; archived: boolean };
  billNumber: string | null;
  billDate: string;
  dueDate: string | null;
  amount: number;
  gstAmount: number | null;
  category: ExpenseCategory;
  categoryLabel: string;
  booking: { id: string; label: string } | null;
  note: string | null;
  paidAmount: number;
  standing: BillStanding & { label: string };
  recordedBy: string | null;
  cancelled: { at: string; by: string | null; reason: string } | null;
  payments: BillPaymentView[];
}

export interface ToPayScreen {
  items: BillView[];
  summary: ToPaySummary;
  vendorJobs: OwedVendorJobs; // Vivah OS vendors still owed — paid from the event's Vendors card
  suppliers: { id: string; name: string }[];
  bookings: BookingOption[];
  canEdit: boolean;
}

type Result<T, E> = T | { errors: E };

const day = (d: Date) => d.toISOString().slice(0, 10);
const asDate = (ymd: string) => new Date(`${ymd}T00:00:00Z`);
const istDay = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(d);
const shortDay = (ymd: string) => new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(asDate(ymd));

const BILL_SELECT = {
  id: true,
  billNumber: true,
  billDate: true,
  dueDate: true,
  amount: true,
  gstAmount: true,
  category: true,
  note: true,
  paidAmount: true,
  createdById: true,
  cancelledAt: true,
  cancelledById: true,
  cancelReason: true,
  supplier: { select: { id: true, name: true, archivedAt: true } },
  wedding: { select: { id: true, weddingNumber: true, primaryDate: true, sourceBooking: { select: { name: true } } } },
  payments: {
    select: { id: true, date: true, amount: true, method: true, reference: true, note: true, createdById: true, reversedAt: true, reversedById: true, reversalReason: true },
    orderBy: [{ date: 'asc' }, { createdAt: 'asc' }],
  },
} satisfies Prisma.SupplierBillSelect;

type BillRow = {
  id: string;
  billNumber: string | null;
  billDate: Date;
  dueDate: Date | null;
  amount: number;
  gstAmount: number | null;
  category: string;
  note: string | null;
  paidAmount: number;
  createdById: string | null;
  cancelledAt: Date | null;
  cancelledById: string | null;
  cancelReason: string | null;
  supplier: { id: string; name: string; archivedAt: Date | null };
  wedding: { id: string; weddingNumber: string; primaryDate: Date; sourceBooking: { name: string } | null } | null;
  payments: { id: string; date: Date; amount: number; method: string; reference: string | null; note: string | null; createdById: string | null; reversedAt: Date | null; reversedById: string | null; reversalReason: string | null }[];
};

// A rule the database refused (RAISE in a trigger, e.g. two payments at once that together pass the bill's total): its words,
// for a 409, instead of a 500.
const DB_RULE = /(cannot be (changed|paid|deleted)|is more than is still owed|has payments|belongs to another business|kept from the bill)/;
function asRule(err: unknown): never {
  const msg = err instanceof Error ? err.message : String(err);
  const m = msg.match(/ERROR: ([^\n`]+)/) ?? msg.match(/Message: `([^`]+)`/);
  if (DB_RULE.test(msg)) throw new ConflictError((m?.[1] ?? 'This change is not allowed').trim());
  throw err;
}

export interface VenueBillDeps {
  db: typeof prisma;
  now: () => Date;
  bookings: () => Promise<BookingOption[]>;
  vendorJobs?: () => Promise<OwedVendorJobs>; // Vivah OS vendors still owed (22 Dec 2026)
}

const defaultDeps = (): VenueBillDeps => ({ db: prisma, now: () => new Date(), bookings: () => venueExpenseService.bookings(), vendorJobs: () => venueVendorJobService.owedAcrossEvents() });

export function createVenueBillService(deps: VenueBillDeps = defaultDeps()) {
  const { db } = deps;
  const today = () => istToday(deps.now());
  const actor = (): string | null => {
    const s = effectiveScope();
    return s.kind === 'BUSINESS' ? (s.userId ?? null) : null;
  };
  const canEdit = (): boolean => {
    const s = effectiveScope();
    return s.kind === 'BUSINESS' && (s.role === 'OWNER' || (s.permissions ?? []).includes('edit_financials'));
  };

  async function names(ids: (string | null)[]): Promise<Map<string, string>> {
    const wanted = [...new Set(ids.filter((x): x is string => !!x))];
    if (wanted.length === 0) return new Map();
    const users = await db.user.findMany({ where: { id: { in: wanted }, businessMemberships: { some: { businessId: ownBusinessId() } } }, select: { id: true, name: true } });
    return new Map(users.map((u) => [u.id, u.name?.trim() || 'Team member']));
  }
  const whoOf = (rows: BillRow[]) => names(rows.flatMap((r) => [r.createdById, r.cancelledById, ...r.payments.flatMap((p) => [p.createdById, p.reversedById])]));

  function view(r: BillRow, who: Map<string, string>): BillView {
    const dueDate = r.dueDate ? day(r.dueDate) : null;
    const standing = billStanding({ amount: r.amount, paidAmount: r.paidAmount, cancelled: r.cancelledAt !== null, dueDate }, today());
    return {
      id: r.id,
      supplier: { id: r.supplier.id, name: r.supplier.name, archived: r.supplier.archivedAt !== null },
      billNumber: r.billNumber,
      billDate: day(r.billDate),
      dueDate,
      amount: r.amount,
      gstAmount: r.gstAmount,
      category: r.category as ExpenseCategory,
      categoryLabel: EXPENSE_CATEGORY_LABELS[r.category as ExpenseCategory] ?? r.category,
      booking: r.wedding ? { id: r.wedding.id, label: `${r.wedding.sourceBooking?.name ?? r.wedding.weddingNumber} · ${shortDay(istDay(r.wedding.primaryDate))}` } : null,
      note: r.note,
      paidAmount: r.paidAmount,
      standing: { ...standing, label: BILL_STATE_LABELS[standing.state] },
      recordedBy: r.createdById ? (who.get(r.createdById) ?? null) : null,
      cancelled: r.cancelledAt ? { at: r.cancelledAt.toISOString(), by: r.cancelledById ? (who.get(r.cancelledById) ?? null) : null, reason: r.cancelReason ?? '' } : null,
      payments: r.payments.map((p) => ({
        id: p.id,
        date: day(p.date),
        amount: p.amount,
        method: p.method as PaymentMethod,
        methodLabel: PAYMENT_METHOD_LABELS[p.method as PaymentMethod] ?? p.method,
        reference: p.reference,
        note: p.note,
        recordedBy: p.createdById ? (who.get(p.createdById) ?? null) : null,
        reversed: p.reversedAt ? { at: p.reversedAt.toISOString(), by: p.reversedById ? (who.get(p.reversedById) ?? null) : null, reason: p.reversalReason ?? '' } : null,
      })),
    };
  }

  async function one(id: string): Promise<BillView> {
    const r = (await db.supplierBill.findFirst({ where: { id }, select: BILL_SELECT })) as BillRow | null;
    if (!r) throw new NotFoundError('Bill', id);
    return view(r, await whoOf([r]));
  }

  // The supplier must be this business's own and — for a new bill, or a change of supplier — not archived; the booking its own.
  async function checkLinks(v: { supplierId: string; weddingId: string | null }, keepSupplierId: string | null): Promise<BillErrors> {
    const errors: BillErrors = {};
    const s = await db.supplier.findFirst({ where: { id: v.supplierId }, select: { archivedAt: true } });
    if (!s) errors.supplierId = 'This supplier was not found';
    else if (s.archivedAt && v.supplierId !== keepSupplierId) errors.supplierId = 'This supplier is archived — bring it back first';
    if (v.weddingId && !(await db.wedding.findFirst({ where: { id: v.weddingId }, select: { id: true } }))) errors.weddingId = 'This event was not found';
    return errors;
  }

  const vendorsOwed = (): Promise<OwedVendorJobs> => (deps.vendorJobs ? deps.vendorJobs() : Promise.resolve({ items: [], owed: 0, count: 0 }));
  const withVendors = (s: ToPaySummary, v: OwedVendorJobs): ToPaySummary => ({ ...s, owed: s.owed + v.owed, vendorOwed: v.owed, vendorCount: v.count });

  return {
    // "To pay": bills still owed, most urgent first — or every bill (show = 'all'), settled ones after. Filters are optional.
    async toPay(query: { show?: unknown; supplierId?: unknown; weddingId?: unknown }): Promise<ToPayScreen> {
      ownBusinessId();
      const all = query.show === 'all';
      const where = {
        ...(typeof query.supplierId === 'string' && query.supplierId ? { supplierId: query.supplierId } : {}),
        ...(typeof query.weddingId === 'string' && query.weddingId ? { weddingId: query.weddingId } : {}),
      };
      const [rows, owedRows, suppliers, bookings, vendorJobs] = await Promise.all([
        db.supplierBill.findMany({ where: all ? where : { ...where, cancelledAt: null }, select: BILL_SELECT, orderBy: { billDate: 'desc' }, take: 500 }),
        db.supplierBill.findMany({ where: { cancelledAt: null }, select: { amount: true, paidAmount: true, dueDate: true } }),
        db.supplier.findMany({ where: { archivedAt: null }, select: { id: true, name: true }, orderBy: { name: 'asc' } }),
        deps.bookings(),
        vendorsOwed(),
      ]);
      const who = await whoOf(rows as BillRow[]);
      const items = (rows as BillRow[])
        .map((r) => view(r, who))
        .filter((b) => all || b.standing.owed > 0)
        .sort(compareBills);
      const summary = withVendors(toPaySummary(owedRows.map((b) => billStanding({ amount: b.amount, paidAmount: b.paidAmount, cancelled: false, dueDate: b.dueDate ? day(b.dueDate) : null }, today()))), vendorJobs);
      // the event filter narrows the vendors too (a supplier filter is about bills only)
      const shownJobs = typeof query.weddingId === 'string' && query.weddingId ? { ...vendorJobs, items: vendorJobs.items.filter((j) => j.event.id === query.weddingId) } : vendorJobs;
      return { items, summary, vendorJobs: shownJobs, suppliers, bookings, canEdit: canEdit() };
    },

    // The figures for Today's cards: everything owed, overdue, and due in the next 7 days.
    async summary(): Promise<ToPaySummary> {
      ownBusinessId();
      const [rows, vendorJobs] = await Promise.all([db.supplierBill.findMany({ where: { cancelledAt: null }, select: { amount: true, paidAmount: true, dueDate: true } }), vendorsOwed()]);
      return withVendors(toPaySummary(rows.map((b) => billStanding({ amount: b.amount, paidAmount: b.paidAmount, cancelled: false, dueDate: b.dueDate ? day(b.dueDate) : null }, today()))), vendorJobs);
    },

    // Bill payments made in a month (YYYY-MM), reversed ones left out — for the month's "paid out" on Spent.
    async paidInMonth(month: string): Promise<{ total: number; count: number }> {
      ownBusinessId();
      const { from, to } = monthRange(month);
      const agg = await db.billPayment.aggregate({ where: { reversedAt: null, date: { gte: asDate(from), lte: asDate(to) } }, _sum: { amount: true }, _count: { _all: true } });
      return { total: agg._sum.amount ?? 0, count: agg._count._all };
    },

    // A supplier's bills — still owed first, most urgent on top — and what is still owed to them.
    async forSupplier(supplierId: string): Promise<{ bills: BillView[]; owed: number }> {
      ownBusinessId();
      const rows = (await db.supplierBill.findMany({ where: { supplierId }, select: BILL_SELECT, orderBy: { billDate: 'desc' }, take: 300 })) as BillRow[];
      const who = await whoOf(rows);
      const bills = rows.map((r) => view(r, who)).sort(compareBills); // still owed first, most urgent on top
      return { bills, owed: bills.reduce((s, b) => s + b.standing.owed, 0) };
    },

    get: one,

    async add(input: Record<string, unknown>): Promise<Result<BillView, BillErrors>> {
      const businessId = ownBusinessId();
      const checked = validateBill(input, today());
      if (!checked.ok) return { errors: checked.errors };
      const v = checked.value;
      const linkErrors = await checkLinks(v, null);
      if (Object.keys(linkErrors).length > 0) return { errors: linkErrors };
      const by = actor();
      const id = await db
        .$transaction(async (tx) => {
          await auditAs(tx, by, 'bill recorded');
          const made = await tx.supplierBill.create({
            data: {
              businessId,
              supplierId: v.supplierId,
              billNumber: v.billNumber,
              billDate: asDate(v.billDate),
              dueDate: v.dueDate ? asDate(v.dueDate) : null,
              amount: v.amount,
              gstAmount: v.gstAmount,
              category: v.category,
              weddingId: v.weddingId,
              note: v.note,
              createdById: by,
            },
            select: { id: true },
          });
          return made.id;
        })
        .catch(asRule);
      return one(id);
    },

    // Change a bill's details. Its total cannot go below what is already paid, and its supplier stays once anything is paid.
    async change(id: string, input: Record<string, unknown>): Promise<Result<BillView, BillErrors>> {
      ownBusinessId();
      const before = await db.supplierBill.findFirst({ where: { id }, select: { cancelledAt: true, paidAmount: true, supplierId: true } });
      if (!before) throw new NotFoundError('Bill', id);
      if (before.cancelledAt) throw new ConflictError('This bill was cancelled — it cannot be changed');
      const checked = validateBill(input, today());
      if (!checked.ok) return { errors: checked.errors };
      const v = checked.value;
      const errors: BillErrors = await checkLinks(v, before.supplierId);
      if (v.amount < before.paidAmount) errors.amount = `₹${before.paidAmount.toLocaleString('en-IN')} is already paid on this bill — the total cannot be less`;
      if (v.supplierId !== before.supplierId && before.paidAmount > 0) errors.supplierId = 'This bill has payments — its supplier cannot change';
      if (Object.keys(errors).length > 0) return { errors };
      await db
        .$transaction(async (tx) => {
          await auditAs(tx, actor(), 'bill changed');
          const changed = await tx.supplierBill.updateMany({
            where: { id, cancelledAt: null },
            data: { supplierId: v.supplierId, billNumber: v.billNumber, billDate: asDate(v.billDate), dueDate: v.dueDate ? asDate(v.dueDate) : null, amount: v.amount, gstAmount: v.gstAmount, category: v.category, weddingId: v.weddingId, note: v.note },
          });
          if (changed.count === 0) throw new ConflictError('This bill was cancelled — it cannot be changed');
        })
        .catch(asRule);
      return one(id);
    },

    // Only while nothing is paid on it (reverse the payments first). Kept, marked cancelled, with who and why.
    async cancel(id: string, reasonInput: unknown): Promise<Result<BillView, { reason: string }>> {
      ownBusinessId();
      const reason = validateReason(reasonInput);
      if (!reason.ok) return { errors: { reason: reason.error } };
      const by = actor();
      await db
        .$transaction(async (tx) => {
          await auditAs(tx, by, reason.value);
          const b = await tx.supplierBill.findFirst({ where: { id }, select: { cancelledAt: true, paidAmount: true } });
          if (!b) throw new NotFoundError('Bill', id);
          if (b.cancelledAt) throw new ConflictError('This bill is already cancelled');
          if (b.paidAmount > 0) throw new ConflictError('This bill has payments — reverse them before cancelling it');
          await tx.supplierBill.updateMany({ where: { id, cancelledAt: null }, data: { cancelledAt: deps.now(), cancelledById: by, cancelReason: reason.value } });
        })
        .catch(asRule);
      return one(id);
    },

    async pay(id: string, input: Record<string, unknown>): Promise<Result<BillView, BillPaymentErrors>> {
      const businessId = ownBusinessId();
      const b = await db.supplierBill.findFirst({ where: { id }, select: { cancelledAt: true, amount: true, paidAmount: true, billDate: true } });
      if (!b) throw new NotFoundError('Bill', id);
      if (b.cancelledAt) throw new ConflictError('This bill was cancelled — it cannot be paid');
      if (b.paidAmount >= b.amount) throw new ConflictError('This bill is already paid in full');
      const checked = validateBillPayment(input, { today: today(), billDate: day(b.billDate), owed: b.amount - b.paidAmount });
      if (!checked.ok) return { errors: checked.errors };
      const v = checked.value;
      const by = actor();
      await db
        .$transaction(async (tx) => {
          await auditAs(tx, by, 'bill payment recorded');
          await tx.billPayment.create({ data: { businessId, billId: id, date: asDate(v.date), amount: v.amount, method: v.method, reference: v.reference, note: v.note, createdById: by } });
        })
        .catch(asRule);
      return one(id);
    },

    // A wrong payment: kept, struck through, with who reversed it and why; the bill owes that amount again.
    async reversePayment(billId: string, paymentId: string, reasonInput: unknown): Promise<Result<BillView, { reason: string }>> {
      ownBusinessId();
      const reason = validateReason(reasonInput);
      if (!reason.ok) return { errors: { reason: reason.error } };
      const by = actor();
      await db
        .$transaction(async (tx) => {
          await auditAs(tx, by, reason.value);
          const changed = await tx.billPayment.updateMany({ where: { id: paymentId, billId, reversedAt: null }, data: { reversedAt: deps.now(), reversedById: by, reversalReason: reason.value } });
          if (changed.count === 0) {
            if (!(await tx.billPayment.findFirst({ where: { id: paymentId, billId }, select: { id: true } }))) throw new NotFoundError('Payment', paymentId);
            throw new ConflictError('This payment is already reversed');
          }
        })
        .catch(asRule);
      return one(billId);
    },
  };
}

export const venueBillService = createVenueBillService();
