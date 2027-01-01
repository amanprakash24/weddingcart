import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { listingGaps } from './complete';

const full = { priceMin: 1000, priceMax: 0, description: 'We decorate.', image: 'a.jpg', packages: [], categories: [] };

test('a listing with a price, its own description and a photo is complete', () => expect(listingGaps(full)).toEqual([]));

test('any kind of price counts, also "contact for a customised quotation"', () => {
  const none = { ...full, priceMin: 0 };
  expect(listingGaps(none)).toEqual(['a price']);
  expect(listingGaps({ ...none, priceMax: 5000 })).toEqual([]);
  expect(listingGaps({ ...none, packages: [{ price: 900 }] })).toEqual([]);
  expect(listingGaps({ ...none, categories: [{ priceType: 'ON_QUOTE' }] })).toEqual([]);
});

test('the sentence approval writes is not a description', () => {
  expect(listingGaps({ ...full, description: 'X Studio — a verified ShaadiShopping vendor.' })).toEqual(['a description']);
  expect(listingGaps({ ...full, description: '', image: '' })).toEqual(['a description', 'a photo']);
  expect(readFileSync('services/vendorApplication.service.ts', 'utf8')).toContain('— a verified ShaadiShopping vendor.`'); // the same words
});

// A public list that asks only for PUBLISHED would show incomplete listings again.
test('public lists and the sitemap use LISTED', () => {
  for (const f of ['app/sitemap.ts', 'app/vendors/page.tsx', 'app/categories/[slug]/page.tsx', 'app/cities/[city]/page.tsx', 'app/cities/[city]/[category]/page.tsx', 'app/event-planner-patna/page.tsx', 'app/event-venues-patna/page.tsx',
    'app/wedding-planning-packages-patna/page.tsx', 'app/venues/patna/bailey-road/page.tsx', 'app/venues/patna/danapur/page.tsx', 'app/venues/patna/kankarbagh/page.tsx', 'app/venues/patna/saguna-mor/page.tsx', 'app/venues/patna/lawn-wedding-venues/page.tsx', 'lib/venues/northPatna.ts']) {
    const rest = readFileSync(f, 'utf8').split('\n').filter((l) => /where|count\(/.test(l) && l.includes("status: 'PUBLISHED'") && !l.includes('blogRepository'));
    expect({ f, rest }).toEqual({ f, rest: [] });
  }
});
