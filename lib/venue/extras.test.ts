import { expect, test } from 'bun:test';
import { extrasMoney } from './extras';

const at = new Date('2026-12-22T06:00:00Z');
test('extras: cancelled ones count for nothing, credit lowers what is due, only real money is received', () => {
  const m = extrasMoney([
    { total: 9000, creditedAmount: 0, cancelled: false, payments: [{ amount: 4000, status: 'SUCCESS', paidAt: at, reversedAt: null }, { amount: 1000, status: 'SUCCESS', paidAt: at, reversedAt: at }, { amount: 500, status: 'FAILED', paidAt: at, reversedAt: null }] },
    { total: 5000, creditedAmount: 1000, cancelled: false, payments: [] },
    { total: 7000, creditedAmount: 0, cancelled: true, payments: [] },
  ]);
  expect(m).toMatchObject({ total: 13000, received: 4000, outstanding: 9000 });
  expect(m.payments).toHaveLength(1);
  expect(extrasMoney([])).toMatchObject({ total: 0, received: 0, outstanding: 0 });
});
