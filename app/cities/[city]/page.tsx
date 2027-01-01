import { LISTED } from '@/lib/listing/complete';
import { Suspense } from 'react';
import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { JsonLd } from '@/components/JsonLd';
import CityPageClient from '@/components/CityPageClient';
import { vendorRepository } from '@/repositories/vendor.repository';
import { toLegacyVendors } from '@/lib/serializers/vendor';
import { BIHAR_CITIES } from '@/data/biharCities';
import { OTHER_CITIES } from '@/data/otherCities';
import { MIN_LISTINGS_TO_INDEX } from '@/lib/seo/categoryIndexing';
import type { Vendor } from '@/types';
import { SITE_URL } from '@/lib/site/siteUrl';

export const dynamic = 'force-dynamic';
export const revalidate = 3600;

const BASE_URL = SITE_URL;

// ── City registry ────────────────────────────────────────────────────────────

const CITIES: Record<string, { name: string; state: string; heroImage: string }> = {
  patna:     { name: 'Patna',     state: 'Bihar',        heroImage: 'https://images.unsplash.com/photo-1519167758481-83f550bb49b3?w=1920&q=80' },
  ...OTHER_CITIES,
  // Bihar expansion cities — served from the Patna vendor network, fully indexed
  ...BIHAR_CITIES,
};

// ── City-specific FAQs ───────────────────────────────────────────────────────

const CITY_FAQS: Record<string, { q: string; a: string }[]> = {
  patna: [
    {
      q: 'What are the best wedding venues in Patna?',
      a: 'Top wedding venues in Patna include Sayamwar Hall & Homestay in Danapur, premium banquet halls on Bailey Road, garden lawns in Phulwari Sharif, and riverside properties. ShaadiShopping lists all verified venues with real packages and pricing.',
    },
    {
      q: 'How much does a wedding cost in Patna, Bihar?',
      a: 'A mid-range wedding in Patna for 300–500 guests costs ₹8–20 lakh including venue, catering, décor, and photography. Budget weddings start from ₹3–5 lakh. Grand celebrations for 700+ guests with full décor, live entertainment, and SFX can reach ₹30–50 lakh.',
    },
    {
      q: 'What is the best wedding season in Bihar?',
      a: 'The peak wedding season in Bihar runs from October to February, with the most auspicious muhurat dates in November, December, and January. Weddings in this window enjoy pleasant weather and the full availability of baraat bands and outdoor venues.',
    },
    {
      q: 'Can I find all wedding vendors in Patna on ShaadiShopping?',
      a: 'Yes — ShaadiShopping lists verified wedding vendors across all categories in Patna: venues, makeup artists, mehndi artists, caterers, decorators, photographers, DJs, and wedding planners. Compare packages and get free quotes from all vendors in one place.',
    },
    {
      q: 'Does ShaadiShopping cover Danapur and surrounding areas of Patna?',
      a: 'Yes. Our Patna listings include vendors and venues from Danapur, Phulwari Sharif, Patna Sahib, Kankarbagh, Boring Road, Bailey Road, and all major localities within the Patna district.',
    },
  ],
};

function biharCityFaqs(slug: string, name: string) {
  const info = BIHAR_CITIES[slug];
  return [
    {
      q: `Does ShaadiShopping provide wedding services in ${name}?`,
      a: `Yes. ShaadiShopping is headquartered in Patna and coordinates weddings across all of Bihar, including ${name} — ${info?.knownFor ?? 'a key wedding market in Bihar'}. ${info?.serviceNote ?? ''}`,
    },
    {
      q: `How much does a wedding cost in ${name}, Bihar?`,
      a: `A mid-range wedding in ${name} for 300–500 guests typically costs ₹6–18 lakh including venue, catering, décor, and photography — generally more affordable than metro cities. Budget weddings start from ₹3–5 lakh. Call ShaadiShopping for a free custom estimate.`,
    },
    {
      q: `Do Patna wedding vendors travel to ${name}?`,
      a: `Yes — our verified decorators, photographers, makeup artists, caterers, DJs and baraat bands regularly serve weddings in ${name} and across Bihar. Travel and logistics are included in your quote upfront, with no hidden charges.`,
    },
    {
      q: `What is the best wedding season in ${name}?`,
      a: `The peak wedding season in Bihar runs from October to February, aligned with the most auspicious muhurat dates in November, December and January. Book vendors 4–6 months ahead for weddings in ${name} during this window.`,
    },
    {
      q: `How do I start planning my wedding in ${name} with ShaadiShopping?`,
      a: `Call or WhatsApp +91-76460-28228 for a free consultation. Our wedding expert will understand your date, guest count and budget, then shortlist verified vendors for your ${name} wedding — venue, catering, décor, photography and more.`,
    },
  ];
}

