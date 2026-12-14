'use client';

import { useEffect, useState } from 'react';
import { Pencil } from 'lucide-react';
import { MAX_ADDITIONAL, MAX_CATEGORIES } from '@/lib/vendorCategories/limits';
import { canReviewMedia } from '@/lib/vendorApplication/media';
import { statusFromWire } from '@/lib/vendorApplication/status';
import { blockFor } from '@/lib/vendorCategories/blocks';
import { answerText, completeness, questionsFor, readAnswers } from '@/lib/vendorCategories/questions';
import { packagePriceLine, priceLine } from '@/lib/vendorCategories/pricing';
import { PROPERTY_TYPES, ROOM_AUDIENCE, SPACE_KINDS, capacityLine, roomLine, sameDayLine, type Venue } from '@/lib/venue/property';

// The venue section as the registration gave it (PR 5): property, each space, each room type, same-day capacity.
function VenueSummary({ venue }: { venue: Venue }) {
  const p = venue.property;
  const yes = (v: boolean | null, label: string) => (v === null ? null : `${label}: ${v ? 'yes' : 'no'}`);
  return (
    <div className="mt-1 rounded-lg border border-gray-100 bg-gray-50 p-2">
      <p>
        <span className="font-semibold text-gray-800">{PROPERTY_TYPES[p.propertyType]}</span>
        {[p.facilities.join(', '), p.parkingCars !== null ? `parking ${p.parkingCars} cars` : null, yes(p.powerBackup, 'power backup'), yes(p.alcoholAllowed, 'alcohol'), yes(p.outsideCaterers, 'outside caterers'), yes(p.outsideDecorators, 'outside decorators')]
          .filter(Boolean)
          .map((x) => ` · ${x}`)}
      </p>
      <ul className="mt-1 list-disc pl-4">
        {venue.spaces.map((s) => (
          <li key={s.name}>
            <span className="font-medium text-gray-800">{s.name}</span> ({SPACE_KINDS[s.kind]}{s.indoor === null ? '' : s.indoor ? ', indoor' : ', outdoor'}{s.airConditioned ? ', AC' : ''})
            {capacityLine(s) ? ` · ${capacityLine(s)}` : ''}{s.areaSqft ? ` · ${s.areaSqft.toLocaleString('en-IN')} sq ft` : ''}
            {s.pricing ? ` · ${priceLine(s.pricing)}` : ''}{s.photos.length ? ` · ${s.photos.length} photo${s.photos.length === 1 ? '' : 's'}` : ''}
          </li>
        ))}
      </ul>
      {venue.rooms.length > 0 && (
        <ul className="mt-1 list-disc pl-4">
          {venue.rooms.map((r) => <li key={r.name}><span className="font-medium text-gray-800">{r.name}</span> ({ROOM_AUDIENCE[r.audience]}): {roomLine(r)}</li>)}
        </ul>
      )}
      {(() => {
        const line = sameDayLine({ sameDayWeddings: venue.sameDay.weddings, sameDayShifts: venue.sameDay.shifts });
        const extra = [venue.sameDay.concurrent.length ? `together: ${venue.sameDay.concurrent.join('; ')}` : '', venue.sameDay.restrictions].filter(Boolean).join(' · ');
        return line || extra ? <p className="mt-1">{line}{extra ? ` ${extra}` : ''}</p> : null;
      })()}
    </div>
  );
}

// A registration's main and "also offer" categories, which the team can correct before approving (vendor registration plan,
// PR 3). Same limit as the form (lib/vendorCategories/limits.ts); the change is recorded in the application's history.

type Cat = { id: string; name: string; slug: string };

export interface ApplicationCategoriesProps {
  id: string;
  status: string;
  categoryId: string;
  additionalCategoryIds: string[];
  categoryBlocks?: unknown; // each category's price and packages from the form (PR 4)
  onChanged: () => void | Promise<void>;
}

let cache: Promise<Cat[]> | null = null;
const loadCategories = () =>
  (cache ??= fetch('/api/categories')
    .then((r) => r.json())
    .then((d) => (d.success ? (d.data as { id?: string; _id?: string; name: string; slug?: string }[]).map((c) => ({ id: c.id ?? c._id ?? '', name: c.name, slug: c.slug ?? '' })) : []))
    .catch(() => {
      cache = null;
      return [];
    }));

