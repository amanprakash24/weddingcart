import { ensureAdvanceInvoice } from '@/services/advanceInvoice.service';
import { assertAgreementSatisfiedInTx, assertQuotationMayConfirm, attachAgreementToWedding } from '@/services/agreement.service';
import { quotationRepository } from '@/repositories/quotation.repository';
import { applyCommercialEvent } from '@/services/leadStage.service';
import { subjectWhere } from '@/lib/crm/subject';
import { generateWeddingNumber } from '@/services/documentNumber.service';
import { agreedPriceFor, planVendorlessItem } from '@/lib/booking/unassigned';
import { netShares } from '@/lib/booking/allocate';
import { planLineFunctions } from '@/lib/wedding/lineFunctions';
import { COUPLE_SIGN_IN_TASK } from '@/lib/customer/weddingLink';
import { prisma } from '@/lib/prisma';
import { bookingRepository } from '@/repositories/booking.repository';
import { weddingRepository } from '@/repositories/wedding.repository';
import { weddingEventRepository } from '@/repositories/weddingEvent.repository';
import { vendorBookingRepository } from '@/repositories/vendorBooking.repository';
import { taskRepository } from '@/repositories/task.repository';
import { activityLogRepository } from '@/repositories/activityLog.repository';
import { timelineMilestoneRepository } from '@/repositories/timelineMilestone.repository';
import { leadRepository } from '@/repositories/lead.repository';
import { enquiryRepository } from '@/repositories/enquiry.repository';
import { consultationRepository } from '@/repositories/consultation.repository';
import { DEFAULT_MILESTONE_SEQUENCE } from '@/lib/wedding/timeline';
import { isWeddingKind } from '@/lib/wedding/checklist';
import { InvalidTransitionError, NotFoundError, ConversionLockedError } from '@/lib/errors';
import type { SourceType } from '@/services/leadInbox.service';
import { Prisma, type Wedding, type Lead, type Enquiry, type Consultation } from '@/generated/prisma/client';
import { weddingCustomerFields } from '@/lib/customer/weddingLink';
import { PLATFORM_BUSINESS_ID } from '@/lib/ownership/owned';
// Namespace import, looked up when called: unit tests that replace modules with partial stubs can still load this one.
import * as vendorQuotationModule from '@/services/vendorQuotation.service';
import { applyPreparationInTx } from '@/services/eventPreparation.service';
import { FUNCTION_TYPES, mainFunctionFor, type FunctionType } from '@/lib/wedding/functions';

type Tx = Prisma.TransactionClient;
type ConvertibleSubject = Lead | Enquiry | Consultation;


// The order a wedding runs: by day, then by occasion (custom-named ones, "Other", last that day).
function runningOrder(fns: { type: FunctionType; date: Date }[]): number[] {
  return fns.map((_, i) => i).sort((a, b) => fns[a].date.getTime() - fns[b].date.getTime() || FUNCTION_TYPES.indexOf(fns[a].type) - FUNCTION_TYPES.indexOf(fns[b].type));
}
const inRunningOrder = <T extends { type: FunctionType; date: Date }>(fns: T[]): T[] => runningOrder(fns).map((i) => fns[i]);
// A business's own booking: the functions its lines name. A booking from before lines carried functions: one "Wedding".
const ownBusinessOrPlain = (own: boolean, fns: { type: FunctionType; label: string | null; date: Date }[], weddingDate: Date, eventKind?: string | null) =>
  own ? fns : [{ ...mainFunctionFor(eventKind), date: weddingDate }];

export class InvalidBookingStateError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidBookingStateError';
  }
}

// A conversion is a long, multi-step transaction (wedding, event, milestones, one vendor booking and task per item,
// and now the advance invoice). Prisma's default interactive-transaction limit is 5 seconds, which a conversion
// can exceed once the database is a network hop away or when it waits on a lock held by another conversion — the
// failure showed up as "Transaction API error: A query cannot be executed on an expired transaction" when two
// conversions ran at once. Give it room; a genuinely stuck transaction still fails.
const CONVERSION_TX_OPTIONS = { maxWait: 10_000, timeout: 30_000 };

