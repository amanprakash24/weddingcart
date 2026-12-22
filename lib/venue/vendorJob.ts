// A venue books a Vivah OS vendor for one of its own events (venue → vendor jobs, step 1, 22 Dec 2026). Pure and browser-safe: the
// form and the server share these rules; services/venueVendorJob.service.ts loads and writes.
//
// What the venue fills in: the vendor (one with a Vivah OS login), the function (or none: for the whole event), what the service is,
// and the ONE fixed amount the venue pays them. Optional: what the venue charges its own customer for it, kept private to the venue
// (the vendor never sees it). No commission: Shaadi Shopping takes nothing from work a venue arranges (decision 3).

import { EXPENSE_LIMITS, rupees } from './expense';

export const VENDOR_JOB_LIMITS = { serviceMax: 60, descriptionMax: 200, reasonMin: 3, reasonMax: 300 } as const;

// Quick picks for "what is the service"; anything else can be typed.
export const VENDOR_JOB_SERVICES = ['Photography', 'Videography', 'DJ', 'Band', 'Decoration', 'Mehendi', 'Makeup', 'Catering', 'Tent and lights', 'Pandit', 'Other'] as const;

export interface VendorJobInput {
  vendorId?: unknown;
  weddingEventId?: unknown; // '' / null = the whole event, not one function
  service?: unknown;
  description?: unknown;
  pay?: unknown; // what the venue pays the vendor
  charge?: unknown; // optional: what the venue charges its customer for it
}

export interface VendorJob {
  vendorId: string;
  weddingEventId: string | null;
  service: string;
  description: string | null;
  pay: number;
  charge: number | null;
}

export type VendorJobErrors = Partial<Record<'vendorId' | 'service' | 'description' | 'pay' | 'charge', string>>;

const text = (v: unknown) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '');
const blank = (v: unknown) => v === undefined || v === null || (typeof v === 'string' && v.trim() === '');

export function checkVendorJob(input: VendorJobInput): { ok: true; value: VendorJob } | { ok: false; errors: VendorJobErrors } {
  const errors: VendorJobErrors = {};
  const vendorId = text(input.vendorId);
  if (!vendorId) errors.vendorId = 'Choose the vendor';
  const service = text(input.service);
  if (!service) errors.service = 'Say what the service is — for example Photography';
  else if (service.length > VENDOR_JOB_LIMITS.serviceMax) errors.service = `Keep it under ${VENDOR_JOB_LIMITS.serviceMax} characters`;
  const description = text(input.description);
  if (description.length > VENDOR_JOB_LIMITS.descriptionMax) errors.description = `Keep it under ${VENDOR_JOB_LIMITS.descriptionMax} characters`;

  const pay = blank(input.pay) ? null : rupees(input.pay);
  if (blank(input.pay)) errors.pay = 'Enter what you pay the vendor';
  else if (pay === null || pay <= 0) errors.pay = 'Whole rupees, more than 0';
  else if (pay > EXPENSE_LIMITS.maxAmount) errors.pay = 'This looks too large — please check it';

  const charge = blank(input.charge) ? null : rupees(input.charge);
  if (!blank(input.charge)) {
    if (charge === null || charge <= 0) errors.charge = 'Whole rupees, more than 0 — or leave it blank';
    else if (charge > EXPENSE_LIMITS.maxAmount) errors.charge = 'This looks too large — please check it';
  }

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  const eventId = text(input.weddingEventId);
  return { ok: true, value: { vendorId, weddingEventId: eventId || null, service, description: description || null, pay: pay as number, charge } };
}

export function checkCancelReason(reason: unknown): { ok: true; value: string } | { ok: false; error: string } {
  const r = text(reason);
  if (r.length < VENDOR_JOB_LIMITS.reasonMin) return { ok: false, error: 'Say why — the vendor is told the job is cancelled' };
  if (r.length > VENDOR_JOB_LIMITS.reasonMax) return { ok: false, error: `Keep the reason under ${VENDOR_JOB_LIMITS.reasonMax} characters` };
  return { ok: true, value: r };
}

// Where a job stands, in the venue's words.
export type JobStanding = 'WAITING' | 'CONFIRMED' | 'DONE_BY_VENDOR' | 'COMPLETED' | 'DECLINED' | 'CANCELLED';

export const JOB_STANDING_WORDS: Record<JobStanding, string> = {
  WAITING: 'Waiting for the vendor to confirm',
  CONFIRMED: 'Confirmed',
  DONE_BY_VENDOR: 'Vendor says the work is done',
  COMPLETED: 'Completed',
  DECLINED: 'The vendor can’t do it',
  CANCELLED: 'Cancelled',
};

export function jobStanding(status: string, vendorDone: boolean): JobStanding {
  if (status === 'PENDING_VENDOR_CONFIRMATION') return 'WAITING';
  if (status === 'CONFIRMED') return vendorDone ? 'DONE_BY_VENDOR' : 'CONFIRMED';
  if (status === 'COMPLETED') return 'COMPLETED';
  if (status === 'DECLINED') return 'DECLINED';
  return 'CANCELLED';
}

// A job is a cost of the event once the vendor has confirmed it (or finished it): what the venue pays now (the work order's amount
// with its adjustments) and what it has paid. Waiting, declined and cancelled jobs cost nothing — except what was already paid on one.
export function jobCost(j: { status: string; payable: number | null; paid: number }): { cost: number; paid: number; owed: number } {
  const live = j.status === 'CONFIRMED' || j.status === 'COMPLETED';
  const cost = live ? Math.max(j.payable ?? 0, j.paid) : j.paid;
  return { cost, paid: j.paid, owed: Math.max(0, cost - j.paid) };
}
