import { prisma } from '@/lib/prisma';
import type { Prisma } from '@/generated/prisma/client';
import { NotFoundError } from '@/lib/errors';
import { businessById } from '@/lib/ownership/business';
import { PLATFORM_BUSINESS_ID } from '@/lib/ownership/owned';
import { generateVendorBillNumber } from '@/services/documentNumber.service';
import { invoiceReadiness, vendorInvoiceView, type InvoiceParty, type VendorInvoiceView } from '@/lib/vendor/vendorInvoice';
import { acrossBookers, asVendorInvoice } from '@/lib/vendor/vendorWorkEntry';
import type { WorkOrderScope } from '@/lib/vendor/workOrder';

// The vendor's own invoice (22 Dec 2026; rules in lib/vendor/vendorInvoice.ts). Made inside the transaction that issues the work order
// — that is, when the vendor accepts — so the agreed booking IS an invoice from then on, never a quotation. Frozen by the database
// (trigger vendor_invoice_frozen); cancelled with the work order. Runs in the booker's scope like the rest of the job's records.

type Tx = Prisma.TransactionClient;

const party = (b: { name: string; invoiceAddress: string | null; gstin: string | null; contactPhone: string | null; invoiceEmail: string | null; logoUrl: string | null }): InvoiceParty => ({
  name: b.name,
  address: b.invoiceAddress,
  gstin: b.gstin,
  phone: b.contactPhone,
  email: b.invoiceEmail,
  logoUrl: b.logoUrl,
});
const partySelect = { id: true, name: true, invoiceAddress: true, gstin: true, gstRate: true, contactPhone: true, invoiceEmail: true, logoUrl: true } as const;

const invoiceInclude = {
  workOrder: { select: { number: true, vendorPayable: true, scope: true, adjustments: { select: { kind: true, payableDelta: true, reason: true, createdAt: true } } } },
  vendorBooking: { select: { status: true, verifiedAt: true, vendorPayments: { select: { id: true, amount: true, paidOn: true, method: true, reference: true, voidedAt: true } } } },
} satisfies Prisma.VendorInvoiceInclude;

type InvoiceRow = Prisma.VendorInvoiceGetPayload<{ include: typeof invoiceInclude }>;

function viewOf(r: InvoiceRow): VendorInvoiceView {
  const s = r.workOrder.scope as unknown as WorkOrderScope;
  return vendorInvoiceView({
    id: r.id,
    number: r.number,
    status: r.status,
    issuedAt: r.issuedAt,
    cancelReason: r.cancelReason,
    gstRate: r.gstRate,
    issuer: r.issuer as unknown as InvoiceParty,
    billedTo: r.billedTo as unknown as InvoiceParty,
    workOrderNumber: r.workOrder.number,
    service: s.service,
    functionName: s.functionName,
    functionDate: s.functionDate ?? null,
    eventNumber: s.weddingNumber,
    agreed: r.workOrder.vendorPayable,
    adjustments: r.workOrder.adjustments,
    payments: r.vendorBooking.vendorPayments.map((p) => ({ id: p.id, amount: p.amount, paidOn: p.paidOn, method: p.method, reference: p.reference, voided: p.voidedAt !== null })),
    workVerified: r.vendorBooking.status === 'COMPLETED',
  });
}

