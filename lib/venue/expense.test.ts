/// <reference types="bun-types" />
import { describe, expect, test } from 'bun:test';
import {
  expenseTotals,
  isDay,
  istToday,
  monthLabel,
  monthRange,
  rupees,
  shiftMonth,
  validateExpense,
  validateExpenseChange,
  validateReason,
  validateSupplier,
} from './expense';

const TODAY = '2026-12-13';
const good = { date: '2026-12-10', amount: '12,500', category: 'FOOD', method: 'UPI', paidTo: '  Ramesh  caterers ', note: '' };

describe('rupees', () => {
  test('whole rupees as typed', () => {
    expect(rupees('12,500')).toBe(12500);
    expect(rupees('₹ 1,00,000')).toBe(100000);
    expect(rupees(800)).toBe(800);
  });
  test('paise, words and negatives are refused', () => {
    expect(rupees('12.50')).toBeNull();
    expect(rupees(12.5)).toBeNull();
    expect(rupees('-200')).toBeNull();
    expect(rupees('abc')).toBeNull();
    expect(rupees(null)).toBeNull();
  });
});

describe('dates', () => {
  test('a real calendar day only', () => {
    expect(isDay('2026-02-28')).toBe(true);
    expect(isDay('2026-02-30')).toBe(false);
    expect(isDay('13/12/2026')).toBe(false);
  });
  test('today is India’s day, not the server’s', () => {
    // 20:00 UTC on the 13th is already the 14th in India
    expect(istToday(new Date('2026-12-13T20:00:00Z'))).toBe('2026-12-14');
  });
  test('months', () => {
    expect(monthRange('2026-02')).toEqual({ from: '2026-02-01', to: '2026-02-28' });
    expect(monthRange('2028-02')).toEqual({ from: '2028-02-01', to: '2028-02-29' });
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
    expect(monthLabel('2026-12')).toBe('December 2026');
  });
});

describe('validateExpense', () => {
  test('a good expense, tidied', () => {
    const r = validateExpense(good, TODAY);
    expect(r).toEqual({
      ok: true,
      value: { date: '2026-12-10', amount: 12500, category: 'FOOD', supplierId: null, paidTo: 'Ramesh caterers', method: 'UPI', reference: null, note: null, weddingId: null },
    });
  });
  test('with a supplier, "paid to" is not kept', () => {
    const r = validateExpense({ ...good, supplierId: 's1' }, TODAY);
    expect(r.ok && r.value.paidTo).toBeNull();
    expect(r.ok && r.value.supplierId).toBe('s1');
  });
  test('refuses a missing or zero amount, a future date, an unknown category or method', () => {
    const r = validateExpense({ ...good, amount: '0', date: '2026-12-14', category: 'PARTY', method: 'GOLD' }, TODAY);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(Object.keys(r.errors).sort()).toEqual(['amount', 'category', 'date', 'method']);
  });
  test('refuses a typing-slip amount', () => {
    const r = validateExpense({ ...good, amount: '1,00,00,001' }, TODAY);
    expect(r.ok).toBe(false);
  });
});

describe('validateExpenseChange', () => {
  test('the amount can never be changed', () => {
    const r = validateExpenseChange({ ...good, amount: 13000 }, TODAY);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.amount).toContain('cannot be changed');
  });
  test('everything else can', () => {
    const { amount: _amount, ...rest } = good;
    const r = validateExpenseChange({ ...rest, category: 'DECORATION', weddingId: 'w1' }, TODAY);
    expect(r.ok && r.value.category).toBe('DECORATION');
    expect(r.ok && r.value.weddingId).toBe('w1');
  });
});

describe('validateSupplier', () => {
  test('a good supplier, tidied', () => {
    expect(validateSupplier({ name: ' Gupta  Flowers ', phone: '+91 98765 43210', gstin: '10abcde1234f1z5', supplies: 'Flowers' })).toEqual({
      ok: true,
      value: { name: 'Gupta Flowers', phone: '9876543210', supplies: 'Flowers', gstin: '10ABCDE1234F1Z5', notes: null },
    });
  });
  test('needs a name; refuses a wrong mobile or GST number', () => {
    const r = validateSupplier({ name: ' ', phone: '12345', gstin: 'XYZ' });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(Object.keys(r.errors).sort()).toEqual(['gstin', 'name', 'phone']);
  });
});

test('a reversal must say why', () => {
  expect(validateReason('  ').ok).toBe(false);
  expect(validateReason('Entered twice')).toEqual({ ok: true, value: 'Entered twice' });
});

test('totals leave out reversed expenses and list the largest category first', () => {
  const t = expenseTotals([
    { amount: 5000, category: 'FOOD', reversed: false },
    { amount: 9000, category: 'DECORATION', reversed: false },
    { amount: 2000, category: 'FOOD', reversed: false },
    { amount: 50000, category: 'FOOD', reversed: true },
  ]);
  expect(t.total).toBe(16000);
  expect(t.count).toBe(3);
  expect(t.byCategory).toEqual([
    { category: 'DECORATION', label: 'Decoration', amount: 9000 },
    { category: 'FOOD', label: 'Food & catering', amount: 7000 },
  ]);
});
