'use client';

import { useState } from 'react';
import { checkEnquiryForm, submitEnquiry } from '@/lib/enquiry/publicEnquiry';
import s from './venue.module.css';

// "Check your date" on the master venue page. Sends through the same enquiry flow as before (POST /api/enquiries via
// submitEnquiry, vendor looked up by slug), and only says "sent" when the server accepted it. It sits in the page's
// right-hand card (below the starting price) and keeps the same fields.
export default function VenueEnquiryCard({ slug, name, city }: { slug: string; name: string; city: string }) {
  const [form, setForm] = useState({ name: '', phone: '', eventDate: '', guestCount: '', eventType: 'wedding' });
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [error, setError] = useState('');
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm({ ...form, [k]: e.target.value });

  async function send(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    const problem = checkEnquiryForm(form);
    if (problem) return setError(problem);
    if (!form.name.trim()) return setError('Please enter your name.');
    setState('sending');
    const result = await submitEnquiry({
      vendorId: slug,
      vendorName: name,
      vendorCategory: 'venue',
      name: form.name.trim(),
      phone: form.phone,
      email: '',
      city,
      eventDate: form.eventDate,
      guestCount: form.guestCount,
      eventType: form.eventType,
      message: '',
    });
    if (!result.ok) {
      setState('idle');
      return setError(result.message);
    }
    setState('sent');
    const w = window as unknown as { gtag?: (...args: unknown[]) => void };
    w.gtag?.('event', 'generate_lead', { event_category: 'Enquiry', vendor_name: name, vendor_category: 'venue', vendor_city: city, event_type: form.eventType });
  }

  if (state === 'sent') {
    return (
      <div className={s.enqSide} role="status">
        <p className={`${s.serif} ${s.enqMsg}`} style={{ fontSize: 24, lineHeight: 1.2 }}>Thank you. Your Wedding Expert will call you about {name}.</p>
      </div>
    );
  }

  return (
    <form className={s.enqSide} onSubmit={send} noValidate aria-label={`Check your date at ${name}`}>
      <label className={s.full}>Your name<input value={form.name} onChange={set('name')} autoComplete="name" required /></label>
      <label className={s.full}>Mobile<input type="tel" inputMode="numeric" value={form.phone} onChange={set('phone')} placeholder="10 digits" autoComplete="tel-national" required /></label>
      <label>Event date<input type="date" value={form.eventDate} onChange={set('eventDate')} required /></label>
      <label>Guests<input inputMode="numeric" value={form.guestCount} onChange={(e) => setForm({ ...form, guestCount: e.target.value.replace(/\D/g, '') })} placeholder="e.g. 300" /></label>
      <label className={s.full}>Function
        <select value={form.eventType} onChange={set('eventType')}>
          <option value="wedding">Wedding</option>
          <option value="reception">Reception</option>
          <option value="engagement">Engagement</option>
          <option value="other">Other</option>
        </select>
      </label>
      <button type="submit" className={`${s.btnPrimary} ${s.full}`} disabled={state === 'sending'}>{state === 'sending' ? 'Sending…' : 'Check availability and price'}</button>
      {error && <p className={s.enqMsg} role="alert" style={{ color: '#A12A2A' }}>{error}</p>}
    </form>
  );
}
