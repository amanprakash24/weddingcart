// Pricing and packages for each category a vendor offers (vendor registration plan, PR 4, 8 Dec 2026). Written once and used by
// the registration form, the API, the admin screens, approval and the public pages, so a price cannot mean one thing on the form
// and another on the listing.
//
// - Each category offers only the units that make sense for it (UNITS_BY_CATEGORY; anything else uses DEFAULT_UNITS).
// - A number is never saved without its unit; "Contact for a customised quotation" (ON_QUOTE) carries no number.
// - A range's top is at least its start. Prices are whole rupees, 0 or more.
// - Up to MAX_PACKAGES packages per category.
// - The prompts are suggestions the vendor can tap; nothing is filled in for them.
//
// What customers read is always built here from type + unit: "₹850 per plate", "From ₹3,500 per room per night",
// "₹1,50,000 – ₹2,50,000 per event", "Contact for a customised quotation".

import type { PriceType, VendorPriceUnit } from '@/generated/prisma/enums';

export const PRICE_TYPES = ['FIXED', 'STARTING_FROM', 'RANGE', 'ON_QUOTE'] as const satisfies readonly PriceType[];
export const PRICE_TYPE_LABEL: Record<PriceType, string> = {
  FIXED: 'One price',
  STARTING_FROM: 'Starting from',
  RANGE: 'Price range',
  ON_QUOTE: 'Contact for a customised quotation',
};

export const UNIT_LABEL: Record<VendorPriceUnit, string> = {
  PER_PLATE: 'per plate',
  PACKAGE: 'per package',
  PER_EVENT: 'per event',
  PER_DAY: 'per day',
  PER_SHIFT: 'per shift',
  PER_ROOM_NIGHT: 'per room per night',
  PER_PERSON: 'per person',
  PER_HAND: 'per hand',
  PER_HOUR: 'per hour',
  PER_VEHICLE_DAY: 'per vehicle per day',
  PER_TRIP: 'per trip',
  PER_KM: 'per km',
  PER_SETUP: 'per set-up',
  PER_SERVICE: 'per service',
  PER_PIECE: 'per piece',
  PER_GUARD_SHIFT: 'per guard per shift',
  COMPLIMENTARY: 'complimentary',
};

export const DEFAULT_UNITS: readonly VendorPriceUnit[] = ['PER_SERVICE', 'PER_EVENT', 'PER_PIECE', 'PACKAGE'];

export const UNITS_BY_CATEGORY: Record<string, readonly VendorPriceUnit[]> = {
  // Many Patna venues price per plate with food included; others rent the space per event or per day.
  venue: ['PER_PLATE', 'PER_EVENT', 'PER_DAY', 'PER_SHIFT', 'PACKAGE'],
  accommodation: ['PER_ROOM_NIGHT', 'COMPLIMENTARY'],
  catering: ['PER_PLATE', 'PACKAGE'],
  decorator: ['PER_SETUP', 'PER_EVENT', 'PACKAGE'],
  'photo-video': ['PER_DAY', 'PER_EVENT', 'PACKAGE'],
  makeup: ['PER_PERSON', 'PACKAGE'],
  mehndi: ['PER_HAND', 'PER_PERSON', 'PACKAGE'],
  band: ['PER_EVENT', 'PER_HOUR'],
  dj: ['PER_EVENT', 'PER_HOUR'],
  transport: ['PER_VEHICLE_DAY', 'PER_TRIP', 'PER_KM'],
  security: ['PER_GUARD_SHIFT', 'PER_EVENT', 'PACKAGE'],
  hospitality: ['PER_PERSON', 'PER_EVENT', 'PACKAGE'],
  invitations: ['PER_PIECE', 'PACKAGE'],
  gifts: ['PER_PIECE', 'PACKAGE'],
};

export const unitsFor = (categorySlug: string): readonly VendorPriceUnit[] => UNITS_BY_CATEGORY[categorySlug] ?? DEFAULT_UNITS;

export interface CategoryPrompts {
  included: string[];
  notIncluded: string[];
  packages: string[];
}

