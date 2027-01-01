/// <reference types="bun-types" />
import { describe, test, expect } from 'bun:test';
import { venueCityCrumb } from './cityCrumb';

describe('venue page breadcrumb', () => {
  test('Patna and Bihar cities link to their own venue list', () => {
    expect(venueCityCrumb('Patna')).toEqual({ label: 'Venues in Patna', href: '/cities/patna/venue' });
    expect(venueCityCrumb(' gaya ')).toEqual({ label: 'Venues in Gaya', href: '/cities/gaya/venue' });
  });
  test('a city without a real list page gets no middle crumb (never "Venues in Patna"); a Jaipur venue links to Jaipur', () => {
    expect(venueCityCrumb('Jaipur')).toEqual({ label: 'Venues in Jaipur', href: '/cities/jaipur/venue' });
    expect(venueCityCrumb('Nowhere')).toBeNull();
    expect(venueCityCrumb('')).toBeNull();
  });
});
