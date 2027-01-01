import type { Metadata } from 'next';
import { JsonLd } from '@/components/JsonLd';
import { northPatnaVenues } from '@/lib/venues/northPatna';
import { LocalityVenuesPage } from '@/components/venues/LocalityVenuesPage';
import { SITE_URL } from '@/lib/site/siteUrl';

const AREA_LABEL = 'Boring Road';

const BASE_URL = SITE_URL;
const PAGE_URL = `${BASE_URL}/venues/patna/boring-road`;
const WHATSAPP_MESSAGE = 'Hi, I am looking for a banquet hall near Boring Road, Patna. Please help.';
const TITLE = 'Banquet Halls near Boring Road, Patna';

export const metadata: Metadata = {
  title: TITLE,
  description:
    'Banquet halls near Boring Road, Patna — with Rajeev Nagar and Patliputra Colony next door. Compare real venues, get honest budget and parking guidance, and a free call back from a Shaadi Shopping Wedding Expert.',
  keywords: [
    'wedding venue boring road patna',
    'banquet hall boring road',
    'boring road patna wedding',
    'marriage hall near boring road',
    'banquet hall near boring road patna',
    'party hall boring road patna',
    'banquet hall rajeev nagar',
    'banquet hall patliputra colony',
  ],
  alternates: { canonical: PAGE_URL },
  openGraph: {
    title: TITLE,
    description: 'Banquet halls near Boring Road, Rajeev Nagar and Patliputra Colony — real venues and honest guidance.',
    url: PAGE_URL,
    type: 'website',
    locale: 'en_IN',
    siteName: 'ShaadiShopping',
  },
  robots: { index: true, follow: true },
};

const FAQS = [
  {
    q: 'Which banquet halls are near Boring Road?',
    a: 'This page lists the venues we have on and around Boring Road, together with those in Rajeev Nagar and Patliputra Colony, which are a few minutes away. For a hall that fits your date, guests and budget, fill in the form at the top and our Wedding Expert will call you.',
  },
  {
    q: 'What is a typical wedding budget in Patna?',
    a: 'Across Patna, banquet halls typically charge ₹999–₹1,600 per plate all-inclusive, and total wedding budgets commonly range from ₹5 lakh to ₹50 lakh depending on guest count, venue, and services.',
  },
  {
    q: 'Is parking difficult near Boring Road?',
    a: 'Boring Road is one of Patna\'s busiest commercial and dining destinations, so street parking near it is often congested, especially in the evenings. Any venue near this stretch should be asked for its dedicated on-site parking count.',
  },
  {
    q: 'Where can I shop for wedding essentials near Boring Road?',
    a: 'Boring Road is itself one of Patna\'s two best-known wedding-shopping corridors (alongside Bailey Road) — a strong stop for lehengas, jewellery, and wedding invitations regardless of which venue you ultimately book.',
  },
];

const breadcrumbSchema = {
  '@context': 'https://schema.org',
  '@type': 'BreadcrumbList',
  itemListElement: [
    { '@type': 'ListItem', position: 1, name: 'Home', item: BASE_URL },
    { '@type': 'ListItem', position: 2, name: 'Venues in Patna', item: `${BASE_URL}/cities/patna/venue` },
    { '@type': 'ListItem', position: 3, name: 'Boring Road', item: PAGE_URL },
  ],
};

const faqSchema = {
  '@context': 'https://schema.org',
  '@type': 'FAQPage',
  mainEntity: FAQS.map(({ q, a }) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })),
};

function buildLocalBusinessSchema(venue: { name: string; image: string; href: string; rating: number; reviewCount: number }) {
  return {
    '@context': 'https://schema.org',
    '@type': 'LocalBusiness',
    name: venue.name,
    image: venue.image,
    address: { '@type': 'PostalAddress', addressLocality: `${AREA_LABEL}, Patna`, addressRegion: 'Bihar', addressCountry: 'IN' },
    // Google reports a rating with no reviews as an error.
    ...(venue.reviewCount > 0 && { aggregateRating: { '@type': 'AggregateRating', ratingValue: venue.rating, reviewCount: venue.reviewCount, bestRating: 5 } }),
    url: `${BASE_URL}${venue.href}`,
  };
}

