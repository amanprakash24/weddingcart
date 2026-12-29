'use client';

import { useCallback, useEffect, useState } from 'react';
import type { StaffQuoteView } from '@/services/vendorQuotation.service';

// The vendor quotation for one vendor (PR B, 2 Dec 2026): their lines from the couple's quotation, our rate per line (empty = ask
// the vendor's), a note and a vendor advance (25% of the agreed total suggested), the private link, and — for a rate the vendor
// gave — approve or counter. The couple's price is shown to staff for reference only; it is never sent to the vendor.
const inr = (n: number | null) => (n == null ? '—' : `₹${n.toLocaleString('en-IN')}`);
const day = (iso: string | null) => (iso ? new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : null);
const input = 'w-full rounded-lg border border-gray-200 px-2.5 py-1.5 text-sm outline-none focus:border-amber-400';
const TONE: Record<string, string> = { WAITING: 'bg-gray-100 text-gray-700', VENDOR_PROPOSED: 'bg-sky-100 text-sky-900', AGREED: 'bg-emerald-100 text-emerald-900', DECLINED: 'bg-red-100 text-red-800' };

async function call(url: string, method: string, body?: unknown) {
  const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const payload = await res.json().catch(() => ({}));
  if (!res.ok || !payload.success) throw new Error(payload.issues?.[0]?.message ?? payload.error ?? 'Something went wrong');
  return payload as { data: StaffQuoteView; url?: string };
}

