// Reversing a payment recorded by mistake (7 Dec 2026). Pure rules — the service (services/paymentCorrection.service.ts) and its database
// rules (migration 20261207120000_payment_reversal) do the rest. A reversal never deletes: the payment stays, marked REVERSED with
// who, when and why, and stops counting as money received.
import type { InvoiceStatus } from '@/generated/prisma/enums';

export const REVERSAL_REASON_MIN = 3;
export const REVERSAL_REASON_MAX = 300;

export type ReversalCheck = { ok: true; reason: string } | { ok: false; error: string };

export function checkReversalReason(raw: unknown): ReversalCheck {
  const reason = typeof raw === 'string' ? raw.trim().replace(/\s+/g, ' ') : '';
  if (reason.length < REVERSAL_REASON_MIN) return { ok: false, error: 'Say why this payment is being reversed' };
  if (reason.length > REVERSAL_REASON_MAX) return { ok: false, error: `Keep the reason under ${REVERSAL_REASON_MAX} characters` };
  return { ok: true, reason };
}

// Why a payment cannot be reversed, or null when it can. Money that came through Razorpay really arrived: it is refunded in Razorpay.
export function reversalRefusal(p: { status: string; razorpayPaymentId: string | null }): string | null {
  if (p.status === 'REVERSED') return 'This payment was already reversed';
  if (p.status !== 'SUCCESS') return 'Only a received payment can be reversed';
  if (p.razorpayPaymentId) return 'This payment came through Razorpay — refund it in Razorpay instead of reversing it here';
  return null;
}

// An invoice's status once a payment no longer counts. Unlike recording a payment (lib/invoice/lifecycle.ts deriveInvoiceStatus, where
// PAID and PARTIALLY_PAID never go back), a reversal may lower it: the status follows what is really received.
export function statusAfterReversal(i: { total: number; paid: number; credited: number; issued: boolean }): InvoiceStatus {
  if (i.total > 0 && i.paid + i.credited >= i.total && (i.paid > 0 || i.credited > 0)) return 'PAID';
  if (i.paid > 0) return 'PARTIALLY_PAID';
  return i.issued ? 'SENT' : 'DRAFT';
}

// The hold window starts at the first payment still counted; with none left, nothing holds the date.
export function holdStartAfterReversal(remainingPaidAts: Date[]): Date | null {
  if (remainingPaidAts.length === 0) return null;
  return new Date(Math.min(...remainingPaidAts.map((d) => d.getTime())));
}

// ---- Editing a payment's reference (UTR) or date (7 Dec 2026, founder only) ----

export type EditCheck = { ok: true; reference?: string | null; paidAt?: Date; reason: string | null } | { ok: false; error: string };

// What may change: the bank / UPI reference and the day it was paid. Never the amount, the method or the invoice — a wrong amount is
// reversed and recorded again. `paidAt` arrives as YYYY-MM-DD (an Indian calendar day) or a full ISO time; never in the future.
export function checkPaymentEdit(raw: { reference?: unknown; paidAt?: unknown; reason?: unknown }, now: Date = new Date()): EditCheck {
  const out: { reference?: string | null; paidAt?: Date; reason: string | null } = { reason: null };
  if (raw.reference !== undefined) {
    if (raw.reference !== null && typeof raw.reference !== 'string') return { ok: false, error: 'The reference must be text' };
    const ref = typeof raw.reference === 'string' ? raw.reference.trim() : '';
    if (ref.length > 120) return { ok: false, error: 'Keep the reference under 120 characters' };
    out.reference = ref || null;
  }
  if (raw.paidAt !== undefined) {
    if (typeof raw.paidAt !== 'string') return { ok: false, error: 'Choose the date it was paid' };
    const day = /^\d{4}-\d{2}-\d{2}$/.test(raw.paidAt);
    // a calendar day is kept at noon India time, so it reads as the same day everywhere
    const d = day ? new Date(`${raw.paidAt}T12:00:00+05:30`) : new Date(raw.paidAt);
    if (Number.isNaN(d.getTime())) return { ok: false, error: 'Choose the date it was paid' };
    const endOfToday = new Date(`${now.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })}T23:59:59.999+05:30`);
    if (d > endOfToday) return { ok: false, error: 'The date it was paid cannot be in the future' };
    if (d.getUTCFullYear() < 2020) return { ok: false, error: 'Check the year of the date' };
    out.paidAt = d;
  }
  if (out.reference === undefined && out.paidAt === undefined) return { ok: false, error: 'Nothing to change' };
  if (raw.reason !== undefined && raw.reason !== null) {
    const r = typeof raw.reason === 'string' ? raw.reason.trim().replace(/\s+/g, ' ') : '';
    if (r.length > REVERSAL_REASON_MAX) return { ok: false, error: `Keep the reason under ${REVERSAL_REASON_MAX} characters` };
    out.reason = r || null;
  }
  return { ok: true, ...out };
}

// Why a payment cannot be edited, or null when it can.
export function editRefusal(p: { status: string; razorpayPaymentId: string | null }): string | null {
  if (p.status === 'REVERSED') return 'This payment was reversed: it cannot be changed';
  if (p.status !== 'SUCCESS') return 'Only a received payment can be edited';
  if (p.razorpayPaymentId) return 'This payment came through Razorpay — its details come from Razorpay and cannot be edited';
  return null;
}
