import { prisma } from '@/lib/prisma';
import { toProposalHalls, type ProposalHall } from '@/lib/quotation/proposalHalls';
import { venueSpaceService } from '@/services/venueSpace.service';
import { ActivityType } from '@/generated/prisma/enums';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { subjectCreateData } from '@/lib/crm/subject';
import { ONLINE_CHANNEL } from '@/lib/quotation/rules';
import {
  appendChangeNote,
  eventRequestNote,
  hashCustomerToken,
  isWellFormedToken,
  proposalState,
  toAddable,
  toCustomerProposal,
  validateChangeNote,
  validateEventRequest,
  type CustomerProposal,
} from '@/lib/quotation/proposal';
import { quotationRepository, type QuotationWithItems } from '@/repositories/quotation.repository';
import { activityLogRepository } from '@/repositories/activityLog.repository';
import { bookingSourceFacts, quotationService } from '@/services/quotation.service';
import { applyCommercialEvent } from '@/services/leadStage.service';
import type { SourceType } from '@/services/leadInbox.service';
import { paymentSubmissionService, type ProofFile } from '@/services/paymentSubmission.service';
import type { ProposalPayments } from '@/lib/payments/customerPayment';
import { reviewService } from '@/services/review.service';
import type { ProposalReviews } from '@/lib/reviews/reviewView';
import { proposalBrandFor } from '@/lib/ownership/business';
import { FUNCTION_TYPE_LABELS, type Offering } from '@/lib/venue/offering';
import { OFFERING_ORDER, OFFERING_SELECT, offeringOf } from './venueOffering.service';
import { loadAgreementMoney } from '@/services/agreement.service';
import { toCoupleBooking, type CoupleBookingWedding } from '@/lib/quotation/coupleBooking';
import { upiPayeeOf, type UpiPayee } from '@/lib/payments/upi';

// Wedding Proposal (docs/wedding-os/08-quotation.md §15) — what the couple can do through the secret link.
// A thin adapter: the token is resolved to ONE quotation revision, and every rule that matters is the existing
// quotation.service one (accept, createBooking) — nothing about quotations, bookings, agreements or invoices is
// re-implemented here. The couple is anonymous: actorId is always null, the channel is ONLINE.

// The single "not valid" answer for a missing, malformed, revoked, superseded, draft or rejected link — callers
// must never reveal which of those it was.
export class ProposalNotFoundError extends NotFoundError {
  constructor() {
    super('Proposal', 'link');
  }
}

function sourceOf(q: { enquiryId: string | null; consultationId: string | null; leadId: string | null }): { sourceType: SourceType; sourceId: string } {
  if (q.enquiryId) return { sourceType: 'ENQUIRY', sourceId: q.enquiryId };
  if (q.consultationId) return { sourceType: 'CONSULTATION', sourceId: q.consultationId };
  return { sourceType: 'LEAD', sourceId: q.leadId as string };
}

// Everything this service needs from the rest of the app, passed in explicitly. The app uses the real modules
// (defaultDeps); tests pass fakes — so no test ever mocks shared modules process-wide (Bun's mock.module would leak
// into other test files).
export interface ProposalDeps {
  db: Pick<typeof prisma, '$transaction'> & { vendor: Pick<typeof prisma.vendor, 'findMany'>; vendorBooking: Pick<typeof prisma.vendorBooking, 'findMany'> };
  findByTokenHash: typeof quotationRepository.findByCustomerTokenHash;
  findById: typeof quotationRepository.findById;
  sourceFacts: typeof bookingSourceFacts;
  accept: typeof quotationService.accept;
  createBooking: typeof quotationService.createBooking;
  logActivity: typeof activityLogRepository.create;
  applyEvent: typeof applyCommercialEvent;
  payments: Pick<typeof paymentSubmissionService, 'forProposal' | 'submit'>;
  reviews: Pick<typeof reviewService, 'forProposal' | 'submit'>;
  brand: typeof proposalBrandFor;
  // The owning venue's "What we offer" list. BusinessOffering is not an owned table, so the business is always named here.
  offerings: (businessId: string) => Promise<Offering[]>;
  // "Your booking" on a business's own link: the agreement's money (Money v1, read-only) and the wedding the booking became.
  // Both run inside the business's scope (lib/quotation/proposalEntry.ts), so only that business's records can be read.
  money: typeof loadAgreementMoney;
  wedding: (id: string) => Promise<CoupleBookingWedding | null>;
  // Where a business's own customers pay (its Settings). null = it has not said, and its link then shows no payment at all.
  payTo: (businessId: string) => Promise<UpiPayee | null>;
  // "Your hall": a venue's own enquiry's halls, in the couple's words. Runs inside the business's scope (the link's), so only that
  // business's halls are read; another couple's name is dropped by toProposalHalls.
  halls: (enquiryId: string) => Promise<ProposalHall[]>;
  // One link per couple (22 Nov 2026): the version that revises this one (null = none). Optional so older test fakes still fit.
  findSuccessor?: (id: string) => Promise<{ id: string; status: string } | null>;
  // After booking: the wedding the booking became, and whether the couple can already sign in to My Wedding.
  weddingAccess?: (bookingId: string) => Promise<{ hasCoupleLogin: boolean } | null>;
}

