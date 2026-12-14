'use client';

import { useState } from 'react';
import type { VendorQuoteView } from '@/lib/vendorQuote/rules';
import { showsOurRate } from '@/lib/vendorQuote/display';
import { SHAADI_PHONE, SHAADI_PHONE_DISPLAY } from '@/lib/shaadiContact';

// The vendor's quotation (PR B, 2 Dec 2026): their lines, what we offer per line (or a request for their rate), and an answer per
// line — accept our rate, give their rate, or decline. "Download PDF" prints the page as an A4 document.
const serif = { fontFamily: 'var(--font-playfair), serif' };
const inr = (n: number | null) => (n == null ? '—' : `₹${n.toLocaleString('en-IN')}`);
// The event's date as the customer gave it: a YYYY-MM-DD reads as a date, anything else ("Feb 2027") as typed.
const eventDay = (text: string | null) => (text && /^\d{4}-\d{2}-\d{2}$/.test(text) ? day(text) : text);
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const day = (iso: string | null) => (iso ? new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : null);

type Choice = { action: 'ACCEPT' } | { action: 'PROPOSE'; rate: string; note: string } | { action: 'DECLINE'; note: string };
type Line = VendorQuoteView['lines'][number];

const TONE: Record<Line['status'], string> = {
  WAITING: 'bg-amber-50 text-amber-800',
  VENDOR_PROPOSED: 'bg-blue-50 text-blue-800',
  AGREED: 'bg-emerald-50 text-emerald-800',
  DECLINED: 'bg-gray-100 text-gray-600',
};

