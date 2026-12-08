/// <reference types="bun-types" />
import { describe, expect, test } from 'bun:test';
import { checkCategorySelection, MAX_ADDITIONAL, MAX_CATEGORIES } from './limits';

const known = new Set(['venue', 'rooms', 'catering', 'decor', 'photo', 'dj']);

describe('category limit — 4 in total, including the main one (decision 8)', () => {
  test('the configured value', () => {
    expect(MAX_CATEGORIES).toBe(4);
    expect(MAX_ADDITIONAL).toBe(3);
  });

  test('a main category is required and must exist', () => {
    expect(checkCategorySelection({ primary: '', additional: [] }, known).ok).toBe(false);
    expect(checkCategorySelection({ primary: 'nope', additional: [] }, known).ok).toBe(false);
  });

  test('main + 3 more is fine; duplicates, blanks and the main one repeated are dropped', () => {
    const r = checkCategorySelection({ primary: 'venue', additional: ['rooms', 'venue', 'rooms', ' ', 'catering', 'decor'] }, known);
    expect(r).toEqual({ ok: true, primary: 'venue', additional: ['rooms', 'catering', 'decor'], overLimit: false, reason: null });
  });

  test('a vendor cannot go past 4; an unknown extra category is refused', () => {
    const five = checkCategorySelection({ primary: 'venue', additional: ['rooms', 'catering', 'decor', 'photo'] }, known);
    expect(five.ok ? '' : five.error).toContain('up to 4');
    expect(checkCategorySelection({ primary: 'venue', additional: ['made-up'] }, known).ok).toBe(false);
  });

  test('an admin may go past it only with a reason', () => {
    const five = { primary: 'venue', additional: ['rooms', 'catering', 'decor', 'photo'] };
    expect(checkCategorySelection(five, known, { admin: true }).ok).toBe(false);
    expect(checkCategorySelection(five, known, { admin: true, reason: 'x' }).ok).toBe(false);
    expect(checkCategorySelection(five, known, { admin: true, reason: 'Full-service wedding resort' })).toMatchObject({ ok: true, overLimit: true, reason: 'Full-service wedding resort' });
  });
});
