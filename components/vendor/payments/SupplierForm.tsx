'use client';

import { useState } from 'react';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Textarea from '@/components/ui/Textarea';
import type { SupplierView } from '@/services/venueExpense.service';

// Add a supplier of the business's own, or change one (Venue OS money-out, 13 Dec 2026).
export default function SupplierForm({ existing, onSaved, onCancel }: { existing?: SupplierView; onSaved: (id: string) => void; onCancel: () => void }) {
  const [name, setName] = useState(existing?.name ?? '');
  const [phone, setPhone] = useState(existing?.phone ?? '');
  const [supplies, setSupplies] = useState(existing?.supplies ?? '');
  const [gstin, setGstin] = useState(existing?.gstin ?? '');
  const [notes, setNotes] = useState(existing?.notes ?? '');
  const [errors, setErrors] = useState<Partial<Record<string, string>>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setProblem(null);
    try {
      const res = await fetch(existing ? `/api/vendor-os/suppliers/${existing.id}` : '/api/vendor-os/suppliers', {
        method: existing ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, phone, supplies, gstin, notes }),
      });
      const json = await res.json().catch(() => ({}));
      if (json.success) {
        onSaved(json.data.id);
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
        <Input label="Name" placeholder="Gupta Flowers" value={name} onChange={(e) => setName(e.target.value)} error={errors.name} autoFocus={!existing} />
        <Input label="What they supply (optional)" placeholder="Flowers, tent, lights…" value={supplies} onChange={(e) => setSupplies(e.target.value)} error={errors.supplies} />
        <Input label="Mobile (optional)" inputMode="tel" placeholder="98765 43210" value={phone} onChange={(e) => setPhone(e.target.value)} error={errors.phone} />
        <Input label="GST number (optional)" value={gstin} onChange={(e) => setGstin(e.target.value)} error={errors.gstin} />
      </div>
      <Textarea label="Notes (optional)" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} error={errors.notes} />
      {problem && (
        <p role="alert" className="text-sm text-[var(--color-danger-text)]">
          {problem}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={saving} className="min-h-11">
          {saving ? 'Saving…' : existing ? 'Save changes' : 'Add supplier'}
        </Button>
        <Button type="button" variant="outline" onClick={onCancel} className="min-h-11">
          Cancel
        </Button>
      </div>
    </form>
  );
}
