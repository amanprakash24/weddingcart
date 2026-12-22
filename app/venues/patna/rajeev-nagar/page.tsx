import type { Metadata } from 'next';
import { JsonLd } from '@/components/JsonLd';
import { LocalityVenuesPage } from '@/components/venues/LocalityVenuesPage';
import { northPatnaVenues } from '@/lib/venues/northPatna';
import { SITE_URL } from '@/lib/site/siteUrl';

// 14 Dec 2026: a page for Rajeev Nagar, next to Boring Road. Lists the published venues of Rajeev Nagar, Boring Road and
// Patliputra Colony (Rajeev Nagar first): lib/venues/northPatna.ts. Text is general guidance; nothing about a venue is made up.
const AREA_LABEL = 'Rajeev Nagar';
const PAGE_URL = `${SITE_URL}/venues/patna/rajeev-nagar`;
const TITLE = 'Banquet Halls in Rajeev Nagar, Patna';
const DESCRIPTION = 'Banquet halls and party venues in Rajeev Nagar, Patna, close to Boring Road and Patliputra. Compare real venues, get honest guidance and a free call back from a Shaadi Shopping Wedding Expert.';

export const revalidate = 3600;

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  keywords: [
    'banquet hall in rajeev nagar patna',
    'banquet hall rajeev nagar',
    'marriage hall rajeev nagar patna',
    'party hall rajeev nagar patna',
    'wedding venue rajeev nagar',
    'banquet hall near boring road',
    'rajiv nagar banquet hall patna',
  ],
  alternates: { canonical: PAGE_URL },
  openGraph: { title: TITLE, description: DESCRIPTION, url: PAGE_URL, type: 'website', locale: 'en_IN', siteName: 'ShaadiShopping' },
  robots: { index: true, follow: true },
};

const FAQS = [
  {
    q: 'Are there banquet halls in Rajeev Nagar itself?',
    a: 'Yes, there are halls in and around Rajeev Nagar. The venues we list in Rajeev Nagar appear first on this page, followed by those on Boring Road and in Patliputra Colony, which are a few minutes away.',
  },
  {
    q: 'Is Rajeev Nagar good for a small function?',
    a: 'Yes. Smaller halls suit engagements, birthdays, anniversaries and receptions for a few hundred guests. Tell us your guest count and we only suggest halls that fit it.',
  },
  {
    q: 'How do I compare prices?',
    a: 'Ask for the per-plate price and what it includes — hall rent, food, basic decor, taxes. We share it in writing on one quotation, so you can compare halls fairly.',
  },
  {
    q: 'Can Shaadi Shopping arrange catering and decor too?',
    a: 'Yes. Along with the hall we arrange catering, decor, photography, DJ and the rest on one quotation, or only the parts you need.',
  },
];

const breadcrumbSchema = {
  '@context': 'https://schema.org',
  '@type': 'BreadcrumbList',
  itemListElement: [
    { '@type': 'ListItem', position: 1, name: 'Home', item: SITE_URL },
    { '@type': 'ListItem', position: 2, name: 'Venues in Patna', item: `${SITE_URL}/cities/patna/venue` },
    { '@type': 'ListItem', position: 3, name: AREA_LABEL, item: PAGE_URL },
  ],
};

const faqSchema = {
  '@context': 'https://schema.org',
  '@type': 'FAQPage',
  mainEntity: FAQS.map(({ q, a }) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })),
};

const NEARBY_AREAS = [
  { name: 'Boring Road', href: '/venues/patna/boring-road', desc: 'Patna’s busy central road, a few minutes away.' },
  { name: 'Patliputra Colony', href: '/venues/patna/patliputra-colony', desc: 'Next door — more halls within a short drive.' },
  { name: 'All Patna venues', href: '/cities/patna/venue', desc: 'Compare every venue we list across Patna.' },
];

const CONTENT = (
  <>
    <p>
      Rajeev Nagar is a large residential neighbourhood in north-west Patna, a few minutes from Boring Road and Patliputra Colony. Many families who live here, or nearby, would rather keep a wedding, reception or birthday close to home, so guests do not have to cross the city.
    </p>
    <p>
      <strong className="text-[#2A1F1B]">What to check before booking.</strong> Ask every hall the seated dinner capacity (not the standing figure), what the per-plate price includes, how many cars can park on its own premises, and whether decor and DJ are allowed from outside. In a residential area, also ask about the time music must stop.
    </p>
    <p>
      <strong className="text-[#2A1F1B]">Close to Boring Road and Patliputra.</strong> Because the three areas sit next to each other, we show venues from all of them on this page, Rajeev Nagar first. Tell us your date and guest count in the form above, and our Wedding Expert suggests the halls that fit and arranges food, decor and the rest with them.
    </p>
  </>
);

export default async function RajeevNagarVenuesPage() {
  const { venues } = await northPatnaVenues(AREA_LABEL);
  return (
    <>
      <JsonLd data={breadcrumbSchema} />
      <JsonLd data={faqSchema} />
      <LocalityVenuesPage
        breadcrumbLabel={AREA_LABEL}
        heroTitle={`Banquet Halls in ${AREA_LABEL}, Patna`}
        heroTagline='Weddings, receptions, birthdays and family functions close to Boring Road and Patliputra — real venues, honest guidance, one free call.'
        content={CONTENT}
        venues={venues}
        venuesHeading={`Venues in ${AREA_LABEL}, Boring Road & nearby`}
        emptyNote='We are adding venues in Rajeev Nagar. Meanwhile our Wedding Expert can suggest halls nearby that fit your date, guests and budget — fill in the form above.'
        nearbyAreas={NEARBY_AREAS}
        faqs={FAQS}
        whatsappMessage='Hi, I am looking for a banquet hall in Rajeev Nagar, Patna. Please help.'
      />
    </>
  );
}
