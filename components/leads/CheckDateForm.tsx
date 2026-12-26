'use client';

import { useEffect, useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { checkDateCheck, mobileDigits, DATE_CHECK_BUDGETS, DATE_CHECK_EVENT_TYPES, type DateCheck, type DateCheckField } from '@/lib/leads/verifiedEnquiry';
import { trackConsultationLeadConversion } from '@/lib/analytics/googleAds';
import { SHAADI_PHONE, SHAADI_PHONE_DISPLAY, shaadiWhatsAppLink } from '@/lib/shaadiContact';

// The form on "Check your date" (app/check-date/[slug]). Two steps: the details, then the 6-digit code WhatsApp sends to
// the mobile. Nothing is saved until the code is right (services/verifiedEnquiry.service.ts).
type Step = 'details' | 'code' | 'done';

export function CheckDateForm({ venueSlug, venueName }: { venueSlug: string; venueName: string }) {
  const [form, setForm] = useState<DateCheck>({ name: '', phone: '', eventType: 'wedding', date: '', guests: '', budget: '', message: '' });
  const [errors, setErrors] = useState<Partial<Record<DateCheckField, string>>>({});
  const [step, setStep] = useState<Step>('details');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [devCode, setDevCode] = useState('');
  const [wait, setWait] = useState(0);
  // India's date (UTC + 5:30), read once
  const [today] = useState(() => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10));

  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  const set = (key: keyof DateCheck) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));

  const sendCode = async () => {
    setProblem('');
    setBusy(true);
    try {
      const res = await fetch('/api/otp/send', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone: mobileDigits(form.phone) }) });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        setProblem(data?.message || `We could not send the code. Please try again, or call us on ${SHAADI_PHONE_DISPLAY}.`);
        if (res.status === 429 && /wait/i.test(data?.message ?? '')) setStep('code');
        return;
      }
      setDevCode(typeof data.devCode === 'string' ? data.devCode : '');
      setStep('code');
      setWait(60);
    } catch {
      setProblem(`We could not send the code. Please try again, or call us on ${SHAADI_PHONE_DISPLAY}.`);
    } finally {
      setBusy(false);
    }
  };

  const submitDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    const p = checkDateCheck(form, today);
    setErrors(p);
    if (Object.keys(p).length > 0) return;
    await sendCode();
  };

  const submitCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setProblem('');
    if (!/^\d{6}$/.test(code)) { setProblem('Please enter the 6-digit code from WhatsApp.'); return; }
    setBusy(true);
    try {
      const params = new URLSearchParams(window.location.search);
      const res = await fetch('/api/enquiries/verified', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...form, code, venueSlug, utmSource: params.get('utm_source'), utmCampaign: params.get('utm_campaign') }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        setProblem(data?.error || `We could not send your enquiry. Please try again, or call us on ${SHAADI_PHONE_DISPLAY}.`);
        return;
      }
      setStep('done');
      trackConsultationLeadConversion();
    } catch {
      setProblem(`We could not send your enquiry. Please try again, or call us on ${SHAADI_PHONE_DISPLAY}.`);
    } finally {
      setBusy(false);
    }
  };

  const field = 'mt-1 block w-full rounded-xl border border-[#C5A46D]/35 bg-white px-3 py-3 text-[15px] text-[#2A1F1B] outline-none focus:border-[#7A1238] focus:ring-2 focus:ring-[#7A1238]/15';
  const err = (key: DateCheckField) => (errors[key] ? <p id={`cd-${key}-error`} role="alert" className="mt-1 text-[13px] font-medium text-[#B42318]">{errors[key]}</p> : null);
  const aria = (key: DateCheckField) => ({ 'aria-invalid': !!errors[key], 'aria-describedby': errors[key] ? `cd-${key}-error` : undefined });
  const card = 'rounded-2xl border border-[#C5A46D]/30 bg-white p-5 shadow-sm sm:p-6';
  const button = 'mt-4 min-h-[52px] w-full rounded-xl bg-[#7A1238] text-base font-bold text-white transition-colors hover:bg-[#5A0D29] disabled:opacity-60';

  if (step === 'done') {
    const first = form.name.trim().split(' ')[0];
    return (
      <div className={`${card} text-center`} role="status">
        <CheckCircle2 className="mx-auto h-10 w-10 text-[#1F7A4D]" />
        <p className="mt-3 text-lg font-bold text-[#2A1F1B]">Thank you, {first}! Your enquiry is with us.</p>
        <p className="mt-1 text-sm text-[#6B5B4D]">Our team will call you on +91 {mobileDigits(form.phone)} with the free dates at {venueName}.</p>
        <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:justify-center">
          <a className="rounded-xl bg-[#1F7A4D] px-4 py-3 text-sm font-bold text-white" href={shaadiWhatsAppLink(`Hi, I just sent an enquiry for ${venueName}. My name is ${first}.`)}>Chat on WhatsApp now</a>
          <a className="rounded-xl border border-[#7A1238] px-4 py-3 text-sm font-bold text-[#7A1238]" href={`tel:${SHAADI_PHONE}`}>Call {SHAADI_PHONE_DISPLAY}</a>
        </div>
      </div>
    );
  }

  if (step === 'code') {
    return (
      <form onSubmit={submitCode} noValidate className={card} aria-label="Confirm your WhatsApp number">
        <h2 className="text-xl font-bold text-[#2A1F1B]" style={{ fontFamily: 'var(--font-playfair, serif)' }}>Enter the code from WhatsApp</h2>
        <p className="mt-1 text-sm text-[#6B5B4D]">We sent a 6-digit code to <strong>+91 {mobileDigits(form.phone)}</strong> on WhatsApp.</p>
        {devCode && <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">Test mode (WhatsApp not set up here): the code is <strong>{devCode}</strong></p>}
        <label className="mt-4 block text-sm font-medium text-[#2A1F1B]">6-digit code
          <input
            inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} autoFocus
            onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
            className={`${field} text-center text-2xl tracking-[0.5em]`}
          />
        </label>
        {problem && <p role="alert" className="mt-3 text-sm font-medium text-[#B42318]">{problem}</p>}
        <button type="submit" disabled={busy} className={button}>{busy ? 'Checking…' : 'Confirm and send my enquiry'}</button>
        <div className="mt-3 flex items-center justify-between text-sm">
          <button type="button" className="font-semibold text-[#7A1238] underline" onClick={() => { setStep('details'); setCode(''); setProblem(''); }}>Change number</button>
          <button type="button" disabled={wait > 0 || busy} className="font-semibold text-[#7A1238] underline disabled:text-[#6B5B4D] disabled:no-underline" onClick={sendCode}>
            {wait > 0 ? `Send again in ${wait}s` : 'Send the code again'}
          </button>
        </div>
      </form>
    );
  }

  return (
    <form onSubmit={submitDetails} noValidate className={card} aria-label={`Check your date at ${venueName}`}>
      <h2 className="text-xl font-bold text-[#2A1F1B]" style={{ fontFamily: 'var(--font-playfair, serif)' }}>Is your date free?</h2>
      <p className="mt-1 text-sm text-[#6B5B4D]">Free to ask. We confirm your number on WhatsApp, then call you.</p>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <label className="block text-sm font-medium text-[#2A1F1B]">Your name
          <input autoComplete="name" maxLength={100} value={form.name} onChange={set('name')} className={field} {...aria('name')} />
          {err('name')}
        </label>
        <label className="block text-sm font-medium text-[#2A1F1B]">WhatsApp number
          <input type="tel" inputMode="numeric" autoComplete="tel" maxLength={16} value={form.phone} onChange={set('phone')} className={field} {...aria('phone')} />
          {err('phone')}
        </label>
        <label className="block text-sm font-medium text-[#2A1F1B]">Event
          <select value={form.eventType} onChange={set('eventType')} className={field}>
            {DATE_CHECK_EVENT_TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
          </select>
        </label>
        <label className="block text-sm font-medium text-[#2A1F1B]">Date you want
          <input type="date" min={today} value={form.date} onChange={set('date')} className={field} {...aria('date')} />
          {err('date')}
        </label>
        <label className="block text-sm font-medium text-[#2A1F1B]">Guests (about)
          <input type="number" inputMode="numeric" min={10} max={10000} value={form.guests} onChange={set('guests')} className={field} {...aria('guests')} />
          {err('guests')}
        </label>
        <label className="block text-sm font-medium text-[#2A1F1B]">Total budget
          <select value={form.budget} onChange={set('budget')} className={field}>
            <option value="">Not sure yet</option>
            {DATE_CHECK_BUDGETS.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}
          </select>
        </label>
        <label className="block text-sm font-medium text-[#2A1F1B] sm:col-span-2">Anything else? (optional)
          <textarea rows={2} maxLength={1000} value={form.message} onChange={set('message')} className={field} />
        </label>
      </div>
      {problem && <p role="alert" className="mt-3 text-sm font-medium text-[#B42318]">{problem}</p>}
      <button type="submit" disabled={busy} className={button}>{busy ? 'Sending code…' : 'Send code on WhatsApp'}</button>
    </form>
  );
}
