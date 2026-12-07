// Correcting a payment recorded by mistake (7 Dec 2026): reverse it, or edit its reference (UTR) or date. Founder only (the routes check).
//
// REVERSING The payment is never deleted: it is marked
// REVERSED with who, when and why, stops counting as money received everywhere (every reader counts status = 'SUCCESS'), and the
// finance audit trigger logs the change. Database rules: migration 20261207120000_payment_reversal.
//
// What follows from it, inside the same transaction:
//   * a receipt that was split over the advance and the balance invoice is reversed whole — one mistake, one reversal;
//   * each invoice's status follows what is really received (it may go back from PAID to PARTIALLY_PAID or SENT);
//   * the agreement's hold window restarts from the first payment still counted, or ends when none is left;
//   * a booking or wedding that was already confirmed STAYS confirmed — confirming is its own step, so a reversal never undoes it. The
//     note on the timeline says how much of the confirmation amount is now missing, for the founder to follow up.
import { auditAs } from '@/lib/finance/audit';
import type { Prisma } from '@/generated/prisma/client';
import { ActivityType } from '@/generated/prisma/enums';
import { prisma } from '@/lib/prisma';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { holdExpiry } from '@/lib/commercial/rules';
import { checkPaymentEdit, checkReversalReason, editRefusal, holdStartAfterReversal, reversalRefusal, statusAfterReversal } from '@/lib/payments/reversal';
import { activityLogRepository } from '@/repositories/activityLog.repository';
import { invoiceRepository } from '@/repositories/invoice.repository';
import { agreementInvoicesWhere, logMoney, type AgreementRef } from '@/services/agreement.service';

type Tx = Prisma.TransactionClient;

export type ReversalScope = { weddingId: string } | { quotationId: string };

export interface ReversalResult {
  reversed: { paymentId: string; invoiceNumber: string; amount: number }[];
  total: number;
  // Set when the booking was already confirmed and the confirmation amount is no longer all received.
  confirmationShortfall: number | null;
}

const inr = (n: number) => `₹${n.toLocaleString('en-IN')}`;
const METHOD_LABEL: Record<string, string> = { CASH: 'cash', UPI: 'UPI', BANK_TRANSFER: 'bank transfer', CHEQUE: 'cheque' };
const istDate = (d: Date) => d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });

function inScope(scope: ReversalScope, invoice: { weddingId: string | null; quotationId: string | null }): boolean {
  return 'weddingId' in scope ? invoice.weddingId === scope.weddingId : invoice.quotationId === scope.quotationId;
}

async function recomputeInvoice(tx: Tx, invoiceId: string) {
  const invoice = await tx.invoice.findUnique({ where: { id: invoiceId }, include: { payments: { where: { status: 'SUCCESS' }, select: { amount: true } } } });
  if (!invoice || invoice.voidedAt) return; // a cancelled invoice has no payments and is frozen
  const paid = invoice.payments.reduce((s, p) => s + p.amount, 0);
  const status = statusAfterReversal({ total: invoice.total, paid, credited: invoice.creditedAmount, issued: invoice.issuedAt !== null || invoice.status !== 'DRAFT' });
  if (status !== invoice.status) await invoiceRepository.update(invoiceId, { status }, tx);
}

// The agreement's hold, and how much of its confirmation amount a confirmed booking is now missing.
async function settleAgreement(tx: Tx, ref: AgreementRef): Promise<{ shortfall: number | null; received: number } | null> {
  const agreement = await tx.commercialAgreement.findFirst({ where: { quotationId: ref.quotationId, confirmationId: ref.confirmationId } });
  if (!agreement) return null;
  await tx.$queryRaw`SELECT "id" FROM "commercial_agreements" WHERE "id" = ${agreement.id} FOR UPDATE`;
  const remaining = await tx.payment.findMany({ where: { status: 'SUCCESS', invoice: agreementInvoicesWhere(ref) }, select: { amount: true, paidAt: true } });
  const received = remaining.reduce((s, p) => s + p.amount, 0);
  const start = holdStartAfterReversal(remaining.map((p) => p.paidAt));
  if (start?.getTime() !== agreement.holdStartedAt?.getTime()) {
    await tx.commercialAgreement.update({ where: { id: agreement.id }, data: { holdStartedAt: start, holdExpiresAt: start ? holdExpiry(start, agreement.holdWindowDays) : null } });
  }
  const invoices = await tx.invoice.findMany({ where: agreementInvoicesWhere(ref), select: { weddingId: true, bookingId: true } });
  const booking = agreement.bookingId ? await tx.booking.findUnique({ where: { id: agreement.bookingId }, select: { status: true } }) : null;
  const confirmed = agreement.confirmedAt !== null || invoices.some((i) => i.weddingId) || booking?.status === 'CONFIRMED';
  const shortfall = confirmed && received < agreement.confirmationAmount ? agreement.confirmationAmount - received : null;
  return { shortfall, received };
}

