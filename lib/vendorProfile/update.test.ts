/// <reference types="bun-types" />
import { describe, expect, test } from 'bun:test';
import { changesOf, checkUpdate, type Current } from './update';

const rows = [{ id: 'row-c', slug: 'catering', name: 'Catering', packageIds: ['pk-1'] }];
const none = () => false;
const cur: Current = {
  profile: { name: 'DBTEST Caterers', description: 'Old about', address: '', city: 'Patna' },
  categories: [{ id: 'row-c', name: 'Catering', pricing: { priceType: 'FIXED', priceUnit: 'PER_PLATE', priceFrom: 700, priceTo: null }, packages: [{ id: 'pk-1', name: 'Silver', price: 700 }], answers: null }],
  spaces: [{ id: 'h1', publicName: 'Royal Hall', seatedCapacity: 300, floatingCapacity: null, showPublicly: true }],
  rooms: [],
};

describe('vendor update requests (PR 8)', () => {
  test('keeps only what may be proposed; package ids only from that category; at least one change', () => {
    const r = checkUpdate({ profile: { name: ' DBTEST  New ', description: 'New about' }, categories: { 'row-c': { pricing: { priceType: 'FIXED', priceUnit: 'PER_PLATE', priceFrom: 800 }, packages: [{ id: 'pk-1', name: 'Silver', price: 800, unit: 'PER_PLATE' }, { id: 'someone-elses', name: 'Gold', price: 1200, unit: 'PER_PLATE' }] } } }, rows, false, none);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.profile).toEqual({ name: 'DBTEST New', description: 'New about' });
    expect(r.value.categories!['row-c'].packages.map((p) => p.id)).toEqual(['pk-1', null]);
    expect(checkUpdate({}, rows, false, none)).toEqual({ ok: false, error: 'Nothing was changed.' });
  });

  test('refuses a category the listing does not have, a venue section on a non-venue, a bad price or answer', () => {
    const pricing = { priceType: 'FIXED', priceUnit: 'PER_PLATE', priceFrom: 800 };
    expect(checkUpdate({ categories: { other: { pricing } } }, rows, false, none).ok).toBe(false);
    expect(checkUpdate({ venue: { spaces: [{ name: 'Hall' }] } }, rows, false, none)).toEqual({ ok: false, error: 'This listing is not a venue.' });
    expect(checkUpdate({ categories: { 'row-c': { pricing: { priceType: 'FIXED', priceFrom: 800 } } } }, rows, false, none).ok).toBe(false);
    expect(checkUpdate({ categories: { 'row-c': { pricing, answers: { cuisines: ['Martian'] } } } }, rows, false, none).ok).toBe(false);
    expect(checkUpdate({ profile: { name: 'x' } }, rows, false, none).ok).toBe(false);
  });

  test('the team reads only what changes', () => {
    const r = checkUpdate({ profile: { name: 'DBTEST Caterers', description: 'New about' }, categories: { 'row-c': { pricing: { priceType: 'FIXED', priceUnit: 'PER_PLATE', priceFrom: 800 }, packages: [{ name: 'Gold', price: 1200, unit: 'PER_PLATE' }] } } }, rows, false, none);
    if (!r.ok) throw new Error(r.error);
    const lines = changesOf(r.value, cur);
    expect(lines).toContain('About: rewritten');
    expect(lines.some((l) => l.startsWith('Name'))).toBe(false);
    expect(lines).toContain('Catering price: ₹700 per plate → ₹800 per plate');
    expect(lines).toContain('Catering packages added: Gold');
    expect(lines).toContain('Catering packages removed: Silver');
  });

  test('a public hall rename on a venue is shown as such', () => {
    const r = checkUpdate({ venue: { property: { propertyType: 'BANQUET' }, spaces: [{ id: 'h1', name: 'Grand Hall', kind: 'HALL', seatedCapacity: 300 }] } }, rows, true, none);
    if (!r.ok) throw new Error(r.error);
    expect(changesOf(r.value, cur)).toContain('Public hall name: “Royal Hall” → “Grand Hall”');
  });

  test('property and same-day lines appear only when they differ from the live listing', () => {
    const r = checkUpdate({ venue: { property: { propertyType: 'BANQUET' }, spaces: [{ id: 'h1', name: 'Royal Hall', kind: 'HALL', seatedCapacity: 300 }] } }, rows, true, none);
    if (!r.ok) throw new Error(r.error);
    const live = { ...cur, property: { ...r.value.venue!.property }, sameDay: { ...r.value.venue!.sameDay } };
    expect(changesOf(r.value, live)).toEqual([]);
    expect(changesOf(r.value, { ...live, property: { ...live.property, propertyType: 'HOTEL_BANQUET' } })).toEqual(['Property details changed (type, facilities, parking or rules)']);
  });
});

