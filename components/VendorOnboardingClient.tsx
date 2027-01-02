'use client';

import { useState, useEffect } from 'react';
import { readStored, removeStored, writeStored } from '@/lib/browserStorage';
import Link from 'next/link';
import { motion } from 'framer-motion';
import { CheckCircle, ArrowLeft, Phone, Mail, MapPin, Briefcase, IndianRupee, Star, AtSign, Globe, ChevronDown, ImagePlus, X, Video } from 'lucide-react';
import { Category } from '@/types';
import { MAX_ADDITIONAL, MAX_CATEGORIES } from '@/lib/vendorCategories/limits';
import CategoryPricingFields, { emptyPricing, pricingPayload, type PricingDraft } from '@/components/vendorCategories/CategoryPricingFields';
import CategoryQuestionsFields, { answersPayload, type AnswersDraft } from '@/components/vendorCategories/CategoryQuestionsFields';
import { questionsFor } from '@/lib/vendorCategories/questions';
import VenueSectionFields, { emptyVenue, venuePayload, type VenueDraft } from '@/components/vendorCategories/VenueSectionFields';
import { VENUE_SLUG } from '@/lib/vendorCategories/blocks';
import { INDIAN_MOBILE_ERROR, normalizeIndianMobile } from '@/lib/indianPhone';
import { extractFieldErrors, summarizeFieldErrors, type FieldErrors } from '@/lib/apiFieldErrors';
import { ONBOARDING_VIDEO_LIMITS } from '@/lib/onboardingUpload';

// Prospective venues have no account yet, so the form uploads through the
// dedicated public onboarding endpoint — NOT the admin-only /api/upload.
const UPLOAD_ENDPOINT = '/api/vendor-applications/upload';
const PHOTOS_MISSING = 'Please upload all 3 photos before submitting.';

const FIELD_LABELS: Record<string, string> = {
  businessName: 'Business name',
  ownerName: 'Owner name',
  ownerPhone: 'Phone number',
  ownerEmail: 'Email address',
  category: 'Main category',
  additionalCategoryIds: 'Also offer',
  city: 'City',
  address: 'Full address',
  mapLink: 'Google Maps link',
  area: 'Area / locality',
  priceMin: 'Minimum price',
  priceMax: 'Maximum price',
  portfolioImages: 'Our Work images',
  foodMenuImages: 'Menu images',
  tourVideo: 'Tour video',
};
import { checkMapLink, MAP_LINK_HELP } from '@/lib/location/mapLink';
import AreaPicker, { areaPayload, NO_AREA, type AreaValue } from '@/components/AreaPicker';
import { FUNCTION_TYPES, FUNCTION_TYPE_LABELS } from '@/lib/wedding/functions';

const CITIES = [
  'Patna', 'Delhi', 'Mumbai', 'Bangalore', 'Chennai', 'Kolkata', 'Hyderabad',
  'Jaipur', 'Lucknow', 'Ahmedabad', 'Pune', 'Surat', 'Chandigarh', 'Indore',
  'Bhopal', 'Nagpur', 'Varanasi', 'Agra', 'Meerut', 'Ranchi',
];

const EXPERIENCE_OPTIONS = [
  'Less than 1 year', '1–2 years', '3–5 years', '5–10 years', '10+ years',
];

const fadeUp = {
  hidden: { opacity: 0, y: 30 },
  show:   { opacity: 1, y: 0, transition: { duration: 0.6, ease: [0.22, 1, 0.36, 1] as const } },
};

function stagger(children = 0.1, delay = 0) {
  return { hidden: {}, show: { transition: { staggerChildren: children, delayChildren: delay } } };
}

const EMPTY_FORM = {
  businessName: '',
  ownerName:    '',
  ownerPhone:   '',
  ownerEmail:   '',
  category:     '',
  city:         '',
  address:      '',
  mapLink:      '',
  area:         NO_AREA as AreaValue, // the area from the city's list, or a typed name (10 Dec 2026)
  priceMin:     '',
  priceMax:     '',
  experience:   '',
  description:  '',
  instagram:    '',
  website:      '',
  capabilities: [] as string[],
  // "Also offer" (PR 3): other categories besides the main one — 4 in total at most (lib/vendorCategories/limits.ts).
  additionalCategoryIds: [] as string[],
};

// Save and resume (PR 7, decision 6): the form is kept as a draft on the vendor's own device only — nothing is sent until they
// submit. Coming back offers "Continue where you left off"; submitting clears it. Uploaded photos are kept by their address.
const DRAFT_KEY = 'ss-vendor-registration-draft-v1';
const DRAFT_DAYS = 30;
type Draft = {
  savedAt: number; form: typeof EMPTY_FORM; images: [string, string, string]; menuImages: [string, string]; tourVideo: string;
  pricing: Record<string, PricingDraft>; answers: Record<string, AnswersDraft>; venue: VenueDraft;
};
function readDraft(): Draft | null {
  try {
    const d = JSON.parse(readStored(DRAFT_KEY) ?? 'null') as Draft | null;
    if (!d || typeof d.savedAt !== 'number' || Date.now() - d.savedAt > DRAFT_DAYS * 86_400_000) return null;
    return d;
  } catch {
    return null;
  }
}
const clearDraft = () => removeStored(DRAFT_KEY);

