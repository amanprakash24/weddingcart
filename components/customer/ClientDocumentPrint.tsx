import { Label, Letterhead, PrintPage, type ReceiptIssuer } from '@/components/proposal/PaymentReceipt';
import { rupeesInWords } from '@/lib/payments/amountInWords';
import type { ClientDocumentLine } from '@/services/clientPortal.service';
import { SS_PLANNING } from '@/lib/planning/ssPlanning';
import { paymentMethodWords, type InvoiceDocumentExtras } from '@/lib/invoice/document';
import { documentEventWords } from '@/lib/customer/eventWords';

// The couple's printable invoice or accepted quotation on My Wedding (22 Nov 2026). Same A4 letterhead as the payment receipt.
// Only rendered while it is being printed (everything else on the page is print:hidden then). Since 16 Dec 2026 an invoice also prints
// who it is billed to, the booked services it is part of, the GST split and where to pay (lib/invoice/document.ts) — staff print the
// same page from the wedding's money screen.

const rupees = (n: number) => `₹${n.toLocaleString('en-IN')}`;
const formatDate = (iso: string) =>
  new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' }).format(new Date(iso));

export interface PrintableDocument extends InvoiceDocumentExtras {
  title: 'TAX INVOICE' | 'INVOICE' | 'QUOTATION' | 'CREDIT NOTE';
  number: string;
  date: string | null;
  subject: string; // "Booking amount", "Balance", "Accepted quotation, version 2" …
  lines: ClientDocumentLine[];
  subtotal: number;
  discount: number;
  gstAmount: number;
  total: number;
  gstin: string | null; // printed whenever there is a GST line
  paid: number | null; // invoices only
  terms: string | null; // quotations only
  credited?: number; // invoices: credit notes against it (PR 7) — they lower the balance, they are not money received
  against?: string | null; // credit notes: the invoice number it credits
}

