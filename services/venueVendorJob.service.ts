import { prisma } from '@/lib/prisma';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { ownBusinessId } from '@/lib/ownership/business';
import { effectiveScope } from '@/lib/ownership/scope';
import { can } from '@/lib/auth/permissions';
import { checkCancelReason, checkVendorJob, jobCost, jobStanding, JOB_STANDING_WORDS, type JobStanding, type VendorJobErrors, type VendorJobInput } from '@/lib/venue/vendorJob';
import { weddingWorkspaceService } from '@/services/weddingWorkspace.service';
import { vendorPaymentService } from '@/services/vendorPayment.service';
import { vendorWorkOrderService } from '@/services/vendorWorkOrder.service';
import { adjustmentLabel, SIMPLE_ADJUSTMENT_KINDS } from '@/lib/vendor/workOrder';
import type { PaymentInput } from '@/lib/vendor/vendorMoney';
import { FUNCTION_TYPE_LABELS, type FunctionType } from '@/lib/wedding/functions';

// Venue → vendor jobs, step 1 (22 Dec 2026, plan doc "Venue to vendor payments"): a venue books a Vivah OS vendor for one of its own
// events. A job is the same record Shaadi Shopping uses (VendorBooking → VendorWorkOrder → VendorPayment), made under the venue's own
// event, so the database guard keeps it inside the venue: other venues and Shaadi Shopping never see it, and the vendor sees only
// their side (lib/vendor/vendorWorkEntry.ts). Always run inside the business's scope (lib/ownership/venueEntry.ts).
//
// The vendor confirms (or says they can't) in their own app; confirming issues the work order under the venue's number prefix.
// Pricing is FIXED: the one amount the venue typed. What the venue charges its customer for it is optional and stays private.

export interface VendorJobView {
  id: string;
  vendor: { id: string; name: string; category: string };
  service: string;
  description: string | null;
  function: { id: string; name: string } | null; // null: for the whole event
  standing: JobStanding;
  standingLabel: string;
  declineReason: string | null;
  pay: number | null; // what the venue pays now in all: the agreed amount ± Deductions / Extras, plus the vendor's GST
  taxable: number | null; // before GST
  gst: number;
  gstRate: number | null;
  charge: number | null; // what the venue charges its customer for it (private); null = not given
  paid: number;
  owed: number;
  workOrder: { number: string; cancelled: boolean } | null;
  invoice: { id: string; number: string; cancelled: boolean } | null; // the vendor's own invoice, made when they accepted
  invoiceWaiting: boolean; // confirmed, but the vendor has not set their GST rate yet
  payments: { id: string; amount: number; paidOn: string; method: string; reference: string | null; voided: boolean; voidReason: string | null }[];
  changes: { id: string; label: string; amount: number; note: string; on: string }[]; // Deductions / Extras
  verified: boolean; // the venue checked the work (the final payment waits for it)
  canCancel: boolean;
  canPay: boolean; // something is left to pay
  canAdjust: boolean; // a Deduction or an Extra (the work order is issued)
  canCheck: boolean; // "Work checked" — confirmed, not yet checked
}

// Money → To pay (22 Dec 2026): every Vivah OS vendor job of the business's events that still has money owed — the same figures as
// the event's own Vendors card (list), never a second calculation.
export interface OwedVendorJob {
  jobId: string;
  event: { id: string; name: string; number: string; date: string };
  vendor: string;
  service: string;
  function: string | null;
  pay: number;
  paid: number;
  owed: number;
  verified: boolean; // Work checked — the final payment is free to go
  invoice: { id: string; number: string } | null;
}

export interface OwedVendorJobs {
  items: OwedVendorJob[];
  owed: number;
  count: number;
}

export interface VendorJobsScreen {
  jobs: VendorJobView[];
  totals: { cost: number; paid: number; owed: number };
  canEdit: boolean; // add / cancel: the owner or edit_financials, while the event is open
  functions: { id: string; name: string }[]; // for the form
}

export interface VivahVendorOption {
  id: string;
  name: string;
  category: string;
  city: string;
}

const fnName = (e: { type: string; label: string | null }) => e.label?.trim() || FUNCTION_TYPE_LABELS[e.type as FunctionType] || e.type;

function mayEdit(): boolean {
  return can(effectiveScope(), 'edit_financials');
}