export default function VendorOnboardingClient() {
  const [form, setForm]             = useState(EMPTY_FORM);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading]       = useState(false);
  const [submitted, setSubmitted]   = useState(false);
  const [error, setError]           = useState('');
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [images, setImages]         = useState<[string, string, string]>(['', '', '']);
  const [imgUploading, setImgUploading] = useState<[boolean, boolean, boolean]>([false, false, false]);
  const [menuImages, setMenuImages]         = useState<[string, string]>(['', '']);
  const [menuUploading, setMenuUploading]   = useState<[boolean, boolean]>([false, false]);
  const [tourVideo, setTourVideo]           = useState('');
  const [videoUploading, setVideoUploading] = useState(false);
  const [videoError, setVideoError]         = useState('');

  // Each chosen category's price and packages (PR 4), keyed by category id.
  const [pricing, setPricing] = useState<Record<string, PricingDraft>>({});
  const [answers, setAnswers] = useState<Record<string, AnswersDraft>>({}); // each chosen category's questions (PR 6)
  // The Venues section (PR 5): property, spaces, rooms, same-day capacity.
  const [venue, setVenue] = useState<VenueDraft>(emptyVenue);
  // null = not decided yet (a saved draft is on offer and must not be overwritten); true once the form may save.
  const [offeredDraft, setOfferedDraft] = useState<Draft | null>(null);
  const [draftReady, setDraftReady] = useState(false);
  useEffect(() => {
    // Read after the first paint (the server has no storage), then offer it.
    void Promise.resolve().then(() => {
      const d = readDraft();
      if (d) setOfferedDraft(d);
      else setDraftReady(true);
    });
  }, []);
  useEffect(() => {
    if (!draftReady || submitted) return;
    const touched = JSON.stringify(form) !== JSON.stringify(EMPTY_FORM) || images.some(Boolean) || menuImages.some(Boolean) || Boolean(tourVideo);
    if (!touched) return;
    const t = setTimeout(() => {
      // Storage full or refused: the form still works, only the draft is not kept.
      writeStored(DRAFT_KEY, JSON.stringify({ savedAt: Date.now(), form, images, menuImages, tourVideo, pricing, answers, venue } satisfies Draft));
    }, 800);
    return () => clearTimeout(t);
  }, [draftReady, submitted, form, images, menuImages, tourVideo, pricing, answers, venue]);
  const continueDraft = () => {
    const d = offeredDraft;
    if (!d) return;
    setForm({ ...EMPTY_FORM, ...d.form });
    setImages(d.images ?? ['', '', '']);
    setMenuImages(d.menuImages ?? ['', '']);
    setTourVideo(d.tourVideo ?? '');
    setPricing(d.pricing ?? {});
    setAnswers(d.answers ?? {});
    if (d.venue) setVenue(d.venue);
    setOfferedDraft(null);
    setDraftReady(true);
  };
  const discardDraft = () => {
    clearDraft();
    setOfferedDraft(null);
    setDraftReady(true);
  };

  const chosenCategories = [form.category, ...form.additionalCategoryIds]
    .map((id) => categories.find((c) => c.id === id))
    .filter((c): c is Category => Boolean(c));

  const isVenue = categories.find((c) => c.id === form.category)?.name?.toLowerCase().includes('venue') ?? false;

  useEffect(() => {
    fetch('/api/categories')
      .then((r) => r.json())
      .then((d) => { if (d.success) setCategories(d.data); });
  }, []);

  const set = (key: string, value: string) => {
    setForm((f) => ({ ...f, [key]: value }));
    // Editing a field clears its own error so the message doesn't linger.
    setFieldErrors((prev) => (prev[key] ? Object.fromEntries(Object.entries(prev).filter(([k]) => k !== key)) : prev));
  };
  const toggleAdditional = (id: string) =>
    setForm((f) => ({
      ...f,
      additionalCategoryIds: f.additionalCategoryIds.includes(id)
        ? f.additionalCategoryIds.filter((c) => c !== id)
        : f.additionalCategoryIds.length >= MAX_ADDITIONAL ? f.additionalCategoryIds : [...f.additionalCategoryIds, id],
    }));
  const toggleCapability = (value: string) =>
    setForm((f) => ({ ...f, capabilities: f.capabilities.includes(value) ? f.capabilities.filter((c) => c !== value) : [...f.capabilities, value] }));

  // One photo to our storage, for a hall or lawn (PR 5); the URL, or null with the reason shown.
  const uploadOne = async (file: File): Promise<string | null> => {
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await fetch(UPLOAD_ENDPOINT, { method: 'POST', body: fd });
      const data = await res.json();
      if (data.success) return data.url as string;
      setError(data.error || 'Image upload failed. Please try again.');
    } catch {
      setError('Image upload failed. Please try again.');
    }
    return null;
  };

  const handleImageUpload = async (index: 0 | 1 | 2, file: File) => {
    setImgUploading((prev) => { const n = [...prev] as [boolean,boolean,boolean]; n[index] = true; return n; });
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await fetch(UPLOAD_ENDPOINT, { method: 'POST', body: fd });
      const data = await res.json();
      if (data.success) {
        setImages((prev) => { const n = [...prev] as [string,string,string]; n[index] = data.url; return n; });
        setError((e) => (e === PHOTOS_MISSING ? '' : e)); // the photo just added may be the one the message asked for
      } else {
        // Surface the server's specific reason (too large, wrong type, rate
        // limited) instead of a generic message.
        setError(data.error || 'Image upload failed. Please try again.');
      }
    } catch {
      setError('Image upload failed. Please try again.');
    } finally {
      setImgUploading((prev) => { const n = [...prev] as [boolean,boolean,boolean]; n[index] = false; return n; });
    }
  };

  const removeImage = (index: 0 | 1 | 2) => {
    setImages((prev) => { const n = [...prev] as [string,string,string]; n[index] = ''; return n; });
  };

  const handleMenuUpload = async (index: 0 | 1, file: File) => {
    setMenuUploading((prev) => { const n = [...prev] as [boolean,boolean]; n[index] = true; return n; });
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await fetch(UPLOAD_ENDPOINT, { method: 'POST', body: fd });
      const data = await res.json();
      if (data.success) {
        setMenuImages((prev) => { const n = [...prev] as [string,string]; n[index] = data.url; return n; });
      } else {
        // Surface the server's specific reason (too large, wrong type, rate
        // limited) instead of a generic message.
        setError(data.error || 'Image upload failed. Please try again.');
      }
    } catch {
      setError('Image upload failed. Please try again.');
    } finally {
      setMenuUploading((prev) => { const n = [...prev] as [boolean,boolean]; n[index] = false; return n; });
    }
  };

  // Length of a chosen video, read in the browser (null when the browser cannot tell — the server checks again).
  const videoSeconds = (file: File) =>
    new Promise<number | null>((resolve) => {
      const el = document.createElement('video');
      el.preload = 'metadata';
      el.onloadedmetadata = () => { URL.revokeObjectURL(el.src); resolve(Number.isFinite(el.duration) ? el.duration : null); };
      el.onerror = () => resolve(null);
      el.src = URL.createObjectURL(file);
    });

  // The tour video goes straight to our storage with a one-use signature from our server.
  const handleVideoUpload = async (file: File) => {
    setVideoError('');
    const seconds = await videoSeconds(file);
    if (file.size > ONBOARDING_VIDEO_LIMITS.bytes || (seconds !== null && seconds > ONBOARDING_VIDEO_LIMITS.seconds + 1)) {
      setVideoError(`Please choose a video of up to ${ONBOARDING_VIDEO_LIMITS.seconds} seconds and ${ONBOARDING_VIDEO_LIMITS.bytes / (1024 * 1024)} MB.`);
      return;
    }
    setVideoUploading(true);
    try {
      const sig = await (await fetch('/api/vendor-applications/video-signature', { method: 'POST' })).json();
      if (!sig.success) throw new Error(sig.error || 'Could not start the upload. Please try again.');
      const body = new FormData();
      body.append('file', file);
      body.append('api_key', sig.apiKey);
      body.append('signature', sig.signature);
      for (const [k, v] of Object.entries(sig.params as Record<string, string | number>)) body.append(k, String(v));
      const stored = await (await fetch(`https://api.cloudinary.com/v1_1/${sig.cloudName}/video/upload`, { method: 'POST', body })).json();
      if (!stored.secure_url) throw new Error('The video did not upload. Please try again.');
      setTourVideo(stored.secure_url);
    } catch (err) {
      setVideoError(err instanceof Error ? err.message : 'The video did not upload. Please try again.');
    } finally {
      setVideoUploading(false);
    }
  };

  const removeMenuImage = (index: 0 | 1) => {
    setMenuImages((prev) => { const n = [...prev] as [string,string]; n[index] = ''; return n; });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setFieldErrors({});
    // Normalize before sending ("+91 98765 43210" → "9876543210") and stop here
    // with a specific message rather than round-tripping to a generic 400.
    const ownerPhone = normalizeIndianMobile(form.ownerPhone);
    if (!ownerPhone) {
      setFieldErrors({ ownerPhone: INDIAN_MOBILE_ERROR });
      setError(`Please fix: ${FIELD_LABELS.ownerPhone}.`);
      return;
    }
    if (videoUploading) {
      setError('Please wait — the tour video is still uploading.');
      return;
    }
    // A venue's page shows its address and map; the map link is optional but must be a Google Maps link (lib/location/mapLink.ts).
    if (isVenue && form.address.trim().length < 5) {
      setFieldErrors({ address: "Please add the venue's full address." });
      setError(`Please fix: ${FIELD_LABELS.address}.`);
      return;
    }
    const mapLink = checkMapLink(form.mapLink);
    if (!mapLink.ok) {
      setFieldErrors({ mapLink: mapLink.error });
      setError(`Please fix: ${FIELD_LABELS.mapLink}.`);
      return;
    }
    const unpriced = chosenCategories.find((c) => !pricing[c.id]?.priceType);
    if (unpriced) {
      setError(`Please add your price for ${unpriced.name}.`);
      return;
    }
    if (images.some((url) => !url)) {
      setError(PHOTOS_MISSING);
      return;
    }
    // Menu photos are optional (12 Oct 2026): a pure-veg venue has no non-veg menu, and a venue without catering has none.
    const menus = isVenue ? menuImages.filter(Boolean) : [];
    setLoading(true);
    try {
      const res = await fetch('/api/vendor-applications', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(({ area, ...rest }) => ({ ...rest, ...areaPayload(area) }))(form),
          ownerPhone,
          categoryBlocks: Object.fromEntries(chosenCategories.map((c) => [
            c.id,
            { ...pricingPayload(pricing[c.id] ?? emptyPricing()), answers: answersPayload(c.slug ?? '', answers[c.id] ?? {}), ...(c.slug === VENUE_SLUG && { venue: venuePayload(venue) }) },
          ])),
          portfolioImages: images,
          ...(menus.length > 0 && { foodMenuImages: menus }),
          ...(tourVideo && { tourVideo }),
        }),
      });
      const data = await res.json();
      if (data.success) {
        clearDraft();
        setSubmitted(true);
      } else {
        // A 400 carries `issues` naming the failing field(s); show them per
        // field instead of only the generic "Invalid request".
        const fields = extractFieldErrors(data, FIELD_LABELS);
        if (Object.keys(fields).length > 0) {
          setFieldErrors(fields);
          setError(summarizeFieldErrors(fields, FIELD_LABELS));
        } else {
          setError(data.error || 'Something went wrong. Please try again.');
        }
      }
    } catch {
      setError('Network error. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  if (submitted) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-amber-50 to-rose-50 flex items-center justify-center px-4">
        <motion.div
          className="bg-white rounded-3xl shadow-xl p-10 max-w-md w-full text-center"
          initial={{ opacity: 0, scale: 0.9 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.5 }}
        >
          <div className="w-20 h-20 bg-emerald-100 rounded-full flex items-center justify-center mx-auto mb-6">
            <CheckCircle className="w-10 h-10 text-emerald-500" />
          </div>
          <h2 className="text-2xl font-bold text-gray-900 mb-3 font-playfair">
            Application Submitted!
          </h2>
          <p className="text-gray-500 text-sm leading-relaxed mb-6">
            Thank you for applying to join ShaadiShopping as a vendor. Our team will review your details and get back to you within <strong>2–3 business days</strong>.
          </p>
          <Link
            href="/"
            className="inline-flex items-center gap-2 bg-gradient-to-r from-amber-500 to-rose-500 text-white px-8 py-3.5 rounded-full font-semibold text-sm hover:opacity-90 transition-all"
          >
            <ArrowLeft className="w-4 h-4" /> Back to Home
          </Link>
        </motion.div>
      </div>
    );
  }

  // The three steps at the top of the form (8 Dec 2026 brief). The form stays one page; a step ticks once its required answers
  // are in. "Categories & Services" points at the prices once a category is chosen (the categories themselves are chosen above).
  const steps = [
    { id: 'vr-business', label: 'Business Details', done: Boolean(form.businessName.trim() && form.category && form.city.trim() && (!isVenue || form.address.trim().length >= 5)) },
    { id: chosenCategories.length ? 'vr-services' : 'vr-business', label: 'Categories & Services', done: chosenCategories.length > 0 && chosenCategories.every((c) => Boolean(pricing[c.id]?.priceType)) },
    { id: 'vr-contact', label: 'Portfolio & Contact', done: Boolean(form.ownerName.trim() && form.ownerPhone.trim() && form.ownerEmail.trim() && images.every(Boolean)) },
  ];

  return (
    <div className="min-h-screen bg-[#FBF7F0]">
      {/* Header (8 Dec 2026 brief): warm ivory, maroon serif heading, restrained gold. Compact, so the form starts high on a phone;
          the top padding clears the fixed navbar. */}
      <header className="relative overflow-hidden px-5 pb-8 pt-32 text-center sm:pb-10 sm:pt-36">
        {/* One quiet wedding motif: a thin gold mandap arch behind the heading. */}
        <svg aria-hidden viewBox="0 0 400 220" className="pointer-events-none absolute left-1/2 top-24 h-[220px] w-[400px] -translate-x-1/2 text-[#C5A46D] opacity-[0.18] sm:top-28 sm:h-[260px] sm:w-[480px]" fill="none" stroke="currentColor" strokeWidth="1.2">
          <path d="M40 220V110C40 50 120 12 200 12s160 38 160 98v110" />
          <path d="M70 220V116c0-48 62-80 130-80s130 32 130 80v104" />
          <circle cx="200" cy="12" r="4" fill="currentColor" stroke="none" />
        </svg>
        <motion.div className="relative mx-auto max-w-2xl" initial="hidden" animate="show" variants={stagger(0.12, 0.05)}>
          <motion.p variants={fadeUp} className="text-[11px] font-semibold uppercase tracking-[0.22em] text-[#9A7B3F]">
            Shaadi Shopping · Vendor Partnership
          </motion.p>
          <motion.h1 variants={fadeUp} className="mt-3 font-playfair text-[30px] leading-[1.15] text-[#6E1434] sm:text-[44px]">
            <span className="block">Grow your business</span>
            <span className="block">with Shaadi Shopping</span>
          </motion.h1>
          <motion.div variants={fadeUp} aria-hidden className="mx-auto mt-4 h-px w-14 bg-[#C5A46D]" />
          <motion.p variants={fadeUp} className="mx-auto mt-4 max-w-xl text-[15px] leading-relaxed text-[#5B4B44] [text-wrap:balance]">
            Connect with couples planning their dream wedding and showcase your services to the right audience.
          </motion.p>
        </motion.div>
      </header>

      {/* Form */}
      <div className="mx-auto max-w-3xl px-4 pb-14">
        {offeredDraft && (
          <div role="status" className="mb-4 flex flex-wrap items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
            <p className="flex-1">You started this form on {new Date(offeredDraft.savedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}. Continue where you left off?</p>
            <button type="button" onClick={continueDraft} className="min-h-10 rounded-full bg-gray-900 px-4 text-xs font-semibold text-white">Continue</button>
            <button type="button" onClick={discardDraft} className="min-h-10 rounded-full px-3 text-xs font-semibold text-amber-900">Start again</button>
          </div>
        )}
        <motion.form
          onSubmit={handleSubmit}
          className="space-y-8 rounded-3xl border border-[#EFE6D8] bg-white p-5 shadow-[0_8px_30px_rgba(110,20,52,0.06)] sm:p-8"
          initial="hidden"
          animate="show"
          variants={stagger(0.08, 0.2)}
        >
          <motion.div variants={fadeUp}>
            <h2 className="font-playfair text-xl text-[#6E1434] sm:text-2xl">Join our wedding vendor network</h2>
            {draftReady && !offeredDraft && <p className="mt-1 text-xs text-gray-400">Your answers are saved on this device as you type.</p>}
            {/* Where you are in the form: each step ticks when its required answers are in; tap one to jump to it. */}
            <ol className="mt-5 grid grid-cols-3 gap-2" aria-label="Form progress">
              {steps.map((st, i) => {
                const current = !st.done && steps.slice(0, i).every((x) => x.done);
                return (
                  <li key={st.label}>
                    <a href={`#${st.id}`} aria-current={current ? 'step' : undefined} className="group block focus:outline-none">
                      <span className={`block h-1 rounded-full ${st.done ? 'bg-[#C5A46D]' : current ? 'bg-[#6E1434]' : 'bg-[#EFE6D8]'}`} />
                      <span className="mt-2 flex items-start gap-1.5 text-[11px] font-semibold leading-tight sm:text-xs">
                        <span className={`mt-px inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[10px] ${st.done ? 'bg-[#C5A46D] text-white' : current ? 'bg-[#6E1434] text-white' : 'bg-[#EFE6D8] text-[#9A8A7E]'}`}>{st.done ? '✓' : i + 1}</span>
                        <span className={`${st.done || current ? 'text-[#3B1C26]' : 'text-[#9A8A7E]'} group-focus-visible:underline`}>{st.label}</span>
                      </span>
                    </a>
                  </li>
                );
              })}
            </ol>
          </motion.div>

          {/* Business Info */}
          <motion.div variants={fadeUp} id="vr-business" className="scroll-mt-28">
            <h2 className="text-lg font-bold text-gray-900 mb-5 flex items-center gap-2">
              <div className="w-7 h-7 bg-amber-100 rounded-lg flex items-center justify-center">
                <Briefcase className="w-4 h-4 text-amber-600" />
              </div>
              Business Information
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <label className="block text-sm font-medium text-gray-700 mb-1.5">Business / Brand Name <span className="text-rose-500">*</span></label>
                <input
                  required
                  value={form.businessName}
                  onChange={(e) => set('businessName', e.target.value)}
                  placeholder="e.g. Royal Wedding Photography"
                  className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-amber-300"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1.5">Main category <span className="text-rose-500">*</span></label>
                <div className="relative">
                  <select
                    required
                    value={form.category}
                    onChange={(e) => {
                      const main = e.target.value;
                      set('category', main);
                      // The main category is never also an "also offer" one.
                      setForm((f) => ({ ...f, additionalCategoryIds: f.additionalCategoryIds.filter((c) => c !== main) }));
                    }}
                    className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-amber-300 appearance-none bg-white"
                  >
                    <option value="">Select category</option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                  <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" />
                </div>
              </div>

              {form.category && categories.length > 1 && (
                <fieldset className="sm:col-span-2">
                  <legend className="block text-sm font-medium text-gray-700 mb-1">Also offer <span className="font-normal text-gray-400">(optional)</span></legend>
                  <p className="mb-2 text-xs text-gray-500">
                    For example, a hotel with a banquet hall can also offer Accommodation. Up to {MAX_ADDITIONAL} more, {MAX_CATEGORIES} in total.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {categories.filter((c) => c.id !== form.category).map((c) => {
                      const on = form.additionalCategoryIds.includes(c.id);
                      const full = !on && form.additionalCategoryIds.length >= MAX_ADDITIONAL;
                      return (
                        <label key={c.id} className={`inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium ${on ? 'border-amber-400 bg-amber-50 text-amber-800' : 'border-gray-200 bg-white text-gray-600'} ${full ? 'cursor-not-allowed opacity-50' : ''}`}>
                          <input type="checkbox" className="h-3.5 w-3.5 accent-amber-500" checked={on} disabled={full} onChange={() => toggleAdditional(c.id)} />
                          {c.name}
                        </label>
                      );
                    })}
                  </div>
                </fieldset>
              )}

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1.5">City <span className="text-rose-500">*</span></label>
                <div className="relative">
                  <MapPin className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" />
                  <select
                    required
                    value={form.city}
                    onChange={(e) => { const city = e.target.value; setForm((f) => ({ ...f, city, area: f.city === city ? f.area : NO_AREA })); }}
                    className="w-full pl-9 pr-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-amber-300 appearance-none bg-white"
                  >
                    <option value="">Select city</option>
                    {CITIES.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </div>
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="vr-address" className="block text-sm font-medium text-gray-700 mb-1.5">
                  Full address {isVenue ? <span className="text-rose-500">*</span> : <span className="text-gray-400 font-normal">(optional)</span>}
                </label>
                <input
                  id="vr-address"
                  value={form.address}
                  onChange={(e) => set('address', e.target.value)}
                  maxLength={300}
                  autoComplete="street-address"
                  placeholder="e.g. Plot 12, Near HP Petrol Pump, Kurji, Patna 800010"
                  aria-invalid={Boolean(fieldErrors.address)}
                  className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-amber-300"
                />
                <p className="mt-1 text-xs text-gray-400">Separate the parts with commas. Couples see it on your page, with a map.</p>
                {fieldErrors.address && <p className="mt-1 text-xs text-rose-600">{fieldErrors.address}</p>}
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="vr-area" className="block text-sm font-medium text-gray-700 mb-1.5">
                  Area / locality <span className="text-gray-400 font-normal">(optional)</span>
                </label>
                <AreaPicker
                  id="vr-area"
                  by="vendor"
                  city={form.city}
                  value={form.area ?? NO_AREA}
                  onChange={(area) => setForm((f) => ({ ...f, area }))}
                  invalid={Boolean(fieldErrors.area)}
                  describedBy="vr-area-help"
                  inputClassName="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-amber-300"
                />
                <p id="vr-area-help" className="mt-1 text-xs text-gray-400">Pick your area from the list so couples searching that area find you. Not there? Type it and our team will add it.</p>
                {fieldErrors.area && <p className="mt-1 text-xs text-rose-600">{fieldErrors.area}</p>}
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="vr-maplink" className="block text-sm font-medium text-gray-700 mb-1.5">
                  Google Maps link <span className="text-gray-400 font-normal">(optional)</span>
                </label>
                <input
                  id="vr-maplink"
                  type="url"
                  inputMode="url"
                  value={form.mapLink}
                  onChange={(e) => set('mapLink', e.target.value)}
                  maxLength={500}
                  placeholder="https://maps.app.goo.gl/…"
                  aria-invalid={Boolean(fieldErrors.mapLink)}
                  className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-amber-300"
                />
                <p className="mt-1 text-xs text-gray-400">{MAP_LINK_HELP} Couples use it to find you.</p>
                {fieldErrors.mapLink && <p className="mt-1 text-xs text-rose-600">{fieldErrors.mapLink}</p>}
              </div>

              <div className="sm:col-span-2">
                <label className="block text-sm font-medium text-gray-700 mb-1.5">
                  Services & Capabilities <span className="text-gray-400 font-normal">(which wedding functions do you serve?)</span>
                </label>
                <div className="flex flex-wrap gap-2">
                  {FUNCTION_TYPES.map((f) => {
                    const active = form.capabilities.includes(f);
                    return (
                      <button
                        key={f}
                        type="button"
                        onClick={() => toggleCapability(f)}
                        aria-pressed={active}
                        className={`rounded-full border px-3.5 py-1.5 text-sm font-medium transition-colors ${
                          active ? 'border-amber-500 bg-amber-50 text-amber-700' : 'border-gray-200 text-gray-600 hover:bg-gray-50'
                        }`}
                      >
                        {FUNCTION_TYPE_LABELS[f]}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1.5">Years of Experience</label>
                <div className="relative">
                  <Star className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" />
                  <select
                    value={form.experience}
                    onChange={(e) => set('experience', e.target.value)}
                    className="w-full pl-9 pr-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-amber-300 appearance-none bg-white"
                  >
                    <option value="">Select experience</option>
                    {EXPERIENCE_OPTIONS.map((o) => <option key={o} value={o}>{o}</option>)}
                  </select>
                </div>
              </div>

              <div className="sm:col-span-2">
                <label className="block text-sm font-medium text-gray-700 mb-1.5">About Your Business</label>
                <textarea
                  rows={4}
                  value={form.description}
                  onChange={(e) => set('description', e.target.value)}
                  placeholder="Describe your services, specialities, and what makes you unique..."
                  className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-amber-300 resize-none"
                />
              </div>
            </div>
          </motion.div>

          {/* Prices: one box per chosen category (vendor registration plan, PR 4) */}
          {chosenCategories.length > 0 && (
            <motion.div variants={fadeUp} id="vr-services" className="scroll-mt-28">
              <h2 className="text-lg font-bold text-gray-900 mb-1 flex items-center gap-2">
                <div className="w-7 h-7 bg-amber-100 rounded-lg flex items-center justify-center">
                  <IndianRupee className="w-4 h-4 text-amber-600" />
                </div>
                Your prices
              </h2>
              <p className="mb-4 text-xs text-gray-500">Couples see these on your listing once approved. Choose &ldquo;Contact for a customised quotation&rdquo; if you do not publish a price.</p>
              <div className="space-y-4">
                {chosenCategories.map((c) => (
                  <div key={c.id} className="rounded-2xl border border-gray-200 p-4">
                    <h3 className="mb-3 text-sm font-semibold text-gray-900">{c.name}{c.id === form.category ? ' (main)' : ''}</h3>
                    <CategoryPricingFields
                      slug={c.slug ?? ""}
                      name={c.name}
                      idPrefix={`price-${c.id}`}
                      value={pricing[c.id] ?? emptyPricing()}
                      onChange={(v) => setPricing((p) => ({ ...p, [c.id]: v }))}
                    />
                    {questionsFor(c.slug ?? '').length > 0 && (
                      <div className="mt-5 border-t border-gray-100 pt-4">
                        <h4 className="mb-1 text-sm font-semibold text-gray-900">About your {c.name.toLowerCase()} service</h4>
                        <p className="mb-3 text-xs text-gray-500">Optional, but couples decide faster with these answers.</p>
                        <CategoryQuestionsFields slug={c.slug ?? ''} idPrefix={`q-${c.id}`} value={answers[c.id] ?? {}} onChange={(v) => setAnswers((a) => ({ ...a, [c.id]: v }))} />
                      </div>
                    )}
                    {c.slug === VENUE_SLUG && (
                      <div className="mt-5 border-t border-gray-100 pt-4">
                        <h4 className="mb-3 text-sm font-semibold text-gray-900">Your venue</h4>
                        <VenueSectionFields value={venue} onChange={setVenue} upload={uploadOne} />
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </motion.div>
          )}

          {/* Contact Info */}
          <motion.div variants={fadeUp} id="vr-contact" className="scroll-mt-28">
            <h2 className="text-lg font-bold text-gray-900 mb-5 flex items-center gap-2">
              <div className="w-7 h-7 bg-rose-100 rounded-lg flex items-center justify-center">
                <Phone className="w-4 h-4 text-rose-500" />
              </div>
              Contact Details
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1.5">Owner / Contact Name <span className="text-rose-500">*</span></label>
                <input
                  required
                  value={form.ownerName}
                  onChange={(e) => set('ownerName', e.target.value)}
                  placeholder="Full name"
                  className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-amber-300"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1.5">Phone Number <span className="text-rose-500">*</span></label>
                <div className="relative">
                  <Phone className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" />
                  <input
                    required
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    aria-invalid={Boolean(fieldErrors.ownerPhone)}
                    value={form.ownerPhone}
                    onChange={(e) => set('ownerPhone', e.target.value)}
                    placeholder="+91 98765 43210"
                    className="w-full pl-9 pr-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-amber-300"
                  />
                </div>
                {fieldErrors.ownerPhone && <p className="mt-1.5 text-xs text-rose-600">{fieldErrors.ownerPhone}</p>}
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1.5">Email Address <span className="text-rose-500">*</span></label>
                <div className="relative">
                  <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" />
                  <input
                    required
                    type="email"
                    aria-invalid={Boolean(fieldErrors.ownerEmail)}
                    value={form.ownerEmail}
                    onChange={(e) => set('ownerEmail', e.target.value)}
                    placeholder="you@example.com"
                    className="w-full pl-9 pr-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-amber-300"
                  />
                </div>
                {fieldErrors.ownerEmail && <p className="mt-1.5 text-xs text-rose-600">{fieldErrors.ownerEmail}</p>}
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1.5">Instagram Handle</label>
                <div className="relative">
                  <AtSign className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" />
                  <input
                    value={form.instagram}
                    onChange={(e) => set('instagram', e.target.value)}
                    placeholder="@yourbusiness"
                    className="w-full pl-9 pr-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-amber-300"
                  />
                </div>
              </div>

              <div className="sm:col-span-2">
                <label className="block text-sm font-medium text-gray-700 mb-1.5">Website URL</label>
                <div className="relative">
                  <Globe className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" />
                  <input
                    type="url"
                    value={form.website}
                    onChange={(e) => set('website', e.target.value)}
                    placeholder="https://yourbusiness.com"
                    className="w-full pl-9 pr-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-amber-300"
                  />
                </div>
              </div>
            </div>
          </motion.div>

          {/* Food Menu Images — venue only */}
          {isVenue && (
            <motion.div variants={fadeUp} initial="hidden" animate="show">
              <h2 className="text-lg font-bold text-gray-900 mb-1 flex items-center gap-2">
                <div className="w-7 h-7 bg-rose-100 rounded-lg flex items-center justify-center">
                  <ImagePlus className="w-4 h-4 text-rose-500" />
                </div>
                Menu Card <span className="text-sm font-normal text-gray-400">(optional)</span>
              </h2>
              <p className="text-xs text-gray-400 mb-5">Your Veg and Non Veg menu cards — add one, both, or skip this if you don&apos;t serve food.</p>
              <div className="grid grid-cols-2 gap-4">
                {([0, 1] as const).map((i) => {
                  const label = i === 0 ? 'Veg Menu' : 'Non Veg Menu';
                  const borderColor = i === 0 ? 'border-green-300' : 'border-rose-300';
                  const hoverBorder = i === 0 ? 'hover:border-green-300 hover:bg-green-50' : 'hover:border-rose-300 hover:bg-rose-50';
                  const spinColor = i === 0 ? 'border-green-400' : 'border-rose-400';
                  return (
                    <div key={i} className="relative">
                      <input
                        type="file"
                        accept="image/*"
                        id={`menu-img-${i}`}
                        className="hidden"
                        onChange={(e) => { const f = e.target.files?.[0]; if (f) handleMenuUpload(i, f); e.target.value = ''; }}
                      />
                      {menuImages[i] ? (
                        <div className={`relative aspect-square rounded-xl overflow-hidden border-2 ${borderColor}`}>
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img loading="lazy" decoding="async" src={menuImages[i]} alt={label} className="w-full h-full object-cover" />
                          <div className="absolute bottom-0 inset-x-0 bg-black/50 text-white text-xs font-semibold text-center py-1">{label}</div>
                          <button
                            type="button"
                            onClick={() => removeMenuImage(i)}
                            className="absolute top-1.5 right-1.5 w-6 h-6 bg-black/60 text-white rounded-full flex items-center justify-center hover:bg-black/80 transition-colors"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <label
                          htmlFor={`menu-img-${i}`}
                          className={`flex flex-col items-center justify-center aspect-square rounded-xl border-2 border-dashed border-gray-200 ${hoverBorder} transition-all cursor-pointer`}
                        >
                          {menuUploading[i] ? (
                            <div className={`w-6 h-6 border-2 ${spinColor} border-t-transparent rounded-full animate-spin`} />
                          ) : (
                            <>
                              <ImagePlus className="w-6 h-6 text-gray-300 mb-1.5" />
                              <span className="text-xs text-gray-500 font-semibold">{label}</span>
                            </>
                          )}
                        </label>
                      )}
                    </div>
                  );
                })}
              </div>
            </motion.div>
          )}

          {/* Work / Venue Images — all categories */}
          <motion.div variants={fadeUp}>
            <h2 className="text-lg font-bold text-gray-900 mb-1 flex items-center gap-2">
              <div className="w-7 h-7 bg-amber-100 rounded-lg flex items-center justify-center">
                <ImagePlus className="w-4 h-4 text-amber-600" />
              </div>
              {isVenue ? 'Venue Photos' : 'Our Work'} <span className="text-rose-500">*</span>
            </h2>
            <p className="text-xs text-gray-400 mb-5">{isVenue ? "Upload 3 photos of your venue." : "Upload 3 photos that best represent your craft."} All 3 are required — they also become your first profile photos once you are approved.</p>
            <div className="grid grid-cols-3 gap-4">
              {([0, 1, 2] as const).map((i) => (
                <div key={i} className="relative">
                  <input
                    type="file"
                    accept="image/*"
                    id={`venue-img-${i}`}
                    className="hidden"
                    onChange={(e) => { const f = e.target.files?.[0]; if (f) handleImageUpload(i, f); e.target.value = ''; }}
                  />
                  {images[i] ? (
                    <div className="relative aspect-square rounded-xl overflow-hidden border-2 border-amber-300">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img loading="lazy" decoding="async" src={images[i]} alt={`Venue ${i + 1}`} className="w-full h-full object-cover" />
                      <button
                        type="button"
                        onClick={() => removeImage(i)}
                        className="absolute top-1.5 right-1.5 w-6 h-6 bg-black/60 text-white rounded-full flex items-center justify-center hover:bg-black/80 transition-colors"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ) : (
                    <label
                      htmlFor={`venue-img-${i}`}
                      className="flex flex-col items-center justify-center aspect-square rounded-xl border-2 border-dashed border-gray-200 hover:border-amber-300 hover:bg-amber-50 transition-all cursor-pointer"
                    >
                      {imgUploading[i] ? (
                        <div className="w-6 h-6 border-2 border-amber-400 border-t-transparent rounded-full animate-spin" />
                      ) : (
                        <>
                          <ImagePlus className="w-6 h-6 text-gray-300 mb-1.5" />
                          <span className="text-xs text-gray-400 font-medium">Image {i + 1}</span>
                        </>
                      )}
                    </label>
                  )}
                </div>
              ))}
            </div>
          </motion.div>

          {/* Tour video — one, optional (25 Oct 2026). Sent straight to our storage: too big for our own upload route. */}
          <motion.div variants={fadeUp} initial="hidden" animate="show">
            <h2 className="text-lg font-bold text-gray-900 mb-1 flex items-center gap-2">
              <div className="w-7 h-7 bg-indigo-100 rounded-lg flex items-center justify-center">
                <Video className="w-4 h-4 text-indigo-500" />
              </div>
              {isVenue ? 'Venue Tour Video' : 'Video of Your Work'} <span className="text-sm font-normal text-gray-400">(optional)</span>
            </h2>
            <p className="text-xs text-gray-400 mb-5">
              {isVenue ? 'A short walk-through of your venue' : 'A short video of your work'} — up to {ONBOARDING_VIDEO_LIMITS.seconds} seconds and {ONBOARDING_VIDEO_LIMITS.bytes / (1024 * 1024)} MB (MP4, MOV or WebM). It goes on your profile once you are approved.
            </p>
            <input
              type="file"
              accept="video/mp4,video/quicktime,video/webm"
              id="tour-video"
              className="hidden"
              onChange={(e) => { const f = e.target.files?.[0]; if (f) handleVideoUpload(f); e.target.value = ''; }}
            />
            {tourVideo ? (
              <div className="relative rounded-xl overflow-hidden border-2 border-indigo-300 bg-black">
                <video src={tourVideo} controls preload="metadata" className="w-full max-h-80" />
                <button
                  type="button"
                  onClick={() => setTourVideo('')}
                  aria-label="Remove video"
                  className="absolute top-1.5 right-1.5 w-7 h-7 bg-black/60 text-white rounded-full flex items-center justify-center hover:bg-black/80 transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <label
                htmlFor="tour-video"
                className={`flex flex-col items-center justify-center h-36 rounded-xl border-2 border-dashed border-gray-200 hover:border-indigo-300 hover:bg-indigo-50 transition-all ${videoUploading ? 'pointer-events-none' : 'cursor-pointer'}`}
              >
                {videoUploading ? (
                  <>
                    <div className="w-6 h-6 border-2 border-indigo-400 border-t-transparent rounded-full animate-spin mb-2" />
                    <span className="text-xs text-gray-500 font-medium">Uploading… please keep this page open</span>
                  </>
                ) : (
                  <>
                    <Video className="w-6 h-6 text-gray-300 mb-1.5" />
                    <span className="text-xs text-gray-500 font-semibold">{isVenue ? 'Upload tour video' : 'Upload video'}</span>
                  </>
                )}
              </label>
            )}
            {videoError && <p role="alert" className="mt-2 text-xs text-rose-600">{videoError}</p>}
          </motion.div>

          {error && (
            <motion.div variants={fadeUp} role="alert" className="text-rose-500 text-sm bg-rose-50 border border-rose-200 rounded-xl px-4 py-3">
              <p>{error}</p>
              {/* Phone and email show their message inline; list the rest here. */}
              {Object.entries(fieldErrors)
                .filter(([field]) => field !== 'ownerPhone' && field !== 'ownerEmail')
                .map(([field, message]) => (
                  <p key={field} className="mt-1 text-xs">{message}</p>
                ))}
            </motion.div>
          )}

          <motion.div variants={fadeUp} className="flex flex-col sm:flex-row gap-3 pt-2">
            <button
              type="submit"
              disabled={loading}
              className="flex-1 bg-gradient-to-r from-amber-500 to-rose-500 text-white font-bold px-8 py-4 rounded-2xl hover:opacity-90 transition-all hover:shadow-lg disabled:opacity-60 text-sm"
            >
              {loading ? 'Submitting...' : 'Submit Application'}
            </button>
            <Link
              href="/"
              className="flex items-center justify-center gap-2 border border-gray-200 text-gray-600 px-6 py-4 rounded-2xl text-sm font-medium hover:bg-gray-50 transition-all"
            >
              <ArrowLeft className="w-4 h-4" /> Back to Home
            </Link>
          </motion.div>

          <motion.p variants={fadeUp} className="text-center text-gray-400 text-xs">
            By submitting, you agree to our terms. Our team will review and contact you within 2–3 business days.
          </motion.p>
        </motion.form>
      </div>
    </div>
  );
}