// Concurrency fix (production-integrity fix, round 2): the duplicate-Wedding
// guard used to run its "does a Wedding already exist for this
// Booking/Enquiry/Consultation?" check *before* opening the write
// transaction. Two concurrent conversions for the same source (e.g. two
// Bookings created from the same Enquiry, both confirmed within the same
// second) could both observe "no Wedding yet" and both proceed to create
// one — the DB's per-column @unique constraints on Wedding.sourceBookingId/
// sourceLeadId/sourceEnquiryId/sourceConsultationId only catch a race on the
// *exact same* source column; they don't see the cross-path case (a
// Booking-path Wedding and a CRM-path Wedding for the same underlying
// Enquiry/Consultation use different unique columns, so nothing at the DB
// level stops both inserts).
//
// Fixed with a Postgres transaction-scoped advisory lock
// (pg_advisory_xact_lock), taken as the first statement inside the write
// transaction, keyed on every source identity this conversion touches. A
// second, concurrent conversion for the same key blocks until the first
// transaction commits or rolls back (the lock auto-releases either way —
// no separate unlock/cleanup needed), then re-runs its own "does a Wedding
// already exist" check against data that is now guaranteed committed. This
// makes the check-then-create atomic without needing SERIALIZABLE isolation
// or client-side retry logic.
async function acquireConversionLock(tx: Tx, keys: string[]): Promise<void> {
  // Sorted for a deterministic global lock-acquisition order — not
  // currently reachable by any real deadlock (see call sites), but cheap
  // insurance against one being introduced later by a caller that acquires
  // more than one key.
  for (const key of [...new Set(keys)].sort()) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`;
  }
}

// Track B (2026-07-19): prepares the Booking -> Wedding conversion pipeline
// ahead of Milestone 3/4 landing — NOT wired to any live route yet, and does
// not change current (Mongo-backed) production behavior. This is the exact
// pipeline named as "the first Wedding OS implementation":
//   Booking(CONFIRMED) -> Wedding -> WeddingEvent -> VendorBooking -> Tasks -> ActivityLog
//
// Deliberately stops there — Invoice/Payment creation is NOT included in this
// pass, matching the scoped pipeline as specified. Whether/when an Invoice
// gets auto-created on conversion is still the open question flagged in
// docs/wedding-os/schema-draft-1-notes.md, not resolved here.
export async function convertBookingToWedding(bookingId: string): Promise<Wedding> {
  const booking = await bookingRepository.findById(bookingId);
  if (!booking) {
    throw new InvalidBookingStateError(`Booking not found: ${bookingId}`);
  }
  if (booking.status !== 'CONFIRMED') {
    throw new InvalidBookingStateError(
      `Booking ${bookingId} is not CONFIRMED (status: ${booking.status}) — conversion only runs on confirmed bookings`
    );
  }
  if (!booking.weddingDate) {
    // Historical booking predating the checkout weddingDate field (see
    // prisma/schema.prisma's Booking.weddingDate comment) — the resolved
    // decision was that a date is required for conversion, collected at
    // checkout for new bookings. A pre-existing booking without one can't be
    // converted until a coordinator backfills it — not a silent default.
    throw new InvalidBookingStateError(
      `Booking ${bookingId} has no weddingDate — cannot convert until one is set`
    );
  }

  // Concurrency fix: everything that decides "does a Wedding already exist
  // for this source?" now runs *inside* the transaction, after the advisory
  // lock below, instead of before it — see acquireConversionLock's comment.
  // Locked on every source identity this booking touches: its own id (so a
  // double-submit of the same confirm action is safe) plus its linked
  // Enquiry/Consultation, if any (so this can't race a concurrent CRM-path
  // or different-Booking-path conversion for the same underlying source).
  const lockKeys = [`BOOKING:${booking.id}`];
  if (booking.enquiryId) lockKeys.push(`ENQUIRY:${booking.enquiryId}`);
  if (booking.consultationId) lockKeys.push(`CONSULTATION:${booking.consultationId}`);

  return prisma.$transaction(async (tx) => {
    await acquireConversionLock(tx, lockKeys);

    // Idempotent — a Booking should never spawn two Weddings. Re-running
    // this (e.g. a retried request) against an already-converted booking
    // returns the existing Wedding rather than erroring or duplicating.
    const existing = await weddingRepository.findBySourceBookingId(bookingId, tx);
    if (existing) {
      return existing;
    }

    // Money v1: a wedding is created only for a booking whose agreement has received its confirmation amount (25% of the accepted
    // quotation). Checked here too — not only where the booking is confirmed — so nothing else can create a wedding early. Reads only;
    // an agreement made under the old flow (or a booking with no quotation) passes untouched.
    if (booking.quotationId) await assertAgreementSatisfiedInTx(tx, booking.quotationId);

    // Cross-path duplicate-Wedding guard (production-integrity fix) — if
    // this booking is linked to an Enquiry/Consultation (e.g. created via
    // the admin "Create Booking" action) that already produced a Wedding
    // through the separate CRM pipeline (or through a different Booking
    // under the same source), refuse rather than silently creating a
    // second Wedding for the same underlying customer request.
    // findWeddingForSource() checks both the direct CRM-path FK and any
    // other linked Booking's own conversion, so this one call covers both
    // duplicate directions. Now safe to trust: the advisory lock above
    // guarantees no concurrent transaction for the same Enquiry/
    // Consultation can be interleaved between this read and this
    // transaction's own writes below.
    //
    // Thrown, not returned — unlike convertLeadToWedding's "return the
    // existing Wedding" idempotency below. If this returned someone else's
    // Wedding here, *this* booking would never get its own sourceBookingId
    // link, leaving Booking.wedding permanently null even though the confirm
    // action "succeeded" (and silently breaking the "Open Wedding Workspace"
    // link on the Bookings tab, PR #85, for this booking). Surfacing this
    // explicitly — via the error-alert handling already built for this route
    // in PR #84 — is clearer than a silent redirect to a Wedding this
    // specific booking isn't actually linked to. Ordered after the
    // same-booking idempotency check above so a genuine retry of an
    // already-converted booking is never affected by this guard.
    if (booking.enquiryId) {
      const viaEnquiry = await findWeddingForSource('ENQUIRY', booking.enquiryId, tx);
      if (viaEnquiry) {
        throw new ConversionLockedError(
          `This booking's enquiry already converted to Wedding ${viaEnquiry.weddingNumber}`
        );
      }
    }
    if (booking.consultationId) {
      const viaConsultation = await findWeddingForSource('CONSULTATION', booking.consultationId, tx);
      if (viaConsultation) {
        throw new ConversionLockedError(
          `This booking's consultation already converted to Wedding ${viaConsultation.weddingNumber}`
        );
      }
    }

    const weddingNumber = await generateWeddingNumber(tx);

    const wedding = await weddingRepository.create(
      {
        weddingNumber,
        status: 'PLANNING',
        source: 'BOOKING',
        primaryDate: booking.weddingDate!,
        city: booking.city,
        guestCount: booking.guestCount,
        weddingType: booking.weddingType,
        totalBudget: booking.total,
        sourceBooking: { connect: { id: booking.id } },
        ...(await weddingCustomerFields(tx, booking.phone)), // the couple's login (MASTER-GAP-ANALYSIS §2.4.1)
      },
      tx
    );

    // A business's OWN booking (a venue's, a vendor's — not Shaadi Shopping's): its lines are what the business itself provides.
    // The wedding gets the functions its quotation names — standard or custom-named (D6), each on its line's day, or the wedding
    // date when the line has none — and no vendor booking or "assign a vendor" task is made: there is no vendor to find.
    const ownBooking = !!booking.businessId && booking.businessId !== PLATFORM_BUSINESS_ID;
    const ownFunctions: { type: FunctionType; label: string | null; date: Date }[] = [];
    if (ownBooking && booking.quotationId) {
      const lines = await tx.quotationItem.findMany({ where: { quotationId: booking.quotationId }, select: { id: true, functionLabel: true, eventDate: true, customFunction: true } });
      ownFunctions.push(...inRunningOrder(planLineFunctions(lines.map((l) => ({ key: l.id, functionLabel: l.functionLabel, eventDate: l.eventDate, customFunction: l.customFunction })), booking.weddingDate!).created));
    }
    // Nothing named → the one function the event itself is (13 Dec 2026: a birthday starts with "Birthday", a wedding with "Wedding").
    if (ownFunctions.length === 0) ownFunctions.push({ ...mainFunctionFor(booking.weddingType), date: booking.weddingDate! });
    // Shaadi Shopping's booking (PR A, corrected 26 Nov 2026). Each quotation line carries its day and, when it is part of one, its
    // function — an occasion (Haldi, Wedding …). A service (Accommodation, Catering, a hall …) need not be part of any function: it
    // is a service of the wedding on its own day. Functions are made only for the occasions the lines name (lib/wedding/lineFunctions.ts)
    // — never from a service's name. A booking made before lines carried this (no quotationItemId on any item) gets the one "Wedding"
    // function with everything under it, exactly as before.
    const lineFacts =
      !ownBooking && booking.quotationId
        ? await tx.quotationItem.findMany({
            where: { quotationId: booking.quotationId },
            select: { id: true, functionLabel: true, customFunction: true, eventDate: true, category: true, description: true, arrangedBySs: true },
          })
        : [];
    const factOf = new Map(lineFacts.map((l) => [l.id, l]));
    const facts = (item: (typeof booking.items)[number]) => (item.quotationItemId ? factOf.get(item.quotationItemId) : undefined);
    const linesKnowFunctions = !ownBooking && booking.items.some((item) => facts(item));

    const weddingEvents: { id: string }[] = [];
    const eventOfItem = new Map<string, { id: string } | null>();
    if (ownBooking || !linesKnowFunctions) {
      for (const fn of ownBusinessOrPlain(ownBooking, ownFunctions, booking.weddingDate!, booking.weddingType)) {
        weddingEvents.push(await weddingEventRepository.create({ wedding: { connect: { id: wedding.id } }, type: fn.type, label: fn.label, date: fn.date, city: booking.city }, tx));
      }
    } else {
      const plan = planLineFunctions(
        booking.items.map((item) => ({ key: item.id, functionLabel: facts(item)?.functionLabel ?? null, eventDate: facts(item)?.eventDate ?? null, customFunction: facts(item)?.customFunction ?? false })),
        booking.weddingDate!
      );
      // In the order the wedding runs: by day, then by occasion.
      const order = runningOrder(plan.created);
      const made = new Map<number, { id: string }>();
      for (const i of order) {
        const fn = plan.created[i];
        const ev = await weddingEventRepository.create({ wedding: { connect: { id: wedding.id } }, type: fn.type, label: fn.label, date: fn.date, city: booking.city }, tx);
        made.set(i, ev);
        weddingEvents.push(ev);
      }
      for (const [key, target] of plan.targets) eventOfItem.set(key, target && 'newIndex' in target ? made.get(target.newIndex)! : null);
    }
    // The function a service is part of — none when its line names no occasion.
    const eventFor = (item: { id: string }): { id: string } | null => (eventOfItem.has(item.id) ? eventOfItem.get(item.id)! : (weddingEvents[0] ?? null));
    const inFunction = (item: { id: string }) => {
      const ev = eventFor(item);
      return ev ? { weddingEvent: { connect: { id: ev.id } } } : {};
    };

    await activityLogRepository.create(
      {
        type: 'STATUS_CHANGED',
        summary: `Wedding ${weddingNumber} created from confirmed booking`,
        wedding: { connect: { id: wedding.id } },
      },
      tx
    );

    // One link per couple (22 Nov 2026): the couple's way into My Wedding. With no sign-in for their mobile yet, someone has to give
    // them their code (the wedding page's sign-in card) — it is a task until then, and closes itself when the code is given.
    if (!wedding.customerId) {
      await taskRepository.create(
        {
          context: 'WEDDING_TASK',
          title: COUPLE_SIGN_IN_TASK,
          description: 'Open this wedding and use “Give the couple My Wedding” to create their sign-in code, then send it on WhatsApp. Their proposal link tells them the code is on its way.',
          priority: 'HIGH',
          wedding: { connect: { id: wedding.id } },
        },
        tx
      );
    }

    // What each line may cost: its share of what was actually agreed, before tax (lib/booking/allocate.ts). A quotation that listed items
    // at full price and took a discount off the whole no longer turns into vendor budgets at full price (WED-2026-0002, 22 Nov 2026).
    const quoted = booking.quotationId ? await tx.quotation.findUnique({ where: { id: booking.quotationId }, select: { subtotal: true, discount: true } }) : null;
    const lineAmounts = booking.items.map((i) => agreedPriceFor(i));
    const shares = netShares(lineAmounts, quoted ? quoted.subtotal - quoted.discount : lineAmounts.reduce((sum, a) => sum + a, 0));

    for (const [index, item] of booking.items.entries()) {
      const share = shares[index];
      if (!item.vendorId && ownBooking) continue;
      const line = facts(item);
      // What this service is, from its quotation line (PR A): shown on its card instead of the vendor listing's category.
      const serviceFields = line
        ? {
            quotationItemId: item.quotationItemId,
            description: line.description,
            serviceCategory: line.category,
            serviceDate: line.eventDate ?? null,
            quotedPrice: agreedPriceFor(item),
            discountShare: agreedPriceFor(item) - share,
          }
        : {};
      // Arranged by Shaadi Shopping itself (PR A correction): a service of the wedding with no vendor — nobody to confirm, no work
      // order, payout or commission. It is confirmed with the couple's booking.
      if (!item.vendorId && line?.arrangedBySs) {
        const own = await vendorBookingRepository.create(
          { wedding: { connect: { id: wedding.id } }, ...inFunction(item), provider: 'SHAADI_SHOPPING', agreedPrice: share, status: 'CONFIRMED', ...serviceFields },
          tx
        );
        await activityLogRepository.create(
          { type: 'STATUS_CHANGED', summary: `Shaadi Shopping arranges "${line.description}" itself`, wedding: { connect: { id: wedding.id } }, vendorBooking: { connect: { id: own.id } } },
          tx
        );
        continue;
      }
      if (!item.vendorId) {
        // Resolved in docs/wedding-os/step4-workflow-review.md: BookingItem.vendorId
        // can be null (vendor removed since — e.g. the "Touch Of Cozy" case),
        // but VendorBooking.vendorId is required by design. Skip, log, and
        // flag for manual resolution rather than silently dropping the item
        // or loosening VendorBooking's constraint.
        // Two different reasons land here (lib/booking/unassigned.ts): a quoted custom line that never
        // had a vendor, and a legacy vendor that was removed — each gets its own honest wording.
        const plan = planVendorlessItem(item, share);
        await activityLogRepository.create(
          {
            type: 'STATUS_CHANGED',
            summary: plan.summary,
            wedding: { connect: { id: wedding.id } },
          },
          tx
        );
        await taskRepository.create(
          {
            context: 'WEDDING_TASK',
            title: plan.taskTitle,
            description: plan.taskDescription,
            priority: 'HIGH',
            wedding: { connect: { id: wedding.id } },
            ...inFunction(item),
          },
          tx
        );
        continue;
      }

      const vendorBooking = await vendorBookingRepository.create(
        {
          wedding: { connect: { id: wedding.id } },
          ...inFunction(item),
          vendor: { connect: { id: item.vendorId } },
          // the line's share of the agreed amount (unit price × quantity, less its part of any discount) — not one unit of it
          agreedPrice: share,
          status: 'PENDING_VENDOR_CONFIRMATION',
          ...serviceFields,
        },
        tx
      );

      await taskRepository.create(
        {
          context: 'WEDDING_TASK',
          title: `Confirm booking with ${item.vendorName} for "${item.packageName}"`,
          priority: 'MEDIUM',
          wedding: { connect: { id: wedding.id } },
          ...inFunction(item),
          vendorBooking: { connect: { id: vendorBooking.id } },
        },
        tx
      );

      await activityLogRepository.create(
        {
          type: 'STATUS_CHANGED',
          summary: `Vendor booking created: ${item.vendorName} for "${item.packageName}", pending confirmation`,
          wedding: { connect: { id: wedding.id } },
          vendorBooking: { connect: { id: vendorBooking.id } },
        },
        tx
      );
    }

    // Automatic advance invoice (docs/wedding-os/08-quotation.md §6.6): a booking created from an accepted
    // quotation carries its advance forward as a DRAFT invoice, inside THIS transaction — if it fails, the
    // whole conversion rolls back. No payment link here (external call; staff create it from Finance).
    if (booking.quotationId) {
      // Money v1: the agreement's advance invoice (and any payments already on it) was made when the booking was created — it now
      // belongs to this wedding. ensureAdvanceInvoice below is then a no-op (the quotation already points at its advance invoice);
      // for a booking made under the old flow it still creates the invoice exactly as before.
      await attachAgreementToWedding(tx, booking.quotationId, wedding, null);
      await ensureAdvanceInvoice(tx, {
        wedding,
        quotation: await quotationRepository.findById(booking.quotationId, tx),
        client: { name: booking.name, phone: booking.phone, city: booking.city },
        bookingId: booking.id,
        actorId: null,
      });
    }

    // The lead this booking came from now reads "Booked" — inside the same transaction as the wedding.
    if (booking.enquiryId) await applyCommercialEvent(tx, 'ENQUIRY', booking.enquiryId, 'BOOKING_CONFIRMED', null);
    if (booking.consultationId) await applyCommercialEvent(tx, 'CONSULTATION', booking.consultationId, 'BOOKING_CONFIRMED', null);

    // Vendor quotations made for this customer move to the wedding; agreed rates price its services (PR B part 2). Never confirms.
    await vendorQuotationModule.attachVendorQuotationsInTx(tx, wedding.id, { enquiryId: booking.enquiryId, consultationId: booking.consultationId }, null);
    // Whose event it is and its invitation, got ready on the lead before the payment (30 Dec 2026).
    await applyPreparationInTx(tx, wedding.id, { enquiryId: booking.enquiryId, consultationId: booking.consultationId });

    return wedding;
  }, CONVERSION_TX_OPTIONS);
}


