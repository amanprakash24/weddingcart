import { prisma } from '@/lib/prisma';
import { auditAs } from '@/lib/finance/audit';
import { NotFoundError } from '@/lib/errors';
import { ownBusinessId } from '@/lib/ownership/business';
import { effectiveScope } from '@/lib/ownership/scope';
import { loadAgreementMoney } from '@/services/agreement.service';
import { venueCollectionsService } from '@/services/venueCollections.service';
import { venueVendorJobService } from '@/services/venueVendorJob.service';
import { EXPENSE_CATEGORIES, EXPENSE_CATEGORY_LABELS, isMonth, istToday, monthLabel, monthRange, type ExpenseCategory } from '@/lib/venue/expense';
import { buildCostSheet, monthCash, validateEstimates, type CostSheet } from '@/lib/venue/costSheet';

// Venue OS money-out, step 3 (13 Dec 2026): a booking's cost sheet — what it was agreed at and what has come in (the frozen
// agreement and the payments actually recorded: services/agreement.service.ts, the same figures as the booking's Money card),
// against what it is expected to cost (the estimate lines) and what it has cost so far (its live expenses and supplier bills) —
// and the business's month in cash. Always inside the business's scope (lib/ownership/venueEntry.ts): Wedding, Expense,
// SupplierBill and CostEstimateLine are owned records, so the database guard limits every read and write to that business.
// Estimates may be changed while the booking is open (not completed or cancelled); every change is written to finance_events.

export interface CostSheetScreen extends CostSheet {
  booking: { id: string; label: string; status: string };
  categories: { category: ExpenseCategory; label: string; estimate: number | null }[]; // every category, for the estimate form
  costCount: { expenses: number; bills: number };
  canEdit: boolean;
  editNote: string | null; // why estimates cannot be changed, when they cannot
}

export interface MonthCashScreen {
  month: string;
  monthLabel: string;
  moneyIn: number;
  moneyOut: number;
  result: number;
  expenses: number;
  billPayments: number;
}

export interface VenueCostSheetDeps {
  db: typeof prisma;
  agreement: typeof loadAgreementMoney;
  collections: () => ReturnType<typeof venueCollectionsService.rows>;
  vendorJobs: (weddingId: string) => Promise<{ count: number; cost: number; paid: number; owed: number }>;
  now: () => Date;
}

// The event's Vivah OS vendor jobs, as costs (venue → vendor jobs, 22 Dec 2026).
async function vendorJobTotals(weddingId: string) {
  const { jobs, totals } = await venueVendorJobService.list(weddingId);
  return { count: jobs.filter((j) => j.standing !== 'CANCELLED' && j.standing !== 'DECLINED').length, ...totals };
}

const defaultDeps = (): VenueCostSheetDeps => ({ db: prisma, agreement: loadAgreementMoney, collections: () => venueCollectionsService.rows(), vendorJobs: vendorJobTotals, now: () => new Date() });