const defaultDeps = (): ProposalDeps => ({
  db: prisma,
  findSuccessor: (id) => prisma.quotation.findFirst({ where: { supersedesId: id }, select: { id: true, status: true } }),
  weddingAccess: async (bookingId) => {
    const w = await prisma.wedding.findFirst({ where: { sourceBookingId: bookingId }, select: { customerId: true } });
    return w ? { hasCoupleLogin: w.customerId !== null } : null;
  },
  findByTokenHash: quotationRepository.findByCustomerTokenHash,
  findById: quotationRepository.findById,
  sourceFacts: bookingSourceFacts,
  accept: (...a) => quotationService.accept(...a),
  createBooking: (...a) => quotationService.createBooking(...a),
  logActivity: activityLogRepository.create,
  applyEvent: applyCommercialEvent,
  payments: paymentSubmissionService,
  reviews: reviewService,
  brand: proposalBrandFor,
  money: loadAgreementMoney,
  wedding: (id) =>
    prisma.wedding.findUnique({
      where: { id },
      select: { weddingNumber: true, status: true, primaryDate: true, events: { select: { type: true, label: true, date: true, startTime: true, venueName: true }, orderBy: [{ date: 'asc' }, { createdAt: 'asc' }] } },
    }),
  halls: async (enquiryId) => toProposalHalls(await venueSpaceService.forProposal(enquiryId)),
  payTo: async (businessId) => {
    const b = await prisma.business.findUnique({ where: { id: businessId }, select: { name: true, upiId: true, upiName: true } });
    return b ? upiPayeeOf(b) : null;
  },
  offerings: async (businessId) =>
    (
      await prisma.businessOffering.findMany({
        where: { businessId, active: true }, // a hidden item is never shown to a couple
        select: OFFERING_SELECT,
        orderBy: [...OFFERING_ORDER],
      })
    ).map(offeringOf),
});

