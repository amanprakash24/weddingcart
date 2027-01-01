import { listingGaps } from '@/lib/listing/complete';
import { venueSeoDescription, venueSeoTitle } from '@/lib/listing/venueSeo';
import { notFound } from 'next/navigation';
import { forwardOldAddress } from '@/lib/listing/oldAddress';
import { venuePublicPropertyService } from '@/services/venuePublicProperty.service';
import type { Metadata } from 'next';
import { JsonLd } from '@/components/JsonLd';
import { venueCityCrumb } from '@/lib/listing/cityCrumb';
import VenuePage from '@/components/listing/VenuePage';
import { vendorRepository, type VendorWithRelations } from '@/repositories/vendor.repository';
import { categoryRepository } from '@/repositories/category.repository';
import { reviewService } from '@/services/review.service';
import { toLegacyVendor } from '@/lib/serializers/vendor';
import { toPublicVendor } from '@/lib/vendor/publicVendor';
import { toVenueView } from '@/lib/listing/venueView';
import { toListing } from '@/lib/listing/venueListing';
import type { Vendor } from '@/types';
import { SITE_URL } from '@/lib/site/siteUrl';
import { venueMapSchema } from '@/lib/location/mapSchema';

// The master venue page (founder-approved design, 19 Nov 2026): every published venue, at /venues/<slug>, rendered by
// the one template in components/listing/VenuePage.tsx from its own listing. A new venue needs no new page.
// Old /vendors/<venue-slug> links forward here permanently (app/vendors/[id]/page.tsx, next.config.ts).
export const revalidate = 3600;

const BASE_URL = SITE_URL;

export async function generateStaticParams() {
  try {
    const venue = await categoryRepository.findBySlug('venue');
    if (!venue) return [];
    const { data } = await vendorRepository.findMany({ where: { status: 'PUBLISHED', categoryId: venue.id } });
    return data.map((v) => ({ slug: v.slug }));
  } catch {
    return [];
  }
}

// A published venue, or null (unknown slug, not published yet, or not a venue).
async function loadVenue(slug: string): Promise<VendorWithRelations | null> {
  try {
    const row = await vendorRepository.findBySlug(slug);
    if (!row || row.status !== 'PUBLISHED') return null;
    const category = await categoryRepository.findById(row.categoryId);
    return category?.slug === 'venue' ? row : null;
  } catch {
    return null;
  }
}


export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const row = await loadVenue(slug);
  if (!row) return { title: 'Not Found', robots: { index: false, follow: false } };
  const v = toVenueView(toListing(row));
  const url = `${BASE_URL}/venues/${v.slug}`;
  // Price, photos and reviews first, short enough not to be cut off in search results (lib/listing/venueSeo.ts, 23 Dec 2026)
  const title = venueSeoTitle(v);
  const fact = (label: string) => {
    const value = v.facts.find((f) => f.label === label)?.value;
    return value && value !== 'Ask us' ? value : null;
  };
  const description = venueSeoDescription({ name: v.name, place: v.place, starting: fact('Starting price'), guests: fact('Guests'), rating: v.onlineRating });
  const image = v.photos[0];
  return {
    title,
    description,
    alternates: { canonical: url },
    robots: { index: listingGaps(row).length === 0, follow: true }, // not while something is missing (lib/listing/complete.ts)
    openGraph: { title, description, url, type: 'website', locale: 'en_IN', images: image ? [{ url: image, width: 1200, height: 630, alt: v.name }] : [] },
    twitter: { card: 'summary_large_image', title, description, images: image ? [image] : [] },
  };
}

export default async function VenueSlugPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const row = await loadVenue(slug);
  if (!row) {
    await forwardOldAddress(slug, 'listing'); // an old address of a listing whose address was changed
    notFound();
  }

  const view = toVenueView(toListing(row));
  // Only public fields reach the browser: no owner name, phone or email.
  const vendor = toPublicVendor(toLegacyVendor(row, 'venue')) as Vendor;
  const verified = await reviewService.publicForVendor(row.id).catch(() => null);
  // The venue's halls, lawns and rooms as approved for the public (PR 5): public names only, never Venue OS's own names.
  const property = await venuePublicPropertyService.forListing(row).catch(() => null);
  const url = `${BASE_URL}/venues/${view.slug}`;

  const venueJsonLd = {
    '@context': 'https://schema.org',
    '@type': ['LocalBusiness', 'EventVenue'],
    '@id': url,
    name: view.name,
    description: view.about || undefined,
    image: view.photos.length > 0 ? view.photos : undefined,
    url,
    address: { '@type': 'PostalAddress', streetAddress: view.address, addressLocality: row.city, addressCountry: 'IN' },
    ...(row.guestCapacity ? { maximumAttendeeCapacity: row.guestCapacity } : {}),
    // 14 Dec 2026: the venue's own Google Maps place (its Google Business Profile), so Google can tie this page to that
    // business. Only the link the venue or team entered — never a search link made up from the address.
    ...venueMapSchema(row.mapLink),
    ...(row.reviewCount > 0 ? { aggregateRating: { '@type': 'AggregateRating', ratingValue: row.rating, reviewCount: row.reviewCount, bestRating: 5 } } : {}),
  };
  const cityCrumb = venueCityCrumb(row.city);
  const breadcrumbJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    // the same crumbs the page shows (lib/listing/cityCrumb.ts)
    itemListElement: [
      { name: 'Home', item: BASE_URL },
      ...(cityCrumb ? [{ name: cityCrumb.label, item: `${BASE_URL}${cityCrumb.href}` }] : []),
      { name: view.name, item: url },
    ].map((c, i) => ({ '@type': 'ListItem', position: i + 1, ...c })),
  };
  // The same questions and answers the page shows.
  const faqJsonLd = view.faqs.length > 0
    ? { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: view.faqs.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })) }
    : null;

  return (
    <>
      <JsonLd data={venueJsonLd} />
      <JsonLd data={breadcrumbJsonLd} />
      {faqJsonLd && <JsonLd data={faqJsonLd} />}
      <VenuePage view={view} vendor={vendor} verified={verified} property={property} />
    </>
  );
}
