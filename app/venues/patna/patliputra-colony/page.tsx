import type { Metadata } from 'next';
import { JsonLd } from '@/components/JsonLd';
import { LocalityVenuesPage } from '@/components/venues/LocalityVenuesPage';
import { northPatnaVenues } from '@/lib/venues/northPatna';
import { SITE_URL } from '@/lib/site/siteUrl';

// 14 Dec 2026: a page for Patliputra Colony, next to Boring Road. Lists the published venues of Patliputra Colony, Boring Road and
// Patliputra Colony (Patliputra Colony first): lib/venues/northPatna.ts. Text is general guidance; nothing about a venue is made up.
const AREA_LABEL = 'Patliputra Colony';
const PAGE_URL = `${SITE_URL}/venues/patna/patliputra-colony`;
const TITLE = 'Banquet Halls in Patliputra Colony, Patna';
const DESCRIPTION = 'Banquet halls and party venues in Patliputra Colony, Patna, near Boring Road and Rajeev Nagar. Compare real venues, get honest guidance and a free call back from a Shaadi Shopping Wedding Expert.';

export const revalidate = 3600;

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  keywords: [
    'banquet hall in patliputra colony patna',
    'banquet hall patliputra',
    'marriage hall patliputra colony',
    'party hall patliputra patna',
    'wedding venue patliputra colony',
    'banquet hall near boring road',
    'patliputra banquet hall patna',
  ],
  alternates: { canonical: PAGE_URL },
  openGraph: { title: TITLE, description: DESCRIPTION, url: PAGE_URL, type: 'website', locale: 'en_IN', siteName: 'ShaadiShopping' },
  robots: { index: true, follow: true },
};

const FAQS = [
  {
    q: 'Are there banquet halls in Patliputra Colony?',
    a: 'Yes, there are halls in and around Patliputra Colony. The venues we list there appear first, followed by nearby ones on Boring Road and in Rajeev Nagar.',
  },
  {
    q: 'What size of function suits these halls?',
    a: 'It depends on the hall — from family dinners and birthdays to receptions of a few hundred guests. Tell us your guest count and we suggest only halls that fit.',
  },
  {
    q: 'What should the per-plate price include?',
    a: 'Usually the hall, food and basic decor; taxes, DJ and special decor are often extra. We put every part on one written quotation so nothing is a surprise.',
  },
  {
    q: 'Can you plan the whole function?',
    a: 'Yes — the hall, catering, decor, photography and music, or only the parts you want.',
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
  { name: 'Boring Road', href: '/venues/patna/boring-road', desc: 'Patna’s busy central road, a short drive away.' },
  { name: 'Rajeev Nagar', href: '/venues/patna/rajeev-nagar', desc: 'Next door — more halls close by.' },
  { name: 'All Patna venues', href: '/cities/patna/venue', desc: 'Compare every venue we list across Patna.' },
];

const CONTENT = (
  <>
    <p>
      Patliputra Colony is one of Patna’s well-known residential colonies, close to Boring Road and Rajeev Nagar. Families here often want a hall that is near home and easy for relatives across the city to reach.
    </p>
    <p>
      <strong className="text-[#2A1F1B]">What to check before booking.</strong> Ask for the seated dinner capacity, what the per-plate price covers, the parking on the venue’s own premises, whether outside decorators and DJs are allowed, and the time music must end. Get it in writing before you pay an advance.
    </p>
    <p>
      <strong className="text-[#2A1F1B]">Close to Boring Road and Rajeev Nagar.</strong> This page lists the venues we have in Patliputra Colony first, then those on Boring Road and in Rajeev Nagar. Use the form above and our Wedding Expert will call with halls that fit your date, guests and budget.
    </p>
  </>
);

export default async function PatliputraVenuesPage() {
  const { venues } = await northPatnaVenues(AREA_LABEL);
  return (
    <>
      <JsonLd data={breadcrumbSchema} />
      <JsonLd data={faqSchema} />
      <LocalityVenuesPage
        breadcrumbLabel={AREA_LABEL}
        heroTitle={`Banquet Halls in ${AREA_LABEL}, Patna`}
        heroTagline='Weddings, receptions, engagements and birthdays near Boring Road and Rajeev Nagar — real venues, honest guidance, one free call.'
        content={CONTENT}
        venues={venues}
        venuesHeading={`Venues in ${AREA_LABEL}, Boring Road & nearby`}
        emptyNote='We are adding venues in Patliputra Colony. Meanwhile our Wedding Expert can suggest halls nearby that fit your date, guests and budget — fill in the form above.'
        nearbyAreas={NEARBY_AREAS}
        faqs={FAQS}
        whatsappMessage='Hi, I am looking for a banquet hall in Patliputra Colony, Patna. Please help.'
      />
    </>
  );
}
