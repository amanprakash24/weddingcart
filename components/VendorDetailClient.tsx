'use client';

import { useState, useEffect } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import CategoryPrices, { PriceList } from '@/components/listing/CategoryPrices';
import { UNIT_LABEL } from '@/lib/vendorCategories/pricing';
import { Star, MapPin, ChevronLeft, ChevronRight, CheckCircle, Phone, Calendar, Users, X, ShoppingCart, ChevronRight as CR, Check, MessageCircle, Play } from 'lucide-react';

const CITIES = ['Patna', 'Delhi', 'Mumbai', 'Jaipur', 'Bangalore', 'Chennai', 'Hyderabad', 'Kolkata', 'Udaipur', 'Goa'];
// Categories where guest count makes sense
const GUEST_COUNT_CATEGORIES = new Set(['venue', 'catering', 'accommodation', 'hospitality', 'planning', 'decorator']);
import { Vendor, Package } from '@/types';
import { useCart } from '@/context/CartContext';
import { useViewer, VIEWER_Z_INDEX } from '@/components/ui/useViewer';
import { getShaadiPhone } from '@/lib/shaadiPhone';
import { checkEnquiryForm, isTenDigitPhone, submitEnquiry } from '@/lib/enquiry/publicEnquiry';
import { ONLINE_RATING_LABEL, VERIFIED_REVIEWS_LABEL, type PublicReview } from '@/lib/reviews/reviewView';
import { descriptionBlocks, priceRangeText, startingPrice as startingPriceOf } from '@/lib/vendor/listing';

function whatsappUrl(vendorId: string, vendorName: string) {
  const number = `91${getShaadiPhone(vendorId)}`;
  const text = encodeURIComponent(
    `Hi! I found ${vendorName} on ShaadiShopping and I'm interested in booking. Could you please share availability and package details?`
  );
  return `https://wa.me/${number}?text=${text}`;
}

