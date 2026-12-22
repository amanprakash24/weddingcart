// A vendor's own invoice to whoever booked them (22 Dec 2026, decisions of the same day). Pure: no database.
//
// When a vendor accepts a booking at the agreed amount, the booking is done: the app makes THE VENDOR'S invoice — from their own
// business profile (name, logo, address, GSTIN), billed to Shaadi Shopping or the venue that booked them, numbered in the vendor's
// own series. It replaces asking the vendor for a bill. The amount is never typed again:
//   agreed amount (the work order's)  ± Deductions / Extras (written adjustments, each with its note)  = taxable
//   + GST on top, at the rate the vendor set once in their profile (none without a GSTIN)              = total
//   − payments recorded in parts                                                                       = balance
// Never the couple's price, a commission or a margin: only what the vendor is paid (money design rule 1).

import { adjustmentLabel } from '@/lib/vendor/workOrder';
import { gstOn, methodLabel } from '@/lib/vendor/vendorMoney';

export const GST_RATE_CHOICES = [5, 12, 18, 28] as const;

/** The GST rate a vendor sets in their profile: empty = not set; otherwise a whole percent, 0–28. */
export function checkGstRate(input: unknown): { ok: true; value: number | null } | { ok: false; error: string } {
  if (input === null || input === undefined || (typeof input === 'string' && input.trim() === '')) return { ok: true, value: null };
  const n = typeof input === 'number' ? input : Number(String(input).replace(/[%\s]/g, ''));
  if (!Number.isInteger(n) || n < 0 || n > 28) return { ok: false, error: 'Choose your GST rate (5, 12, 18 or 28 %)' };
  return { ok: true, value: n };
}

/** Can the app make this vendor's invoice now, and at what GST rate? Nothing is guessed: a GSTIN without a rate waits for the rate. */
export function invoiceReadiness(business: { gstin: string | null; gstRate: number | null } | null): { ok: true; gstRate: number } | { ok: false; reason: string } {
  if (!business) return { ok: false, reason: 'the vendor is not on Vivah OS' };
  if (!business.gstin) return { ok: true, gstRate: 0 };
  if (business.gstRate === null) return { ok: false, reason: 'the vendor has a GST number but has not set their GST rate in their profile yet' };
  return { ok: true, gstRate: business.gstRate };
}

export interface InvoiceParty {
  name: string;
  address: string | null;
  gstin: string | null;
  phone?: string | null;
  email?: string | null;
  logoUrl?: string | null;
}

export interface VendorInvoiceFacts {
  id: string;
  number: string;
  status: string; // ISSUED / CANCELLED
  issuedAt: Date;
  cancelReason: string | null;
  gstRate: number;
  issuer: InvoiceParty; // the vendor
  billedTo: InvoiceParty; // who booked them
  workOrderNumber: string;
  service: string;
  functionName: string;
  functionDate: string | null; // YYYY-MM-DD
  eventNumber: string;
  agreed: number; // the work order's amount
  adjustments: { kind: string; payableDelta: number; reason: string; createdAt: Date }[];
  payments: { id: string; amount: number; paidOn: Date; method: string; reference: string | null; voided: boolean }[];
  workVerified: boolean; // the booker checked the work (the final payment waits for it)
}

export interface VendorInvoiceLine {
  label: string;
  note: string | null;
  amount: number; // signed: a deduction is negative
  on: string | null; // YYYY-MM-DD the change was written
}

export interface VendorInvoiceView {
  id: string;
  number: string;
  cancelled: boolean;
  cancelReason: string | null;
  issuedOn: string; // YYYY-MM-DD (India)
  issuer: InvoiceParty;
  billedTo: InvoiceParty;
  workOrderNumber: string;
  service: string;
  functionName: string;
  functionDate: string | null;
  eventNumber: string;
  lines: VendorInvoiceLine[]; // the agreed amount, then each Deduction / Extra with its note
  taxable: number;
  gstRate: number;
  gst: number;
  cgst: number; // GST split in two halves (same state) — shown when there is GST
  sgst: number;
  total: number;
  receipts: { id: string; amount: number; paidOn: string; method: string; reference: string | null }[];
  paid: number;
  balance: number;
  workVerified: boolean;
}

const indiaDay = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(d);

export function vendorInvoiceView(f: VendorInvoiceFacts): VendorInvoiceView {
  const lines: VendorInvoiceLine[] = [
    { label: `${f.service} — ${f.functionName}`, note: `As agreed on work order ${f.workOrderNumber}`, amount: f.agreed, on: null },
    ...[...f.adjustments]
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
      .map((a) => ({ label: adjustmentLabel(a.kind), note: a.reason, amount: a.payableDelta, on: indiaDay(a.createdAt) })),
  ];
  const taxable = lines.reduce((s, l) => s + l.amount, 0);
  const gst = gstOn(taxable, f.gstRate);
  const cgst = Math.floor(gst / 2);
  const total = taxable + gst;
  const live = f.payments.filter((p) => !p.voided).sort((a, b) => a.paidOn.getTime() - b.paidOn.getTime());
  const paid = live.reduce((s, p) => s + p.amount, 0);
  return {
    id: f.id,
    number: f.number,
    cancelled: f.status === 'CANCELLED',
    cancelReason: f.cancelReason,
    issuedOn: indiaDay(f.issuedAt),
    issuer: f.issuer,
    billedTo: f.billedTo,
    workOrderNumber: f.workOrderNumber,
    service: f.service,
    functionName: f.functionName,
    functionDate: f.functionDate,
    eventNumber: f.eventNumber,
    lines,
    taxable,
    gstRate: f.gstRate,
    gst,
    cgst,
    sgst: gst - cgst,
    total,
    receipts: live.map((p) => ({ id: p.id, amount: p.amount, paidOn: indiaDay(p.paidOn), method: methodLabel(p.method), reference: p.reference })),
    paid,
    balance: total - paid,
    workVerified: f.workVerified,
  };
}

/** The message a vendor (or the booker) sends on WhatsApp with the invoice link. */
export function invoiceShareText(v: Pick<VendorInvoiceView, 'number' | 'issuer' | 'billedTo' | 'total' | 'paid' | 'balance'>, link: string): string {
  const inr = (n: number) => `₹${n.toLocaleString('en-IN')}`;
  return [`Invoice ${v.number} from ${v.issuer.name} to ${v.billedTo.name}`, `Total ${inr(v.total)} · paid ${inr(v.paid)} · balance ${inr(v.balance)}`, link].join('\n');
}
