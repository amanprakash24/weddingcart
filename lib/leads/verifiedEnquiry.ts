import { EVENT_TYPES, BUDGET_OPTIONS } from '@/lib/plan/shortPlan';

// The "Check your date" page for one venue (app/check-date/[slug]), made for ad traffic (26 Dec 2026). Instagram's
// instant forms brought only fake or careless leads: the form fills itself in, so one tap sends a "lead". Here the family
// types the details and confirms their mobile with a 6-digit WhatsApp code, and only then is the enquiry saved
// (POST /api/enquiries/verified). Every saved lead is a real WhatsApp number that asked for a date.

export type DateCheck = {
  name: string;
  phone: string;
  eventType: string;
  date: string; // YYYY-MM-DD
  guests: string;
  budget: string; // a BUDGET_OPTIONS id, or '' for "not sure"
  message: string;
};

export type DateCheckField = 'name' | 'phone' | 'date' | 'guests';

export const DATE_CHECK_EVENT_TYPES = EVENT_TYPES;
export const DATE_CHECK_BUDGETS = BUDGET_OPTIONS;

/** A 10-digit Indian mobile (6–9 first), with any +91, spaces or dashes removed; null if it is not one. */
export function mobileDigits(input: string): string | null {
  const digits = input.replace(/\D/g, '').replace(/^(?:91|0)(?=\d{10}$)/, '');
  return /^[6-9]\d{9}$/.test(digits) ? digits : null;
}

export function checkDateCheck(form: DateCheck, today: string): Partial<Record<DateCheckField, string>> {
  const problems: Partial<Record<DateCheckField, string>> = {};
  if (!form.name.trim()) problems.name = 'Please enter your name.';
  else if (form.name.trim().length < 2) problems.name = 'Please enter your full name.';
  if (!mobileDigits(form.phone)) problems.phone = 'Please enter your 10-digit WhatsApp number.';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(form.date) || Number.isNaN(new Date(form.date).getTime())) problems.date = 'Please pick the date you want.';
  else if (form.date < today) problems.date = 'Please pick a date from today onwards.';
  const guests = Number(form.guests);
  if (!Number.isInteger(guests) || guests < 10) problems.guests = 'Please enter roughly how many guests (10 or more).';
  else if (guests > 10000) problems.guests = 'Please check the number of guests.';
  return problems;
}

/**
 * Where the visitor came from, read from the ad link's ?utm_source= (e.g. ?utm_source=instagram&utm_campaign=jan-dates).
 * Only known sources get a name; anything else is "Other link", so a made-up value cannot write odd text into the CRM.
 */
const SOURCES: Record<string, string> = {
  instagram: 'Instagram ad',
  ig: 'Instagram ad',
  facebook: 'Facebook ad',
  fb: 'Facebook ad',
  meta: 'Instagram/Facebook ad',
  google: 'Google ad',
  whatsapp: 'WhatsApp link',
  qr: 'QR card',
};

export function adSource(utmSource: string | null | undefined, utmCampaign: string | null | undefined): string {
  const key = (utmSource ?? '').trim().toLowerCase();
  const label = key ? (SOURCES[key] ?? 'Other link') : 'Website';
  // campaign names are the team's own (letters, digits, - and _ only, 40 characters at most)
  const campaign = (utmCampaign ?? '').trim().replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40);
  return campaign ? `${label} · ${campaign}` : label;
}

export function eventLabel(id: string): string {
  return DATE_CHECK_EVENT_TYPES.find((t) => t.id === id)?.label ?? 'Other event';
}

export function budgetLabel(id: string): string {
  return DATE_CHECK_BUDGETS.find((b) => b.id === id)?.label ?? 'Not sure yet';
}

/** The enquiry's message as the team (and the venue's CRM) reads it. */
export function dateCheckMessage(form: Pick<DateCheck, 'budget' | 'message'>, source: string): string {
  return [
    '✓ Mobile confirmed with a WhatsApp code',
    `Came from: ${source} (Check your date page)`,
    `Budget: ${budgetLabel(form.budget)}`,
    form.message.trim() ? `Note: ${form.message.trim()}` : '',
  ].filter(Boolean).join('\n');
}

/** The WhatsApp alert to Shaadi Shopping's own number when a confirmed enquiry arrives. */
export function dateCheckAlert(input: { venueName: string; name: string; phone: string; eventType: string; date: string; guests: number; budget: string; source: string }): string {
  const date = new Date(`${input.date}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  return (
    `✅ *Confirmed enquiry: ${input.venueName}*\n\n` +
    `• Name: ${input.name}\n` +
    `• WhatsApp: +91 ${input.phone} (confirmed with a code)\n` +
    `• Event: ${eventLabel(input.eventType)}\n` +
    `• Date: ${date}\n` +
    `• Guests: ${input.guests}\n` +
    `• Budget: ${budgetLabel(input.budget)}\n` +
    `• Came from: ${input.source}\n\n` +
    `_Call within 15 minutes. It is in the CRM inbox._`
  );
}
