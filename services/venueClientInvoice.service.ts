import { prisma } from '@/lib/prisma';
import { NotFoundError } from '@/lib/errors';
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
    };
  },
};
