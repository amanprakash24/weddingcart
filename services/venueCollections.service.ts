import { prisma } from '@/lib/prisma';
import type { Prisma } from '@/generated/prisma/client';
import { buildAgreementMoney } from '@/lib/commercial/view';
import { currentBusiness } from '@/lib/ownership/business';
import { extrasMoney, extraFacts, EXTRA_INVOICE_SELECT } from '@/lib/venue/extras';
import { buildCollections, type CollectionRow, type VenueCollections } from '@/lib/venue/collections';

// "Money to collect" (Vendor OS → Payments): every booking the business made with its OWN couples, with what was agreed, what was
// received and what is still owed. Read-only. Always called inside the business's scope (lib/ownership/venueEntry.ts): the database
// guard limits the read to that business's quotations, so nothing of another business's — or of Shaadi Shopping's — is in it.
//
// No second set of sums: each booking's figures are the Money v1 builder's (lib/commercial/view.ts), from the frozen agreement and
// the payments actually recorded — the same builder behind the enquiry's own money card (services/agreement.service.ts
// `loadAgreementMoney`), so the list and the enquiry never disagree. Here it is fed from ONE query for all bookings.
//
// Left out: an enquiry marked "Not going ahead" and a cancelled wedding — nothing is being collected for those.

const istDay = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(d);

export interface VenueCollectionsDeps {
  db: { quotation: Pick<typeof prisma.quotation, 'findMany'>; invoice?: Pick<typeof prisma.invoice, 'findMany'> };
  business: typeof currentBusiness;
  now: () => Date;
}

const defaultDeps = (): VenueCollectionsDeps => ({ db: prisma, business: currentBusiness, now: () => new Date() });

const SELECT = {
  id: true,
  quotationNumber: true,
  consultation: { select: { id: true, name: true, phone: true, weddingDate: true, pipelineStage: true } },
  // a venue's bookings are whole-quotation agreements (no confirmation) — PR 8 confirmations are Shaadi Shopping's
  agreements: { where: { confirmationId: null }, take: 1, select: { bookingId: true, agreementTotal: true, confirmationPercent: true, confirmationAmount: true, holdWindowDays: true, holdStartedAt: true, confirmedAt: true } },
  booking: { select: { status: true, weddingDate: true, wedding: { select: { id: true, status: true, primaryDate: true } } } },
  invoices: {
    where: { kind: { in: ['ADVANCE', 'BALANCE'] } },
    select: { id: true, invoiceNumber: true, kind: true, status: true, total: true, weddingId: true, creditedAmount: true, payments: { select: { id: true, amount: true, method: true, status: true, paidAt: true } } },
  },
  _count: { select: { paymentSubmissions: { where: { status: 'PENDING' } } } },
} satisfies Prisma.QuotationSelect;

export function createVenueCollectionsService(deps: VenueCollectionsDeps = defaultDeps()) {
  return {
    async get(): Promise<VenueCollections> {
      const [rows, business] = await Promise.all([this.rows(), deps.business()]);
      return buildCollections(rows, deps.now(), { name: business.name, payOnLink: !!business.upiId });
    },

    // Each booking's figures with the payments actually received (also the "money in" of the cost sheet's month,
    // services/venueCostSheet.service.ts — one source for what came in).
    async rows(): Promise<CollectionRow[]> {
      const now = deps.now();
      const quotations = await deps.db.quotation.findMany({
        where: { status: 'ACCEPTED', consultationId: { not: null }, agreements: { some: { confirmationId: null } } },
        select: SELECT,
        orderBy: { acceptedAt: 'desc' },
        take: 500,
      });
      // Extras billed on top (Add to bill, 22 Dec 2026): each its own additional invoice on the event, counted with its booking.
      const weddingIds = quotations.flatMap((q) => (q.booking?.wedding?.id ? [q.booking.wedding.id] : []));
      const extraRows = weddingIds.length && deps.db.invoice ? await deps.db.invoice.findMany({ where: { kind: 'ADDITIONAL', weddingId: { in: weddingIds } }, select: { weddingId: true, ...EXTRA_INVOICE_SELECT } }) : [];
      const extrasBy = new Map<string, ReturnType<typeof extrasMoney>>();
      for (const id of new Set(extraRows.map((r) => r.weddingId).filter((x): x is string => !!x))) extrasBy.set(id, extrasMoney(extraRows.filter((r) => r.weddingId === id).map(extraFacts)));
      const rows: CollectionRow[] = [];
      for (const q of quotations) {
        const { consultation: c, booking } = q;
        const agreement = q.agreements[0] ?? null;
        if (!c || !agreement || c.pipelineStage === 'LOST' || booking?.wedding?.status === 'CANCELLED') continue;
        const weddingId = booking?.wedding?.id ?? q.invoices.find((i) => i.weddingId)?.weddingId ?? null;
        const money = buildAgreementMoney({
          quotationId: q.id,
          quotationNumber: q.quotationNumber,
          agreement,
          invoices: q.invoices,
          bookingConfirmed: weddingId !== null || agreement.confirmedAt !== null || booking?.status === 'CONFIRMED',
          weddingId,
          now,
        });
        const extras = weddingId ? extrasBy.get(weddingId) : undefined;
        rows.push({
          enquiryId: c.id,
          customerName: c.name,
          phone: c.phone,
          // The wedding's own date once it exists (the business may have moved it), else the booking's, else what the enquiry says.
          weddingDate: booking?.wedding ? istDay(booking.wedding.primaryDate) : booking?.weddingDate ? istDay(booking.weddingDate) : c.weddingDate || null,
          quotationNumber: q.quotationNumber,
          weddingId,
          total: money.agreementTotal + (extras?.total ?? 0),
          received: money.received + (extras?.received ?? 0),
          outstanding: money.outstanding + (extras?.outstanding ?? 0),
          confirmed: money.bookingConfirmed,
          toConfirmRemaining: money.remaining,
          stateLabel: money.stateLabel,
          claimsToCheck: q._count.paymentSubmissions,
          payments: [...money.payments.map((p) => ({ amount: p.amount, paidAt: p.paidAt })), ...(extras?.payments ?? [])],
        });
      }
      return rows;
    },
  };
}

export const venueCollectionsService = createVenueCollectionsService();
