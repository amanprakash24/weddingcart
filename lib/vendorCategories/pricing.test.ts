/// <reference types="bun-types" />
import { describe, expect, test } from 'bun:test';
import { checkPackages, checkPricing, listingPriceCopy, packagePriceLine, priceLine, unitsFor, DEFAULT_UNITS, MAX_PACKAGES } from './pricing';
import { BLOCK_VERSION, blockFor, checkCategoryBlocks, keepBlocks } from './blocks';

const own = (u: string) => u.startsWith('https://res.cloudinary.com/ours/');

describe('category pricing (PR 4)', () => {
  test('each category offers only its own units; unknown categories get the general ones', () => {
    expect(unitsFor('accommodation')).toEqual(['PER_ROOM_NIGHT', 'COMPLIMENTARY']);
    expect(unitsFor('venue')).toContain('PER_PLATE');
    expect(unitsFor('made-up')).toEqual(DEFAULT_UNITS);
    const r = checkPricing('accommodation', 'Accommodation', { priceType: 'FIXED', priceUnit: 'PER_PLATE', priceFrom: 3000 });
    expect(r.ok ? '' : r.error).toContain('does not fit');
  });

  test('a number always has a unit; a quotation never has a number', () => {
    expect(checkPricing('catering', 'Catering', { priceType: 'FIXED', priceFrom: 850 }).ok).toBe(false);
    expect(checkPricing('catering', 'Catering', { priceType: 'ON_QUOTE', priceUnit: 'PER_PLATE', priceFrom: 850 })).toMatchObject({ ok: true, value: { priceType: 'ON_QUOTE', priceUnit: null, priceFrom: null, priceTo: null, customQuotes: true } });
    expect(checkPricing('catering', 'Catering', {}).ok).toBe(false);
  });

  test('whole rupees only, 0 or more; a range top is never below its start', () => {
    expect(checkPricing('catering', 'Catering', { priceType: 'FIXED', priceUnit: 'PER_PLATE', priceFrom: -1 }).ok).toBe(false);
    expect(checkPricing('catering', 'Catering', { priceType: 'FIXED', priceUnit: 'PER_PLATE', priceFrom: 850.5 }).ok).toBe(false);
    expect(checkPricing('catering', 'Catering', { priceType: 'FIXED', priceUnit: 'PER_PLATE', priceFrom: '₹1,250' })).toMatchObject({ ok: true, value: { priceFrom: 1250 } });
    const bad = checkPricing('venue', 'Venues', { priceType: 'RANGE', priceUnit: 'PER_EVENT', priceFrom: 250000, priceTo: 150000 });
    expect(bad.ok ? '' : bad.error).toContain('cannot be below');
    expect(checkPricing('venue', 'Venues', { priceType: 'RANGE', priceUnit: 'PER_EVENT', priceFrom: 150000 }).ok).toBe(false);
  });

  test('complimentary rooms carry ₹0 and read "Complimentary"', () => {
    const r = checkPricing('accommodation', 'Accommodation', { priceType: 'FIXED', priceUnit: 'COMPLIMENTARY', priceFrom: 5000 });
    expect(r).toMatchObject({ ok: true, value: { priceFrom: 0, priceUnit: 'COMPLIMENTARY' } });
    expect(priceLine(r.ok ? r.value : null)).toBe('Complimentary');
  });

  test('what couples read', () => {
    expect(priceLine({ priceType: 'FIXED', priceUnit: 'PER_PLATE', priceFrom: 850, priceTo: null })).toBe('₹850 per plate');
    expect(priceLine({ priceType: 'STARTING_FROM', priceUnit: 'PER_ROOM_NIGHT', priceFrom: 3500, priceTo: null })).toBe('From ₹3,500 per room per night');
    expect(priceLine({ priceType: 'RANGE', priceUnit: 'PER_EVENT', priceFrom: 150000, priceTo: 250000 })).toBe('₹1,50,000 – ₹2,50,000 per event');
    expect(priceLine({ priceType: 'ON_QUOTE', priceUnit: null, priceFrom: null, priceTo: null })).toBe('Contact for a customised quotation');
    expect(priceLine({ priceType: null, priceUnit: null, priceFrom: null, priceTo: null })).toBeNull();
    expect(packagePriceLine({ price: 900, unit: null, isPerPlate: true })).toBe('₹900 per plate');
  });

  test('lists are trimmed, de-duplicated and limited', () => {
    const r = checkPricing('venue', 'Venues', { priceType: 'FIXED', priceUnit: 'PER_DAY', priceFrom: 1, included: [' Parking ', 'Parking', '', 'Power  backup'] });
    expect(r.ok && r.value.included).toEqual(['Parking', 'Power backup']);
    expect(checkPricing('venue', 'Venues', { priceType: 'FIXED', priceUnit: 'PER_DAY', priceFrom: 1, included: Array.from({ length: 16 }, (_, i) => `x${i}`) }).ok).toBe(false);
  });

  test('packages: named, priced, a fitting unit, our own photo only, at most 6', () => {
    expect(checkPackages('catering', 'Catering', [{ name: 'Veg standard', price: 850, unit: 'PER_PLATE' }], own)).toMatchObject({ ok: true, value: [{ name: 'Veg standard', price: 850, unit: 'PER_PLATE' }] });
    expect(checkPackages('catering', 'Catering', [{ name: '', price: 1 }], own)).toEqual({ ok: true, value: [] });
    expect(checkPackages('catering', 'Catering', [{ name: 'X1', price: '' }], own).ok).toBe(false);
    expect(checkPackages('catering', 'Catering', [{ name: 'X1', price: 1, unit: 'PER_KM' }], own).ok).toBe(false);
    expect(checkPackages('catering', 'Catering', [{ name: 'X1', price: 1, image: 'https://elsewhere.example/a.jpg' }], own).ok).toBe(false);
    expect(checkPackages('catering', 'Catering', Array.from({ length: MAX_PACKAGES + 1 }, (_, i) => ({ name: `P${i}`, price: 1 })), own).ok).toBe(false);
  });

  test("the listing's copy of the main category's price", () => {
    expect(listingPriceCopy({ priceType: 'RANGE', priceUnit: 'PER_EVENT', priceFrom: 100, priceTo: 200 })).toEqual({ priceMin: 100, priceMax: 200, priceUnit: 'PER_EVENT' });
    expect(listingPriceCopy({ priceType: 'FIXED', priceUnit: 'PER_PLATE', priceFrom: 850, priceTo: null })).toEqual({ priceMin: 850, priceMax: 850, priceUnit: 'PER_PLATE' });
    expect(listingPriceCopy({ priceType: 'ON_QUOTE', priceUnit: null, priceFrom: null, priceTo: null })).toBeNull();
    expect(listingPriceCopy(null)).toBeNull();
  });
});

