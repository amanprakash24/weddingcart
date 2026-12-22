/// <reference types="bun-types" />
import { describe, expect, test } from 'bun:test';
import { checkCancelReason, checkVendorJob, jobCost, jobStanding } from './vendorJob';

describe('checkVendorJob', () => {
  test('a vendor, a service and what the venue pays; function and customer price optional', () => {
    expect(checkVendorJob({ vendorId: ' v1 ', weddingEventId: '', service: ' Photography ', pay: '25,000' })).toEqual({
      ok: true,
      value: { vendorId: 'v1', weddingEventId: null, service: 'Photography', description: null, pay: 25000, charge: null },
    });
    expect(checkVendorJob({ vendorId: 'v1', weddingEventId: 'e1', service: 'DJ', description: '  4 hours,  2 speakers ', pay: 12000, charge: '₹15,000' })).toEqual({
      ok: true,
      value: { vendorId: 'v1', weddingEventId: 'e1', service: 'DJ', description: '4 hours, 2 speakers', pay: 12000, charge: 15000 },
    });
  });
  test('missing or bad fields are named', () => {
    const r = checkVendorJob({ pay: '12.5', charge: '0' });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(Object.keys(r.errors).sort()).toEqual(['charge', 'pay', 'service', 'vendorId']);
    const none = checkVendorJob({ vendorId: 'v', service: 'DJ', pay: '' });
    expect(none.ok).toBe(false);
    if (!none.ok) expect(none.errors.pay).toBe('Enter what you pay the vendor');
    const big = checkVendorJob({ vendorId: 'v', service: 'DJ', pay: 20_000_000 });
    expect(big.ok).toBe(false);
  });
});

test('a cancel needs a reason', () => {
  expect(checkCancelReason('  no  ').ok).toBe(false);
  expect(checkCancelReason(' Couple changed  the date ')).toEqual({ ok: true, value: 'Couple changed the date' });
});

test('where a job stands', () => {
  expect(jobStanding('PENDING_VENDOR_CONFIRMATION', false)).toBe('WAITING');
  expect(jobStanding('CONFIRMED', false)).toBe('CONFIRMED');
  expect(jobStanding('CONFIRMED', true)).toBe('DONE_BY_VENDOR');
  expect(jobStanding('COMPLETED', true)).toBe('COMPLETED');
  expect(jobStanding('DECLINED', false)).toBe('DECLINED');
  expect(jobStanding('CANCELLED', false)).toBe('CANCELLED');
});

test('a job costs the event only once confirmed — or what was already paid on it', () => {
  expect(jobCost({ status: 'PENDING_VENDOR_CONFIRMATION', payable: 20000, paid: 0 })).toEqual({ cost: 0, paid: 0, owed: 0 });
  expect(jobCost({ status: 'CONFIRMED', payable: 20000, paid: 5000 })).toEqual({ cost: 20000, paid: 5000, owed: 15000 });
  expect(jobCost({ status: 'COMPLETED', payable: 20000, paid: 20000 })).toEqual({ cost: 20000, paid: 20000, owed: 0 });
  expect(jobCost({ status: 'CANCELLED', payable: 20000, paid: 3000 })).toEqual({ cost: 3000, paid: 3000, owed: 0 });
});