const NO_PROMPTS: CategoryPrompts = { included: [], notIncluded: ['Travel outside the city', 'Extra hours'], packages: [] };

export const PROMPTS: Record<string, CategoryPrompts> = {
  venue: {
    included: ['Spaces used', 'Seating', 'Basic lighting', 'Power backup', 'Parking'],
    notIncluded: ['Decoration', 'Catering', 'DJ', 'Extra hours', 'Cleaning'],
    packages: ['Haldi / Mehndi', 'Wedding day', 'Full wedding (2–3 days)'],
  },
  catering: {
    included: ['Starters', 'Main course', 'Desserts', 'Service staff', 'Crockery'],
    notIncluded: ['Live counters', 'Extra dish per plate', 'Transport'],
    packages: ['Veg standard', 'Veg premium', 'Non-veg'],
  },
  accommodation: {
    included: ['Bed type', 'Guests per room', 'AC', 'Breakfast'],
    notIncluded: ['Extra bed', 'Early check-in'],
    packages: ['Room block for wedding guests'],
  },
  decorator: {
    included: ['Stage', 'Mandap', 'Entrance', 'Flowers', 'Lighting'],
    notIncluded: ['Fresh-flower upgrade', 'Transport outside the city'],
    packages: ['Haldi set-up', 'Wedding stage', 'Full venue'],
  },
  'photo-video': {
    included: ['Photographers', 'Videographers', 'Hours of coverage', 'Edited photos', 'Album pages'],
    notIncluded: ['Drone', 'Extra album', 'Extra day', 'Travel'],
    packages: ['Wedding day', 'Two-day', 'Pre-wedding + wedding'],
  },
  makeup: {
    included: ['Makeup', 'Hair', 'Draping', 'Trial'],
    notIncluded: ['Airbrush', 'Extra family member', 'Travel'],
    packages: ['Bride only', 'Bride + family'],
  },
  mehndi: {
    included: ["Bride's design up to the elbow", "Bride's full-arm design"],
    notIncluded: ['Guest mehndi per person', 'Travel'],
    packages: ['Bride', 'Bride + guests'],
  },
  band: { included: ['Members', 'Hours', 'Instruments'], notIncluded: ['Extra hour', 'Ghodi / baggi'], packages: ['Baraat', 'Baraat + reception'] },
  dj: { included: ['Sound', 'Lights', 'Hours', 'Dance floor'], notIncluded: ['Extra hour', 'LED wall'], packages: ['Sangeet', 'Wedding night'] },
  transport: {
    included: ['Driver', 'Fuel up to a set distance'],
    notIncluded: ['Extra km', 'Toll', 'Parking', 'Car decoration'],
    packages: ['Bride car', 'Guest coaches'],
  },
};

export const promptsFor = (categorySlug: string): CategoryPrompts => PROMPTS[categorySlug] ?? NO_PROMPTS;

export const MAX_PACKAGES = 6;
export const MAX_LIST_ITEMS = 15;
export const MAX_LIST_ITEM_LENGTH = 140;
export const MAX_PRICE = 100_000_000; // ₹10 crore: past this is a typing mistake

export interface PricingInput {
  priceType?: string | null;
  priceUnit?: string | null;
  priceFrom?: number | string | null;
  priceTo?: number | string | null;
  included?: readonly unknown[] | null;
  notIncluded?: readonly unknown[] | null;
  extraCharges?: readonly unknown[] | null;
  customQuotes?: boolean | null;
}

export interface Pricing {
  priceType: PriceType;
  priceUnit: VendorPriceUnit | null;
  priceFrom: number | null;
  priceTo: number | null;
  included: string[];
  notIncluded: string[];
  extraCharges: string[];
  customQuotes: boolean;
}

export interface PackageInput {
  name?: string | null;
  description?: string | null;
  price?: number | string | null;
  unit?: string | null;
  included?: readonly unknown[] | null;
  notIncluded?: readonly unknown[] | null;
  extraCharges?: readonly unknown[] | null;
  conditions?: string | null;
  image?: string | null;
}

