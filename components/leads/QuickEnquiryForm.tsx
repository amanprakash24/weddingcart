'use client';

import { useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { checkQuickEnquiry, quickEnquiryPayload, QUICK_EVENT_TYPES, type QuickEnquiry, type QuickField } from '@/lib/leads/quickEnquiry';
import { trackConsultationLeadConversion } from '@/lib/analytics/googleAds';
import { SHAADI_PHONE, SHAADI_PHONE_DISPLAY } from '@/lib/shaadiContact';

// A short form on the landing and area pages: six details, and it lands in the CRM as a consultation
// (lib/leads/quickEnquiry.ts). Shown in place of "WhatsApp us" only, so a family who will not message first
// can still ask.
export function QuickEnquiryForm({
  page,
  service,
  city = 'Patna',
  defaultEventType = 'wedding',
  placeLabel = 'Area or place you like (optional)',
  defaultPlace = '',
  heading = 'Tell us what you need — we call you back',
}: {
  page: string;
  service: string;
  city?: string;
  defaultEventType?: string;
  placeLabel?: string;
  defaultPlace?: string;
  heading?: string;
}) {
  const [form, setForm] = useState<QuickEnquiry>({ name: '', phone: '', eventType: defaultEventType, date: '', guests: '', place: defaultPlace, message: '' });
  const [errors, setErrors] = useState<Partial<Record<QuickField, string>>>({});
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [sendError, setSendError] = useState('');
  // India's date (UTC + 5:30), read once
  const [today] = useState(() => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10));
  const set = (key: keyof QuickEnquiry) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSendError('');
    const problems = checkQuickEnquiry(form, today);
    setErrors(problems);
    if (Object.keys(problems).length > 0) return;
    setSending(true);
    try {
      const res = await fetch('/api/consultations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(quickEnquiryPayload(form, { page, city, service })),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) throw new Error();
      setSent(true);
      trackConsultationLeadConversion();
    } catch {
      setSendError(`We could not send your details. Please try again, or call us on ${SHAADI_PHONE_DISPLAY}.`);
    } finally {
      setSending(false);
    }
  };

  const field = 'mt-1 block w-full rounded-xl border border-[#C5A46D]/35 bg-white px-3 py-3 text-[15px] text-[#2A1F1B] outline-none focus:border-[#7A1238] focus:ring-2 focus:ring-[#7A1238]/15';
  const err = (key: QuickField) => (errors[key] ? <p id={`qe-${key}-error`} role="alert" className="mt-1 text-[13px] font-medium text-[#B42318]">{errors[key]}</p> : null);
  const aria = (key: QuickField) => ({ 'aria-invalid': !!errors[key], 'aria-describedby': errors[key] ? `qe-${key}-error` : undefined });

  if (sent) {
    return (
      <div className="rounded-2xl border border-[#C5A46D]/30 bg-white p-6 text-center shadow-sm" role="status">
        <CheckCircle2 className="mx-auto h-10 w-10 text-[#1F7A4D]" />
        <p className="mt-3 text-lg font-bold text-[#2A1F1B]">Thank you, {form.name.trim().split(' ')[0]}!</p>
        <p className="mt-1 text-sm text-[#6B5B4D]">Our Wedding Expert will call you on {form.phone} soon. In a hurry? Call <a className="font-semibold text-[#7A1238] underline" href={`tel:${SHAADI_PHONE}`}>{SHAADI_PHONE_DISPLAY}</a>.</p>
      </div>
    );
  }

  return (
    <form onSubmit={submit} noValidate className="rounded-2xl border border-[#C5A46D]/30 bg-white p-5 shadow-sm sm:p-6" aria-label={heading}>
      <h2 className="text-xl font-bold text-[#2A1F1B]" style={{ fontFamily: 'var(--font-playfair, serif)' }}>{heading}</h2>
      <p className="mt-1 text-sm text-[#6B5B4D]">Free for families. No spam — one call from our team.</p>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <label className="block text-sm font-medium text-[#2A1F1B]">Your name
          <input autoComplete="name" maxLength={100} value={form.name} onChange={set('name')} className={field} {...aria('name')} />
          {err('name')}
        </label>
        <label className="block text-sm font-medium text-[#2A1F1B]">Mobile number
          <input type="tel" inputMode="numeric" autoComplete="tel" maxLength={16} value={form.phone} onChange={set('phone')} className={field} {...aria('phone')} />
          {err('phone')}
        </label>
        <label className="block text-sm font-medium text-[#2A1F1B]">What is the event?
          <select value={form.eventType} onChange={set('eventType')} className={field}>
            {QUICK_EVENT_TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
          </select>
        </label>
        <label className="block text-sm font-medium text-[#2A1F1B]">Date (roughly is fine)
          <input type="date" min={today} value={form.date} onChange={set('date')} className={field} {...aria('date')} />
          {err('date')}
        </label>
        <label className="block text-sm font-medium text-[#2A1F1B]">Guests (about)
          <input type="number" inputMode="numeric" min={1} max={100000} value={form.guests} onChange={set('guests')} className={field} {...aria('guests')} />
          {err('guests')}
        </label>
        <label className="block text-sm font-medium text-[#2A1F1B]">{placeLabel}
          <input maxLength={100} value={form.place} onChange={set('place')} className={field} />
        </label>
        <label className="block text-sm font-medium text-[#2A1F1B] sm:col-span-2">Anything else? (optional)
          <textarea rows={2} maxLength={1000} value={form.message} onChange={set('message')} className={field} />
        </label>
      </div>
      {sendError && <p role="alert" className="mt-3 text-sm font-medium text-[#B42318]">{sendError}</p>}
      <button type="submit" disabled={sending} className="mt-4 min-h-[52px] w-full rounded-xl bg-[#7A1238] text-base font-bold text-white transition-colors hover:bg-[#5A0D29] disabled:opacity-60">
        {sending ? 'Sending…' : 'Get a free call back'}
      </button>
    </form>
  );
}
