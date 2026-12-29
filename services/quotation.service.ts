import { prisma } from '@/lib/prisma';
import { CUSTOM_FUNCTION_MAX } from '@/lib/wedding/lineFunctions';
import { claimHallsForAcceptance } from './hallHold.service';
import type { Prisma } from '@/generated/prisma/client';
import { ActivityType } from '@/generated/prisma/enums';
import { ConflictError, DuplicateError, NotFoundError, ValidationError } from '@/lib/errors';
import { describeSourceConflict } from '@/lib/quotation/conflict';
import { isSourceKeyRule } from '@/lib/duplicateConstraint';
import { subjectCreateData, subjectWhere } from '@/lib/crm/subject';
import { lockNumberBucket, monthBucket, nextSequenceNumber } from '@/lib/numbering';
import { calculateQuotationTotals } from '@/lib/quotation/totals';
import { formatQuoteDate } from '@/lib/quotation/message';
import { pickVenueTerms, type TermsVendor } from '@/lib/quotation/terms';
import { planBookingFromQuotation, resolveSourceDate, type BookingOverrides, type BookingSource } from '@/lib/quotation/booking';
import { canIssueCustomerLink, hashCustomerToken, newCustomerToken, proposalState } from '@/lib/quotation/proposal';
import {
  evaluateAcceptable,
  evaluateBookable,
  evaluateDeletable,
  evaluateEditable,
  evaluateQuotable,
  evaluateRejectable,
  evaluateRevisable,
  evaluateSendable,
  evaluateShareable,
  statusAfterRevisionDiscarded,
  type AcceptanceChannel,
} from '@/lib/quotation/rules';
import { quotationRepository, type QuotationWithItems } from '@/repositories/quotation.repository';
import { activityLogRepository } from '@/repositories/activityLog.repository';
import { bookingRepository } from '@/repositories/booking.repository';
import { enquiryRepository } from '@/repositories/enquiry.repository';
import { consultationRepository } from '@/repositories/consultation.repository';
import { leadRepository } from '@/repositories/lead.repository';
import { findWeddingForSource } from '@/services/weddingConversion.service';
import { ensureAgreementInTx } from '@/services/agreement.service';
import { requiredConfirmation } from '@/lib/commercial/rules';
import { applyCommercialEvent } from '@/services/leadStage.service';
import type { CommercialEvent } from '@/lib/crm/stageEvents';
import type { SourceType } from '@/services/leadInbox.service';
import { currentBusiness, documentPrefix, rulesOf } from '@/lib/ownership/business';

// Quotation workflow (docs/wedding-os/08-quotation.md).
//   S1: create / edit / list / delete a DRAFT.
//   S2: send / revise / accept / reject / expire, activity trail, pipeline coupling.
//   S3: create a Booking from an accepted quotation.
// The automatic advance invoice is S4.
//
// Every mutation runs in one transaction behind advisory locks on the source and the quotation, so
// concurrent requests are serialized; the database's partial unique indexes (one open and one accepted
// quotation per source) are the backstop.

type Tx = Prisma.TransactionClient;

export interface QuotationItemInput {
  description: string;
  category?: string | null;
  functionLabel?: string | null;
  customFunction?: boolean; // D6: functionLabel is a custom-named function ("Mayra"), not a standard occasion
  eventDate?: string | null; // YYYY-MM-DD — the day this line happens (PR A)
  arrangedBySs?: boolean; // Shaadi Shopping arranges it itself (no vendor)
  vendorId?: string | null;
  unitPrice: number;
  quantity: number;
  gstRateBp?: number | null; // GST on this line in hundredths of a percent; null / absent = none (lib/quotation/lineGst.ts)
  details?: string | null; // what the line includes, frozen here — e.g. a catering menu's dishes (lib/venue/menu.ts)
}

export interface QuotationInput {
  items: QuotationItemInput[];
  discount?: number;
  gstEnabled?: boolean;
  gstAmount?: number;
  // The business's GST number to freeze on this quotation (a venue's own quotation; services/venueQuotation.service.ts). Absent = none.
  sellerGstin?: string | null;
  advanceAmount?: number;
  validUntil?: Date | null;
  terms?: string | null;
  inclusions?: string | null;
  exclusions?: string | null;
  notes?: string | null;
}

const SOURCE_LABEL: Record<SourceType, string> = { LEAD: 'lead', ENQUIRY: 'enquiry', CONSULTATION: 'consultation' };
const CHANNEL_LABEL: Record<AcceptanceChannel, string> = {
  WHATSAPP: 'WhatsApp',
  PHONE: 'phone',
  IN_PERSON: 'in person',
  OTHER: 'another channel',
  ONLINE: 'the proposal link (online)',
};
const rupees = (n: number) => `₹${n.toLocaleString('en-IN')}`;

