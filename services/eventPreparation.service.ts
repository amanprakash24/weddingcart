// Getting an event ready on the lead, before its confirmation payment (30 Dec 2026, founder: "prepare everything first, so when the 25%
// comes I only send the link and the code"). Staff save whose event it is and its digital invitation; the event is still created only
// by the payment, and starts with these already filled in and the invitation taking replies. Functions, services and tasks come from the
// quotation as before (services/weddingConversion.service.ts).
import type { Prisma } from '@/generated/prisma/client';
import { prisma } from '@/lib/prisma';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { invitationSlug } from '@/lib/guest/openRsvp';
import type { SourceType } from '@/services/leadInbox.service';

export interface EventPreparation { brideName: string | null; groomName: string | null; invitationSlug: string | null }
export interface EventPreparationInput { brideName?: string | null; groomName?: string | null; invitationLink?: string | null }

const select = { id: true, brideName: true, groomName: true, invitationSlug: true } as const;
const sourceKey = { LEAD: 'leadId', ENQUIRY: 'enquiryId', CONSULTATION: 'consultationId' } as const;
const sourceWhere = (sourceType: SourceType, id: string): { leadId?: string; enquiryId?: string; consultationId?: string } => ({ [sourceKey[sourceType]]: id });

export const eventPreparationService = {
  async get(sourceType: SourceType, id: string): Promise<EventPreparation> {
    const p = await prisma.eventPreparation.findFirst({ where: sourceWhere(sourceType, id), select });
    return { brideName: p?.brideName ?? null, groomName: p?.groomName ?? null, invitationSlug: p?.invitationSlug ?? null };
  },

  async save(sourceType: SourceType, id: string, input: EventPreparationInput): Promise<EventPreparation> {
    const { findWeddingForSource } = await import('@/services/weddingConversion.service');
    const wedding = await findWeddingForSource(sourceType, id);
    if (wedding) throw new ConflictError('The event is already created. Change these on the event’s People tab.');
    const slug = input.invitationLink?.trim() ? invitationSlug(input.invitationLink) : null;
    if (input.invitationLink?.trim() && !slug) throw new ValidationError('Paste the invitation’s link, for example www.shaadishopping.com/invitations/asha-ravi');
    const where = sourceWhere(sourceType, id);
    const existing = await prisma.eventPreparation.findFirst({ where, select });
    if (slug) {
      const [onEvent, onLead] = await Promise.all([
        prisma.wedding.findUnique({ where: { invitationSlug: slug }, select: { id: true } }),
        prisma.eventPreparation.findUnique({ where: { invitationSlug: slug }, select: { id: true } }),
      ]);
      if (onEvent || (onLead && onLead.id !== existing?.id)) throw new ConflictError('That invitation already belongs to another customer');
    }
    const data = { brideName: input.brideName?.trim() || null, groomName: input.groomName?.trim() || null, invitationSlug: slug };
    if (existing) await prisma.eventPreparation.update({ where: { id: existing.id }, data });
    else {
      const source =
        sourceType === 'LEAD' ? await prisma.lead.findUnique({ where: { id }, select: { id: true } })
        : sourceType === 'ENQUIRY' ? await prisma.enquiry.findUnique({ where: { id }, select: { id: true } })
        : await prisma.consultation.findUnique({ where: { id }, select: { id: true } });
      if (!source) throw new NotFoundError(sourceType, id);
      await prisma.eventPreparation.create({ data: { ...where, ...data } });
    }
    return await this.get(sourceType, id);
  },
};

// Called inside the transaction that creates the event. Never stops the event being created: an invitation another event took in the
// meantime is left out and becomes a task.
export async function applyPreparationInTx(tx: Prisma.TransactionClient, weddingId: string, source: { leadId?: string | null; enquiryId?: string | null; consultationId?: string | null }): Promise<void> {
  const OR = (['consultationId', 'enquiryId', 'leadId'] as const).flatMap((k) => (source[k] ? [{ [k]: source[k] }] : []));
  if (OR.length === 0) return;
  const p = await tx.eventPreparation.findFirst({ where: { OR }, orderBy: { updatedAt: 'desc' }, select });
  if (!p) return;
  if (p.brideName || p.groomName) await tx.couple.upsert({ where: { weddingId }, create: { weddingId, brideName: p.brideName, groomName: p.groomName }, update: { brideName: p.brideName, groomName: p.groomName } });
  if (p.invitationSlug) {
    const taken = await tx.wedding.findUnique({ where: { invitationSlug: p.invitationSlug }, select: { id: true } });
    if (!taken) await tx.wedding.update({ where: { id: weddingId }, data: { invitationSlug: p.invitationSlug, invitationRsvpOpen: true } });
    else await tx.task.create({ data: { context: 'WEDDING_TASK', title: 'Connect the digital invitation', description: `/invitations/${p.invitationSlug} is already used by another event. Check the link and turn it on under People → Invitation RSVP.`, priority: 'HIGH', weddingId } });
  }
}
