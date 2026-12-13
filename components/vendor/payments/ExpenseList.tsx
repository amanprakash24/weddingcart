'use client';

import { Fragment, useState } from 'react';
import Link from 'next/link';
import { Card } from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import StatusPill from '@/components/ui/StatusPill';
import ExpenseForm from './ExpenseForm';
import type { BookingOption, ExpenseView } from '@/services/venueExpense.service';

// The business's expenses, newest first (Venue OS money-out, 13 Dec 2026). A table on a laptop, one card per entry on a phone or tablet.
// A reversed entry stays, struck through, with who reversed it and why — it is never deleted and no total counts it.

export const inr = (n: number) => `₹${n.toLocaleString('en-IN')}`;
const shortDay = (ymd: string) => new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${ymd}T00:00:00Z`));

function Reverse({ expense, onDone, onCancel }: { expense: ExpenseView; onDone: (e: ExpenseView) => void; onCancel: () => void }) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  async function go() {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/vendor-os/expenses/${expense.id}/reverse`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reason }) });
      const json = await res.json().catch(() => ({}));
      if (json.success) onDone(json.data);
      else setError(json.error ?? 'It could not be reversed. Please try again.');
    } catch {
      setError('Could not connect — please check your connection.');
    } finally {
      setSaving(false);
    }
  }
  return (
    <div className="space-y-2 rounded-lg border border-[var(--color-border-default)] bg-[var(--color-bg-surface-muted)] p-3">
      <p className="text-sm text-[var(--color-text-primary)]">
        Reverse {inr(expense.amount)} paid to {expense.paidTo ?? 'someone'} on {shortDay(expense.date)}? It stays on record, struck through, and is no longer counted.
      </p>
      <Input label="Why?" placeholder="Entered twice, wrong amount…" value={reason} onChange={(e) => setReason(e.target.value)} error={error ?? undefined} autoFocus />
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="danger" onClick={go} disabled={saving} className="min-h-11">
          {saving ? 'Reversing…' : 'Reverse it'}
        </Button>
        <Button type="button" variant="outline" onClick={onCancel} className="min-h-11">
          Keep it
        </Button>
      </div>
    </div>
  );
}

export default function ExpenseList({
  items,
  canEdit,
  suppliers,
  bookings,
  onChanged,
  showSupplier = true,
}: {
  items: ExpenseView[];
  canEdit: boolean;
  suppliers: { id: string; name: string }[];
  bookings: BookingOption[];
  onChanged: () => void;
  showSupplier?: boolean;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const [reversing, setReversing] = useState<string | null>(null);

  const actions = (e: ExpenseView) =>
    canEdit && !e.reversed ? (
      <div className="flex gap-3 text-sm font-semibold">
        <button type="button" className="min-h-11 underline underline-offset-2" onClick={() => (setReversing(null), setEditing(e.id))}>
          Change
        </button>
        <button type="button" className="min-h-11 text-[var(--color-danger-text)] underline underline-offset-2" onClick={() => (setEditing(null), setReversing(e.id))}>
          Reverse
        </button>
      </div>
    ) : null;

  const open = (e: ExpenseView) =>
    editing === e.id ? (
      <Card className="mt-2">
        <ExpenseForm existing={e} suppliers={suppliers} bookings={bookings} onSaved={() => (setEditing(null), onChanged())} onCancel={() => setEditing(null)} />
      </Card>
    ) : reversing === e.id ? (
      <div className="mt-2">
        <Reverse expense={e} onDone={() => (setReversing(null), onChanged())} onCancel={() => setReversing(null)} />
      </div>
    ) : null;

  const who = (e: ExpenseView) =>
    e.supplier && showSupplier ? (
      <Link href={`/vendor/payments/suppliers/${e.supplier.id}`} className="underline underline-offset-2">
        {e.supplier.name}
      </Link>
    ) : (
      (e.paidTo ?? '—')
    );

  const reversedLine = (e: ExpenseView) =>
    e.reversed ? (
      <p className="text-xs text-[var(--color-danger-text)]">
        Reversed{e.reversed.by ? ` by ${e.reversed.by}` : ''}: {e.reversed.reason}
      </p>
    ) : null;

  return (
    <>
      {/* Phone and tablet (the tablet also has the side menu): one card per entry */}
      <ul className="space-y-2 lg:hidden">
        {items.map((e) => (
          <li key={e.id}>
            <Card className={`space-y-1 ${e.reversed ? 'opacity-70' : ''}`}>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className={`font-semibold text-[var(--color-text-primary)] ${e.reversed ? 'line-through' : ''}`}>{who(e)}</p>
                  <p className="text-sm text-[var(--color-text-secondary)]">
                    {shortDay(e.date)} · {e.categoryLabel} · {e.methodLabel}
                  </p>
                </div>
                <p className={`shrink-0 text-base font-semibold tabular-nums ${e.reversed ? 'line-through' : ''}`}>{inr(e.amount)}</p>
              </div>
              {e.booking && <p className="text-sm text-[var(--color-text-secondary)]">For {e.booking.label}</p>}
              {e.note && <p className="text-sm text-[var(--color-text-secondary)]">{e.note}</p>}
              {e.reversed && <StatusPill status="neutral">Reversed</StatusPill>}
              {reversedLine(e)}
              {actions(e)}
              {open(e)}
            </Card>
          </li>
        ))}
      </ul>

      {/* Laptop: a table */}
      <div className="hidden overflow-x-auto rounded-xl border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] lg:block">
        <table className="w-full text-left text-sm">
          <thead className="bg-[var(--color-bg-surface-muted)] text-xs text-[var(--color-text-muted)]">
            <tr>
              <th className="px-3 py-2 font-medium">Date</th>
              <th className="px-3 py-2 font-medium">Paid to</th>
              <th className="px-3 py-2 font-medium">For</th>
              <th className="px-3 py-2 font-medium">Booking</th>
              <th className="px-3 py-2 text-right font-medium">Amount</th>
              <th className="px-3 py-2 font-medium">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {items.map((e) => (
              <Fragment key={e.id}>
              <tr className={`border-t border-[var(--color-border-subtle)] align-top ${e.reversed ? 'text-[var(--color-text-muted)]' : ''}`}>
                <td className="whitespace-nowrap px-3 py-2">{shortDay(e.date)}</td>
                <td className="px-3 py-2">
                  <span className={e.reversed ? 'line-through' : ''}>{who(e)}</span>
                  <p className="text-xs text-[var(--color-text-muted)]">
                    {e.methodLabel}
                    {e.reference ? ` · ${e.reference}` : ''}
                  </p>
                  {e.note && <p className="text-xs text-[var(--color-text-secondary)]">{e.note}</p>}
                  {reversedLine(e)}
                </td>
                <td className="px-3 py-2">{e.categoryLabel}</td>
                <td className="px-3 py-2">{e.booking?.label ?? <span className="text-[var(--color-text-muted)]">Running cost</span>}</td>
                <td className={`whitespace-nowrap px-3 py-2 text-right font-semibold tabular-nums ${e.reversed ? 'line-through' : ''}`}>{inr(e.amount)}</td>
                <td className="whitespace-nowrap px-3 py-1">{actions(e)}</td>
              </tr>
              {(editing === e.id || reversing === e.id) && (
                <tr>
                  <td colSpan={6} className="px-3 pb-3">
                    {open(e)}
                  </td>
                </tr>
              )}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
