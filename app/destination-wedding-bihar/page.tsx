import { JsonLd } from '@/components/JsonLd';
import { ServiceLandingPage } from '@/components/landing/ServiceLandingPage';
import { LANDING_PAGES } from '@/lib/landing/pages';
import { landingMetadata, landingSchemas } from '@/lib/landing/seo';

const PAGE = LANDING_PAGES.DESTINATION;
export const metadata = landingMetadata(PAGE);

export default function Page() {
  return (
    <>
      {landingSchemas(PAGE).map((s, i) => <JsonLd key={i} data={s} />)}
      <ServiceLandingPage page={PAGE} />
    </>
  );
}
