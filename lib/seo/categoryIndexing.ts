// When a city + category page is open to Google (24 Dec 2026). The page itself says noindex below this many published listings,
// so it is not judged as a thin page; the sitemap uses the SAME rule, because a sitemap link to a noindex page is reported by
// Google as an error (114 of 233 sitemap links were such pages). A page is listed again on its own once it has enough listings.
export const MIN_LISTINGS_TO_INDEX = 3;

export interface ListingCategoryRow {
  vendorId: string;
  city: string;
  categorySlug: string;
}

// The same rule for a whole city's page outside Bihar: enough published listings of any kind.
export function indexableCities(listings: { city: string }[], minimum = MIN_LISTINGS_TO_INDEX): (city: string) => boolean {
  const counts = new Map<string, number>();
  for (const { city } of listings) counts.set(city.trim().toLowerCase(), (counts.get(city.trim().toLowerCase()) ?? 0) + 1);
  return (city) => (counts.get(city.trim().toLowerCase()) ?? 0) >= minimum;
}

const key = (city: string, categorySlug: string) => `${city.trim().toLowerCase()}|${categorySlug}`;

// Published listings per city + category, counting a listing once per category whether it is the main one or "also offers".
export function indexableCityCategories(rows: ListingCategoryRow[], minimum = MIN_LISTINGS_TO_INDEX): (city: string, categorySlug: string) => boolean {
  const vendors = new Map<string, Set<string>>();
  for (const r of rows) {
    const k = key(r.city, r.categorySlug);
    if (!vendors.has(k)) vendors.set(k, new Set());
    vendors.get(k)!.add(r.vendorId);
  }
  return (city, categorySlug) => (vendors.get(key(city, categorySlug))?.size ?? 0) >= minimum;
}
