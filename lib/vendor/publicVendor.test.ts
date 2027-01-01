/// <reference types="bun-types" />
import { describe, test, expect } from 'bun:test';
import { toPublicVendor } from './publicVendor';
import { toLegacyVendor } from '@/lib/serializers/vendor';

const row = {
  id: 'uuid-1',
  legacyMongoId: 'mongo-1',
  slug: 'a-venue',
  name: 'A Venue',
  ownerName: 'Owner',
  ownerPhone: '+919800000000',
  ownerEmail: 'owner@example.com',
  categoryId: 'cat-1',
  city: 'Patna',
  address: 'Some road',
  mapEmbedUrl: '',
  priceMin: 100,
  priceMax: 200,
  priceUnit: 'PER_PLATE',
  rating: 4.5,
  reviewCount: 3,
  image: 'https://example.com/a.jpg',
  images: ['https://example.com/a.jpg'],
  virtualTourVideo: '',
  description: 'About',
  features: ['Hall capacity: 300 seated / 500 max'],
  isFeatured: false,
  sortOrder: 4,
  status: 'PUBLISHED',
  guestCapacity: 500,
  venueType: 'Banquet',
  area: 'Boring Road',
  defaultTerms: 'Our private quotation terms',
  createdAt: new Date('2026-01-01'),
  updatedAt: new Date('2026-01-02'),
  packages: [{ id: 'p1', legacyMongoId: 'm', vendorId: 'uuid-1', name: 'Gold', description: 'd', price: 900, features: [], isPopular: true, isPerPlate: true, image: '' }],
  faqs: [{ id: 'f1', legacyMongoId: 'm', vendorId: 'uuid-1', question: 'Parking?', answer: 'Yes' }],
  categories: [
    { isPrimary: true, position: 0, category: { slug: 'venue', name: 'Venues' } },
    { isPrimary: false, position: 1, category: { slug: 'accommodation', name: 'Accommodation' } },
  ],
};

describe('toPublicVendor — an allow-list', () => {
  test('keeps the public fields of a database row and nothing else', () => {
    const out = toPublicVendor(row) as Record<string, unknown>;
    expect(Object.keys(out).sort()).toEqual( // category: the primary one, from categories
      ['id', 'slug', 'name', 'categoryId', 'city', 'address', 'mapEmbedUrl', 'priceMin', 'priceMax', 'priceUnit', 'rating', 'reviewCount', 'image', 'images', 'virtualTourVideo', 'description', 'features', 'isFeatured', 'guestCapacity', 'venueType', 'area', 'packages', 'faqs', 'categories', 'category'].sort()
    );
    for (const hidden of ['ownerName', 'ownerPhone', 'ownerEmail', 'legacyMongoId', 'defaultTerms', 'sortOrder', 'status', 'createdAt', 'updatedAt']) expect(out).not.toHaveProperty(hidden);
  });

  test('a field added to the row later is NOT published (the reason for an allow-list)', () => {
    const out = toPublicVendor({ ...row, gstin: '10ABCDE1234F1Z5', commissionRate: 12, alternateContact: '9000000000' }) as Record<string, unknown>;
    expect(out).not.toHaveProperty('gstin');
    expect(out).not.toHaveProperty('commissionRate');
    expect(out).not.toHaveProperty('alternateContact');
  });

  test('packages and FAQs are allow-listed too', () => {
    const out = toPublicVendor({ ...row, packages: [{ ...row.packages[0], vendorPrice: 700 }] }) as { packages: Record<string, unknown>[]; faqs: Record<string, unknown>[] };
    expect(out.packages[0]).toEqual({ id: 'p1', name: 'Gold', description: 'd', price: 900, features: [], isPopular: true, isPerPlate: true, image: '' });
    expect(out.faqs[0]).toEqual({ id: 'f1', question: 'Parking?', answer: 'Yes' });
  });

  test('a full category object is reduced to id, slug and name; a slug stays a slug', () => {
    const asObject = toPublicVendor({ ...row, category: { id: 'cat-1', slug: 'venue', name: 'Venues', commissionNote: 'x' } }) as { category: unknown };
    expect(asObject.category).toEqual({ id: 'cat-1', slug: 'venue', name: 'Venues' });
    expect((toPublicVendor({ ...row, category: 'venue' }) as { category: unknown }).category).toBe('venue');
  });

  test('categories (PR 3): only slug, name and which is the main one — never who added one past the limit, or why', () => {
    const out = toPublicVendor({
      ...row,
      categories: [...row.categories, { isPrimary: false, position: 2, addedReason: 'Resort', addedByName: 'Team member', addedById: 'u1', category: { slug: 'catering', name: 'Catering', id: 'c3' } }],
    }) as { categories: Record<string, unknown>[] };
    expect(out.categories).toEqual([
      { slug: 'venue', name: 'Venues', isPrimary: true },
      { slug: 'accommodation', name: 'Accommodation', isPrimary: false },
      { slug: 'catering', name: 'Catering', isPrimary: false },
    ]);
    expect(JSON.stringify(out)).not.toContain('Resort');
    expect(JSON.stringify(out)).not.toContain('Team member');
  });

  test('does not change the original object', () => {
    const copy = structuredClone(row);
    toPublicVendor(copy);
    expect(copy.ownerPhone).toBe('+919800000000');
  });
});

describe('toLegacyVendor (the public page shape)', () => {
  test('never carries the owner’s name, phone or email', () => {
    const shaped = toLegacyVendor(row as unknown as Parameters<typeof toLegacyVendor>[0], 'venue') as unknown as Record<string, unknown>;
    expect(shaped).not.toHaveProperty('ownerName');
    expect(shaped).not.toHaveProperty('ownerPhone');
    expect(shaped).not.toHaveProperty('ownerEmail');
    expect(JSON.stringify(shaped)).not.toContain('9800000000');
  });

  test('its FAQs ({ q, a }) survive the allow-list', () => {
    const out = toPublicVendor(toLegacyVendor(row as unknown as Parameters<typeof toLegacyVendor>[0], 'venue')) as { faqs: unknown[]; id: string };
    expect(out.faqs).toEqual([{ q: 'Parking?', a: 'Yes' }]);
    expect(out.id).toBe('a-venue');
  });
});

test('a list row without its own category gets its primary one (cards and links need it)', () => {
  const row = { slug: 'x', categories: [{ isPrimary: false, category: { slug: 'dj', name: 'DJ' } }, { isPrimary: true, category: { slug: 'venue', name: 'Venues' } }] };
  expect((toPublicVendor(row as never) as unknown as { category?: string }).category).toBe('venue');
  expect('category' in toPublicVendor({ slug: 'x' } as never)).toBe(false);
});
