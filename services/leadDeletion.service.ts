import { prisma } from '@/lib/prisma';
import { ConflictError, NotFoundError } from '@/lib/errors';
import { Role } from '@/lib/auth/roles';
import { subjectCreateData, subjectWhere } from '@/lib/crm/subject';
import type { SourceType } from '@/services/leadInbox.service';

// "Delete lead" in the CRM (13 Oct 2026), archived instead of deleted since 6 Dec 2026: the founder takes a lead out of the way
// (a test entry, a wrong number, a duplicate) and nothing is lost.
//
// THE RULES THIS FILE EXISTS TO KEEP:
//   - Founder (SUPER_ADMIN) only, read from the database for the signed-in person — never trusted from the request.
//   - Only a lead that is still JUST a lead. Once there is a booking (and the agreement frozen with it), a wedding, an invoice or a payment
//     the couple says they made, it is a customer record with money and history attached; it is refused here, by name, and
//     nothing changes. (Those are closed or cancelled through their own screens.)
//   - Archiving deletes nothing. The lead gets archivedAt and leaves the lead lists and counts; its quotations and their versions,
//     tasks, history, vendor requests and every link already shared (the couple's and the vendors') stay exactly as they are and keep
//     working. The lead can still be opened (Archived in the lead list) and restored.
// The lead is read through the caller's business scope (lib/ownership), so a lead of another business is simply not found.
type Db = typeof prisma;

export interface LeadDeletionDeps {
  db: Db;
}

