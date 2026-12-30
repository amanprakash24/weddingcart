// The invoices of a quotation, shown beside it on the lead (30 Dec 2026): the same printed page as the event's Money tab, before the event
// exists. Read-only.
import { prisma } from '@/lib/prisma';
import { NotFoundError } from '@/lib/errors';
import { billToFor, isIssuedTaxInvoice } from '@/lib/invoice/billTo';
import { cancellationOf, CANCELLATION_SELECT } from '@/lib/invoice/cancellation';
import { documentForWorkspaceInvoice, INVOICE_SUBJECT } from '@/lib/invoice/document';
import { documentIssuer, ISSUER_BUSINESS_SELECT } from '@/lib/invoice/issuer';

export async function invoicesOfQuotation(quotationId: string) {
  const quotation = await prisma.quotation.findUnique({ where: { id: quotationId }, include: { items: { orderBy: { sortOrder: 'asc' } }, booking: { select: { weddingDate: true, weddingType: true } } } });
  if (!quotation) throw new NotFoundError('Quotation', quotationId);
  const [invoices, agreements, business] = await Promise.all([
    prisma.invoice.findMany({
      where: { quotationId },
      include: { items: true, payments: true, cancellation: CANCELLATION_SELECT, billTo: true, wedding: { select: { invoiceBillTo: true } }, confirmation: { include: { lines: { where: { live: true }, orderBy: { sortOrder: 'asc' } } } } },
      orderBy: { createdAt: 'asc' },
    }),
    prisma.commercialAgreement.findMany({ where: { quotationId }, select: { confirmationId: true, customerName: true } }),
    prisma.business.findUnique({ where: { id: quotation.businessId }, select: ISSUER_BUSINESS_SELECT }),
  ]);
  const { issuer, payTo } = documentIssuer(quotation.businessId, business);
  return {
    issuer,
    eventDate: quotation.booking?.weddingDate?.toISOString() ?? null,
    eventType: quotation.booking?.weddingType ?? null,
    invoices: invoices.map((inv) => {
      const amountPaid = inv.payments.filter((p) => p.status === 'SUCCESS').reduce((n, p) => n + p.amount, 0);
      const cancelled = cancellationOf(inv);
      const billed = billToFor(inv, inv.wedding?.invoiceBillTo ?? []);
      // Before the event exists there is no billing record yet: the name is the agreement's (it follows Edit details).
      const agreed = agreements.find((a) => a.confirmationId === inv.confirmationId)?.customerName;
      const name = !inv.weddingId && agreed && !isIssuedTaxInvoice(inv) ? agreed : billed.name;
      const { name: _n, source: _s, recordId: _r, ...rest } = billed;
      const c = inv.confirmation;
      return {
        id: inv.id,
        invoiceNumber: inv.invoiceNumber,
        label: INVOICE_SUBJECT[inv.kind],
        total: inv.total,
        paid: amountPaid,
        due: cancelled ? 0 : Math.max(0, inv.total - amountPaid - inv.creditedAmount),
        cancelled: cancelled !== null,
        billedTo: name,
        document: documentForWorkspaceInvoice(
          {
            ...inv,
            amountPaid,
            billTo: { name, ...rest },
            confirmationLines: c ? c.lines.map((l) => ({ description: l.description, functionLabel: l.functionLabel, quantity: l.quantity, unitPrice: l.unitPrice })) : null,
            confirmationTotals: c ? { number: c.number, subtotal: c.subtotal, discount: c.discount, gst: c.gst, total: c.total } : null,
          },
          { ...quotation, quotationId, lines: quotation.items },
          payTo
        ),
      };
    }),
  };
}

export type LeadInvoices = Awaited<ReturnType<typeof invoicesOfQuotation>>;
