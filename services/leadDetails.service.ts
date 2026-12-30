// "Edit details" on a lead (29 Dec 2026): lib/crm/editDetails.ts has the rules; this file reads and writes them.
//
// Order matters: the quotation first (a new revision, or the draft in place), the lead last — if anything is refused, a revision made
// here is discarded again (its predecessor comes back) and nothing has changed.
import type { Prisma } from '@/generated/prisma/client';
import { auditAs } from '@/lib/finance/audit';
import { holdExpiry } from '@/lib/commercial/rules';
import { daysFromToday } from '@/lib/wedding/stage';
import { prisma } from '@/lib/prisma';
import { ConflictError, ConversionLockedError, NotFoundError, ValidationError } from '@/lib/errors';
import { subjectCreateData, subjectWhere } from '@/lib/crm/subject';
import { changeWords, daysMoved, editLines, readChanges, type EditDetailsInput, type LeadDetails } from '@/lib/crm/editDetails';
import { activityLogRepository } from '@/repositories/activityLog.repository';
import { renameAgreementCustomerInTx } from '@/services/agreement.service';
import { findWeddingForSource } from '@/services/weddingConversion.service';
import { expireOverdue, quotationService, type QuotationInput } from '@/services/quotation.service';
import type { SourceType } from '@/services/leadInbox.service';

export interface EditDetailsResult {
  changed: string[]; // what changed, in words
  // null = the quotation's lines did not change; otherwise the draft staff now check and send
  quotation: { id: string; quotationNumber: string; revised: boolean } | null;
}

async function loadDetails(sourceType: SourceType, id: string): Promise<LeadDetails> {
  if (sourceType === 'ENQUIRY') {
    const e = await prisma.enquiry.findUnique({ where: { id } });
    if (!e) throw new NotFoundError('Enquiry', id);
    return { name: e.name, quotationName: e.quotationName, date: e.eventDate, guestCount: Number(e.guestCount) || null };
  }
  if (sourceType === 'CONSULTATION') {
    const c = await prisma.consultation.findUnique({ where: { id } });
    if (!c) throw new NotFoundError('Consultation', id);
    return { name: c.name, quotationName: c.quotationName, date: c.weddingDate, guestCount: c.guestCount > 0 ? c.guestCount : null };
  }
  throw new ValidationError('This lead has only a phone number — there are no event details on it to edit');
}

// The day of a deal the customer already accepted moves (30 Dec 2026): the same quotation, booking and invoice continue — there is no refund
// after booking, so nothing is made again. Only dates change; services, prices, agreement and payments stay. Every dated line moves with it.
async function moveAcceptedDateInTx(tx: Prisma.TransactionClient, quotationId: string, wasText: string | null, date: string): Promise<void> {
  const booking = await tx.booking.findUnique({ where: { quotationId } });
  const days = daysMoved(booking?.weddingDate?.toISOString().slice(0, 10) ?? wasText, date);
  if (days) {
    const lines = await tx.quotationItem.findMany({ where: { quotationId, eventDate: { not: null } }, select: { id: true, eventDate: true } });
    for (const l of lines) await tx.quotationItem.update({ where: { id: l.id }, data: { eventDate: new Date(l.eventDate!.getTime() + days * 86_400_000) } });
  }
  if (booking) await tx.booking.update({ where: { id: booking.id }, data: { weddingDate: new Date(`${date}T00:00:00Z`) } });
}

const HALL_HELD = 'A hall is held for this enquiry on the old date — release it on the venue’s calendar first';

