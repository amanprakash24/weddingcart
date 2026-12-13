'use client';

import { useState } from 'react';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import Textarea from '@/components/ui/Textarea';
import { EXPENSE_CATEGORIES, EXPENSE_CATEGORY_LABELS, istToday } from '@/lib/venue/expense';
import type { BookingOption } from '@/services/venueExpense.service';
import type { BillView } from '@/services/venueBill.service';

// Record a supplier bill, or change one (Venue OS money-out, step 2). GST is typed by hand from the bill — it is part of the total,
// and nothing is worked out from it. Once anything is paid, the supplier stays and the total cannot go below what is paid.

export default function BillForm({
  existing,
  suppliers,
  bookings,
  fixedSupplierId,
  onSaved,
  onCancel,
}: {
  existing?: BillView;
  suppliers: { id: string; name: string }[];
  bookings: BookingOption[];
  fixedSupplierId?: string;
  onSaved: (saved: BillView) => void;
  onCancel: () => void;
}) {
  const [supplierId, setSupplierId] = useState(existing?.supplier.id ?? fixedSupplierId ?? '');
  const [billNumber, setBillNumber] = useState(existing?.billNumber ?? '');
  const [billDate, setBillDate] = useState(existing?.billDate ?? istToday(new Date()));
  const [dueDate, setDueDate] = useState(existing?.dueDate ?? '');
  const [amount, setAmount] = useState(existing ? String(existing.amount) : '');
  const [gstAmount, setGstAmount] = useState(existing?.gstAmount != null ? String(existing.gstAmount) : '');
  const [category, setCategory] = useState<string>(existing?.category ?? '');
  const [weddingId, setWeddingId] = useState(existing?.booking?.id ?? '');
  const [note, setNote] = useState(existing?.note ?? '');
  const [errors, setErrors] = useState<Partial<Record<string, string>>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const supplierOptions = [...suppliers];
  if (existing && !suppliers.some((s) => s.id === existing.supplier.id)) supplierOptions.push({ id: existing.supplier.id, name: existing.supplier.name });
  const bookingOptions = [...bookings];
  if (existing?.booking && !bookings.some((b) => b.id === existing.booking?.id)) bookingOptions.push({ id: existing.booking.id, label: existing.booking.label, date: '' });
  const supplierLocked = (!!fixedSupplierId && !existing) || (!!existing && existing.paidAmount > 0);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setProblem(null);
    try {
      const res = await fetch(existing ? `/api/vendor-os/bills/${existing.id}` : '/api/vendor-os/bills', {
        method: existing ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ supplierId, billNumber, billDate, dueDate: dueDate || null, amount, gstAmount, category, weddingId: weddingId || null, note }),
      });
      const json = await res.json().catch(() => ({}));
      if (json.success) {
        onSaved(json.data as BillView);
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
      {supplierOptions.length === 0 && !existing ? (
        <p className="rounded-lg bg-[var(--color-bg-surface-muted)] p-3 text-sm">
          Add the supplier first (Money → Suppliers), then record their bill.
        </p>
      ) : (
        <Select
          label="Supplier"
          placeholder="Pick the supplier"
          value={supplierId}
          disabled={supplierLocked}
          onChange={(e) => setSupplierId(e.target.value)}
          options={supplierOptions.map((s) => ({ value: s.id, label: s.name }))}
          helperText={existing && existing.paidAmount > 0 ? 'Payments are recorded on this bill, so its supplier stays.' : undefined}
          error={errors.supplierId}
        />
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <Input label="Total on the bill (₹, GST included)" inputMode="numeric" placeholder="11,800" value={amount} onChange={(e) => setAmount(e.target.value)} error={errors.amount} />
        <Input label="GST in that total (₹, optional)" inputMode="numeric" placeholder="1,800" value={gstAmount} onChange={(e) => setGstAmount(e.target.value)} error={errors.gstAmount} />
        <Input label="Bill date" type="date" value={billDate} max={istToday(new Date())} onChange={(e) => setBillDate(e.target.value)} error={errors.billDate} />
        <Input label="Pay by (optional)" type="date" value={dueDate} min={billDate} onChange={(e) => setDueDate(e.target.value)} error={errors.dueDate} />
        <Input label="Their bill number (optional)" value={billNumber} onChange={(e) => setBillNumber(e.target.value)} error={errors.billNumber} />
        <Select
          label="What it was for"
          placeholder="Pick one"
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          options={EXPENSE_CATEGORIES.map((c) => ({ value: c, label: EXPENSE_CATEGORY_LABELS[c] }))}
          error={errors.category}
        />
      </div>
      <Select
        label="For which booking"
        value={weddingId}
        onChange={(e) => setWeddingId(e.target.value)}
        options={[{ value: '', label: 'Not for one booking (running cost)' }, ...bookingOptions.map((b) => ({ value: b.id, label: b.label }))]}
        helperText="Linking a bill to a booking puts it on that booking’s cost sheet."
        error={errors.weddingId}
      />
      <Textarea label="Note (optional)" rows={2} value={note} onChange={(e) => setNote(e.target.value)} error={errors.note} />
      {problem && (
        <p role="alert" className="text-sm text-[var(--color-danger-text)]">
          {problem}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={saving || (supplierOptions.length === 0 && !existing)} className="min-h-11">
          {saving ? 'Saving…' : existing ? 'Save changes' : 'Record bill'}
        </Button>
        <Button type="button" variant="outline" onClick={onCancel} className="min-h-11">
          Cancel
        </Button>
      </div>
    </form>
  );
}