const asDate = (ymd: string) => new Date(`${ymd}T00:00:00Z`);
const istDay = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(d);
const shortDay = (ymd: string) => new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${ymd}T00:00:00Z`));

export function createVenueCostSheetService(deps: VenueCostSheetDeps = defaultDeps()) {
  const { db } = deps;
  const scope = () => effectiveScope();
  const actor = (): string | null => {
    const s = scope();
    return s.kind === 'BUSINESS' ? (s.userId ?? null) : null;
  };
  const mayEdit = (): boolean => {
    const s = scope();
    return s.kind === 'BUSINESS' && (s.role === 'OWNER' || (s.permissions ?? []).includes('edit_financials'));
  };

  async function booking(id: string) {
    const w = await db.wedding.findFirst({
      where: { id },
      select: { id: true, status: true, primaryDate: true, sourceBooking: { select: { name: true, quotationId: true } } },
    });
    if (!w) throw new NotFoundError('Event', id);
    return w;
  }

  return {
    async get(weddingId: string): Promise<CostSheetScreen> {
      ownBusinessId();
      const w = await booking(weddingId);
      const quotationId = w.sourceBooking?.quotationId ?? null;
      const [estimates, expenses, bills, agreement, vendors] = await Promise.all([
        db.costEstimateLine.findMany({ where: { weddingId }, select: { category: true, amount: true } }),
        db.expense.findMany({ where: { weddingId, reversedAt: null }, select: { category: true, amount: true } }),
        db.supplierBill.findMany({ where: { weddingId, cancelledAt: null }, select: { category: true, amount: true, paidAmount: true } }),
        quotationId ? deps.agreement(quotationId, deps.now()) : null,
        deps.vendorJobs(weddingId),
      ]);
      // Income only from an agreement that exists — a quotation nobody has paid against is a preview, not money agreed.
      const income = agreement?.exists ? { agreed: agreement.agreementTotal, received: agreement.received } : null;
      const sheet = buildCostSheet({ income, estimates, expenses, bills, vendors });
      const open = w.status !== 'COMPLETED' && w.status !== 'CANCELLED';
      const est = new Map(estimates.map((e) => [e.category, e.amount]));
      const name = w.sourceBooking?.name?.trim() || 'Booking';
      return {
        ...sheet,
        booking: { id: w.id, label: `${name} · ${shortDay(istDay(w.primaryDate))}`, status: w.status },
        categories: EXPENSE_CATEGORIES.map((c) => ({ category: c, label: EXPENSE_CATEGORY_LABELS[c], estimate: est.get(c) ?? null })),
        costCount: { expenses: expenses.length, bills: bills.length },
        canEdit: mayEdit() && open,
        editNote: !mayEdit() ? null : open ? null : 'This event is closed — its estimates stay as they were.',
      };
    },

    // Save the estimate lines as typed: a blank amount clears that category's estimate.
    async saveEstimates(weddingId: string, lines: unknown): Promise<{ data: CostSheetScreen } | { errors: Partial<Record<ExpenseCategory, string>> }> {
      const businessId = ownBusinessId();
      const w = await booking(weddingId);
      if (w.status === 'COMPLETED' || w.status === 'CANCELLED') return { errors: { OTHER: 'This event is closed — its estimates cannot change.' } };
      const checked = validateEstimates(lines);
      if (!checked.ok) return { errors: checked.errors };
      const by = actor();
      await db.$transaction(async (tx) => {
        await auditAs(tx, by, 'cost estimate changed');
        for (const line of checked.value) {
          if (line.amount === null) {
            await tx.costEstimateLine.deleteMany({ where: { weddingId, category: line.category } });
          } else {
            await tx.costEstimateLine.upsert({
              where: { weddingId_category: { weddingId, category: line.category } },
              create: { businessId, weddingId, category: line.category, amount: line.amount, updatedById: by },
              update: { amount: line.amount, updatedById: by },
            });
          }
        }
      });
      return { data: await this.get(weddingId) };
    },

    // The month in cash: received from the business's own customers against expenses and bill payments.
    async month(query: string | null): Promise<MonthCashScreen> {
      ownBusinessId();
      const month = query && isMonth(query) ? query : istToday(deps.now()).slice(0, 7);
      const { from, to } = monthRange(month);
      const [collections, expenses, billPayments] = await Promise.all([
        deps.collections(),
        db.expense.aggregate({ where: { reversedAt: null, date: { gte: asDate(from), lte: asDate(to) } }, _sum: { amount: true } }),
        db.billPayment.aggregate({ where: { reversedAt: null, date: { gte: asDate(from), lte: asDate(to) } }, _sum: { amount: true } }),
      ]);
      const moneyIn = collections.reduce((sum, r) => sum + r.payments.filter((p) => istDay(new Date(p.paidAt)).slice(0, 7) === month).reduce((s, p) => s + p.amount, 0), 0);
      const cash = monthCash({ moneyIn, expenses: expenses._sum.amount ?? 0, billPayments: billPayments._sum.amount ?? 0 });
      return { month, monthLabel: monthLabel(month), ...cash, expenses: expenses._sum.amount ?? 0, billPayments: billPayments._sum.amount ?? 0 };
    },
  };
}

export const venueCostSheetService = createVenueCostSheetService();
