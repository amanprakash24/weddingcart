import { expect, test } from 'bun:test';
import { indexableCityCategories, MIN_LISTINGS_TO_INDEX } from './categoryIndexing';

test('a city + category is indexable only with enough different published listings', () => {
  expect(MIN_LISTINGS_TO_INDEX).toBe(3);
  const rows = [
    { vendorId: 'a', city: 'Patna', categorySlug: 'venue' },
    { vendorId: 'b', city: 'Patna', categorySlug: 'venue' },
    { vendorId: 'c', city: 'patna ', categorySlug: 'venue' },
    { vendorId: 'a', city: 'Patna', categorySlug: 'dj' },
    { vendorId: 'a', city: 'Patna', categorySlug: 'dj' },
    { vendorId: 'b', city: 'Patna', categorySlug: 'dj' },
  ];
  const ok = indexableCityCategories(rows);
  expect(ok('Patna', 'venue')).toBe(true);
  expect(ok('Patna', 'dj')).toBe(false); // the same listing twice counts once
  expect(ok('Gaya', 'venue')).toBe(false);
});
