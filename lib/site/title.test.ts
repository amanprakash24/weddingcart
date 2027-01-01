import { expect, test } from 'bun:test';
import { searchTitle, withoutPastYear, withoutSiteName } from './title';

test('a trailing site name is taken off once; other titles are left alone', () => {
  expect(withoutSiteName('Best Banquet Hall in Patna — 2025 | ShaadiShopping')).toBe('Best Banquet Hall in Patna — 2025');
  expect(withoutSiteName('Plan your wedding - Shaadi Shopping')).toBe('Plan your wedding');
  expect(withoutSiteName('Banquet Halls in Danapur, Patna')).toBe('Banquet Halls in Danapur, Patna');
  expect(withoutSiteName('ShaadiShopping guide to Patna')).toBe('ShaadiShopping guide to Patna');
});

test('a past year is left out of a title, and no other year is claimed', () => {
  const now = new Date('2027-01-01T12:00:00Z');
  const t = (x: string) => withoutPastYear(x, now);
  expect(t('Best Banquet Halls in Patna — Top Wedding & Marriage Halls 2025')).toBe('Best Banquet Halls in Patna — Top Wedding & Marriage Halls');
  expect(t('Wedding Cost in Patna, Bihar 2025 — Complete Budget Breakdown')).toBe('Wedding Cost in Patna, Bihar — Complete Budget Breakdown');
  expect(t('Budget Wedding in Patna Under ₹10 Lakh — Complete 2025 Guide')).toBe('Budget Wedding in Patna Under ₹10 Lakh — Complete Guide');
  expect(t('Best Banquet Hall in Patna for Wedding & Events — 2025')).toBe('Best Banquet Hall in Patna for Wedding & Events');
  expect(t('Banquet Hall in Digha, Patna (2025 Guide)')).toBe('Banquet Hall in Digha, Patna (Guide)');
  expect(t('Compare & Book Top Halls (2025)')).toBe('Compare & Book Top Halls');
});

test('years the post is about, and the current year, stay', () => {
  const now = new Date('2027-01-01T12:00:00Z');
  for (const x of ['Auspicious Wedding Dates Bihar 2026 & 2027', 'Auspicious Wedding Dates Bihar 2025–2026', 'Dates 2025-26', 'Wedding Cost 2027', 'Halls for 2000 guests']) expect(withoutPastYear(x, now)).toBe(x);
});

test('the site name is added only when it fits', () => {
  expect(searchTitle('Banquet Halls in Danapur')).toBe('Banquet Halls in Danapur');
  expect(searchTitle('Best Banquet Halls in Patna — Top Wedding & Marriage Halls')).toEqual({ absolute: 'Best Banquet Halls in Patna — Top Wedding & Marriage Halls' });
});