describe('registration blocks (PR 4)', () => {
  const chosen = [{ id: 'c1', slug: 'catering', name: 'Catering' }, { id: 'c2', slug: 'accommodation', name: 'Accommodation' }];
  test('none sent = an older form: accepted, no prices', () => {
    expect(checkCategoryBlocks(undefined, chosen, own)).toEqual({ ok: true, value: null });
  });
  test('every chosen category needs a price; a block for another category is refused', () => {
    const one = checkCategoryBlocks({ c1: { pricing: { priceType: 'ON_QUOTE' } } }, chosen, own);
    expect(one.ok ? '' : one.error).toContain('Accommodation');
    const stray = checkCategoryBlocks({ c1: { pricing: { priceType: 'ON_QUOTE' } }, c2: { pricing: { priceType: 'ON_QUOTE' } }, c9: {} }, chosen, own);
    expect(stray.ok).toBe(false);
  });
  test('stored with a version; kept or dropped when the team changes categories', () => {
    const r = checkCategoryBlocks({ c1: { pricing: { priceType: 'FIXED', priceUnit: 'PER_PLATE', priceFrom: 900 } }, c2: { pricing: { priceType: 'FIXED', priceUnit: 'COMPLIMENTARY' } } }, chosen, own);
    expect(r.ok).toBe(true);
    const blocks = r.ok ? r.value : null;
    expect(blockFor(blocks, 'c1')).toMatchObject({ version: BLOCK_VERSION, pricing: { priceFrom: 900 } });
    expect(Object.keys(keepBlocks(blocks, ['c2', 'c3']) ?? {})).toEqual(['c2']);
    expect(keepBlocks(blocks, ['c3'])).toBeNull();
    expect(blockFor(null, 'c1')).toBeNull();
  });
});
