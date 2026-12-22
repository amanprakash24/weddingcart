/// <reference types="bun-types" />
import { beforeAll, describe, expect, test } from 'bun:test';
import { readyToApprove, reviewSections, suggestedMessage } from './review';
import { readResumeToken, resumeToken } from './resumeToken';

const cats = [{ id: 'v', slug: 'venue', name: 'Venues' }, { id: 'c', slug: 'catering', name: 'Catering' }];
const pricing = { priceType: 'ON_QUOTE', priceUnit: null, priceFrom: null, priceTo: null, included: [], notIncluded: [], extraCharges: [], customQuotes: false };
const base = {
  businessName: 'DBTEST Hall', ownerName: 'Test Owner', ownerPhone: '9876543210', city: 'Patna', address: 'Test Road, Patna', mapLink: 'https://maps.app.goo.gl/test', description: 'x'.repeat(120), categories: cats,
  categoryBlocks: {
    v: { version: 3, pricing, packages: [], venue: { property: { propertyType: 'BANQUET' }, spaces: [{ name: 'Main Hall', seatedCapacity: null, floatingCapacity: null }], rooms: [], sameDay: { weddings: null, shifts: [] } } },
    c: { version: 3, pricing, packages: [] },
  },
  media: [1, 2, 3, 4, 5, 6, 7, 8].map(() => ({ kind: 'PHOTO', status: 'APPROVED' })),
};

describe('review marks (PR 7)', () => {
  test('a hall with no capacity is Missing and named in the suggested message; optional answers never count', () => {
    const s = reviewSections(base);
    const venue = s.find((x) => x.key === 'venue')!;
    expect(venue.mark).toBe('MISSING');
    expect(venue.missing).toEqual(['the guest capacity of Main Hall']);
    expect(s.find((x) => x.key === 'categories')!.mark).toBe('COMPLETE');
    expect(s.find((x) => x.key === 'categories')!.notes.join()).toContain('optional details');
    expect(readyToApprove(s)).toBe(false);
    const msg = suggestedMessage(base, s);
    expect(msg).toContain('Namaste Test');
    expect(msg).toContain('• The guest capacity of Main Hall');
  });

  test('a category without a price is Missing; fewer than 3 photos is Missing; 3–7 or waiting photos are Check', () => {
    const s = reviewSections({ ...base, categoryBlocks: {}, media: [{ kind: 'PHOTO', status: 'APPROVED' }, { kind: 'PHOTO', status: 'REJECTED' }] });
    expect(s.find((x) => x.key === 'categories')!.missing).toEqual(['your price for Venues', 'your price for Catering']);
    expect(s.find((x) => x.key === 'photos')!.mark).toBe('MISSING');
    const four = reviewSections({ ...base, media: [1, 2, 3, 4].map(() => ({ kind: 'PHOTO', status: 'PENDING' })) });
    const photos = four.find((x) => x.key === 'photos')!;
    expect(photos.mark).toBe('CHECK');
    expect(photos.check.join(' ')).toContain('waiting for your decision');
  });

  test('a complete registration: nothing missing, and the message says so', () => {
    const blocks = { ...base.categoryBlocks, v: { ...base.categoryBlocks.v, venue: { ...base.categoryBlocks.v.venue, spaces: [{ name: 'Main Hall', seatedCapacity: 300, floatingCapacity: null }] } } };
    const s = reviewSections({ ...base, categoryBlocks: blocks });
    expect(s.every((x) => x.mark === 'COMPLETE')).toBe(true);
    expect(readyToApprove(s)).toBe(true);
    expect(suggestedMessage(base, s)).toContain('looks complete');
  });

  test('a short description and an odd mobile are for the team to check, not the vendor', () => {
    const s = reviewSections({ ...base, description: 'Short.', ownerPhone: '12345' });
    const b = s.find((x) => x.key === 'business')!;
    expect(b.mark).toBe('CHECK');
    expect(b.missing).toEqual([]);
  });
});

describe('the vendor link (PR 7)', () => {
  beforeAll(() => { process.env.NEXTAUTH_SECRET ||= 'unit-test-secret'; });

  test('signed for one application and request; refused when changed or expired', () => {
    const at = new Date();
    const t = resumeToken('app-1', 'evt-1', at);
    expect(readResumeToken(t)).toMatchObject({ applicationId: 'app-1', eventId: 'evt-1' });
    const [p, sig] = t.split('.');
    const forged = Buffer.from(Buffer.from(p, 'base64url').toString().replace('app-1', 'app-2')).toString('base64url');
    expect(readResumeToken(`${forged}.${sig}`)).toBeNull();
    expect(readResumeToken(`${p}.${sig.slice(0, -2)}${sig.endsWith('AA') ? 'BB' : 'AA'}`)).toBeNull(); // always a different signature (it ended in AA once: flaky)
    expect(readResumeToken('nonsense')).toBeNull();
    expect(readResumeToken(t, new Date(at.getTime() + 15 * 86_400_000))).toBeNull();
    expect(readResumeToken(t, new Date(at.getTime() + 13 * 86_400_000))).not.toBeNull();
  });
});

describe('venue address and map link (9 Dec 2026)', () => {
  test('a venue without an address is missing it; without a map link it is for the team to check', () => {
    const noAddress = reviewSections({ ...base, address: '' }).find((s) => s.key === 'business')!;
    expect(noAddress.missing).toContain('the full address');
    const noLink = reviewSections({ ...base, mapLink: '' }).find((s) => s.key === 'business')!;
    expect(noLink.missing).not.toContain('the full address');
    expect(noLink.check.join(' ')).toContain('No Google Maps link');
  });
});