// A venue appears here only when its listing's area is Boring Road, Rajeev Nagar or Patliputra Colony (set by the team
// on the Areas screen). Nearby-but-elsewhere venues (e.g. Digha/Rukanpura) are never given one of these areas.
const NEARBY_AREAS = [
  { name: 'Rajeev Nagar', href: '/venues/patna/rajeev-nagar', desc: 'Next to Boring Road — halls close to home for north-west Patna.' },
  { name: 'Patliputra Colony', href: '/venues/patna/patliputra-colony', desc: 'A few minutes away — more halls nearby.' },
  { name: 'All Patna Venues', href: '/cities/patna/venue', desc: 'Compare every venue we list across Patna.' },
];

const CONTENT = (
  <>
    <p>
      Boring Road is one of Patna&apos;s best-known commercial roads — a central, heavily trafficked corridor
      lined with showrooms, restaurants, and shopping destinations that draws visitors from across the city.
      Its name and reputation make it a natural landmark for families in west and central Patna when they start
      thinking about where to host a wedding, even though the road itself is primarily commercial rather than a
      venue destination.
    </p>
    <p>
      <strong className="text-[#2A1F1B]">Average wedding budgets.</strong> Across Patna, banquet halls
      typically charge ₹999–₹1,600 per plate all-inclusive, and total wedding budgets commonly range from ₹5
      lakh to ₹50 lakh depending on guest count and the scale of décor and entertainment.
    </p>
    <p>
      <strong className="text-[#2A1F1B]">Best guest capacities.</strong> As a general rule across Patna,
      intimate weddings under 250 guests suit smaller, modern venues well, while larger celebrations of 400–600+
      guests need the scale of halls found in corridors like Danapur, Saguna Mor, or west Patna&apos;s
      Digha/Rukanpura belt. Always confirm a venue&apos;s seated dinner capacity specifically, since it is
      usually lower than the advertised maximum.
    </p>
    <p>
      <strong className="text-[#2A1F1B]">Parking and accessibility.</strong> Boring Road is one of Patna&apos;s
      busiest commercial and dining destinations, which means traffic and street parking near it can be
      genuinely congested, particularly in the evenings. If you&apos;re considering a venue anywhere near this
      corridor, ask specifically about dedicated on-site parking rather than relying on the road itself for
      guest vehicles.
    </p>
    <p>
      <strong className="text-[#2A1F1B]">Nearby wedding shopping.</strong> This is where Boring Road genuinely
      shines — along with Bailey Road, it&apos;s one of Patna&apos;s two most established wedding-shopping
      corridors, well known for bridal wear, jewellery, and invitation card shops. Many families plan a shopping
      trip here regardless of which locality they eventually choose for the venue itself.
    </p>
  </>
);

const EMPTY_NOTE =
  'We are adding venues around Boring Road. Meanwhile our Wedding Expert can suggest halls nearby that fit your date, guests and budget — fill in the form above.';

export default async function BoringRoadVenuesPage() {
  // 14 Dec 2026: venues of Boring Road, Rajeev Nagar and Patliputra Colony (lib/venues/northPatna.ts), Boring Road first.
  const { venues, first } = await northPatnaVenues(AREA_LABEL);

  return (
    <>
      <JsonLd data={breadcrumbSchema} />
      <JsonLd data={faqSchema} />
      {venues[0] && <JsonLd data={buildLocalBusinessSchema({ ...venues[0], reviewCount: first?.reviewCount ?? 0 })} />}

      <LocalityVenuesPage
        breadcrumbLabel={AREA_LABEL}
        heroTitle="Banquet Halls near Boring Road, Patna"
        heroTagline="Weddings, receptions and family functions on and around Boring Road, Rajeev Nagar and Patliputra Colony — real venues, honest guidance, one free call."
        venuesHeading="Venues near Boring Road, Rajeev Nagar & Patliputra"
        content={CONTENT}
        venues={venues}
        emptyNote={EMPTY_NOTE}
        nearbyAreas={NEARBY_AREAS}
        faqs={FAQS}
        whatsappMessage={WHATSAPP_MESSAGE}
      />
    </>
  );
}
