/// <reference types="bun-types" />
import { describe, expect, test } from 'bun:test';
import { checkPaymentEdit, checkReversalReason, editRefusal, holdStartAfterReversal, reversalRefusal, statusAfterReversal } from './reversal';
import { expectedInvoiceStatus } from '@/lib/finance/reconciliation';

describe('reversing a payment recorded by mistake', () => {
  test('a reason is required, tidied, and capped', () => {
    expect(checkReversalReason(undefined)).toEqual({ ok: false, error: 'Say why this payment is being reversed' });
    expect(checkReversalReason('  ab ')).toMatchObject({ ok: false });
    expect(checkReversalReason('  Demo   entry  ')).toEqual({ ok: true, reason: 'Demo entry' });
    expect(checkReversalReason('x'.repeat(301))).toMatchObject({ ok: false });
  });

  test('only a received manual payment can be reversed', () => {
    expect(reversalRefusal({ status: 'SUCCESS', razorpayPaymentId: null })).toBeNull();
    expect(reversalRefusal({ status: 'REVERSED', razorpayPaymentId: null })).toMatch(/already/);
    expect(reversalRefusal({ status: 'FAILED', razorpayPaymentId: null })).toMatch(/received/);
    expect(reversalRefusal({ status: 'SUCCESS', razorpayPaymentId: 'pay_1' })).toMatch(/Razorpay/);
  });

  test('the invoice status follows what is really received — and agrees with the books check', () => {
    const cases = [
      { total: 100, paid: 0, credited: 0, issued: true, want: 'SENT' },
      { total: 100, paid: 40, credited: 0, issued: true, want: 'PARTIALLY_PAID' },
      { total: 100, paid: 100, credited: 0, issued: true, want: 'PAID' },
      { total: 100, paid: 60, credited: 40, issued: true, want: 'PAID' },
      { total: 100, paid: 0, credited: 30, issued: true, want: 'SENT' },
      { total: 100, paid: 0, credited: 0, issued: false, want: 'DRAFT' },
    ];
    for (const c of cases) {
      const got = statusAfterReversal(c);
      expect(got).toBe(c.want as typeof got);
      expect(expectedInvoiceStatus(c.total, c.paid, c.issued ? 'PAID' : 'DRAFT', c.credited)).toBe(got);
    }
  });

  test('the hold restarts at the first payment still counted, or ends', () => {
    expect(holdStartAfterReversal([])).toBeNull();
    const a = new Date('2026-12-03T00:00:00Z');
    const b = new Date('2026-12-01T00:00:00Z');
    expect(holdStartAfterReversal([a, b])?.toISOString()).toBe(b.toISOString());
  });
});

describe('editing the reference or the date of a payment', () => {
  const now = new Date('2026-12-07T10:00:00+05:30');
  test('a calendar day is kept at noon India time; never in the future; something must change', () => {
    const r = checkPaymentEdit({ paidAt: '2026-12-05' }, now);
    expect(r.ok && r.paidAt?.toISOString()).toBe('2026-12-05T06:30:00.000Z');
    expect(checkPaymentEdit({ paidAt: '2026-12-07' }, now).ok).toBe(true); // today
    expect(checkPaymentEdit({ paidAt: '2026-12-08' }, now)).toEqual({ ok: false, error: 'The date it was paid cannot be in the future' });
    expect(checkPaymentEdit({ paidAt: 'yesterday' }, now)).toMatchObject({ ok: false });
    expect(checkPaymentEdit({}, now)).toEqual({ ok: false, error: 'Nothing to change' });
  });
  test('the reference is trimmed; empty clears it; too long is refused', () => {
    expect(checkPaymentEdit({ reference: '  UTR123 ' }, now)).toMatchObject({ ok: true, reference: 'UTR123' });
    expect(checkPaymentEdit({ reference: '' }, now)).toMatchObject({ ok: true, reference: null });
    expect(checkPaymentEdit({ reference: 'x'.repeat(121) }, now)).toMatchObject({ ok: false });
    expect(checkPaymentEdit({ reference: 5 }, now)).toMatchObject({ ok: false });
  });
  test('only a received manual payment can be edited', () => {
    expect(editRefusal({ status: 'SUCCESS', razorpayPaymentId: null })).toBeNull();
    expect(editRefusal({ status: 'REVERSED', razorpayPaymentId: null })).toMatch(/reversed/);
    expect(editRefusal({ status: 'SUCCESS', razorpayPaymentId: 'pay_1' })).toMatch(/Razorpay/);
  });
});
