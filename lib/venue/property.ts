// A venue's property, halls and lawns, room types and same-day capacity (vendor registration plan, PR 5, 8 Dec 2026). One set of
// rules for the registration form, the API, the review card, approval and the public page.
//
// - Spaces are the existing Venue OS halls (decision 3): approval writes them onto the business's VenueSpace rows, matched by name,
//   never duplicated. A space's photos must be the registration's own uploads; only approved ones reach the hall.
// - Rooms are worded for who they are for: "Rooms for your wedding guests (complimentary)" is never shown as hotel booking.
// - Same-day capacity is what the venue SAYS it can run. It is shown as a description, never as availability; the calendar,
//   holds and clash checks never read it.

import { checkPricing, priceLine, type Pricing } from '@/lib/vendorCategories/pricing';
import type { RoomAudience } from '@/generated/prisma/enums';

export const PROPERTY_TYPES = {
  HOTEL_BANQUET: 'Hotel with banquet',
  BANQUET_ROOMS: 'Banquet with rooms',
  BANQUET: 'Banquet hall',
  LAWN: 'Lawn / garden',
  RESORT: 'Resort',
  OTHER: 'Other',
} as const;
export type PropertyType = keyof typeof PROPERTY_TYPES;

export const FACILITIES = ['Halls', 'Lawns', 'Hotel rooms', 'Wedding-only rooms', 'Restaurant', 'Rooftop', 'Poolside', 'Open space'] as const;

export const SPACE_KINDS = { HALL: 'Hall', LAWN: 'Lawn', ROOFTOP: 'Rooftop', POOLSIDE: 'Poolside', OPEN_AREA: 'Open area', OTHER: 'Other' } as const;
export type SpaceKind = keyof typeof SPACE_KINDS;

export const SAME_DAY = { '1': 'One wedding a day', '2': 'Up to 2 weddings on the same day', '3': 'Up to 3 weddings on the same day', '4+': '4 or more weddings on the same day', DEPENDS: 'Depends on the spaces booked' } as const;
export type SameDay = keyof typeof SAME_DAY;
export const SHIFTS = { MORNING: 'Morning', EVENING: 'Evening', NIGHT: 'Night', FULL_DAY: 'Full day' } as const;

export const ROOM_AUDIENCE: Record<RoomAudience, string> = { ANYONE: 'Bookable by anyone', WEDDING_GUESTS: 'Wedding guests only', BOTH: 'Anyone, and wedding guests' };

export const MAX_SPACES = 10;
export const MAX_ROOM_TYPES = 10;
export const MAX_SPACE_PHOTOS = 6;
const MAX_CAPACITY = 20_000;
const MAX_AREA = 2_000_000;
const MAX_ROOMS = 2_000;

export interface PropertyInput {
  propertyType?: string | null;
  facilities?: readonly unknown[] | null;
  parkingCars?: number | string | null;
  powerBackup?: boolean | null;
  alcoholAllowed?: boolean | null;
  outsideCaterers?: boolean | null;
  outsideDecorators?: boolean | null;
}
export interface SpaceInput {
  id?: string | null; // an existing hall being edited (the team's tool, a vendor's update): matched only within the same business
  name?: string | null;
  kind?: string | null;
  indoor?: boolean | null;
  seatedCapacity?: number | string | null;
  floatingCapacity?: number | string | null;
  areaSqft?: number | string | null;
  airConditioned?: boolean | null;
  amenities?: readonly unknown[] | null;
  suitsFunctions?: readonly unknown[] | null;
  photos?: readonly unknown[] | null;
  pricing?: Parameters<typeof checkPricing>[2];
}
export interface RoomInput {
  name?: string | null;
  count?: number | string | null;
  guestsPerRoom?: number | string | null;
  airConditioned?: boolean | null;
  pricePerNight?: number | string | null;
  audience?: string | null;
  complimentary?: boolean | null;
  complimentaryCount?: number | string | null;
  complimentaryCondition?: string | null;
}
export interface SameDayInput {
  weddings?: string | null;
  shifts?: readonly unknown[] | null;
  concurrent?: readonly unknown[] | null;
  combinable?: readonly unknown[] | null;
  restrictions?: string | null;
}
export interface VenueInput {
  property?: PropertyInput | null;
  spaces?: readonly SpaceInput[] | null;
  rooms?: readonly RoomInput[] | null;
  sameDay?: SameDayInput | null;
}