// ---------------------------------------------------------------------------
// CRM-path conversion (domain-model.md §5.1): WON only makes a Lead/Enquiry/
// Consultation *eligible* — this function is the explicit "Create Wedding
// Workspace" action that actually creates the Wedding. Deliberately simpler
// than convertBookingToWedding: there's no BookingItem[] to walk, so no
// VendorBooking/Task-per-item loop — the coordinator adds vendor bookings
// from inside the new Workspace instead.
// ---------------------------------------------------------------------------

async function findConvertibleSubject(sourceType: SourceType, id: string): Promise<ConvertibleSubject | null> {
  if (sourceType === 'LEAD') return leadRepository.findById(id);
  if (sourceType === 'ENQUIRY') return enquiryRepository.findById(id);
  return consultationRepository.findById(id);
}

// The one place that maps {sourceType, id} to Wedding's four mutually-exclusive
// source FKs (schema comment: "Exactly one of these four is set, matching
// WeddingSource") — reused by both the eligibility/idempotency check here and
// services/leadWorkspace.service.ts's post-conversion lock guard.
//
// For ENQUIRY/CONSULTATION, also checks the cross-path case (production-
// integrity fix): a Wedding created via the *Booking* path (source=BOOKING)
// never sets sourceEnquiryId/sourceConsultationId directly, so the direct
// lookup alone can't see it. Checking through any linked Booking closes
// that gap in this one shared function — every existing caller
// (convertLeadToWedding's idempotency check, leadWorkspaceService's
// assertNotConverted and Workspace display) gets the fix automatically,
// with no changes needed at those call sites. LEAD has no Booking link
// (Booking only links to Enquiry/Consultation), so its behavior is
// unchanged.
export async function findWeddingForSource(
  sourceType: SourceType,
  id: string,
  tx: Tx | typeof prisma = prisma
): Promise<Wedding | null> {
  if (sourceType === 'LEAD') return weddingRepository.findBySourceLeadId(id, tx);
  if (sourceType === 'ENQUIRY') {
    return (await weddingRepository.findBySourceEnquiryId(id, tx)) ?? weddingRepository.findByLinkedBookingEnquiryId(id, tx);
  }
  return (await weddingRepository.findBySourceConsultationId(id, tx)) ?? weddingRepository.findByLinkedBookingConsultationId(id, tx);
}

