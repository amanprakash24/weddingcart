'use client';

import { useCallback, useEffect, useState } from 'react';
import { MAX_ADDITIONAL, MAX_CATEGORIES } from '@/lib/vendorCategories/limits';

// The categories a listing is also found under (vendor registration plan, PR 3), on the admin's Vendors form. The main category
// is the form's own "Vendor Type / Category" field. Going past the limit needs a reason, which is kept with each category added
// past it and shown here. Saved on its own, separately from the rest of the form.

type Cat = { id: string; name: string };
type Row = { categoryId: string; isPrimary: boolean; addedReason: string | null; addedByName: string | null; category: { name: string } };

export default function ListingCategories({ vendorId, categories }: { vendorId: string; categories: Cat[] }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [extra, setExtra] = useState<string[]>([]);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  const apply = useCallback((data: Row[]) => {
    setRows(data);
    setExtra(data.filter((r) => !r.isPrimary).map((r) => r.categoryId));
  }, []);

  useEffect(() => {
    let live = true;
    fetch(`/api/vendors/${vendorId}/categories`, { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => { if (live && d.success) apply(d.data); })
      .catch(() => {});
    return () => { live = false; };
  }, [vendorId, apply]);

  if (!rows) return null;
  const primary = rows.find((r) => r.isPrimary);
  const over = 1 + extra.length > MAX_CATEGORIES;
  const changed = extra.join() !== rows.filter((r) => !r.isPrimary).map((r) => r.categoryId).join();

  async function save() {
    setBusy(true);
    setNote(null);
    try {
      const res = await fetch(`/api/vendors/${vendorId}/categories`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ additional: extra, reason: over ? reason : null }) });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body.success) return setNote({ ok: false, text: body.error ?? 'Could not save. Please try again.' });
      apply(body.data);
      setReason('');
      setNote({ ok: true, text: 'Categories saved.' });
    } catch {
      setNote({ ok: false, text: 'Could not reach the server. Please try again.' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <fieldset className="sm:col-span-2 rounded-xl border border-gray-200 p-3">
      <legend className="px-1 text-sm font-medium text-gray-700">Also listed under</legend>
      <p className="mb-2 text-xs text-gray-500">
        Shown on each category&apos;s page as well as {primary?.category.name ?? 'the main category'}. {MAX_CATEGORIES} in total is the usual limit; going past it needs a reason.
      </p>
      <div className="flex flex-wrap gap-1.5">
        {categories.filter((c) => c.id !== primary?.categoryId).map((c) => {
          const on = extra.includes(c.id);
          return (
            <label key={c.id} className={`inline-flex min-h-8 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-xs ${on ? 'border-indigo-300 bg-indigo-50 text-indigo-800' : 'border-gray-200 bg-white text-gray-600'}`}>
              <input type="checkbox" className="h-3 w-3" checked={on} onChange={() => setExtra((x) => (on ? x.filter((v) => v !== c.id) : [...x, c.id]))} />
              {c.name}
            </label>
          );
        })}
      </div>
      {rows.filter((r) => r.addedReason).map((r) => (
        <p key={r.categoryId} className="mt-1 text-[11px] text-gray-500">{r.category.name}: added past the limit by {r.addedByName ?? 'the team'}: {r.addedReason}</p>
      ))}
      {over && (
        <div className="mt-2">
          <label htmlFor="listing-cat-reason" className="block text-xs font-semibold text-amber-800">
            {1 + extra.length} categories, past the limit of {MAX_CATEGORIES} ({MAX_ADDITIONAL} besides the main one). Why? (needed)
          </label>
          <textarea id="listing-cat-reason" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} className="mt-1 w-full rounded-lg border border-gray-300 px-2 py-1 text-xs" />
        </div>
      )}
      <div className="mt-2 flex items-center gap-2">
        <button type="button" disabled={busy || !changed} onClick={save} className="min-h-8 rounded-full bg-gray-900 px-3 text-xs font-semibold text-white disabled:opacity-40">
          {busy ? 'Saving…' : 'Save categories'}
        </button>
        {note && <span role={note.ok ? 'status' : 'alert'} className={`text-xs ${note.ok ? 'text-emerald-700' : 'text-red-600'}`}>{note.text}</span>}
      </div>
    </fieldset>
  );
}