export interface Property {
  propertyType: PropertyType;
  facilities: string[];
  parkingCars: number | null;
  powerBackup: boolean | null;
  alcoholAllowed: boolean | null;
  outsideCaterers: boolean | null;
  outsideDecorators: boolean | null;
}
export interface Space {
  id?: string; // see SpaceInput.id
  name: string;
  kind: SpaceKind;
  indoor: boolean | null;
  seatedCapacity: number | null;
  floatingCapacity: number | null;
  areaSqft: number | null;
  airConditioned: boolean | null;
  amenities: string[];
  suitsFunctions: string[];
  photos: string[];
  pricing: Pricing | null;
}
export interface Room {
  name: string;
  count: number;
  guestsPerRoom: number | null;
  airConditioned: boolean | null;
  pricePerNight: number | null;
  audience: RoomAudience;
  complimentary: boolean;
  complimentaryCount: number | null;
  complimentaryCondition: string;
}
export interface SameDayInfo {
  weddings: SameDay | null;
  shifts: string[];
  concurrent: string[];
  combinable: string[];
  restrictions: string;
}
export interface Venue {
  property: Property;
  spaces: Space[];
  rooms: Room[];
  sameDay: SameDayInfo;
}

type Result<T> = { ok: true; value: T } | { ok: false; error: string };

const bool = (v: unknown) => (v === true ? true : v === false ? false : null);
function count(v: unknown, max: number): number | null | 'bad' {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(String(v).replace(/[,\s₹]/g, ''));
  return Number.isInteger(n) && n >= 0 && n <= max ? n : 'bad';
}
function lines(v: readonly unknown[] | null | undefined, max = 20, len = 80): string[] {
  return [...new Set((v ?? []).map((x) => (typeof x === 'string' ? x.trim().replace(/\s+/g, ' ') : '')).filter(Boolean))].slice(0, max).map((x) => x.slice(0, len));
}
const nameKey = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();

