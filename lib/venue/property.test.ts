/// <reference types="bun-types" />
import { describe, expect, test } from 'bun:test';
import { checkVenue, roomHeading, roomLine, sameDayLine, capacityLine, missingForPage } from './property';
import { checkCategoryBlocks, spacePhotos } from '@/lib/vendorCategories/blocks';

const own = (u: string) => u.startsWith('https://res.cloudinary.com/ours/');
const hall = { name: 'Royal Hall', kind: 'HALL', seatedCapacity: 300, floatingCapacity: 500 };

describe('venue section (PR 5)', () => {
  test('a property type and at least one space with a capacity are needed', () => {
    expect(checkVenue({ spaces: [hall] }, own).ok).toBe(false);
    expect(checkVenue({ property: { propertyType: 'BANQUET' }, spaces: [] }, own).ok).toBe(false);
    expect(checkVenue({ property: { propertyType: 'BANQUET' }, spaces: [{ name: 'Lawn', kind: 'LAWN' }] }, own).ok).toBe(false);
    expect(checkVenue({ property: { propertyType: 'BANQUET' }, spaces: [hall] }, own).ok).toBe(true);
  });

  test('space names are unique (any case); photos must be our uploads; a space price follows the pricing rules', () => {
    expect(checkVenue({ property: { propertyType: 'BANQUET' }, spaces: [hall, { ...hall, name: 'royal  hall' }] }, own).ok).toBe(false);
    expect(checkVenue({ property: { propertyType: 'BANQUET' }, spaces: [{ ...hall, photos: ['https://elsewhere.example/x.jpg'] }] }, own).ok).toBe(false);
    expect(checkVenue({ property: { propertyType: 'BANQUET' }, spaces: [{ ...hall, pricing: { priceType: 'FIXED', priceUnit: 'PER_ROOM_NIGHT', priceFrom: 1 } }] }, own).ok).toBe(false);
    const ok = checkVenue({ property: { propertyType: 'BANQUET' }, spaces: [{ ...hall, pricing: { priceType: 'FIXED', priceUnit: 'PER_EVENT', priceFrom: 150000 } }] }, own);
    expect(ok.ok && ok.value.spaces[0].pricing).toMatchObject({ priceUnit: 'PER_EVENT', priceFrom: 150000 });
  });

  test('rooms: hotel rooms need a price; wedding-only complimentary rooms do not; complimentary never more than the rooms', () => {
    const base = { property: { propertyType: 'BANQUET_ROOMS' }, spaces: [hall] };
    expect(checkVenue({ ...base, rooms: [{ name: 'Deluxe', count: 16 }] }, own).ok).toBe(false);
    expect(checkVenue({ ...base, rooms: [{ name: 'Deluxe', count: 16, pricePerNight: 3500, audience: 'BOTH' }] }, own).ok).toBe(true);
    const wedding = checkVenue({ ...base, rooms: [{ name: 'Guest rooms', count: 5, audience: 'WEDDING_GUESTS', complimentary: true }] }, own);
    expect(wedding.ok).toBe(true);
    expect(checkVenue({ ...base, rooms: [{ name: 'Guest rooms', count: 5, complimentary: true, complimentaryCount: 6 }] }, own).ok).toBe(false);
  });

  test('the two test venues both fit (hotel-type; banquet with wedding-only rooms), worded for who the rooms are for', () => {
    const hotel = checkVenue({ property: { propertyType: 'HOTEL_BANQUET' }, spaces: [hall], rooms: [{ name: 'Deluxe', count: 16, pricePerNight: 3500, audience: 'BOTH' }] }, own);
    const banquet = checkVenue({ property: { propertyType: 'BANQUET_ROOMS' }, spaces: [hall], rooms: [{ name: 'Guest rooms', count: 5, audience: 'WEDDING_GUESTS', complimentary: true, complimentaryCondition: 'on the wedding day' }] }, own);
    if (!hotel.ok || !banquet.ok) throw new Error('should pass');
    expect(roomHeading(hotel.value.rooms)).toBe('Hotel rooms');
    expect(roomLine(hotel.value.rooms[0])).toBe('16 rooms. ₹3,500 per night');
    expect(roomHeading(banquet.value.rooms)).toBe('Rooms for your wedding guests');
    expect(roomLine(banquet.value.rooms[0])).toBe('5 rooms. 5 complimentary with the wedding (on the wedding day)');
  });

  test('same-day capacity is a description, never availability; pairs must name real spaces', () => {
    const r = checkVenue({ property: { propertyType: 'BANQUET' }, spaces: [hall, { name: 'Garden Lawn', kind: 'LAWN', floatingCapacity: 800 }], sameDay: { weddings: '2', shifts: ['EVENING', 'NIGHT', 'BOGUS'], concurrent: ['Royal Hall + Garden Lawn', 'Royal Hall + Nowhere'] } }, own);
    if (!r.ok) throw new Error(r.error);
    expect(r.value.sameDay).toMatchObject({ weddings: '2', shifts: ['EVENING', 'NIGHT'], concurrent: ['Royal Hall + Garden Lawn'] });
    expect(sameDayLine({ sameDayWeddings: '2', sameDayShifts: ['EVENING'] })).toBe('Up to 2 weddings on the same day; shifts: evening. Your Wedding Expert confirms availability for your date.');
    expect(sameDayLine({ sameDayWeddings: null, sameDayShifts: [] })).toBeNull();
    expect(capacityLine({ seatedCapacity: 300, floatingCapacity: 1200 })).toBe('300 seated · 1,200 floating');
  });

  test('the Venues block needs the venue section; its space photos are reviewed with the others', () => {
    const chosen = [{ id: 'v', slug: 'venue', name: 'Venues' }];
    const pricing = { priceType: 'ON_QUOTE' };
    expect(checkCategoryBlocks({ v: { pricing } }, chosen, own).ok).toBe(false);
    const photo = 'https://res.cloudinary.com/ours/hall.jpg';
    const r = checkCategoryBlocks({ v: { pricing, venue: { property: { propertyType: 'BANQUET' }, spaces: [{ ...hall, photos: [photo] }] } } }, chosen, own);
    expect(r.ok).toBe(true);
    expect(spacePhotos(r.ok ? r.value : null)).toEqual([photo]);
  });
});

describe('older venue listings: what is missing (checklist point 7)', () => {
  test('no property type and a hall without capacity are listed; a complete venue lists nothing', () => {
    expect(missingForPage(null)).toEqual(['Property type (banquet, hotel, lawn …)', 'At least one hall or lawn with its capacity']);
    expect(missingForPage({ spaces: [{ name: 'Old Hall' }, { name: 'Lawn', floatingCapacity: 500 }] })).toEqual(['Property type (banquet, hotel, lawn …)', 'Capacity of Old Hall']);
    expect(missingForPage({ property: { propertyType: 'BANQUET' }, spaces: [{ name: 'Hall', seatedCapacity: '200' }] })).toEqual([]);
  });
});