// Who the advance invoice is addressed to, from the converting Lead/Enquiry/Consultation.
function clientFromSubject(sourceType: SourceType, subject: ConvertibleSubject, fallbackCity: string) {
  if (sourceType === 'LEAD') return { name: (subject as Lead).phone, phone: (subject as Lead).phone, city: fallbackCity };
  const s = subject as Enquiry | Consultation;
  return { name: s.quotationName ?? s.name, phone: s.phone, email: s.email, city: s.city ?? fallbackCity };
}

function subjectName(sourceType: SourceType, subject: ConvertibleSubject): string {
  if (sourceType === 'LEAD') return (subject as Lead).phone;
  return (subject as Enquiry | Consultation).name;
}

// Best-effort carryover from whichever capture table this is — same field
// mapping leadWorkspace.service.ts's toWeddingDetails() already established,
// not re-derived here. Lead has none of these fields; Enquiry/Consultation do.
function carryOverWeddingFields(sourceType: SourceType, subject: ConvertibleSubject) {
  if (sourceType === 'CONSULTATION') {
    const c = subject as Consultation;
    return { guestCount: c.guestCount, weddingType: c.eventType, totalBudget: c.totalBudget ?? undefined };
  }
  if (sourceType === 'ENQUIRY') {
    const e = subject as Enquiry;
    const guestCount = e.guestCount ? Number(e.guestCount) : NaN;
    return { guestCount: Number.isFinite(guestCount) ? guestCount : undefined, weddingType: e.eventType, totalBudget: undefined };
  }
  return { guestCount: undefined, weddingType: undefined, totalBudget: undefined };
}

