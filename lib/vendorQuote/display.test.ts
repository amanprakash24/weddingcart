/// <reference types="bun-types" />
import { describe, expect, test } from 'bun:test';
import { showsOurRate } from './display';

// Regression (PR #284): the vendor page asked "Please give your rate" on lines the vendor had already priced, or had declined.
describe('the vendor page shows "Our rate"', () => {
  test('without a rate from us, it asks for theirs only while waiting', () => {
    expect(showsOurRate({ status: 'WAITING', ourRate: null, yourRate: null })).toBe(true); // "Please give your rate"
    expect(showsOurRate({ status: 'VENDOR_PROPOSED', ourRate: null, yourRate: 900 })).toBe(false); // only "Your rate"
    expect(showsOurRate({ status: 'DECLINED', ourRate: null, yourRate: null })).toBe(false); // declined: nothing to ask
  });
  test('a rate from us is always shown — beside theirs when they answered with their own', () => {
    expect(showsOurRate({ status: 'WAITING', ourRate: 1000, yourRate: null })).toBe(true);
    expect(showsOurRate({ status: 'VENDOR_PROPOSED', ourRate: 1000, yourRate: 1200 })).toBe(true);
    expect(showsOurRate({ status: 'WAITING', ourRate: 1100, yourRate: 1200 })).toBe(true); // our counter to their rate
    expect(showsOurRate({ status: 'DECLINED', ourRate: 1000, yourRate: null })).toBe(true);
  });
});
