import { LISTED } from '@/lib/listing/complete';
import { vendorRepository } from '@/repositories/vendor.repository';
import { areaVenueRows, toLocalityVenues } from '@/lib/venues/localityVendors';
import type { LocalityVenue } from '@/components/venues/VenueFilterList';

import { NORTH_PATNA_AREAS, orderNearby, type NorthPatnaArea } from '@/lib/venues/northPatnaAreas';

export { NORTH_PATNA_AREAS, type NorthPatnaArea };

export async function northPatnaVenues(own: NorthPatnaArea): Promise<{ venues: LocalityVenue[]; ownCount: number; first: { slug: string; reviewCount: number } | null }> {
  const { data } = await vendorRepository.findMany({
    where: { city: 'Patna', area: { in: [...NORTH_PATNA_AREAS] }, ...LISTED, categories: { some: { category: { slug: 'venue' } } } },
  });
  const ordered = orderNearby(data, own);
  const venues = ordered.flatMap((v) => toLocalityVenues(areaVenueRows([v]), v.area ?? own));
  const firstRow = ordered[0];
  return { venues, ownCount: ordered.filter((v) => v.area === own).length, first: firstRow ? { slug: firstRow.slug, reviewCount: firstRow.reviewCount ?? 0 } : null };
}
