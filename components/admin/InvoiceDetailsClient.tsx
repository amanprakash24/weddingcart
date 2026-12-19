'use client';

import { useEffect, useState } from 'react';
import type { SellerDetails, SellerDetailsErrors } from '@/lib/invoice/sellerDetails';

// Shaadi Shopping's invoice details (19 Dec 2026): what prints under the logo on every invoice, receipt and quotation.
const field = 'w-full rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sm text-gray-900 focus:border-gray-900 focus:outline-none';

export default function InvoiceDetailsClient() {
  const [form, setForm] = useState({ gstin: '', address: '', email: '' });
  const [loaded, setLoaded] = useState<SellerDetails | null>(null);
  const [errors, setErrors] = useState<SellerDetailsErrors>({});
  const [message, setMessage] = useState<{ text: string; bad: boolean } | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    fetch('/api/admin/invoice-details', { cache: 'no-store' })
      .then((r) => r.json())
      .then((b) => {
        if (!b.success) return setMessage({ text: b.error ?? 'Could not load. Please try again.', bad: true });
        setLoaded(b.data);
        setForm({ gstin: b.data.gstin ?? '', address: b.data.address ?? '', email: b.data.email ?? '' });
      })
      .catch(() => setMessage({ text: 'Could not connect — please check your connection.', bad: true }));
  }, []);

  const save = async () => {
    setSaving(true);
    setMessage(null);
    try {
      const res = await fetch('/api/admin/invoice-details', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(form) });
      const b = await res.json().catch(() => ({}));
      if (res.ok && b.success) {
        setLoaded(b.data);
        setForm({ gstin: b.data.gstin ?? '', address: b.data.address ?? '', email: b.data.email ?? '' });
        setErrors({});
        setMessage({ text: 'Saved. Every invoice, receipt and quotation printed from now on shows these details.', bad: false });
      } else {
        setErrors(b.fieldErrors ?? {});
        setMessage({ text: b.error ?? 'Could not save. Please try again.', bad: true });
      }
    } catch {
      setMessage({ text: 'Could not connect — please try again.', bad: true });
    } finally {
      setSaving(false);
    }
  };

  const unchanged = loaded !== null && form.gstin === (loaded.gstin ?? '') && form.address.trim() === (loaded.address ?? '') && form.email.trim() === (loaded.email ?? '');
  return (
    <div className="max-w-xl px-4 py-6 md:px-8">
      <h1 className="text-xl font-bold text-gray-900">Invoice details</h1>
      <p className="mt-1 text-sm text-gray-600">Printed under the Shaadi Shopping logo on every invoice, payment receipt and quotation. All three are optional.</p>
      <div className="mt-5 space-y-4 rounded-2xl border border-gray-200 bg-white p-5">
        <label className="block text-sm font-medium text-gray-800">
          GST number
          <input value={form.gstin} onChange={(e) => setForm({ ...form, gstin: e.target.value.toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, 15) })} placeholder="15 characters, e.g. 10ABCDE1234F1Z5" className={`${field} mt-1 tracking-wider`} aria-invalid={Boolean(errors.gstin)} />
          <span className={`mt-1 block text-xs ${errors.gstin ? 'text-red-600' : 'text-gray-500'}`}>{errors.gstin ?? 'Needed only on invoices that charge GST.'}</span>
        </label>
        <label className="block text-sm font-medium text-gray-800">
          Address
          <textarea rows={3} value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} maxLength={400} placeholder={'e.g. 2nd floor, Boring Road\nPatna 800001'} className={`${field} mt-1`} aria-invalid={Boolean(errors.address)} />
          {errors.address && <span className="mt-1 block text-xs text-red-600">{errors.address}</span>}
        </label>
        <label className="block text-sm font-medium text-gray-800">
          Email
          <input type="email" inputMode="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} maxLength={200} placeholder="e.g. care@shaadishopping.com" className={`${field} mt-1`} aria-invalid={Boolean(errors.email)} />
          {errors.email && <span className="mt-1 block text-xs text-red-600">{errors.email}</span>}
        </label>
        {message && <p role={message.bad ? 'alert' : 'status'} className={`text-sm ${message.bad ? 'text-red-600' : 'text-emerald-700'}`}>{message.text}</p>}
        <button type="button" onClick={save} disabled={saving || loaded === null || unchanged} className="min-h-11 rounded-lg bg-gray-900 px-5 text-sm font-semibold text-white disabled:opacity-40">
          {saving ? 'Saving…' : 'Save'}
        </button>
      </div>
    </div>
  );
}
