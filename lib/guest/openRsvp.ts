// The RSVP form on an invitation that everyone gets the same link to (30 Dec 2026). Pure. A guest is known by their mobile number, so
// answering again changes their answer. The guest types everyone who is coming, themselves included.
import { waNumber } from '@/lib/guest/invite';

export const OPEN_RSVP_MAX = 20; // adults or children on one reply
export const INVITATION_GUESTS_MAX = 5000; // guests on one event, so an abused link cannot fill the database

export interface OpenRsvpReply {
  name: string;
  phone: string; // with the country code, digits only
  status: 'ATTENDING' | 'NOT_ATTENDING';
  adults: number; // the guest included; 0 when not coming
  children: number;
}

export type OpenRsvpErrors = Partial<Record<'name' | 'phone' | 'coming' | 'adults' | 'children', string>>;

export function readOpenRsvp(input: Record<string, unknown>): { ok: true; value: OpenRsvpReply } | { ok: false; errors: OpenRsvpErrors } {
  const errors: OpenRsvpErrors = {};
  const name = typeof input.name === 'string' ? input.name.trim().replace(/\s+/g, ' ') : '';
  if (name.length < 2 || name.length > 120) errors.name = 'Please type your name';
  const phone = waNumber(typeof input.phone === 'string' ? input.phone : null);
  if (!phone) errors.phone = 'Please type your 10-digit mobile number';
  if (typeof input.coming !== 'boolean') errors.coming = 'Please choose yes or no';
  const count = (v: unknown, min: number) => { const n = Number(v); return v !== '' && v != null && Number.isInteger(n) && n >= min && n <= OPEN_RSVP_MAX ? n : null; };
  const adults = input.coming === true ? count(input.adults, 1) : 0;
  const children = input.coming === true ? count(input.children ?? 0, 0) : 0;
  if (adults === null) errors.adults = `Please type a number from 1 to ${OPEN_RSVP_MAX}`;
  if (children === null) errors.children = `Please type a number from 0 to ${OPEN_RSVP_MAX}`;
  if (Object.keys(errors).length || !phone || adults === null || children === null) return { ok: false, errors };
  return { ok: true, value: { name, phone, status: input.coming ? 'ATTENDING' : 'NOT_ATTENDING', adults, children } };
}

/** The invitation's short name, from what staff type or paste ("https://…/invitations/asha-ravi" → "asha-ravi"). */
export function invitationSlug(typed: unknown): string | null {
  if (typeof typed !== 'string') return null;
  const s = typed.trim().toLowerCase().replace(/^.*\/invitations\//, '').replace(/[?#].*$/, '').replace(/\/+$/, '');
  return /^[a-z0-9]+(-[a-z0-9]+)*$/.test(s) && s.length <= 80 ? s : null;
}

/** How a mobile number is shown and saved on a guest: Indian numbers as 10 digits, others with their country code. */
export const guestPhone = (n: string) => (/^91[6-9]\d{9}$/.test(n) ? n.slice(2) : `+${n}`);