// Cities outside Bihar: only what is true with one or two listings there (1 Jan 2027).
function defaultFaqs(name: string, state: string) {
  return [
    {
      q: `Which wedding vendors can I find in ${name}?`,
      a: `The venues and vendors listed on this page are in ${name}, ${state}. We are adding more. If you need something that is not listed yet, tell us and a Wedding Expert will help you look for it.`,
    },
    {
      q: `How do I get a price from a vendor in ${name}?`,
      a: `Open the listing and send your date and number of guests. ShaadiShopping checks the price and the date with the vendor and comes back to you. Asking is free.`,
    },
    {
      q: `Can ShaadiShopping plan a wedding in ${name}?`,
      a: `ShaadiShopping is based in Patna, Bihar. Call or WhatsApp +91-76460-28228 with your date and city, and a Wedding Expert will tell you what we can arrange in ${name}.`,
    },
  ];
}

// ── SSR: pre-fetch initial vendors ───────────────────────────────────────────

async function getInitialVendors(cityName: string, isBihar: boolean): Promise<{ vendors: Vendor[]; fromNetwork: boolean }> {
  try {
    const { data } = await vendorRepository.findMany({
      where: { city: cityName, ...LISTED },
      orderBy: [{ isFeatured: 'desc' }, { rating: 'desc' }],
      take: 6,
    });
    if (data.length > 0) {
      return { vendors: await toLegacyVendors(data), fromNetwork: false };
    }
    // Bihar cities without local listings: show the Patna network vendors that
    // serve them, so the page is never an empty soft-404.
    if (isBihar && cityName !== 'Patna') {
      const { data: network } = await vendorRepository.findMany({
        where: { city: 'Patna', ...LISTED },
        orderBy: [{ isFeatured: 'desc' }, { rating: 'desc' }],
        take: 6,
      });
      return { vendors: await toLegacyVendors(network), fromNetwork: true };
    }
    return { vendors: [], fromNetwork: false };
  } catch {
    return { vendors: [], fromNetwork: false };
  }
}

// ── Static params (pre-renders all city pages at build time) ─────────────────

export function generateStaticParams() {
  return Object.keys(CITIES).map((city) => ({ city }));
}

// ── Metadata ─────────────────────────────────────────────────────────────────

