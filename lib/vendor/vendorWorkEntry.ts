import { prisma } from '@/lib/prisma';
import type { Prisma } from '@/generated/prisma/client';
import { NotFoundError } from '@/lib/errors';
import { PLATFORM_SCOPE, runAsSystem, runInScope, type Scope } from '@/lib/ownership/scope';
import { PLATFORM_BUSINESS_ID } from '@/lib/ownership/owned';

// A vendor's OWN work, from every business that booked them (venue → vendor jobs, 22 Dec 2026). Shaadi Shopping books vendors for
// its events, and since this change a venue on Venue OS can book a Vivah OS vendor for one of ITS events. Those jobs are the venue's
// records (they hang from the venue's wedding), so a vendor's screens — which run as Shaadi Shopping — would never find them.
//
// Like the couple's portal (lib/customer/coupleEntry.ts), the entry first asks, as named SYSTEM lookups allowlisted in CI, only
// "which businesses booked THIS vendor" (or "whose is this one job of theirs"), pinned to the vendor the person is working in
// (lib/auth/workingVendor.ts) — never to anything in a request. Then every read and write runs AS THAT BUSINESS, so the database
// guard keeps everything else of that business out of reach.

export interface Booker {
  businessId: string;
  name: string; // "Shaadi Shopping" or the venue's name — shown to the vendor as who booked them
}

/** The scope one business's records are read in (Shaadi Shopping's as Shaadi Shopping). */
export const bookerScope = (businessId: string, userId?: string): Scope =>
  businessId === PLATFORM_BUSINESS_ID ? PLATFORM_SCOPE : { kind: 'BUSINESS', businessId, role: 'STAFF', ...(userId ? { userId } : {}) };

/** Every business that has booked this vendor, Shaadi Shopping first. */
export async function bookersOf(vendorId: string): Promise<Booker[]> {
  if (!vendorId) return [];
  const rows = await runAsSystem('vendor: which businesses booked this vendor', () =>
    prisma.wedding.findMany({ where: { services: { some: { vendorId } } }, select: { businessId: true, business: { select: { name: true } } }, distinct: ['businessId'] })
  );
  const list = rows.map((r) => ({ businessId: r.businessId, name: r.businessId === PLATFORM_BUSINESS_ID ? 'Shaadi Shopping' : (r.business?.name ?? 'A venue') }));
  return list.sort((a, b) => (a.businessId === PLATFORM_BUSINESS_ID ? -1 : b.businessId === PLATFORM_BUSINESS_ID ? 1 : a.name.localeCompare(b.name)));
}

/** Run `fn` once in each business that booked this vendor, and put the answers together. Shaadi Shopping always runs (it is where
 *  the vendor's screens ran before), so a vendor with no bookings yet still gets Shaadi Shopping's (empty) answer. */
export async function acrossBookers<T>(vendorId: string, fn: (booker: Booker) => Promise<T[]>): Promise<T[]> {
  const bookers = await bookersOf(vendorId);
  if (!bookers.some((b) => b.businessId === PLATFORM_BUSINESS_ID)) bookers.unshift({ businessId: PLATFORM_BUSINESS_ID, name: 'Shaadi Shopping' });
  const parts = await Promise.all(bookers.map((b) => runInScope(bookerScope(b.businessId), () => fn(b))));
  return parts.flat();
}

/** Run `fn` in the business one job of THIS vendor belongs to; another vendor's job is "not found". `userId` is who is acting. */
export async function asVendorJob<T>(vendorBookingId: string, vendorId: string, userId: string | null, fn: (booker: Booker) => Promise<T>): Promise<T> {
  const found = await runAsSystem('vendor: whose is this job of theirs', () =>
    prisma.vendorBooking.findFirst({ where: { id: vendorBookingId, vendorId }, select: { wedding: { select: { businessId: true, business: { select: { name: true } } } } } })
  );
  if (!vendorId || !found) throw new NotFoundError('Booking', vendorBookingId);
  const businessId = found.wedding.businessId;
  const booker = { businessId, name: businessId === PLATFORM_BUSINESS_ID ? 'Shaadi Shopping' : (found.wedding.business?.name ?? 'A venue') };
  return runInScope(bookerScope(businessId, userId ?? undefined), () => fn(booker));
}

/** The same lookup for one of the vendor's work orders. */
export async function asVendorWorkOrder<T>(workOrderId: string, vendorId: string, fn: (booker: Booker) => Promise<T>): Promise<T> {
  const found = await runAsSystem('vendor: whose is this work order of theirs', () =>
    prisma.vendorWorkOrder.findFirst({ where: { id: workOrderId, vendorId }, select: { vendorBooking: { select: { wedding: { select: { businessId: true, business: { select: { name: true } } } } } } } })
  );
  if (!vendorId || !found) throw new NotFoundError('VendorWorkOrder', workOrderId);
  const businessId = found.vendorBooking.wedding.businessId;
  const booker = { businessId, name: businessId === PLATFORM_BUSINESS_ID ? 'Shaadi Shopping' : (found.vendorBooking.wedding.business?.name ?? 'A venue') };
  return runInScope(bookerScope(businessId), () => fn(booker));
}

/** The same lookup for one of the vendor's own invoices (22 Dec 2026). */
export async function asVendorInvoice<T>(invoiceId: string, vendorId: string, fn: (booker: Booker) => Promise<T>): Promise<T> {
  const found = await runAsSystem('vendor: whose is this invoice of theirs', () =>
    prisma.vendorInvoice.findFirst({ where: { id: invoiceId, vendorId }, select: { vendorBooking: { select: { wedding: { select: { businessId: true, business: { select: { name: true } } } } } } } })
  );
  if (!vendorId || !found) throw new NotFoundError('VendorInvoice', invoiceId);
  const businessId = found.vendorBooking.wedding.businessId;
  const booker = { businessId, name: businessId === PLATFORM_BUSINESS_ID ? 'Shaadi Shopping' : (found.vendorBooking.wedding.business?.name ?? 'A venue') };
  return runInScope(bookerScope(businessId), () => fn(booker));
}

/** The highest number in a vendor's own invoice series so far. The series is the VENDOR'S (one for every business that booked them),
 *  so it is read across all of them — only the number, in the caller's transaction, under its advisory lock on the bucket. */
export async function lastVendorBillNumber(tx: Prisma.TransactionClient, bucket: string): Promise<string | null> {
  const [last] = await runAsSystem('vendor: last number in this vendor’s own invoice series', () =>
    tx.vendorInvoice.findMany({ where: { number: { startsWith: bucket } }, orderBy: { number: 'desc' }, take: 1, select: { number: true } })
  );
  return last?.number ?? null;
}