export default function ApplicationCategories({ id, status, categoryId, additionalCategoryIds, categoryBlocks, onChanged }: ApplicationCategoriesProps) {
  const [all, setAll] = useState<Cat[]>([]);
  const [editing, setEditing] = useState(false);
  const [primary, setPrimary] = useState(categoryId);
  const [extra, setExtra] = useState<string[]>(additionalCategoryIds);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const editable = canReviewMedia(statusFromWire(status) ?? 'NEW');

  useEffect(() => {
    let live = true;
    loadCategories().then((c) => live && setAll(c));
    return () => { live = false; };
  }, []);

  const name = (cid: string) => all.find((c) => c.id === cid)?.name ?? '…';
  const slugOf = (cid: string) => all.find((c) => c.id === cid)?.slug ?? '';
  const extras = additionalCategoryIds.filter((c) => c !== categoryId);

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/vendor-applications/${id}/categories`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ primary, additional: extra }) });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body.success) return setError(body.error ?? 'Could not save. Please try again.');
      setEditing(false);
      await onChanged();
    } catch {
      setError('Could not reach the server. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-2 text-xs">
      <p className="text-gray-600">
        <span className="font-semibold text-gray-800">Categories:</span> {name(categoryId)} (main)
        {extras.length > 0 && <> · also {extras.map(name).join(', ')}</>}
        {editable && !editing && (
          <button type="button" onClick={() => { setPrimary(categoryId); setExtra(extras); setEditing(true); setError(null); }} className="ml-2 inline-flex min-h-8 items-center gap-1 rounded-full px-2 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-50">
            <Pencil className="h-3 w-3" aria-hidden /> Edit
          </button>
        )}
      </p>
      {[categoryId, ...extras].some((cid) => blockFor(categoryBlocks, cid)) && (
        <ul className="mt-1 space-y-1">
          {[categoryId, ...extras].map((cid) => {
            const b = blockFor(categoryBlocks, cid);
            if (!b) return <li key={cid} className="text-gray-500">{name(cid)}: no price given</li>;
            return (
              <li key={cid} className="text-gray-600">
                <span className="font-semibold text-gray-800">{name(cid)}:</span> {priceLine(b.pricing) ?? '—'}
                {b.pricing.customQuotes && b.pricing.priceType !== 'ON_QUOTE' ? ' · also custom quotations' : ''}
                {b.pricing.included.length > 0 && <> · includes {b.pricing.included.join(', ')}</>}
                {b.pricing.notIncluded.length > 0 && <> · not included: {b.pricing.notIncluded.join(', ')}</>}
                {b.pricing.extraCharges.length > 0 && <> · extra: {b.pricing.extraCharges.join(', ')}</>}
                {b.packages.length > 0 && <> · packages: {b.packages.map((p) => `${p.name} (${packagePriceLine(p)})`).join('; ')}</>}
                <Answered slug={slugOf(cid)} answers={b.answers} />
                {b.venue && <VenueSummary venue={b.venue} />}
              </li>
            );
          })}
        </ul>
      )}
      {editing && (
        <div className="mt-2 rounded-xl border border-gray-200 bg-gray-50 p-3">
          <label htmlFor={`cat-${id}-main`} className="mb-1 block text-[11px] font-semibold text-gray-700">Main category</label>
          <select id={`cat-${id}-main`} value={primary} onChange={(e) => { setPrimary(e.target.value); setExtra((x) => x.filter((c) => c !== e.target.value)); }} className="w-full rounded-lg border border-gray-300 bg-white px-2 py-1.5 text-xs sm:w-64">
            {all.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <p className="mb-1 mt-2 text-[11px] font-semibold text-gray-700">Also offers (up to {MAX_ADDITIONAL}, {MAX_CATEGORIES} in total)</p>
          <div className="flex flex-wrap gap-1.5">
            {all.filter((c) => c.id !== primary).map((c) => {
              const on = extra.includes(c.id);
              const full = !on && extra.length >= MAX_ADDITIONAL;
              return (
                <label key={c.id} className={`inline-flex min-h-8 items-center gap-1 rounded-full border px-2.5 text-[11px] ${on ? 'border-indigo-300 bg-indigo-50 text-indigo-800' : 'border-gray-200 bg-white text-gray-600'} ${full ? 'opacity-50' : 'cursor-pointer'}`}>
                  <input type="checkbox" className="h-3 w-3" checked={on} disabled={full} onChange={() => setExtra((x) => (on ? x.filter((v) => v !== c.id) : [...x, c.id]))} />
                  {c.name}
                </label>
              );
            })}
          </div>
          <div className="mt-2 flex gap-2">
            <button type="button" disabled={busy} onClick={save} className="min-h-8 rounded-full bg-gray-900 px-3 text-[11px] font-semibold text-white disabled:opacity-50">{busy ? 'Saving…' : 'Save categories'}</button>
            <button type="button" onClick={() => setEditing(false)} className="min-h-8 rounded-full px-2 text-[11px] text-gray-600">Cancel</button>
          </div>
        </div>
      )}
      {error && <p role="alert" className="mt-1 text-xs font-medium text-red-600">{error}</p>}
    </div>
  );
}

// A category's question section for the team (PR 6): each answer, then a completeness mark — "Complete", or what is missing.
// Team-only answers (licence numbers) are shown here, marked private.
function Answered({ slug, answers }: { slug: string; answers: unknown }) {
  const qs = questionsFor(slug);
  if (!slug || qs.length === 0) return null;
  const a = readAnswers(slug, answers);
  const c = completeness(slug, answers);
  return (
    <span className="mt-0.5 block">
      {qs.filter((q) => a[q.key] !== undefined).map((q) => (
        <span key={q.key} className="mr-2 inline-block">{q.publicLabel ?? q.label}: <span className="text-gray-800">{answerText(q, a[q.key])}</span>{q.admin ? ' (private)' : ''}</span>
      ))}
      <span className={`inline-block rounded px-1.5 text-[10px] font-semibold ${c.answered === c.total ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'}`}>
        {c.answered === c.total ? 'Details complete' : `Missing: ${c.missing.join(', ')}`}
      </span>
    </span>
  );
}
