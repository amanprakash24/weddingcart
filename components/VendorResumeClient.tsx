'use client';

import { useEffect, useState } from 'react';
import CategoryPricingFields, { draftFrom, emptyPricing, pricingPayload, type PricingDraft } from '@/components/vendorCategories/CategoryPricingFields';
import CategoryQuestionsFields, { answersDraft, answersPayload, type AnswersDraft } from '@/components/vendorCategories/CategoryQuestionsFields';
import VenueSectionFields, { draftFromInput, emptyVenue, venuePayload, type VenueDraft } from '@/components/vendorCategories/VenueSectionFields';
import { blockFor, VENUE_SLUG } from '@/lib/vendorCategories/blocks';
import { questionsFor } from '@/lib/vendorCategories/questions';

// The vendor's own link after Shaadi Shopping asked for more information (vendor registration plan, PR 7). It shows the team's
// message and what the vendor sent, and lets them add only what the team may ask for: about, experience, links, photos, and each
// category's prices, details and venue section. Name, mobile and categories stay as they are. Sending it ends the link.

type Cat = { id: string; slug: string; name: string };
type View = {
  businessName: string; city: string; message: string; expiresAt: string; description: string; experience: string; instagram: string; website: string;
  categories: Cat[]; categoryBlocks: unknown; photos: { url: string; status: string; reason: string | null }[];
};

const UPLOAD_ENDPOINT = '/api/vendor-applications/upload';
const field = 'w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-amber-300';

