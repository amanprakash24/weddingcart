// A business's own details printed under its logo on invoices, receipts and quotations (19 Dec 2026): its address and email, next to
// the phone and GST number it already has. Pure, so the form and the server check the same way.
import { isValidGstin, normalizeGstin } from '@/lib/venue/profile';

export interface SellerDetails {
  gstin: string | null;
  address: string | null;
  email: string | null;
}
export type SellerDetailsErrors = Partial<Record<keyof SellerDetails, string>>;

const text = (v: unknown) => (typeof v === 'string' ? v : '').trim();
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function checkSellerDetails(raw: Record<string, unknown>): { ok: true; value: SellerDetails } | { ok: false; errors: SellerDetailsErrors } {
  const errors: SellerDetailsErrors = {};
  const gstin = normalizeGstin(raw.gstin);
  if (gstin && !isValidGstin(gstin)) errors.gstin = 'That is not a valid GST number — check it against the GST certificate, or leave it empty';
  // keep the lines as typed (an address is printed line by line), but no empty lines and no spaces at the ends
  const address = text(raw.address)
    .split(/\r?\n/)
    .map((l) => l.trim().replace(/\s+/g, ' '))
    .filter(Boolean)
    .join('\n');
  if (address.length > 400) errors.address = 'Please keep the address under 400 characters';
  const email = text(raw.email).toLowerCase();
  if (email && (!EMAIL.test(email) || email.length > 200)) errors.email = 'That does not look like an email address';
  if (Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, value: { gstin: gstin || null, address: address || null, email: email || null } };
}
