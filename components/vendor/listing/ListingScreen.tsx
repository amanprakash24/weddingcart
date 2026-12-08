'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import CategoryPricingFields, { draftFrom, pricingPayload, type PricingDraft } from '@/components/vendorCategories/CategoryPricingFields';
import CategoryQuestionsFields, { answersDraft, answersPayload, type AnswersDraft } from '@/components/vendorCategories/CategoryQuestionsFields';
import VenueSectionFields, { draftFromInput, venuePayload, type VenueDraft } from '@/components/vendorCategories/VenueSectionFields';
import { priceLine } from '@/lib/vendorCategories/pricing';
import { questionsFor } from '@/lib/vendorCategories/questions';

// "Your public listing" in Vendor OS (vendor registration plan, PR 8). Couples always see the last approved version: a change made
// here is sent to Shaadi Shopping for review and shows only once approved. Running the business (team, calendar, quotations, your
// own prices in quotations) stays immediate on the other screens. Photos are added on Business profile and reviewed there.

type Row = Parameters<typeof draftFrom>[0] & { id: string; isPrimary: boolean; answers: unknown; category: { slug: string; name: string }; packages: NonNullable<Parameters<typeof draftFrom>[0]['packages']> };
type Data = {
  listing: null | { name: string; description: string; address: string; city: string; profileVersion: number | null; path: string; categories: Row[]; venue: { venue: Parameters<typeof draftFromInput>[0]; photoChoices: string[] } | null };
  canEdit: boolean;
  pending: { id: string; status: string; createdAt: string }[];
  recent?: { id: string; status: string; at: string; reason: string | null }[];
};

const card = 'rounded-2xl border border-[var(--color-border-default)] bg-[var(--color-surface-card,#fff)] p-4';
const field = 'mt-1 w-full rounded-lg border border-[var(--color-border-default)] px-3 py-2 text-sm';