export async function reversePayment(scope: ReversalScope, paymentId: string, input: { reason: unknown }, actorId: string | null): Promise<ReversalResult> {
  const check = checkReversalReason(input.reason);
  if (!check.ok) throw new ValidationError(check.error);
  const { reason } = check;

  return prisma.$transaction(async (tx) => {
    await auditAs(tx, actorId, reason); // finance audit: who and why (lib/finance/audit.ts)
    const payment = await tx.payment.findUnique({ where: { id: paymentId }, include: { invoice: { select: { id: true, weddingId: true, quotationId: true } } } });
    if (!payment || !inScope(scope, payment.invoice)) throw new NotFoundError('Payment', paymentId);

    // One receipt split over two invoices is one mistake: all of it goes. Lock the invoices first, in a fixed order.
    const siblings = payment.receiptId ? await tx.payment.findMany({ where: { receiptId: payment.receiptId }, include: { invoice: { select: { id: true, weddingId: true, quotationId: true } } } }) : [payment];
    const invoiceIds = [...new Set(siblings.map((p) => p.invoiceId))].sort();
    for (const id of invoiceIds) await tx.$queryRaw`SELECT "id" FROM "invoices" WHERE "id" = ${id} FOR UPDATE`;

    // Re-read under the locks: whoever reverses second sees the first one's work.
    const rows = await tx.payment.findMany({ where: { id: { in: siblings.map((p) => p.id) } }, include: { invoice: { select: { id: true, invoiceNumber: true, weddingId: true, quotationId: true, confirmationId: true, kind: true } } }, orderBy: { amount: 'desc' } });
    for (const row of rows) {
      if (!inScope(scope, row.invoice)) throw new ConflictError('This payment was split over another record’s invoice — ask for help to delete it');
      const refusal = reversalRefusal(row);
      if (refusal) throw new ConflictError(refusal);
    }

    const now = new Date();
    for (const row of rows) {
      await tx.payment.update({ where: { id: row.id }, data: { status: 'REVERSED', reversedAt: now, reversedById: actorId, reversalReason: reason } });
    }
    for (const id of invoiceIds) await recomputeInvoice(tx, id);

    // The agreements these invoices belong to (a split receipt is always within one agreement, but nothing here relies on it).
    const refs = new Map<string, AgreementRef>();
    for (const row of rows) {
      if (row.invoice.quotationId && row.invoice.kind !== 'OTHER') refs.set(`${row.invoice.quotationId}|${row.invoice.confirmationId ?? ''}`, { quotationId: row.invoice.quotationId, confirmationId: row.invoice.confirmationId });
    }
    let shortfall: number | null = null;
    let received: number | null = null;
    for (const ref of refs.values()) {
      const settled = await settleAgreement(tx, ref);
      if (settled?.shortfall) shortfall = (shortfall ?? 0) + settled.shortfall;
      if (settled) received = (received ?? 0) + settled.received;
    }

    const total = rows.reduce((s, r) => s + r.amount, 0);
    const first = rows[0];
    const where = rows.map((r) => `${inr(r.amount)} on ${r.invoice.invoiceNumber}`).join(' and ');
    const summary =
      `Payment deleted (recorded by mistake): ${inr(total)} by ${METHOD_LABEL[first.method] ?? first.method}${first.reference ? ` (ref ${first.reference})` : ''} recorded for ${istDate(first.paidAt)}` +
      `${rows.length > 1 ? ` (${where})` : ` on ${first.invoice.invoiceNumber}`} — reason: ${reason}.` +
      (received !== null ? ` ${inr(received)} is now counted as received.` : '') +
      (shortfall ? ` The booking stays confirmed, but ${inr(shortfall)} of the confirmation amount is no longer received.` : '');

    const weddingId = rows.find((r) => r.invoice.weddingId)?.invoice.weddingId ?? null;
    const quotationId = first.invoice.quotationId;
    const quotation = quotationId ? await tx.quotation.findUnique({ where: { id: quotationId }, select: { leadId: true, enquiryId: true, consultationId: true } }) : null;
    if (quotation) await logMoney(tx, quotation, weddingId, summary, ActivityType.STATUS_CHANGED, actorId);
    else if (weddingId) {
      await activityLogRepository.create({ type: ActivityType.STATUS_CHANGED, summary, wedding: { connect: { id: weddingId } }, performedBy: actorId ? { connect: { id: actorId } } : undefined }, tx);
    }

    return { reversed: rows.map((r) => ({ paymentId: r.id, invoiceNumber: r.invoice.invoiceNumber, amount: r.amount })), total, confirmationShortfall: shortfall };
  });
}



// EDITING — the reference (UTR) and the day it was paid; never the amount, the method or the invoice (a wrong amount is reversed and
// recorded again). A receipt split over the advance and the balance is one payment: both parts change together. The hold window
// follows a changed date (it starts at the first payment still counted). The audit trigger keeps the before and after.
export interface EditResult { changed: string[]; payments: { paymentId: string; reference: string | null; paidAt: Date }[] }

