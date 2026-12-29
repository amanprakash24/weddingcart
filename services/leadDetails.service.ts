// "Edit details" on a lead (29 Dec 2026): lib/crm/editDetails.ts has the rules; this file reads and writes them.
//
// Order matters: the quotation first (a new revision, or the draft in place), the lead last — if anything is refused, a revision made
// here is discarded again (its predecessor comes back) and nothing has changed.
import { prisma } from '@/lib/prisma';
import { ConflictError, ConversionLockedError, NotFoundError, ValidationError } from '@/lib/errors';
import { subjectCreateData, subjectWhere } from '@/lib/crm/subject';
import { changeWords, daysMoved, editLines, readChanges, type EditDetailsInput, type LeadDetails } from '@/lib/crm/editDetails';
import { activityLogRepository } from '@/repositories/activityLog.repository';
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

export const leadDetailsService = {
  async edit(sourceType: SourceType, id: string, input: EditDetailsInput, actorId: string | null): Promise<EditDetailsResult> {
    const was = await loadDetails(sourceType, id);
    const wedding = await findWeddingForSource(sourceType, id);
    if (wedding) throw new ConversionLockedError(`This lead is now event ${wedding.weddingNumber} — change its details there`);
    const where = subjectWhere(sourceType, id);
    const booked = await prisma.booking.findFirst({ where: { quotation: where, status: { not: 'CLOSED' } }, select: { id: true } });
    if (booked) throw new ConflictError('This lead already has a booking made with these details. The name on the invoice can be changed on the event’s Money tab.');

    const changes = readChanges(was, input);
    const lineIds = input.lineIds === undefined ? [] : input.lineIds;
    if (!Array.isArray(lineIds) || lineIds.some((x) => typeof x !== 'string')) throw new ValidationError('Choose the lines from the quotation');

    await expireOverdue(where);
    const quotes = await prisma.quotation.findMany({ where, include: { items: { orderBy: { sortOrder: 'asc' } }, confirmations: { where: { status: 'CONFIRMED' }, select: { id: true } } }, orderBy: { createdAt: 'desc' } });
    const accepted = quotes.find((q) => q.status === 'ACCEPTED');
    const partly = quotes.some((q) => q.confirmations.length > 0);
    if ((accepted || partly) && (changes.date !== undefined || changes.guestCount !== undefined || lineIds.length > 0)) {
      throw new ConflictError(accepted ? 'The customer already accepted this quotation, so its date and guests are fixed. The names can still be changed.' : 'Some services are already confirmed, so the date and guests are fixed. The names can still be changed.');
    }
    if (changes.date !== undefined && sourceType === 'CONSULTATION' && (await prisma.venueSlot.count({ where: { consultationId: id } })) > 0) {
      throw new ConflictError('A hall is held for this enquiry on the old date — release it on the venue’s calendar first');
    }

    // The quotation being discussed: the open one, else the last that expired or was declined.
    const current = quotes.find((q) => ['DRAFT', 'READY_TO_SHARE', 'SENT'].includes(q.status)) ?? quotes.find((q) => q.status === 'EXPIRED' || q.status === 'REJECTED') ?? null;
    const lines = current && !accepted && !partly ? editLines(current.items, daysMoved(was.date, changes.date), lineIds as string[], changes.guestCount ?? was.guestCount) : null;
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
        const names = { ...(changes.name !== undefined ? { name: changes.name } : {}), ...(changes.quotationName !== undefined ? { quotationName: changes.quotationName } : {}) };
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