export async function generateMetadata({
  params,
}: {
  params: Promise<{ city: string }>;
}): Promise<Metadata> {
  const { city } = await params;
  const meta = CITIES[city.toLowerCase()];
  if (!meta) return { title: 'City Not Found' };

  const { name, state } = meta;
  const url = `${BASE_URL}/cities/${city}`;
  const isPatna = city.toLowerCase() === 'patna';
  const isBihar = state === 'Bihar';
  const title = isPatna
    ? `Wedding Venues & Vendors in Patna, Bihar`
    : isBihar
      ? `Wedding Venues & Vendors in ${name}, Bihar`
      : `Wedding Venues & Vendors in ${name}`;
  const description = isPatna
    ? `Plan your shaadi in Patna, Bihar with Patna's trusted wedding planning platform. Compare verified wedding venues, makeup artists, caterers, decorators & photographers, with one dedicated Wedding Expert from booking to vidaai.`
    : isBihar
      ? `Plan your shaadi in ${name}, Bihar with ShaadiShopping — Bihar's most trusted wedding platform. Verified venues, makeup artists, caterers, decorators & photographers serving ${name}. Free expert consultation.`
      : `Wedding venues and vendors in ${name}, ${state} on ShaadiShopping, with photos and details. Tell us your date and guests, and a Wedding Expert helps you free.`;
  const ogImage = meta.heroImage.split('?')[0] + '?w=1200&h=630&fit=crop&q=80';

  // Outside Bihar: noindex until the city has enough real listings (the sitemap uses the same rule).
  // Bihar cities are indexed — they are genuinely served from the Patna network.
  const indexable = isBihar || (await vendorRepository.count({ city: name, ...LISTED })) >= MIN_LISTINGS_TO_INDEX;

  return {
    title,
    description,
    keywords: [
      `wedding vendors ${name}`, `wedding venues ${name}`,
      `wedding planning ${name}`, `bridal makeup ${name}`,
      `wedding caterers ${name}`, `wedding photographers ${name}`,
      `wedding decorators ${name}`, `${name} wedding services`,
      `shaadi vendors ${name}`, `shaadi planning ${name}`,
      `vivah vendors ${name}`, `shadi planning ${name}`,
      `marriage vendors ${name}`, ...(isBihar ? ['wedding vendors Bihar'] : []),
      `marriage hall ${name}`, `banquet hall ${name}`,
      `shaadi ${name}`, `wedding planner ${name}`,
    ],
    alternates: { canonical: url },
    robots: { index: indexable, follow: true },
    openGraph: {
      title,
      description,
      url,
      type: 'website',
      locale: 'en_IN',
      images: [{ url: ogImage, width: 1200, height: 630, alt: `Wedding vendors in ${name}` }],
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: [ogImage],
    },
  };
}

// ── Page ─────────────────────────────────────────────────────────────────────

export default async function CityPage({ params }: { params: Promise<{ city: string }> }) {
  const { city } = await params;
  const meta = CITIES[city.toLowerCase()];
  if (!meta) notFound();

  const { name, state, heroImage } = meta;
  const url = `${BASE_URL}/cities/${city}`;
  const citySlug = city.toLowerCase();
  const isBihar = state === 'Bihar';
  const faqs =
    CITY_FAQS[citySlug] ??
    (isBihar ? biharCityFaqs(citySlug, name) : defaultFaqs(name, state));
  const { vendors: initialVendors, fromNetwork } = await getInitialVendors(name, isBihar);
  // Outside Bihar a city opens with its first published listing; until then its page leads to Patna (temporary redirect).
  if (!isBihar && initialVendors.length === 0) redirect('/cities/patna');

  const breadcrumbJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: BASE_URL },
      { '@type': 'ListItem', position: 2, name: 'Cities', item: `${BASE_URL}/cities` },
      { '@type': 'ListItem', position: 3, name: name, item: url },
    ],
  };

  const faqJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: faqs.map(({ q, a }) => ({
      '@type': 'Question',
      name: q,
      acceptedAnswer: { '@type': 'Answer', text: a },
    })),
  };

  // Our own business, so only where we really work from: no Kolkata or Jaipur address is claimed.
  const localBusinessJsonLd = isBihar && {
    '@context': 'https://schema.org',
    '@type': 'LocalBusiness',
    name: `ShaadiShopping — Wedding Vendors in ${name}`,
    description: `Verified wedding vendors in ${name}, ${state}. Compare venues, makeup artists, caterers, decorators, photographers & more.`,
    url,
    areaServed: {
      '@type': 'City',
      name,
      containedInPlace: {
        '@type': 'State',
        name: state,
        containedInPlace: { '@type': 'Country', name: 'India' },
      },
    },
    address: {
      '@type': 'PostalAddress',
      addressLocality: name,
      addressRegion: state,
      addressCountry: 'IN',
    },
    telephone: '+91-76460-28228',
    '@id': url,
  };

  return (
    <>
      <JsonLd data={breadcrumbJsonLd} />
      <JsonLd data={faqJsonLd} />
      {localBusinessJsonLd && <JsonLd data={localBusinessJsonLd} />}
      <Suspense>
        <CityPageClient
          cityName={name}
          stateName={state}
          faqs={faqs}
          heroImage={heroImage}
          initialVendors={initialVendors}
          networkFallback={fromNetwork ? 'Patna' : undefined}
        />
      </Suspense>
    </>
  );
}
