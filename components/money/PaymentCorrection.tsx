'use client';

import { useEffect, useState } from 'react';

const inr = (n: number) => `₹${n.toLocaleString('en-IN')}`;
const istDay = (iso: string) => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }); // YYYY-MM-DD
const todayIst = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const field = 'mt-1 min-h-10 w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm';

// Correcting a payment is the founder's alone (the server refuses everyone else); only the founder is shown the buttons.
export function useIsFounder(): boolean {
  const [isFounder, setIsFounder] = useState(false);
  useEffect(() => {
    let live = true;
    fetch('/api/admin/me')
      .then((r) => r.json())
      .then((d) => { if (live) setIsFounder(d.role === 'super_admin'); })
      .catch(() => {});
    return () => { live = false; };
  }, []);
  return isFounder;
}

export type CorrectionKind = 'edit' | 'reverse';
export interface CorrectionPayment { id: string; amount: number; reference: string | null; paidAt: string }
export interface ReverseOutcome { total: number; confirmationShortfall: number | null }

export function CorrectionButtons({ onOpen }: { onOpen: (kind: CorrectionKind) => void }) {
  return (
    <span className="inline-flex gap-1">
      <button type="button" onClick={() => onOpen('edit')} className="min-h-8 rounded-md px-2 text-xs font-medium text-gray-700 hover:bg-gray-100">Edit</button>
      <button type="button" onClick={() => onOpen('reverse')} className="min-h-8 rounded-md px-2 text-xs font-medium text-red-600 hover:bg-red-50">Delete</button>
    </span>
  );
}

async function send(url: string, method: 'POST' | 'PATCH', body: unknown) {
  const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.success) throw new Error(json.error ?? 'Could not save the change');
  return json.data;
}

// The form for one payment: correct its UTR / reference and date, or reverse it (recorded by mistake — never deleted).
// `baseUrl` is the payment's own route (…/payments/[paymentId]); `together` names the other part of a split receipt.
export function CorrectionForm({ kind, payment, baseUrl, together, onCancel, onDone }: {
  kind: CorrectionKind;
  payment: CorrectionPayment;
  baseUrl: string;
  together?: string | null;
  onCancel: () => void;
  onDone: (message: string) => Promise<void> | void;
}) {
  const [reference, setReference] = useState(payment.reference ?? '');
  const [paidOn, setPaidOn] = useState(istDay(payment.paidAt));
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const reversing = kind === 'reverse';
  const unchanged = (reference.trim() || null) === (payment.reference ?? null) && paidOn === istDay(payment.paidAt);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      if (reversing) {
        const o = (await send(`${baseUrl}/reverse`, 'POST', { reason })) as ReverseOutcome;
        await onDone(`${inr(o.total)} deleted — it no longer counts as received.${o.confirmationShortfall ? ` The booking stays confirmed, but ${inr(o.confirmationShortfall)} of the confirmation amount is now missing.` : ''}`);
      } else {
        const r = (await send(baseUrl, 'PATCH', { reference: reference.trim() || null, paidAt: paidOn, reason: reason.trim() || null })) as { changed: string[] };
        await onDone(r.changed.length ? `Payment corrected: ${r.changed.join('; ')}.` : 'Nothing was changed.');
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save the change');
      setBusy(false);
    }
  };

  return (
    <div role="group" aria-label={reversing ? 'Delete this payment' : 'Edit this payment'} className={`rounded-lg border p-3 text-left text-xs text-gray-700 ${reversing ? 'border-red-100 bg-red-50' : 'border-gray-200 bg-gray-50'}`}>
      <p className={`font-semibold ${reversing ? 'text-red-800' : 'text-gray-900'}`}>
        {reversing ? `Delete ${inr(payment.amount)}?` : `Edit the ${inr(payment.amount)} payment`}
        <span className="ml-1 font-normal text-gray-500">— paid {new Date(payment.paidAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })}{payment.reference ? `, ref ${payment.reference}` : ''}</span>
      </p>
      {reversing ? (
        <p className="mt-1 max-w-prose">
          Use this only for a payment recorded by mistake. It stops counting as received everywhere, but stays listed, struck through with your reason, so the books show what happened.
          {together ? ` It was recorded together with ${together}, which is deleted too.` : ''} A booking that is already confirmed stays confirmed.
        </p>
      ) : (
        <p className="mt-1 max-w-prose">
          Correct the UTR / reference or the date it was paid. The amount cannot be changed here — delete the payment and record it again.
          {together ? ` It was recorded together with ${together}, which changes too.` : ''}
        </p>
      )}
      <div className="mt-2 grid gap-2 sm:grid-cols-3">
        {!reversing && (
          <>
            <label className="block font-medium text-gray-800">UTR / reference<input value={reference} onChange={(e) => setReference(e.target.value)} maxLength={120} className={field} /></label>
            <label className="block font-medium text-gray-800">Date paid<input type="date" value={paidOn} max={todayIst()} onChange={(e) => setPaidOn(e.target.value)} className={field} /></label>
          </>
        )}
        <label className={`block font-medium text-gray-800 ${reversing ? 'sm:col-span-3' : ''}`}>
          {reversing ? 'Why is it being deleted?' : 'Why (optional)'}
          <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder={reversing ? 'e.g. Test entry — no money received' : 'e.g. UTR typed wrong'} className={field} />
        </label>
      </div>
      {error && <p role="alert" className="mt-1 text-red-700">{error}</p>}
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" disabled={busy || (reversing ? reason.trim().length < 3 : unchanged || !paidOn)} onClick={submit} className={`min-h-10 rounded-lg px-3 py-2 text-sm font-semibold text-white disabled:opacity-40 ${reversing ? 'bg-red-600' : 'bg-gray-900'}`}>
          {busy ? 'Saving…' : reversing ? 'Delete payment' : 'Save changes'}
        </button>
        <button type="button" disabled={busy} onClick={onCancel} className="min-h-10 rounded-lg px-3 py-2 text-sm text-gray-600 hover:bg-white">Cancel</button>
      </div>
    </div>
  );
}
