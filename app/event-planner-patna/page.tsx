import { LISTED } from '@/lib/listing/complete';
import { JsonLd } from '@/components/JsonLd';
import { ServiceLandingPage } from '@/components/landing/ServiceLandingPage';
import { LANDING_PAGES } from '@/lib/landing/pages';
import { landingMetadata, landingSchemas } from '@/lib/landing/seo';
import { vendorRepository } from '@/repositories/vendor.repository';
import { areaVenueRows, toLocalityVenues } from '@/lib/venues/localityVendors';

const PAGE = LANDING_PAGES.EVENT_PLANNER;
export const metadata = landingMetadata(PAGE);
export const revalidate = 3600;

export default async function Page() {
  // Real published Patna venues only; none → the list is simply not shown.
  const { data: vendors } = await vendorRepository.findMany({
    where: { city: 'Patna', ...LISTED, categories: { some: { category: { slug: 'venue' } } } },
  });
  const venues = toLocalityVenues(areaVenueRows(vendors), 'Patna');
  return (
    <>
      {landingSchemas(PAGE).map((s, i) => <JsonLd key={i} data={s} />)}
      <ServiceLandingPage page={PAGE} venues={venues} venuesTitle="Venues we list in Patna" />
    </>
  );
}
