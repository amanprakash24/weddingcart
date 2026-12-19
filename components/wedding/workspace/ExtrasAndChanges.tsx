'use client';

import { useCallback, useEffect, useState } from 'react';
import { CHANGE_TYPES, PARTY_LABELS, RECORDED_CHANNELS, type Party } from '@/lib/changeRequest/rules';
import type { ChangeRequestView } from '@/services/changeRequest.service';

// Money → Extras & changes (PR #288, 6 Dec 2026). Replaces "+ Create Invoice": an extra or change after booking is asked, priced, confirmed
// by the parties it needs (Shaadi Shopping on its weddings, the venue only when it touches the venue, the client always — last), and
// only then billed as its own additional invoice. The agreement, its advance / balance and their payments are never touched.

const inr = (n: number | null | undefined) => `₹${(n ?? 0).toLocaleString('en-IN')}`;
const STATUS: Record<ChangeRequestView['status'], { label: string; cls: string }> = {
  REQUESTED: { label: 'Needs a price', cls: 'bg-amber-100 text-amber-800' },
  AWAITING_APPROVALS: { label: 'Waiting for approvals', cls: 'bg-blue-100 text-blue-800' },
  INVOICED: { label: 'Approved · invoiced', cls: 'bg-emerald-100 text-emerald-800' },
  REJECTED: { label: 'Not approved', cls: 'bg-gray-200 text-gray-700' },
  WITHDRAWN: { label: 'Withdrawn', cls: 'bg-gray-200 text-gray-700' },
};
const input = 'min-h-10 w-full min-w-0 rounded-lg border border-gray-300 px-2.5 text-sm';

interface Data {
  requests: ChangeRequestView[];
  agreementLines: string[];
  hasAgreement: boolean;
  managedByShaadiShopping: boolean;
}

async function call<T>(url: string, method: string, body?: unknown): Promise<T> {
  const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.success) throw new Error(json?.error || 'Could not save. Please try again.');
  return json.data as T;
}

// How a decision was given and who recorded it, as kept with it: the couple's own in My Wedding, or recorded by a named staff member.
function decidedHow(p: ChangeRequestView['parties'][number]): string {
  const when = p.at ? ` ${new Date(p.at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}` : '';
  if (p.recordedByRole === 'COUPLE') return ` · by the couple in My Wedding${when}`;
  const by = `${p.recordedByName ?? 'staff'}${p.recordedByRole ? ` (${p.recordedByRole.toLowerCase().replace('+', ', ')})` : ''}`;
  if (p.channel === 'IN_APP') return ` · by ${by}${when}`;
  const how = RECORDED_CHANNELS.find((c) => c.id === p.channel)?.label.toLowerCase() ?? p.channel?.toLowerCase();
  return ` · ${how}${p.givenBy ? `, ${p.givenBy}` : ''} — recorded by ${by}${when}`;
}