// The whole venue section. Spaces: at least one. Photos: `isOwnImage` (our registration uploads only).
export function checkVenue(input: VenueInput | null | undefined, isOwnImage: (url: string) => boolean): Result<Venue> {
  if (!input) return { ok: false, error: 'Please describe your venue: property, spaces and rooms.' };
  const p = input.property ?? {};
  if (!p.propertyType || !(p.propertyType in PROPERTY_TYPES)) return { ok: false, error: 'Please choose your property type.' };
  const parking = count(p.parkingCars, 10_000);
  if (parking === 'bad') return { ok: false, error: 'Please enter parking as a number of cars.' };
  const property: Property = {
    propertyType: p.propertyType as PropertyType,
    facilities: lines(p.facilities).filter((f) => (FACILITIES as readonly string[]).includes(f) || f.length <= 40),
    parkingCars: parking,
    powerBackup: bool(p.powerBackup),
    alcoholAllowed: bool(p.alcoholAllowed),
    outsideCaterers: bool(p.outsideCaterers),
    outsideDecorators: bool(p.outsideDecorators),
  };

  const rawSpaces = (input.spaces ?? []).filter((s) => s && (s.name ?? '').trim());
  if (rawSpaces.length === 0) return { ok: false, error: 'Please add at least one hall, lawn or other space.' };
  if (rawSpaces.length > MAX_SPACES) return { ok: false, error: `Up to ${MAX_SPACES} spaces.` };
  const seen = new Set<string>();
  const spaces: Space[] = [];
  for (const s of rawSpaces) {
    const name = (s.name ?? '').trim().replace(/\s+/g, ' ');
    if (name.length < 2 || name.length > 60) return { ok: false, error: `Please give each space a name of up to 60 characters.` };
    if (seen.has(nameKey(name))) return { ok: false, error: `Two spaces are called "${name}". Please give each its own name.` };
    seen.add(nameKey(name));
    if (!s.kind || !(s.kind in SPACE_KINDS)) return { ok: false, error: `${name}: please choose hall, lawn or another type.` };
    const seated = count(s.seatedCapacity, MAX_CAPACITY);
    const floating = count(s.floatingCapacity, MAX_CAPACITY);
    const area = count(s.areaSqft, MAX_AREA);
    if (seated === 'bad' || floating === 'bad') return { ok: false, error: `${name}: please enter capacity as a number of guests.` };
    if (area === 'bad') return { ok: false, error: `${name}: please enter the area in square feet.` };
    if (seated === null && floating === null) return { ok: false, error: `${name}: please give its seated or floating capacity.` };
    const photos = lines(s.photos, MAX_SPACE_PHOTOS + 1, 1000);
    if (photos.length > MAX_SPACE_PHOTOS) return { ok: false, error: `${name}: up to ${MAX_SPACE_PHOTOS} photos.` };
    if (photos.some((u) => !isOwnImage(u))) return { ok: false, error: `${name}: a photo did not upload properly. Please upload it again.` };
    let pricing: Pricing | null = null;
    if (s.pricing?.priceType) {
      const r = checkPricing('venue', name, s.pricing);
      if (!r.ok) return r;
      pricing = r.value;
    }
    spaces.push({
      ...(typeof s.id === 'string' && s.id.length > 0 && s.id.length <= 64 ? { id: s.id } : {}),
      name, kind: s.kind as SpaceKind, indoor: bool(s.indoor), seatedCapacity: seated, floatingCapacity: floating, areaSqft: area,
      airConditioned: bool(s.airConditioned), amenities: lines(s.amenities), suitsFunctions: lines(s.suitsFunctions), photos, pricing,
    });
  }

  const rawRooms = (input.rooms ?? []).filter((r) => r && (r.name ?? '').trim());
  if (rawRooms.length > MAX_ROOM_TYPES) return { ok: false, error: `Up to ${MAX_ROOM_TYPES} room types.` };
  const roomNames = new Set<string>();
  const rooms: Room[] = [];
  for (const r of rawRooms) {
    const name = (r.name ?? '').trim().replace(/\s+/g, ' ');
    if (name.length < 2 || name.length > 60) return { ok: false, error: 'Please give each room type a name of up to 60 characters.' };
    if (roomNames.has(nameKey(name))) return { ok: false, error: `Two room types are called "${name}".` };
    roomNames.add(nameKey(name));
    const n = count(r.count, MAX_ROOMS);
    if (n === 'bad' || n === null || n === 0) return { ok: false, error: `${name}: how many rooms of this type?` };
    const guests = count(r.guestsPerRoom, 20);
    if (guests === 'bad') return { ok: false, error: `${name}: guests per room must be a number.` };
    const audience = (r.audience ?? 'ANYONE') as RoomAudience;
    if (!(audience in ROOM_AUDIENCE)) return { ok: false, error: `${name}: who are the rooms for?` };
    const complimentary = r.complimentary === true;
    const price = count(r.pricePerNight, 1_000_000);
    if (price === 'bad') return { ok: false, error: `${name}: please enter the price per night in whole rupees.` };
    let compCount: number | null = null;
    if (complimentary) {
      const c = count(r.complimentaryCount, MAX_ROOMS);
      if (c === 'bad' || (c !== null && c > n)) return { ok: false, error: `${name}: complimentary rooms cannot be more than ${n}.` };
      compCount = c;
    }
    if (!complimentary && price === null && audience !== 'WEDDING_GUESTS') return { ok: false, error: `${name}: please give the price per night, or mark the rooms complimentary.` };
    rooms.push({
      name, count: n, guestsPerRoom: guests, airConditioned: bool(r.airConditioned), pricePerNight: complimentary && compCount === null ? null : price,
      audience, complimentary, complimentaryCount: compCount, complimentaryCondition: (r.complimentaryCondition ?? '').trim().slice(0, 200),
    });
  }

  const sd = input.sameDay ?? {};
  const weddings = sd.weddings && sd.weddings in SAME_DAY ? (sd.weddings as SameDay) : null;
  const spaceNames = new Set(spaces.map((s) => nameKey(s.name)));
  // "A + B" pairs must name spaces that exist on this form.
  const pairs = (v: readonly unknown[] | null | undefined) =>
    lines(v, 20, 130).filter((pair) => pair.split('+').map((x) => nameKey(x)).every((x) => spaceNames.has(x)) && pair.includes('+'));
  const sameDay: SameDayInfo = {
    weddings,
    shifts: lines(sd.shifts).filter((x) => x in SHIFTS),
    concurrent: pairs(sd.concurrent),
    combinable: pairs(sd.combinable),
    restrictions: (sd.restrictions ?? '').trim().slice(0, 500),
  };
  return { ok: true, value: { property, spaces, rooms, sameDay } };
}

