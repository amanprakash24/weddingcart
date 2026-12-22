'use client';

import { useEffect, useState } from 'react';
import { CardSkeleton } from '@/components/ui/Card';
import VendorInvoiceDocument from '@/components/vendorInvoice/VendorInvoiceDocument';
import type { VendorInvoiceView } from '@/lib/vendor/vendorInvoice';

// The venue's copy of a vendor's invoice for a job of its event, loaded through the venue-scoped API.
export default function BookerVendorInvoice({ weddingId, invoiceId }: { weddingId: string; invoiceId: string }) {
  const [inv, setInv] = useState<VendorInvoiceView | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    fetch(`/api/vendor-os/weddings/${weddingId}/vendor-invoices/${invoiceId}`)
      .then((r) => r.json())
      .then((b) => live && (b.success ? setInv(b.data) : setError(b.error ?? 'This invoice could not be loaded.')))
      .catch(() => live && setError('Could not connect — please check your connection.'));
    return () => {
      live = false;
    };
  }, [weddingId, invoiceId]);
  if (error) return <p role="alert" className="text-sm text-[var(--color-danger-text)]">{error}</p>;
  if (!inv) return <CardSkeleton lines={4} />;
  return <VendorInvoiceDocument invoice={inv} backHref={`/vendor/weddings/${weddingId}`} />;
}
