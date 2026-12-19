import { gstSplit, type BillTo } from '@/lib/invoice/billTo';

// The printed invoice (16 Dec 2026): what it says, worked out once for the staff money screen and the couple's My Wedding page, so the
// two always print the same thing. Pure. Rendered by components/customer/ClientDocumentPrint.tsx.
//
// An invoice line only says "Advance — QTN-…": on paper the invoice also lists the booked services it is a part payment of (the
// accepted quotation's lines, or the confirmed lines for an invoice of one confirmation), the agreement's totals, who it is billed to,
// the GST split, where to pay and the agreement's terms.

export interface DocumentLine {
  description: string;
  quantity: number;
  unitPrice: number | null; // null on an invoice line (it stores the line amount only)
  amount: number;
  functionLabel?: string | null;
}

export interface BookedServices {
  heading: string; // "Booked services — quotation QTN-…"
  lines: DocumentLine[];
  subtotal: number;
  discount: number;
  gst: number;
  total: number;
}

export interface PayTo {
  upiId: string;
  payee: string;
}

export interface InvoiceDocumentExtras {
  billTo?: BillTo | null; // printed under "Billed to" instead of the couple's names
  booked?: BookedServices | null;
  gstSplit?: ReturnType<typeof gstSplit>;
  payTo?: PayTo | null; // printed only while something is still due
  quotationNumber?: string | null;
  // each payment received against this invoice, oldest first (19 Dec 2026): date, how, its reference, amount
  payments?: DocumentPayment[];
}

export interface DocumentPayment {
  paidAt: string;
  method: string;
  reference: string | null;
  amount: number;
}

const METHOD_WORDS: Record<string, string> = { UPI: 'UPI', CASH: 'Cash', BANK_TRANSFER: 'Bank transfer', CHEQUE: 'Cheque', CARD: 'Card', RAZORPAY: 'Online', ONLINE: 'Online', OTHER: 'Other' };
export const paymentMethodWords = (m: string) => METHOD_WORDS[m.toUpperCase()] ?? m.charAt(0) + m.slice(1).toLowerCase().replace(/_/g, ' ');

export interface InvoiceForDocument {
  number: string;
  kind: 'ADVANCE' | 'BALANCE' | 'OTHER' | 'ADDITIONAL';
  issuedAt: string | null;
  subtotal: number;
  discount: number;
  gstAmount: number; // 0 when the invoice charges no GST
  sellerGstin: string | null;
  total: number;
  paid: number;
  credited: number;
  lines: DocumentLine[];
}

export interface AgreementForDocument {
  quotationNumber: string;
  revision: number;
  lines: DocumentLine[];
  subtotal: number;
  discount: number;
  gst: number;
  total: number;
  terms: string | null;
}

export const INVOICE_SUBJECT = { ADVANCE: 'Booking amount', BALANCE: 'Balance', OTHER: 'Services', ADDITIONAL: 'Extra services' } as const;

export function invoiceDocument(input: {
  invoice: InvoiceForDocument;
  agreement: AgreementForDocument | null; // the agreement this invoice bills, when it has one
  billTo: BillTo;
  payTo: PayTo | null;
  payments?: DocumentPayment[];
}) {
  const { invoice, agreement, billTo } = input;
  const due = Math.max(0, invoice.total - invoice.paid - invoice.credited);
  const isTax = invoice.gstAmount > 0 && Boolean(invoice.sellerGstin);
  // The booked services print only for an invoice of the agreement (advance / balance); an extra's own lines say what it is.
  const showBooked = agreement !== null && (invoice.kind === 'ADVANCE' || invoice.kind === 'BALANCE');
  const part = invoice.kind === 'ADVANCE' ? 'Booking amount' : invoice.kind === 'BALANCE' ? 'Balance' : null;
  return {
    title: isTax ? ('TAX INVOICE' as const) : ('INVOICE' as const),
    number: invoice.number,
    date: invoice.issuedAt,
    subject: `${INVOICE_SUBJECT[invoice.kind]}${agreement ? ` · quotation ${agreement.quotationNumber}${agreement.revision > 1 ? ` (version ${agreement.revision})` : ''}` : ''}`,
    // "Booking amount against quotation QTN-… (total ₹…)" reads better than the stored "Advance — QTN-…"
    lines: showBooked && part
      ? invoice.lines.map((l) => ({ ...l, description: `${part} of the booked services above${agreement ? ` (quotation ${agreement.quotationNumber})` : ''}` }))
      : invoice.lines,
    subtotal: invoice.subtotal,
    discount: invoice.discount,
    gstAmount: invoice.gstAmount,
    total: invoice.total,
    gstin: invoice.sellerGstin,
    paid: invoice.paid,
    credited: invoice.credited,
    terms: showBooked ? agreement.terms : null,
    billTo,
    booked: showBooked
      ? {
          heading: `Booked services — quotation ${agreement.quotationNumber}`,
          lines: agreement.lines,
          subtotal: agreement.subtotal,
          discount: agreement.discount,
          gst: agreement.gst,
          total: agreement.total,
        }
      : null,
    gstSplit: gstSplit(invoice.gstAmount, invoice.sellerGstin, billTo.gstin),
    payTo: due > 0 ? input.payTo : null,
    quotationNumber: agreement?.quotationNumber ?? null,
    payments: [...(input.payments ?? [])].sort((a, b) => a.paidAt.localeCompare(b.paidAt)),
  };
}

