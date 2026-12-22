import { EVENT_TYPES, planPhoneDigits } from '@/lib/plan/shortPlan';

// The short "tell us what you need" form on the landing and area pages (components/leads/QuickEnquiryForm.tsx).
// It saves a consultation in the CRM through the same public route as /plan (POST /api/consultations), so the
// team sees it with every other enquiry. Before 14 Dec 2026 these pages offered only WhatsApp and a phone
// number, and nothing reached the CRM unless the family wrote first.

export type QuickEnquiry = {
  name: string;
  phone: string;
  eventType: string;
  date: string; // YYYY-MM-DD, roughly is fine
  guests: string;
  place: string; // what they are looking at, e.g. "Danapur" or "Bodh Gaya"; may be blank
  message: string;
};

export type QuickField = 'name' | 'phone' | 'date' | 'guests';

export const QUICK_EVENT_TYPES = EVENT_TYPES;

export function checkQuickEnquiry(form: QuickEnquiry, today: string): Partial<Record<QuickField, string>> {
  const problems: Partial<Record<QuickField, string>> = {};
  if (!form.name.trim()) problems.name = 'Please enter your name.';
  if (!planPhoneDigits(form.phone)) problems.phone = 'Please enter a 10-digit mobile number.';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(form.date) || Number.isNaN(new Date(form.date).getTime())) problems.date = 'Please pick the date (roughly is fine).';
  else if (form.date < today) problems.date = 'Please pick a date from today onwards.';
  const guests = Number(form.guests);
  if (!Number.isInteger(guests) || guests < 1) problems.guests = 'Please enter roughly how many guests.';
  else if (guests > 100000) problems.guests = 'Please check the number of guests.';
  return problems;
}

/** The body for POST /api/consultations. `source` names the page, so the team knows where the family came from. */
export function quickEnquiryPayload(form: QuickEnquiry, source: { page: string; city: string; service: string }) {
  const lines = [
    `Looking for: ${source.service}`,
    form.place.trim() ? `Place: ${form.place.trim()}` : '',
    `From the page: ${source.page}`,
    form.message.trim(),
  ].filter(Boolean);
  return {
    name: form.name.trim(),
    phone: planPhoneDigits(form.phone) ?? form.phone.trim(),
    city: source.city,
    eventType: QUICK_EVENT_TYPES.some((t) => t.id === form.eventType) ? form.eventType : 'other',
    weddingDate: form.date,
    days: 1,
    guestCount: Number(form.guests),
    message: lines.join('\n'),
  };
}