export function createProposalService(deps: ProposalDeps = defaultDeps()) {
  // Token → the quotation it belongs to. null for anything that is not a live link. Opening the link never changes the quotation's
  // status (6 Dec 2026): a sent quotation past its valid-until date SHOWS as expired (proposalState reads the date), but it is
  // recorded as EXPIRED only by Shaadi Shopping's own side (quotationService applies it when staff open or act on quotations) —
  // never as a side effect of the couple, a link preview or anyone else opening the link.
  // One link per couple (22 Nov 2026): the link follows revisions forward to the newest version that has been SENT (or accepted /
  // expired). A newer version still being drafted is skipped — the couple keeps seeing the last one sent (now superseded, so the page
  // says the proposal is being updated: beingUpdated).
  async function newestSent(found: QuotationWithItems): Promise<QuotationWithItems> {
    let q = found;
    for (let n = 0; deps.findSuccessor && n < 50; n++) {
      const next = await deps.findSuccessor(q.id);
      if (!next || next.status === 'DRAFT') break;
      const full = await deps.findById(next.id);
      if (!full) break;
      q = full;
    }
    return q;
  }

  async function resolve(token: unknown): Promise<QuotationWithItems | null> {
    if (!isWellFormedToken(token)) return null;
    const hash = hashCustomerToken(token);
    const found = await deps.findByTokenHash(hash);
    if (!found) return null;
    const current = await newestSent(found);
    return deps.findById(current.id);
  }

  // The Payments view of a business's OWN link: its own payee, and receipts without the reference numbers — on its own bookings
  // those are whatever the business typed when it recorded the money (a cheque number, a note), never shown to the couple.
  async function ownPayments(quotationId: string, payTo: UpiPayee): Promise<ProposalPayments> {
    const view = await deps.payments.forProposal(quotationId, payTo);
    return { ...view, receipts: view.receipts.map((r) => ({ ...r, reference: null })) };
  }

  async function customerView(q: QuotationWithItems, now: Date): Promise<CustomerProposal> {
    const { sourceType, sourceId } = sourceOf(q);
    const source = sourceType === 'LEAD' ? null : await deps.sourceFacts(sourceType, sourceId, prisma);
    // Linked vendors: only their PUBLIC profile fields (what their public page already shows) — never the owner's
    // contact details, bank details or anything commercial. toCustomerProposal then keeps profile details for
    // PUBLISHED vendors only.
    const vendorIds = [...new Set(q.items.map((i) => i.vendorId).filter((v): v is string => !!v))];
    const vendors = vendorIds.length
      ? await deps.db.vendor.findMany({
          where: { id: { in: vendorIds } },
          select: {
            id: true, name: true, slug: true, status: true, city: true, area: true, image: true, images: true, virtualTourVideo: true, description: true, features: true,
            guestCapacity: true, venueType: true, rating: true, reviewCount: true, category: { select: { name: true } },
          },
        })
      : [];
    const vendorMap = new Map(vendors.map((v) => [v.id, { ...v, category: v.category.name }]));

    // "Your confirmed vendors" (Step 7): once the couple accepted and the booking became a wedding — the CONFIRMED
    // vendor bookings on that wedding only; no prices are read.
    const bookingId = q.status === 'ACCEPTED' ? q.booking?.id : undefined;
    const confirmed = bookingId
      ? await deps.db.vendorBooking.findMany({
          // the couple's confirmed vendors — a service Shaadi Shopping arranges itself is not a vendor (PR A correction)
          where: { status: 'CONFIRMED', provider: 'VENDOR', wedding: { sourceBookingId: bookingId } },
          select: {
            vendor: { select: { name: true, category: { select: { name: true } } } },
            weddingEvent: { select: { type: true, label: true, date: true, venueName: true } },
            wedding: { select: { primaryDate: true } },
            serviceCategory: true,
            serviceDate: true,
            description: true,
          },
        })
      : [];
    const view = toCustomerProposal(q, source, vendorMap, now, {
      booked: q.booking?.status === 'CONFIRMED',
      confirmedVendors: confirmed.flatMap((c) =>
        c.vendor
          ? [
              {
                vendorName: c.vendor.name,
                category: c.serviceCategory ?? c.vendor.category.name,
                // a service outside any function reads by what it is ("Rooms for 10 Dec") instead of a function name
                eventType: c.weddingEvent?.type ?? 'SERVICE',
                eventLabel: c.weddingEvent ? c.weddingEvent.label : c.description ?? c.serviceCategory ?? 'Service',
                date: c.serviceDate ?? c.weddingEvent?.date ?? c.wedding.primaryDate,
                venueName: c.weddingEvent?.venueName ?? null,
              },
            ]
          : []
      ),
    });
    // D8: the business that owns this quotation — Shaadi Shopping, or the venue whose own customer this is.
    view.brand = await deps.brand(q.businessId);
    // The GST number the couple sees is the one frozen on THIS quotation (Quotation.sellerGstin), never today's business profile.
    // Shaadi Shopping's older quotations have none frozen: they show its business record's (as its receipts do).
    view.brand = { ...view.brand, gstin: q.sellerGstin ?? (view.brand.isPlatform ? (view.brand.gstin ?? null) : null) };
    // "Your hall": a venue's own quotation for its own enquiry — started now, read alongside what follows, awaited at the end. A
    // failure here never hides the proposal.
    const hallsRead: Promise<ProposalHall[]> =
      !view.brand.isPlatform && sourceType === 'CONSULTATION'
        ? deps.halls(sourceId).catch((err) => {
            console.error(`proposal halls for ${q.quotationNumber} could not be loaded —`, err instanceof Error ? err.message : err);
            return [];
          })
        : Promise.resolve([]);
    // "Add an event": a venue's own open proposal shows what that venue offers. Shaadi Shopping has no such list.
    if (!view.brand.isPlatform && view.state === 'OPEN') view.addable = toAddable(await deps.offerings(q.businessId));
    // A business's own accepted proposal, once its booking is made: where the booking stands, what was received, and the wedding
    // it became. Read-only for the couple; a failure here never hides the proposal.
    if (q.status === 'ACCEPTED' && !view.brand.isPlatform) {
      try {
        const money = await deps.money(q.id, now);
        if (money.exists) view.yourBooking = toCoupleBooking(money, money.weddingId ? await deps.wedding(money.weddingId) : null, now);
        // Paying the business itself: its own UPI, and "I have paid" for the business (never Shaadi Shopping) to check. Only once
        // the booking is made and the business has said where it is paid.
        const payTo = money.exists && money.bookingId ? await deps.payTo(q.businessId) : null;
        if (payTo) view.payments = await ownPayments(q.id, payTo);
      } catch (err) {
        console.error(`proposal booking for ${q.quotationNumber} could not be loaded —`, err instanceof Error ? err.message : err);
      }
    }
    // Roadmap 1.3: totals, receipts and "I have paid" — only once accepted. Read-only; a failure here never hides the proposal.
    // Shaadi Shopping's own quotations: the UPI shown is Shaadi Shopping's and its staff verify each claim. (A venue's own customer
    // pays the VENUE — its payee and its own checking are set above, never these.)
    if (q.status === 'ACCEPTED' && view.brand.isPlatform) {
      try {
        view.payments = await deps.payments.forProposal(q.id);
      } catch (err) {
        console.error(`proposal payments for ${q.quotationNumber} could not be loaded —`, err instanceof Error ? err.message : err);
      }
      // Roadmap 1.4: once the wedding is completed, the vendors they booked, to review. Same rule: never hides the proposal.
      try {
        view.reviews = await deps.reviews.forProposal(q.booking?.id, view.couple.name);
      } catch (err) {
        console.error(`proposal reviews for ${q.quotationNumber} could not be loaded —`, err instanceof Error ? err.message : err);
      }
    }
    view.halls = await hallsRead;
    // The link's history: the earlier versions that were sent, oldest first — what this same link showed before (6 Dec 2026).
    for (let id = q.supersedesId, n = 0; id && n < 50; n++) {
      const prev = await deps.findById(id);
      if (!prev) break;
      if (prev.sentAt) view.history.unshift({ number: prev.quotationNumber, version: prev.revision, issuedOn: prev.sentAt.toISOString(), total: prev.total });
      id = prev.supersedesId;
    }
    // The way into My Wedding once the booking became a wedding (never hides the proposal if it fails).
    if (q.status === 'ACCEPTED' && q.booking?.id && deps.weddingAccess) {
      try {
        view.myWedding = await deps.weddingAccess(q.booking.id);
      } catch (err) {
        console.error(`proposal my-wedding for ${q.quotationNumber} could not be loaded —`, err instanceof Error ? err.message : err);
      }
    }
    // Payments, receipts and UTRs are the couple's private records (decision 10 Nov, Q2): once the booking became a wedding they live
    // in My Wedding behind the couple's mobile + code — the open link no longer carries them (22 Nov 2026). Before that, the link is
    // where the booking amount is paid, so it keeps them.
    if (view.myWedding) {
      view.payments = null;
      if (view.yourBooking) view.yourBooking = { ...view.yourBooking, payments: [] };
    }
    return view;
  }

  // What "Request changes" and "Add an event" both do: keep the couple's words on the quotation, log them, and move the lead
  // Quotation Sent → Negotiation. The quotation's content, prices and status are NOT touched (decision D3).
  async function recordRequest(q: QuotationWithItems, text: string, summary: string): Promise<void> {
    const { sourceType, sourceId } = sourceOf(q);
    const now = new Date();
    await deps.db.$transaction(async (tx) => {
      const current = await tx.quotation.findUnique({ where: { id: q.id }, select: { changesRequestNote: true } });
      // Only while it is still SENT (or READY_TO_SHARE: the client opened the link before staff confirmed sending) — a staff
      // revision/acceptance in the meantime wins.
      const updated = await tx.quotation.updateMany({
        where: { id: q.id, status: { in: ['SENT', 'READY_TO_SHARE'] } },
        data: { changesRequestedAt: now, changesRequestNote: appendChangeNote(current?.changesRequestNote ?? null, text, now) },
      });
      if (updated.count !== 1) throw new ConflictError('This proposal was just updated — please reload the page');
      await deps.logActivity({ type: ActivityType.QUOTATION_CHANGES_REQUESTED, summary, detail: text, ...subjectCreateData(sourceType, sourceId) }, tx);
      await deps.applyEvent(tx, sourceType, sourceId, 'CHANGES_REQUESTED', null);
    });
  }

  // A link the couple can still act on, or the same answers "Request changes" has always given.
  async function openProposal(token: unknown): Promise<QuotationWithItems> {
    const q = await resolve(token);
    if (!q) throw new ProposalNotFoundError();
    const state = proposalState(q, new Date());
    if (state !== 'OPEN') throw state === 'INVALID' ? new ProposalNotFoundError() : new ConflictError(state === 'ACCEPTED' ? 'This proposal has already been accepted' : state === 'CLOSED' ? 'This proposal is closed' : 'This proposal has expired');
    return q;
  }

  return {
  // The proposal page. Returns null for the generic "no longer valid" page. The first time a live proposal is
  // opened, customerViewedAt is set and one PROPOSAL_VIEWED entry is added to the CRM timeline (decision D6).
  // trackView is false for link-preview bots (WhatsApp etc. fetch the page when staff paste the link) — those
  // must not count as the couple opening it.
  // A live link whose version was replaced by one still being drafted: the page says "your proposal is being updated" instead of
  // "this link is no longer valid". Says nothing else about the quotation.
  async beingUpdated(token: unknown): Promise<boolean> {
    if (!isWellFormedToken(token)) return false;
    const found = await deps.findByTokenHash(hashCustomerToken(token));
    if (!found || !deps.findSuccessor) return false;
    const q = await newestSent(found);
    if (q.status !== 'SUPERSEDED') return false;
    const next = await deps.findSuccessor(q.id);
    return next?.status === 'DRAFT';
  },

  async view(token: unknown, options: { trackView?: boolean } = {}): Promise<CustomerProposal | null> {
    const q = await resolve(token);
    if (!q) return null;
    const now = new Date();
    if (proposalState(q, now) === 'INVALID') return null;

    if (!q.customerViewedAt && options.trackView !== false) {
      await deps.db.$transaction(async (tx) => {
        // Conditional update: two first views at the same moment still record exactly one timeline entry.
        const first = await tx.quotation.updateMany({ where: { id: q.id, customerViewedAt: null }, data: { customerViewedAt: now } });
        if (first.count === 1) {
          const { sourceType, sourceId } = sourceOf(q);
          await deps.logActivity(
            {
              type: ActivityType.PROPOSAL_VIEWED,
              summary: `The couple opened proposal ${q.quotationNumber} (revision ${q.revision})`,
              ...subjectCreateData(sourceType, sourceId),
            },
            tx
          );
        }
      });
    }
    return customerView(q, now);
  },

  // Online acceptance. Idempotent: an already-accepted proposal answers "accepted" again without doing anything.
  // Acceptance goes through the SAME quotationService.accept staff use (channel ONLINE, no staff actor); the booking
  // is then attempted through the SAME createBooking. If the booking cannot be made yet (e.g. the enquiry has no clear
  // wedding date — decision C8), the acceptance still stands and staff finish the booking from the CRM.
  async accept(token: unknown): Promise<{ state: 'ACCEPTED'; bookingCreated: boolean; alreadyAccepted: boolean }> {
    const q = await resolve(token);
    if (!q) throw new ProposalNotFoundError();
    const state = proposalState(q, new Date());
    if (state === 'ACCEPTED') return { state: 'ACCEPTED', bookingCreated: false, alreadyAccepted: true };
    if (state !== 'OPEN') throw state === 'EXPIRED' ? new ConflictError('This proposal has expired') : state === 'CLOSED' ? new ConflictError('This proposal is closed') : new ProposalNotFoundError();

    try {
      await deps.accept(q.id, { channel: ONLINE_CHANNEL, note: `Accepted online by the couple through the proposal link (revision ${q.revision})` }, null);
    } catch (err) {
      // A double click / second tab racing on the row lock: the loser sees "already accepted", which is success.
      const now = await deps.findById(q.id);
      if (now?.status === 'ACCEPTED') return { state: 'ACCEPTED', bookingCreated: false, alreadyAccepted: true };
      throw err;
    }

    let bookingCreated = false;
    try {
      await deps.createBooking(q.id, {}, null);
      bookingCreated = true;
    } catch (err) {
      // Never an error for the couple: they HAVE accepted. The lead reads "Accepted — booking pending" and staff use the
      // existing Create booking action (which also covers a missing date or city). Duplicate bookings are impossible —
      // Booking.quotationId is unique and createBooking checks hasBooking under the lock.
      console.error(`proposal accept: booking for ${q.quotationNumber} left to staff —`, err instanceof Error ? err.message : err);
    }
    return { state: 'ACCEPTED', bookingCreated, alreadyAccepted: false };
  },

  // "Request changes": records the couple's note — the quotation's content, prices and status are NOT touched
  // (decision D3). The lead moves Quotation Sent → Negotiation; staff answer with a revision.
  async requestChanges(token: unknown, note: unknown): Promise<{ recorded: true }> {
    const text = validateChangeNote(note);
    const q = await openProposal(token);
    await recordRequest(q, text, `The couple asked for changes on proposal ${q.quotationNumber} (revision ${q.revision})`);
    return { recorded: true };
  },

  // "Add an event": the couple asks the venue to add a function, optionally ticking what they want from the venue's own list.
  // Only ticks that really are on THIS venue's list for THAT function count — the names and prices written down are the venue's.
  async requestEvent(token: unknown, input: unknown): Promise<{ recorded: true }> {
    const wanted = validateEventRequest(input);
    const q = await openProposal(token);
    const offered = (await deps.brand(q.businessId)).isPlatform ? [] : (await deps.offerings(q.businessId)).filter((o) => o.function === wanted.function || o.function === null);
    if (offered.length === 0) throw new ValidationError('That function cannot be added here — please use "Request changes" instead');
    const picked = offered.filter((o) => wanted.offeringIds.includes(o.id));
    await recordRequest(
      q,
      eventRequestNote(wanted.function, picked, wanted.note),
      `The couple asked to add ${FUNCTION_TYPE_LABELS[wanted.function]} on proposal ${q.quotationNumber} (revision ${q.revision})`
    );
    return { recorded: true };
  },

  // "I have paid" (Roadmap 1.3, §20): only on an accepted proposal. Records a claim for staff to verify — never a payment.
  async submitPayment(token: unknown, raw: { amount: unknown; utr: unknown; paidOn?: unknown; note?: unknown }, proof: ProofFile | null): Promise<{ submitted: true; payments: ProposalPayments }> {
    const q = await resolve(token);
    if (!q) throw new ProposalNotFoundError();
    const state = proposalState(q, new Date());
    if (state === 'INVALID') throw new ProposalNotFoundError();
    if (state !== 'ACCEPTED') throw new ConflictError('Please accept the quotation before paying');
    // once the wedding exists, payment details are sent from My Wedding (signed in), never through the open link
    if (q.booking?.id && deps.weddingAccess && (await deps.weddingAccess(q.booking.id))) {
      throw new ConflictError('Your wedding is booked — please send your payment details from My Wedding');
    }
    const brand = await deps.brand(q.businessId);
    if (brand.isPlatform) {
      await deps.payments.submit(q, raw, proof);
      return { submitted: true, payments: await deps.payments.forProposal(q.id) };
    }
    // A venue's own customer pays the venue, not Shaadi Shopping (see customerView): the claim is for that venue to check. Only
    // once its booking is made and it has said where it is paid — otherwise the couple is pointed to the venue.
    const money = await deps.money(q.id, new Date());
    const payTo = money.exists && money.bookingId ? await deps.payTo(q.businessId) : null;
    if (!payTo) throw new ConflictError(`Please contact ${brand.name} about your payment`);
    await deps.payments.submit(q, raw, proof, payTo);
    return { submitted: true, payments: await ownPayments(q.id, payTo) };
  },

  // A review of one vendor the couple booked (Roadmap 1.4, §21) — only once their wedding is completed; staff publish it.
  async submitReview(token: unknown, vendorBookingId: unknown, raw: { rating: unknown; comment?: unknown; authorName?: unknown }): Promise<{ submitted: true; reviews: ProposalReviews | null }> {
    const q = await resolve(token);
    if (!q) throw new ProposalNotFoundError();
    const state = proposalState(q, new Date());
    if (state === 'INVALID') throw new ProposalNotFoundError();
    if (state !== 'ACCEPTED') throw new ConflictError('Reviews open once your wedding is completed');
    // Shaadi Shopping's own quotations only (see customerView): its staff publish each review; a venue's own link has no reviews.
    if (!(await deps.brand(q.businessId)).isPlatform) throw new ConflictError('Reviews are not available on this proposal');
    await deps.reviews.submit(q.booking?.id, vendorBookingId, raw);
    return { submitted: true, reviews: await deps.reviews.forProposal(q.booking?.id, typeof raw.authorName === 'string' ? raw.authorName : null) };
  },
  };
}

export const proposalService = createProposalService();