export default function ListingScreen() {
  const [data, setData] = useState<Data | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null); // a send that failed: shown by the button, the form stays
  // What was loaded, to send only the sections the vendor changed (a category with no price yet must not block an about-text change).
  const [initial, setInitial] = useState<{ profile: string; pricing: Record<string, string>; answers: Record<string, string>; venue: string } | null>(null);
  const [version, setVersion] = useState(0);
  const [profile, setProfile] = useState({ name: '', description: '', address: '', city: '' });
  const [pricing, setPricing] = useState<Record<string, PricingDraft>>({});
  const [answers, setAnswers] = useState<Record<string, AnswersDraft>>({});
  const [venue, setVenue] = useState<VenueDraft | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);

  useEffect(() => {
    let live = true;
    fetch('/api/vendor-os/listing', { cache: 'no-store' })
      .then(async (r) => ({ ok: r.ok, body: await r.json().catch(() => ({})) }))
      .then(({ ok, body }) => {
        if (!live) return;
        if (!ok || !body.success) return setLoadError(body.error ?? 'Could not load your listing.');
        const d: Data = body.data;
        setData(d);
        if (d.listing) {
          const prof = { name: d.listing.name, description: d.listing.description, address: d.listing.address ?? '', city: d.listing.city };
          const pr = Object.fromEntries(d.listing.categories.map((c) => [c.id, draftFrom(c)]));
          const an = Object.fromEntries(d.listing.categories.map((c) => [c.id, answersDraft(c.answers)]));
          const ve = d.listing.venue ? draftFromInput(d.listing.venue.venue) : null;
          setProfile(prof);
          setPricing(pr);
          setAnswers(an);
          setVenue(ve);
          setInitial({
            profile: JSON.stringify(prof),
            pricing: Object.fromEntries(Object.entries(pr).map(([k, v]) => [k, JSON.stringify(v)])),
            answers: Object.fromEntries(Object.entries(an).map(([k, v]) => [k, JSON.stringify(v)])),
            venue: JSON.stringify(ve),
          });
        }
      })
      .catch(() => live && setLoadError('Could not reach the server. Please try again.'));
    return () => { live = false; };
  }, [version]);

  if (loadError) return <main className="mx-auto max-w-3xl p-4"><p role="alert" className="text-sm text-red-600">{loadError}</p></main>;
  if (!data) return <main className="mx-auto max-w-3xl p-4"><p className="text-sm text-[var(--color-text-muted)]">Loading…</p></main>;
  const l = data.listing;
  if (!l) return <main className="mx-auto max-w-3xl p-4"><p className="text-sm">This business has no public Shaadi Shopping listing yet.</p></main>;

  async function send() {
    if (!l) return;
    setBusy(true);
    setError(null);
    try {
      // Only what changed: an untouched category (perhaps with no price yet) is not sent, so it cannot block the rest.
      const changed = l.categories.filter((c) => JSON.stringify(pricing[c.id]) !== initial?.pricing[c.id] || JSON.stringify(answers[c.id] ?? {}) !== initial?.answers[c.id]);
      const categories = Object.fromEntries(changed.map((c) => [c.id, { ...pricingPayload(pricing[c.id]), answers: answersPayload(c.category.slug, answers[c.id] ?? {}) }]));
      const body = {
        ...(JSON.stringify(profile) !== initial?.profile ? { profile } : {}),
        ...(changed.length ? { categories } : {}),
        ...(venue && JSON.stringify(venue) !== initial?.venue ? { venue: venuePayload(venue) } : {}),
        note,
      };
      if (!body.profile && !body.categories && !body.venue) return setError('Nothing was changed.');
      const res = await fetch('/api/vendor-os/listing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok || !out.success) return setError(out.error ?? 'Could not send. Please try again.');
      setSent(true);
      setNote('');
      setVersion((v) => v + 1);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch {
      setError('Could not reach the server. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  const ro = !data.canEdit;
  return (
    <main className="mx-auto max-w-3xl space-y-4 px-3 py-4 sm:px-6">
      <header>
        <h1 className="text-xl font-semibold text-[var(--color-text-primary)]">Your public listing</h1>
        <p className="mt-1 text-sm text-[var(--color-text-muted)]">
          Couples see the approved version{l.profileVersion ? ` (version ${l.profileVersion})` : ''}. Changes you send here are checked by Shaadi Shopping and appear once approved. <Link href={l.path} target="_blank" className="font-semibold underline underline-offset-2">See it live</Link>
        </p>
      </header>

      {sent && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900">Sent for review. Your live listing stays as it is until it is approved.</p>}
      {data.pending.length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          {data.pending.length === 1 ? 'One change is' : `${data.pending.length} changes are`} waiting for review (sent {new Date(data.pending[0].createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}).
        </div>
      )}
      {(data.recent ?? []).filter((r) => r.status === 'REJECTED').slice(0, 1).map((r) => (
        <p key={r.id} className="rounded-xl bg-red-50 p-3 text-sm text-red-800">Your change of {new Date(r.at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })} was not approved{r.reason ? `: ${r.reason}` : '.'}</p>
      ))}
      {ro && <p className="rounded-xl bg-[var(--color-surface-muted,#f8fafc)] p-3 text-sm">Only the owner or a manager can send changes to the public listing.</p>}

      <fieldset disabled={ro} className="space-y-4">
        <section className={card}>
          <h2 className="text-base font-semibold">About</h2>
          <label className="mt-2 block text-xs font-medium">Name on the listing<input maxLength={120} value={profile.name} onChange={(e) => setProfile({ ...profile, name: e.target.value })} className={field} /></label>
          <label className="mt-2 block text-xs font-medium">About your business<textarea rows={6} maxLength={3000} value={profile.description} onChange={(e) => setProfile({ ...profile, description: e.target.value })} className={field} /></label>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            <label className="block text-xs font-medium">Address<input maxLength={300} value={profile.address} onChange={(e) => setProfile({ ...profile, address: e.target.value })} className={field} /></label>
            <label className="block text-xs font-medium">City<input maxLength={60} value={profile.city} onChange={(e) => setProfile({ ...profile, city: e.target.value })} className={field} /></label>
          </div>
          <p className="mt-2 text-xs text-[var(--color-text-muted)]">Photos and your video are added on <Link href="/vendor/profile" className="underline">Business profile</Link> and checked there. The enquiry button always uses Shaadi Shopping’s number.</p>
        </section>

        {l.categories.map((c) => (
          <section key={c.id} className={card}>
            <h2 className="text-base font-semibold">{c.category.name}{c.isPrimary ? ' (main)' : ''}</h2>
            <p className="mb-3 text-xs text-[var(--color-text-muted)]">Live now: {priceLine(c) ?? 'no price shown'}. Quotations you have already sent keep their own prices.</p>
            {pricing[c.id] && <CategoryPricingFields slug={c.category.slug} name={c.category.name} idPrefix={`l-price-${c.id}`} value={pricing[c.id]} onChange={(v) => setPricing((p) => ({ ...p, [c.id]: v }))} />}
            {questionsFor(c.category.slug).length > 0 && (
              <div className="mt-4 border-t border-[var(--color-border-default)] pt-3">
                <CategoryQuestionsFields slug={c.category.slug} idPrefix={`l-q-${c.id}`} value={answers[c.id] ?? {}} onChange={(v) => setAnswers((a) => ({ ...a, [c.id]: v }))} showTeamOnly={false} />
              </div>
            )}
          </section>
        ))}

        {venue && l.venue && (
          <section className={card}>
            <h2 className="text-base font-semibold">Property, halls and rooms on the page</h2>
            <p className="mb-3 text-xs text-[var(--color-text-muted)]">These are the public names and figures. Renaming a hall here changes only what couples read; your Venue OS hall names, calendar and bookings stay as they are.</p>
            <VenueSectionFields value={venue} onChange={setVenue} photoChoices={l.venue.photoChoices} />
          </section>
        )}

        <section className={card}>
          <label className="block text-xs font-medium">Note for the Shaadi Shopping team (optional)<input maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} className={field} /></label>
          {error && <p role="alert" className="mt-2 text-sm text-red-600">{error}</p>}
          <button type="button" disabled={busy || ro} onClick={send} className="mt-3 min-h-11 w-full rounded-full bg-[#2A0614] px-5 text-sm font-semibold text-white disabled:opacity-40 sm:w-auto">{busy ? 'Sending…' : 'Send changes for review'}</button>
        </section>
      </fieldset>
    </main>
  );
}