export default function VendorQuoteClient({ token, initial }: { token: string; initial: VendorQuoteView }) {
  const [view, setView] = useState(initial);
  const [choices, setChoices] = useState<Record<string, Choice>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const set = (id: string, c: Choice | null) => setChoices((all) => {
    const next = { ...all };
    if (c) next[id] = c;
    else delete next[id];
    return next;
  });

  const waiting = view.closed ? [] : view.lines.filter((l) => l.status === 'WAITING');
  const ready = Object.entries(choices).filter(([, c]) => c.action !== 'PROPOSE' || /^\d[\d,]*$/.test(c.rate.trim()));

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      const answers = ready.map(([lineId, c]) =>
        c.action === 'ACCEPT' ? { lineId, action: 'ACCEPT' } : c.action === 'PROPOSE' ? { lineId, action: 'PROPOSE', rate: c.rate, note: c.note } : { lineId, action: 'DECLINE', note: c.note }
      );
      const res = await fetch(`/api/vendor-quote/${token}/answer`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ answers }) });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) throw new Error(json?.error || 'Could not send your answer — please try again');
      setView(json.data);
      setChoices({});
      setSent(true);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const f = view.facts;
  return (
    <div className="min-h-screen bg-[#FFFAF5] print:bg-white">
      <div className="border-b border-[#C5A46D]/20 bg-[#1E0510] px-5 py-3 print:hidden">
        <div className="mx-auto flex max-w-3xl items-center justify-between">
          {/* eslint-disable-next-line @next/next/no-img-element -- static logo in /public */}
          <img src="/logo-horizontal-light.png" alt="Shaadi Shopping" className="h-9 w-auto" />
          <a href={`tel:${SHAADI_PHONE}`} className="text-xs font-medium text-white/75 hover:text-white">{SHAADI_PHONE_DISPLAY}</a>
        </div>
      </div>

      <main className="mx-auto max-w-3xl px-4 py-6 sm:py-10 print:max-w-none print:px-0 print:py-0">
        {/* printed letterhead */}
        <div className="hidden items-center justify-between border-b border-[#C5A46D]/40 pb-3 print:flex">
          {/* eslint-disable-next-line @next/next/no-img-element -- static logo in /public */}
          <img src="/logo-horizontal.png" alt="Shaadi Shopping" className="h-10 w-auto" />
          <span className="text-xs text-[#6B5B4D]">{SHAADI_PHONE_DISPLAY}</span>
        </div>

        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#8B1A4A] print:mt-4">Quotation request</p>
        <h1 className="mt-1 text-2xl text-[#2A1F1B] sm:text-3xl" style={serif}>{view.vendorName}</h1>
        <dl className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm text-[#6B5B4D]">
          {f.eventType && <div><dt className="sr-only">Event</dt><dd>{capital(f.eventType)}</dd></div>}
          {f.eventDate && <div><dt className="sr-only">Date</dt><dd>{eventDay(f.eventDate)}</dd></div>}
          {f.city && <div><dt className="sr-only">City</dt><dd>{f.city}</dd></div>}
          {f.guestCount != null && <div><dt className="sr-only">Guests</dt><dd>{f.guestCount} guests</dd></div>}
        </dl>
        {view.closed && (
          <p role="status" className="mt-4 rounded-xl border border-[#C5A46D]/40 bg-[#FFF6E8] p-3 text-sm text-[#2A1F1B]">
            <b>This request is no longer needed.</b> There is nothing more to answer. What was asked is below, for your records.
          </p>
        )}
        {!view.closed && view.lines.length === 0 && (
          <p role="status" className="mt-4 rounded-xl border border-[#C5A46D]/40 bg-white p-3 text-sm text-[#2A1F1B]">We are updating this request. Please open this link again a little later, or call us.</p>
        )}
        {view.note && <p className="mt-4 rounded-xl border border-[#C5A46D]/30 bg-white p-3 text-sm text-[#2A1F1B]">{view.note}</p>}
        {waiting.length > 0 && (
          <p className="mt-4 text-sm text-[#6B5B4D] print:hidden">
            For each line: accept our rate, give your rate, or say you cannot do it. Then press <b>Send my answer</b>.
          </p>
        )}

        <ol className="mt-5 space-y-3">
          {view.lines.map((l) => (
            <li key={l.id} className="break-inside-avoid rounded-2xl border border-[#C5A46D]/25 bg-white p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-semibold text-[#2A1F1B]">{l.description}</p>
                  <p className="text-xs text-[#6B5B4D]">{[l.functionLabel, l.category, day(l.eventDate), l.quantity > 1 ? `× ${l.quantity}` : null].filter(Boolean).join(' · ')}</p>
                </div>
                {view.closed && l.status === 'WAITING' ? (
                  <span className="rounded-full bg-gray-100 px-2.5 py-0.5 text-[11px] font-medium text-gray-600">No longer needed</span>
                ) : (
                  <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${TONE[l.status]}`}>{l.statusLabel}</span>
                )}
              </div>
              <dl className="mt-2 grid w-fit grid-cols-[auto_auto] gap-x-5 text-sm tabular-nums">
                {l.status === 'AGREED' ? (
                  <>
                    <dt className="text-[#6B5B4D]">Agreed rate</dt>
                    <dd className="text-right font-semibold text-[#2A1F1B]">{inr(l.agreedRate)}{l.quantity > 1 ? ` × ${l.quantity} = ${inr((l.agreedRate ?? 0) * l.quantity)}` : ''}</dd>
                  </>
                ) : (
                  <>
                    {showsOurRate(l) && (
                      <>
                        <dt className="text-[#6B5B4D]">Our rate</dt>
                        <dd className="text-right text-[#2A1F1B]">{l.ourRate == null ? 'Please give your rate' : `${inr(l.ourRate)}${l.quantity > 1 ? ' each' : ''}`}</dd>
                      </>
                    )}
                    {l.yourRate != null && (
                      <>
                        <dt className="text-[#6B5B4D]">Your rate</dt>
                        <dd className="text-right text-[#2A1F1B]">{inr(l.yourRate)}{l.quantity > 1 ? ' each' : ''}</dd>
                      </>
                    )}
                  </>
                )}
              </dl>
              {l.note && <p className="mt-1 text-xs text-[#6B5B4D]">Your note: {l.note}</p>}
              {!view.closed && l.status === 'WAITING' && <LineAnswer line={l} choice={choices[l.id] ?? null} onChange={(c) => set(l.id, c)} />}
            </li>
          ))}
        </ol>

        <section className="mt-5 rounded-2xl border border-[#C5A46D]/25 bg-white p-4 text-sm tabular-nums">
          <div className="flex justify-between"><span className="text-[#6B5B4D]">Agreed so far</span><span className="font-semibold text-[#2A1F1B]">{inr(view.totals.agreed)}</span></div>
          {view.totals.open > 0 && <div className="mt-1 flex justify-between"><span className="text-[#6B5B4D]">Lines still open</span><span>{view.totals.open}</span></div>}
          {view.advance != null && <div className="mt-1 flex justify-between"><span className="text-[#6B5B4D]">Advance from Shaadi Shopping</span><span>{inr(view.advance)}</span></div>}
        </section>

        {error && <p role="alert" className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        {sent && !error && <p role="status" className="mt-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">Thank you — your answer reached Shaadi Shopping. We will confirm the date with you.</p>}

        <div className="mt-5 flex flex-wrap gap-3 print:hidden">
          {waiting.length > 0 && (
            <button type="button" disabled={busy || ready.length === 0} onClick={submit} className="rounded-xl bg-[#8B1A4A] px-5 py-3 text-sm font-semibold text-white disabled:opacity-40">
              {busy ? 'Sending…' : `Send my answer${ready.length ? ` (${ready.length})` : ''}`}
            </button>
          )}
          <button type="button" onClick={() => window.print()} className="rounded-xl border border-[#8B1A4A] px-5 py-3 text-sm font-semibold text-[#8B1A4A]">Download PDF</button>
        </div>
        <p className="mt-6 text-xs text-[#6B5B4D]">This page is private to you. Questions? Call us on {SHAADI_PHONE_DISPLAY}.</p>
      </main>
    </div>
  );
}

function LineAnswer({ line, choice, onChange }: { line: Line; choice: Choice | null; onChange: (c: Choice | null) => void }) {
  const pick = (c: Choice) => onChange(choice?.action === c.action ? null : c);
  const btn = (on: boolean) => `rounded-lg border px-3 py-2 text-sm font-medium ${on ? 'border-[#8B1A4A] bg-[#8B1A4A] text-white' : 'border-[#C5A46D]/50 text-[#2A1F1B]'}`;
  return (
    <div className="mt-3 print:hidden">
      <div className="flex flex-wrap gap-2" role="group" aria-label={`Your answer for ${line.description}`}>
        {line.ourRate != null && <button type="button" aria-pressed={choice?.action === 'ACCEPT'} onClick={() => pick({ action: 'ACCEPT' })} className={btn(choice?.action === 'ACCEPT')}>Accept {inr(line.ourRate)}</button>}
        <button type="button" aria-pressed={choice?.action === 'PROPOSE'} onClick={() => pick({ action: 'PROPOSE', rate: '', note: '' })} className={btn(choice?.action === 'PROPOSE')}>{line.ourRate == null ? 'Give my rate' : 'Give my own rate'}</button>
        <button type="button" aria-pressed={choice?.action === 'DECLINE'} onClick={() => pick({ action: 'DECLINE', note: '' })} className={btn(choice?.action === 'DECLINE')}>I can’t do this</button>
      </div>
      {choice?.action === 'PROPOSE' && (
        <div className="mt-2 grid gap-2 sm:grid-cols-[10rem_1fr]">
          <label className="grid gap-1 text-xs text-[#6B5B4D]">Your rate ₹{line.quantity > 1 ? ' (each)' : ''}
            <input inputMode="numeric" value={choice.rate} onChange={(e) => onChange({ ...choice, rate: e.target.value })} className="rounded-lg border border-[#C5A46D]/50 px-3 py-2 text-base text-[#2A1F1B]" />
          </label>
          <label className="grid gap-1 text-xs text-[#6B5B4D]">Note (optional)
            <input value={choice.note} maxLength={500} onChange={(e) => onChange({ ...choice, note: e.target.value })} className="rounded-lg border border-[#C5A46D]/50 px-3 py-2 text-base text-[#2A1F1B]" />
          </label>
        </div>
      )}
      {choice?.action === 'DECLINE' && (
        <label className="mt-2 grid gap-1 text-xs text-[#6B5B4D]">Why? (optional)
          <input value={choice.note} maxLength={500} onChange={(e) => onChange({ ...choice, note: e.target.value })} className="rounded-lg border border-[#C5A46D]/50 px-3 py-2 text-base text-[#2A1F1B]" />
        </label>
      )}
    </div>
  );
}
