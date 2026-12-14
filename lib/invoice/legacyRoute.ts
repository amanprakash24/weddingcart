import { NextResponse } from 'next/server';
import type { InvoiceWithDetails } from '@/repositories/invoice.repository';
import type { LegacySource } from '@/lib/invoice/legacy';

// Shared by app/api/invoices and app/api/invoices/[id] — the read-only Invoices list (PR #288).
// Legacy response shape the admin screen expects: lowercase status and an `_id` field. weddingId / payments / paymentLinks stay out.
export function toLegacyShape(invoice: InvoiceWithDetails & { source: LegacySource }) {
  const { weddingId: _weddingId, payments: _payments, paymentLinks: _paymentLinks, ...rest } = invoice;
  return { ...rest, _id: invoice.id, status: invoice.status.toLowerCase() };
}

export const READ_ONLY = () =>
  NextResponse.json(
    { success: false, error: 'The Invoices list is read-only. Invoices come from an accepted agreement or an approved extra, in the wedding under Money.' },
    { status: 405, headers: { Allow: 'GET' } }
  );