export default function VendorResumeClient({ token }: { token: string }) {
  const [view, setView] = useState<View | null>(null);
  const [gone, setGone] = useState<string | null>(null);
  const [about, setAbout] = useState({ description: '', experience: '', instagram: '', website: '' });
  const [pricing, setPricing] = useState<Record<string, PricingDraft>>({});
  const [answers, setAnswers] = useState<Record<string, AnswersDraft>>({});
  const [venue, setVenue] = useState<VenueDraft>(emptyVenue);
  const [newPhotos, setNewPhotos] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    fetch(`/api/vendor-applications/resume/${encodeURIComponent(token)}`, { cache: 'no-store' })
      .then(async (r) => ({ ok: r.ok, body: await r.json().catch(() => ({})) }))
      .then(({ ok, body }) => {
        if (!ok || !body.success) return setGone(body.error ?? 'This link is not valid.');
        const v: View = body.data;
        setView(v);
        setAbout({ description: v.description, experience: v.experience, instagram: v.instagram, website: v.website });
        const p: Record<string, PricingDraft> = {};
        const a: Record<string, AnswersDraft> = {};
        for (const c of v.categories) {
          const b = blockFor(v.categoryBlocks, c.id);
          p[c.id] = b ? draftFrom({ ...b.pricing, packages: b.packages.map((k) => ({ ...k, id: '', features: k.included, isPerPlate: k.unit === 'PER_PLATE' })) }) : emptyPricing();
          a[c.id] = answersDraft(b?.answers);
          if (c.slug === VENUE_SLUG && b?.venue) setVenue(draftFromInput(b.venue as Parameters<typeof draftFromInput>[0]));
        }
        setPricing(p);
        setAnswers(a);
      })
      .catch(() => setGone('Could not reach the server. Please try again.'));
  }, [token]);

  async function upload(file: File): Promise<string | null> {
    const fd = new FormData();
    fd.append('file', file);
    try {
      const res = await fetch(UPLOAD_ENDPOINT, { method: 'POST', body: fd });
      const data = await res.json();
      if (data.success) return data.url as string;
      setError(data.error || 'Upload failed. Please try again.');
    } catch {
      setError('Upload failed. Please try again.');
    }
    return null;
  }

  async function addPhotos(files: FileList | null) {
    if (!files?.length) return;
    setUploading(true);
    try {
      for (const f of Array.from(files).slice(0, 10)) {
        const url = await upload(f);
        if (url) setNewPhotos((cur) => [...cur, url]);
      }
    } finally {
      setUploading(false);
    }
  }

  async function send() {
    if (!view) return;
    setBusy(true);
    setError(null);
    try {
      const categoryBlocks = Object.fromEntries(view.categories.map((c) => [
        c.id,
        { ...pricingPayload(pricing[c.id] ?? emptyPricing()), answers: answersPayload(c.slug, answers[c.id] ?? {}), ...(c.slug === VENUE_SLUG && { venue: venuePayload(venue) }) },
      ]));
      const res = await fetch(`/api/vendor-applications/resume/${encodeURIComponent(token)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...about, newPhotos, categoryBlocks }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body.success) return setError(body.error ?? 'Could not send. Please try again.');
      setDone(true);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch {
      setError('Could not reach the server. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  if (gone) return <Shell><p role="alert" className="rounded-2xl bg-amber-50 p-4 text-sm text-amber-900">{gone}</p></Shell>;
  if (!view) return <Shell><p className="text-sm text-gray-500">Loading…</p></Shell>;
  if (done) return <Shell><div role="status" className="rounded-2xl bg-emerald-50 p-4 text-sm text-emerald-900"><p className="font-semibold">Thank you — sent.</p><p className="mt-1">The Shaadi Shopping team will review {view.businessName} again and let you know on WhatsApp.</p></div></Shell>;

  const rejected = view.photos.filter((p) => p.status === 'REJECTED');
  return (
    <Shell>
      <h1 className="text-xl font-bold text-gray-900 font-playfair">{view.businessName}</h1>
      <p className="text-xs text-gray-500">{view.city} · this link works until {new Date(view.expiresAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</p>
      <div className="mt-3 rounded-2xl border border-sky-200 bg-sky-50 p-4">
        <p className="text-xs font-semibold text-sky-800">Message from Shaadi Shopping</p>
        <p className="mt-1 whitespace-pre-line text-sm text-sky-900">{view.message}</p>
      </div>

      <section className="mt-5 space-y-3">
        <h2 className="text-base font-semibold text-gray-900">About your business</h2>
        <label className="block text-xs font-medium text-gray-700">About<textarea rows={5} maxLength={3000} value={about.description} onChange={(e) => setAbout({ ...about, description: e.target.value })} className={`${field} mt-1`} /></label>
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="block text-xs font-medium text-gray-700">Experience<input maxLength={100} value={about.experience} onChange={(e) => setAbout({ ...about, experience: e.target.value })} className={`${field} mt-1`} /></label>
          <label className="block text-xs font-medium text-gray-700">Instagram<input maxLength={200} value={about.instagram} onChange={(e) => setAbout({ ...about, instagram: e.target.value })} className={`${field} mt-1`} /></label>
          <label className="block text-xs font-medium text-gray-700">Website<input maxLength={300} value={about.website} onChange={(e) => setAbout({ ...about, website: e.target.value })} className={`${field} mt-1`} /></label>
        </div>
      </section>

      <section className="mt-6">
        <h2 className="text-base font-semibold text-gray-900">Photos</h2>
        <p className="text-xs text-gray-500">{view.photos.filter((p) => p.status !== 'REJECTED').length} photo(s) already with us. New photos are checked by our team before they appear.</p>
        {rejected.length > 0 && (
          <ul className="mt-2 list-disc rounded-lg bg-amber-50 p-2 pl-6 text-xs text-amber-900">
            {rejected.map((p, i) => <li key={p.url}>Photo not used{p.reason ? `: ${p.reason}` : ''}{i === 0 ? ' — please send a replacement.' : ''}</li>)}
          </ul>
        )}
        <div className="mt-2 flex flex-wrap gap-2">
          {newPhotos.map((u) => (
            <div key={u} className="relative">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img loading="lazy" decoding="async" src={u} alt="New photo" className="h-20 w-24 rounded-lg object-cover" />
              <button type="button" onClick={() => setNewPhotos((cur) => cur.filter((x) => x !== u))} aria-label="Remove this photo" className="absolute -right-2 -top-2 flex h-8 w-8 items-center justify-center rounded-full bg-white text-sm shadow">×</button>
            </div>
          ))}
          <label className="flex h-20 w-24 cursor-pointer items-center justify-center rounded-lg border-2 border-dashed border-gray-300 text-xs text-gray-600">
            {uploading ? 'Uploading…' : '+ Add photos'}
            <input type="file" accept="image/*" multiple className="sr-only" onChange={(e) => void addPhotos(e.target.files)} />
          </label>
        </div>
      </section>

      {view.categories.map((c) => (
        <section key={c.id} className="mt-6 rounded-2xl border border-gray-200 p-4">
          <h2 className="mb-3 text-base font-semibold text-gray-900">{c.name}</h2>
          <CategoryPricingFields slug={c.slug} name={c.name} idPrefix={`r-price-${c.id}`} value={pricing[c.id] ?? emptyPricing()} onChange={(v) => setPricing((p) => ({ ...p, [c.id]: v }))} />
          {questionsFor(c.slug).length > 0 && (
            <div className="mt-5 border-t border-gray-100 pt-4">
              <CategoryQuestionsFields slug={c.slug} idPrefix={`r-q-${c.id}`} value={answers[c.id] ?? {}} onChange={(v) => setAnswers((a) => ({ ...a, [c.id]: v }))} />
            </div>
          )}
          {c.slug === VENUE_SLUG && (
            <div className="mt-5 border-t border-gray-100 pt-4">
              <h3 className="mb-3 text-sm font-semibold text-gray-900">Your venue</h3>
              <VenueSectionFields value={venue} onChange={setVenue} upload={upload} />
            </div>
          )}
        </section>
      ))}

      {error && <p role="alert" className="mt-4 text-sm font-medium text-red-600">{error}</p>}
      <button type="button" disabled={busy || uploading} onClick={send} className="mt-5 min-h-12 w-full rounded-full bg-gray-900 px-5 text-sm font-semibold text-white disabled:opacity-50 sm:w-auto">
        {busy ? 'Sending…' : 'Send to Shaadi Shopping'}
      </button>
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return <main className="mx-auto max-w-3xl px-4 pb-16 pt-24 sm:pt-28">{children}</main>;
}
