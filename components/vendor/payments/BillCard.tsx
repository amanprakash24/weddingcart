'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Card } from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import StatusPill, { type PillStatus } from '@/components/ui/StatusPill';
import { PAYMENT_METHODS, PAYMENT_METHOD_LABELS, istToday } from '@/lib/venue/expense';
import type { BookingOption } from '@/services/venueExpense.service';
import type { BillView } from '@/services/venueBill.service';
import BillForm from './BillForm';
import { inr } from './ExpenseList';

// One supplier bill (Venue OS money-out, step 2): where it stands, its payments, and — for a member who may change money —
// pay it, change it, cancel it (only while nothing is paid), or reverse a wrong payment. Nothing is ever deleted.

const shortDay = (ymd: string) => new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${ymd}T00:00:00Z`));

const pill = (b: BillView): PillStatus => (b.standing.state === 'PAID' ? 'confirmed' : b.standing.state === 'CANCELLED' ? 'neutral' : b.standing.overdue ? 'overdue' : b.standing.state === 'PART_PAID' ? 'dateHeld' : 'info');

async function post(url: string, body: unknown): Promise<{ ok: true; data: BillView } | { ok: false; error: string; fieldErrors: Record<string, string> }> {
  try {
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const json = await res.json().catch(() => ({}));
    return json.success ? { ok: true, data: json.data } : { ok: false, error: json.error ?? 'That did not work. Please try again.', fieldErrors: json.fieldErrors ?? {} };
  } catch {
    return { ok: false, error: 'Could not connect — please check your connection.', fieldErrors: {} };
  }
}

function PayForm({ bill, onDone, onCancel }: { bill: BillView; onDone: (b: BillView) => void; onCancel: () => void }) {
  const [amount, setAmount] = useState(String(bill.standing.owed));
  const [date, setDate] = useState(istToday(new Date()));
  const [method, setMethod] = useState('UPI');
  const [reference, setReference] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    const r = await post(`/api/vendor-os/bills/${bill.id}/payments`, { amount, date, method, reference });
    setSaving(false);
    if (r.ok) {
      onDone(r.data);
    } else {
      setErrors(r.fieldErrors);
      setProblem(r.error);
    }
  }
  return (
    <form onSubmit={save} className="space-y-3 rounded-lg border border-[var(--color-border-default)] bg-[var(--color-bg-surface-muted)] p-3" noValidate>
      <p className="text-sm font-semibold">Payment to {bill.supplier.name}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Input label={`Amount (₹) — ${inr(bill.standing.owed)} owed`} inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} error={errors.amount} autoFocus />
        <Input label="Date paid" type="date" value={date} max={istToday(new Date())} onChange={(e) => setDate(e.target.value)} error={errors.date} />
        <Select label="How it was paid" value={method} onChange={(e) => setMethod(e.target.value)} options={PAYMENT_METHODS.map((m) => ({ value: m, label: PAYMENT_METHOD_LABELS[m] }))} error={errors.method} />
        <Input label="UTR / cheque number (optional)" value={reference} onChange={(e) => setReference(e.target.value)} error={errors.reference} />
      </div>
      {problem && (
        <p role="alert" className="text-sm text-[var(--color-danger-text)]">
          {problem}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={saving} className="min-h-11">
          {saving ? 'Saving…' : 'Record payment'}
        </Button>
        <Button type="button" variant="outline" onClick={onCancel} className="min-h-11">
          Cancel
        </Button>
      </div>
    </form>
  );
}

function ReasonForm({ question, action, onSubmit, onCancel }: { question: string; action: string; onSubmit: (reason: string) => Promise<string | null>; onCancel: () => void }) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  return (
    <div className="space-y-2 rounded-lg border border-[var(--color-border-default)] bg-[var(--color-bg-surface-muted)] p-3">
      <p className="text-sm">{question}</p>
      <Input label="Why?" value={reason} onChange={(e) => setReason(e.target.value)} error={error ?? undefined} autoFocus />
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="danger"
          disabled={saving}
          className="min-h-11"
          onClick={async () => {
            setSaving(true);
            setError(await onSubmit(reason));
            setSaving(false);
          }}
        >
          {saving ? 'Saving…' : action}
        </Button>
        <Button type="button" variant="outline" onClick={onCancel} className="min-h-11">
          Keep it
        </Button>
      </div>
    </div>
  );
}

export default function BillCard({
  bill,
  canEdit,
  suppliers,
  bookings,
  onChanged,
  showSupplier = true,
}: {
  bill: BillView;
  canEdit: boolean;
  suppliers: { id: string; name: string }[];
  bookings: BookingOption[];
  onChanged: () => void;
  showSupplier?: boolean;
}) {
  const [mode, setMode] = useState<'view' | 'pay' | 'edit' | 'cancel' | { reverse: string }>('view');
  const [open, setOpen] = useState(false);
  const b = bill;
  const live = !b.cancelled;
  const due = b.dueDate ? (b.standing.overdue ? `${b.standing.daysLate} ${b.standing.daysLate === 1 ? 'day' : 'days'} late (was due ${shortDay(b.dueDate)})` : `Pay by ${shortDay(b.dueDate)}`) : null;

  if (mode === 'edit') {
    return (
      <Card>
        <h3 className="mb-3 font-semibold">Change bill</h3>
        <BillForm existing={b} suppliers={suppliers} bookings={bookings} onSaved={() => (setMode('view'), onChanged())} onCancel={() => setMode('view')} />
      </Card>
    );
  }

  return (
    <Card className={`space-y-2 ${b.cancelled ? 'opacity-70' : ''}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className={`font-semibold text-[var(--color-text-primary)] ${b.cancelled ? 'line-through' : ''}`}>
            {showSupplier ? (
              <Link href={`/vendor/payments/suppliers/${b.supplier.id}`} className="underline underline-offset-2">
                {b.supplier.name}
              </Link>
            ) : (
              `Bill of ${shortDay(b.billDate)}`
            )}
          </p>
          <p className="text-sm text-[var(--color-text-secondary)]">
            {[b.billNumber ? `Bill ${b.billNumber}` : null, showSupplier ? shortDay(b.billDate) : null, b.categoryLabel].filter(Boolean).join(' · ')}
          </p>
          {due && live && b.standing.owed > 0 && <p className={`text-sm ${b.standing.overdue ? 'font-semibold text-[var(--color-danger-text)]' : 'text-[var(--color-text-secondary)]'}`}>{due}</p>}
          {b.booking && <p className="text-sm text-[var(--color-text-secondary)]">For {b.booking.label}</p>}
        </div>
        <div className="shrink-0 text-right">
          <p className="text-xs text-[var(--color-text-muted)]">{b.standing.owed > 0 ? 'Still to pay' : 'Total'}</p>
          <p className={`text-lg font-semibold tabular-nums ${b.cancelled ? 'line-through' : ''}`}>{inr(b.standing.owed > 0 ? b.standing.owed : b.amount)}</p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-sm">
        <StatusPill status={pill(b)}>{b.standing.overdue ? 'Overdue' : b.standing.label}</StatusPill>
        <span className="text-[var(--color-text-secondary)]">
          Total {inr(b.amount)}
          {b.gstAmount ? ` (GST ${inr(b.gstAmount)})` : ''} · paid {inr(b.paidAmount)}
        </span>
      </div>
      {b.cancelled && (
        <p className="text-xs text-[var(--color-danger-text)]">
          Cancelled{b.cancelled.by ? ` by ${b.cancelled.by}` : ''}: {b.cancelled.reason}
        </p>
      )}
      {b.note && <p className="text-sm text-[var(--color-text-secondary)]">{b.note}</p>}

      {b.payments.length > 0 && (
        <div>
          <button type="button" className="min-h-11 text-sm font-semibold underline underline-offset-2" onClick={() => setOpen(!open)} aria-expanded={open}>
            {open ? 'Hide payments' : `Payments (${b.payments.length})`}
          </button>
          {open && (
            <ul className="divide-y divide-[var(--color-border-subtle)] rounded-lg border border-[var(--color-border-subtle)]">
              {b.payments.map((p) => (
                <li key={p.id} className="space-y-1 p-2 text-sm">
                  <div className={`flex justify-between gap-2 ${p.reversed ? 'text-[var(--color-text-muted)]' : ''}`}>
                    <span className={p.reversed ? 'line-through' : ''}>
                      {shortDay(p.date)} · {p.methodLabel}
                      {p.reference ? ` · ${p.reference}` : ''}
                    </span>
                    <span className={`tabular-nums ${p.reversed ? 'line-through' : 'font-semibold'}`}>{inr(p.amount)}</span>
                  </div>
                  {p.reversed && (
                    <p className="text-xs text-[var(--color-danger-text)]">
                      Reversed{p.reversed.by ? ` by ${p.reversed.by}` : ''}: {p.reversed.reason}
                    </p>
                  )}
                  {canEdit && !p.reversed && live && typeof mode === 'string' && (
                    <button type="button" className="min-h-11 text-xs font-semibold text-[var(--color-danger-text)] underline underline-offset-2" onClick={() => setMode({ reverse: p.id })}>
                      Reverse this payment
                    </button>
                  )}
                  {typeof mode === 'object' && mode.reverse === p.id && (
                    <ReasonForm
                      question={`Reverse ${inr(p.amount)} paid on ${shortDay(p.date)}? It stays on record, struck through, and the bill owes it again.`}
                      action="Reverse it"
                      onCancel={() => setMode('view')}
                      onSubmit={async (reason) => {
                        const r = await post(`/api/vendor-os/bills/${b.id}/payments/${p.id}/reverse`, { reason });
                        if (!r.ok) return r.error;
                        setMode('view');
                        onChanged();
                        return null;
                      }}
                    />
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {canEdit && live && mode === 'view' && (
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm font-semibold">
          {b.standing.owed > 0 && (
            <Button size="small" onClick={() => setMode('pay')} className="min-h-11 px-4 text-sm">
              Record payment
            </Button>
          )}
          <button type="button" className="min-h-11 underline underline-offset-2" onClick={() => setMode('edit')}>
            Change
          </button>
          {b.paidAmount === 0 && (
            <button type="button" className="min-h-11 text-[var(--color-danger-text)] underline underline-offset-2" onClick={() => setMode('cancel')}>
              Cancel bill
            </button>
          )}
        </div>
      )}
      {mode === 'pay' && <PayForm bill={b} onDone={() => (setMode('view'), onChanged())} onCancel={() => setMode('view')} />}
      {mode === 'cancel' && (
        <ReasonForm
          question={`Cancel this ${inr(b.amount)} bill from ${b.supplier.name}? It stays on record, marked cancelled, and is no longer owed.`}
          action="Cancel bill"
          onCancel={() => setMode('view')}
          onSubmit={async (reason) => {
            const r = await post(`/api/vendor-os/bills/${b.id}/cancel`, { reason });
            if (!r.ok) return r.error;
            setMode('view');
            onChanged();
            return null;
          }}
        />
      )}
    </Card>
  );
}