export const leadDetailsService = {
  // A customer who accepted (and usually paid) and then cancelled is back, often months later, with a new date. The closed lead and booking
  // open again; the invoice and the money received are the same ones.
  async comeBack(sourceType: SourceType, id: string, dateInput: unknown, actorId: string | null): Promise<{ date: string }> {
    const was = await loadDetails(sourceType, id);
    const date = readChanges({ ...was, date: null }, { date: dateInput }).date;
    if (!date) throw new ValidationError('Choose the new event date');
    if ((daysFromToday(date) ?? 0) < 0) throw new ValidationError('The new event date has already passed');
    const where = subjectWhere(sourceType, id);
    await prisma.$transaction(async (tx) => {
      await auditAs(tx, actorId, 'The customer came back with a new date');
      if (await findWeddingForSource(sourceType, id, tx)) throw new ConversionLockedError('This lead is already an event — resume it there');
      const quotation = await tx.quotation.findFirst({ where: { ...where, status: 'ACCEPTED' }, include: { booking: { select: { id: true, status: true } } } });
      if (!quotation) throw new ConflictError('Only a customer who accepted a quotation can continue on it. Make a new enquiry instead.');
      const args = { where: { id }, select: { pipelineStage: true, archivedAt: true } } as const;
      const subject = sourceType === 'ENQUIRY' ? await tx.enquiry.findUniqueOrThrow(args) : await tx.consultation.findUniqueOrThrow(args);
      if (subject.archivedAt) throw new ConflictError('This lead is archived — restore it first');
      const lost = subject.pipelineStage === 'LOST';
      if (!lost && quotation.booking?.status !== 'CLOSED') throw new ConflictError('This deal is still open — change its date with Edit details');
      if (sourceType === 'CONSULTATION' && date !== was.date && (await tx.venueSlot.count({ where: { consultationId: id } })) > 0) throw new ConflictError(HALL_HELD);

      await moveAcceptedDateInTx(tx, quotation.id, was.date, date);
      if (quotation.booking?.status === 'CLOSED') await tx.booking.update({ where: { id: quotation.booking.id }, data: { status: 'NEW' } });
      const reopened = lost ? { pipelineStage: 'ACCEPTED' as const, lostReason: null, lostReasonDetail: null } : {};
      if (sourceType === 'ENQUIRY') await tx.enquiry.update({ where: { id }, data: { ...reopened, eventDate: date } });
      else await tx.consultation.update({ where: { id }, data: { ...reopened, weddingDate: date } });
      // A part payment holds the new date from today, not from the day it was paid.
      const now = new Date();
      const held = await tx.commercialAgreement.findMany({ where: { quotationId: quotation.id, confirmedAt: null, holdStartedAt: { not: null } }, select: { id: true, holdWindowDays: true } });
      for (const a of held) await tx.commercialAgreement.update({ where: { id: a.id }, data: { holdStartedAt: now, holdExpiresAt: holdExpiry(now, a.holdWindowDays) } });
      await activityLogRepository.create(
        {
          type: 'STATUS_CHANGED',
          summary: `The customer is back — continuing on ${quotation.quotationNumber} with a new date: ${was.date || 'none'} → ${date}`,
          detail: 'Same quotation, invoice and payments.',
          ...(lost ? { fromStage: 'LOST' as const, toStage: 'ACCEPTED' as const } : {}),
          performedBy: actorId ? { connect: { id: actorId } } : undefined,
          ...subjectCreateData(sourceType, id),
        },
        tx
      );
    });
    return { date };
  },

  async edit(sourceType: SourceType, id: string, input: EditDetailsInput, actorId: string | null): Promise<EditDetailsResult> {
    const was = await loadDetails(sourceType, id);
    const wedding = await findWeddingForSource(sourceType, id);
    if (wedding) throw new ConversionLockedError(`This lead is now event ${wedding.weddingNumber} — change its details there`);
    const where = subjectWhere(sourceType, id);
    const booked = await prisma.booking.findFirst({ where: { quotation: where, status: { not: 'CLOSED' } }, select: { id: true } });

    const changes = readChanges(was, input);
    const lineIds = input.lineIds === undefined ? [] : input.lineIds;
    if (!Array.isArray(lineIds) || lineIds.some((x) => typeof x !== 'string')) throw new ValidationError('Choose the lines from the quotation');

    await expireOverdue(where);
    const quotes = await prisma.quotation.findMany({ where, include: { items: { orderBy: { sortOrder: 'asc' } }, confirmations: { where: { status: 'CONFIRMED' }, select: { id: true } } }, orderBy: { createdAt: 'desc' } });
    const accepted = quotes.find((q) => q.status === 'ACCEPTED');
    const partly = quotes.some((q) => q.confirmations.length > 0);
    const fixed = accepted || partly || booked;
    if (booked && !accepted && changes.date !== undefined) throw new ConflictError('This lead has a booking without an accepted quotation, so its date cannot be changed here');
    if (fixed && ((partly && changes.date !== undefined) || changes.guestCount !== undefined || lineIds.length > 0)) {
      throw new ConflictError(!partly ? 'The customer already accepted this quotation, so its guests are fixed. The names and the date can still be changed.' : 'Some services are already confirmed, so the date and guests are fixed. The names can still be changed.');
    }
    if (changes.date !== undefined && sourceType === 'CONSULTATION' && (await prisma.venueSlot.count({ where: { consultationId: id } })) > 0) {
      throw new ConflictError(HALL_HELD);
    }

    // The quotation being discussed: the open one, else the last that expired or was declined.
    const current = quotes.find((q) => ['DRAFT', 'READY_TO_SHARE', 'SENT'].includes(q.status)) ?? quotes.find((q) => q.status === 'EXPIRED' || q.status === 'REJECTED') ?? null;
    const lines = current && !fixed ? editLines(current.items, daysMoved(was.date, changes.date), lineIds as string[], changes.guestCount ?? was.guestCount) : null;
    const words = changeWords(was, changes);
    if (words.length === 0 && !lines) return { changed: [], quotation: null };

    let revision: { id: string; quotationNumber: string } | null = null;
    let quotation: EditDetailsResult['quotation'] = null;
    try {
      if (lines && current) {
        const next: QuotationInput = {
          items: lines.map((l) => ({
            description: l.description,
            category: l.category,
            functionLabel: l.functionLabel,
            customFunction: l.customFunction,
            eventDate: l.eventDate ? l.eventDate.toISOString().slice(0, 10) : null,
            arrangedBySs: l.arrangedBySs,
            vendorId: l.vendorId,
            unitPrice: l.unitPrice,
            quantity: l.quantity,
            gstRateBp: l.gstRateBp,
            details: l.details,
          })),
          discount: current.discount,
          gstEnabled: current.gstEnabled,
          gstAmount: current.gstAmount,
          sellerGstin: current.sellerGstin,
          advanceAmount: current.advanceAmount,
          validUntil: current.status === 'DRAFT' ? current.validUntil : null, // a revision is given a fresh date before it is sent
          terms: current.terms,
          inclusions: current.inclusions,
          exclusions: current.exclusions,
          notes: current.notes,
        };
        if (current.status !== 'DRAFT') revision = await quotationService.revise(current.id, actorId);
        const target = revision ?? current;
        await quotationService.update(target.id, next);
        quotation = { id: target.id, quotationNumber: target.quotationNumber, revised: !!revision };
      }
      await prisma.$transaction(async (tx) => {
        if (await findWeddingForSource(sourceType, id, tx)) throw new ConversionLockedError('This lead just became an event — change its details there');
        if (changes.name !== undefined || changes.quotationName !== undefined) {
          const quotationName = changes.quotationName !== undefined ? changes.quotationName : was.quotationName;
          await renameAgreementCustomerInTx(tx, quotes.map((q) => q.id), quotationName ?? changes.name ?? was.name, actorId);
          // the booking keeps the contact, so it follows the contact's name
          if (changes.name !== undefined) await tx.booking.updateMany({ where: { quotationId: { in: quotes.map((q) => q.id) }, status: { not: 'CLOSED' } }, data: { name: changes.name } });
        }
        const names = { ...(changes.name !== undefined ? { name: changes.name } : {}), ...(changes.quotationName !== undefined ? { quotationName: changes.quotationName } : {}) };
        if (accepted && changes.date !== undefined) await moveAcceptedDateInTx(tx, accepted.id, was.date, changes.date);
        if (sourceType === 'ENQUIRY') {
          await tx.enquiry.update({ where: { id }, data: { ...names, ...(changes.date ? { eventDate: changes.date } : {}), ...(changes.guestCount ? { guestCount: String(changes.guestCount) } : {}) } });
        } else {
          await tx.consultation.update({ where: { id }, data: { ...names, ...(changes.date ? { weddingDate: changes.date } : {}), ...(changes.guestCount ? { guestCount: changes.guestCount } : {}) } });
        }
        await activityLogRepository.create(
          {
            type: 'NOTE',
            summary: words.length ? `Details changed — ${words.join('; ')}` : 'Quotation counts changed to match the guests',
            detail: quotation ? `Quotation ${quotation.quotationNumber} ${quotation.revised ? 'was made with the new details — check it and send it' : 'was updated'}` : null,
            performedBy: actorId ? { connect: { id: actorId } } : undefined,
            ...subjectCreateData(sourceType, id),
          },
          tx
        );
      });
    } catch (err) {
      if (revision) await quotationService.deleteDraft(revision.id).catch((e) => console.error('leadDetails: the revision could not be discarded:', e));
      throw err;
    }
    return { changed: words, quotation };
  },
};
