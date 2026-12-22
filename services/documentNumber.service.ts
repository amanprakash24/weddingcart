// Race-safe INV-YYYYMM-NNNN and WED-YYYY-NNNN generators (built on lib/numbering.ts).
//
// The previous generators counted the rows in the bucket and added one. That is wrong in two ways:
//  - two transactions running at once read the same count and both insert the same number — the
//    loser's whole transaction fails on the unique index; and
//  - deleting a row lowers the count, so the next number can duplicate an existing one.
//
// This mattered little while invoices/weddings were created one at a time. Once the advance invoice is
// created INSIDE the booking → wedding conversion transaction (docs/wedding-os/08-quotation.md §6.6), two
// different weddings converting at the same moment would collide and one conversion would fail. So the
// next number is (highest existing in the bucket) + 1, taken under a transaction-scoped advisory lock on the
// bucket; the unique index remains the backstop.
//
// Known limit, inherited from the format: within one bucket the "highest" is found by text order, which is
// correct up to 9,999 numbers per bucket (per month for invoices, per year for weddings).
import type { Prisma } from '@/generated/prisma/client';
import { lockNumberBucket, monthBucket, nextSequenceNumber, yearBucket } from '@/lib/numbering';
import { currentBusiness, documentPrefix } from '@/lib/ownership/business';
import { lastVendorBillNumber } from '@/lib/vendor/vendorWorkEntry';

type Tx = Prisma.TransactionClient;

// INV-YYYYMM-NNNN, sequential within the month — the same format already live in the database.
// Per business (D6): Shaadi Shopping's INV-…, a venue's SWA-INV-… — each business counts its own.
export async function generateInvoiceNumber(tx: Tx): Promise<string> {
  const bucket = monthBucket(documentPrefix(await currentBusiness(), 'INV'));
  await lockNumberBucket(tx, bucket);
  const [last] = await tx.invoice.findMany({
    where: { invoiceNumber: { startsWith: bucket } },
    orderBy: { invoiceNumber: 'desc' },
    take: 1,
    select: { invoiceNumber: true },
  });
  return nextSequenceNumber(bucket, last?.invoiceNumber ?? null);
}

// WED-YYYY-NNNN, sequential within the year.
export async function generateWeddingNumber(tx: Tx): Promise<string> {
  const bucket = yearBucket(documentPrefix(await currentBusiness(), 'WED'));
  await lockNumberBucket(tx, bucket);
  const [last] = await tx.wedding.findMany({
    where: { weddingNumber: { startsWith: bucket } },
    orderBy: { weddingNumber: 'desc' },
    take: 1,
    select: { weddingNumber: true },
  });
  return nextSequenceNumber(bucket, last?.weddingNumber ?? null);
}

// WO-YYYYMM-NNNN — vendor work orders (money design v1, PR 4, 25 Nov 2026), sequential within the month, per business like invoices.
// Confirmations of chosen services (money design v1, PR 8): CNF-YYYYMM-NNNN.
export async function generateConfirmationNumber(tx: Tx): Promise<string> {
  const bucket = monthBucket(documentPrefix(await currentBusiness(), 'CNF'));
  await lockNumberBucket(tx, bucket);
  const [last] = await tx.confirmation.findMany({ where: { number: { startsWith: bucket } }, orderBy: { number: 'desc' }, take: 1, select: { number: true } });
  return nextSequenceNumber(bucket, last?.number ?? null);
}

// Credit notes against the couple's invoices (money design v1, PR 7): CN-YYYYMM-NNNN, the same race-safe numbering.
export async function generateCreditNoteNumber(tx: Tx): Promise<string> {
  const bucket = monthBucket(documentPrefix(await currentBusiness(), 'CN'));
  await lockNumberBucket(tx, bucket);
  const [last] = await tx.creditNote.findMany({ where: { number: { startsWith: bucket } }, orderBy: { number: 'desc' }, take: 1, select: { number: true } });
  return nextSequenceNumber(bucket, last?.number ?? null);
}

export async function generateWorkOrderNumber(tx: Tx): Promise<string> {
  const bucket = monthBucket(documentPrefix(await currentBusiness(), 'WO'));
  await lockNumberBucket(tx, bucket);
  const [last] = await tx.vendorWorkOrder.findMany({
    where: { number: { startsWith: bucket } },
    orderBy: { number: 'desc' },
    take: 1,
    select: { number: true },
  });
  return nextSequenceNumber(bucket, last?.number ?? null);
}

// CXL-YYYYMM-NNNN: an invoice cancellation is its own document (PR #288, 6 Dec 2026).
export async function generateCancellationNumber(tx: Tx): Promise<string> {
  const bucket = monthBucket(documentPrefix(await currentBusiness(), 'CXL'));
  await lockNumberBucket(tx, bucket);
  const [last] = await tx.invoiceCancellation.findMany({ where: { number: { startsWith: bucket } }, orderBy: { number: 'desc' }, take: 1, select: { number: true } });
  return nextSequenceNumber(bucket, last?.number ?? null);
}

// CHG-YYYYMM-NNNN: an extra or change after booking (PR #288, 6 Dec 2026).
export async function generateChangeRequestNumber(tx: Tx): Promise<string> {
  const bucket = monthBucket(documentPrefix(await currentBusiness(), 'CHG'));
  await lockNumberBucket(tx, bucket);
  const [last] = await tx.changeRequest.findMany({ where: { number: { startsWith: bucket } }, orderBy: { number: 'desc' }, take: 1, select: { number: true } });
  return nextSequenceNumber(bucket, last?.number ?? null);
}

// <VENDOR PREFIX>-BILL-YYYYMM-NNNN: a vendor's OWN invoice to whoever booked them (22 Dec 2026) — the vendor's series, not the
// booker's, so it counts across every business that booked the vendor.
export async function generateVendorBillNumber(tx: Tx, vendorPrefix: string): Promise<string> {
  const bucket = monthBucket(`${vendorPrefix}-BILL`);
  await lockNumberBucket(tx, bucket);
  return nextSequenceNumber(bucket, await lastVendorBillNumber(tx, bucket));
}