// ---- what customers read ----

export function capacityLine(s: { seatedCapacity: number | null; floatingCapacity: number | null }): string | null {
  const parts = [s.seatedCapacity ? `${s.seatedCapacity.toLocaleString('en-IN')} seated` : '', s.floatingCapacity ? `${s.floatingCapacity.toLocaleString('en-IN')} floating` : ''].filter(Boolean);
  return parts.length ? parts.join(' · ') : null;
}

export const spacePriceLine = (s: { priceType: Pricing['priceType'] | null; priceUnit: Pricing['priceUnit'] | null; priceFrom: number | null; priceTo: number | null }) => priceLine(s);

// "Rooms for your wedding guests: 5 rooms, complimentary with the wedding" / "Hotel rooms: Deluxe, from ₹3,500 per night".
export function roomLine(r: Room): string {
  const inr = (n: number) => `₹${n.toLocaleString('en-IN')}`;
  const what = [`${r.count} room${r.count === 1 ? '' : 's'}`, r.guestsPerRoom ? `${r.guestsPerRoom} guests each` : '', r.airConditioned ? 'AC' : ''].filter(Boolean).join(', ');
  if (r.complimentary) {
    const n = r.complimentaryCount ?? r.count;
    const rest = r.complimentaryCount !== null && r.complimentaryCount < r.count && r.pricePerNight ? `; more at ${inr(r.pricePerNight)} per night` : '';
    return `${what}. ${n} complimentary with the wedding${r.complimentaryCondition ? ` (${r.complimentaryCondition})` : ''}${rest}`;
  }
  return `${what}${r.pricePerNight ? `. ${inr(r.pricePerNight)} per night` : ''}`;
}

export const roomHeading = (rooms: readonly { audience: RoomAudience }[]) =>
  rooms.every((r) => r.audience === 'WEDDING_GUESTS') ? 'Rooms for your wedding guests' : rooms.some((r) => r.audience === 'WEDDING_GUESTS') ? 'Rooms' : 'Hotel rooms';

// What the venue says it can run on one day, as a sentence. Never a promise that a date is free.
export function sameDayLine(v: { sameDayWeddings: string | null; sameDayShifts: string[] }): string | null {
  const w = v.sameDayWeddings && v.sameDayWeddings in SAME_DAY ? SAME_DAY[v.sameDayWeddings as SameDay] : null;
  const shifts = v.sameDayShifts.filter((s) => s in SHIFTS).map((s) => SHIFTS[s as keyof typeof SHIFTS].toLowerCase());
  if (!w && !shifts.length) return null;
  return [w, shifts.length ? `shifts: ${shifts.join(', ')}` : ''].filter(Boolean).join('; ') + '. Your Wedding Expert confirms availability for your date.';
}

// ---- the public venue page ----

export interface PublicSpace {
  name: string; kind: string; indoor: boolean | null; capacity: string | null; area: string | null; airConditioned: boolean | null;
  amenities: string[]; photos: string[]; price: string | null;
}
export interface PublicVenueProperty {
  propertyType: string | null;
  facts: string[];
  spaces: PublicSpace[];
  roomsHeading: string | null;
  rooms: { name: string; line: string; audience: string }[];
  sameDay: string | null;
  restrictions: string;
}

type SpaceRow = {
  publicName: string | null; showPublicly: boolean; active: boolean; spaceKind: string | null; indoor: boolean | null; seatedCapacity: number | null;
  floatingCapacity: number | null; areaSqft: number | null; airConditioned: boolean | null; amenities: string[]; photos: string[];
  priceType: Pricing['priceType'] | null; priceUnit: Pricing['priceUnit'] | null; priceFrom: number | null; priceTo: number | null; sortOrder: number;
};

