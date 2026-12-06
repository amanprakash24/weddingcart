/// <reference types="bun-types" />
import { describe, test, expect } from 'bun:test';
import { agreementFigures, balanceOf, checkBalanceInvoice, checkCreditNote, checkManualPayment, checkVoid, deriveInvoiceStatus, invoiceMoney, planBalanceInvoice, checkInvoiceDelete, checkInvoiceEdit, isInvoiceFinal, isInvoiceLocked } from './lifecycle';

describe('deriveInvoiceStatus', () => {
  const base = { total: 50_000 };
  test('an invoice nobody has issued or paid stays DRAFT', () => {
    expect(deriveInvoiceStatus({ ...base, current: 'DRAFT', paid: 0, issued: false })).toBe('DRAFT');
  });
  test('issuing (a payment link, or "issue") moves DRAFT to SENT', () => {
    expect(deriveInvoiceStatus({ ...base, current: 'DRAFT', paid: 0, issued: true })).toBe('SENT');
  });
  test('a part payment is PARTIALLY_PAID, even on an invoice that was never issued first', () => {
    expect(deriveInvoiceStatus({ ...base, current: 'SENT', paid: 20_000, issued: true })).toBe('PARTIALLY_PAID');
    expect(deriveInvoiceStatus({ ...base, current: 'DRAFT', paid: 20_000, issued: false })).toBe('PARTIALLY_PAID');
  });
  test('the full amount is PAID, and PAID never moves back', () => {
    expect(deriveInvoiceStatus({ ...base, current: 'PARTIALLY_PAID', paid: 50_000, issued: true })).toBe('PAID');
    expect(deriveInvoiceStatus({ ...base, current: 'SENT', paid: 60_000, issued: true })).toBe('PAID');
    expect(deriveInvoiceStatus({ ...base, current: 'PAID', paid: 0, issued: true })).toBe('PAID');
  });
  test('a SENT or PARTIALLY_PAID invoice keeps its state when nothing changed', () => {
    expect(deriveInvoiceStatus({ ...base, current: 'SENT', paid: 0, issued: true })).toBe('SENT');
    expect(deriveInvoiceStatus({ ...base, current: 'PARTIALLY_PAID', paid: 0, issued: true })).toBe('PARTIALLY_PAID');
  });
  test('a zero-total invoice is never "paid" by having nothing paid', () => {
    expect(deriveInvoiceStatus({ current: 'SENT', total: 0, paid: 0, issued: true })).toBe('SENT');
  });
});

describe('balance and manual payments', () => {
  test('balanceOf never goes negative', () => {
    expect(balanceOf(50_000, 20_000)).toBe(30_000);
    expect(balanceOf(50_000, 70_000)).toBe(0);
  });
  test('checkManualPayment accepts a valid part payment', () => {
    expect(checkManualPayment({ amount: 10_000, total: 50_000, paid: 0, method: 'CASH' })).toBeNull();
  });
  test('rejects an unknown method, a fractional or non-positive amount, an over-payment and a settled invoice', () => {
    expect(checkManualPayment({ amount: 100, total: 50_000, paid: 0, method: 'BITCOIN' })).toContain('how the payment was received');
    expect(checkManualPayment({ amount: 100.5, total: 50_000, paid: 0, method: 'UPI' })).toContain('whole rupees');
    expect(checkManualPayment({ amount: 0, total: 50_000, paid: 0, method: 'UPI' })).toContain('whole rupees');
    expect(checkManualPayment({ amount: 30_001, total: 50_000, paid: 20_000, method: 'UPI' })).toContain('more than the balance due (₹30,000)');
    expect(checkManualPayment({ amount: 1, total: 50_000, paid: 50_000, method: 'UPI' })).toContain('already fully paid');
  });
});