function formatCategory(category: string) {
  return category.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

// verified: published reviews from Shaadi Shopping couples (Roadmap 1.4), read on the server. Never blended with the vendor's
// hand-entered online rating (vendor.rating / reviewCount), which is shown only when it has a count, and labelled.
interface Props { id: string; verified?: { summary: { average: number; count: number } | null; reviews: PublicReview[] } | null; initialVendor?: Vendor | null }

export default function VendorDetailClient({ id, verified = null, initialVendor = null }: Props) {
  const [vendor, setVendor] = useState<Vendor | null>(initialVendor);
  const [loading, setLoading] = useState(!initialVendor);
  const [imgIdx, setImgIdx] = useState(0);
  const [lightbox, setLightbox] = useState<number | null>(null);
  const [showEnquiry, setShowEnquiry] = useState(false);
  const [showVirtualTour, setShowVirtualTour] = useState(false);
  const [enquiryForm, setEnquiryForm] = useState({ name: '', phone: '', email: '', city: 'Patna', eventDate: '', guestCount: '', eventType: 'wedding', message: '' });
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [enquiryError, setEnquiryError] = useState('');
  const { addItem, removeItem, items } = useCart();
  useViewer(lightbox !== null, () => setLightbox(null));
  useViewer(showVirtualTour, () => setShowVirtualTour(false));

  useEffect(() => {
    fetch(`/api/vendors/${id}`)
      .then((r) => r.json())
      .then((d) => { if (d.success) setVendor(d.data); })
      .catch(() => {}) // the listing that came with the page stays
      .finally(() => setLoading(false));
  }, [id]);

  // Check if a specific package is already in cart
  const isInCart = (pkgId: string) =>
    items.some((i) => i.vendor.id === vendor?.id && i.package.id === pkgId);

  const handleAddToCart = (pkg: Package) => {
    if (!vendor) return;

    // Toggle: if this exact package is in cart, remove it
    if (isInCart(pkg.id)) {
      removeItem(vendor.id, pkg.id);
      return;
    }

    // One vendor per category: remove any existing item from the same category
    const existingInCategory = items.find((i) => i.vendor.category === vendor.category);
    if (existingInCategory) {
      removeItem(existingInCategory.vendor.id, existingInCategory.package.id);
    }

    addItem(vendor, pkg);
  };

  const isValidPhone = isTenDigitPhone;

  const handleEnquiry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!vendor) return;
    setEnquiryError('');
    const problem = checkEnquiryForm(enquiryForm);
    if (problem) { setEnquiryError(problem); return; }
    setSubmitting(true);
    try {
      // The enquiry route looks the vendor up by SLUG in `vendorId` (services/enquiry.service.ts). This form sent the
      // database id, so every enquiry was refused with a 404 while the page said "sent". The page's own id is the slug.
      const result = await submitEnquiry({
        vendorId: vendor.slug || id,
        vendorName: vendor.name,
        vendorCategory: vendor.category,
        ...enquiryForm,
      });
      if (!result.ok) { setEnquiryError(result.message); return; }
      setSubmitted(true);
      if (typeof window !== 'undefined' && typeof (window as unknown as { gtag?: (...args: unknown[]) => void }).gtag === 'function') {
        (window as unknown as { gtag: (...args: unknown[]) => void }).gtag('event', 'generate_lead', {
          event_category: 'Enquiry',
          vendor_name: vendor.name,
          vendor_category: vendor.category,
          vendor_city: vendor.city,
          event_type: enquiryForm.eventType,
        });
      }
      setTimeout(() => { setShowEnquiry(false); setSubmitted(false); }, 3000);
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) return (
    <div className="pt-16 min-h-screen">
      <div className="skeleton h-96" />
      <div className="max-w-7xl mx-auto px-4 py-8 grid grid-cols-1 lg:grid-cols-3 gap-8">
        <div className="lg:col-span-2 space-y-4">
          <div className="skeleton h-10 w-2/3 rounded-xl" />
          <div className="skeleton h-6 w-1/3 rounded-xl" />
          <div className="skeleton h-40 rounded-xl" />
        </div>
        <div className="skeleton h-80 rounded-xl" />
      </div>
    </div>
  );

  if (!vendor) return (
    <div className="pt-24 min-h-screen flex items-center justify-center">
      <div className="text-center">
        <h2 className="text-2xl font-bold text-gray-700 mb-4">Vendor not found</h2>
        <Link href="/" className="text-amber-600 hover:underline">Back to home</Link>
      </div>
    </div>
  );

  const images = vendor.images?.length ? vendor.images : [vendor.image];
  const citySlug = vendor.city.toLowerCase();
  const categoryLabel = formatCategory(vendor.category);
  const hasPerPlate = vendor.packages.some(
    (p) => p.isPerPlate === true || p.features.some((f) => f.toLowerCase().includes('per plate'))
  );
  const startingPrice = startingPriceOf(vendor.priceMin, vendor.packages.map((p) => p.price), hasPerPlate);
  // Only facts this vendor really has: a new listing shows no row of dashes and zeros.
  const quickStats = [
    { icon: Star, label: ONLINE_RATING_LABEL, value: vendor.reviewCount > 0 ? `${vendor.rating}/5 (${vendor.reviewCount})` : null },
    { icon: Users, label: 'Couple reviews', value: verified?.summary ? `${verified.summary.average}/5 (${verified.summary.count})` : null },
    { icon: ShoppingCart, label: 'Packages', value: vendor.packages.length ? vendor.packages.length.toString() : null },
  ].filter((s) => s.value);

  return (
    <div className="pt-16">
      {/* Image Hero */}
      <section className="relative h-72 sm:h-[420px] overflow-hidden bg-gray-900">
        <div className="absolute inset-0">
          {images.map((src, i) => (
            <div key={src} className={`absolute inset-0 transition-opacity duration-700 ${i === imgIdx ? 'opacity-100' : 'opacity-0'}`}>
              <Image src={src} alt={`${vendor.name} — ${categoryLabel} in ${vendor.city}`} fill sizes="100vw" className="object-cover" priority={i === 0} />
              <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent" />
            </div>
          ))}
        </div>

        {/* Controls */}
        {images.length > 1 && (
          <>
            <button onClick={() => setImgIdx((i) => (i - 1 + images.length) % images.length)} className="absolute left-4 top-1/2 -translate-y-1/2 z-10 w-10 h-10 flex items-center justify-center bg-black/40 hover:bg-black/60 text-white rounded-full transition-all">
              <ChevronLeft className="w-5 h-5" />
            </button>
            <button onClick={() => setImgIdx((i) => (i + 1) % images.length)} className="absolute right-4 top-1/2 -translate-y-1/2 z-10 w-10 h-10 flex items-center justify-center bg-black/40 hover:bg-black/60 text-white rounded-full transition-all">
              <ChevronRight className="w-5 h-5" />
            </button>
            <div className="absolute bottom-4 left-1/2 -translate-x-1/2 flex gap-1.5 z-10">
              {images.map((_, i) => (
                <button key={i} onClick={() => setImgIdx(i)} className={`rounded-full transition-all ${i === imgIdx ? 'w-5 h-1.5 bg-white' : 'w-1.5 h-1.5 bg-white/50'}`} />
              ))}
            </div>
          </>
        )}

        {/* Breadcrumb */}
        <div className="absolute top-4 left-4 z-10">
          <nav className="flex items-center gap-2 text-white/80 text-sm">
            <Link href="/" className="hover:text-white">Home</Link>
            <CR className="w-3.5 h-3.5" />
            <Link href={`/cities/${citySlug}`} className="hover:text-white">{vendor.city}</Link>
            <CR className="w-3.5 h-3.5" />
            <Link href={`/cities/${citySlug}/${vendor.category}`} className="hover:text-white">{categoryLabel}</Link>
            <CR className="w-3.5 h-3.5" />
            <span className="text-white line-clamp-1">{vendor.name}</span>
          </nav>
        </div>

        {/* Virtual tour badge */}
        {vendor.virtualTourVideo && (
          <button
            onClick={() => setShowVirtualTour(true)}
            className="absolute inset-0 z-10 m-auto flex flex-col items-center justify-center gap-2 w-fit h-fit group"
            aria-label="Watch virtual tour"
          >
            <span className="w-16 h-16 sm:w-20 sm:h-20 rounded-full bg-white/90 group-hover:bg-white flex items-center justify-center shadow-lg transition-all group-hover:scale-105">
              <Play className="w-7 h-7 sm:w-8 sm:h-8 text-amber-600 fill-amber-600 ml-1" />
            </span>
            <span className="px-3 py-1 rounded-full bg-black/50 text-white text-xs font-semibold tracking-wide backdrop-blur-sm">
              Virtual Tour
            </span>
          </button>
        )}

        {/* Bottom info */}
        <div className="absolute bottom-6 left-4 right-4 z-10">
          <div className="flex items-end justify-between gap-4">
            <div>
              <h1 className="text-2xl sm:text-3xl font-bold text-white font-playfair mb-1">
                {vendor.name}
                <span className="block text-sm sm:text-base font-normal text-white/80 mt-1">{categoryLabel} in {vendor.city}</span>
              </h1>
              {/* Every other category this vendor offers (PR 3), each linking to that category's page */}
              {(vendor.categories ?? []).some((c) => !c.isPrimary) && (
                <p className="mb-2 text-xs sm:text-sm text-white/85">
                  Also offers:{' '}
                  {(vendor.categories ?? []).filter((c) => !c.isPrimary).map((c, i) => (
                    <span key={c.slug}>
                      {i > 0 && ', '}
                      <Link href={`/cities/${citySlug}/${c.slug}`} className="underline underline-offset-2 hover:text-white">{c.name}</Link>
                    </span>
                  ))}
                </p>
              )}
              <div className="flex items-center gap-4 text-white/80 text-sm">
                <div className="flex items-center gap-1.5">
                  <MapPin className="w-4 h-4 text-rose-300" />
                  {vendor.city}
                </div>
                {vendor.reviewCount > 0 && (
                  <div className="flex items-center gap-1.5">
                    <Star className="w-4 h-4 fill-amber-300 text-amber-300" />
                    <span className="font-bold text-white">{vendor.rating}</span>
                    <span>({vendor.reviewCount}) · {ONLINE_RATING_LABEL}</span>
                  </div>
                )}
                {verified?.summary && (
                  <a href="#couple-reviews" className="flex items-center gap-1.5 hover:text-white">
                    <Star className="w-4 h-4 fill-rose-300 text-rose-300" />
                    <span className="font-bold text-white">{verified.summary.average}</span>
                    <span>· {verified.summary.count} couple {verified.summary.count === 1 ? 'review' : 'reviews'}</span>
                  </a>
                )}
              </div>
            </div>
            <div className="text-right">
              {startingPrice > 0 ? (
                <>
                  <p className="text-white/70 text-xs">Starting from</p>
                  <p className="text-amber-300 font-bold text-2xl">₹{startingPrice.toLocaleString('en-IN')}</p>
                </>
              ) : (
                <p className="text-amber-300 font-bold text-lg">Price on request</p>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Content */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          {/* LEFT: Details */}
          <div className="lg:col-span-2 space-y-8">
            {/* Quick stats */}
            {quickStats.length > 0 && <div className="grid gap-4" style={{ gridTemplateColumns: `repeat(${quickStats.length}, minmax(0, 1fr))` }}>
              {quickStats.map(({ icon: Icon, label, value }) => (
                <div key={label} className="bg-amber-50 border border-amber-100 rounded-2xl p-4 text-center">
                  <div className="w-10 h-10 bg-amber-100 rounded-xl flex items-center justify-center mx-auto mb-2">
                    <Icon className="w-5 h-5 text-amber-600" />
                  </div>
                  <p className="text-gray-700 font-bold text-lg">{value}</p>
                  <p className="text-gray-500 text-xs">{label}</p>
                </div>
              ))}
            </div>}

            {/* Description */}
            <div className="bg-white rounded-2xl p-6 border border-gray-100 shadow-sm">
              <h2 className="text-xl font-bold text-gray-900 mb-3 font-playfair">About {vendor.name}</h2>
              <div className="space-y-3">
                {descriptionBlocks(vendor.description).map((b, i) => b.kind === 'heading'
                  ? <h3 key={i} className="pt-2 font-semibold text-gray-900">{b.text}</h3>
                  : <p key={i} className="text-gray-600 leading-relaxed">{b.text}</p>)}
              </div>
              {vendor.address && (
                <p className="text-gray-500 text-sm mt-3 flex items-start gap-1.5">
                  <MapPin className="w-4 h-4 flex-shrink-0 mt-0.5 text-amber-500" />
                  {vendor.address}
                </p>
              )}
            </div>

            {/* Amenities/Features */}
            <div className="bg-white rounded-2xl p-6 border border-gray-100 shadow-sm">
              <h2 className="text-xl font-bold text-gray-900 mb-4 font-playfair">Services & Amenities</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {vendor.features.map((f) => (
                  <div key={f} className="flex items-center gap-2.5">
                    <CheckCircle className="w-5 h-5 text-emerald-500 flex-shrink-0" />
                    <span className="text-gray-700 text-sm">{f}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Photo Gallery */}
            {images.length > 1 && (
              <div className="bg-white rounded-2xl p-6 border border-gray-100 shadow-sm">
                <h2 className="text-xl font-bold text-gray-900 mb-4 font-playfair">Photo Gallery</h2>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {images.map((src, i) => (
                    <button
                      key={src}
                      onClick={() => setLightbox(i)}
                      className="relative aspect-video rounded-xl overflow-hidden img-zoom group"
                    >
                      <Image src={src} alt={`${vendor.name} photo ${i + 1} — ${categoryLabel} in ${vendor.city}`} fill sizes="33vw" className="object-cover" />
                      <div className="absolute inset-0 bg-black/0 group-hover:bg-black/30 transition-colors flex items-center justify-center">
                        <span className="text-white opacity-0 group-hover:opacity-100 transition-opacity text-xs font-medium">View</span>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Google Maps embed */}
            {vendor.mapEmbedUrl && (
              <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
                <div className="px-6 pt-5 pb-3 flex items-center justify-between">
                  <h2 className="text-xl font-bold text-gray-900 font-playfair">Location</h2>
                  <a
                    href={`https://www.google.com/maps/search/${encodeURIComponent(vendor.name + ' ' + vendor.city)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs font-semibold text-amber-600 hover:underline flex items-center gap-1"
                  >
                    <MapPin className="w-3.5 h-3.5" /> View on Google Maps
                  </a>
                </div>
                <iframe
                  src={vendor.mapEmbedUrl}
                  width="100%"
                  height="320"
                  style={{ border: 0 }}
                  allowFullScreen
                  loading="lazy"
                  referrerPolicy="no-referrer-when-downgrade"
                  title={`${vendor.name} location map`}
                />
              </div>
            )}

            <CategoryPrices vendor={vendor} className="bg-white rounded-2xl p-6 border border-gray-100 shadow-sm" />

            {/* Packages */}
            {vendor.packages.length > 0 && (() => {
              const isPerPlate = (pkg: Package) =>
                pkg.isPerPlate === true || pkg.features.some((f) => f.toLowerCase().includes('per plate'));

              const vegPkgs = vendor.packages.filter(
                (p) => !p.id.toLowerCase().includes('non-veg') && !p.name.toLowerCase().includes('non-veg')
              );
              const nonVegPkgs = vendor.packages.filter(
                (p) => p.id.toLowerCase().includes('non-veg') || p.name.toLowerCase().includes('non-veg')
              );
              const isGrouped = vegPkgs.length > 0 && nonVegPkgs.length > 0;

              const PackageCard = (pkg: Package) => (
                <div
                  key={pkg.id}
                  className={`relative rounded-2xl border-2 p-5 transition-all ${
                    pkg.isPopular
                      ? 'border-amber-400 bg-gradient-to-br from-amber-50 to-rose-50'
                      : 'border-gray-200 bg-gray-50 hover:border-amber-300'
                  }`}
                >
                  {pkg.isPopular && (
                    <div className="absolute -top-3 left-1/2 -translate-x-1/2 bg-gradient-to-r from-amber-500 to-rose-500 text-white text-[10px] font-bold px-3 py-1 rounded-full uppercase tracking-wide">
                      Most Popular
                    </div>
                  )}
                  <div className="mb-3">
                    <h3 className="font-bold text-gray-900 text-base">{pkg.name}</h3>
                    <p className="text-gray-500 text-xs mt-0.5">{pkg.description}</p>
                  </div>
                  <div className="mb-4">
                    <p className="text-amber-600 font-bold text-2xl">
                      ₹{pkg.price.toLocaleString('en-IN')}
                      {isPerPlate(pkg) && (
                        <span className="text-sm font-medium text-gray-400 ml-1">/plate</span>
                      )}
                    </p>
                    {!isPerPlate(pkg) && pkg.unit && pkg.unit !== 'PACKAGE' && (
                      <p className="text-xs text-gray-400 mt-0.5">{UNIT_LABEL[pkg.unit]}</p>
                    )}
                    {isPerPlate(pkg) && (
                      <p className="text-xs text-gray-400 mt-0.5">Final cost depends on guest count</p>
                    )}
                    {(vendor.categories?.length ?? 0) > 1 && pkg.categorySlug && (
                      <p className="text-[11px] text-gray-500 mt-1">{vendor.categories?.find((c) => c.slug === pkg.categorySlug)?.name}</p>
                    )}
                  </div>
                  <ul className="space-y-2 mb-5">
                    {pkg.features.map((f) => (
                      <li key={f} className="flex items-start gap-2 text-sm text-gray-600">
                        <Check className="w-4 h-4 text-emerald-500 flex-shrink-0 mt-0.5" />
                        {f}
                      </li>
                    ))}
                  </ul>
                  {(pkg.notIncluded?.length || pkg.extraCharges?.length || pkg.conditions) ? (
                    <div className="-mt-3 mb-4">
                      <PriceList title="Not included" items={pkg.notIncluded} />
                      <PriceList title="Extra charges" items={pkg.extraCharges} />
                      {pkg.conditions && <p className="mt-2 text-xs text-gray-500">{pkg.conditions}</p>}
                    </div>
                  ) : null}
                  <button
                    onClick={() => handleAddToCart(pkg)}
                    className={`w-full py-2.5 rounded-xl font-semibold text-sm transition-all ${
                      isInCart(pkg.id)
                        ? 'bg-emerald-500 text-white hover:bg-rose-500'
                        : pkg.isPopular
                        ? 'bg-gradient-to-r from-amber-500 to-rose-500 text-white hover:opacity-90'
                        : 'bg-white border-2 border-amber-400 text-amber-600 hover:bg-amber-500 hover:text-white hover:border-amber-500'
                    }`}
                  >
                    {isInCart(pkg.id) ? (
                      <span className="flex items-center justify-center gap-2">
                        <Check className="w-4 h-4" /> Added — Click to Remove
                      </span>
                    ) : isPerPlate(pkg) ? (
                      'Request Quote'
                    ) : (
                      'Add to Plan'
                    )}
                  </button>
                </div>
              );

              return (
                <div className="bg-white rounded-2xl p-6 border border-gray-100 shadow-sm">
                  <h2 className="text-xl font-bold text-gray-900 mb-5 font-playfair">Packages & Pricing</h2>
                  {isGrouped ? (
                    <div className="space-y-6">
                      <div>
                        <p className="text-sm font-semibold text-emerald-700 mb-3 flex items-center gap-1.5">
                          🌿 Vegetarian Packages
                        </p>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                          {vegPkgs.map(PackageCard)}
                        </div>
                      </div>
                      <div className="border-t border-gray-100 pt-6">
                        <p className="text-sm font-semibold text-rose-700 mb-3 flex items-center gap-1.5">
                          🍗 Non-Vegetarian Packages
                        </p>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                          {nonVegPkgs.map(PackageCard)}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      {vendor.packages.map(PackageCard)}
                    </div>
                  )}
                </div>
              );
            })()}
          </div>

          {/* RIGHT: Sticky sidebar */}
          <div className="space-y-4">
            <div className="sticky top-[100px] sm:top-28 lg:top-[124px]">
              {/* Quick actions */}
              <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 mb-4">
                <h3 className="font-bold text-gray-900 mb-4 font-playfair">Quick Actions</h3>

                {/* WhatsApp — primary CTA */}
                <a
                  href={whatsappUrl(vendor.id, vendor.name)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full flex items-center justify-center gap-2 bg-[#25D366] hover:bg-[#1ebe5d] text-white font-semibold py-3 rounded-xl mb-3 transition-all text-sm shadow-sm"
                >
                  <MessageCircle className="w-4 h-4" /> WhatsApp Now
                </a>

                <button
                  onClick={() => setShowEnquiry(true)}
                  className="w-full flex items-center justify-center gap-2 bg-gradient-to-r from-amber-500 to-rose-500 text-white font-semibold py-3 rounded-xl mb-3 hover:opacity-90 transition-all text-sm"
                >
                  <Phone className="w-4 h-4" /> Send Enquiry
                </button>

                {/* Call button */}
                <a
                  href={`tel:+91${getShaadiPhone(vendor.id)}`}
                  className="w-full flex items-center justify-center gap-2 border-2 border-gray-200 text-gray-700 font-semibold py-3 rounded-xl mb-3 hover:border-amber-400 hover:text-amber-600 transition-all text-sm"
                >
                  <Phone className="w-4 h-4" /> Call Now
                </a>

                <Link
                  href="/plan"
                  className="flex items-center justify-center gap-2 w-full border-2 border-amber-400 text-amber-600 font-semibold py-3 rounded-xl hover:bg-amber-500 hover:text-white hover:border-amber-500 transition-all text-sm"
                >
                  <Calendar className="w-4 h-4" /> Plan Your Wedding
                </Link>
              </div>

              {/* Price summary card */}
              <div className="bg-gradient-to-br from-amber-50 to-rose-50 rounded-2xl border border-amber-200 p-5">
                <p className="text-amber-700 text-xs font-semibold uppercase tracking-wider mb-2">Price Range</p>
                <p className="mb-4 text-2xl font-bold gradient-text">{priceRangeText(vendor.priceMin, vendor.priceMax) ?? (startingPrice > 0 ? `From ₹${startingPrice.toLocaleString('en-IN')}` : 'Price on request')}</p>
                <div className="space-y-2 text-sm text-gray-600">
                  {vendor.packages.length > 0 && (
                    <div className="flex items-center justify-between">
                      <span>Packages available</span>
                      <span className="font-semibold text-gray-900">{vendor.packages.length}</span>
                    </div>
                  )}
                  <div className="flex items-center justify-between">
                    <span>Location</span>
                    <span className="font-semibold text-gray-900">{vendor.city}</span>
                  </div>
                  {vendor.reviewCount > 0 && (
                    <div className="flex items-center justify-between">
                      <span>{ONLINE_RATING_LABEL}</span>
                      <div className="flex items-center gap-1">
                        <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                        <span className="font-semibold text-gray-900">{vendor.rating}</span>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Roadmap 1.4 — published reviews from couples who booked through Shaadi Shopping. */}
      {verified && verified.reviews.length > 0 && (
        <section id="couple-reviews" aria-label={VERIFIED_REVIEWS_LABEL} className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 pb-10 scroll-mt-24">
          <h2 className="text-xl font-bold text-gray-900 mb-1 font-playfair">{VERIFIED_REVIEWS_LABEL}</h2>
          {verified.summary && (
            <p className="mb-4 text-sm text-gray-500">
              {verified.summary.average}/5 from {verified.summary.count} {verified.summary.count === 1 ? 'couple' : 'couples'} who booked {vendor.name} for their wedding
            </p>
          )}
          <ul className="space-y-3">
            {verified.reviews.map((r, i) => (
              <li key={i} className="rounded-2xl border border-gray-100 bg-white p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="flex items-center gap-0.5" aria-label={`${r.rating} of 5 stars`}>
                    {[1, 2, 3, 4, 5].map((n) => (
                      <Star key={n} className={`w-4 h-4 ${n <= r.rating ? 'fill-amber-400 text-amber-400' : 'text-gray-200'}`} />
                    ))}
                  </span>
                  <span className="text-xs text-gray-400">{new Date(r.date).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' })}</span>
                </div>
                {r.comment && <p className="mt-2 whitespace-pre-line text-sm text-gray-700">{r.comment}</p>}
                <p className="mt-2 text-xs font-semibold text-gray-600">— {r.authorName} <span className="font-normal text-emerald-700">· booked through Shaadi Shopping</span></p>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* FAQs — mirrors the JSON-LD FAQPage block in app/vendors/[id]/page.tsx so
          crawlable answers actually appear on the page, not just in schema. */}
      {vendor.faqs && vendor.faqs.length > 0 && (
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 pb-10">
          <h2 className="text-xl font-bold text-gray-900 mb-4 font-playfair">
            Frequently Asked Questions
          </h2>
          <div className="space-y-3">
            {vendor.faqs.map(({ q, a }) => (
              <details key={q} className="group bg-white rounded-xl border border-gray-100 shadow-sm overflow-hidden">
                <summary className="flex items-center justify-between gap-4 px-5 py-4 cursor-pointer font-semibold text-gray-800 hover:bg-amber-50 transition-colors list-none">
                  {q}
                  <CR className="w-4 h-4 text-amber-500 flex-shrink-0 transition-transform group-open:rotate-90" />
                </summary>
                <div className="px-5 pb-4 pt-1 text-gray-600 text-sm leading-relaxed border-t border-gray-100">
                  {a}
                </div>
              </details>
            ))}
          </div>
        </div>
      )}

      {/* Related categories for same city */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pb-10">
        <div className="bg-amber-50 border border-amber-100 rounded-2xl p-6">
          <h2 className="text-lg font-bold text-gray-900 mb-4 font-playfair">
            Other Wedding Services in {vendor.city}
          </h2>
          <div className="flex flex-wrap gap-2">
            <Link
              href={`/cities/${citySlug}`}
              className="px-4 py-1.5 rounded-full border border-amber-300 bg-amber-500 text-white text-sm font-medium hover:bg-amber-600 transition-all"
            >
              All vendors in {vendor.city}
            </Link>
            {[
              { slug: 'venue', label: 'Venues' },
              { slug: 'makeup', label: 'Makeup Artists' },
              { slug: 'catering', label: 'Caterers' },
              { slug: 'decorator', label: 'Decorators' },
              { slug: 'photo-video', label: 'Photographers' },
              { slug: 'mehndi', label: 'Mehndi Artists' },
              { slug: 'dj', label: 'DJ Services' },
              { slug: 'band', label: 'Band & Music' },
              { slug: 'planning', label: 'Wedding Planners' },
            ]
              .filter((c) => c.slug !== vendor.category)
              .map((c) => (
                <Link
                  key={c.slug}
                  href={`/cities/${citySlug}/${c.slug}`}
                  className="px-4 py-1.5 rounded-full border border-amber-200 bg-white text-amber-700 text-sm font-medium hover:bg-amber-500 hover:text-white hover:border-amber-500 transition-all"
                >
                  {c.label} in {vendor.city}
                </Link>
              ))}
          </div>
        </div>
      </div>

      {/* Lightbox */}
      {lightbox !== null && (
        <div className="fixed inset-0 bg-black/95 flex items-center justify-center p-4" style={{ zIndex: VIEWER_Z_INDEX }} role="dialog" aria-modal="true" aria-label={`${vendor.name} photos`} onClick={() => setLightbox(null)}>
          <button type="button" onClick={() => setLightbox(null)} aria-label="Close photos" className="absolute top-4 right-4 w-11 h-11 flex items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20">
            <X className="w-7 h-7" />
          </button>
          <div className="relative w-full max-w-4xl aspect-video" onClick={(e) => e.stopPropagation()}>
            <Image src={images[lightbox]} alt={`${vendor.name} photo ${lightbox + 1} — ${categoryLabel} in ${vendor.city}`} fill sizes="90vw" className="object-contain" />
          </div>
          {images.length > 1 && (
            <>
              <button onClick={(e) => { e.stopPropagation(); setLightbox((l) => ((l ?? 0) - 1 + images.length) % images.length); }} className="absolute left-4 top-1/2 -translate-y-1/2 w-12 h-12 flex items-center justify-center bg-white/10 hover:bg-white/20 text-white rounded-full">
                <ChevronLeft className="w-6 h-6" />
              </button>
              <button onClick={(e) => { e.stopPropagation(); setLightbox((l) => ((l ?? 0) + 1) % images.length); }} className="absolute right-4 top-1/2 -translate-y-1/2 w-12 h-12 flex items-center justify-center bg-white/10 hover:bg-white/20 text-white rounded-full">
                <ChevronRight className="w-6 h-6" />
              </button>
            </>
          )}
        </div>
      )}

      {/* Virtual Tour modal */}
      {showVirtualTour && vendor.virtualTourVideo && (
        <div className="fixed inset-0 bg-black/95 flex items-center justify-center p-4" style={{ zIndex: VIEWER_Z_INDEX }} role="dialog" aria-modal="true" aria-label={`${vendor.name} video tour`} onClick={() => setShowVirtualTour(false)}>
          <button type="button" onClick={() => setShowVirtualTour(false)} aria-label="Close video tour" className="absolute top-4 right-4 z-10 w-11 h-11 flex items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20">
            <X className="w-7 h-7" />
          </button>
          <div className="w-full max-w-4xl" onClick={(e) => e.stopPropagation()}>
            <div className="relative w-full aspect-video rounded-xl overflow-hidden bg-black">
              <video src={vendor.virtualTourVideo} controls autoPlay className="w-full h-full" />
            </div>
            <div className="mt-4 flex flex-col sm:flex-row items-center justify-between gap-3 bg-white/10 backdrop-blur-sm rounded-xl px-5 py-4">
              <p className="text-white text-sm text-center sm:text-left">Liked what you saw? Check availability for your date.</p>
              <button
                onClick={() => { setShowVirtualTour(false); setShowEnquiry(true); }}
                className="flex-shrink-0 flex items-center gap-2 bg-gradient-to-r from-amber-500 to-rose-500 text-white font-semibold px-5 py-2.5 rounded-xl hover:opacity-90 transition-all text-sm"
              >
                <Phone className="w-4 h-4" /> Send Enquiry
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Floating WhatsApp button — mobile */}
      <a
        href={whatsappUrl(vendor.id, vendor.name)}
        target="_blank"
        rel="noopener noreferrer"
        className="fixed bottom-6 right-6 z-40 lg:hidden flex items-center gap-2 bg-[#25D366] hover:bg-[#1ebe5d] text-white font-semibold px-5 py-3.5 rounded-full shadow-2xl transition-all text-sm"
      >
        <MessageCircle className="w-5 h-5" /> WhatsApp
      </a>

      {/* Enquiry Modal */}
      {showEnquiry && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm" onClick={() => setShowEnquiry(false)}>
          <div className="bg-white rounded-2xl w-full max-w-lg shadow-2xl animate-scale-in" onClick={(e) => e.stopPropagation()}>
            <div className="bg-gradient-to-r from-amber-500 to-rose-500 px-6 py-4 rounded-t-2xl flex items-center justify-between">
              <div>
                <h3 className="text-white font-bold text-lg font-playfair">Send Enquiry</h3>
                <p className="text-white/80 text-xs">{vendor.name}</p>
              </div>
              <button onClick={() => setShowEnquiry(false)} className="text-white hover:text-white/80">
                <X className="w-5 h-5" />
              </button>
            </div>
            {submitted ? (
              <div className="p-8 text-center">
                <div className="w-16 h-16 bg-emerald-100 rounded-full flex items-center justify-center mx-auto mb-4">
                  <CheckCircle className="w-8 h-8 text-emerald-500" />
                </div>
                <h4 className="text-gray-900 font-bold text-xl mb-2">Enquiry Sent!</h4>
                <p className="text-gray-500 text-sm">We&apos;ll connect you with {vendor.name} within 24 hours.</p>
              </div>
            ) : (
              <form onSubmit={handleEnquiry} className="p-6 space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-gray-600 mb-1.5">Your Name *</label>
                    <input required value={enquiryForm.name} onChange={(e) => setEnquiryForm({ ...enquiryForm, name: e.target.value })} className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm text-gray-900 focus:border-amber-400 transition-colors" placeholder="Priya Sharma" />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-gray-600 mb-1.5">Phone *</label>
                    <input
                      required
                      type="tel"
                      inputMode="numeric"
                      maxLength={10}
                      value={enquiryForm.phone}
                      onChange={(e) => setEnquiryForm({ ...enquiryForm, phone: e.target.value.replace(/\D/g, '').slice(0, 10) })}
                      className={`w-full rounded-xl px-3 py-2.5 text-sm text-gray-900 transition-colors border ${enquiryForm.phone && !isValidPhone(enquiryForm.phone) ? 'border-rose-400 focus:border-rose-500' : 'border-gray-200 focus:border-amber-400'}`}
                      placeholder="10-digit mobile number"
                    />
                    {enquiryForm.phone && !isValidPhone(enquiryForm.phone) && (
                      <p className="text-xs text-rose-500 mt-1">Enter a valid 10-digit mobile number</p>
                    )}
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-gray-600 mb-1.5">Your City *</label>
                    <select required value={enquiryForm.city} onChange={(e) => setEnquiryForm({ ...enquiryForm, city: e.target.value })} className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm text-gray-900 focus:border-amber-400 transition-colors">
                      {CITIES.map((c) => <option key={c}>{c}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-gray-600 mb-1.5">Email</label>
                    <input type="email" value={enquiryForm.email} onChange={(e) => setEnquiryForm({ ...enquiryForm, email: e.target.value })} className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm text-gray-900 focus:border-amber-400 transition-colors" placeholder="priya@email.com" />
                  </div>
                </div>
                <div className={`grid gap-4 ${GUEST_COUNT_CATEGORIES.has(vendor.category) ? 'grid-cols-2' : 'grid-cols-1'}`}>
                  <div>
                    <label className="block text-xs font-semibold text-gray-600 mb-1.5">Event Date *</label>
                    <input required type="date" value={enquiryForm.eventDate} onChange={(e) => setEnquiryForm({ ...enquiryForm, eventDate: e.target.value })} className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm text-gray-900 focus:border-amber-400 transition-colors" />
                  </div>
                  {GUEST_COUNT_CATEGORIES.has(vendor.category) && (
                    <div>
                      <label className="block text-xs font-semibold text-gray-600 mb-1.5">Guest Count *</label>
                      <input required type="text" inputMode="numeric" value={enquiryForm.guestCount} onChange={(e) => setEnquiryForm({ ...enquiryForm, guestCount: e.target.value.replace(/\D/g, '') })} className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm text-gray-900 focus:border-amber-400 transition-colors" placeholder="200" />
                    </div>
                  )}
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-600 mb-1.5">Event Type</label>
                  <select value={enquiryForm.eventType} onChange={(e) => setEnquiryForm({ ...enquiryForm, eventType: e.target.value })} className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm text-gray-900 focus:border-amber-400 transition-colors">
                    {['Wedding', 'Tilak', 'Janeu', 'Sangeet', 'Mehendi', 'Reception', 'Engagement', 'Anniversary', 'Griha Pravesh (Housewarming)', 'Birthday', 'Other'].map((t) => (
                      <option key={t} value={t === 'Griha Pravesh (Housewarming)' ? 'griha_pravesh' : t.toLowerCase()}>{t}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-600 mb-1.5">Message</label>
                  <textarea rows={3} value={enquiryForm.message} onChange={(e) => setEnquiryForm({ ...enquiryForm, message: e.target.value })} className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm text-gray-900 focus:border-amber-400 transition-colors resize-none" placeholder="Any specific requirements or questions..." />
                </div>
                {enquiryError && <p role="alert" className="text-rose-600 text-xs">{enquiryError}</p>}
                <button type="submit" disabled={submitting || !isValidPhone(enquiryForm.phone)} className="w-full bg-gradient-to-r from-amber-500 to-rose-500 text-white font-semibold py-3 rounded-xl hover:opacity-90 transition-all disabled:opacity-70 text-sm">
                  {submitting ? 'Sending...' : 'Send Enquiry'}
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
