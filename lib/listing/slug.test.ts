import { expect, test } from 'bun:test';
import { checkSlug, toSlug } from './slug';

test('typed names become clean web addresses', () => {
  expect(toSlug('Imperial Garden Patna')).toBe('imperial-garden-patna');
  expect(toSlug('  7 Vachan, Saguna Mor!! ')).toBe('7-vachan-saguna-mor');
  expect(toSlug('Café & Lawns')).toBe('cafe-and-lawns');
  expect(toSlug('a'.repeat(100)).length).toBe(80);
});

test('too short or empty is refused', () => {
  expect(checkSlug('')).toEqual({ ok: false, error: 'Type the new web address.' });
  expect(checkSlug('a!')).toMatchObject({ ok: false });
  expect(checkSlug(5)).toMatchObject({ ok: false });
  expect(checkSlug('Imperial Garden')).toEqual({ ok: true, slug: 'imperial-garden' });
});