// API shape: the stored row plus what is derived from it and must never be stored.
export function toQuotationView(q: QuotationWithItems) {
  // The link's hash never leaves the server — staff only need to know whether a live link exists.
  const { customerTokenHash, ...rest } = q;
  return {
    ...rest,
    hasCustomerLink: customerTokenHash !== null,
    // true when the couple's link was made for an earlier version that this one revises (listForSource)
    linkOnEarlierVersion: false as boolean,
    balance: q.total - q.advanceAmount,
    items: q.items.map(({ vendor, ...item }) => ({
      ...item,
      lineTotal: item.unitPrice * item.quantity,
      // Staff-facing only (who the line is for); the couple's page builds its own allow-listed view (lib/quotation/proposal.ts).
      vendor: vendor ? { id: vendor.id, name: vendor.name, city: vendor.city, category: vendor.category.name } : null,
    })),
  };
}
export type QuotationView = ReturnType<typeof toQuotationView>;

// Transaction-scoped advisory locks, same mechanism as weddingConversion's — serialize concurrent
// writers for one key; released automatically at commit/rollback. Keys are sorted so callers that take
// several always acquire them in the same order (no deadlocks).
async function lockMany(tx: Tx, keys: string[]): Promise<void> {
  for (const key of [...new Set(keys)].sort()) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`;
  }
}

const sourceKey = (sourceType: SourceType, sourceId: string) => `QUOTATION:${sourceType}:${sourceId}`;

function sourceOf(q: { enquiryId: string | null; consultationId: string | null; leadId: string | null }): {
  sourceType: SourceType;
  sourceId: string;
} {
  if (q.enquiryId) return { sourceType: 'ENQUIRY', sourceId: q.enquiryId };
  if (q.consultationId) return { sourceType: 'CONSULTATION', sourceId: q.consultationId };
  return { sourceType: 'LEAD', sourceId: q.leadId as string };
}

// Loads a quotation, takes the source + quotation locks, and RE-READS it under the lock, so the
// state checks that follow can't be raced by a concurrent request.
async function loadLocked(tx: Tx, id: string) {
  const first = await quotationRepository.findById(id, tx);
  if (!first) throw new NotFoundError('Quotation', id);
  const source = sourceOf(first);
  await lockMany(tx, [sourceKey(source.sourceType, source.sourceId), `QUOTATION:${id}`]);
  const q = await quotationRepository.findById(id, tx);
  if (!q) throw new NotFoundError('Quotation', id);
  return { q, ...source };
}

async function loadSource(sourceType: SourceType, id: string, tx: Tx | typeof prisma): Promise<unknown | null> {
  if (sourceType === 'ENQUIRY') return enquiryRepository.findById(id, tx);
  if (sourceType === 'CONSULTATION') return consultationRepository.findById(id, tx);
  return leadRepository.findById(id, tx);
}

// A SENT (or READY_TO_SHARE) quotation past its valid-until date is EXPIRED. There is no scheduler in V1, so this is applied
// lazily whenever quotations are read or acted on — which also frees the source's "open quotation" slot.
export async function expireOverdue(where: Prisma.QuotationWhereInput, tx: Tx | typeof prisma = prisma): Promise<void> {
  await tx.quotation.updateMany({
    // a partly confirmed quotation never expires: some of its services are booked (PR 8)
    where: { ...where, status: { in: ['SENT', 'READY_TO_SHARE'] }, validUntil: { lt: new Date() }, confirmations: { none: { status: 'CONFIRMED' } } },
    data: { status: 'EXPIRED' },
  });
}

// Money design v1, PR 8: a quotation with confirmed services stays SENT for the rest. Accepting it as a whole would bill the confirmed
// services twice; declining or revising it would leave confirmed services without their quotation.
async function refuseIfPartlyConfirmed(tx: Tx, quotationId: string, what: string): Promise<void> {
  const live = await tx.confirmation.findMany({ where: { quotationId, status: 'CONFIRMED' }, select: { number: true } });
  if (live.length) throw new ConflictError(`Some services of this quotation are confirmed (${live.map((c) => c.number).join(', ')}) — it cannot be ${what}`);
}

async function logEvent(
  tx: Tx,
  sourceType: SourceType,
  sourceId: string,
  type: ActivityType,
  summary: string,
  detail: string | null,
  actorId: string | null
): Promise<void> {
  await activityLogRepository.create(
    {
      type,
      summary,
      detail,
      performedBy: actorId ? { connect: { id: actorId } } : undefined,
      ...subjectCreateData(sourceType, sourceId),
    },
    tx
  );
}

// Validates the money and returns everything that gets persisted. Totals are always
// recomputed here — a client-sent total is never read.
function prepare(input: QuotationInput) {
  const gstAmount = input.gstAmount ?? 0;
  const gstEnabled = input.gstEnabled ?? false;
  if (gstAmount > 0 && !gstEnabled) {
    throw new ValidationError('Turn tax on to enter a tax amount');
  }
  if (input.items.length === 0) {
    throw new ValidationError('Add at least one line item');
  }
  const totals = calculateQuotationTotals({
    items: input.items,
    discount: input.discount,
    gstAmount,
    advanceAmount: input.advanceAmount,
  });
  return { totals, gstEnabled };
}

// Also returns what a new quotation needs from those vendors (their default terms), so create() costs no extra query.
async function assertVendorsExist(items: QuotationItemInput[], tx: Tx | typeof prisma): Promise<TermsVendor[]> {
  const ids = [...new Set(items.map((i) => i.vendorId).filter((v): v is string => !!v))];
  if (ids.length === 0) return [];
  const found = await tx.vendor.findMany({ where: { id: { in: ids } }, select: { id: true, defaultTerms: true, category: { select: { name: true } } } });
  const foundIds = new Set(found.map((v) => v.id));
  const missing = ids.find((id) => !foundIds.has(id));
  if (missing) throw new NotFoundError('Vendor', missing);
  return found.map((v) => ({ id: v.id, defaultTerms: v.defaultTerms, categoryName: v.category.name }));
}

// A line's day: a clear YYYY-MM-DD in a plausible year, or none (lib/quotation/booking.ts).
function lineDate(raw: string | null | undefined): Date | null {
  if (!raw) return null;
  const date = resolveSourceDate(raw);
  if (!date) throw new ValidationError(`The date ${raw} on a quotation line does not look right — please check it`);
  return date;
}

function itemRows(items: QuotationItemInput[]) {
  return items.map((item, index) => ({
    sortOrder: index + 1,
    description: item.description.trim(),
    category: item.category?.trim() || null,
    functionLabel: item.functionLabel?.trim().replace(/\s+/g, ' ').slice(0, CUSTOM_FUNCTION_MAX) || null,
    customFunction: !!item.customFunction && !!item.functionLabel?.trim(),
    eventDate: lineDate(item.eventDate),
    // a line with a vendor is the vendor's; only a line without one can be arranged by Shaadi Shopping
    arrangedBySs: !item.vendorId && !!item.arrangedBySs,
    vendorId: item.vendorId || null,
    unitPrice: item.unitPrice,
    quantity: item.quantity,
    gstRateBp: item.gstRateBp ?? null,
    details: item.details?.trim() || null,
  }));
}

// What a Booking needs from an Enquiry or Consultation. Both keep their date as free text, so the date
// is handed over as text and only trusted by planBookingFromQuotation if it is a clear YYYY-MM-DD.
// Also used by the proposal page (services/proposal.service.ts) for the couple's header — the customer projection there
// drops the phone number (lib/quotation/proposal.ts).
export async function bookingSourceFacts(sourceType: SourceType, sourceId: string, tx: Tx | typeof prisma): Promise<BookingSource> {
  if (sourceType === 'ENQUIRY') {
    const e = await enquiryRepository.findById(sourceId, tx);
    if (!e) throw new NotFoundError('Enquiry', sourceId);
    const guests = Number(e.guestCount);
    return {
      name: e.name,
      quotationName: e.quotationName,
      phone: e.phone,
      city: e.city,
      dateText: e.eventDate,
      guestCount: Number.isInteger(guests) && guests > 0 ? guests : null,
      eventType: e.eventType,
    };
  }
  const c = await consultationRepository.findById(sourceId, tx);
  if (!c) throw new NotFoundError('Consultation', sourceId);
  return { name: c.name, quotationName: c.quotationName, phone: c.phone, city: c.city, dateText: c.weddingDate, guestCount: c.guestCount > 0 ? c.guestCount : null, eventType: c.eventType };
}

// A unique-rule violation on a lead's quotations (one open / one accepted) is turned into a sentence naming the quotations that
// are really there, read FRESH (outside the failed transaction). Any other error passes through unchanged.
export async function explainSourceConflict(
  err: unknown,
  source: { sourceType: SourceType; sourceId: string } | null,
  trace: string[] = []
): Promise<unknown> {
  if (!(err instanceof DuplicateError) || !source) return err;
  const info = { index: err.constraint, fields: [err.field] };
  if (!isSourceKeyRule(info)) return err;
  const quotes = await quotationRepository.findMany(subjectWhere(source.sourceType, source.sourceId));
  const detail = trace.length > 0 ? ` (steps: ${trace.join(', ')})` : '';
  return new ConflictError(describeSourceConflict(SOURCE_LABEL[source.sourceType], quotes) + detail);
}

async function nextQuotationNumber(tx: Tx): Promise<string> {
  const bucket = monthBucket(documentPrefix(await currentBusiness(), 'QTN')); // per business (D6): QTN-… / SWA-QTN-…
  await lockNumberBucket(tx, bucket);
  return nextSequenceNumber(bucket, await quotationRepository.findLastNumber(bucket, tx));
}

// After a commercial event that happens outside the write that caused it (a send, a revision), bring the lead's stage in line
// (lib/crm/stageEvents.ts). Never fails the caller: the quotation is already saved, so a refusal is only logged, and the next
// event catches the stage up. Returns whether the stage moved.
async function tryAdvanceStage(sourceType: SourceType, sourceId: string, event: CommercialEvent, actorId: string | null): Promise<boolean> {
  try {
    return (await applyCommercialEvent(prisma, sourceType, sourceId, event, actorId)) !== null;
  } catch (err) {
    console.error(`quotation ${event}: pipeline advance skipped`, err);
    return false;
  }
}

export const quotationService = {
  async listForSource(sourceType: SourceType, sourceId: string): Promise<QuotationView[]> {
    await expireOverdue(subjectWhere(sourceType, sourceId));
    const rows = await quotationRepository.findMany(subjectWhere(sourceType, sourceId));
    // One link per couple: a version whose own link is empty is still reachable when an EARLIER version (that it revises) holds the
    // couple's link — the proposal page follows revisions forward. Staff see that, so they do not make a second link.
    const byId = new Map(rows.map((r) => [r.id, r]));
    const viaEarlier = (r: (typeof rows)[number]): boolean => {
      for (let prev = r.supersedesId ? byId.get(r.supersedesId) : undefined, n = 0; prev && n < 50; prev = prev.supersedesId ? byId.get(prev.supersedesId) : undefined, n++) {
        if (prev.customerTokenHash) return true;
      }
      return false;
    };
    return rows.map((r) => {
      const view = toQuotationView(r);
      // a draft is not shown on the link yet (the couple sees "being updated"), so only a version that has been sent counts
      return !view.hasCustomerLink && r.status !== 'DRAFT' && viaEarlier(r) ? { ...view, hasCustomerLink: true, linkOnEarlierVersion: true } : view;
    });
  },

  async getById(id: string): Promise<QuotationView> {
    await expireOverdue({ id });
    const row = await quotationRepository.findById(id);
    if (!row) throw new NotFoundError('Quotation', id);
    return toQuotationView(row);
  },

  // ----- S1: drafts -----

  async create(sourceType: SourceType, sourceId: string, input: QuotationInput, actorId: string | null) {
    const { totals, gstEnabled } = prepare(input);

    try {
      return await prisma.$transaction(async (tx) => {
        const vendors = await assertVendorsExist(input.items, tx);

        // Serialize concurrent creates for the same source; the partial unique index
        // (one open quotation per source) is the database backstop.
        await lockMany(tx, [sourceKey(sourceType, sourceId)]);
        await expireOverdue(subjectWhere(sourceType, sourceId), tx);

        const blocked = evaluateQuotable({
          sourceLabel: SOURCE_LABEL[sourceType],
          sourceType,
          sourceId,
          sourceExists: (await loadSource(sourceType, sourceId, tx)) !== null,
          wedding: await findWeddingForSource(sourceType, sourceId, tx),
          accepted: await quotationRepository.findFirst({ ...subjectWhere(sourceType, sourceId), status: 'ACCEPTED' }, tx),
          open: await quotationRepository.findFirst(
            { ...subjectWhere(sourceType, sourceId), status: { in: ['DRAFT', 'READY_TO_SHARE', 'SENT'] } },
            tx
          ),
        });
        if (blocked) throw blocked;

        const created = await quotationRepository.create(
          {
            ...subjectCreateData(sourceType, sourceId),
            quotationNumber: await nextQuotationNumber(tx),
            status: 'DRAFT',
            subtotal: totals.subtotal,
            discount: totals.discount,
            gstEnabled,
            gstAmount: totals.gstAmount,
            sellerGstin: input.sellerGstin?.trim() || null,
            total: totals.total,
            advanceAmount: totals.advanceAmount,
            validUntil: input.validUntil ?? null,
            // Terms typed for this quotation win; otherwise the venue's default is COPIED in (lib/quotation/terms.ts). From here
            // on the quotation owns its terms — the venue's default can change without touching it.
            terms: input.terms?.trim() || pickVenueTerms(input.items, vendors),
            inclusions: input.inclusions?.trim() || null,
            exclusions: input.exclusions?.trim() || null,
            notes: input.notes?.trim() || null,
            createdBy: actorId ? { connect: { id: actorId } } : undefined,
            items: { create: itemRows(input.items) },
          },
          tx
        );
        return toQuotationView(created);
      });
    } catch (err) {
      throw await explainSourceConflict(err, { sourceType, sourceId });
    }
  },

  async update(id: string, input: QuotationInput) {
    const { totals, gstEnabled } = prepare(input);

    return prisma.$transaction(async (tx) => {
      const { q } = await loadLocked(tx, id);
      const blocked = evaluateEditable(q.status);
      if (blocked) throw blocked;

      await assertVendorsExist(input.items, tx);
      // Items are replaced wholesale — a draft has no history worth diffing.
      await tx.quotationItem.deleteMany({ where: { quotationId: id } });
      const updated = await quotationRepository.update(
        id,
        {
          subtotal: totals.subtotal,
          discount: totals.discount,
          gstEnabled,
          gstAmount: totals.gstAmount,
          // A draft is still being written: saving it again takes the GST number as it is now. Once sent it is never saved again.
          sellerGstin: input.sellerGstin?.trim() || null,
          total: totals.total,
          advanceAmount: totals.advanceAmount,
          validUntil: input.validUntil ?? null,
          terms: input.terms?.trim() || null,
          inclusions: input.inclusions?.trim() || null,
          exclusions: input.exclusions?.trim() || null,
          notes: input.notes?.trim() || null,
          items: { create: itemRows(input.items) },
        },
        tx
      );
      return toQuotationView(updated);
    });
  },

  // Deleting a REVISION draft brings its predecessor back (sent again if still valid, else expired), so
  // abandoning a revision never leaves the customer with no current quotation.
  async deleteDraft(id: string): Promise<void> {
    await prisma.$transaction(async (tx) => {
      const { q, sourceType, sourceId } = await loadLocked(tx, id);
      const blocked = evaluateDeletable(q.status);
      if (blocked) throw blocked;

      await quotationRepository.delete(id, tx);

      if (q.supersedesId) {
        const previous = await quotationRepository.findById(q.supersedesId, tx);
        if (previous && previous.status === 'SUPERSEDED') {
          const restored = statusAfterRevisionDiscarded(previous.validUntil, new Date());
          await quotationRepository.update(previous.id, { status: restored }, tx);
          await logEvent(
            tx,
            sourceType,
            sourceId,
            ActivityType.QUOTATION_REVISED,
            `Revision ${q.quotationNumber} discarded — ${previous.quotationNumber} is ${restored === 'SENT' ? 'current again' : 'expired'}`,
            null,
            null
          );
        }
      }
    });
  },

  // ----- S2: lifecycle -----

  // DRAFT → SENT. Freezes the numbers (a SENT quotation is never edited) and logs it on the source.
  async send(id: string, actorId: string | null) {
    await expireOverdue({ id });
    const sent = await prisma.$transaction(async (tx) => {
      const { q, sourceType, sourceId } = await loadLocked(tx, id);
      const now = new Date();
      const blocked = evaluateSendable({ status: q.status, itemCount: q.items.length, validUntil: q.validUntil }, now);
      if (blocked) throw blocked;

      // Integrity check: what is stored must equal a fresh calculation from the lines.
      const fresh = calculateQuotationTotals({
        items: q.items,
        discount: q.discount,
        gstAmount: q.gstAmount,
        advanceAmount: q.advanceAmount,
      });
      if (fresh.subtotal !== q.subtotal || fresh.total !== q.total) {
        throw new Error(`Quotation ${q.quotationNumber}: stored totals do not match its line items`);
      }

      const updated = await quotationRepository.update(id, { status: 'SENT', sentAt: now }, tx);
      await logEvent(
        tx,
        sourceType,
        sourceId,
        ActivityType.QUOTATION_SENT,
        // "/send" is only called once the operator confirms they pressed Send (lib/crm/whatsappConfirm.ts), so say so.
        `Quotation ${q.quotationNumber} sent (confirmed by staff) — total ${rupees(q.total)}, advance ${rupees(q.advanceAmount)}, valid until ${formatQuoteDate(q.validUntil) ?? '—'}`,
        null,
        actorId
      );
      return { updated, sourceType, sourceId };
    });

    const stageAdvanced = await tryAdvanceStage(sent.sourceType, sent.sourceId, 'QUOTE_SENT', actorId);
    return { quotation: toQuotationView(sent.updated), stageAdvanced };
  },

  // SENT → ACCEPTED, recorded by staff on the customer's behalf (decision Q1: no customer login or link).
  async accept(id: string, input: { channel: AcceptanceChannel; note?: string | null }, actorId: string | null) {
    await expireOverdue({ id });
    return prisma.$transaction(async (tx) => {
      const { q, sourceType, sourceId } = await loadLocked(tx, id);
      const now = new Date();
      const blocked = evaluateAcceptable({ status: q.status, validUntil: q.validUntil }, now);
      if (blocked) throw blocked;
      await refuseIfPartlyConfirmed(tx, id, 'accepted as a whole — confirm the remaining services instead');
      // A hall held for another couple stops this acceptance; this couple's own hold is taken over (services/hallHold.service.ts).
      if (sourceType === 'CONSULTATION') await claimHallsForAcceptance(tx, sourceId, now);

      const note = input.note?.trim() || null;
      const updated = await quotationRepository.update(
        id,
        {
          status: 'ACCEPTED',
          // Accepted from READY_TO_SHARE: the client opened the link before staff confirmed sending — it evidently reached them.
          ...(q.status === 'READY_TO_SHARE' && !q.sentAt ? { sentAt: now } : {}),
          acceptedAt: now,
          acceptedBy: actorId ? { connect: { id: actorId } } : undefined,
          acceptedChannel: input.channel,
          acceptedNote: note,
        },
        tx
      );
      await logEvent(
        tx,
        sourceType,
        sourceId,
        ActivityType.QUOTATION_ACCEPTED,
        `Quotation ${q.quotationNumber} accepted by the customer via ${CHANNEL_LABEL[input.channel]} — total ${rupees(q.total)}${q.status === 'READY_TO_SHARE' ? ' (before staff confirmed it was sent on WhatsApp)' : ''}`,
        note,
        actorId
      );
      // The lead now reads "Accepted — booking pending". Same transaction: the acceptance and the stage never disagree.
      await applyCommercialEvent(tx, sourceType, sourceId, 'QUOTE_ACCEPTED', actorId);
      return toQuotationView(updated);
    });
  },

  // SENT → REJECTED with a required reason.
  async reject(id: string, input: { reason: string }, actorId: string | null) {
    const reason = input.reason.trim();
    if (!reason) throw new ValidationError('Say why the customer declined');
    await expireOverdue({ id });
    return prisma.$transaction(async (tx) => {
      const { q, sourceType, sourceId } = await loadLocked(tx, id);
      const blocked = evaluateRejectable(q.status);
      if (blocked) throw blocked;
      await refuseIfPartlyConfirmed(tx, id, 'declined');

      const updated = await quotationRepository.update(id, { status: 'REJECTED', rejectedAt: new Date(), rejectionReason: reason }, tx);
      await logEvent(tx, sourceType, sourceId, ActivityType.QUOTATION_REJECTED, `Quotation ${q.quotationNumber} rejected`, reason, actorId);
      return toQuotationView(updated);
    });
  },

  // ACCEPTED → a Booking (status NEW) whose lines and prices come from the quotation (S3). Confirming the
  // booking afterwards uses the existing PUT /api/bookings/[id] → convertBookingToWedding. The wedding date
  // must be known here so the booking can never get stuck at conversion; staff supply it when the source
  // has no clear one. One Booking per quotation: Booking.quotationId is unique, so a racing second request
  // fails cleanly at the database as well as at the check below.
  async createBooking(id: string, overrides: BookingOverrides, actorId: string | null) {
    return prisma.$transaction(async (tx) => {
      const { q, sourceType, sourceId } = await loadLocked(tx, id);
      const blocked = evaluateBookable({
        status: q.status,
        sourceType,
        sourceLabel: SOURCE_LABEL[sourceType],
        hasBooking: (await tx.booking.findFirst({ where: { quotationId: id }, select: { id: true } })) !== null,
        wedding: sourceType === 'LEAD' ? null : await findWeddingForSource(sourceType, sourceId, tx),
      });
      if (blocked) throw blocked;
      // Checked again when the booking is made: a hall held for another couple is never booked over.
      if (sourceType === 'CONSULTATION') await claimHallsForAcceptance(tx, sourceId, new Date());

      const vendorIds = [...new Set(q.items.map((i) => i.vendorId).filter((v): v is string => !!v))];
      const vendorRows = vendorIds.length
        ? await tx.vendor.findMany({ where: { id: { in: vendorIds } }, select: { id: true, name: true, category: { select: { name: true } } } })
        : [];
      const plan = planBookingFromQuotation({
        quotation: q,
        source: await bookingSourceFacts(sourceType, sourceId, tx),
        vendors: new Map(vendorRows.map((v) => [v.id, { name: v.name, categoryName: v.category.name }])),
        overrides,
      });

      const booking = await bookingRepository.create(
        {
          name: plan.name,
          phone: plan.phone,
          city: plan.city,
          total: plan.total,
          status: 'NEW',
          weddingDate: plan.weddingDate,
          weddingType: plan.weddingType,
          guestCount: plan.guestCount,
          quotation: { connect: { id } },
          ...(sourceType === 'ENQUIRY' ? { enquiry: { connect: { id: sourceId } } } : { consultation: { connect: { id: sourceId } } }),
          items: { create: plan.items },
        },
        tx
      );
      // Money v1: the agreement is frozen now, and its advance invoice (the 25% needed to confirm) exists from this moment — payment
      // has to be possible BEFORE the booking is confirmed. Same transaction: a booking never exists without its agreement.
      await ensureAgreementInTx(tx, { quotationId: id, booking, actorId });
      // The business's own rule (a venue may set its own) — the same one ensureAgreementInTx just froze into the agreement.
      const rules = rulesOf(await currentBusiness());
      await logEvent(
        tx,
        sourceType,
        sourceId,
        ActivityType.STATUS_CHANGED,
        `Booking created from quotation ${q.quotationNumber} — ${rupees(plan.total)}. It is confirmed once ${rules.confirmationPercent}% (${rupees(requiredConfirmation(plan.total, rules))}) is received`,
        null,
        actorId
      );
      return booking;
    });
  },

  // SENT / REJECTED / EXPIRED → a new DRAFT (revision + 1) copied from it. A SENT original is marked
  // SUPERSEDED at once (a source can have only one open quotation); discarding the draft restores it.
  async revise(id: string, actorId: string | null) {
    // A short trace of how far the transaction got and how long each stage took. It only surfaces if the database refuses the
    // new draft, so an unexpected refusal can be traced to the exact step instead of guessed at.
    const started = Date.now();
    const trace: string[] = [];
    const mark = (step: string) => trace.push(`${step} @${Date.now() - started}ms`);
    try {
      await expireOverdue({ id });
      mark('expiry checked');
      const revised = await prisma.$transaction(async (tx) => {
        const { q, sourceType, sourceId } = await loadLocked(tx, id);
        mark(`locked, was ${q.status}`);
        const blocked = evaluateRevisable(q.status);
        if (blocked) throw blocked;
        await refuseIfPartlyConfirmed(tx, id, 'revised yet (revising with confirmed services locked comes in the next update)');

        const label = SOURCE_LABEL[sourceType];
        if (await tx.quotation.findFirst({ where: { supersedesId: id }, select: { id: true } })) {
          throw new ConflictError('This quotation was already revised');
        }
        const where = subjectWhere(sourceType, sourceId);
        const accepted = await quotationRepository.findFirst({ ...where, status: 'ACCEPTED' }, tx);
        if (accepted) {
          throw new ConflictError(`This ${label} already has an accepted quotation (${accepted.quotationNumber})`);
        }
        const open = await quotationRepository.findFirst({ ...where, status: { in: ['DRAFT', 'READY_TO_SHARE', 'SENT'] }, id: { not: id } }, tx);
        if (open) {
          throw new ConflictError(`This ${label} already has an open quotation (${open.quotationNumber}) — finish it first`);
        }

        const quotationNumber = await nextQuotationNumber(tx);
        mark(`numbered ${quotationNumber}`);
        // Status first: the old SENT quotation must stop being "open" before the new draft is inserted.
        // One link per couple (22 Nov 2026, replaces decision D7): the couple's link is NOT killed by a revision. It stays on the
        // original, and the proposal page follows the revisions forward to the newest version that has been sent (while the new
        // one is still a draft the couple sees "your proposal is being updated"). "Create a new link" still retires every older one.
        if (q.status === 'SENT') {
          const replaced = await quotationRepository.update(id, { status: 'SUPERSEDED' }, tx);
          mark(`original now ${replaced.status}`);
        }
        mark('saving the draft');
        const revision = await quotationRepository.create(
          {
            ...subjectCreateData(sourceType, sourceId),
            quotationNumber,
            revision: q.revision + 1,
            supersedes: { connect: { id } },
            status: 'DRAFT',
            subtotal: q.subtotal,
            discount: q.discount,
            gstEnabled: q.gstEnabled,
            gstAmount: q.gstAmount,
            sellerGstin: q.sellerGstin,
            total: q.total,
            advanceAmount: q.advanceAmount,
            validUntil: null, // a revision must be given a fresh valid-until date before it is sent
            terms: q.terms,
            inclusions: q.inclusions,
            exclusions: q.exclusions,
            // Never copied: customerTokenHash / customerTokenCreatedAt / customerViewedAt / changesRequested* — a revision
            // starts with no link, no view and no open request.
            notes: q.notes,
            createdBy: actorId ? { connect: { id: actorId } } : undefined,
            items: {
              create: q.items.map((item) => ({
                sortOrder: item.sortOrder,
                description: item.description,
                category: item.category,
                functionLabel: item.functionLabel,
                customFunction: item.customFunction,
                eventDate: item.eventDate,
                arrangedBySs: item.arrangedBySs,
                vendorId: item.vendorId,
                unitPrice: item.unitPrice,
                quantity: item.quantity,
                gstRateBp: item.gstRateBp,
                details: item.details,
              })),
            },
          },
          tx
        );
        await logEvent(
          tx,
          sourceType,
          sourceId,
          ActivityType.QUOTATION_REVISED,
          `Quotation ${q.quotationNumber} revised — new draft ${quotationNumber} (revision ${revision.revision})`,
          null,
          actorId
        );
        return { view: toQuotationView(revision), sourceType, sourceId };
      });
      // A revised quotation means the customer is negotiating; the stage follows (never fails the revise).
      await tryAdvanceStage(revised.sourceType, revised.sourceId, 'QUOTE_REVISED', actorId);
      return revised.view;
    } catch (err) {
      const first = err instanceof DuplicateError ? await quotationRepository.findById(id) : null;
      throw await explainSourceConflict(err, first ? sourceOf(first) : null, trace);
    }
  },

  // ----- CRM "Share on WhatsApp" (20 Nov 2026) -----

  // DRAFT → READY_TO_SHARE, and a new client link, in one step. The quotation is NOT sent: WhatsApp may be blocked, cancelled
  // or never sent. Only staff confirming "Yes, it's sent" (send()) makes it SENT; "Not sent" (cancelShare) makes it a draft
  // again. A second click is refused (evaluateShareable) so it can never replace a link already in the client's WhatsApp.
  async prepareShare(id: string, actorId: string | null): Promise<{ quotation: QuotationView; token: string }> {
    await expireOverdue({ id });
    return prisma.$transaction(async (tx) => {
      const { q, sourceType, sourceId } = await loadLocked(tx, id);
      const blocked = evaluateShareable({ status: q.status, itemCount: q.items.length, validUntil: q.validUntil }, new Date());
      if (blocked) throw blocked;
      const fresh = calculateQuotationTotals({ items: q.items, discount: q.discount, gstAmount: q.gstAmount, advanceAmount: q.advanceAmount });
      if (fresh.subtotal !== q.subtotal || fresh.total !== q.total) {
        throw new Error(`Quotation ${q.quotationNumber}: stored totals do not match its line items`);
      }
      const token = newCustomerToken();
      const updated = await quotationRepository.update(
        id,
        { status: 'READY_TO_SHARE', customerTokenHash: hashCustomerToken(token), customerTokenCreatedAt: new Date() },
        tx
      );
      await logEvent(
        tx,
        sourceType,
        sourceId,
        ActivityType.NOTE,
        `Quotation ${q.quotationNumber} ready to share — client link created and WhatsApp opened. Not marked as sent until staff confirm.`,
        null,
        actorId
      );
      return { quotation: toQuotationView(updated), token };
    });
  },

  // READY_TO_SHARE → DRAFT: the message was not sent (WhatsApp cancelled, wrong chat …). Its links — never shared — are discarded,
  // so nothing the client might still open points at a quotation that can now change. (A SENT quotation's links never stop working.)
  async cancelShare(id: string, actorId: string | null): Promise<QuotationView> {
    return prisma.$transaction(async (tx) => {
      const { q, sourceType, sourceId } = await loadLocked(tx, id);
      if (q.status !== 'READY_TO_SHARE') throw new ConflictError(`This quotation is ${q.status.toLowerCase().replace(/_/g, ' ')}, not waiting to be shared`);
      const updated = await quotationRepository.update(id, { status: 'DRAFT', customerTokenHash: null }, tx);
      await tx.quotationEarlierLink.deleteMany({ where: { quotationId: id } }); // allowed by the DB only while the quotation is unsent
      await logEvent(tx, sourceType, sourceId, ActivityType.NOTE, `Quotation ${q.quotationNumber} not sent — back to draft; its unsent client link is discarded`, null, actorId);
      return toQuotationView(updated);
    });
  },

  // ----- Proposal link (08-quotation.md §15, decisions D2/D7) -----

  // A NEW secret link for a SENT, still-valid quotation — or an ACCEPTED one (Roadmap 1.4: the link carries payments §20 and reviews
  // §21, so a couple who lost it needs a new one). Every link made before keeps working (6 Dec 2026): this quotation's earlier one
  // is kept in quotation_earlier_links, and earlier versions keep theirs (the page follows revisions forward). Only the hash is
  // stored; the raw token is returned exactly once, to be shown to staff and never again.
  async issueCustomerLink(id: string, actorId: string | null): Promise<{ token: string }> {
    await expireOverdue({ id });
    return prisma.$transaction(async (tx) => {
      const { q, sourceType, sourceId } = await loadLocked(tx, id);
      if (!canIssueCustomerLink(proposalState(q, new Date()))) {
        throw new ConflictError('A customer link can only be created for a sent quotation that is still valid, or an accepted one');
      }
      const token = newCustomerToken();
      if (q.customerTokenHash) await tx.quotationEarlierLink.create({ data: { quotationId: id, tokenHash: q.customerTokenHash, createdAt: q.customerTokenCreatedAt } });
      await quotationRepository.update(id, { customerTokenHash: hashCustomerToken(token), customerTokenCreatedAt: new Date() }, tx);
      const earlier = await tx.quotation.count({ where: { ...subjectWhere(sourceType, sourceId), customerTokenHash: { not: null }, id: { not: id } } });
      await logEvent(
        tx,
        sourceType,
        sourceId,
        ActivityType.NOTE,
        `Proposal link created for ${q.quotationNumber} (revision ${q.revision})${q.customerTokenHash || earlier > 0 ? ' — the link shared earlier keeps working too' : ''}`,
        null,
        actorId
      );
      return { token };
    });
  },

  // "Turn off link" is gone (6 Dec 2026): a link the couple were given never stops working — whatever happens to the quotation, it
  // shows where it stands. A link not yet confirmed as sent is discarded with "Not sent" (cancelShare). Kept so an old screen gets
  // a clear answer instead of an error.
  async revokeCustomerLink(id: string): Promise<never> {
    const q = await prisma.quotation.findUnique({ where: { id }, select: { status: true } });
    if (!q) throw new NotFoundError('Quotation', id);
    throw new ConflictError(
      q.status === 'READY_TO_SHARE'
        ? 'This link has not been confirmed as sent — use "Not sent" to discard it'
        : 'A link the couple were given keeps working: it cannot be turned off. It always shows where the quotation stands.'
    );
  },
};