describe('the Google Maps link in a reviewed change (9 Dec 2026)', () => {
  test('a Google Maps link is accepted and reads as one line for the team', () => {
    const r = checkUpdate({ profile: { mapLink: ' https://maps.app.goo.gl/AbC ' } }, rows, false, none);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.profile?.mapLink).toBe('https://maps.app.goo.gl/AbC');
    expect(changesOf(r.value, cur)).toEqual(['Google Maps link: set to a new link']);
  });
  test('any other address is refused; the same link is not a change', () => {
    expect(checkUpdate({ profile: { mapLink: 'https://evil.example/maps' } }, rows, false, none).ok).toBe(false);
    const same = checkUpdate({ profile: { mapLink: '' } }, rows, false, none);
    expect(same.ok && changesOf(same.value, cur)).toEqual([]);
  });
});

describe('the area in a reviewed change (10 Dec 2026)', () => {
  const id = '3f2b1c9e-1a2b-4c3d-8e9f-0a1b2c3d4e5f';
  const withArea: Current = { ...cur, profile: { ...cur.profile, area: { id: 'a-1', name: 'Danapur' } } };
  test('a picked area, a typed name, or none', () => {
    const picked = checkUpdate({ profile: { areaId: id } }, rows, false, none);
    expect(picked.ok && picked.value.profile?.area).toEqual({ id, name: '' });
    const typed = checkUpdate({ profile: { areaSuggestion: ' naya  tola ' } }, rows, false, none);
    expect(typed.ok && typed.value.profile?.area).toEqual({ id: null, name: 'Naya Tola' });
    const cleared = checkUpdate({ profile: { areaId: '', areaSuggestion: '' } }, rows, false, none);
    expect(cleared.ok && cleared.value.profile?.area).toEqual({ id: null, name: '' });
    expect(checkUpdate({ profile: { areaId: 'nope' } }, rows, false, none).ok).toBe(false);
    expect(checkUpdate({ profile: { areaSuggestion: 'https://x.y' } }, rows, false, none).ok).toBe(false);
  });
  test('what the team reads', () => {
    expect(changesOf({ profile: { area: { id: 'a-2', name: 'Boring Road' } } }, withArea)).toEqual(['Area: “Danapur” → “Boring Road”']);
    expect(changesOf({ profile: { area: { id: null, name: 'Naya Tola' } } }, withArea)).toEqual(['Area: “Danapur” → “Naya Tola (typed: not in the list yet)”']);
    expect(changesOf({ profile: { area: { id: null, name: '' } } }, withArea)).toEqual(['Area: “Danapur” → “—”']);
  });
  test('no change, no line', () => {
    expect(changesOf({ profile: { area: { id: 'a-1', name: 'Danapur' } } }, withArea)).toEqual([]);
    expect(changesOf({ profile: { area: { id: null, name: 'danapur' } } }, withArea)).toEqual([]);
    expect(changesOf({ profile: { area: { id: null, name: '' } } }, cur)).toEqual([]);
  });
});
