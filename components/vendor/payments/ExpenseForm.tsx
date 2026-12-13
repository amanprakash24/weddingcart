'use client';

import { useState } from 'react';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import Textarea from '@/components/ui/Textarea';
import { EXPENSE_CATEGORIES, EXPENSE_CATEGORY_LABELS, PAYMENT_METHODS, PAYMENT_METHOD_LABELS, istToday } from '@/lib/venue/expense';
import type { BookingOption, ExpenseView } from '@/services/venueExpense.service';

// Record an expense, or change one already recorded (Venue OS money-out, 13 Dec 2026). The amount is asked only when recording:
// once saved it never changes — a wrong amount is reversed and recorded again (the server and the database refuse it anyway).

type Errors = Partial<Record<string, string>>;

const OTHER = '__other';

export default function ExpenseForm({
  existing,
  suppliers,
  bookings,
  fixedSupplierId,
  onSaved,
  onCancel,
}: {
  existing?: ExpenseView;
  suppliers: { id: string; name: string }[];
  bookings: BookingOption[];
  fixedSupplierId?: string; // recording from a supplier's own page
  onSaved: (saved: ExpenseView) => void;
  onCancel: () => void;
}) {
  const startSupplier = existing ? (existing.supplier?.id ?? OTHER) : (fixedSupplierId ?? OTHER);
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(existing?.date ?? istToday(new Date()));
  const [category, setCategory] = useState<string>(existing?.category ?? '');
  const [supplierId, setSupplierId] = useState<string>(startSupplier);
  const [paidTo, setPaidTo] = useState(existing && !existing.supplier ? (existing.paidTo ?? '') : '');
  const [method, setMethod] = useState<string>(existing?.method ?? 'CASH');
  const [reference, setReference] = useState(existing?.reference ?? '');
  const [weddingId, setWeddingId] = useState(existing?.booking?.id ?? '');
  const [note, setNote] = useState(existing?.note ?? '');
  const [errors, setErrors] = useState<Errors>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // An archived supplier still shows on an entry that already names it.
  const supplierOptions = [...suppliers];
  if (existing?.supplier && !suppliers.some((s) => s.id === existing.supplier?.id)) supplierOptions.push(existing.supplier);
  const bookingOptions = [...bookings];
  if (existing?.booking && !bookings.some((b) => b.id === existing.booking?.id)) bookingOptions.push({ id: existing.booking.id, label: existing.booking.label, date: '' });

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setProblem(null);
    const body = {
      ...(existing ? {} : { amount }),
      date,
      category,
      method,
      supplierId: supplierId === OTHER ? null : supplierId,
      paidTo: supplierId === OTHER ? paidTo : null,
      reference,
      note,
      weddingId: weddingId || null,
    };
    try {
      const res = await fetch(existing ? `/api/vendor-os/expenses/${existing.id}` : '/api/vendor-os/expenses', {
        method: existing ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const json = await res.json().catch(() => ({}));
      if (json.success) {
        onSaved(json.data as ExpenseView);
        return;
      }
      setErrors(json.fieldErrors ?? {});
      setProblem(json.error ?? 'It could not be saved. Please try again.');
    } catch {
      setProblem('Could not connect — please check your connection.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={save} className="space-y-3" noValidate>
      <div className="grid gap-3 sm:grid-cols-2">
        {existing ? (
          <div>
            <p className="text-sm font-medium text-[var(--color-text-secondary)]">Amount</p>
            <p className="mt-1 text-base font-semibold tabular-nums">₹{existing.amount.toLocaleString('en-IN')}</p>
            <p className="text-xs text-[var(--color-text-muted)]">To correct the amount, reverse this entry and record it again.</p>
          </div>
        ) : (
          <Input label="Amount (₹)" inputMode="numeric" placeholder="12,500" value={amount} onChange={(e) => setAmount(e.target.value)} error={errors.amount} autoFocus />
        )}
        <Input label="Date paid" type="date" value={date} max={istToday(new Date())} onChange={(e) => setDate(e.target.value)} error={errors.date} />
      </div>

      <Select
        label="What it was for"
        placeholder="Pick one"
        value={category}
        onChange={(e) => setCategory(e.target.value)}
        options={EXPENSE_CATEGORIES.map((c) => ({ value: c, label: EXPENSE_CATEGORY_LABELS[c] }))}
        error={errors.category}
      />

      <div className="grid gap-3 sm:grid-cols-2">
        <Select
          label="Paid to"
          value={supplierId}
          onChange={(e) => setSupplierId(e.target.value)}
          disabled={!!fixedSupplierId && !existing}
          options={[...supplierOptions.map((s) => ({ value: s.id, label: s.name })), { value: OTHER, label: 'Someone else (type the name)' }]}
          error={errors.supplierId}
        />
        {supplierId === OTHER && <Input label="Their name (optional)" placeholder="Diesel pump, local shop…" value={paidTo} onChange={(e) => setPaidTo(e.target.value)} error={errors.paidTo} />}
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <Select label="How it was paid" value={method} onChange={(e) => setMethod(e.target.value)} options={PAYMENT_METHODS.map((m) => ({ value: m, label: PAYMENT_METHOD_LABELS[m] }))} error={errors.method} />
        <Input label="UTR / cheque number (optional)" value={reference} onChange={(e) => setReference(e.target.value)} error={errors.reference} />
      </div>

      <Select
        label="For which booking"
        value={weddingId}
        onChange={(e) => setWeddingId(e.target.value)}
        options={[{ value: '', label: 'Not for one booking (running cost)' }, ...bookingOptions.map((b) => ({ value: b.id, label: b.label }))]}
        helperText="Linking a cost to a booking puts it on that booking’s cost sheet."
        error={errors.weddingId}
      />

      <Textarea label="Note (optional)" rows={2} value={note} onChange={(e) => setNote(e.target.value)} error={errors.note} />

      {problem && (
        <p role="alert" className="text-sm text-[var(--color-danger-text)]">
          {problem}
        </p>
      )}

      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={saving} className="min-h-11">
          {saving ? 'Saving…' : existing ? 'Save changes' : 'Record expense'}
        </Button>
        <Button type="button" variant="outline" onClick={onCancel} className="min-h-11">
          Cancel
        </Button>
      </div>
    </form>
  );
}
