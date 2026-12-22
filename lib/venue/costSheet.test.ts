/// <reference types="bun-types" />
import { describe, expect, test } from 'bun:test';
import { buildCostSheet, monthCash, validateEstimates } from './costSheet';

describe('buildCostSheet', () => {
  const sheet = buildCostSheet({
    income: { agreed: 200000, received: 50000 },
    estimates: [
      { category: 'FOOD', amount: 80000 },
      { category: 'DECORATION', amount: 30000 },
      { category: 'STAFF', amount: 10000 },
    ],
    expenses: [
      { category: 'FOOD', amount: 20000 },
      { category: 'ELECTRICITY', amount: 3000 },
    ],
    bills: [
      { category: 'FOOD', amount: 50000, paidAmount: 10000 },
      { category: 'DECORATION', amount: 35000, paidAmount: 35000 },
    ],
  });

  test('one row per category with an estimate or a cost, in the fixed order', () => {
    expect(sheet.rows.map((r) => r.category)).toEqual(['FOOD', 'DECORATION', 'STAFF', 'ELECTRICITY']);
  });
  test('actual = expenses + full bill totals; paid out and still owed split', () => {
    expect(sheet.rows[0]).toMatchObject({ label: 'Food & catering', estimate: 80000, actual: 70000, paidOut: 30000, stillOwed: 40000, over: 0 });
    expect(sheet.rows[1]).toMatchObject({ estimate: 30000, actual: 35000, over: 5000 });
    expect(sheet.rows[2]).toMatchObject({ estimate: 10000, actual: 0 });
    expect(sheet.rows[3]).toMatchObject({ estimate: null, actual: 3000, over: 0 });
  });
  test('expected cost per category is the larger of estimate and actual', () => {
    // food 80,000 + decoration 35,000 + staff 10,000 + electricity 3,000
    expect(sheet.totals).toEqual({ estimate: 120000, actual: 108000, expected: 128000, paidOut: 68000, stillOwed: 40000 });
  });
  test('result: so far, expected and cash', () => {
    expect(sheet.income).toEqual({ agreed: 200000, received: 50000, stillToCome: 150000 });
    expect(sheet.result).toEqual({ soFar: 92000, expected: 72000, cash: -18000 });
  });
  test('no agreement: costs still shown, no earning figures', () => {
    const s = buildCostSheet({ income: null, estimates: [], expenses: [{ category: 'OTHER', amount: 500 }], bills: [] });
    expect(s.result).toEqual({ soFar: null, expected: null, cash: -500 });
  });
});

test('estimates as typed: blank clears, bad amounts flagged, unknown and repeated categories ignored', () => {
  expect(validateEstimates([{ category: 'FOOD', amount: '80,000' }, { category: 'STAFF', amount: '' }, { category: 'NOPE', amount: 5 }, { category: 'FOOD', amount: 1 }])).toEqual({
    ok: true,
    value: [
      { category: 'FOOD', amount: 80000 },
      { category: 'STAFF', amount: null },
    ],
  });
  const bad = validateEstimates([{ category: 'FOOD', amount: '12.5' }]);
  expect(bad.ok).toBe(false);
});

test('the month in cash', () => {
  expect(monthCash({ moneyIn: 100000, expenses: 20000, billPayments: 30000 })).toEqual({ moneyIn: 100000, moneyOut: 50000, result: 50000 });
});

test('vendor jobs (22 Dec 2026): counted as costs, paid and owed, with no estimate of their own', () => {
  const s = buildCostSheet({ income: { agreed: 100000, received: 40000 }, estimates: [{ category: 'FOOD', amount: 30000 }], expenses: [], bills: [], vendors: { count: 2, cost: 25000, paid: 5000, owed: 20000 } });
  expect(s.vendors).toEqual({ count: 2, cost: 25000, paid: 5000, owed: 20000 });
  expect(s.totals).toEqual({ estimate: 30000, actual: 25000, expected: 55000, paidOut: 5000, stillOwed: 20000 });
  expect(s.result).toEqual({ soFar: 75000, expected: 45000, cash: 35000 });
  expect(buildCostSheet({ income: null, estimates: [], expenses: [], bills: [], vendors: { count: 0, cost: 0, paid: 0, owed: 0 } }).vendors).toBeNull();
});
