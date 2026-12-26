import type { Metadata } from 'next';
import Image from 'next/image';
import { notFound } from 'next/navigation';
import { MapPin, ShieldCheck, Users } from 'lucide-react';
import { vendorRepository, type VendorWithRelations } from '@/repositories/vendor.repository';
import { categoryRepository } from '@/repositories/category.repository';
import { toListing } from '@/lib/listing/venueListing';
import { toVenueView } from '@/lib/listing/venueView';
import { SITE_URL } from '@/lib/site/siteUrl';
import { CheckDateForm } from '@/components/leads/CheckDateForm';

// "Check your date at <venue>" (26 Dec 2026): the page an ad links to, e.g.
//   https://www.shaadishopping.com/check-date/<venue-slug>?utm_source=instagram&utm_campaign=jan-dates
// The family confirms their mobile with a WhatsApp code before the enquiry is saved (lib/leads/verifiedEnquiry.ts),
// so fake and careless taps never reach the CRM. Not for Google: it repeats the venue page, which stays the page to rank.
// No prices here on purpose: the team gives today's price on the call.
export const revalidate = 3600;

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
  return {
    title: `Check your date at ${row.name}`,
    description: `Is your date free at ${row.name}? Tell us the date and guests, confirm your WhatsApp number, and our team calls you with availability and today's price.`,
    alternates: { canonical: `${SITE_URL}/venues/${row.slug}` },
    robots: { index: false, follow: true },
  };
}

export default async function CheckDatePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const row = await loadVenue(slug);
  if (!row) notFound();
  const view = toVenueView(toListing(row));
  // the capacity only when the venue gave one ("Ask us" says nothing on this page)
  const guestsFact = view.facts.find((f) => f.label === 'Guests')?.value;
  const guests = guestsFact && /\d/.test(guestsFact) ? guestsFact : null;
  const photos = view.photos.slice(0, 3);

  return (
    <main className="min-h-screen bg-[#FBF7F1] pb-16">
      {/* Below the fixed site header (same top space as the landing pages). On a phone the form comes straight after the
          venue's name, so a visitor from an ad sees it at once; on a laptop it sits on the right. */}
      <section className="mx-auto grid max-w-5xl gap-6 px-4 pt-20 sm:pt-24 lg:grid-cols-[1.1fr_1fr] lg:items-start lg:pt-32">
        <div>
          {photos.length > 0 && (
            <div className="grid grid-cols-3 gap-2 overflow-hidden rounded-2xl">
              {photos.map((src, i) => (
                <div key={src} className={`relative ${i === 0 ? 'col-span-3 aspect-[16/9]' : 'aspect-[4/3]'} ${photos.length === 2 && i === 1 ? 'col-span-3' : ''} ${i > 0 ? 'hidden sm:block' : ''}`}>
                  <Image src={src} alt={i === 0 ? view.name : ''} fill priority={i === 0} sizes={i === 0 ? '(max-width: 1024px) 100vw, 55vw' : '(max-width: 1024px) 50vw, 27vw'} className="object-cover" />
                </div>
              ))}
            </div>
          )}
          <h1 className="mt-5 text-3xl font-bold text-[#2A1F1B] sm:text-4xl" style={{ fontFamily: 'var(--font-playfair, serif)' }}>
            Check your date at {view.name}
          </h1>
          <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-[15px] text-[#6B5B4D]">
            {view.place && <li className="flex items-center gap-1.5"><MapPin className="h-4 w-4 text-[#7A1238]" aria-hidden />{view.place}</li>}
            {guests && <li className="flex items-center gap-1.5"><Users className="h-4 w-4 text-[#7A1238]" aria-hidden />Guests: {guests}</li>}
          </ul>
        </div>
        <div className="lg:row-span-2">
          <CheckDateForm venueSlug={view.slug} venueName={view.name} />
        </div>
        <div>
          <ol className="space-y-2 text-[15px] text-[#2A1F1B]">
            <li><span className="font-semibold text-[#7A1238]">1.</span> Tell us your date, guests and event.</li>
            <li><span className="font-semibold text-[#7A1238]">2.</span> Confirm your number with the code we send on WhatsApp.</li>
            <li><span className="font-semibold text-[#7A1238]">3.</span> Our team calls you with the free dates and today&apos;s price.</li>
          </ol>
          <p className="mt-4 flex items-start gap-2 text-sm text-[#6B5B4D]">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#1F7A4D]" aria-hidden />
            Your number goes only to our team and {view.name}. No spam.
          </p>
          <a href={`/venues/${view.slug}`} className="mt-3 inline-block text-sm font-semibold text-[#7A1238] underline">See all photos and details of {view.name}</a>
        </div>
      </section>
    </main>
  );
}