export interface ConvertSourceInput {
  weddingDate: Date;
  // Required at this boundary rather than silently defaulted — Lead has no
  // city field at all, and Consultation.city is nullable, so there's no safe
  // fallback; the dialog pre-fills from the subject's own city when one
  // exists (services/leadWorkspace.service.ts's toCustomer()) but always
  // submits a value.
  city: string;
  venueName?: string;
  coordinatorId?: string;
  notes?: string;
  // Money v1: no longer read — whether the confirmation payment was received is decided from the recorded payments.
  tokenAdvanceReceived?: boolean;
}

export async function convertLeadToWedding(
  sourceType: SourceType,
  id: string,
  input: ConvertSourceInput,
  actorId: string | null
): Promise<Wedding> {
  const subject = await findConvertibleSubject(sourceType, id);
  if (!subject) {
    throw new NotFoundError(sourceType, id);
  }
  // Accepted (the customer said yes, no booking yet) is the normal way in; Booked is kept for records that reached it before
  // the commercial flow set it automatically.
  if (subject.pipelineStage !== 'ACCEPTED' && subject.pipelineStage !== 'WON') {
    throw new InvalidTransitionError(
      `Cannot create a Wedding Workspace — the customer's acceptance of a quotation has not been recorded (current stage: ${subject.pipelineStage})`
    );
  }

  // Money v1: the CRM path obeys the same 25% rule as the booking path. If the source has an accepted quotation, its agreement must
  // have received the confirmation amount — the server decides, not the dialog's "token advance received" checkbox. (A source with no
  // accepted quotation, or one made under the old flow, is outside the rule.) Checked before anything is created; a refusal creates
  // no wedding and no invoice.
  const acceptedQuotation = await quotationRepository.findFirst({ ...subjectWhere(sourceType, id), status: 'ACCEPTED' });
  if (acceptedQuotation) await assertQuotationMayConfirm(acceptedQuotation.id);

  const carryOver = carryOverWeddingFields(sourceType, subject);
  const sourceLink =
    sourceType === 'LEAD'
      ? { sourceLead: { connect: { id } } }
      : sourceType === 'ENQUIRY'
        ? { sourceEnquiry: { connect: { id } } }
        : { sourceConsultation: { connect: { id } } };

  return prisma.$transaction(async (tx) => {
    // Concurrency fix — same discipline as convertBookingToWedding: the
    // advisory lock is acquired first, then the idempotency check runs
    // against committed data only. Keyed on {sourceType, id} so this
    // correctly serializes against a concurrent convertBookingToWedding
    // call for a Booking linked to the same Enquiry/Consultation (that
    // function locks the identical `${sourceType}:${id}` key for its own
    // linked source) as well as against a second concurrent call to this
    // same function for the same subject.
    await acquireConversionLock(tx, [`${sourceType}:${id}`]);

    // Idempotent, same discipline as convertBookingToWedding — a retried
    // request against an already-converted subject returns the existing
    // Wedding rather than erroring or duplicating. Also the case that
    // absorbs the cross-path race: if a Booking-path conversion for a
    // linked Booking committed first, findWeddingForSource sees it here
    // (via the linked-booking lookup) and this returns it rather than
    // creating a second Wedding.
    const existing = await findWeddingForSource(sourceType, id, tx);
    if (existing) {
      return existing;
    }

    const weddingNumber = await generateWeddingNumber(tx);

    const wedding = await weddingRepository.create(
      {
        weddingNumber,
        status: 'PLANNING',
        source: 'CRM',
        primaryDate: input.weddingDate,
        city: input.city,
        guestCount: carryOver.guestCount,
        weddingType: carryOver.weddingType,
        totalBudget: carryOver.totalBudget,
        coordinator: input.coordinatorId ? { connect: { id: input.coordinatorId } } : undefined,
        ...sourceLink,
        ...(await weddingCustomerFields(tx, (subject as { phone: string }).phone)), // the couple's login (MASTER-GAP-ANALYSIS §2.4.1)
      },
      tx
    );

    const weddingEvent = await weddingEventRepository.create(
      {
        wedding: { connect: { id: wedding.id } },
        type: mainFunctionFor(carryOver.weddingType).type, // 13 Dec 2026: the event's own first function (a birthday's is "Birthday")
        label: mainFunctionFor(carryOver.weddingType).label ?? undefined,
        date: input.weddingDate,
        venueName: input.venueName,
        city: input.city,
      },
      tx
    );

    await activityLogRepository.create(
      {
        type: 'STATUS_CHANGED',
        summary: `Wedding ${weddingNumber} created from ${subjectName(sourceType, subject)}'s ${sourceType.toLowerCase()}`,
        detail: input.notes || null,
        wedding: { connect: { id: wedding.id } },
        performedBy: actorId ? { connect: { id: actorId } } : undefined,
      },
      tx
    );

    // On the source record's own timeline too, so Sales sees exactly where
    // the handoff happened without leaving the (now read-only) Lead Workspace.
    await activityLogRepository.create(
      {
        type: 'STATUS_CHANGED',
        summary: `Converted to Wedding ${weddingNumber}`,
        performedBy: actorId ? { connect: { id: actorId } } : undefined,
        ...(sourceType === 'LEAD'
          ? { lead: { connect: { id } } }
          : sourceType === 'ENQUIRY'
            ? { enquiry: { connect: { id } } }
            : { consultation: { connect: { id } } }),
      },
      tx
    );

    await seedDefaultWeddingContent(wedding, weddingEvent.id, input.coordinatorId, tx);

    // The source's ACCEPTED quotation, if it has one, becomes the advance invoice (same rules and same
    // transaction as the booking path; idempotent through Quotation.advanceInvoiceId).
    const quotationInTx = await quotationRepository.findFirst({ ...subjectWhere(sourceType, id), status: 'ACCEPTED' }, tx);
    if (quotationInTx) {
      await assertAgreementSatisfiedInTx(tx, quotationInTx.id); // re-checked inside the transaction: nothing early can slip in
      await attachAgreementToWedding(tx, quotationInTx.id, wedding, actorId); // the agreement's invoices and payments now belong to the wedding
    }
    await ensureAdvanceInvoice(tx, {
      wedding,
      quotation: quotationInTx,
      client: clientFromSubject(sourceType, subject, input.city),
      actorId,
    });

    // The lead reads "Booked" from this moment (a no-op if it already did).
    await applyCommercialEvent(tx, sourceType, id, 'BOOKING_CONFIRMED', actorId);

    // Vendor quotations made for this customer move to the wedding (PR B part 2).
    await vendorQuotationModule.attachVendorQuotationsInTx(tx, wedding.id, { [sourceType === 'LEAD' ? 'leadId' : sourceType === 'ENQUIRY' ? 'enquiryId' : 'consultationId']: id }, actorId);
    await applyPreparationInTx(tx, wedding.id, { [sourceType === 'LEAD' ? 'leadId' : sourceType === 'ENQUIRY' ? 'enquiryId' : 'consultationId']: id });

    return wedding;
  }, CONVERSION_TX_OPTIONS);
}

