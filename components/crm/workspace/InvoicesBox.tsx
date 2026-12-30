'use client';

import { useCallback, useEffect, useState } from 'react';
import InvoicePrint from '@/components/wedding/workspace/InvoicePrint';
import type { LeadInvoices } from '@/services/leadInvoices.service';

const rupees = (n: number) => `₹${n.toLocaleString('en-IN')}`;

// The invoices of the accepted quotation, beside it on the lead (30 Dec 2026). "Print / save PDF" is the same page the customer gets.
// Also shown on a closed deal: the invoice and what was paid are kept, and a customer who comes back continues on them.
export default function InvoicesBox({ quotationId, eventDate, refreshKey }: { quotationId: string; eventDate: string | null; refreshKey: string }) {
  const [data, setData] = useState<LeadInvoices | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [printing, setPrinting] = useState<string | null>(null);
  const donePrinting = useCallback(() => setPrinting(null), []);

  useEffect(() => {
    let live = true;
    fetch(`/api/quotations/${quotationId}/invoices`)
      .then(async (r) => {
        const body = await r.json();
        if (!live || r.status === 403) return; // this money is not theirs to see
        if (!r.ok || !body.success) throw new Error(body.error);
        setData(body.data);
        setError(null);
      })
      .catch(() => live && setError('Could not load the invoices — reload the page.'));
    return () => { live = false; };
  }, [quotationId, refreshKey]);

  if (error) return <p role="alert" className="mt-4 rounded-2xl border border-red-100 bg-red-50 p-3 text-sm text-red-700">{error}</p>;
  if (!data || data.invoices.length === 0) return null;
  const doc = data.invoices.find((i) => i.id === printing)?.document;
  const date = data.eventDate ?? eventDate;
  return (
    <section className="mt-4 rounded-2xl border border-gray-100 bg-white p-4 sm:p-5">
      <h2 className="text-[11px] font-bold uppercase tracking-widest text-gray-400">Invoice</h2>
      <ul className="mt-2 divide-y divide-gray-100">
        {data.invoices.map((i) => (
          <li key={i.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3">
            <div className="min-w-0">
              <p className="font-semibold text-gray-900">{i.invoiceNumber} <span className="font-normal text-gray-500">· {i.label}</span></p>
              <p className="text-sm text-gray-600">Billed to {i.billedTo}</p>
              <p className="text-sm text-gray-600">
                {rupees(i.total)} · {rupees(i.paid)} received{i.cancelled ? ' · Cancelled' : i.due > 0 ? ` · ${rupees(i.due)} due` : ' · Nothing due'}
              </p>
            </div>
            {!i.cancelled && (
              <button type="button" onClick={() => setPrinting(i.id)} className="min-h-[44px] rounded-xl border border-gray-200 px-4 text-sm font-semibold text-gray-700 hover:bg-gray-50">
                Print / save PDF
              </button>
            )}
          </li>
        ))}
      </ul>
      {doc && <InvoicePrint doc={doc} issuer={data.issuer} coupleName={doc.billTo?.name ?? ''} weddingNumber="" weddingDate={date ?? ''} eventType={data.eventType} onDone={donePrinting} />}
    </section>
  );
}