export default function ExtrasAndChanges({ weddingId, functions, onInvoiced }: { weddingId: string; functions: { id: string; label: string }[]; onInvoiced?: () => unknown }) {
  const base = `/api/weddings/${weddingId}/change-requests`;
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [adding, setAdding] = useState(false);
  const load = useCallback(async () => {
    try {
      setData(await call<Data>(base, 'GET'));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load');
    }
  }, [base]);
  useEffect(() => {
    const t = setTimeout(load, 0);
    return () => clearTimeout(t);
  }, [load]);

  const after = async (r: ChangeRequestView) => {
    await load();
    if (r.status === 'INVOICED') await onInvoiced?.();
  };

  return (
    <section className="bg-white rounded-2xl border border-gray-100 p-5" aria-labelledby="extras-heading">
      <div className="flex flex-wrap items-start justify-between gap-2 mb-2">
        <div>
          <h2 id="extras-heading" className="text-sm font-semibold text-gray-900">Add items to the bill</h2>
          <p className="text-xs text-gray-500 mt-0.5">Anything added after booking, billed as its own invoice once the customer has agreed.</p>
        </div>
        {data?.hasAgreement && !asking && !adding && (
          <div className="flex flex-wrap gap-2">
            <button onClick={() => setAdding(true)} className="min-h-10 rounded-lg bg-emerald-700 px-3 text-xs font-semibold text-white hover:bg-emerald-800">
              + Add to bill
            </button>
            <button onClick={() => setAsking(true)} className="min-h-10 rounded-lg border border-gray-300 px-3 text-xs font-semibold text-gray-700 hover:bg-gray-50" title="Note a request now and price it later">
              Note a request
            </button>
          </div>
        )}
      </div>
      {error && <p role="alert" className="mb-2 rounded-lg bg-red-50 p-2 text-xs text-red-700">{error}</p>}
      {!data ? (
        <p className="text-xs text-gray-400">Loading…</p>
      ) : !data.hasAgreement ? (
        <p className="text-xs text-gray-500">This event has no accepted quotation yet. Items are added to the bill on top of one.</p>
      ) : (
        <>
          {adding && <AddToBillForm base={base} functions={functions} managedByShaadiShopping={data.managedByShaadiShopping} onDone={async (r) => { setAdding(false); await after(r); }} onCancel={() => setAdding(false)} />}
          {asking && <AskForm base={base} lines={data.agreementLines} functions={functions} onDone={async () => { setAsking(false); await load(); }} onCancel={() => setAsking(false)} />}
          {data.requests.length === 0 && !asking && !adding ? (
            <p className="text-xs text-gray-400">No extras or changes yet.</p>
          ) : (
            <ul className="space-y-2 mt-2">
              {data.requests.map((r) => (
                <RequestCard key={r.id} base={base} r={r} agreementLines={data.agreementLines} onChanged={after} />
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}

function AskForm({ base, lines, functions, onDone, onCancel }: { base: string; lines: string[]; functions: { id: string; label: string }[]; onDone: () => Promise<void>; onCancel: () => void }) {
  const [f, setF] = useState({ type: 'EXTRA_SERVICE', title: '', description: '', agreementLine: '', weddingEventId: '' });
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const needsLine = f.type === 'MORE_GUESTS' || f.type === 'UPGRADE';
  return (
    <form
      className="grid gap-2 rounded-xl border border-gray-200 bg-gray-50 p-3 sm:grid-cols-2"
      onSubmit={async (e) => {
        e.preventDefault();
        setSaving(true);
        setErr(null);
        try {
          await call(base, 'POST', f);
          await onDone();
        } catch (x) {
          setErr(x instanceof Error ? x.message : 'Could not save');
        } finally {
          setSaving(false);
        }
      }}
    >
      <label className="grid min-w-0 gap-1 text-xs text-gray-600">
        Kind
        <select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })} className={input}>
          {CHANGE_TYPES.map((t) => (
            <option key={t.id} value={t.id}>{t.label} — {t.hint}</option>
          ))}
        </select>
      </label>
      <label className="grid min-w-0 gap-1 text-xs text-gray-600">
        Name
        <input required minLength={3} maxLength={140} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} className={input} placeholder="e.g. Sangeet DJ, 50 more guests at reception" />
      </label>
      {needsLine && (
        <label className="grid min-w-0 gap-1 text-xs text-gray-600 sm:col-span-2">
          Agreed service it changes
          <select required value={f.agreementLine} onChange={(e) => setF({ ...f, agreementLine: e.target.value })} className={input}>
            <option value="">Choose…</option>
            {lines.map((l) => (
              <option key={l} value={l}>{l}</option>
            ))}
          </select>
        </label>
      )}
      <label className="grid min-w-0 gap-1 text-xs text-gray-600">
        Function (optional)
        <select value={f.weddingEventId} onChange={(e) => setF({ ...f, weddingEventId: e.target.value })} className={input}>
          <option value="">Not for one function</option>
          {functions.map((x) => (
            <option key={x.id} value={x.id}>{x.label}</option>
          ))}
        </select>
      </label>
      <label className="grid min-w-0 gap-1 text-xs text-gray-600">
        Details (optional)
        <input maxLength={2000} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} className={input} />
      </label>
      {err && <p role="alert" className="text-xs text-red-700 sm:col-span-2">{err}</p>}
      <div className="flex gap-2 sm:col-span-2">
        <button type="submit" disabled={saving} className="min-h-10 rounded-lg bg-gray-900 px-4 text-sm font-semibold text-white disabled:opacity-40">{saving ? 'Saving…' : 'Add request'}</button>
        <button type="button" onClick={onCancel} className="min-h-10 px-3 text-sm text-gray-600">Cancel</button>
      </div>
    </form>
  );
}

function RequestCard({ base, r, agreementLines, onChanged }: { base: string; r: ChangeRequestView; agreementLines: string[]; onChanged: (r: ChangeRequestView) => Promise<void> }) {
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [withdrawing, setWithdrawing] = useState<string | null>(null);
  const run = async (fn: () => Promise<ChangeRequestView>) => {
    setBusy(true);
    setErr(null);
    try {
      await onChanged(await fn());
      return true;
    } catch (x) {
      setErr(x instanceof Error ? x.message : 'Could not save');
      return false;
    } finally {
      setBusy(false);
    }
  };
  const open = r.status === 'REQUESTED' || r.status === 'AWAITING_APPROVALS';
  const typeLabel = CHANGE_TYPES.find((t) => t.id === r.type)?.label ?? r.type;
  return (
    <li className="rounded-xl border border-gray-100 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <span className="text-sm font-medium text-gray-900">{r.number}</span>
          <span className="ml-2 text-sm text-gray-800">{r.title}</span>
          <span className="ml-2 text-[11px] text-gray-500">{typeLabel}{r.agreementLine ? ` · ${r.agreementLine}` : ''}{r.functionLabel ? ` · ${r.functionLabel}` : ''}{r.requestedByClient ? ' · asked by the couple' : ''}</span>
        </div>
        <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${STATUS[r.status].cls}`}>{STATUS[r.status].label}</span>
      </div>
      {r.description && <p className="mt-1 text-xs text-gray-600">{r.description}</p>}
      {r.lines.length > 0 && (
        <ul className="mt-2 space-y-0.5 text-xs text-gray-700">
          {r.lines.map((l, i) => (
            <li key={i} className="flex justify-between gap-2">
              <span>{l.description} — {l.quantity} × {inr(l.rate)}{l.gstPercent ? ` + ${l.gstPercent}% GST` : ''}</span>
              <span className="tabular-nums">{inr(l.amount + l.gstAmount)}</span>
            </li>
          ))}
          <li className="flex justify-between gap-2 border-t border-gray-100 pt-1 font-semibold"><span>Total</span><span className="tabular-nums">{inr(r.total)}</span></li>
        </ul>
      )}
      {r.parties.length > 0 && (
        <ul className="mt-2 flex flex-wrap gap-1.5 text-[11px]">
          {r.parties.map((p) => (
            <li key={p.party} className={`rounded-full px-2 py-0.5 ${p.decision === 'APPROVED' ? 'bg-emerald-50 text-emerald-800' : p.decision === 'REJECTED' ? 'bg-red-50 text-red-800' : 'bg-gray-100 text-gray-600'}`} title={p.note ?? undefined}>
              {PARTY_LABELS[p.party]}: {p.decision === 'APPROVED' ? 'approved' : p.decision === 'REJECTED' ? 'rejected' : r.status === 'AWAITING_APPROVALS' ? 'waiting' : 'not asked'}
              {p.decision && decidedHow(p)}
            </li>
          ))}
        </ul>
      )}
      {r.invoice && (r.invoice.cancelledBy ? (
        <p className="mt-2 text-xs text-gray-600">Its additional invoice {r.invoice.number} was cancelled ({r.invoice.cancelledBy}) — nothing is billed for it now.</p>
      ) : (
        <p className="mt-2 text-xs text-emerald-800">Billed on additional invoice {r.invoice.number} ({inr(r.invoice.total)}) — in the invoices above.</p>
      ))}
      {r.closedReason && !open && <p className="mt-2 text-xs text-gray-600">{r.closedReason}. Nothing is billed.</p>}

      {r.status === 'REQUESTED' && <PriceForm r={r} agreementLines={agreementLines} busy={busy} onSubmit={(body) => run(() => call(`${base}/${r.id}`, 'PATCH', { action: 'price', ...body }))} />}
      {r.status === 'AWAITING_APPROVALS' && r.waitingFor.map((party) => <DecisionForm key={party} party={party} busy={busy} onSubmit={(body) => run(() => call(`${base}/${r.id}/approvals`, 'POST', { party, ...body }))} />)}

      {err && <p role="alert" className="mt-2 rounded-lg bg-red-50 p-2 text-xs text-red-700">{err}</p>}
      {open && (
        withdrawing === null ? (
          <button onClick={() => setWithdrawing('')} className="mt-2 text-xs text-gray-500 hover:underline">Withdraw</button>
        ) : (
          <form className="mt-2 flex flex-wrap items-end gap-2" onSubmit={async (e) => { e.preventDefault(); if (await run(() => call(`${base}/${r.id}`, 'PATCH', { action: 'withdraw', reason: withdrawing }))) setWithdrawing(null); }}>
            <label className="grid min-w-0 gap-1 text-xs text-gray-600">Why is it withdrawn?<input aria-label="Why is it withdrawn" required minLength={3} value={withdrawing} onChange={(e) => setWithdrawing(e.target.value)} className={input} /></label>
            <button type="submit" disabled={busy} className="min-h-10 rounded-lg bg-gray-700 px-3 text-xs font-semibold text-white disabled:opacity-40">Withdraw</button>
            <button type="button" onClick={() => setWithdrawing(null)} className="min-h-10 px-2 text-xs text-gray-500">Keep it</button>
          </form>
        )
      )}
    </li>
  );
}

type LineDraft = { description: string; quantity: string; rate: string; gstPercent: string };

// "Add to bill" (19 Dec 2026): the items and how the customer agreed, in one form. The app records every approval it needs (yours,
// the venue's when it touches the venue, the customer's) and makes the invoice — or, with "Ask the customer", waits for their yes in
// My Event. The older step-by-step way ("Note a request") is still there for a request that has no price yet.
function AddToBillForm({ base, functions, managedByShaadiShopping, onDone, onCancel }: { base: string; functions: { id: string; label: string }[]; managedByShaadiShopping: boolean; onDone: (r: ChangeRequestView) => Promise<void>; onCancel: () => void }) {
  const [lines, setLines] = useState<LineDraft[]>([{ description: '', quantity: '1', rate: '', gstPercent: '' }]);
  const [weddingEventId, setWeddingEventId] = useState('');
  const [agreed, setAgreed] = useState<'yes' | 'ask'>('yes');
  const [client, setClient] = useState({ channel: 'PHONE', givenBy: '' });
  const [affectsVenue, setAffectsVenue] = useState(false);
  const [venue, setVenue] = useState({ channel: 'PHONE', givenBy: '' });
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const set = (i: number, patch: Partial<LineDraft>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const amountOf = (l: LineDraft) => (Number(l.quantity) || 0) * (Number(l.rate) || 0);
  const gstOf = (l: LineDraft) => Math.round((amountOf(l) * (Number(l.gstPercent) || 0)) / 100);
  const subtotal = lines.reduce((s, l) => s + amountOf(l), 0);
  const gst = lines.reduce((s, l) => s + gstOf(l), 0);
  return (
    <form
      className="mt-2 grid gap-3 rounded-xl border border-emerald-200 bg-emerald-50/50 p-3"
      onSubmit={async (e) => {
        e.preventDefault();
        setSaving(true);
        setErr(null);
        try {
          const r = await call<ChangeRequestView>(`${base}/add-to-bill`, 'POST', {
            lines: lines.map((l) => ({ description: l.description, quantity: Number(l.quantity), rate: Number(l.rate), gstPercent: l.gstPercent === '' ? '' : Number(l.gstPercent) })),
            weddingEventId: weddingEventId || null,
            affectsVenue,
            venue: affectsVenue ? venue : null,
            clientAgreed: agreed === 'yes',
            client: agreed === 'yes' ? client : null,
          });
          await onDone(r);
        } catch (e2) {
          setErr(e2 instanceof Error ? e2.message : 'Could not save. Please try again.');
        } finally {
          setSaving(false);
        }
      }}
    >
      <p className="text-sm font-semibold text-gray-900">Add to bill</p>
      <div className="hidden grid-cols-[2fr_0.7fr_1fr_0.8fr_1fr_auto] gap-2 px-0.5 text-[11px] font-medium text-gray-500 sm:grid">
        <span>Item</span><span>Qty</span><span>Rate ₹</span><span>GST %</span><span className="text-right">Amount</span><span />
      </div>
      {lines.map((l, i) => (
        <div key={i} className="grid grid-cols-3 gap-2 sm:grid-cols-[2fr_0.7fr_1fr_0.8fr_1fr_auto] sm:items-center">
          <input aria-label={`Item ${i + 1}`} required value={l.description} onChange={(e) => set(i, { description: e.target.value })} className={`${input} col-span-3 sm:col-span-1`} placeholder="e.g. Extra 50 plates" />
          <input aria-label={`Item ${i + 1} quantity`} required inputMode="numeric" value={l.quantity} onChange={(e) => set(i, { quantity: e.target.value.replace(/\D/g, '') })} className={input} placeholder="Qty" />
          <input aria-label={`Item ${i + 1} rate in rupees`} required inputMode="numeric" value={l.rate} onChange={(e) => set(i, { rate: e.target.value.replace(/\D/g, '') })} className={input} placeholder="Rate ₹" />
          <input aria-label={`Item ${i + 1} GST percent`} inputMode="decimal" value={l.gstPercent} onChange={(e) => set(i, { gstPercent: e.target.value.replace(/[^0-9.]/g, '') })} className={input} placeholder="GST %" />
          <span className="col-span-2 text-sm tabular-nums text-gray-800 sm:col-span-1 sm:text-right">{inr(amountOf(l) + gstOf(l))}</span>
          {lines.length > 1 ? <button type="button" onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))} className="min-h-10 px-2 text-xs text-red-600">Remove</button> : <span className="hidden sm:block" />}
        </div>
      ))}
      <button type="button" onClick={() => setLines((ls) => [...ls, { description: '', quantity: '1', rate: '', gstPercent: '' }])} className="justify-self-start text-xs font-semibold text-emerald-700 hover:underline">+ Another item</button>
      {functions.length > 0 && (
        <label className="grid gap-1 text-xs text-gray-600 sm:max-w-xs">For which function (optional)
          <select value={weddingEventId} onChange={(e) => setWeddingEventId(e.target.value)} className={input}>
            <option value="">Not for one function</option>
            {functions.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
          </select>
        </label>
      )}
      <fieldset className="grid gap-2 text-xs text-gray-700">
        <legend className="mb-1 font-medium text-gray-800">Has the customer agreed to this price?</legend>
        <label className="flex min-h-10 items-center gap-2"><input type="radio" name="add-agreed" checked={agreed === 'yes'} onChange={() => setAgreed('yes')} /> Yes — make the invoice now</label>
        {agreed === 'yes' && (
          <div className="ml-6 grid gap-2 sm:grid-cols-2">
            <select aria-label="How the customer agreed" value={client.channel} onChange={(e) => setClient({ ...client, channel: e.target.value })} className={input}>
              {RECORDED_CHANNELS.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
            </select>
            <input aria-label="Who agreed for the customer" required value={client.givenBy} onChange={(e) => setClient({ ...client, givenBy: e.target.value })} className={input} placeholder="Who agreed, e.g. the customer’s father" />
          </div>
        )}
        <label className="flex min-h-10 items-center gap-2"><input type="radio" name="add-agreed" checked={agreed === 'ask'} onChange={() => setAgreed('ask')} /> Not yet — ask them to approve it in My Event</label>
      </fieldset>
      {managedByShaadiShopping && (
        <label className="flex min-h-10 items-center gap-2 text-xs text-gray-700">
          <input type="checkbox" checked={affectsVenue} onChange={(e) => setAffectsVenue(e.target.checked)} /> It changes the venue’s part (its hall, rooms, food or facilities) — the venue has agreed
        </label>
      )}
      {affectsVenue && (
        <div className="ml-6 grid gap-2 sm:grid-cols-2">
          <select aria-label="How the venue agreed" value={venue.channel} onChange={(e) => setVenue({ ...venue, channel: e.target.value })} className={input}>
            {RECORDED_CHANNELS.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          </select>
          <input aria-label="Who agreed at the venue" required value={venue.givenBy} onChange={(e) => setVenue({ ...venue, givenBy: e.target.value })} className={input} placeholder="Who agreed at the venue" />
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-emerald-200 pt-2">
        <span className="text-sm text-gray-700">Subtotal {inr(subtotal)}{gst > 0 ? ` + GST ${inr(gst)}` : ''} = <b className="text-gray-900">{inr(subtotal + gst)}</b></span>
        <div className="flex gap-2">
          <button type="button" onClick={onCancel} className="min-h-10 px-3 text-sm text-gray-600">Cancel</button>
          <button type="submit" disabled={saving} className="min-h-10 rounded-lg bg-gray-900 px-4 text-sm font-semibold text-white disabled:opacity-40">{saving ? 'Saving…' : agreed === 'yes' ? 'Add and make invoice' : 'Add and ask the customer'}</button>
        </div>
      </div>
      {err && <p role="alert" className="rounded-lg bg-red-50 p-2 text-xs text-red-700">{err}</p>}
    </form>
  );
}

function PriceForm({ r, agreementLines, busy, onSubmit }: { r: ChangeRequestView; agreementLines: string[]; busy: boolean; onSubmit: (body: Record<string, unknown>) => Promise<boolean> }) {
  const [lines, setLines] = useState<LineDraft[]>([{ description: r.title, quantity: '1', rate: '', gstPercent: '' }]);
  const [affectsVenue, setAffectsVenue] = useState<'' | 'yes' | 'no'>('');
  const [type, setType] = useState(r.type);
  const [agreementLine, setAgreementLine] = useState(r.agreementLine ?? '');
  const total = lines.reduce((s, l) => {
    const a = (Number(l.quantity) || 0) * (Number(l.rate) || 0);
    return s + a + Math.round((a * (Number(l.gstPercent) || 0)) / 100);
  }, 0);
  const set = (i: number, patch: Partial<LineDraft>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  return (
    <form
      className="mt-3 grid gap-2 rounded-xl border border-amber-200 bg-amber-50/60 p-3"
      onSubmit={(e) => {
        e.preventDefault();
        void onSubmit({
          lines: lines.map((l) => ({ description: l.description, quantity: Number(l.quantity), rate: Number(l.rate), gstPercent: l.gstPercent === '' ? '' : Number(l.gstPercent) })),
          affectsVenue: affectsVenue === 'yes',
          type,
          agreementLine,
        });
      }}
    >
      <p className="text-xs font-semibold text-gray-800">Price it and send for approval</p>
      {r.requestedByClient && (
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="grid min-w-0 gap-1 text-xs text-gray-600">Kind
            <select value={type} onChange={(e) => setType(e.target.value)} className={input}>
              {CHANGE_TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
            </select>
          </label>
          {(type === 'MORE_GUESTS' || type === 'UPGRADE') && (
            <label className="grid min-w-0 gap-1 text-xs text-gray-600">Agreed service it changes
              <select required value={agreementLine} onChange={(e) => setAgreementLine(e.target.value)} className={input}>
                <option value="">Choose…</option>
                {agreementLines.map((l) => <option key={l} value={l}>{l}</option>)}
              </select>
            </label>
          )}
        </div>
      )}
      {lines.map((l, i) => (
        <div key={i} className="grid grid-cols-2 gap-2 sm:grid-cols-[2fr_1fr_1fr_1fr_auto]">
          <input aria-label={`Line ${i + 1} description`} required value={l.description} onChange={(e) => set(i, { description: e.target.value })} className={`${input} col-span-2 sm:col-span-1`} placeholder="What it is" />
          <input aria-label={`Line ${i + 1} quantity`} required inputMode="numeric" value={l.quantity} onChange={(e) => set(i, { quantity: e.target.value })} className={input} placeholder="Qty" />
          <input aria-label={`Line ${i + 1} rate`} required inputMode="numeric" value={l.rate} onChange={(e) => set(i, { rate: e.target.value })} className={input} placeholder="Rate ₹" />
          <input aria-label={`Line ${i + 1} GST percent`} inputMode="decimal" value={l.gstPercent} onChange={(e) => set(i, { gstPercent: e.target.value })} className={input} placeholder="GST % (blank = none)" />
          {lines.length > 1 && <button type="button" onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))} className="min-h-10 px-2 text-xs text-red-600">Remove</button>}
        </div>
      ))}
      <button type="button" onClick={() => setLines((ls) => [...ls, { description: '', quantity: '1', rate: '', gstPercent: '' }])} className="justify-self-start text-xs text-emerald-700 hover:underline">+ Add line</button>
      <fieldset className="grid gap-1 text-xs text-gray-700">
        <legend className="mb-1">Does this touch the venue — its spaces, rooms, food, facilities or commitments?</legend>
        <div className="flex gap-4">
          <label className="flex min-h-10 items-center gap-1.5"><input type="radio" name={`venue-${r.id}`} required checked={affectsVenue === 'yes'} onChange={() => setAffectsVenue('yes')} /> Yes — the venue must confirm</label>
          <label className="flex min-h-10 items-center gap-1.5"><input type="radio" name={`venue-${r.id}`} required checked={affectsVenue === 'no'} onChange={() => setAffectsVenue('no')} /> No</label>
        </div>
      </fieldset>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm font-semibold text-gray-900">Total {inr(total)}</span>
        <button type="submit" disabled={busy} className="min-h-10 rounded-lg bg-gray-900 px-4 text-sm font-semibold text-white disabled:opacity-40">{busy ? 'Saving…' : 'Send for approval'}</button>
      </div>
      <p className="text-[11px] text-gray-500">Once sent, the price and lines cannot change — withdraw and raise a new one instead.</p>
    </form>
  );
}

function DecisionForm({ party, busy, onSubmit }: { party: Party; busy: boolean; onSubmit: (body: Record<string, unknown>) => Promise<boolean> }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ channel: '', givenBy: '', note: '' });
  const recorded = party !== 'SHAADI_SHOPPING';
  const send = (decision: 'APPROVED' | 'REJECTED') => onSubmit({ decision, ...(recorded ? { channel: f.channel, givenBy: f.givenBy } : {}), note: f.note });
  if (!open) {
    return (
      <button onClick={() => setOpen(true)} className="mt-2 mr-2 min-h-10 rounded-lg border border-gray-300 px-3 text-xs font-semibold text-gray-800 hover:bg-gray-50">
        {party === 'SHAADI_SHOPPING' ? 'Shaadi Shopping decision' : party === 'VENUE' ? "Record the venue's confirmation" : "Record the client's approval"}
      </button>
    );
  }
  return (
    <div className="mt-2 grid gap-2 rounded-xl border border-gray-200 p-3 sm:grid-cols-3">
      <p className="text-xs font-semibold text-gray-800 sm:col-span-3">
        {party === 'SHAADI_SHOPPING' ? 'Shaadi Shopping — your decision, recorded under your name' : party === 'VENUE' ? 'The venue — how and who confirmed' : 'The client — how and who approved (or they approve themselves in My Wedding)'}
      </p>
      {recorded && (
        <>
          <label className="grid min-w-0 gap-1 text-xs text-gray-600">How
            <select value={f.channel} onChange={(e) => setF({ ...f, channel: e.target.value })} className={input}>
              <option value="">Choose…</option>
              {RECORDED_CHANNELS.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
            </select>
          </label>
          <label className="grid min-w-0 gap-1 text-xs text-gray-600">{party === 'VENUE' ? 'Person at the venue' : 'Who in the family'}
            <input value={f.givenBy} maxLength={120} onChange={(e) => setF({ ...f, givenBy: e.target.value })} className={input} />
          </label>
        </>
      )}
      <label className={`grid min-w-0 gap-1 text-xs text-gray-600 ${recorded ? '' : 'sm:col-span-3'}`}>Note (needed to reject)
        <input value={f.note} maxLength={1000} onChange={(e) => setF({ ...f, note: e.target.value })} className={input} />
      </label>
      <div className="flex flex-wrap gap-2 sm:col-span-3">
        <button type="button" disabled={busy} onClick={() => void send('APPROVED')} className="min-h-10 rounded-lg bg-emerald-700 px-4 text-sm font-semibold text-white disabled:opacity-40">Approved</button>
        <button type="button" disabled={busy} onClick={() => void send('REJECTED')} className="min-h-10 rounded-lg bg-red-700 px-4 text-sm font-semibold text-white disabled:opacity-40">Rejected</button>
        <button type="button" onClick={() => setOpen(false)} className="min-h-10 px-2 text-xs text-gray-500">Close</button>
      </div>
    </div>
  );
}
