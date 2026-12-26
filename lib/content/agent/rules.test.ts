import { describe, expect, test } from 'bun:test';
import { checkCopy } from './rules';
import { PALETTES, pickLayout, pickPalette } from './design';
import { brandFor, pickTheme, THEMES } from './topics';

describe('checkCopy', () => {
  const names = ['Imperial Garden', 'Studio Click'];
  test('plain helpful text passes', () => {
    expect(checkCopy('Ask how many guests sit at one time. Winter dates go first, so visit early.', names)).toEqual([]);
  });
  test('catches names, prices, invented numbers, banned and machine-sounding words', () => {
    expect(checkCopy('Book imperial garden today', names)).toContain('names "Imperial Garden"');
    expect(checkCopy('Only ₹699 per plate', names)).toContain('mentions a price');
    expect(checkCopy('Starting at 2 lakh', names)).toContain('mentions a price');
    expect(checkCopy('Trusted by 500+ families', names).join()).toContain('cannot back up');
    expect(checkCopy('Patna’s wedding marketplace', names).join()).toContain('marketplace');
    expect(checkCopy('Elevate your celebration', names).join()).toContain('machine-written');
    expect(checkCopy('a — b — c', names)).toContain('too many long dashes');
  });
});

describe('design choice', () => {
  test('a palette not used in the last three posts', () => {
    const recent = PALETTES.slice(0, 3).map((p) => p.name);
    for (let s = 0; s < 20; s++) expect(recent).not.toContain(pickPalette(recent, s).name);
  });
  test('a layout not used in the last two posts', () => {
    expect(pickLayout('checklist', ['tips', 'quote'], 1)).toBe('checklist');
    expect(['checklist', 'tips']).not.toContain(pickLayout('checklist', ['checklist', 'tips'], 3));
  });
});

describe('topics', () => {
  test('Vivah OS on Wednesday and Saturday (India), Shaadi Shopping otherwise', () => {
    expect(brandFor(new Date('2026-12-30T03:00:00Z'))).toBe('VIVAH_OS'); // Wed
    expect(brandFor(new Date('2026-12-26T20:00:00Z'))).toBe('SHAADI_SHOPPING'); // Sun 01:30 India
    expect(brandFor(new Date('2026-12-26T10:00:00Z'))).toBe('VIVAH_OS'); // Sat
  });
  test('does not repeat a recent topic', () => {
    const ss = THEMES.filter((t) => t.brand === 'SHAADI_SHOPPING');
    const recent = ss.slice(0, 5).map((t) => t.id);
    for (let s = 0; s < 30; s++) expect(recent).not.toContain(pickTheme('SHAADI_SHOPPING', recent, s).id);
  });
});