function actor(): string | null {
  const s = effectiveScope();
  return s.kind === 'BUSINESS' ? (s.userId ?? null) : null;
}

async function openWedding(weddingId: string) {
  const w = await prisma.wedding.findFirst({ where: { id: weddingId }, select: { id: true, status: true, events: { orderBy: { date: 'asc' }, select: { id: true, type: true, label: true } } } });
  if (!w) throw new NotFoundError('Event', weddingId);
  return w;
}

// A job of this (open) event, for a change that needs edit_financials.
async function openJob(weddingId: string, vendorBookingId: string) {
  ownBusinessId();
  if (!mayEdit()) throw new ValidationError('You can see this event’s money but not change it');
  const w = await openWedding(weddingId);
  if (w.status === 'CANCELLED') throw new ConflictError('This event is cancelled');
  const job = await prisma.vendorBooking.findFirst({ where: { id: vendorBookingId, weddingId, provider: 'VENDOR' }, select: { id: true, status: true } });
  if (!job) throw new NotFoundError('VendorBooking', vendorBookingId);
  return job;
}

export const venueVendorJobService = {
  // Owed across all the business's events (not cancelled), the event's date first. Inside the business's scope: the guard finds
  // only its own events. Needs view_financials, like every money screen.
  async owedAcrossEvents(): Promise<OwedVendorJobs> {
    ownBusinessId();
    if (!can(effectiveScope(), 'view_financials')) return { items: [], owed: 0, count: 0 };
    const events = await prisma.wedding.findMany({
      where: { status: { not: 'CANCELLED' }, services: { some: { provider: 'VENDOR', status: { in: ['CONFIRMED', 'COMPLETED'] } } } },
      select: { id: true, weddingNumber: true, primaryDate: true, sourceBooking: { select: { name: true } } },
      orderBy: { primaryDate: 'asc' },
      take: 200,
    });
    const items: OwedVendorJob[] = [];
    for (const e of events) {
      const { jobs } = await this.list(e.id);
      for (const j of jobs) {
        if (j.owed <= 0 || j.standing === 'CANCELLED' || j.standing === 'DECLINED') continue;
        items.push({
          jobId: j.id,
          event: { id: e.id, name: e.sourceBooking?.name ?? 'Customer', number: e.weddingNumber, date: new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(e.primaryDate) },
          vendor: j.vendor.name,
          service: j.service,
          function: j.function?.name ?? null,
          pay: j.pay ?? 0,
          paid: j.paid,
          owed: j.owed,
          verified: j.verified,
          invoice: j.invoice && !j.invoice.cancelled ? { id: j.invoice.id, number: j.invoice.number } : null,
        });
      }
    }
    return { items, owed: items.reduce((t, i) => t + i.owed, 0), count: items.length };
  },

  async list(weddingId: string): Promise<VendorJobsScreen> {
    ownBusinessId();
    const w = await openWedding(weddingId);
    const [rows, money] = await Promise.all([
      prisma.vendorBooking.findMany({
        where: { weddingId, provider: 'VENDOR' },
        orderBy: { createdAt: 'asc' },
        select: {
          id: true, status: true, vendorDoneAt: true, declineReason: true, agreedPrice: true, vendorPrice: true, serviceCategory: true, description: true,
          vendor: { select: { id: true, name: true, category: { select: { name: true } } } },
          weddingEvent: { select: { id: true, type: true, label: true } },
          workOrder: { select: { number: true, status: true } },
          vendorInvoice: { select: { id: true, number: true, status: true } },
        },
      }),
      vendorPaymentService.forWedding(weddingId, { seesCommission: false }),
    ]);
    const byId = new Map(money.vendors.flatMap((g) => g.works).map((x) => [x.id, x] as const));
    const open = w.status !== 'COMPLETED' && w.status !== 'CANCELLED';
    const edit = mayEdit() && open;
    const mayPay = mayEdit() && w.status !== 'CANCELLED'; // paying and checking go on after the event is completed
    const jobs: VendorJobView[] = rows.flatMap((r) => {
      if (!r.vendor) return [];
      const m = byId.get(r.id);
      const payable = m?.money.payable ?? r.vendorPrice ?? null;
      const paid = m?.money.paid ?? 0;
      const c = jobCost({ status: r.status, payable, paid });
      const standing = jobStanding(r.status, r.vendorDoneAt !== null);
      const confirmed = r.status === 'CONFIRMED' || r.status === 'COMPLETED';
      const woIssued = r.workOrder?.status === 'ISSUED';
      return [{
        id: r.id,
        vendor: { id: r.vendor.id, name: r.vendor.name, category: r.vendor.category?.name ?? '' },
        service: r.serviceCategory || r.vendor.category?.name || 'Service',
        description: r.description,
        function: r.weddingEvent ? { id: r.weddingEvent.id, name: fnName(r.weddingEvent) } : null,
        standing,
        standingLabel: JOB_STANDING_WORDS[standing],
        declineReason: r.status === 'DECLINED' ? r.declineReason : null,
        pay: payable,
        taxable: m?.money.taxable ?? r.vendorPrice ?? null,
        gst: m?.money.gst ?? 0,
        gstRate: m?.money.gstRate ?? null,
        charge: r.vendorPrice !== null && r.agreedPrice !== r.vendorPrice ? r.agreedPrice : null,
        paid,
        owed: c.owed,
        workOrder: r.workOrder ? { number: r.workOrder.number, cancelled: r.workOrder.status === 'CANCELLED' } : null,
        invoice: r.vendorInvoice ? { id: r.vendorInvoice.id, number: r.vendorInvoice.number, cancelled: r.vendorInvoice.status === 'CANCELLED' } : null,
        invoiceWaiting: confirmed && woIssued && !r.vendorInvoice,
        payments: (m?.payments ?? []).filter((p) => !p.legacyPayout).map((p) => ({ id: p.id, amount: p.amount, paidOn: p.paidOn, method: p.methodLabel, reference: p.reference, voided: p.voided, voidReason: p.voidReason })),
        changes: (m?.adjustments ?? []).map((a) => ({ id: a.id, label: adjustmentLabel(a.kind), amount: a.payableDelta, note: a.reason, on: a.createdAt.slice(0, 10) })),
        verified: r.status === 'COMPLETED',
        canCancel: edit && (r.status === 'PENDING_VENDOR_CONFIRMATION' || r.status === 'CONFIRMED' || r.status === 'DECLINED'),
        canPay: mayPay && confirmed && c.owed > 0,
        canAdjust: mayPay && confirmed && woIssued,
        canCheck: mayPay && r.status === 'CONFIRMED',
      }];
    });
    const totals = rows.reduce(
      (t, r) => {
        const m = byId.get(r.id);
        const c = jobCost({ status: r.status, payable: m?.money.payable ?? r.vendorPrice ?? null, paid: m?.money.paid ?? 0 });
        return { cost: t.cost + c.cost, paid: t.paid + c.paid, owed: t.owed + c.owed };
      },
      { cost: 0, paid: 0, owed: 0 },
    );
    return { jobs, totals, canEdit: edit, functions: w.events.map((e) => ({ id: e.id, name: fnName(e) })) };
  },

  // Vendors with a Vivah OS login (decision 1) — the business behind the listing — found by name. Never the venue's own listing, and
  // never an archived one. Outside vendors are added as suppliers instead (Money → Suppliers).
  async searchVendors(q: unknown): Promise<VivahVendorOption[]> {
    const businessId = ownBusinessId();
    const term = typeof q === 'string' ? q.trim() : '';
    if (term.length < 2) return [];
    const own = await prisma.business.findUnique({ where: { id: businessId }, select: { vendorId: true } });
    const vendors = await prisma.vendor.findMany({
      where: { name: { contains: term, mode: 'insensitive' }, status: { not: 'ARCHIVED' }, business: { isNot: null }, ...(own?.vendorId ? { id: { not: own.vendorId } } : {}) },
      select: { id: true, name: true, city: true, category: { select: { name: true } } },
      orderBy: { name: 'asc' },
      take: 10,
    });
    return vendors.map((v) => ({ id: v.id, name: v.name, city: v.city, category: v.category.name }));
  },

  async add(weddingId: string, input: VendorJobInput): Promise<{ data: VendorJobsScreen } | { errors: VendorJobErrors }> {
    const businessId = ownBusinessId();
    const checked = checkVendorJob(input);
    if (!checked.ok) return { errors: checked.errors };
    const v = checked.value;
    const w = await openWedding(weddingId);
    if (w.status === 'COMPLETED' || w.status === 'CANCELLED') throw new ConflictError('This event is closed — no new vendors can be added');
    if (v.weddingEventId && !w.events.some((e) => e.id === v.weddingEventId)) return { errors: { service: 'That function is not part of this event — reload and try again' } };
    const own = await prisma.business.findUnique({ where: { id: businessId }, select: { vendorId: true } });
    const vendor = await prisma.vendor.findFirst({ where: { id: v.vendorId }, select: { id: true, status: true, business: { select: { id: true } } } });
    if (!vendor || vendor.status === 'ARCHIVED') return { errors: { vendorId: 'This vendor was not found' } };
    if (!vendor.business) return { errors: { vendorId: 'This vendor is not on Vivah OS yet — add them as a supplier instead' } };
    if (vendor.id === own?.vendorId) return { errors: { vendorId: 'That is your own business' } };
    await weddingWorkspaceService.addVendorBooking(
      weddingId,
      { weddingEventId: v.weddingEventId, vendorId: v.vendorId, agreedPrice: v.charge ?? v.pay, venueJob: { serviceCategory: v.service, description: v.description, vendorPrice: v.pay } },
      actor(),
    );
    return { data: await this.list(weddingId) };
  },

  // Cancel a job (with a reason, kept): its work order, if issued, is cancelled with it. Payments already recorded stay on record.
  // ---- Paying the vendor (step 2) — in parts, against their invoice. The same rules as Shaadi Shopping's: never more than is left,
  // and the final payment waits for "Work checked" (or a written reason to pay now).
  async pay(weddingId: string, vendorBookingId: string, input: PaymentInput): Promise<VendorJobsScreen> {
    await openJob(weddingId, vendorBookingId);
    await vendorPaymentService.record(weddingId, vendorBookingId, input, actor());
    return this.list(weddingId);
  },

  // A wrong payment entry is reversed with a reason — never deleted; it stays struck through.
  async reversePayment(weddingId: string, paymentId: string, reason: unknown): Promise<VendorJobsScreen> {
    ownBusinessId();
    if (!mayEdit()) throw new ValidationError('You can see this event’s money but not change it');
    await openWedding(weddingId);
    await vendorPaymentService.voidPayment(weddingId, paymentId, reason, actor());
    return this.list(weddingId);
  },

  // A Deduction or an Extra after booking: a written change with a compulsory note, never an edit to the agreed amount. The vendor
  // sees it and its note on their invoice; it can never take them below what was already paid.
  async adjust(weddingId: string, vendorBookingId: string, input: { kind: unknown; amount: unknown; reason: unknown }): Promise<VendorJobsScreen> {
    await openJob(weddingId, vendorBookingId);
    if (!SIMPLE_ADJUSTMENT_KINDS.includes(input.kind as (typeof SIMPLE_ADJUSTMENT_KINDS)[number])) throw new ValidationError('Choose Deduction or Extra');
    await vendorWorkOrderService.addAdjustment(weddingId, vendorBookingId, { kind: input.kind, amount: input.amount, clientPriceDelta: 0, reason: input.reason }, actor());
    return this.list(weddingId);
  },

  // "Work checked": the venue verified the vendor's work — the final payment can then be made.
  async checkWork(weddingId: string, vendorBookingId: string): Promise<VendorJobsScreen> {
    const job = await openJob(weddingId, vendorBookingId);
    if (job.status !== 'CONFIRMED') throw new ConflictError(job.status === 'COMPLETED' ? 'This work was already checked' : 'Only work the vendor has confirmed can be checked');
    await weddingWorkspaceService.updateVendorBookingStatus(weddingId, vendorBookingId, 'COMPLETED', undefined, undefined, { actorId: actor() });
    return this.list(weddingId);
  },

  async cancel(weddingId: string, vendorBookingId: string, reason: unknown): Promise<VendorJobsScreen> {
    ownBusinessId();
    const r = checkCancelReason(reason);
    if (!r.ok) throw new ValidationError(r.error);
    await openWedding(weddingId);
    const job = await prisma.vendorBooking.findFirst({ where: { id: vendorBookingId, weddingId, provider: 'VENDOR' }, select: { id: true } });
    if (!job) throw new NotFoundError('VendorBooking', vendorBookingId);
    await weddingWorkspaceService.cancelVendorBooking(weddingId, vendorBookingId, r.value, actor(), { needsNewVendor: false });
    return this.list(weddingId);
  },
};
