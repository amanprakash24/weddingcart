'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import type { VenueClientInvoiceRow } from '@/services/venueClientInvoice.service';

// The venue's invoices to its customer for this event, each one a tap away from open / print / WhatsApp (22 Dec 2026).
const inr = (n: number) => `₹${n.toLocaleString('en-IN')}`;
const KIND: Record<string, string> = { ADVANCE: 'Booking amount', BALANCE: 'Balance', OTHER: 'Services', ADDITIONAL: 'Extra services' };

export default function EventInvoices({ weddingId }: { weddingId: string }) {
  const [rows, setRows] = useState<VenueClientInvoiceRow[] | null>(null);
  useEffect(() => {
    let live = true;
    fetch(`/api/vendor-os/weddings/${weddingId}/invoices`)
      .then((r) => r.json())
      .then((b) => live && b.success && setRows(b.data))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [weddingId]);
  if (!rows || rows.length === 0) return null;
  return (
    <div className="space-y-1 border-t border-[var(--color-border-subtle)] pt-3">
      <p className="text-xs font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">Invoices to the customer</p>
      <ul className="divide-y divide-[var(--color-border-subtle)]">
        {rows.map((i) => (
          <li key={i.id}>
            <Link href={`/vendor/weddings/${weddingId}/invoices/${i.id}`} className="flex min-h-12 items-center justify-between gap-3 py-2 text-sm">
              <span className={i.cancelled ? 'text-[var(--color-text-muted)] line-through' : 'text-[var(--color-text-primary)]'}>
                {i.number} · {KIND[i.kind] ?? i.kind}
              </span>
              <span className="shrink-0 tabular-nums text-[var(--color-text-secondary)]">
                {inr(i.total)} · {i.cancelled ? 'cancelled' : i.due > 0 ? `${inr(i.due)} due` : 'paid'} <span aria-hidden>›</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
      <p className="text-xs text-[var(--color-text-muted)]">Open one to print it, save it as a PDF or send it on WhatsApp.</p>
    </div>
  );
}