describe('the invoices of an accepted agreement', () => {
  const q = { quotationNumber: 'QTN-202609-0003', total: 110_000, advanceAmount: 50_000, status: 'ACCEPTED' };
  test('agreementFigures', () => {
    expect(agreementFigures(q)).toEqual({ total: 110_000, advance: 50_000, balance: 60_000 });
  });
  test('a balance invoice can be raised from the accepted quotation once', () => {
    expect(checkBalanceInvoice({ quotation: q, alreadyHasBalanceInvoice: false })).toBeNull();
    expect(checkBalanceInvoice({ quotation: q, alreadyHasBalanceInvoice: true })).toContain('already created');
  });
  test('no invoice from a quotation that is not the accepted one', () => {
    for (const status of ['DRAFT', 'SENT', 'SUPERSEDED', 'REJECTED', 'EXPIRED']) {
      expect(checkBalanceInvoice({ quotation: { ...q, status }, alreadyHasBalanceInvoice: false })).toContain('only the accepted quotation');
    }
    expect(checkBalanceInvoice({ quotation: null, alreadyHasBalanceInvoice: false })).toContain('no accepted quotation');
  });
  test('nothing to invoice when the advance covers the total', () => {
    expect(checkBalanceInvoice({ quotation: { ...q, advanceAmount: 110_000 }, alreadyHasBalanceInvoice: false })).toContain('nothing more to invoice');
  });
  test('planBalanceInvoice: balance = total − advance, one line, no tax, names the quotation', () => {
    const plan = planBalanceInvoice({ quotation: q, wedding: { primaryDate: new Date('2026-12-05T00:00:00Z'), weddingType: 'wedding' }, client: { name: 'Rahul', phone: '900', city: 'Patna' } });
    expect(plan.invoice).toMatchObject({ subtotal: 60_000, total: 60_000, discount: 0, gstEnabled: false, gstAmount: 0, eventDate: '2026-12-05', clientCity: 'Patna' });
    expect(plan.invoice.notes).toContain('QTN-202609-0003');
    expect(plan.items).toEqual([{ description: 'Balance — QTN-202609-0003', amount: 60_000, quantity: 1 }]);
  });
  test('planBalanceInvoice: a quotation that charges GST under a frozen GST number — the balance carries the GST the first invoice did not', () => {
    // total 1,70,500 with GST 20,500; 42,625 confirmed the booking and carried GST 5,125 → the balance 1,27,875 carries 15,375.
    const plan = planBalanceInvoice({ quotation: { quotationNumber: 'ABC-QTN-202610-0001', total: 170_500, advanceAmount: 42_625, gstAmount: 20_500, sellerGstin: '10ABCDE1234F1Z5' }, wedding: { primaryDate: null, weddingType: null }, client: { name: 'Rahul', phone: '900' } });
    expect(plan.invoice).toMatchObject({ subtotal: 112_500, gstEnabled: true, gstAmount: 15_375, total: 127_875, sellerGstin: '10ABCDE1234F1Z5' });
    expect(plan.invoice.notes).toContain('Includes GST ₹15,375 (GSTIN 10ABCDE1234F1Z5)');
  });
});