export interface CategoryPackage {
  name: string;
  description: string;
  price: number;
  unit: VendorPriceUnit;
  included: string[];
  notIncluded: string[];
  extraCharges: string[];
  conditions: string;
  image: string;
}

type Result<T> = { ok: true; value: T } | { ok: false; error: string };

function cleanList(value: readonly unknown[] | null | undefined, label: string): Result<string[]> {
  const items = [...new Set((value ?? []).map((v) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : '')).filter(Boolean))];
  if (items.length > MAX_LIST_ITEMS) return { ok: false, error: `Please keep "${label}" to ${MAX_LIST_ITEMS} lines.` };
  if (items.some((i) => i.length > MAX_LIST_ITEM_LENGTH)) return { ok: false, error: `Please keep each line of "${label}" under ${MAX_LIST_ITEM_LENGTH} characters.` };
  return { ok: true, value: items };
}

function rupees(value: number | string | null | undefined): number | null | 'bad' {
  if (value === null || value === undefined || value === '') return null;
  const n = typeof value === 'number' ? value : Number(String(value).replace(/[,₹\s]/g, ''));
  if (!Number.isFinite(n) || !Number.isInteger(n) || n < 0 || n > MAX_PRICE) return 'bad';
  return n;
}

// One category's price, checked against that category's units. `name` is the category's name, for messages.
export function checkPricing(categorySlug: string, name: string, input: PricingInput | null | undefined): Result<Pricing> {
  if (!input || !input.priceType) return { ok: false, error: `Please choose how ${name} is priced.` };
  if (!(PRICE_TYPES as readonly string[]).includes(input.priceType)) return { ok: false, error: `Please choose how ${name} is priced.` };
  const priceType = input.priceType as PriceType;
  const lists = {
    included: cleanList(input.included, 'Included'),
    notIncluded: cleanList(input.notIncluded, 'Not included'),
    extraCharges: cleanList(input.extraCharges, 'Extra charges'),
  };
  for (const l of Object.values(lists)) if (!l.ok) return { ok: false, error: `${name}: ${l.error}` };
  const base = {
    included: (lists.included as { value: string[] }).value,
    notIncluded: (lists.notIncluded as { value: string[] }).value,
    extraCharges: (lists.extraCharges as { value: string[] }).value,
    customQuotes: input.customQuotes === true,
  };
  if (priceType === 'ON_QUOTE') return { ok: true, value: { priceType, priceUnit: null, priceFrom: null, priceTo: null, ...base, customQuotes: true } };

  const unit = (input.priceUnit ?? '') as VendorPriceUnit;
  if (!unit) return { ok: false, error: `${name}: please choose what the price is for (for example ${UNIT_LABEL[unitsFor(categorySlug)[0]]}).` };
  if (!unitsFor(categorySlug).includes(unit)) return { ok: false, error: `${name}: that unit does not fit this category.` };
  if (unit === 'COMPLIMENTARY') return { ok: true, value: { priceType: 'FIXED', priceUnit: unit, priceFrom: 0, priceTo: null, ...base } };

  const from = rupees(input.priceFrom);
  if (from === 'bad' || from === null) return { ok: false, error: `${name}: please enter the price in whole rupees.` };
  if (priceType !== 'RANGE') return { ok: true, value: { priceType, priceUnit: unit, priceFrom: from, priceTo: null, ...base } };
  const to = rupees(input.priceTo);
  if (to === 'bad' || to === null) return { ok: false, error: `${name}: please enter the top of the price range.` };
  if (to < from) return { ok: false, error: `${name}: the top of the range cannot be below the starting price.` };
  return { ok: true, value: { priceType, priceUnit: unit, priceFrom: from, priceTo: to, ...base } };
}