// Built only from published fields: a hall's PUBLIC name (never its Venue OS name), only halls shown publicly and still in use,
// active room types, and what the venue says about the property. null = nothing structured yet (the page reads as before).
export function publicVenueProperty(
  vendor: { propertyType: string | null; facilities: string[]; parkingCars: number | null; powerBackup: boolean | null; alcoholAllowed: boolean | null; outsideCaterers: boolean | null; outsideDecorators: boolean | null; sameDayWeddings: string | null; sameDayShifts: string[]; venueRestrictions: string },
  spaces: readonly SpaceRow[],
  rooms: readonly (Room & { active: boolean; sortOrder: number })[],
): PublicVenueProperty | null {
  const shown = spaces.filter((s) => s.showPublicly && s.active && (s.publicName ?? '').trim()).sort((a, b) => a.sortOrder - b.sortOrder);
  const activeRooms = rooms.filter((r) => r.active && r.count > 0).sort((a, b) => a.sortOrder - b.sortOrder);
  const type = vendor.propertyType && vendor.propertyType in PROPERTY_TYPES ? PROPERTY_TYPES[vendor.propertyType as PropertyType] : null;
  if (!type && shown.length === 0 && activeRooms.length === 0) return null;
  const yes = (v: boolean | null, label: string, no: string) => (v === true ? label : v === false ? no : null);
  const facts = [
    vendor.facilities.length ? vendor.facilities.join(', ') : null,
    vendor.parkingCars ? `Parking for ${vendor.parkingCars.toLocaleString('en-IN')} cars` : null,
    yes(vendor.powerBackup, 'Power backup', 'No power backup'),
    yes(vendor.alcoholAllowed, 'Alcohol allowed', 'No alcohol'),
    yes(vendor.outsideCaterers, 'Outside caterers allowed', 'In-house catering only'),
    yes(vendor.outsideDecorators, 'Outside decorators allowed', 'In-house decoration only'),
  ].filter((x): x is string => Boolean(x));
  return {
    propertyType: type,
    facts,
    spaces: shown.map((s) => ({
      name: s.publicName!.trim(),
      kind: s.spaceKind && s.spaceKind in SPACE_KINDS ? SPACE_KINDS[s.spaceKind as SpaceKind] : 'Space',
      indoor: s.indoor,
      capacity: capacityLine(s),
      area: s.areaSqft ? `${s.areaSqft.toLocaleString('en-IN')} sq ft` : null,
      airConditioned: s.airConditioned,
      amenities: s.amenities,
      photos: s.photos,
      price: priceLine(s),
    })),
    roomsHeading: activeRooms.length ? roomHeading(activeRooms) : null,
    rooms: activeRooms.map((r) => ({ name: r.name, line: roomLine(r), audience: ROOM_AUDIENCE[r.audience] })),
    sameDay: sameDayLine(vendor),
    restrictions: vendor.venueRestrictions,
  };
}

// The hall fields the public page reads: public ones only, plus "in use" and order. Never `name`.
export const PUBLIC_SPACE_SELECT = {
  publicName: true, showPublicly: true, active: true, sortOrder: true, spaceKind: true, indoor: true, seatedCapacity: true, floatingCapacity: true,
  areaSqft: true, airConditioned: true, amenities: true, photos: true, priceType: true, priceUnit: true, priceFrom: true, priceTo: true,
} as const;

// Older venue listings (before the vendor registration revamp) may have no property type and halls with no capacity. Nothing is
// guessed for them and nothing old is changed: the vendor (or the team, with the property tool) fills these in, and the first fill
// goes through review like any other change, because couples will read it. Until then the page simply leaves them out.
export function missingForPage(v: VenueInput | null | undefined): string[] {
  const out: string[] = [];
  if (!v?.property?.propertyType) out.push('Property type (banquet, hotel, lawn …)');
  const spaces = (v?.spaces ?? []).filter((s) => (s.name ?? '').trim());
  if (spaces.length === 0) out.push('At least one hall or lawn with its capacity');
  for (const s of spaces) {
    const seated = Number(s.seatedCapacity ?? 0);
    const floating = Number(s.floatingCapacity ?? 0);
    if (!(seated > 0) && !(floating > 0)) out.push(`Capacity of ${String(s.name).trim()}`);
  }
  return out;
}