describe('credit notes and void (PR 7)', () => {
  const inv = { total: 11800, credited: 0, gstAmount: 1800, voided: false, issued: true, hasWedding: true };
  test('outstanding = total − paid − credited; credits past what was paid show a refund owed; a void counts for nothing', () => {
    expect(invoiceMoney({ total: 10000, paid: 4000, credited: 1000 })).toEqual({ net: 9000, outstanding: 5000, refundOwed: 0 });
    expect(invoiceMoney({ total: 10000, paid: 10000, credited: 2500 })).toEqual({ net: 7500, outstanding: 0, refundOwed: 2500 });
    expect(invoiceMoney({ total: 10000, paid: 0, voided: true })).toEqual({ net: 0, outstanding: 0, refundOwed: 0 });
    expect(balanceOf(10000, 4000, 1000)).toBe(5000);
  });
  test('a credit settles the invoice together with payments', () => {
    expect(deriveInvoiceStatus({ current: 'PARTIALLY_PAID', total: 10000, paid: 8000, credited: 2000, issued: true })).toBe('PAID');
    expect(deriveInvoiceStatus({ current: 'SENT', total: 10000, paid: 0, credited: 2000, issued: true })).toBe('SENT');
    expect(checkManualPayment({ amount: 6000, total: 10000, paid: 4000, credited: 1000, method: 'UPI' })).toContain('more than the balance');
    expect(checkManualPayment({ amount: 5000, total: 10000, paid: 4000, credited: 1000, method: 'UPI' })).toBeNull();
    expect(checkManualPayment({ amount: 1, total: 10000, paid: 0, method: 'UPI', voided: true })).toContain('cancelled');
  });
  test('a credit note: whole rupees, never above what is left, a reason, GST in proportion', () => {
    expect(checkCreditNote({ amount: '5,900', reason: 'Sangeet dropped' }, inv)).toEqual({ ok: true, value: { amount: 5900, gstAmount: 900, reason: 'Sangeet dropped' } });
    expect(checkCreditNote({ amount: 11801, reason: 'xyz' }, inv)).toMatchObject({ ok: false });
    expect(checkCreditNote({ amount: 2000, reason: 'xyz' }, { ...inv, credited: 10000 })).toMatchObject({ ok: false, error: expect.stringContaining('₹1,800') });
    expect(checkCreditNote({ amount: 100, reason: ' ' }, inv)).toMatchObject({ ok: false });
    expect(checkCreditNote({ amount: 100, reason: 'xyz' }, { ...inv, issued: false })).toMatchObject({ ok: false });
    expect(checkCreditNote({ amount: 100, reason: 'xyz' }, { ...inv, voided: true })).toMatchObject({ ok: false });
    expect(checkCreditNote({ amount: 100, reason: 'xyz' }, { ...inv, hasWedding: false })).toMatchObject({ ok: false });
  });
  test('void: only an unpaid, uncredited invoice outside the agreement', () => {
    const v = { kind: 'OTHER', paid: 0, credited: 0, voided: false, hasWedding: true };
    expect(checkVoid({ reason: 'Raised twice' }, v)).toEqual({ ok: true, value: { reason: 'Raised twice' } });
    expect(checkVoid({ reason: 'Raised twice' }, { ...v, kind: 'BALANCE' })).toMatchObject({ ok: false, error: expect.stringContaining('credit note') });
    expect(checkVoid({ reason: 'Raised twice' }, { ...v, paid: 1 })).toMatchObject({ ok: false });
    expect(checkVoid({ reason: 'Raised twice' }, { ...v, credited: 1 })).toMatchObject({ ok: false });
    expect(checkVoid({ reason: '' }, v)).toMatchObject({ ok: false });
  });
});

describe('issued invoices are final (§12, 6 Dec 2026)', () => {
  const draft = { invoiceNumber: 'INV-T-1', status: 'DRAFT', issuedAt: null };
  const sent = { invoiceNumber: 'INV-T-2', status: 'SENT', issuedAt: new Date() };
  const fromQuote = { invoiceNumber: 'INV-T-3', status: 'DRAFT', issuedAt: null, quotationId: 'q1' };

  test('a draft is open; an issued invoice, or one made from a quotation or confirmation, is locked', () => {
    expect(isInvoiceLocked(draft)).toBe(false);
    expect(isInvoiceLocked(sent)).toBe(true);
    expect(isInvoiceLocked({ ...draft, status: 'sent' })).toBe(true); // the old admin screen sends lowercase
    expect(isInvoiceLocked({ ...draft, issuedAt: '2026-12-06T00:00:00Z' })).toBe(true);
    expect(isInvoiceLocked(fromQuote)).toBe(true);
    expect(isInvoiceLocked({ ...draft, confirmationId: 'c1' })).toBe(true);
    expect(isInvoiceFinal(fromQuote)).toBe(false); // locked, but not yet issued
  });

  test('a draft can be edited and deleted', () => {
    expect(checkInvoiceEdit(draft, { fields: ['total', 'clientName'], replacesItems: true })).toBeNull();
    expect(checkInvoiceDelete(draft)).toBeNull();
  });

  test('an issued invoice: no change to what it says, no new lines, never deleted', () => {
    expect(checkInvoiceEdit(sent, { fields: ['total'], replacesItems: false })).toContain('can never be changed');
    expect(checkInvoiceEdit(sent, { fields: ['notes'], replacesItems: false })).toContain('can never be changed');
    expect(checkInvoiceEdit(sent, { fields: [], replacesItems: true })).toContain('can never be changed');
    expect(checkInvoiceDelete(sent)).toContain('never be deleted');
    expect(checkInvoiceDelete(fromQuote)).toContain('never be deleted');
  });

  test('an issued invoice: money received and status forward still move; never back to draft', () => {
    expect(checkInvoiceEdit(sent, { fields: ['amountPaid'], replacesItems: false })).toBeNull();
    expect(checkInvoiceEdit(sent, { fields: ['status', 'amountPaid'], status: 'PAID', replacesItems: false })).toBeNull();
    expect(checkInvoiceEdit(sent, { fields: ['status'], status: 'DRAFT', replacesItems: false })).toContain('cannot go back to draft');
  });
});
