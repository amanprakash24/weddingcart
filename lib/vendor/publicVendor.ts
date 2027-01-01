import { publicDetails } from '@/lib/vendorCategories/questions';

// What the public may see of a vendor (vendor registration plan, PR 1, 8 Dec 2026): an ALLOW-list. Only the fields named here
// leave the server for a visitor; anything else on the row — the owner's name, phone and email, internal ids, terms, and every
// field added to Vendor later — stays behind unless someone adds it here on purpose.
//
// It replaced a deny-list that deleted the owner's three contact fields by name (19 Nov 2026). A deny-list cannot protect a field
// it has not heard of, and the shared public shaper (lib/serializers/vendor.ts) still carried the owner's name and phone into the
// /vendors page's data, where no deny-list ran (found 8 Dec 2026). Couples contact Shaadi Shopping, never the vendor directly.
//
// Works on both shapes the public sees: the database row (GET /api/vendors, /api/vendors/[id]) and the older page shape
// (toLegacyVendor: `id` is the slug, `category` a slug, FAQs as { q, a }).

export const PUBLIC_VENDOR_FIELDS = [
  'id',
  'slug',
  'name',
  'categoryId',
  'category',
  'city',
  'address',
  'mapEmbedUrl',
  'mapLink',
  'priceMin',
  'priceMax',
  'priceUnit',
  'rating',
  'reviewCount',
  'image',
  'images',
  'virtualTourVideo',
  'description',
  'features',
  'isFeatured',
  'guestCapacity',
  'venueType',
  'area',
  'packages',
  'faqs',
  'categories',
] as const;

export const PUBLIC_PACKAGE_FIELDS = ['id', 'name', 'description', 'price', 'features', 'isPopular', 'isPerPlate', 'image', 'categorySlug', 'unit', 'notIncluded', 'extraCharges', 'conditions'] as const;
export const PUBLIC_FAQ_FIELDS = ['id', 'question', 'answer', 'q', 'a'] as const;

type PublicVendorKey = (typeof PUBLIC_VENDOR_FIELDS)[number];

function pick(source: object, fields: readonly string[]): Record<string, unknown> {
  const from = source as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const field of fields) if (field in from && from[field] !== undefined) out[field] = from[field];
  return out;
}

const pickList = (value: unknown, fields: readonly string[]) =>
  Array.isArray(value) ? value.map((item) => (item && typeof item === 'object' ? pick(item, fields) : item)) : value;

// A category arrives as a slug (string) or, on the database row of /api/vendors/[id], already flattened to its slug by the
// route; a full Category object is reduced to what a page needs.
function publicCategory(value: unknown): unknown {
  if (value && typeof value === 'object') return pick(value, ['id', 'slug', 'name']);
  return value;
}

// Every category the listing is found under (PR 3) as { slug, name, isPrimary } — from the database row ({ isPrimary, category })
// or the page shape (already flat). Nothing else of the category row leaves (an admin's reason, who added it, later its prices).
function publicCategories(value: unknown): unknown {
  if (!Array.isArray(value)) return value;
  return value.map((row) => {
    const r = (row ?? {}) as Record<string, unknown>;
    const c = (r.category && typeof r.category === 'object' ? r.category : r) as Record<string, unknown>;
    // Published information only (PR 3, PR 4): never who added a category past the limit, or why.
    const out: Record<string, unknown> = { slug: c.slug, name: c.name, isPrimary: r.isPrimary === true };
    for (const k of ['price', 'included', 'notIncluded', 'extraCharges', 'customQuotes', 'details']) if (k in r) out[k] = r[k];
    // A database row: its raw answers never leave; only the public lines built from them (team-only answers left out, PR 6).
    if ('answers' in r && typeof c.slug === 'string') out.details = publicDetails(c.slug, r.answers);
    return out;
  });
}

export function toPublicVendor<T extends object>(vendor: T): Pick<T, Extract<keyof T, PublicVendorKey>> {
  const out = pick(vendor, PUBLIC_VENDOR_FIELDS);
  if ('categories' in out) out.categories = publicCategories(out.categories);
  if ('packages' in out) out.packages = pickList(out.packages, PUBLIC_PACKAGE_FIELDS);
  if ('faqs' in out) out.faqs = pickList(out.faqs, PUBLIC_FAQ_FIELDS);
  if ('category' in out) out.category = publicCategory(out.category);
  // The list (GET /api/vendors) has no category of its own, only the links: without this a card shows no category and its link
  // and photo text say "undefined" (1 Jan 2027).
  else if (Array.isArray(out.categories)) {
    const primary = (out.categories as { slug?: string; isPrimary?: boolean }[]).find((c) => c.isPrimary);
    if (primary?.slug) out.category = primary.slug;
  }
  return out as Pick<T, Extract<keyof T, PublicVendorKey>>;
}
