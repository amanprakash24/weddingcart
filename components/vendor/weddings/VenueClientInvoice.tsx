'use client';

import { useEffect, useRef, useState } from 'react';
import { CardSkeleton } from '@/components/ui/Card';
import ClientDocumentPrint from '@/components/customer/ClientDocumentPrint';
import { whatsappTo } from '@/lib/venue/enquiry';
import type { VenueClientInvoicePrint } from '@/services/venueClientInvoice.service';

// The venue's invoice to its customer, as the customer gets it: open it here, print it or save it as a PDF, and send it on WhatsApp.
// The same document the couple prints on My Wedding.

const inr = (n: number) => `₹${n.toLocaleString('en-IN')}`;

export default function VenueClientInvoice({ weddingId, invoiceId }: { weddingId: string; invoiceId: string }) {
  const [p, setP] = useState<VenueClientInvoicePrint | null>(null);
  const [error, setError] = useState<string | null>(null);
  // the A4 page (794px wide) is shrunk to fit a phone on screen; on paper it prints at full size
  const box = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(1);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setFit(Math.min(1, el.clientWidth / 794));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [p]);
  useEffect(() => {
    let live = true;
    fetch(`/api/vendor-os/weddings/${weddingId}/invoices/${invoiceId}`)
      .then((r) => r.json())
      .then((b) => live && (b.success ? setP(b.data) : setError(b.error ?? 'This invoice could not be loaded.')))
      .catch(() => live && setError('Could not connect — please check your connection.'));
    return () => {
      live = false;
    };
  }, [weddingId, invoiceId]);
  if (error) return <p role="alert" className="text-sm text-[var(--color-danger-text)]">{error}</p>;
  if (!p) return <CardSkeleton lines={4} />;

  const text = [
    `Invoice ${p.doc.number} from ${p.issuer.name}`,
    `Total ${inr(p.doc.total)}${p.due > 0 ? ` · due ${inr(p.due)}` : ' · fully paid'}`,
    ...(p.due > 0 && p.doc.payTo ? [`Pay by UPI: ${p.doc.payTo.upiId} (${p.doc.payTo.payee})`] : []),
    'The invoice PDF is attached.',
  ].join('\n');
  const wa = p.customerPhone ? whatsappTo(p.customerPhone, text) : `https://wa.me/?text=${encodeURIComponent(text)}`;

  return (
    <div className="space-y-4">
      <div className="mx-auto flex max-w-3xl flex-wrap items-center gap-2 print:hidden">
        <a href={`/vendor/weddings/${weddingId}`} className="inline-flex min-h-11 items-center px-2 text-sm text-[var(--color-text-secondary)] underline underline-offset-2">
          ← Back to the event
        </a>
        <span className="flex-1" />
        <button type="button" onClick={() => window.print()} className="min-h-11 rounded-lg border border-[var(--color-border-subtle)] bg-white px-4 text-sm font-semibold">
          Print / save as PDF
        </button>
        <a href={wa} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center rounded-lg bg-[#1F7A4D] px-4 text-sm font-semibold text-white">
          Send on WhatsApp
        </a>
      </div>
      <p className="mx-auto max-w-3xl text-xs text-[var(--color-text-muted)] print:hidden">
        Tip: save it as a PDF first (Print → Save as PDF), then attach the PDF in WhatsApp.
      </p>
      {/* the printed page is A4: shrunk on screen to fit (see `fit`) */}
      <div ref={box} className="venue-invoice-preview doc-print-only mx-auto max-w-full overflow-x-auto rounded-lg bg-white shadow-sm print:overflow-visible print:shadow-none">
        <style>{`.venue-invoice-preview .receipt-print { display: block; } @media screen { .venue-invoice-preview .receipt-print { zoom: ${fit}; } } @media print { body * { visibility: hidden !important; } .doc-print-only, .doc-print-only * { visibility: visible !important; } .doc-print-only { position: absolute; left: 0; top: 0; width: 100%; margin: 0 !important; } }`}</style>
        <ClientDocumentPrint doc={p.doc} issuer={p.issuer} coupleName={p.coupleName} weddingNumber={p.weddingNumber} weddingDate={p.weddingDate} eventType={p.eventType} />
      </div>
    </div>
  );
}
