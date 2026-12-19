'use client';

import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import ClientDocumentPrint, { type PrintableDocument } from '@/components/customer/ClientDocumentPrint';
import type { ReceiptIssuer } from '@/components/proposal/PaymentReceipt';
import { printWhenReady } from '@/lib/print/printWhenReady';

// Staff print the very same invoice the couple prints on My Wedding (16 Dec 2026). The staff screen sits inside the Command Center's
// navigation, so the page is drawn straight under <body> and, while it prints, everything else on the page is hidden.
export default function InvoicePrint({
  doc,
  issuer,
  coupleName,
  weddingNumber,
  weddingDate,
  eventType,
  onDone,
}: {
  doc: PrintableDocument;
  issuer: ReceiptIssuer;
  coupleName: string;
  weddingNumber: string;
  weddingDate: string;
  eventType: string | null;
  onDone: () => void;
}) {
  useEffect(() => {
    document.body.classList.add('ss-printing');
    const done = () => onDone();
    window.addEventListener('afterprint', done);
    const cancel = printWhenReady(); // waits for the logo to load (19 Dec 2026: it printed blank)
    return () => {
      cancel();
      window.removeEventListener('afterprint', done);
      document.body.classList.remove('ss-printing');
    };
  }, [onDone]);
  // only ever opened by a click, so this runs in the browser
  if (typeof document === 'undefined') return null;
  return createPortal(
    <div className="ss-print-root">
      <style>{`@media print { body.ss-printing > *:not(.ss-print-root) { display: none !important; } }`}</style>
      <ClientDocumentPrint doc={doc} issuer={issuer} coupleName={coupleName} weddingNumber={weddingNumber} weddingDate={weddingDate} eventType={eventType} />
    </div>,
    document.body
  );
}
