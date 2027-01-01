import { expect, test } from 'bun:test';
import { indexableCities, indexableCityCategories, MIN_LISTINGS_TO_INDEX } from './categoryIndexing';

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

test('a city page outside Bihar needs three published listings of any kind', () => {
  const ok = indexableCities([{ city: 'Kolkata' }, { city: 'kolkata ' }, { city: 'Kolkata' }, { city: 'Jaipur' }]);
  expect([ok('Kolkata'), ok('Jaipur'), ok('Goa')]).toEqual([true, false, false]);
});
