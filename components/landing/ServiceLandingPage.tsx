import Link from 'next/link';
import { ChevronRight, Phone, Sparkles } from 'lucide-react';
import { SHAADI_PHONE, SHAADI_PHONE_DISPLAY, shaadiWhatsAppLink } from '@/lib/shaadiContact';
import { QuickEnquiryForm } from '@/components/leads/QuickEnquiryForm';
import { VenueFilterList, type LocalityVenue } from '@/components/venues/VenueFilterList';
import type { LandingPage } from '@/lib/landing/pages';

// One layout for the service pages (wedding planning, destination weddings, lawn weddings, event venues), 14 Dec 2026.
// The enquiry form sits near the top, because these pages exist to bring in families who search for the service.
// `venues` are real published listings (or none); nothing is filled in to look busy.
export function ServiceLandingPage({ page, venues = [], venuesTitle }: { page: LandingPage; venues?: LocalityVenue[]; venuesTitle?: string }) {
  const wa = shaadiWhatsAppLink(page.whatsappMessage);
  return (
    <div className="min-h-screen bg-[#FFFAF5]">
      <section className="bg-[#1C1208] pb-20 pt-16 sm:pb-24 sm:pt-24 lg:pt-28">
        <div className="mx-auto max-w-4xl px-4 text-center sm:px-6 lg:px-8">
          <nav className="mb-6 flex flex-wrap items-center justify-center gap-2 text-xs text-[#C5A46D]/60" aria-label="Breadcrumb">
            <Link href="/" className="transition-colors hover:text-[#C5A46D]">Home</Link>
            <ChevronRight className="h-3 w-3" />
            <span className="text-[#C5A46D]">{page.breadcrumb}</span>
          </nav>
          <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-[#C5A46D]/30 bg-[#C5A46D]/15 px-3 py-1.5 text-[0.65rem] font-bold uppercase tracking-[0.18em] text-[#C5A46D]">
            <Sparkles className="h-3 w-3" /> {page.badge}
          </div>
          <h1 className="mb-5 text-3xl font-bold leading-tight text-white sm:text-4xl lg:text-5xl" style={{ fontFamily: 'var(--font-playfair, serif)' }}>{page.h1}</h1>
          <p className="mx-auto max-w-2xl text-base leading-relaxed text-white/70 sm:text-lg">{page.tagline}</p>
        </div>
      </section>

      <section className="relative mx-auto -mt-10 max-w-3xl px-4 sm:px-6 lg:px-8">
        <QuickEnquiryForm page={page.path} service={page.service} city={page.city} defaultEventType={page.eventType} placeLabel={page.placeLabel} heading={page.formHeading} />
      </section>

      <section className="mx-auto max-w-3xl px-4 py-14 sm:px-6 lg:px-8">
        <h2 className="mb-5 text-2xl font-bold text-[#2A1F1B]" style={{ fontFamily: 'var(--font-playfair, serif)' }}>{page.whatWeDoTitle}</h2>
        <ul className="grid gap-3 sm:grid-cols-2">
          {page.whatWeDo.map((item) => (
            <li key={item.title} className="rounded-xl border border-[#C5A46D]/20 bg-white px-4 py-4">
              <p className="text-sm font-semibold text-[#2A1F1B]">{item.title}</p>
              <p className="mt-1 text-sm leading-relaxed text-gray-600">{item.text}</p>
            </li>
          ))}
        </ul>
        <div className="mt-10 space-y-5 text-sm leading-relaxed text-gray-600 sm:text-base">{page.body.map((para) => <p key={para.slice(0, 40)}>{para}</p>)}</div>
      </section>

      {venues.length > 0 && (
        <section className="mx-auto max-w-5xl px-4 pb-14 sm:px-6 lg:px-8">
          <h2 className="mb-8 text-center text-2xl font-bold text-[#2A1F1B] sm:text-3xl" style={{ fontFamily: 'var(--font-playfair, serif)' }}>{venuesTitle}</h2>
          <VenueFilterList venues={venues} />
        </section>
      )}

      <section className="border-y border-[#C5A46D]/15 bg-white py-12">
        <div className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8">
          <h2 className="mb-6 text-center text-xl font-bold text-[#2A1F1B]" style={{ fontFamily: 'var(--font-playfair, serif)' }}>Also helpful</h2>
          <div className="grid gap-4 sm:grid-cols-3">
            {page.related.map(({ name, href, desc }) => (
              <Link key={href} href={href} className="group block rounded-xl border border-[#C5A46D]/15 px-4 py-4 transition-colors hover:border-[#C5A46D]/40">
                <p className="mb-1 flex items-center gap-1 text-sm font-semibold text-[#2A1F1B] transition-colors group-hover:text-[#8B1A4A]">{name} <ChevronRight className="h-3.5 w-3.5" /></p>
                <p className="text-xs leading-relaxed text-gray-500">{desc}</p>
              </Link>
            ))}
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-3xl px-4 py-14 sm:px-6 lg:px-8">
        <h2 className="mb-8 text-center text-2xl font-bold text-[#2A1F1B] sm:text-3xl" style={{ fontFamily: 'var(--font-playfair, serif)' }}>Questions families ask</h2>
        <div className="space-y-4">
          {page.faqs.map(({ q, a }) => (
            <div key={q} className="rounded-2xl border border-[#C5A46D]/15 bg-white px-6 py-5">
              <h3 className="mb-2 text-sm font-bold text-[#2A1F1B]">{q}</h3>
              <p className="text-sm leading-relaxed text-gray-600">{a}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="bg-[#8B1A4A] py-14">
        <div className="mx-auto max-w-3xl px-4 text-center sm:px-6 lg:px-8">
          <h2 className="mb-3 text-2xl font-bold text-white sm:text-3xl" style={{ fontFamily: 'var(--font-playfair, serif)' }}>Prefer to talk first?</h2>
          <p className="mx-auto mb-8 max-w-xl text-sm text-white/70">Call or WhatsApp our Wedding Expert. Tell us the date, the guests and the budget; we come back with options.</p>
          <div className="flex flex-col justify-center gap-3 sm:flex-row">
            <a href={wa} target="_blank" rel="noopener noreferrer" className="inline-flex items-center justify-center gap-2 rounded-full bg-[#25D366] px-8 py-4 text-sm font-bold text-white shadow-lg transition-all hover:opacity-90">WhatsApp us</a>
            <a href={`tel:${SHAADI_PHONE}`} className="inline-flex items-center justify-center gap-2 rounded-full border-2 border-white/30 px-8 py-4 text-sm font-semibold text-white transition-all hover:bg-white/10"><Phone className="h-4 w-4" /> {SHAADI_PHONE_DISPLAY}</a>
          </div>
        </div>
      </section>
    </div>
  );
}