export const vendorInvoiceService = {
  // Make the vendor's invoice for a job whose work order is issued, inside the caller's transaction. Idempotent. When it cannot be
  // made yet (not on Vivah OS, or a GSTIN without a rate) nothing is guessed: the timeline says why, and it is made later
  // (issueWaiting) once the vendor sets their rate.
  async issueInTx(tx: Tx, vendorBookingId: string, actorId: string | null): Promise<{ issued: boolean; reason?: string }> {
    const existing = await tx.vendorInvoice.findUnique({ where: { vendorBookingId }, select: { id: true } });
    if (existing) return { issued: false };
    const b = await tx.vendorBooking.findUnique({
      where: { id: vendorBookingId },
      select: { id: true, vendorId: true, weddingId: true, workOrder: { select: { id: true, status: true } }, wedding: { select: { businessId: true } } },
    });
    if (!b) throw new NotFoundError('VendorBooking', vendorBookingId);
    if (!b.vendorId || !b.workOrder || b.workOrder.status !== 'ISSUED') return { issued: false, reason: 'no issued work order' };
    const vendorBiz = await tx.business.findUnique({ where: { vendorId: b.vendorId }, select: partySelect });
    const ready = invoiceReadiness(vendorBiz);
    if (!ready.ok || !vendorBiz) {
      const reason = ready.ok ? 'the vendor is not on Vivah OS' : ready.reason;
      // Only worth a note when the vendor is on Vivah OS (an outside vendor never gets one).
      if (vendorBiz) await tx.activityLog.create({ data: { type: 'STATUS_CHANGED', summary: `Vendor invoice waits: ${reason}`, wedding: { connect: { id: b.weddingId } }, vendorBooking: { connect: { id: b.id } }, ...(actorId ? { performedBy: { connect: { id: actorId } } } : {}) } });
      return { issued: false, reason };
    }
    const prefix = (await businessById(vendorBiz.id)).numberPrefix; // a vendor business gets its prefix the first time it is needed
    if (!prefix) return { issued: false, reason: 'the vendor has no number prefix' };
    const payer = await tx.business.findUnique({ where: { id: b.wedding.businessId }, select: partySelect });
    const billedTo: InvoiceParty = payer ? party(payer) : { name: 'Shaadi Shopping', address: null, gstin: null };
    if (b.wedding.businessId === PLATFORM_BUSINESS_ID) billedTo.name = 'Shaadi Shopping';
    const number = await generateVendorBillNumber(tx, prefix);
    await tx.vendorInvoice.create({
      data: {
        number,
        vendorBooking: { connect: { id: b.id } },
        workOrder: { connect: { id: b.workOrder.id } },
        vendor: { connect: { id: b.vendorId } },
        issuerBusinessId: vendorBiz.id,
        billedToBusinessId: b.wedding.businessId,
        gstRate: ready.gstRate,
        issuer: party(vendorBiz) as unknown as Prisma.InputJsonValue,
        billedTo: billedTo as unknown as Prisma.InputJsonValue,
        issuedById: actorId,
      },
    });
    await tx.activityLog.create({ data: { type: 'STATUS_CHANGED', summary: `Vendor invoice ${number} made for ${vendorBiz.name}${ready.gstRate ? ` (GST ${ready.gstRate}% on top)` : ''}`, wedding: { connect: { id: b.weddingId } }, vendorBooking: { connect: { id: b.id } }, ...(actorId ? { performedBy: { connect: { id: actorId } } } : {}) } });
    return { issued: true };
  },

  // With the work order: a cancelled job's invoice is cancelled too, with the same reason. Payments stay on record.
  async cancelInTx(tx: Tx, vendorBookingId: string, actorId: string | null, reason: string) {
    const inv = await tx.vendorInvoice.findUnique({ where: { vendorBookingId }, select: { id: true, status: true } });
    if (!inv || inv.status !== 'ISSUED') return null;
    return await tx.vendorInvoice.update({ where: { id: inv.id }, data: { status: 'CANCELLED', cancelledAt: new Date(), cancelledById: actorId, cancelReason: reason.trim() || 'Booking cancelled' } });
  },

  // After a vendor sets their GST rate: make the invoices that were waiting for it, in each business that booked them.
  async issueWaiting(vendorId: string, actorId: string | null): Promise<number> {
    const made = await acrossBookers(vendorId, async () => {
      const waiting = await prisma.vendorBooking.findMany({
        where: { vendorId, status: { in: ['CONFIRMED', 'COMPLETED'] }, vendorInvoice: null, workOrder: { status: 'ISSUED', historical: false } },
        select: { id: true },
      });
      const out: boolean[] = [];
      for (const w of waiting) out.push((await prisma.$transaction((tx) => vendorInvoiceService.issueInTx(tx, w.id, actorId))).issued);
      return out;
    });
    return made.filter(Boolean).length;
  },

  /** For the booker (Shaadi Shopping staff, or the venue): the invoice of one job of their event. */
  async forBooker(weddingId: string, invoiceId: string): Promise<VendorInvoiceView> {
    const r = await prisma.vendorInvoice.findFirst({ where: { id: invoiceId, vendorBooking: { weddingId } }, include: invoiceInclude });
    if (!r) throw new NotFoundError('VendorInvoice', invoiceId);
    return viewOf(r);
  },

  /** For the vendor: one of their own invoices, from whichever business booked them. */
  async forVendor(vendorId: string, invoiceId: string): Promise<VendorInvoiceView> {
    return asVendorInvoice(invoiceId, vendorId, async () => {
      const r = await prisma.vendorInvoice.findFirst({ where: { id: invoiceId, vendorId }, include: invoiceInclude });
      if (!r) throw new NotFoundError('VendorInvoice', invoiceId);
      return viewOf(r);
    });
  },
};
