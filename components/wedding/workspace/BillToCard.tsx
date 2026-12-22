'use client';

import { useState } from 'react';
import type { WorkspaceFinance } from './types';

// "Invoices billed to" (16 Dec 2026). The couple may ask for the invoice in another name (a parent, a company) after the quotation is
// final. Saving sets who every invoice made from now on is billed to, and — ticked — corrects invoices already made. An issued tax
// invoice (GST under a GST number) is never corrected: it needs a credit note and a new invoice. Every change is kept as a record.

const field = 'min-h-10 w-full rounded-lg border border-gray-300 px-2.5 text-sm';
const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });

export default function BillToCard({ weddingId, finance, onSaved }: { weddingId: string; finance: WorkspaceFinance; onSaved?: () => Promise<unknown> | void }) {
  const current = finance.billTo.current;
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: '', phone: '', email: '', address: '', gstin: '', reason: '' });
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const live = finance.invoices.filter((i) => !i.voidedAt);

  const start = () => {
    setForm({ name: current?.name ?? '', phone: current?.phone ?? '', email: current?.email ?? '', address: current?.address ?? '', gstin: current?.gstin ?? '', reason: '' });
    // every invoice that can be corrected is ticked: usually the couple wants all of them in the new name
    setTicked(new Set(live.filter((i) => i.billToCorrectable).map((i) => i.id)));
    setError(null);
    setSaved(null);
    setOpen(true);
  };

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/weddings/${weddingId}/bill-to`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...form, invoiceIds: [...ticked] }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok || !body?.success) throw new Error(body?.error || 'Could not save. Please try again.');
      const corrected: string[] = body.data?.corrected ?? [];
      setSaved(corrected.length ? `Saved. Corrected on ${corrected.join(', ')} and every invoice from now on.` : 'Saved. Every invoice from now on is billed to this name.');
      setOpen(false);
      await onSaved?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm({ ...form, [k]: e.target.value });
  const needsReason = ticked.size > 0;

  return (
    <div className="mb-4 rounded-xl border border-gray-200 p-3" aria-label="Invoices billed to">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="text-xs font-semibold text-gray-900">Invoices billed to</div>
          {current ? (
            <div className="mt-0.5 text-sm text-gray-800">
              <b>{current.name}</b>
              {current.phone && <span className="text-gray-500"> · {current.phone}</span>}
              {current.gstin && <span className="text-gray-500"> · GSTIN {current.gstin}</span>}
              {current.address && <p className="whitespace-pre-line text-xs text-gray-500">{current.address}</p>}
              {current.email && <p className="text-xs text-gray-500">{current.email}</p>}
            </div>
          ) : (
            <p className="mt-0.5 text-xs text-gray-500">The customer’s name from the enquiry (no invoice yet).</p>
          )}
        </div>
        {!open && (
          <button type="button" onClick={start} className="min-h-10 rounded-lg border border-gray-300 px-3 text-xs font-semibold text-gray-800 hover:bg-gray-50">
            Change billing name
          </button>
        )}
      </div>
      {saved && <p role="status" className="mt-2 rounded-lg bg-emerald-50 p-2 text-xs text-emerald-800">{saved}</p>}

      {open && (
        <form onSubmit={(e) => { e.preventDefault(); void save(); }} className="mt-3 grid gap-2 sm:grid-cols-2">
          <label className="grid gap-1 text-xs text-gray-600 sm:col-span-2">Name on the invoice (person or company)
            <input aria-label="Name on the invoice" value={form.name} maxLength={120} onChange={set('name')} className={field} required />
          </label>
          <label className="grid gap-1 text-xs text-gray-600">Phone (optional)
            <input aria-label="Phone" inputMode="tel" value={form.phone} onChange={set('phone')} className={field} />
          </label>
          <label className="grid gap-1 text-xs text-gray-600">Email (optional)
            <input aria-label="Email" type="email" value={form.email} onChange={set('email')} className={field} />
          </label>
          <label className="grid gap-1 text-xs text-gray-600 sm:col-span-2">Address (optional, printed as typed)
            <textarea aria-label="Address" rows={2} value={form.address} maxLength={400} onChange={set('address')} className="w-full rounded-lg border border-gray-300 px-2.5 py-2 text-sm" />
          </label>
          <label className="grid gap-1 text-xs text-gray-600 sm:col-span-2">Their GST number (optional — only if they want to claim GST)
            <input aria-label="Their GST number" value={form.gstin} maxLength={20} onChange={set('gstin')} className={`${field} uppercase`} />
          </label>

          {live.length > 0 && (
            <fieldset className="grid gap-1 rounded-lg bg-gray-50 p-2 sm:col-span-2">
              <legend className="px-1 text-xs font-medium text-gray-700">Also correct invoices already made</legend>
              {live.map((i) => (
                <label key={i.id} className={`flex min-h-10 items-center gap-2 text-xs ${i.billToCorrectable ? 'text-gray-800' : 'text-gray-400'}`}>
                  <input
                    type="checkbox"
                    disabled={!i.billToCorrectable}
                    checked={ticked.has(i.id)}
                    onChange={(e) => {
                      const next = new Set(ticked);
                      if (e.target.checked) next.add(i.id); else next.delete(i.id);
                      setTicked(next);
                    }}
                    className="h-4 w-4"
                  />
                  <span>
                    <b>{i.invoiceNumber}</b> · now billed to {i.billTo.name}
                    {!i.billToCorrectable && ' — an issued tax invoice (GST): it cannot be renamed. Issue a credit note and a new invoice instead.'}
                  </span>
                </label>
              ))}
            </fieldset>
          )}

          <label className="grid gap-1 text-xs text-gray-600 sm:col-span-2">
            {needsReason ? 'Why the change (kept on record)' : 'Why the change (optional, kept on record)'}
            <input aria-label="Reason for the change" value={form.reason} maxLength={300} onChange={set('reason')} placeholder="e.g. Customer asked for the invoice in their company’s name" className={field} required={needsReason} />
          </label>
          {error && <p role="alert" className="text-xs text-red-600 sm:col-span-2">{error}</p>}
          <div className="flex gap-2 sm:col-span-2">
            <button type="submit" disabled={saving} className="min-h-10 rounded-lg bg-gray-900 px-4 text-sm font-semibold text-white disabled:opacity-40">{saving ? 'Saving…' : 'Save billing details'}</button>
            <button type="button" onClick={() => setOpen(false)} className="min-h-10 px-2 text-sm text-gray-600">Cancel</button>
          </div>
        </form>
      )}

      {finance.billTo.history.length > 0 && (
        <details className="mt-2 text-xs text-gray-600">
          <summary className="cursor-pointer font-medium">Change history ({finance.billTo.history.length})</summary>
          <ul className="mt-1.5 grid gap-1">
            {finance.billTo.history.map((h) => (
              <li key={h.id}>
                {when(h.createdAt)} · {h.invoiceNumber ? <>corrected <b>{h.invoiceNumber}</b></> : 'new invoices'} → <b>{h.name}</b>
                {h.createdByName && <> · by {h.createdByName}</>}
                {h.reason && <> · {h.reason}</>}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
