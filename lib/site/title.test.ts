import { expect, test } from 'bun:test';
import { withoutSiteName } from './title';

test('a trailing site name is taken off once; other titles are left alone', () => {
  expect(withoutSiteName('Best Banquet Hall in Patna — 2025 | ShaadiShopping')).toBe('Best Banquet Hall in Patna — 2025');
  expect(withoutSiteName('Plan your wedding - Shaadi Shopping')).toBe('Plan your wedding');
  expect(withoutSiteName('Banquet Halls in Danapur, Patna')).toBe('Banquet Halls in Danapur, Patna');
  expect(withoutSiteName('ShaadiShopping guide to Patna')).toBe('ShaadiShopping guide to Patna');
});
