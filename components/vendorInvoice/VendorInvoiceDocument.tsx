'use client';

import { Letterhead } from '@/components/proposal/PaymentReceipt';
import { rupeesInWords } from '@/lib/payments/amountInWords';
import { invoiceShareText, type VendorInvoiceView } from '@/lib/vendor/vendorInvoice';

// A vendor's own invoice as a printable page (22 Dec 2026): THEIR letterhead (from their business profile), billed to whoever booked
// them, the agreed amount, every Deduction / Extra as its own line with its note, GST on top, the payments received in parts and the
// balance. The vendor and the booker see the same page. Never the couple's price, a commission or a margin.

const inr = (n: number) => `${n < 0 ? '−' : ''}₹${Math.abs(n).toLocaleString('en-IN')}`;
const day = (ymd: string) => new Date(`${ymd}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

export default function VendorInvoiceDocument({ invoice: v, backHref }: { invoice: VendorInvoiceView; backHref?: string }) {
  function share() {
    const text = invoiceShareText(v, window.location.href);
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
  }
  const facts: [string, string][] = [
    ['Invoice no.', v.number],
    ['Date', day(v.issuedOn)],
    ['Work order', v.workOrderNumber],
    ...(v.cancelled ? [['Status', 'Cancelled'] as [string, string]] : []),
  ];
  return (
    <div className="space-y-4">
      <div className="mx-auto flex max-w-3xl flex-wrap items-center gap-2 print:hidden">
        {backHref && (
          <a href={backHref} className="inline-flex min-h-11 items-center rounded-lg px-3 text-sm text-[#6B5B4D] underline underline-offset-2">
            ← Back
          </a>
        )}
        <span className="flex-1" />
        <button type="button" onClick={() => window.print()} className="min-h-11 rounded-lg border border-[#E8DCC8] bg-white px-4 text-sm font-semibold text-[#2A1F1B]">
          Print / save as PDF
        </button>
        <button type="button" onClick={share} className="min-h-11 rounded-lg bg-[#1F7A4D] px-4 text-sm font-semibold text-white">
          Send on WhatsApp
        </button>
      </div>

      {/* only the invoice prints — not the app around it (sidebar, banners) */}
      <style>{`@media print { body * { visibility: hidden !important; } .doc-print-only, .doc-print-only * { visibility: visible !important; } .doc-print-only { position: absolute; left: 0; top: 0; width: 100%; margin: 0 !important; } }`}</style>
      <article className="doc-print-only mx-auto max-w-3xl bg-white p-6 text-[#2A1F1B] sm:p-10 print:p-0">
        <Letterhead
          issuer={{ name: v.issuer.name, phone: v.issuer.phone ?? null, isPlatform: false, logoUrl: v.issuer.logoUrl ?? null, gstin: v.issuer.gstin, address: v.issuer.address, email: v.issuer.email ?? null }}
          title={v.gstRate > 0 ? 'TAX INVOICE' : 'INVOICE'}
          facts={facts}
        />

        {v.cancelled && (
          <p role="status" className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-800">
            Cancelled{v.cancelReason ? ` — ${v.cancelReason}` : ''}. Kept for the record; nothing more is owed on it.
          </p>
        )}

        <section className="mt-6 grid gap-4 border-t border-[#E8DCC8] pt-4 text-sm sm:grid-cols-2">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[#8B1A4A]">Billed to</p>
            <p className="mt-1 text-base font-semibold">{v.billedTo.name}</p>
            {v.billedTo.address && <p className="whitespace-pre-line text-[13px] text-[#6B5B4D]">{v.billedTo.address}</p>}
            {v.billedTo.gstin && <p className="text-[13px] text-[#6B5B4D]">GSTIN {v.billedTo.gstin}</p>}
          </div>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[#8B1A4A]">For</p>
            <p className="mt-1">{v.service}</p>
            <p className="text-[13px] text-[#6B5B4D]">
              {v.functionName}
              {v.functionDate ? ` · ${day(v.functionDate)}` : ''} · Event {v.eventNumber}
            </p>
          </div>
        </section>

        <table className="mt-6 w-full text-sm">
          <thead>
            <tr className="border-b border-[#E8DCC8] text-left text-[11px] uppercase tracking-[0.15em] text-[#9A8676]">
              <th className="py-2 font-semibold">Item</th>
              <th className="py-2 text-right font-semibold">Amount</th>
            </tr>
          </thead>
          <tbody>
            {v.lines.map((l, i) => (
              <tr key={i} className="border-b border-[#F1E8DA] align-top">
                <td className="py-2 pr-3">
                  <p className={l.amount < 0 ? 'font-semibold text-[#8B1A4A]' : 'font-semibold'}>{l.label}</p>
                  {l.note && <p className="text-[13px] text-[#6B5B4D]">{l.note}</p>}
                  {l.on && <p className="text-[11px] text-[#9A8676]">Written on {day(l.on)}</p>}
                </td>
                <td className="py-2 text-right tabular-nums">{inr(l.amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <dl className="ml-auto mt-4 grid max-w-xs grid-cols-[1fr_auto] gap-x-6 gap-y-1 text-sm tabular-nums">
          {v.gstRate > 0 && (
            <>
              <dt className="text-[#6B5B4D]">Taxable amount</dt>
              <dd className="text-right">{inr(v.taxable)}</dd>
              <dt className="text-[#6B5B4D]">CGST {v.gstRate / 2}%</dt>
              <dd className="text-right">{inr(v.cgst)}</dd>
              <dt className="text-[#6B5B4D]">SGST {v.gstRate / 2}%</dt>
              <dd className="text-right">{inr(v.sgst)}</dd>
            </>
          )}
          <dt className="border-t border-[#E8DCC8] pt-1 font-semibold">Total</dt>
          <dd className="border-t border-[#E8DCC8] pt-1 text-right font-semibold">{inr(v.total)}</dd>
          <dt className="text-[#6B5B4D]">Paid</dt>
          <dd className="text-right">{inr(v.paid)}</dd>
          <dt className="font-semibold text-[#8B1A4A]">Balance</dt>
          <dd className="text-right font-semibold text-[#8B1A4A]">{inr(v.balance)}</dd>
        </dl>
        <p className="mt-2 text-right text-[11px] text-[#6B5B4D]">{rupeesInWords(v.total)}</p>

        {v.receipts.length > 0 && (
          <section className="mt-6">
            <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[#8B1A4A]">Payments received</p>
            <ul className="mt-2 divide-y divide-[#F1E8DA] text-sm">
              {v.receipts.map((r) => (
                <li key={r.id} className="flex justify-between gap-3 py-1.5 tabular-nums">
                  <span>
                    {day(r.paidOn)} · {r.method}
                    {r.reference ? ` · ref ${r.reference}` : ''}
                  </span>
                  <span>{inr(r.amount)}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        <p className="mt-6 border-t border-[#E8DCC8] pt-3 text-[11px] leading-relaxed text-[#9A8676]">
          Made by Vivah OS from {v.issuer.name}’s business profile when the booking was accepted. A change after booking is a written
          Deduction or Extra with its note, never an edit to the agreed amount.{v.workVerified ? '' : ' The final payment is made once the work is checked.'}
        </p>
      </article>
    </div>
  );
}