// The wedding workspace's invoice + agreement (services/weddingWorkspace.service.ts) → the printed invoice. Structural types, so this
// stays pure and usable on the staff screen and in the couple's portal alike.
export function documentForWorkspaceInvoice(
  inv: {
    invoiceNumber: string;
    kind: InvoiceForDocument['kind'];
    issuedAt: Date | string | null;
    createdAt: Date | string;
    subtotal: number;
    discount: number;
    gstEnabled: boolean;
    gstAmount: number;
    sellerGstin: string | null;
    total: number;
    amountPaid: number;
    creditedAmount: number;
    quotationId: string | null;
    items: { description: string; amount: number; quantity: number }[];
    billTo: BillTo;
    confirmationLines: { description: string; functionLabel: string | null; quantity: number; unitPrice: number }[] | null;
    confirmationTotals: { number: string; subtotal: number; discount: number; gst: number; total: number } | null;
    payments?: { amount: number; method: string; status: string; paidAt: Date | string; reference?: string | null; reversedAt?: Date | string | null }[];
  },
  agreement: {
    quotationId: string;
    quotationNumber: string;
    revision: number;
    subtotal: number;
    discount: number;
    gstEnabled: boolean;
    gstAmount: number;
    total: number;
    terms: string | null;
    lines: { description: string; quantity: number; unitPrice: number; functionLabel?: string | null }[];
  } | null,
  payTo: PayTo | null
) {
  const iso = (d: Date | string | null) => (d === null ? null : typeof d === 'string' ? d : d.toISOString());
  const ours = agreement && inv.quotationId === agreement.quotationId ? agreement : null;
  const toLine = (l: { description: string; quantity: number; unitPrice: number; functionLabel?: string | null }): DocumentLine => ({
    description: l.description,
    quantity: l.quantity,
    unitPrice: l.unitPrice,
    amount: l.quantity * l.unitPrice,
    functionLabel: l.functionLabel ?? null,
  });
  const forDoc: AgreementForDocument | null = ours
    ? inv.confirmationLines && inv.confirmationTotals
      ? { quotationNumber: ours.quotationNumber, revision: ours.revision, lines: inv.confirmationLines.map(toLine), subtotal: inv.confirmationTotals.subtotal, discount: inv.confirmationTotals.discount, gst: inv.confirmationTotals.gst, total: inv.confirmationTotals.total, terms: ours.terms }
      : { quotationNumber: ours.quotationNumber, revision: ours.revision, lines: ours.lines.map(toLine), subtotal: ours.subtotal, discount: ours.discount, gst: ours.gstEnabled ? ours.gstAmount : 0, total: ours.total, terms: ours.terms }
    : null;
  return invoiceDocument({
    invoice: {
      number: inv.invoiceNumber,
      kind: inv.kind,
      issuedAt: iso(inv.issuedAt ?? inv.createdAt),
      subtotal: inv.subtotal,
      discount: inv.discount,
      gstAmount: inv.gstEnabled ? inv.gstAmount : 0,
      sellerGstin: inv.sellerGstin,
      total: inv.total,
      paid: inv.amountPaid,
      credited: inv.creditedAmount,
      lines: inv.items.map((i) => ({ description: i.description, quantity: i.quantity, unitPrice: null, amount: i.amount })),
    },
    agreement: forDoc,
    billTo: inv.billTo,
    payTo,
    // only money that really arrived: a reversed or failed payment is not printed
    payments: (inv.payments ?? []).filter((p) => p.status === 'SUCCESS' && !p.reversedAt).map((p) => ({ paidAt: iso(p.paidAt) ?? '', method: p.method, reference: p.reference ?? null, amount: p.amount })),
  });
}
