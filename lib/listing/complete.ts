import type { Prisma } from '@/generated/prisma/client';

// Which published listings families and Google are shown (founder, 2 Jan 2027: "incomplete listings ko hide kar do"). A listing is
// incomplete while it has no price, no description of its own, or no photo. It is then left out of every public list and the sitemap
// and its page says noindex. Nothing is changed on the listing: it comes back on its own once the gap is filled. Its page still opens
// for someone who has the link (the vendor, a couple with a quotation), and the team sees what is missing in Admin → Vendors.
// LISTED (for the database) and listingGaps (for one row) are the same rule: change them together.

// Approval writes this when a registration has no description (services/vendorApplication.service.ts).
const PLACEHOLDER = '— a verified ShaadiShopping vendor.';

// "Contact for a customised quotation" is the vendor's own answer about price, so it counts as one.
export const LISTED = {
  status: 'PUBLISHED',
  AND: [
    { OR: [{ priceMin: { gt: 0 } }, { priceMax: { gt: 0 } }, { packages: { some: { price: { gt: 0 } } } }, { categories: { some: { priceType: 'ON_QUOTE' } } }] },
    { NOT: [{ description: '' }, { description: { endsWith: PLACEHOLDER } }] },
    { NOT: { image: '' } },
  ],
} satisfies Prisma.VendorWhereInput;

interface ListingFacts {
  priceMin?: number | null;
  priceMax?: number | null;
  description?: string | null;
  image?: string | null;
  packages?: { price?: number | null }[] | null;
  categories?: { priceType?: string | null }[] | null;
}

/** What to add before families and Google see the listing, in the team's words; empty when it is complete. */
export function listingGaps(v: ListingFacts): string[] {
  const priced = (v.priceMin ?? 0) > 0 || (v.priceMax ?? 0) > 0 || (v.packages ?? []).some((p) => (p.price ?? 0) > 0) || (v.categories ?? []).some((c) => c.priceType === 'ON_QUOTE');
  return [
    ...(priced ? [] : ['a price']),
    ...(v.description && !v.description.endsWith(PLACEHOLDER) ? [] : ['a description']),
    ...(v.image ? [] : ['a photo']),
  ];
}
