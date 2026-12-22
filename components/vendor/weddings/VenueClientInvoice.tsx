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
      {p.canRecordPayment && <RecordExtraPayment weddingId={weddingId} invoiceId={invoiceId} due={p.due} onSaved={setP} />}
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

const METHODS = [
  { id: 'UPI', label: 'UPI' },
  { id: 'CASH', label: 'Cash' },
  { id: 'BANK_TRANSFER', label: 'Bank transfer' },
  { id: 'CHEQUE', label: 'Cheque' },
] as const;

// Money received for an extra: against this additional invoice, never more than is due.
function RecordExtraPayment({ weddingId, invoiceId, due, onSaved }: { weddingId: string; invoiceId: string; due: number; onSaved: (p: VenueClientInvoicePrint) => void }) {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState(String(due));
  const [method, setMethod] = useState('UPI');
  const [paidOn, setPaidOn] = useState(today);
  const [reference, setReference] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  async function save() {
    setBusy(true);
    setProblem(null);
    try {
      const res = await fetch(`/api/vendor-os/weddings/${weddingId}/invoices/${invoiceId}/payments`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ amount, method, paidOn, reference }) });
      const b = await res.json().catch(() => ({}));
      if (b.success) {
        onSaved(b.data);
        setOpen(false);
      } else setProblem(b.error ?? 'That did not go through — please try again');
    } catch {
      setProblem('No connection — please try again');
    } finally {
      setBusy(false);
    }
  }
  if (!open)
    return (
      <div className="mx-auto max-w-3xl print:hidden">
        <button type="button" onClick={() => setOpen(true)} className="min-h-11 rounded-lg bg-[var(--primary)] px-4 text-sm font-semibold text-white">
          Record a payment ({inr(due)} due)
        </button>
      </div>
    );
  const field = 'mt-1 min-h-11 w-full rounded-lg border border-[var(--color-border-subtle)] bg-white px-3 text-base';
  return (
    <div className="mx-auto max-w-3xl space-y-2 rounded-lg border border-[var(--color-border-subtle)] bg-white p-3 print:hidden">
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="text-sm">Amount received (₹)<input inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} className={field} /></label>
        <label className="text-sm">How<select value={method} onChange={(e) => setMethod(e.target.value)} className={field}>{METHODS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}</select></label>
        <label className="text-sm">Received on<input type="date" value={paidOn} max={today} onChange={(e) => setPaidOn(e.target.value)} className={field} /></label>
        <label className="text-sm">UTR / reference (optional)<input value={reference} maxLength={120} onChange={(e) => setReference(e.target.value)} className={field} /></label>
      </div>
      {problem && <p role="alert" className="text-sm text-[var(--color-danger-text)]">{problem}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={busy} onClick={() => void save()} className="min-h-11 rounded-lg bg-[var(--primary)] px-4 text-sm font-semibold text-white disabled:opacity-50">{busy ? 'Saving…' : 'Save payment'}</button>
        <button type="button" onClick={() => setOpen(false)} className="min-h-11 rounded-lg border border-[var(--color-border-subtle)] px-4 text-sm">Close</button>
      </div>
    </div>
  );
}