export async function editPayment(scope: ReversalScope, paymentId: string, input: { reference?: unknown; paidAt?: unknown; reason?: unknown }, actorId: string | null): Promise<EditResult> {
  const check = checkPaymentEdit(input);
  if (!check.ok) throw new ValidationError(check.error);

  return prisma.$transaction(async (tx) => {
    await auditAs(tx, actorId, check.reason ?? 'Payment details corrected');
    const payment = await tx.payment.findUnique({ where: { id: paymentId }, include: { invoice: { select: { id: true, weddingId: true, quotationId: true } } } });
    if (!payment || !inScope(scope, payment.invoice)) throw new NotFoundError('Payment', paymentId);
    const siblingIds = payment.receiptId ? (await tx.payment.findMany({ where: { receiptId: payment.receiptId }, select: { id: true, invoiceId: true } })) : [{ id: payment.id, invoiceId: payment.invoiceId }];
    for (const id of [...new Set(siblingIds.map((p) => p.invoiceId))].sort()) await tx.$queryRaw`SELECT "id" FROM "invoices" WHERE "id" = ${id} FOR UPDATE`;
    const rows = await tx.payment.findMany({ where: { id: { in: siblingIds.map((p) => p.id) } }, include: { invoice: { select: { id: true, invoiceNumber: true, weddingId: true, quotationId: true, confirmationId: true, kind: true } } }, orderBy: { amount: 'desc' } });
    for (const row of rows) {
      if (!inScope(scope, row.invoice)) throw new ConflictError('This payment was split over another record’s invoice — ask for help to edit it');
      const refusal = editRefusal(row);
      if (refusal) throw new ConflictError(refusal);
    }
    const first = rows[0];

    // the same reference twice for one agreement is refused when recording; an edit keeps that true
    if (check.reference && first.invoice.quotationId) {
      const clash = await tx.payment.findFirst({ where: { status: 'SUCCESS', id: { notIn: rows.map((r) => r.id) }, reference: { equals: check.reference, mode: 'insensitive' }, invoice: { quotationId: first.invoice.quotationId } }, select: { id: true } });
      if (clash) throw new ValidationError(`The reference “${check.reference}” was already recorded for this agreement`);
    }

    const changes: string[] = [];
    const data: { reference?: string | null; paidAt?: Date } = {};
    if (check.reference !== undefined && check.reference !== first.reference) {
      data.reference = check.reference;
      changes.push(`reference ${first.reference ?? '(none)'} → ${check.reference ?? '(none)'}`);
    }
    if (check.paidAt !== undefined && istDate(check.paidAt) !== istDate(first.paidAt)) {
      data.paidAt = check.paidAt;
      changes.push(`date ${istDate(first.paidAt)} → ${istDate(check.paidAt)}`);
    }
    if (changes.length === 0) return { changed: [], payments: rows.map((r) => ({ paymentId: r.id, reference: r.reference, paidAt: r.paidAt })) };

    for (const row of rows) await tx.payment.update({ where: { id: row.id }, data });
    if (data.paidAt) {
      const refs = new Map<string, AgreementRef>();
      for (const row of rows) if (row.invoice.quotationId && row.invoice.kind !== 'OTHER') refs.set(`${row.invoice.quotationId}|${row.invoice.confirmationId ?? ''}`, { quotationId: row.invoice.quotationId, confirmationId: row.invoice.confirmationId });
      for (const ref of refs.values()) await settleAgreement(tx, ref);
    }

    const total = rows.reduce((s, r) => s + r.amount, 0);
    const summary = `Payment of ${inr(total)} by ${METHOD_LABEL[first.method] ?? first.method} on ${rows.map((r) => r.invoice.invoiceNumber).join(' and ')} corrected: ${changes.join('; ')}${check.reason ? ` — ${check.reason}` : ''}`;
    const weddingId = rows.find((r) => r.invoice.weddingId)?.invoice.weddingId ?? null;
    const quotation = first.invoice.quotationId ? await tx.quotation.findUnique({ where: { id: first.invoice.quotationId }, select: { leadId: true, enquiryId: true, consultationId: true } }) : null;
    if (quotation) await logMoney(tx, quotation, weddingId, summary, ActivityType.STATUS_CHANGED, actorId);
    else if (weddingId) await activityLogRepository.create({ type: ActivityType.STATUS_CHANGED, summary, wedding: { connect: { id: weddingId } }, performedBy: actorId ? { connect: { id: actorId } } : undefined }, tx);

    return { changed: changes, payments: rows.map((r) => ({ paymentId: r.id, reference: data.reference !== undefined ? data.reference : r.reference, paidAt: data.paidAt ?? r.paidAt })) };
  });
}

export const paymentCorrectionService = { reversePayment, editPayment };
