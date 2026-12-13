/// <reference types="bun-types" />
import { describe, expect, test } from 'bun:test';
import { billStanding, compareBills, toPaySummary, validateBill, validateBillPayment } from './bill';

const TODAY = '2026-12-13';
const good = { supplierId: 's1', billNumber: ' GF/221 ', billDate: '2026-12-01', dueDate: '2026-12-20', amount: '11,800', gstAmount: '1,800', category: 'DECORATION' };

describe('validateBill', () => {
  test('a good bill, tidied', () => {
    expect(validateBill(good, TODAY)).toEqual({
      ok: true,
      value: { supplierId: 's1', billNumber: 'GF/221', billDate: '2026-12-01', dueDate: '2026-12-20', amount: 11800, gstAmount: 1800, category: 'DECORATION', weddingId: null, note: null },
    });
  });
  test('GST and due date are optional', () => {
    const r = validateBill({ ...good, gstAmount: '', dueDate: '' }, TODAY);
    expect(r.ok && r.value.gstAmount).toBeNull();
    expect(r.ok && r.value.dueDate).toBeNull();
  });
  test('refuses: no supplier, future bill date, due before the bill, GST above the total, unknown category', () => {
    const r = validateBill({ ...good, supplierId: '', billDate: '2026-12-14', dueDate: '2026-12-10', gstAmount: '20000', category: 'X' }, TODAY);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(Object.keys(r.errors).sort()).toEqual(['billDate', 'category', 'dueDate', 'gstAmount', 'supplierId']);
    const r2 = validateBill({ ...good, dueDate: '2026-11-30' }, TODAY);
    expect(!r2.ok && r2.errors.dueDate).toBeTruthy();
    const r3 = validateBill({ ...good, gstAmount: '12000' }, TODAY);
    expect(!r3.ok && r3.errors.gstAmount).toBeTruthy();
  });
});

describe('validateBillPayment', () => {
  const ctx = { today: TODAY, billDate: '2026-12-01', owed: 5000 };
  test('a payment within what is owed', () => {
    expect(validateBillPayment({ date: TODAY, amount: '5,000', method: 'UPI' }, ctx)).toEqual({ ok: true, value: { date: TODAY, amount: 5000, method: 'UPI', reference: null, note: null } });
  });
  test('never more than is still owed', () => {
    const r = validateBillPayment({ date: TODAY, amount: 5001, method: 'UPI' }, ctx);
    expect(!r.ok && r.errors.amount).toBe('Only ₹5,000 is still owed on this bill');
  });
});

describe('billStanding', () => {
  test('not paid, part paid, paid, cancelled', () => {
    expect(billStanding({ amount: 100, paidAmount: 0, cancelled: false, dueDate: null }, TODAY).state).toBe('UNPAID');
    expect(billStanding({ amount: 100, paidAmount: 40, cancelled: false, dueDate: null }, TODAY)).toMatchObject({ state: 'PART_PAID', owed: 60 });
    expect(billStanding({ amount: 100, paidAmount: 100, cancelled: false, dueDate: '2026-12-01' }, TODAY)).toMatchObject({ state: 'PAID', owed: 0, overdue: false });
    expect(billStanding({ amount: 100, paidAmount: 0, cancelled: true, dueDate: '2026-12-01' }, TODAY)).toMatchObject({ state: 'CANCELLED', owed: 0, overdue: false });
  });
  test('overdue and due soon', () => {
    expect(billStanding({ amount: 100, paidAmount: 0, cancelled: false, dueDate: '2026-12-10' }, TODAY)).toMatchObject({ overdue: true, dueSoon: false, daysLate: 3 });
    expect(billStanding({ amount: 100, paidAmount: 0, cancelled: false, dueDate: TODAY }, TODAY)).toMatchObject({ overdue: false, dueSoon: true });
    expect(billStanding({ amount: 100, paidAmount: 0, cancelled: false, dueDate: '2026-12-19' }, TODAY).dueSoon).toBe(true);
    expect(billStanding({ amount: 100, paidAmount: 0, cancelled: false, dueDate: '2026-12-20' }, TODAY).dueSoon).toBe(false);
  });
});

test('most urgent first, settled last', () => {
  const mk = (id: string, dueDate: string | null, paid = 0) => ({ id, dueDate, billDate: '2026-12-01', standing: billStanding({ amount: 100, paidAmount: paid, cancelled: false, dueDate }, TODAY) });
  const order = [mk('paid', '2026-12-01', 100), mk('noDue', null), mk('soon', '2026-12-15'), mk('late2', '2026-12-11'), mk('late5', '2026-12-08')].sort(compareBills).map((b) => b.id);
  expect(order).toEqual(['late5', 'late2', 'soon', 'noDue', 'paid']);
});

test('summary of what is owed', () => {
  const s = toPaySummary([
    billStanding({ amount: 1000, paidAmount: 0, cancelled: false, dueDate: '2026-12-01' }, TODAY),
    billStanding({ amount: 500, paidAmount: 200, cancelled: false, dueDate: '2026-12-15' }, TODAY),
    billStanding({ amount: 900, paidAmount: 0, cancelled: true, dueDate: '2026-12-01' }, TODAY),
  ]);
  expect(s).toEqual({ owed: 1300, overdue: 1000, overdueCount: 1, dueSoon: 300, dueSoonCount: 1 });
});
