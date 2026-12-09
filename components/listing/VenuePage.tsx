import Link from 'next/link';
import type { Vendor } from '@/types';
import type { VenueView } from '@/lib/listing/venueView';
import { SHAADI_PHONE, shaadiWhatsAppLink } from '@/lib/shaadiContact';
import { ONLINE_RATING_LABEL, VERIFIED_REVIEWS_LABEL, type PublicReview } from '@/lib/reviews/reviewView';
import { ASK_US } from '@/lib/listing/venueView';
import { venueCityCrumb } from '@/lib/listing/cityCrumb';
import VenueEnquiryCard from './VenueEnquiryCard';
import VenueGallery from './VenueGallery';
import CategoryPrices from './CategoryPrices';
import VenueProperty from './VenueProperty';
import type { PublicVenueProperty } from '@/lib/venue/property';
import VenuePackageButton from './VenuePackageButton';
import s from './venue.module.css';

// THE master venue page: every venue uses exactly this, filled from its own listing (lib/listing/venueView.ts).
// Layout (9 Dec 2026, founder's go-ahead): photos first (one large, up to four small), the name block with fact chips, section
// tabs, then two columns: the details on the left, and on the right a card that stays in view with the starting price, the
// enquiry form and Call / WhatsApp. Sections with nothing to show are left out; nothing is invented.
// Couples contact Shaadi Shopping (call, WhatsApp, enquiry), never the venue directly.
export interface VerifiedReviews { summary: { average: number; count: number } | null; reviews: PublicReview[] }

const Pin = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#8A6A2F" strokeWidth="1.8" aria-hidden="true"><path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z" /><circle cx="12" cy="9.5" r="2.5" /></svg>
);
const Star = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="#C9A86A" aria-hidden="true"><path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z" /></svg>
);
const PhoneIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2" /></svg>
);
const Tick = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#8A6A2F" strokeWidth="2" aria-hidden="true" style={{ flexShrink: 0 }}><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
);

