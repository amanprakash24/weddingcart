'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import { RECORDED_CHANNELS } from '@/lib/changeRequest/rules';
import type { VenueClientInvoiceRow } from '@/services/venueClientInvoice.service';
import type { VenueExtrasScreen } from '@/services/venueExtras.service';

// The venue's invoices to its customer for this event, each one a tap away from open / print / WhatsApp, and "Add to bill" for an
// extra on top of what was agreed (22 Dec 2026). An extra is its own additional invoice — the agreement is never edited.
const inr = (n: number) => `₹${n.toLocaleString('en-IN')}`;
const KIND: Record<string, string> = { ADVANCE: 'Booking amount', BALANCE: 'Balance', OTHER: 'Services', ADDITIONAL: 'Extra services' };

export default function EventInvoices({ weddingId, functions = [] }: { weddingId: string; functions?: { id: string; name: string }[] }) {
  const [rows, setRows] = useState<VenueClientInvoiceRow[] | null>(null);
  const [extras, setExtras] = useState<VenueExtrasScreen | null>(null);
  const [adding, setAdding] = useState(false);

  const load = useCallback(() => {
    fetch(`/api/vendor-os/weddings/${weddingId}/invoices`)
      .then((r) => r.json())
      .then((b) => b.success && setRows(b.data))
      .catch(() => undefined);
    fetch(`/api/vendor-os/weddings/${weddingId}/extras`)
      .then((r) => r.json())
      .then((b) => b.success && setExtras(b.data))
      .catch(() => undefined);
  }, [weddingId]);
  useEffect(load, [load]);

  const waiting = (extras?.extras ?? []).filter((x) => x.status === 'AWAITING_APPROVALS');
  if ((!rows || rows.length === 0) && !extras?.canAdd && waiting.length === 0) return null;
  return (
    <div className="space-y-2 border-t border-[var(--color-border-subtle)] pt-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">Invoices to the customer</p>
        {extras?.canAdd && !adding && (
          <Button variant="outline" className="min-h-11" onClick={() => setAdding(true)}>
            Add to bill
          </Button>
        )}
      </div>
      {rows && rows.length > 0 && (
        <ul className="divide-y divide-[var(--color-border-subtle)]">
          {rows.map((i) => (
            <li key={i.id}>
              <Link href={`/vendor/weddings/${weddingId}/invoices/${i.id}`} className="flex min-h-12 items-center justify-between gap-3 py-2 text-sm">
                <span className={i.cancelled ? 'text-[var(--color-text-muted)] line-through' : 'text-[var(--color-text-primary)]'}>
                  {i.number} · {KIND[i.kind] ?? i.kind}
                </span>
                <span className="shrink-0 tabular-nums text-[var(--color-text-secondary)]">
                  {inr(i.total)} · {i.cancelled ? 'cancelled' : i.due > 0 ? `${inr(i.due)} due` : 'paid'} <span aria-hidden>›</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {waiting.length > 0 && (
        <ul className="space-y-1 text-sm text-[var(--color-text-secondary)]">
          {waiting.map((x) => (
            <li key={x.id}>
              {x.title}
              {x.total !== null ? ` · ${inr(x.total)}` : ''} — {x.statusLabel}
            </li>
          ))}
        </ul>
      )}
      {adding && extras && (
        <AddToBill
          weddingId={weddingId}
          functions={functions}
          hasGstin={extras.hasGstin}
          onDone={() => {
            setAdding(false);
            load();
          }}
          onCancel={() => setAdding(false)}
        />
      )}
      {rows && rows.length > 0 && <p className="text-xs text-[var(--color-text-muted)]">Open one to print it, save it as a PDF or send it on WhatsApp.</p>}
    </div>
  );
}

type Line = { description: string; quantity: string; rate: string; gstPercent: string };
const blank: Line = { description: '', quantity: '1', rate: '', gstPercent: '' };

function AddToBill({ weddingId, functions, hasGstin, onDone, onCancel }: { weddingId: string; functions: { id: string; name: string }[]; hasGstin: boolean; onDone: () => void; onCancel: () => void }) {
  const [lines, setLines] = useState<Line[]>([{ ...blank }]);
  const [weddingEventId, setWeddingEventId] = useState('');
  const [agreed, setAgreed] = useState<'yes' | 'ask'>('yes');
  const [channel, setChannel] = useState<string>('WHATSAPP');
  const [givenBy, setGivenBy] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const num = (s: string) => Number(s.replace(/[,\s₹%]/g, '')) || 0;
  const total = lines.reduce((t, l) => {
    const amount = num(l.quantity) * num(l.rate);
    return t + amount + Math.round((amount * num(l.gstPercent)) / 100);
  }, 0);
  const set = (i: number, patch: Partial<Line>) => setLines((cur) => cur.map((l, j) => (j === i ? { ...l, ...patch } : l)));

  async function save() {
    setBusy(true);
    setProblem(null);
    try {
      const res = await fetch(`/api/vendor-os/weddings/${weddingId}/extras`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          lines: lines.map((l) => ({ description: l.description, quantity: num(l.quantity), rate: num(l.rate), gstPercent: hasGstin ? num(l.gstPercent) : 0 })),
          weddingEventId: weddingEventId || undefined,
          clientAgreed: agreed === 'yes',
          ...(agreed === 'yes' ? { client: { channel, givenBy } } : {}),
        }),
      });
      const b = await res.json().catch(() => ({}));
      if (b.success) onDone();
      else setProblem(b.error ?? 'That did not go through — please try again');
    } catch {
      setProblem('No connection — please try again');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3 rounded-lg bg-[var(--color-bg-surface-muted)] p-3">
      <p className="text-sm text-[var(--color-text-secondary)]">Something the customer wants on top of what was agreed. It becomes its own invoice — the agreed quotation is never changed.</p>
      {lines.map((l, i) => (
        <div key={i} className="space-y-2 rounded-lg bg-white p-2">
          <Input label={`Item ${lines.length > 1 ? i + 1 : ''}`.trim()} value={l.description} maxLength={200} placeholder="e.g. Extra 50 plates for the Haldi" onChange={(e) => set(i, { description: e.target.value })} />
          <div className="grid grid-cols-3 gap-2">
            <Input label="Qty" inputMode="numeric" value={l.quantity} onChange={(e) => set(i, { quantity: e.target.value })} />
            <Input label="Rate (₹)" inputMode="numeric" value={l.rate} onChange={(e) => set(i, { rate: e.target.value })} />
            <Input label="GST %" inputMode="numeric" value={hasGstin ? l.gstPercent : '0'} disabled={!hasGstin} placeholder="0" onChange={(e) => set(i, { gstPercent: e.target.value })} />
          </div>
          {lines.length > 1 && (
            <button type="button" onClick={() => setLines((cur) => cur.filter((_, j) => j !== i))} className="min-h-10 text-xs text-[var(--color-text-secondary)] underline underline-offset-2">
              Remove this item
            </button>
          )}
        </div>
      ))}
      {!hasGstin && <p className="text-xs text-[var(--color-text-muted)]">To charge GST, add your GST number in Business profile.</p>}
      <button type="button" onClick={() => setLines((cur) => [...cur, { ...blank }])} className="min-h-11 text-sm font-semibold text-[var(--color-primary-text)] underline underline-offset-2">
        + Another item
      </button>
      {functions.length > 0 && (
        <Select label="For (optional)" value={weddingEventId} onChange={(e) => setWeddingEventId(e.target.value)} options={[{ value: '', label: 'The whole event' }, ...functions.map((f) => ({ value: f.id, label: f.name }))]} />
      )}
      <div role="radiogroup" aria-label="Has the customer agreed?" className="grid gap-2 sm:grid-cols-2">
        {([['yes', 'The customer has agreed — bill now'], ['ask', 'Ask the customer in My Wedding first']] as const).map(([id, label]) => (
          <button key={id} type="button" role="radio" aria-checked={agreed === id} onClick={() => setAgreed(id)} className={`min-h-11 rounded-lg border px-3 text-left text-sm font-semibold ${agreed === id ? 'border-[var(--primary)] bg-white text-[var(--color-primary-text)]' : 'border-[var(--color-border-subtle)] text-[var(--color-text-secondary)]'}`}>
            {label}
          </button>
        ))}
      </div>
      {agreed === 'yes' && (
        <div className="grid gap-2 sm:grid-cols-2">
          <Select label="How did they agree?" value={channel} onChange={(e) => setChannel(e.target.value)} options={RECORDED_CHANNELS.map((c) => ({ value: c.id, label: c.label }))} />
          <Input label="Who agreed? (kept on record)" value={givenBy} maxLength={120} placeholder="e.g. the bride’s father" onChange={(e) => setGivenBy(e.target.value)} />
        </div>
      )}
      <p className="text-sm font-semibold tabular-nums text-[var(--color-text-primary)]">Total {inr(total)}</p>
      {problem && <p role="alert" className="text-sm text-[var(--color-danger-text)]">{problem}</p>}
      <div className="flex flex-wrap gap-2">
        <Button className="min-h-11" disabled={busy} onClick={() => void save()}>
          {busy ? 'Saving…' : agreed === 'yes' ? 'Add to bill' : 'Send to the customer'}
        </Button>
        <Button variant="outline" className="min-h-11" onClick={onCancel}>Cancel</Button>
      </div>
    </div>
  );
}
