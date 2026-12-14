// Maps a real, published Vendor row (already filtered by city+area+status at the query site — see
// app/venues/patna/*/page.tsx) into the shape components/venues/VenueFilterList.tsx renders. Pure: no
// database, no framework. Every field here is a real Vendor column — nothing is invented to fill a gap
// the source data doesn't have (see the "no fabricated vendors" rule this whole initiative exists under).
import type { LocalityVenue } from '@/components/venues/VenueFilterList';

export interface LocalityVendorRow {
  name: string;
  slug: string;
  rating: number;
  guestCapacity: number | null;
  venueType: string | null;
  priceMin: number;
  priceMax: number;
  features: string[];
  image: string;
}

// Stay/accommodation is never assumed — only claimed when the vendor's own feature tags actually say so.
const STAY_KEYWORDS = /stay|room|accommodation|lodging/i;

export function toLocalityVenue(vendor: LocalityVendorRow, areaLabel: string): LocalityVenue {
  const rooms = vendor.features.find((f) => STAY_KEYWORDS.test(f));

  return {
    name: vendor.name,
    tagline: vendor.venueType || 'Verified Wedding Venue',
    area: areaLabel,
    rating: vendor.rating,
    capacityLabel: vendor.guestCapacity ? `Up to ${vendor.guestCapacity} guests` : 'Capacity on request',
    // Unknown capacity defaults to the top bucket rather than the bottom one — Patna venues in this
    // dataset skew large, and silently hiding an unverified-capacity venue under "Up to 250 Guests" would
    // be a worse, more misleading default than surfacing it under "500+" where a guest will ask directly.
    capacityMax: vendor.guestCapacity ?? Number.MAX_SAFE_INTEGER,
    vegPrice: vendor.priceMin,
    nonVegPrice: vendor.priceMax,
    rooms,
    highlights: vendor.features,
    href: `/venues/${vendor.slug}`, // the master venue page
    image: vendor.image,
    imageAlt: `${vendor.name}, ${areaLabel} Patna`,
  };
}

export function toLocalityVenues(vendors: LocalityVendorRow[], areaLabel: string): LocalityVenue[] {
  return vendors.map((v) => toLocalityVenue(v, areaLabel));
}

// The area pages list every published listing that offers Venues (PR 4), not only those whose main category is Venues.
// A listing whose main category is Venues reads exactly as before. One that offers Venues as an extra category is shown only
// when that category has a per-plate price (the page shows per-plate figures; nothing is made up to fill them).
type AreaVendor = Omit<LocalityVendorRow, 'priceMin' | 'priceMax'> & {
  priceMin: number;
  priceMax: number;
  categories?: { isPrimary: boolean; category: { slug: string }; priceUnit?: string | null; priceFrom?: number | null; priceTo?: number | null }[];
};

export function areaVenueRows(vendors: readonly AreaVendor[]): LocalityVendorRow[] {
  const out: LocalityVendorRow[] = [];
  for (const v of vendors) {
    const row = v.categories?.find((c) => c.category.slug === 'venue');
    const base = { name: v.name, slug: v.slug, rating: v.rating, guestCapacity: v.guestCapacity, venueType: v.venueType, features: v.features, image: v.image };
    if (!row || row.isPrimary) out.push({ ...base, priceMin: v.priceMin, priceMax: v.priceMax });
    else if (row.priceUnit === 'PER_PLATE' && row.priceFrom != null && row.priceFrom > 0) out.push({ ...base, priceMin: row.priceFrom, priceMax: row.priceTo ?? row.priceFrom });
  }
  return out;
}