export default function ClientDocumentPrint({ doc, issuer, coupleName, weddingNumber, weddingDate, eventType }: { doc: PrintableDocument; issuer: ReceiptIssuer; coupleName: string; weddingNumber: string; weddingDate: string; eventType?: string | null }) {
  const showUnit = doc.lines.some((l) => l.unitPrice !== null);
  const isCredit = doc.title === 'CREDIT NOTE';
  const facts: [string, string][] = [[doc.title === 'QUOTATION' ? 'Quotation no.' : isCredit ? 'Credit note no.' : 'Invoice no.', doc.number]];
  if (doc.date) facts.push(['Date', formatDate(doc.date)]);
  if (isCredit && doc.against) facts.push(['Against invoice', doc.against]);
  const credited = doc.credited ?? 0;
  const balance = doc.paid !== null ? Math.max(0, doc.total - doc.paid - credited) : null;
  return (
    <PrintPage label={doc.title === 'QUOTATION' ? 'Quotation' : isCredit ? 'Credit note' : 'Invoice'}>
      <Letterhead issuer={{ ...issuer, gstin: doc.gstAmount > 0 ? (doc.gstin ?? issuer.gstin) : issuer.gstin }} title={doc.title} facts={facts} />

      <div className="mt-6 grid grid-cols-2 gap-8">
        <div>
          <Label>{doc.title === 'QUOTATION' ? 'Prepared for' : isCredit ? 'Credited to' : 'Billed to'}</Label>
          <p className="mt-1.5 text-lg" style={{ fontFamily: 'var(--font-playfair), serif' }}>
            {doc.billTo?.name ?? coupleName}
          </p>
          {doc.billTo && (
            <div className="mt-1 space-y-0.5 text-[11.5px] leading-snug text-[#4A3F38]">
              {doc.billTo.address && <p className="whitespace-pre-line">{doc.billTo.address}</p>}
              {doc.billTo.phone && <p>Phone {doc.billTo.phone}</p>}
              {doc.billTo.email && <p>{doc.billTo.email}</p>}
              {doc.billTo.gstin && <p>GSTIN {doc.billTo.gstin}</p>}
            </div>
          )}
        </div>
        <div>
          <Label>For</Label>
          <p className="mt-1.5 text-sm font-semibold">{doc.subject}</p>
          <p className="text-sm text-[#6B5B4D]">
            {[weddingDate && `${documentEventWords(eventType).label} on ${formatDate(weddingDate)}`, weddingNumber && `ref ${weddingNumber}`].filter(Boolean).join(' · ')}
          </p>
        </div>
      </div>

      {doc.booked && doc.booked.lines.length > 0 && (
        <div className="mt-6">
          <Label>{doc.booked.heading}</Label>
          <table className="mt-2 w-full text-[11px] tabular-nums">
            <thead>
              <tr className="border-b border-[#E3D2B4] text-left text-[#9A8676]">
                <th className="py-1.5 pl-1 pr-3 font-medium">#</th>
                <th className="py-1.5 pr-3 font-medium">Service</th>
                <th className="py-1.5 pr-3 text-right font-medium">Qty</th>
                <th className="py-1.5 pr-3 text-right font-medium">Rate</th>
                <th className="py-1.5 pr-1 text-right font-medium">Amount</th>
              </tr>
            </thead>
            <tbody>
              {doc.booked.lines.map((l, i) => (
                <tr key={i} className="border-b border-[#F0E6D6] align-top">
                  <td className="py-1.5 pl-1 pr-3">{i + 1}</td>
                  <td className="py-1.5 pr-3">
                    {l.description}
                    {l.functionLabel && <span className="text-[#9A8676]"> · {l.functionLabel}</span>}
                  </td>
                  <td className="py-1.5 pr-3 text-right">{l.quantity}</td>
                  <td className="py-1.5 pr-3 text-right">{l.unitPrice !== null ? rupees(l.unitPrice) : ''}</td>
                  <td className="py-1.5 pr-1 text-right">{rupees(l.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-1.5 text-right text-[11px] text-[#6B5B4D]">
            Services {rupees(doc.booked.subtotal)}
            {doc.booked.discount > 0 && <> · discount − {rupees(doc.booked.discount)}</>}
            {doc.booked.gst > 0 && <> · GST {rupees(doc.booked.gst)}</>}
            {' · '}
            <b className="text-[#2A1F1B]">Agreed total {rupees(doc.booked.total)}</b>
          </p>
        </div>
      )}

      {doc.booked && <div className="mt-5"><Label>This invoice</Label></div>}
      <table className={`${doc.booked ? 'mt-2' : 'mt-6'} w-full text-[11.5px] tabular-nums`}>
        <thead>
          <tr className="border-b border-[#E3D2B4] text-left text-[#9A8676]">
            <th className="py-2 pl-1 pr-3 font-medium">#</th>
            <th className="py-2 pr-3 font-medium">Description</th>
            <th className="py-2 pr-3 text-right font-medium">Qty</th>
            {showUnit && <th className="py-2 pr-3 text-right font-medium">Rate</th>}
            <th className="py-2 pr-1 text-right font-medium">Amount</th>
          </tr>
        </thead>
        <tbody>
          {doc.lines.map((l, i) => (
            <tr key={i} className="border-b border-[#F0E6D6] align-top">
              <td className="py-2 pl-1 pr-3">{i + 1}</td>
              <td className="py-2 pr-3">{l.description}</td>
              <td className="py-2 pr-3 text-right">{l.quantity}</td>
              {showUnit && <td className="py-2 pr-3 text-right">{l.unitPrice !== null ? rupees(l.unitPrice) : ''}</td>}
              <td className="py-2 pr-1 text-right">{rupees(l.amount)}</td>
            </tr>
          ))}
          {/* Shaadi Shopping's own planning & coordination — always included, never a price, never in the totals (lib/planning/ssPlanning.ts). */}
          {issuer.isPlatform && (
            <tr className="border-b border-[#F0E6D6] align-top">
              <td className="py-2 pl-1 pr-3">{doc.lines.length + 1}</td>
              <td className="py-2 pr-3">
                {SS_PLANNING.service} — {SS_PLANNING.provider}
              </td>
              <td className="py-2 pr-3 text-right">—</td>
              {showUnit && <td className="py-2 pr-3 text-right"></td>}
              <td className="py-2 pr-1 text-right italic">{SS_PLANNING.included}</td>
            </tr>
          )}
        </tbody>
      </table>

      <dl className="ml-auto mt-4 w-[78mm] space-y-1.5 text-[12px] tabular-nums">
        <div className="flex justify-between">
          <dt className="text-[#6B5B4D]">Subtotal</dt>
          <dd>{rupees(doc.subtotal)}</dd>
        </div>
        {doc.discount > 0 && (
          <div className="flex justify-between">
            <dt className="text-[#6B5B4D]">Discount</dt>
            <dd>− {rupees(doc.discount)}</dd>
          </div>
        )}
        {doc.gstAmount > 0 && doc.gstSplit?.kind === 'CGST_SGST' ? (
          <>
            <div className="flex justify-between">
              <dt className="text-[#6B5B4D]">CGST</dt>
              <dd>{rupees(doc.gstSplit.cgst)}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-[#6B5B4D]">SGST</dt>
              <dd>{rupees(doc.gstSplit.sgst)}</dd>
            </div>
          </>
        ) : doc.gstAmount > 0 && doc.gstSplit?.kind === 'IGST' ? (
          <div className="flex justify-between">
            <dt className="text-[#6B5B4D]">IGST</dt>
            <dd>{rupees(doc.gstSplit.igst)}</dd>
          </div>
        ) : doc.gstAmount > 0 ? (
          <div className="flex justify-between">
            <dt className="text-[#6B5B4D]">GST</dt>
            <dd>{rupees(doc.gstAmount)}</dd>
          </div>
        ) : null}
        <div className="flex justify-between border-t border-[#E3D2B4] pt-2 text-[13px] font-semibold">
          <dt>{isCredit ? 'Credit total' : 'Total'}</dt>
          <dd>{rupees(doc.total)}</dd>
        </div>
        {doc.paid !== null && balance !== null && (
          <>
            <div className="flex justify-between">
              <dt className="text-[#6B5B4D]">Received</dt>
              <dd className="text-[#1F7A4D]">{rupees(doc.paid)}</dd>
            </div>
            {credited > 0 && (
              <div className="flex justify-between">
                <dt className="text-[#6B5B4D]">Credit notes</dt>
                <dd>− {rupees(credited)}</dd>
              </div>
            )}
            <div className="flex justify-between rounded-lg bg-[#2A1F1B] px-3 py-1.5 text-white">
              <dt>{balance > 0 ? 'Balance due' : 'Status'}</dt>
              <dd className="font-semibold">{balance > 0 ? rupees(balance) : credited > 0 ? 'Settled' : 'Paid in full'}</dd>
            </div>
          </>
        )}
      </dl>
      <p className="mt-3 text-right text-[11px] italic text-[#6B5B4D]">{rupeesInWords(doc.total)}</p>

      {doc.payments && doc.payments.length > 0 && (
        <div className="mt-4 break-inside-avoid">
          <Label>Payments received</Label>
          <table className="mt-1.5 w-full text-[11.5px]">
            <thead>
              <tr className="border-b border-[#E3D2B4] text-left text-[#9A8676]">
                <th className="py-1.5 font-normal">Date</th>
                <th className="py-1.5 font-normal">How</th>
                <th className="py-1.5 font-normal">Reference</th>
                <th className="py-1.5 text-right font-normal">Amount</th>
              </tr>
            </thead>
            <tbody>
              {doc.payments.map((p, i) => (
                <tr key={`${p.paidAt}-${i}`} className="border-b border-[#F0E6D6]">
                  <td className="py-1.5">{formatDate(p.paidAt)}</td>
                  <td className="py-1.5">{paymentMethodWords(p.method)}</td>
                  <td className="py-1.5 text-[#6B5B4D]">{p.reference ?? '—'}</td>
                  <td className="py-1.5 text-right tabular-nums">{rupees(p.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {doc.payTo && balance !== null && balance > 0 && (
        <div className="mt-6 rounded-lg border border-[#E3D2B4] px-4 py-3 text-[11.5px]">
          <Label>How to pay</Label>
          <p className="mt-1.5">
            UPI <b>{doc.payTo.upiId}</b> ({doc.payTo.payee}) · please write <b>{doc.number}</b> in the payment note
          </p>
        </div>
      )}

      {doc.terms && (
        <div className="mt-8">
          <Label>Terms</Label>
          <p className="mt-2 whitespace-pre-line text-[11px] leading-relaxed text-[#4A3F38]">{doc.terms}</p>
        </div>
      )}

      <div className="mt-auto break-inside-avoid pt-4">
        <div className="flex items-end justify-between gap-8">
          <p className="max-w-[60%] text-[11px] leading-relaxed text-[#6B5B4D]">Thank you for choosing {issuer.name}.</p>
          <div className="text-right">
            <p className="text-[12px] font-semibold">For {issuer.name}</p>
            <p className="mt-1 text-[10px] text-[#9A8676]">Authorised signatory</p>
          </div>
        </div>
        <div className="mt-3 h-px w-full bg-[#E8DCC8]" />
        <p className="mt-2 text-center text-[9.5px] text-[#9A8676]">
          This is a computer-generated document and does not require a signature.
          {issuer.phone && <> For any questions, call {issuer.phone}.</>}
        </p>
      </div>
    </PrintPage>
  );
}