// Up to MAX_PACKAGES packages for one category. Photos must be our own uploads (`isOwnImage`).
export function checkPackages(categorySlug: string, name: string, input: readonly PackageInput[] | null | undefined, isOwnImage: (url: string) => boolean): Result<CategoryPackage[]> {
  const list = (input ?? []).filter((p) => p && (p.name ?? '').trim());
  if (list.length > MAX_PACKAGES) return { ok: false, error: `${name}: up to ${MAX_PACKAGES} packages.` };
  const out: CategoryPackage[] = [];
  for (const [i, p] of list.entries()) {
    const label = `${name} package ${i + 1}`;
    const pkgName = (p.name ?? '').trim();
    if (pkgName.length < 2 || pkgName.length > 80) return { ok: false, error: `${label}: please give it a name (up to 80 characters).` };
    const price = rupees(p.price);
    if (price === 'bad' || price === null) return { ok: false, error: `${label}: please enter its price in whole rupees.` };
    const unit = (p.unit || 'PACKAGE') as VendorPriceUnit;
    if (unit !== 'PACKAGE' && !unitsFor(categorySlug).includes(unit)) return { ok: false, error: `${label}: that unit does not fit this category.` };
    const description = (p.description ?? '').trim();
    if (description.length > 500) return { ok: false, error: `${label}: please keep the description under 500 characters.` };
    const conditions = (p.conditions ?? '').trim();
    if (conditions.length > 300) return { ok: false, error: `${label}: please keep the conditions under 300 characters.` };
    const image = (p.image ?? '').trim();
    if (image && !isOwnImage(image)) return { ok: false, error: `${label}: the photo did not upload properly. Please upload it again.` };
    const lists = [cleanList(p.included, 'Included'), cleanList(p.notIncluded, 'Not included'), cleanList(p.extraCharges, 'Extra charges')];
    const bad = lists.find((l) => !l.ok);
    if (bad && !bad.ok) return { ok: false, error: `${label}: ${bad.error}` };
    const [included, notIncluded, extraCharges] = lists.map((l) => (l as { value: string[] }).value);
    out.push({ name: pkgName, description, price, unit, included, notIncluded, extraCharges, conditions, image });
  }
  return { ok: true, value: out };
}

const inr = (n: number) => `₹${n.toLocaleString('en-IN')}`;

// The one line a customer reads for a category's price, or null when it has none yet (pages then keep today's wording).
export function priceLine(p: { priceType: PriceType | null; priceUnit: VendorPriceUnit | null; priceFrom: number | null; priceTo: number | null } | null | undefined): string | null {
  if (!p?.priceType) return null;
  if (p.priceType === 'ON_QUOTE') return 'Contact for a customised quotation';
  if (p.priceUnit === 'COMPLIMENTARY') return 'Complimentary';
  if (p.priceFrom === null || !p.priceUnit) return null;
  const unit = UNIT_LABEL[p.priceUnit];
  if (p.priceType === 'RANGE' && p.priceTo !== null && p.priceTo !== p.priceFrom) return `${inr(p.priceFrom)} – ${inr(p.priceTo)} ${unit}`;
  if (p.priceType === 'STARTING_FROM') return `From ${inr(p.priceFrom)} ${unit}`;
  return `${inr(p.priceFrom)} ${unit}`;
}

export const packagePriceLine = (p: { price: number; unit: VendorPriceUnit | null; isPerPlate?: boolean }) =>
  `${inr(p.price)} ${UNIT_LABEL[p.unit ?? (p.isPerPlate ? 'PER_PLATE' : 'PACKAGE')]}`;

// The listing's copy of its main category's price, for sorting and older screens: Vendor.priceMin / priceMax / priceUnit.
// null = the main category has no price yet: the listing's own figures stay as they are.
export function listingPriceCopy(primary: { priceType: PriceType | null; priceUnit: VendorPriceUnit | null; priceFrom: number | null; priceTo: number | null } | null | undefined) {
  if (!primary?.priceType || primary.priceType === 'ON_QUOTE' || primary.priceFrom === null) return null;
  return { priceMin: primary.priceFrom, priceMax: primary.priceTo ?? primary.priceFrom, priceUnit: primary.priceUnit };
}
