import { isValidGstin, normalizeGstin } from '@/lib/venue/profile';

// Who an invoice is billed to (16 Dec 2026). A couple often asks for the invoice in someone else's name — a parent, a company — after
// the quotation is final. The invoice row itself is never changed once it is made (invoice_lifecycle_rules), so the billing details are
// their own append-only records (invoice_bill_to):
//   - a WEDDING record (invoiceId null) is who every invoice made from then on is billed to;
//   - an INVOICE record corrects one invoice already made. Refused on an issued tax invoice (GST charged under a GST number): that
//     needs a credit note and a new invoice, never a quiet change of the buyer.
// The newest record wins. An invoice made before any wedding record keeps the name it was made with unless an invoice record
// corrects it.

export interface BillTo {
  name: string;
  phone: string | null;
  email: string | null;
  address: string | null;
  gstin: string | null;
}

export interface BillToRecord extends BillTo {
  id: string;
  invoiceId: string | null;
  reason: string | null;
  createdAt: Date;
  createdByName?: string | null;
}

export interface BillToInvoice {
  id: string;
  createdAt: Date;
  clientName: string;
  clientPhone: string;
  clientEmail: string | null;
  gstEnabled: boolean;
  gstAmount: number;
  sellerGstin: string | null;
  status: string;
  issuedAt: Date | null;
}

const text = (v: unknown) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : '');

// An issued invoice that charges GST under a GST number is a tax invoice: its buyer is never changed in place.
export const isIssuedTaxInvoice = (inv: Pick<BillToInvoice, 'gstEnabled' | 'gstAmount' | 'sellerGstin' | 'status' | 'issuedAt'>) =>
  inv.gstEnabled && inv.gstAmount > 0 && Boolean(inv.sellerGstin) && (inv.status !== 'DRAFT' || inv.issuedAt !== null);

export function checkBillTo(input: {
  name?: unknown;
  phone?: unknown;
  email?: unknown;
  address?: unknown;
  gstin?: unknown;
  reason?: unknown;
}): { ok: true; value: BillTo & { reason: string | null } } | { ok: false; error: string } {
  const name = text(input.name);
  if (name.length < 2) return { ok: false, error: 'Type the name the invoice is billed to' };
  if (name.length > 120) return { ok: false, error: 'The name is too long (120 characters at most)' };
  const phoneDigits = text(input.phone).replace(/[\s-]/g, '').replace(/^(\+91|91|0)(?=\d{10}$)/, '');
  if (phoneDigits && !/^[6-9]\d{9}$/.test(phoneDigits)) return { ok: false, error: 'The phone number should be a 10-digit Indian mobile number, or empty' };
  const email = text(input.email).toLowerCase();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, error: 'That email address does not look right' };
  if (email.length > 160) return { ok: false, error: 'The email address is too long' };
  // the address keeps its line breaks (it prints as typed), but each line is tidied
  const address = typeof input.address === 'string'
    ? input.address.split('\n').map((l) => l.trim().replace(/\s+/g, ' ')).filter(Boolean).join('\n')
    : '';
  if (address.length > 400) return { ok: false, error: 'The address is too long (400 characters at most)' };
  const gstin = normalizeGstin(input.gstin);
  if (gstin && !isValidGstin(gstin)) return { ok: false, error: 'That is not a valid GST number — check it, or leave it empty' };
  const reason = text(input.reason);
  if (reason.length > 300) return { ok: false, error: 'The reason is too long (300 characters at most)' };
  return {
    ok: true,
    value: { name, phone: phoneDigits || null, email: email || null, address: address || null, gstin: gstin || null, reason: reason || null },
  };
}

const pick = (r: BillTo): BillTo => ({ name: r.name, phone: r.phone, email: r.email, address: r.address, gstin: r.gstin });

// Who this invoice is billed to, and whether that came from a correction (`corrected` = an invoice record, or a wedding record made
// after the invoice — the second never happens: a wedding record only reaches invoices made after it).
export function billToFor(inv: BillToInvoice, records: BillToRecord[]): BillTo & { source: 'INVOICE' | 'WEDDING' | 'ORIGINAL'; recordId: string | null } {
  const newestFirst = [...records].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  const own = newestFirst.find((r) => r.invoiceId === inv.id);
  if (own) return { ...pick(own), source: 'INVOICE', recordId: own.id };
  const wedding = newestFirst.find((r) => r.invoiceId === null && r.createdAt.getTime() <= inv.createdAt.getTime());
  if (wedding) return { ...pick(wedding), source: 'WEDDING', recordId: wedding.id };
  return { name: inv.clientName, phone: inv.clientPhone || null, email: inv.clientEmail, address: null, gstin: null, source: 'ORIGINAL', recordId: null };
}

// The wedding's current billing details: the newest wedding record, else what the newest invoice was made with, else nothing.
export function currentBillTo(records: BillToRecord[], fallback: BillTo | null): BillTo | null {
  const wedding = [...records].filter((r) => r.invoiceId === null).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];
  return wedding ? pick(wedding) : fallback;
}

// GST as it prints: CGST + SGST (half each) within one state, IGST between states. The state is the first two digits of a GST number;
// without the buyer's GST number the supply is taken as within the seller's state (a wedding is held where the seller is).
export function gstSplit(gst: number, sellerGstin: string | null, buyerGstin: string | null):
  | { kind: 'NONE' }
  | { kind: 'IGST'; igst: number }
  | { kind: 'CGST_SGST'; cgst: number; sgst: number } {
  if (gst <= 0) return { kind: 'NONE' };
  const seller = sellerGstin?.slice(0, 2);
  const buyer = buyerGstin?.slice(0, 2);
  if (seller && buyer && seller !== buyer) return { kind: 'IGST', igst: gst };
  const cgst = Math.floor(gst / 2);
  return { kind: 'CGST_SGST', cgst, sgst: gst - cgst };
}
