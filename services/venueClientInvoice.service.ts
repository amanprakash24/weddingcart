import { prisma } from '@/lib/prisma';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { effectiveScope } from '@/lib/ownership/scope';
import { can } from '@/lib/auth/permissions';
import { MANUAL_PAYMENT_METHODS, type ManualPaymentMethod } from '@/lib/invoice/lifecycle';
import { invoiceWorkflowService } from '@/services/invoiceWorkflow.service';
import { ownBusinessId } from '@/lib/ownership/business';
import { documentForWorkspaceInvoice } from '@/lib/invoice/document';
import { documentIssuer, ISSUER_BUSINESS_SELECT } from '@/lib/invoice/issuer';
import { eventDisplayName } from '@/lib/wedding/eventNames';
import { weddingWorkspaceService } from '@/services/weddingWorkspace.service';
import type { PrintableDocument } from '@/components/customer/ClientDocumentPrint';
import type { ReceiptIssuer } from '@/components/proposal/PaymentReceipt';

// A venue's invoices to ITS customer, opened, printed and sent from Venue OS (22 Dec 2026). Before this the venue saw only the numbers
// of its invoices; the printable page existed only for the couple (My Wedding) and Shaadi Shopping's staff. This is the very same
// document (lib/invoice/document.ts → components/customer/ClientDocumentPrint.tsx) with the venue's own letterhead. Runs in the
// venue's scope (lib/ownership/venueEntry.ts): another business's invoice is not found.

export interface VenueClientInvoiceRow {
  id: string;
  number: string;
  kind: string;
  total: number;
  paid: number;
  due: number;
  cancelled: boolean;
}

export interface VenueClientInvoicePrint {
  doc: PrintableDocument;
  issuer: ReceiptIssuer;
  coupleName: string;
  weddingNumber: string;
  weddingDate: string;
  eventType: string | null;
  due: number;
  customerPhone: string | null;
  kind: string;
  // an extra's own invoice is paid here; the booking and balance invoices are paid through the booking (the enquiry's money card)
  canRecordPayment: boolean;
}

export const venueClientInvoiceService = {
  async list(weddingId: string): Promise<VenueClientInvoiceRow[]> {
    ownBusinessId();
    const ws = await weddingWorkspaceService.getWorkspace(weddingId);
    return ws.finance.invoices.map((i) => ({
      id: i.id,
      number: i.invoiceNumber,
      kind: i.kind,
      total: i.total,
      paid: i.amountPaid,
      due: Math.max(0, i.total - i.amountPaid - i.creditedAmount),
      cancelled: Boolean(i.voidedAt),
    }));
  },

  async printable(weddingId: string, invoiceId: string): Promise<VenueClientInvoicePrint> {
    const businessId = ownBusinessId();
    const [ws, biz] = await Promise.all([weddingWorkspaceService.getWorkspace(weddingId), prisma.business.findUnique({ where: { id: businessId }, select: ISSUER_BUSINESS_SELECT })]);
    const inv = ws.finance.invoices.find((i) => i.id === invoiceId);
    if (!inv) throw new NotFoundError('Invoice', invoiceId);
    const { issuer } = documentIssuer(businessId, biz);
    const doc = documentForWorkspaceInvoice(inv, ws.finance.agreement, ws.finance.payTo) as PrintableDocument;
    return {
      doc,
      issuer,
      coupleName: eventDisplayName(ws.couple, ws.wedding.customerName, 'Client') ?? 'Client',
      weddingNumber: ws.wedding.weddingNumber,
      weddingDate: ws.wedding.primaryDate.toISOString(),
      eventType: ws.wedding.weddingType || null,
      due: Math.max(0, inv.total - inv.amountPaid - inv.creditedAmount),
      customerPhone: inv.billTo.phone ?? null,
      kind: inv.kind,
      canRecordPayment: inv.kind === 'ADDITIONAL' && !inv.voidedAt && inv.total - inv.amountPaid - inv.creditedAmount > 0 && can(effectiveScope(), 'edit_financials'),
    };
  },

  // Money received for an extra (22 Dec 2026): against its own additional invoice, never more than is due (the invoice workflow's rule).
  async recordPayment(weddingId: string, invoiceId: string, raw: { amount?: unknown; method?: unknown; reference?: unknown; paidOn?: unknown }): Promise<VenueClientInvoicePrint> {
    ownBusinessId();
    if (!can(effectiveScope(), 'edit_financials')) throw new ValidationError('You can see this event’s money but not change it');
    const inv = await prisma.invoice.findFirst({ where: { id: invoiceId, weddingId }, select: { kind: true } });
    if (!inv) throw new NotFoundError('Invoice', invoiceId);
    if (inv.kind !== 'ADDITIONAL') throw new ConflictError('Record this payment on the booking (Record a payment · see the quotation)');
    const amount = typeof raw.amount === 'number' ? raw.amount : Number(String(raw.amount ?? '').replace(/[,\s₹]/g, ''));
    if (!Number.isInteger(amount) || amount <= 0) throw new ValidationError('Enter the amount received in whole rupees');
    const method = MANUAL_PAYMENT_METHODS.find((m) => m === raw.method) as ManualPaymentMethod | undefined;
    if (!method) throw new ValidationError('Choose how it was paid');
    const reference = typeof raw.reference === 'string' ? raw.reference.trim().slice(0, 120) : '';
    const day = typeof raw.paidOn === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.paidOn) ? raw.paidOn : null;
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
    if (day && day > today) throw new ValidationError('The date cannot be in the future');
    const s = effectiveScope();
    await invoiceWorkflowService.recordManualPayment(weddingId, invoiceId, { amount, method, reference: reference || null, paidAt: day ? new Date(`${day}T06:30:00Z`) : null }, s.kind === 'BUSINESS' ? (s.userId ?? null) : null);
    return this.printable(weddingId, invoiceId);
  },
};
