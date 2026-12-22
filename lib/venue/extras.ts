// What a venue's extras add to an event's money (22 Dec 2026): each extra is its own ADDITIONAL invoice, on top of the agreed
// quotation. Pure. A cancelled one counts for nothing; a credit note lowers what is due; only money that really arrived is received.
export interface ExtraInvoiceFacts {
  total: number;
  creditedAmount: number;
  cancelled: boolean;
  payments: { amount: number; status: string; paidAt: Date; reversedAt: Date | null }[];
}

export function extrasMoney(invoices: ExtraInvoiceFacts[]): { total: number; received: number; outstanding: number; payments: { amount: number; paidAt: string }[] } {
  const live = invoices.filter((i) => !i.cancelled);
  const payments = live.flatMap((i) => i.payments.filter((p) => p.status === 'SUCCESS' && !p.reversedAt)).map((p) => ({ amount: p.amount, paidAt: p.paidAt.toISOString() }));
  const total = live.reduce((s, i) => s + i.total - i.creditedAmount, 0);
  const received = payments.reduce((s, p) => s + p.amount, 0);
  return { total, received, outstanding: Math.max(0, total - received), payments };
}

export const EXTRA_INVOICE_SELECT = {
  total: true,
  creditedAmount: true,
  voidedAt: true,
  cancellation: { select: { id: true } },
  payments: { select: { amount: true, status: true, paidAt: true, reversedAt: true } },
} as const;

export const extraFacts = (i: { total: number; creditedAmount: number; voidedAt: Date | null; cancellation: { id: string } | null; payments: ExtraInvoiceFacts['payments'] }): ExtraInvoiceFacts => ({
  total: i.total,
  creditedAmount: i.creditedAmount,
  cancelled: Boolean(i.voidedAt || i.cancellation),
  payments: i.payments,
});