export interface DeleteCheck {
  name: string;
  archived: boolean; // already archived
  canDelete: boolean; // may be archived
  blockers: string[]; // why not, in plain words
  kept: { quotations: number; tasks: number; notes: number; vendorEnquiries: number }; // all of it stays with the archived lead
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function createLeadDeletionService(deps: LeadDeletionDeps = { db: prisma }) {
  async function founder(actorId: string) {
    const me = await deps.db.user.findUnique({ where: { id: actorId }, select: { roles: { select: { role: true } } } });
    if (!me || !me.roles.some((r) => r.role === Role.SUPER_ADMIN)) throw new NotFoundError('Lead', 'delete');
  }

  async function nameOf(db: Db, sourceType: SourceType, id: string): Promise<{ name: string; archived: boolean } | null> {
    if (sourceType === 'LEAD') {
      const row = await db.lead.findUnique({ where: { id }, select: { phone: true, archivedAt: true } });
      return row ? { name: row.phone, archived: !!row.archivedAt } : null;
    }
    const select = { name: true, phone: true, archivedAt: true } as const;
    const row = sourceType === 'ENQUIRY' ? await db.enquiry.findUnique({ where: { id }, select }) : await db.consultation.findUnique({ where: { id }, select });
    return row ? { name: row.name || row.phone, archived: !!row.archivedAt } : null;
  }

  async function setArchived(db: Db, sourceType: SourceType, id: string, data: { archivedAt: Date | null; archivedById: string | null }) {
    if (sourceType === 'LEAD') await db.lead.update({ where: { id }, data });
    else if (sourceType === 'ENQUIRY') await db.enquiry.update({ where: { id }, data });
    else await db.consultation.update({ where: { id }, data });
  }

  async function check(db: Db, sourceType: SourceType, id: string): Promise<DeleteCheck> {
    const found = await nameOf(db, sourceType, id);
    if (found === null) throw new NotFoundError('Lead', id);
    const subject = subjectWhere(sourceType, id);

    const quotations = await db.quotation.findMany({
      where: subject,
      select: { id: true, booking: { select: { id: true } }, agreements: { select: { id: true } }, _count: { select: { invoices: true, paymentSubmissions: true } } },
    });
    // A booking made straight from the website form (no quotation) points at the enquiry / consultation itself.
    const directBookings = sourceType === 'LEAD' ? 0 : await db.booking.count({ where: sourceType === 'ENQUIRY' ? { enquiryId: id } : { consultationId: id } });
    const wedding = await db.wedding.findFirst({
      where: sourceType === 'LEAD' ? { sourceLeadId: id } : sourceType === 'ENQUIRY' ? { OR: [{ sourceEnquiryId: id }, { sourceBooking: { enquiryId: id } }] } : { OR: [{ sourceConsultationId: id }, { sourceBooking: { consultationId: id } }] },
      select: { weddingNumber: true },
    });

    const booked = quotations.filter((q) => q.booking).length + directBookings;
    const agreements = quotations.filter((q) => q.agreements.length > 0).length; // whole-quotation or per confirmation (PR 8)
    const invoices = quotations.reduce((n, q) => n + q._count.invoices, 0);
    const claims = quotations.reduce((n, q) => n + q._count.paymentSubmissions, 0);
    const blockers = [
      wedding ? `it became wedding ${wedding.weddingNumber}` : null,
      booked ? `it has ${plural(booked, 'booking')}` : null,
      agreements ? `it has ${plural(agreements, 'booking agreement')}` : null,
      invoices ? `it has ${plural(invoices, 'invoice')}` : null,
      claims ? `the couple reported ${plural(claims, 'payment')}` : null,
    ].filter((b): b is string => b !== null);

    const [tasks, notes, vendorEnquiries] = await Promise.all([db.task.count({ where: subject }), db.activityLog.count({ where: subject }), db.vendorEnquiry.count({ where: subject })]);
    return { name: found.name, archived: found.archived, canDelete: blockers.length === 0, blockers, kept: { quotations: quotations.length, tasks, notes, vendorEnquiries } };
  }

  return {
    // What deleting would do — shown to the founder before they confirm.
    async preview(actorId: string, sourceType: SourceType, id: string): Promise<DeleteCheck> {
      await founder(actorId);
      return check(deps.db, sourceType, id);
    },

    // Archive: nothing is deleted (see the rules at the top).
    async remove(actorId: string, sourceType: SourceType, id: string): Promise<{ archived: true; name: string }> {
      await founder(actorId);
      return deps.db.$transaction(async (tx) => {
        const db = tx as unknown as Db;
        const found = await check(db, sourceType, id); // again, inside the transaction: nothing may have been booked meanwhile
        if (!found.canDelete) throw new ConflictError(`This lead cannot be archived: ${found.blockers.join(', ')}. It is a customer record now.`);
        if (found.archived) throw new ConflictError('This lead is already archived');
        await setArchived(db, sourceType, id, { archivedAt: new Date(), archivedById: actorId });
        await db.activityLog.create({
          data: { type: 'STATUS_CHANGED', summary: 'Lead archived (its quotations, history and shared links are kept)', performedBy: { connect: { id: actorId } }, ...subjectCreateData(sourceType, id) },
        });
        console.info(`[lead-archive] ${actorId} archived ${sourceType} ${id} keeping ${found.kept.quotations} quotation(s)`);
        return { archived: true as const, name: found.name };
      });
    },

    // Back into the lead lists, exactly as it was.
    async restore(actorId: string, sourceType: SourceType, id: string): Promise<{ restored: true; name: string }> {
      await founder(actorId);
      return deps.db.$transaction(async (tx) => {
        const db = tx as unknown as Db;
        const found = await nameOf(db, sourceType, id);
        if (found === null) throw new NotFoundError('Lead', id);
        if (!found.archived) throw new ConflictError('This lead is not archived');
        await setArchived(db, sourceType, id, { archivedAt: null, archivedById: null });
        await db.activityLog.create({ data: { type: 'STATUS_CHANGED', summary: 'Lead restored from the archive', performedBy: { connect: { id: actorId } }, ...subjectCreateData(sourceType, id) } });
        return { restored: true as const, name: found.name };
      });
    },
  };
}

export const leadDeletionService = createLeadDeletionService();