// Phase 6.4 — a coordinator should never land on an empty Workspace. Seeds
// real, already-designed content (docs/wedding-os/03-wedding-workspace.md §3's
// own default sequence, not an invented one), not placeholder rows. "Lead Won"
// starts DONE since that's literally the event that just happened; everything
// else starts PENDING and stays freely editable from here.
//
// Not (yet) applied to convertBookingToWedding — that path isn't wired to a
// live route yet either, and wasn't in scope for this pass; whoever wires it
// up should decide then whether to call this too.
async function seedDefaultWeddingContent(
  wedding: Wedding,
  weddingEventId: string,
  coordinatorId: string | undefined,
  tx: Tx
): Promise<void> {
  await timelineMilestoneRepository.createMany(
    DEFAULT_MILESTONE_SEQUENCE.map((label, index) => ({
      weddingId: wedding.id,
      label: label === 'Wedding Day' && !isWeddingKind(wedding.weddingType) ? 'Event Day' : label, // 13 Dec 2026: a birthday's last step is its Event Day
      sortOrder: index + 1,
      status: label === 'Lead Won' ? 'DONE' : 'PENDING',
    })),
    tx
  );

  await taskRepository.create(
    {
      context: 'WEDDING_TASK',
      title: 'Confirm venue & vendor bookings',
      priority: 'HIGH',
      wedding: { connect: { id: wedding.id } },
      weddingEvent: { connect: { id: weddingEventId } },
      assignedTo: coordinatorId ? { connect: { id: coordinatorId } } : undefined,
    },
    tx
  );
}
