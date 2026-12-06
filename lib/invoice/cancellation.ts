// An invoice is cancelled by its own document, an InvoiceCancellation (CXL-…, PR #288, 6 Dec 2026): the invoice row is never written for
// it. The old voidedAt / voidReason columns (PR 7) are never written any more (the database refuses it) but are still read, so a row
// cancelled the old way is still treated as cancelled. Pure.

export interface CancellationView {
  number: string | null; // null for a row cancelled the old way
  reason: string;
  at: Date;
  byId: string | null;
}

interface WithCancellation {
  voidedAt?: Date | null;
  voidReason?: string | null;
  voidedById?: string | null;
  cancellation?: { number: string; reason: string; cancelledAt: Date; cancelledById: string | null } | null;
}

export function cancellationOf(i: WithCancellation): CancellationView | null {
  if (i.cancellation) return { number: i.cancellation.number, reason: i.cancellation.reason, at: i.cancellation.cancelledAt, byId: i.cancellation.cancelledById };
  if (i.voidedAt) return { number: null, reason: i.voidReason ?? '', at: i.voidedAt, byId: i.voidedById ?? null };
  return null;
}

export const isCancelled = (i: WithCancellation) => cancellationOf(i) !== null;

// Prisma: only invoices that are not cancelled, either way.
export const NOT_CANCELLED = { voidedAt: null, cancellation: { is: null } } as const;

// Prisma include / select for the cancellation record.
export const CANCELLATION_SELECT = { select: { number: true, reason: true, cancelledAt: true, cancelledById: true } } as const;