// A tap on a photo opens the full-screen viewer at that photo (VenueGallery).
export default function VenuePage({ view: v, vendor, verified, property }: { view: VenueView; vendor: Vendor; verified: VerifiedReviews | null; property?: PublicVenueProperty | null }) {
  const whatsapp = shaadiWhatsAppLink(`Hi, I am interested in ${v.name} for my wedding. Please help me with the date and price.`);
  const pkgById = new Map(vendor.packages.map((p) => [p.id, p]));
  const startingPrice = v.facts.find((f) => f.label === 'Starting price')?.value ?? ASK_US;
  const chips = v.facts.filter((f) => f.label !== 'Starting price' && f.value !== ASK_US);
  const others = (vendor.categories ?? []).filter((c) => !c.isPrimary);
  const cityCrumb = venueCityCrumb(vendor.city);

  const hasAbout = Boolean(v.about || v.events.length > 0 || v.hours);
  const hasSpaces = Boolean(property) || v.spaces.length > 0;
  const hasPrices = (vendor.categories ?? []).some((c) => c.price || c.details?.length) || v.packages.length > 0;
  const hasReviews = Boolean(verified && verified.reviews.length > 0);
  const tabs = [
    hasAbout && { href: '#venue-about', label: 'Overview' },
    hasSpaces && { href: property ? '#venue-property' : '#venue-spaces', label: 'Halls & capacity' },
    v.amenities.length > 0 && { href: '#venue-facilities', label: 'Amenities' },
    hasPrices && { href: '#venue-prices', label: 'Prices' },
    hasReviews && { href: '#venue-reviews', label: 'Reviews' },
    { href: '#venue-location', label: 'Location' },
    v.faqs.length > 0 && { href: '#venue-faqs', label: 'FAQs' },
  ].filter((x): x is { href: string; label: string } => Boolean(x));

  return (
    <div className={s.page}>
      <section aria-labelledby="venue-name" className={s.hero}>
        <div className={s.wrap}>
          <nav aria-label="Breadcrumb" className={s.crumbs}>
            <Link href="/">Home</Link><span aria-hidden="true">›</span>
            {cityCrumb && <><Link href={cityCrumb.href}>{cityCrumb.label}</Link><span aria-hidden="true">›</span></>}
            <span style={{ color: '#221714', fontWeight: 600 }}>{v.name}</span>
          </nav>

          <VenueGallery name={v.name} photos={v.photos} video={v.video} />

          <div className={s.nameRow}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, minWidth: 0 }}>
              <p className={s.kicker}>{v.kind}</p>
              <h1 id="venue-name" className={s.h1}>{v.name}</h1>
              <p className={s.address}><Pin /><span>{v.address !== vendor.city ? v.address : v.place}</span></p>
              {/* Every other category this venue offers (PR 3), each linking to that category's page */}
              {others.length > 0 && (
                <p className={s.alsoOffers}>
                  Also offers:{' '}
                  {others.map((c, i) => (
                    <span key={c.slug}>
                      {i > 0 && ', '}
                      <Link href={`/cities/${vendor.city.trim().toLowerCase().replace(/\s+/g, '-')}/${c.slug}`}>{c.name}</Link>
                    </span>
                  ))}
                </p>
              )}
            </div>
            {verified?.summary ? (
              <span className={s.rating} title={VERIFIED_REVIEWS_LABEL}><Star /><b>{verified.summary.average}/5</b><span>{verified.summary.count} couple {verified.summary.count === 1 ? 'review' : 'reviews'}</span></span>
            ) : v.onlineRating ? (
              <span className={s.rating} title={ONLINE_RATING_LABEL}><Star /><b>{v.onlineRating.value}/5</b><span>{v.onlineRating.count} online {v.onlineRating.count === 1 ? 'review' : 'reviews'}</span></span>
            ) : null}
          </div>

          {chips.length > 0 && (
            <ul className={s.factChips}>
              {chips.map((f) => <li key={f.label}><span>{f.label}</span> {f.value}</li>)}
            </ul>
          )}
        </div>
      </section>

      <nav aria-label="On this page" className={s.tabs}>
        <div className={s.wrap}>
          {tabs.map((tab) => <a key={tab.href} href={tab.href}>{tab.label}</a>)}
        </div>
      </nav>

      <div className={`${s.wrap} ${s.layout}`}>
        <div className={s.main}>
          {hasAbout && (
            <section aria-labelledby="venue-about" className={s.block}>
              <h2 id="venue-about" className={s.h2}>About {v.name}</h2>
              {v.about && <p className={s.text} style={{ whiteSpace: 'pre-line' }}>{v.about}</p>}
              {v.hours && <p className={s.text}><b style={{ color: '#221714' }}>Open:</b> {v.hours}</p>}
              {v.events.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <p className={s.label}>Good for</p>
                  <ul className={s.chips} style={{ listStyle: 'none', margin: 0, padding: 0 }}>
                    {v.events.map((e) => <li key={e} className={s.chip}>{e}</li>)}
                  </ul>
                </div>
              )}
            </section>
          )}

          {/* Structured halls, lawns and rooms when the venue has them (PR 5); otherwise the spaces read from its listing text, as before */}
          {property ? <VenueProperty property={property} venueName={v.name} /> : v.spaces.length > 0 && (
            <section aria-labelledby="venue-spaces" className={s.block}>
              <h2 id="venue-spaces" className={s.h2}>Halls & capacity</h2>
              <div className={s.grid2}>
                {v.spaces.map((sp) => (
                  <div key={sp.name} className={s.space}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                      <span className={s.spaceIcon}>
                        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth="1.8" aria-hidden="true"><path d="M3 21h18M5 21V9l7-5 7 5v12M9 21v-6h6v6" /></svg>
                      </span>
                      <div>
                        <p style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>{sp.name}</p>
                        <p style={{ margin: '2px 0 0', fontSize: 13, color: '#6B5A4E' }}>{sp.kind}</p>
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 12 }}>
                      <div className={s.num}><p>Seated</p><p>{sp.seated}</p></div>
                      <div className={s.num}><p>Maximum</p><p>{sp.max}</p></div>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {v.amenities.length > 0 && (
            <section aria-labelledby="venue-facilities" className={s.block}>
              <h2 id="venue-facilities" className={s.h2}>Amenities & facilities</h2>
              <ul className={s.grid3}>
                {v.amenities.map((a) => <li key={a} className={s.amenity}><Tick />{a}</li>)}
              </ul>
            </section>
          )}

          {hasPrices && (
            <section aria-labelledby="venue-prices-heading" id="venue-prices" className={s.block}>
              <h2 id="venue-prices-heading" className={s.h2}>Prices & packages</h2>
              <div className={s.prices}><CategoryPrices vendor={vendor} /></div>
              {v.packages.length > 0 && (
                <div className={s.pkGrid}>
                  {v.packages.map((p) => {
                    const pkg = pkgById.get(p.id);
                    return (
                      <div key={p.id} className={s.pk}>
                        <p style={{ margin: 0, fontSize: 17, fontWeight: 700 }}>{p.name}</p>
                        <p className={s.pkPrice}>{p.price}{p.unit && <span> {p.unit}</span>}</p>
                        {p.points.length > 0 && <ul className={s.pkPoints}>{p.points.map((pt) => <li key={pt}>{pt}</li>)}</ul>}
                        {pkg?.notIncluded?.length ? <p className={s.pkNote}>Not included: {pkg.notIncluded.join(' · ')}</p> : null}
                        {pkg?.extraCharges?.length ? <p className={s.pkNote}>Extra charges: {pkg.extraCharges.join(' · ')}</p> : null}
                        {pkg?.conditions ? <p className={s.pkNote}>{pkg.conditions}</p> : null}
                        {pkg && <VenuePackageButton vendor={vendor} pkg={pkg} />}
                      </div>
                    );
                  })}
                </div>
              )}
              <p className={s.small}>Prices as listed by the venue. Your Wedding Expert confirms the final quotation for your date and guest count.</p>
            </section>
          )}

          {hasReviews && verified && (
            <section aria-labelledby="venue-reviews" className={s.block}>
              <h2 id="venue-reviews" className={s.h2}>From couples who booked {v.name}</h2>
              <p className={s.small} style={{ marginTop: -6 }}>{VERIFIED_REVIEWS_LABEL}</p>
              {verified.reviews.map((r, i) => (
                <figure key={i} className={s.review} style={{ margin: 0 }}>
                  {r.comment && <blockquote style={{ margin: 0, fontSize: 16, lineHeight: 1.7, color: '#4D3E36', whiteSpace: 'pre-line' }}>{r.comment}</blockquote>}
                  <figcaption style={{ marginTop: 8, fontSize: 14, fontWeight: 700 }}>
                    {r.authorName} · {r.rating}/5 <span style={{ fontWeight: 400, color: '#2F6B45' }}>· booked through Shaadi Shopping, {new Date(r.date).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' })}</span>
                  </figcaption>
                </figure>
              ))}
            </section>
          )}

          <section aria-labelledby="venue-location" className={s.block}>
            <h2 id="venue-location" className={s.h2}>Location</h2>
            <p className={s.address} style={{ margin: 0 }}><Pin /><span>{v.address}</span></p>
            <div className={s.map}>
              <iframe src={v.mapEmbedUrl} title={`Map of ${v.name}`} loading="lazy" referrerPolicy="no-referrer-when-downgrade" />
            </div>
            <a href={v.mapsLink} target="_blank" rel="noopener noreferrer" className={s.textLink}>Open in Google Maps</a>
          </section>

          {v.faqs.length > 0 && (
            <section aria-labelledby="venue-faqs" className={s.block}>
              <h2 id="venue-faqs" className={s.h2}>Questions about {v.name}</h2>
              {v.faqs.map((q, i) => (
                <details key={q.q} className={s.faq} open={i === 0}>
                  <summary>{q.q}</summary>
                  <p>{q.a}</p>
                </details>
              ))}
            </section>
          )}
        </div>

        <aside className={s.side} aria-label={`Check your date at ${v.name}`}>
          <div id="enquire" className={s.sideCard}>
            <div>
              <p className={s.label}>Starting from</p>
              <p className={s.sidePrice}>{startingPrice === ASK_US ? 'Price on request' : startingPrice}</p>
              {v.hours && <p className={s.sideHours}>Open {v.hours}</p>}
            </div>
            <VenueEnquiryCard slug={v.slug} name={v.name} city={vendor.city} />
            <div className={s.sideBtns}>
              <a href={`tel:${SHAADI_PHONE}`} className={s.btnLine}><PhoneIcon />Call</a>
              <a href={whatsapp} target="_blank" rel="noopener noreferrer" className={s.btnLine}>WhatsApp</a>
            </div>
            <p className={s.small} style={{ margin: 0 }}>Free for families. Your Wedding Expert confirms the date, hall and price with the venue.</p>
          </div>
        </aside>
      </div>

      <div className={s.bar}>
        <a href="#enquire" style={{ flex: 1, background: '#7A1238', color: '#fff' }}>Check date and price</a>
        <a href={`tel:${SHAADI_PHONE}`} style={{ padding: '0 18px', border: '1px solid #EADFCC', color: '#221714' }}>Call</a>
      </div>
    </div>
  );
}