export default function VendorQuotationEditor({ enquiryId, readOnly, onChanged }: { enquiryId: string; readOnly: boolean; onChanged: () => void }) {
  const base = `/api/crm/vendor-enquiries/${enquiryId}/quotation`;
  const [view, setView] = useState<StaffQuoteView | null>(null);
  const [rates, setRates] = useState<Record<string, string>>({});
  const [note, setNote] = useState('');
  const [advance, setAdvance] = useState('');
  const [counter, setCounter] = useState<Record<string, string>>({});
  const [link, setLink] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const show = useCallback((v: StaffQuoteView) => {
    setView(v);
    setRates(Object.fromEntries(v.lines.map((l) => [l.id, l.status === 'WAITING' && l.ourRate != null ? String(l.ourRate) : ''])));
    setNote(v.note ?? '');
    setAdvance(v.advance != null ? String(v.advance) : '');
  }, []);

  useEffect(() => {
    const t = setTimeout(() => call(base, 'GET').then((p) => show(p.data)).catch((e: Error) => setError(e.message)), 0);
    return () => clearTimeout(t);
  }, [base, show]);

  const run = async (fn: () => Promise<{ data: StaffQuoteView; url?: string }>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const p = await fn();
      show(p.data);
      if (p.url) setLink(p.url);
      onChanged();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (!view) return <div className="mt-2 rounded-xl bg-gray-50 p-3 text-sm text-gray-500">{error ?? 'Loading vendor quotation…'}</div>;

  const editable = view.lines.filter((l) => l.status === 'WAITING');
  const save = () =>
    run(() => call(base, 'PATCH', { rates: editable.map((l) => ({ lineId: l.id, ourRate: rates[l.id] || null })), note, advance: advance || null }));

  return (
    <div className="mt-2 grid gap-3 rounded-xl bg-gray-50 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">Vendor quotation</p>
        <p className="text-xs text-gray-500">
          {view.sentAt ? `Link made ${new Date(view.sentAt).toLocaleDateString('en-IN')}${view.viewedAt ? ' · opened by the vendor' : ' · not opened yet'}` : 'Not sent yet'}
        </p>
      </div>

      {view.lines.length > 0 && view.differences.length > 0 && (
        <div role="alert" className="grid gap-1 rounded-lg border border-amber-300 bg-amber-50 p-2.5 text-sm text-amber-900">
          <p className="font-semibold">
            Not the same as the customer’s quotation {view.quotationNumber}
            {view.quotationIsDraft ? ' (still a draft — the vendor’s lines update by themselves when you send it)' : ''}
          </p>
          <ul className="list-disc pl-5 text-xs">
            {view.differences.map((d, i) => (
              <li key={i}>{[d.description, d.functionLabel].filter(Boolean).join(' · ')}: <b>{d.text}</b></li>
            ))}
          </ul>
          <p className="text-xs">Lines that did not change keep their rates and answers. The vendor is asked again only for the changed ones.</p>
          {view.canPrepare && !readOnly && (
            <button type="button" disabled={busy} onClick={() => run(() => call(`${base}/prepare`, 'POST'))} className="mt-1 w-fit rounded-lg bg-amber-500 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50">
              Update to the latest quotation
            </button>
          )}
        </div>
      )}

      {view.lines.length === 0 ? (
        <p className="text-sm text-gray-600">{view.onWedding ? 'No lines yet. Prepare them from this vendor’s services on the event — the customer’s price is never sent.' : 'No lines yet. Prepare them from this customer’s quotation — only this vendor’s lines are copied, never the customer’s price.'}</p>
      ) : (
        <ul className="grid gap-2">
          {view.lines.map((l) => (
            <li key={l.id} className="rounded-lg border border-gray-200 bg-white p-2.5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-gray-900">{l.description}</p>
                  <p className="text-xs text-gray-500">{[l.functionLabel, l.category, day(l.eventDate), l.quantity > 1 ? `× ${l.quantity}` : null].filter(Boolean).join(' · ')}</p>
                  {l.couplePrice != null && <p className="text-[11px] text-gray-400">Customer price {inr(l.couplePrice)}{l.quantity > 1 ? ' each' : ''} — not shown to the vendor</p>}
                </div>
                <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${TONE[l.status]}`}>{l.statusLabel}</span>
              </div>
              <div className="mt-2 flex flex-wrap items-end gap-2 text-sm">
                {l.status === 'WAITING' && !readOnly ? (
                  <label className="grid gap-1 text-xs text-gray-500">Our rate ₹{l.quantity > 1 ? ' (each)' : ''} — empty asks theirs
                    <input aria-label={`Our rate for ${l.description}`} inputMode="numeric" className={`${input} w-40`} value={rates[l.id] ?? ''} onChange={(e) => setRates({ ...rates, [l.id]: e.target.value })} />
                  </label>
                ) : (
                  <span className="text-xs text-gray-600">Our rate {inr(l.ourRate)}</span>
                )}
                {l.vendorRate != null && <span className="text-xs text-gray-600">Their rate {inr(l.vendorRate)}</span>}
                {l.agreedRate != null && <span className="text-xs font-semibold text-emerald-800">Agreed {inr(l.agreedRate)}{l.quantity > 1 ? ` × ${l.quantity} = ${inr(l.agreedRate * l.quantity)}` : ''}</span>}
              </div>
              {l.vendorNote && <p className="mt-1 text-xs text-gray-600">“{l.vendorNote}”</p>}
              {l.status === 'VENDOR_PROPOSED' && !readOnly && (
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <button type="button" disabled={busy} onClick={() => run(() => call(`${base}/lines/${l.id}`, 'POST', { approve: true }))} className="rounded-lg bg-emerald-600 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50">
                    Approve {inr(l.vendorRate)}
                  </button>
                  <input aria-label={`Counter rate for ${l.description}`} inputMode="numeric" placeholder="Counter ₹" className={`${input} w-32`} value={counter[l.id] ?? ''} onChange={(e) => setCounter({ ...counter, [l.id]: e.target.value })} />
                  <button type="button" disabled={busy || !counter[l.id]} onClick={() => run(() => call(`${base}/lines/${l.id}`, 'POST', { counter: counter[l.id] }))} className="rounded-lg border border-gray-300 px-3 py-1.5 text-sm font-medium text-gray-700 disabled:opacity-50">
                    Send counter
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {view.lines.length > 0 && (
        <div className="grid gap-1 text-sm tabular-nums">
          <p className="flex justify-between"><span className="text-gray-500">Agreed with the vendor</span><b>{inr(view.totals.agreed)}</b></p>
          {view.totals.open > 0 && <p className="flex justify-between text-gray-500"><span>Lines still open</span><span>{view.totals.open}</span></p>}
        </div>
      )}

      {!readOnly && view.lines.length > 0 && (
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="grid gap-1 text-xs text-gray-500">Advance we pay the vendor ₹
            <input aria-label="Vendor advance" inputMode="numeric" className={input} value={advance} onChange={(e) => setAdvance(e.target.value)} placeholder={view.suggestedAdvance > 0 ? String(view.suggestedAdvance) : ''} />
            {view.suggestedAdvance > 0 && <span className="text-[11px] text-gray-400">Suggested 25% of the agreed total: {inr(view.suggestedAdvance)}</span>}
          </label>
          <label className="grid gap-1 text-xs text-gray-500">Message to the vendor (optional)
            <textarea aria-label="Message to the vendor" rows={2} maxLength={500} className={input} value={note} onChange={(e) => setNote(e.target.value)} />
          </label>
        </div>
      )}

      {link && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-2.5 text-sm">
          <p className="text-xs text-emerald-800">Send this link to the vendor (shown only now). Links sent earlier keep working too:</p>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <input readOnly aria-label="Vendor quotation link" value={link} className={`${input} min-w-0 flex-1 bg-white`} onFocus={(e) => e.currentTarget.select()} />
            <button type="button" onClick={() => navigator.clipboard?.writeText(link)} className="rounded-lg bg-emerald-600 px-3 py-1.5 text-sm font-medium text-white">Copy</button>
          </div>
        </div>
      )}

      {error && <p role="alert" className="text-xs text-red-600">{error}</p>}

      {!readOnly && (
        <div className="flex flex-wrap gap-2">
          {view.canPrepare && (view.lines.length === 0 || (view.onWedding && view.quotationChanged)) && (
            <button type="button" disabled={busy} onClick={() => run(() => call(`${base}/prepare`, 'POST'))} className="rounded-lg bg-amber-500 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50">
              {!view.onWedding ? 'Prepare from the quotation' : view.lines.length === 0 ? 'Prepare from this vendor’s services' : 'Services changed — prepare again'}
            </button>
          )}
          {view.lines.length > 0 && (
            <>
              <button type="button" disabled={busy} onClick={save} className="rounded-lg bg-gray-900 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50">{busy ? 'Saving…' : 'Save'}</button>
              <button type="button" disabled={busy} onClick={() => run(async () => { await call(base, 'PATCH', { rates: editable.map((l) => ({ lineId: l.id, ourRate: rates[l.id] || null })), note, advance: advance || null }); return call(`${base}/send`, 'POST'); })} className="rounded-lg border border-gray-900 px-3 py-1.5 text-sm font-medium text-gray-900 disabled:opacity-50">
                {view.sentAt ? 'Save & make a new link' : 'Save & make the link'}
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
