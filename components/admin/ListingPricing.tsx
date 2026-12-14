'use client';

import { useCallback, useEffect, useState } from 'react';
import CategoryPricingFields, { draftFrom, pricingPayload, type PricingDraft } from '@/components/vendorCategories/CategoryPricingFields';
import { priceLine } from '@/lib/vendorCategories/pricing';
import CategoryQuestionsFields, { answersDraft, answersPayload, type AnswersDraft } from '@/components/vendorCategories/CategoryQuestionsFields';
import { completeness } from '@/lib/vendorCategories/questions';
import type { PriceType, VendorPriceUnit } from '@/generated/prisma/enums';

// The team's per-category Pricing editor on the Vendors form (vendor registration plan, PR 4): every category the listing offers,
// each with its own price and packages, saved one category at a time. The main category's price also becomes the listing's
// "Starting from" figure. Packages of the main category can still be edited in the form's Packages section below.

type Row = {
  id: string; isPrimary: boolean; category: { slug: string; name: string };
  priceType: PriceType | null; priceUnit: VendorPriceUnit | null; priceFrom: number | null; priceTo: number | null;
  included: string[]; notIncluded: string[]; extraCharges: string[]; customQuotes: boolean; answers: unknown;
  packages: { id: string; name: string; description: string; price: number; unit: VendorPriceUnit | null; features: string[]; notIncluded: string[]; extraCharges: string[]; conditions: string; isPerPlate: boolean }[];
};

export default function ListingPricing({ vendorId }: { vendorId: string }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [draft, setDraft] = useState<PricingDraft | null>(null);
  const [answers, setAnswers] = useState<AnswersDraft>({});
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(() => {
    let live = true;
    fetch(`/api/vendors/${vendorId}/pricing`, { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => { if (live && d.success) setRows(d.data); })
      .catch(() => {});
    return () => { live = false; };
  }, [vendorId]);
  useEffect(() => load(), [load]);

  if (!rows) return null;

  async function save(row: Row) {
    if (!draft) return;
    setBusy(true);
    setNote(null);
    try {
      const res = await fetch(`/api/vendors/${vendorId}/pricing`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ vendorCategoryId: row.id, ...pricingPayload(draft), answers: answersPayload(row.category.slug, answers) }) });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body.success) return setNote({ ok: false, text: body.error ?? 'Could not save. Please try again.' });
      setRows(body.data);
      setOpen(null);
      setNote({ ok: true, text: `${row.category.name} saved.` });
    } catch {
      setNote({ ok: false, text: 'Could not reach the server. Please try again.' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <fieldset className="sm:col-span-2 rounded-xl border border-gray-200 p-3">
      <legend className="px-1 text-sm font-medium text-gray-700">Prices by category</legend>
      <ul className="divide-y divide-gray-100">
        {rows.map((r) => (
          <li key={r.id} className="py-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm text-gray-800">
                <span className="font-semibold">{r.category.name}</span>{r.isPrimary && <span className="text-xs text-gray-500"> (main)</span>}
                <span className="ml-2 text-xs text-gray-600">{priceLine(r) ?? 'No price yet'}{r.packages.length ? ` · ${r.packages.length} package${r.packages.length === 1 ? '' : 's'}` : ''}</span>
                {(() => {
                  const c = completeness(r.category.slug, r.answers);
                  return c.total ? <span className={`ml-2 text-xs ${c.answered === c.total ? 'text-emerald-700' : 'text-amber-700'}`}>{c.answered}/{c.total} details</span> : null;
                })()}
              </p>
              {open !== r.id && (
                <button type="button" onClick={() => { setOpen(r.id); setDraft(draftFrom(r)); setAnswers(answersDraft(r.answers)); setNote(null); }} className="min-h-8 rounded-full px-3 text-xs font-semibold text-indigo-700 hover:bg-indigo-50">
                  Edit prices and details
                </button>
              )}
            </div>
            {open === r.id && draft && (
              <div className="mt-2 rounded-xl border border-gray-200 bg-white p-3">
                <CategoryPricingFields slug={r.category.slug} name={r.category.name} idPrefix={`admin-price-${r.id}`} value={draft} onChange={setDraft} />
                <div className="mt-4 border-t border-gray-100 pt-3">
                  <CategoryQuestionsFields slug={r.category.slug} idPrefix={`admin-q-${r.id}`} value={answers} onChange={setAnswers} />
                </div>
                <div className="mt-3 flex gap-2">
                  <button type="button" disabled={busy} onClick={() => save(r)} className="min-h-8 rounded-full bg-gray-900 px-3 text-xs font-semibold text-white disabled:opacity-40">{busy ? 'Saving…' : 'Save'}</button>
                  <button type="button" onClick={() => setOpen(null)} className="min-h-8 rounded-full px-2 text-xs text-gray-600">Cancel</button>
                </div>
              </div>
            )}
          </li>
        ))}
      </ul>
      {note && <p role={note.ok ? 'status' : 'alert'} className={`mt-1 text-xs ${note.ok ? 'text-emerald-700' : 'text-red-600'}`}>{note.text}</p>}
    </fieldset>
  );
}
