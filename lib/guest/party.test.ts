import { expect, test } from 'bun:test';
import { partySize, partyWords, stepCount } from './party';

test('party size counts the guest, adults and children', () => {
  expect(partySize({ accompanyingGuests: 0 })).toBe(1);
  expect(partySize({ accompanyingGuests: 1, childrenCount: 2 })).toBe(4);
  expect(partySize({ accompanyingGuests: 2, childrenCount: null })).toBe(3); // older rows: no children count
});

test('words', () => {
  expect(partyWords({ accompanyingGuests: 0, childrenCount: 0 })).toBe('');
  expect(partyWords({ accompanyingGuests: 1, childrenCount: 0 })).toBe('+1 adult');
  expect(partyWords({ accompanyingGuests: 0, childrenCount: 1 })).toBe('+1 child');
  expect(partyWords({ accompanyingGuests: 2, childrenCount: 3 })).toBe('+2 adults, 3 children');
});

test('counters stay within 0..20', () => {
  expect(stepCount(0, -1)).toBe(0);
  expect(stepCount(20, 1)).toBe(20);
  expect(stepCount(2, 1)).toBe(3);
  expect(stepCount(Number.NaN, 1)).toBe(1);
});
