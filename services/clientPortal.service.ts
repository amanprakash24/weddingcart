import { prisma } from '@/lib/prisma';
import { bookedAs, hallLabel } from '@/lib/venue/hallNames';
import { weddingWorkspaceService } from '@/services/weddingWorkspace.service';
import { approvalService } from '@/services/approval.service';
import { customerActivityText } from '@/lib/customer/activityText';
import { coupleWeddings, weddingScope } from '@/lib/customer/coupleEntry';
import { can, guestForViewer, type CoupleRole } from '@/lib/customer/familyAccess';
import type { PendingFunctionChange } from '@/lib/wedding/coupleFunctions';
import { budgetSummary, type BudgetSummary } from '@/lib/wedding/coupleBudget';
import { coupleBudgetService, type BudgetRecords } from '@/services/coupleChecklistBudget.service';
import { runInScope } from '@/lib/ownership/scope';
import { PLATFORM_BUSINESS_ID } from '@/lib/ownership/owned';
import { isVenueCategory } from '@/lib/quotation/terms';
import { upiLink, upiPayeeFrom, upiPayeeOf } from '@/lib/payments/upi';
import { groupReceipts, type CustomerReceipt } from '@/lib/payments/customerPayment';
import { coupleMoneyService } from '@/services/coupleMoney.service';
import { paymentPlan, type PaymentPlan } from '@/lib/customer/paymentPlan';
import { indiaToday } from '@/lib/money/schedule';
import { documentIssuer, ISSUER_BUSINESS_SELECT } from '@/lib/invoice/issuer';
import { documentForWorkspaceInvoice } from '@/lib/invoice/document';
import type { ReceiptIssuer } from '@/components/proposal/PaymentReceipt';
import { eventDisplayName } from '@/lib/wedding/eventNames';

export interface ClientDocumentLine {
  description: string;
  quantity: number;
  unitPrice: number | null; // null on an invoice line (it stores the line amount only)
  amount: number;
}

export interface ClientPortalEvent {
  id: string;
  weddingNumber: string;
  clientName: string;
  eventType: string;
  primaryDate: string;
  city: string;
  guestCount: number | null;
  status: string;
  coordinatorName: string | null;
  couple: { brideName: string | null; groomName: string | null } | null;
  functions: {
    id: string;
    name: string;
    date: string;
    startTime: string | null;
    location: string;
    status: string;
    services: { name: string; status: string; provider: string | null }[];
    // Couple-controlled functions (22 Nov 2026)
    type: string;
    label: string | null;
    day: string; // YYYY-MM-DD
    endTime: string | null;
    description: string | null;
    place: 'BOOKED_VENUE' | 'ELSEWHERE';
    venueSpaceId: string | null;
    spaceName: string | null;
    venueName: string | null;
    venueAddress: string | null;
    addedByCouple: boolean;
    confirmation: 'CONFIRMED' | 'WAITING' | 'NOT_POSSIBLE';
    confirmationNote: string | null;
    pendingChange: PendingFunctionChange | null; // what the couple asked to change; the row above is still what stands
  }[];
  // What the couple can choose when they add a function: the booked venue's name (for "At <venue>") and its own halls (a venue's
  // wedding only; Shaadi Shopping's weddings have none).
  booking: { venueName: string | null; spaces: { id: string; name: string }[] };
  services: { name: string; functionName: string; status: string; provider: string | null }[];
  tasks: { id: string; title: string; status: string; dueAt: string | null }[];
  timeline: { id: string; label: string; status: string; dueDate: string | null }[];
  finance: {
    total: number;
    paid: number;
    pending: number;
    nextPayment: { amount: number; dueDate: string | null; url: string | null } | null;
    invoices: {
      id: string;
      number: string;
      total: number;
      paid: number;
      pending: number;
      status: string;
      paymentUrl: string | null;
      // For the couple's printable invoice (22 Nov 2026)
      kind: 'ADVANCE' | 'BALANCE' | 'OTHER' | 'ADDITIONAL';
      issuedAt: string;
      subtotal: number;
      discount: number;
      gstAmount: number;
      sellerGstin: string | null;
      lines: ClientDocumentLine[];
      credited: number; // PR 7: credit notes lower what is due — they are not payments
      creditNotes: { id: string; number: string; amount: number; gstAmount: number; reason: string; issuedAt: string }[];
      // 16 Dec 2026: the whole printed invoice (lib/invoice/document.ts) — the same one staff print.
      printable: ReturnType<typeof documentForWorkspaceInvoice>;
    }[];
    payments: { id: string; amount: number; method: string; paidAt: string }[];
  };
  documents: { id: string; fileName: string; category: string; url: string; createdAt: string }[];
  activity: { id: string; type: string; summary: string; createdAt: string }[];
  approvals: { id: string; type: string; title: string; description: string | null; amount: number | null; deadline: string | null; functionName: string | null; status: string; clientComment: string | null }[];
  guests: { id: string; name: string; phone: string | null; email: string | null; category: string | null; accompanyingGuests: number; childrenCount: number; rsvpStatus: string; rsvpToken: string; notes: string | null; side: string | null; familyGroup: string | null; relation: string | null; isVip: boolean; pairedGuestId: string | null; invitedAt?: Date | string | null; functionResponses: { status: string; weddingEvent: { id: string; type: string; label: string | null } }[] }[];
  // My Wedding (28 Oct 2026): who runs this wedding (Shaadi Shopping, or a venue / vendor on Vivah OS) and how to reach them.
  business: { name: string; isShaadiShopping: boolean; phone: string | null };
  budget: number | null;
  // The agreed total (the accepted quotation; else what was invoiced), what was received, what is still due, and where to pay by
  // UPI (the business's own UPI; Shaadi Shopping's from the server env; payTo null = not set up).
  // `next` is ONLY a real agreed amount — what still confirms the booking (lib/customer/paymentPlan.ts). It is never the whole
  // balance: there is no instalment schedule yet, so the balance carries "dates from your expert" instead (22 Nov 2026).
  // payTo.link is the UPI link for `next` (null when there is no fixed next amount — the couple then types the amount).
  money: {
    agreed: number;
    received: number;
    due: number;
    next: number | null;
    payTo: { upiId: string; payee: string; link: string | null } | null;
    plan: PaymentPlan;
    receipts: CustomerReceipt[]; // each payment received, oldest first (payments made together share one receipt)
    billedTo: string | null; // the billing name staff set for the event (19 Dec 2026): receipts and the quotation print it
    // "I have paid" from My Wedding (22 Nov 2026): the claims waiting to be checked or that could not be matched, and whether another
    // can be sent. A claim is never counted as money until staff verify it.
    claims: { id: string; amount: number; utr: string; submittedAt: string; status: 'PENDING' | 'REJECTED'; rejectReason: string | null }[];
    canClaim: boolean;
    inReview: number;
  };
  // The accepted quotation the wedding was booked on (read-only, for Documents). Null when the wedding did not come from one.
  quotation: {
    number: string;
    revision: number;
    acceptedAt: string | null;
    subtotal: number;
    discount: number;
    gstAmount: number;
    total: number;
    sellerGstin: string | null;
    terms: string | null;
    lines: ClientDocumentLine[];
  } | null;
  // Whose letterhead the couple's receipts, invoices and quotation print on: Shaadi Shopping's on its weddings, the venue's own on
  // a venue's (never Shaadi Shopping's branding on a venue's documents).
  issuer: ReceiptIssuer;
  // Client OS → Vendors (22 Nov 2026): vendors the couple hired themselves (never partners), the quotes they asked Shaadi Shopping for,
  // and whether they can ask (Shaadi Shopping's weddings; a venue's couple is pointed to Shaadi Shopping on WhatsApp instead).
  ownVendors: { id: string; name: string; category: string; phone: string | null; price: number | null; notes: string | null; weddingEventId: string | null }[];
  quoteRequests: { id: string; vendorName: string; vendorSlug: string; category: string; functionId: string | null; functionIds: string[]; note: string | null; status: 'REQUESTED' | 'QUOTED' | 'NOT_AVAILABLE' | 'BOOKED' | 'CLOSED'; staffNote: string | null; createdAt: string }[];
  canAskForQuotes: boolean;
  // The couple's own budget (25 Nov 2026): their records and the summary against what is booked and paid. Money permission only.
  coupleBudget: { records: BudgetRecords; summary: BudgetSummary } | null;
  // Family access (23 Nov 2026): who is looking. OWNER = the couple; otherwise a family member's role. What a role may not see is
  // removed on the server (forRole below) — the screens only hide buttons.
  access: { role: CoupleRole; relation: string | null; canMoney: boolean; canPlan: boolean; canFamily: boolean };
  /** The My Wedding banner background the couple chose (7 Dec 2026, lib/customer/banner.ts). */
  banner: { theme: string | null; imageUrl: string | null };
}

// Removes what this role may not see. Without the money permission: no payments, receipts, claims, invoices, quotation, documents,
// budget, vendor prices, or quote answers (they carry prices). Approvals are already the couple's only (listed by Wedding.customerId).
export function forRole(event: ClientPortalEvent, role: CoupleRole, relation: string | null): ClientPortalEvent {
  const access = { role, relation, canMoney: can(role, 'money'), canPlan: can(role, 'plan'), canFamily: can(role, 'family') };
  // a family member who can only see the plan: guests without phone, email or RSVP link
  if (!access.canPlan) event = { ...event, guests: event.guests.map(guestForViewer) };
  if (access.canMoney) return { ...event, access };
  return {
    ...event,
    access,
    budget: null,
    finance: { total: 0, paid: 0, pending: 0, nextPayment: null, invoices: [], payments: [] },
    money: { agreed: 0, received: 0, due: 0, next: null, payTo: null, plan: { agreed: 0, received: 0, due: 0, scheduled: false, steps: [], next: null }, receipts: [], billedTo: null, claims: [], canClaim: false, inReview: 0 },
    quotation: null,
    documents: [],
    approvals: [],
    ownVendors: event.ownVendors.map((v) => ({ ...v, price: null })),
    quoteRequests: event.quoteRequests.map((r) => ({ ...r, staffNote: null })),
    coupleBudget: null,
    // The home screen's updates (7 Dec 2026): "Payment received" is about money too, so it goes with the rest of it.
    activity: event.activity.filter((a) => !MONEY_ACTIVITY.has(a.type)),
  };
}
const MONEY_ACTIVITY = new Set(['PAYMENT_RECEIVED']);

export const clientPortalService = {
  async getEventsForClient(userId: string): Promise<ClientPortalEvent[]> {
    // The couple's weddings, each read AS ITS OWN BUSINESS — Shaadi Shopping's, or a venue's on Vivah OS (lib/customer/coupleEntry.ts).
    const owned = await coupleWeddings(userId);
    return Promise.all(owned.map(async (w) => forRole(await runInScope(weddingScope(w.businessId), () => this.buildEvent(w.id, w.businessId, userId)), w.role, w.relation)));
  },

  async buildEvent(weddingId: string, businessId: string, userId: string): Promise<ClientPortalEvent> {
    const [workspace, approvals, biz, look] = await Promise.all([
      weddingWorkspaceService.getWorkspace(weddingId),
      approvalService.listForClient(userId),
      prisma.business.findUnique({ where: { id: businessId }, select: ISSUER_BUSINESS_SELECT }),
      prisma.wedding.findUnique({ where: { id: weddingId }, select: { bannerTheme: true, bannerImageUrl: true } }),
    ]);
    const [ownVendors, quoteRequests] = await Promise.all([
      prisma.coupleVendor.findMany({ where: { weddingId }, orderBy: { createdAt: 'asc' }, select: { id: true, name: true, category: true, phone: true, price: true, notes: true, weddingEventId: true } }),
      prisma.vendorQuoteRequest.findMany({ where: { weddingId }, orderBy: { createdAt: 'asc' }, include: { functions: { select: { weddingEventId: true } }, vendor: { select: { name: true, slug: true, category: { select: { name: true } } } } } }),
    ]);
    // The venue's own halls (a venue's wedding): the couple may place a function in one (it then waits for the venue to confirm).
    // VenueSpace is not an owned table, so it is filtered by the wedding's business explicitly.
    const spaces =
      businessId === PLATFORM_BUSINESS_ID
        ? []
        : await prisma.venueSpace.findMany({ where: { businessId }, orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }], select: { id: true, name: true, active: true } });
    // The name each function's hall had when its date was first reserved, if it has been renamed since (PR 5b, decision 9).
    const istDay = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(d);
    const placed = workspace.events.filter((e) => e.venueSpaceId && spaces.some((sp) => sp.id === e.venueSpaceId));
    const [nameHistory, reservedSlots] = placed.length
      ? await Promise.all([
          prisma.venueSpaceName.findMany({ where: { spaceId: { in: [...new Set(placed.map((e) => e.venueSpaceId!))] } }, select: { spaceId: true, name: true, validFrom: true } }),
          prisma.venueSlot.findMany({ where: { businessId, spaceId: { in: [...new Set(placed.map((e) => e.venueSpaceId!))] } }, select: { spaceId: true, date: true, createdAt: true }, orderBy: { createdAt: 'asc' } }),
        ])
      : [[], []];
    const hallNameOf = (event: { venueSpaceId: string | null; date: Date }) => {
      const current = spaces.find((sp) => sp.id === event.venueSpaceId)?.name ?? null;
      if (!current || !event.venueSpaceId) return current;
      const first = reservedSlots.find((sl) => sl.spaceId === event.venueSpaceId && sl.date.toISOString().slice(0, 10) === istDay(event.date));
      return first ? hallLabel(current, bookedAs(nameHistory, event.venueSpaceId, first.createdAt, current)) : current;
    };
    // The payment schedule (22 Nov 2026): the dated instalments staff set for the agreement's balance.
    const agreementQuotationId = workspace.finance.agreement?.quotationId ?? null;
    const instalments = agreementQuotationId
      ? (
          await prisma.paymentInstalment.findMany({
            where: { agreement: { quotationId: agreementQuotationId } },
            orderBy: { sortOrder: 'asc' },
            select: { label: true, amount: true, dueDate: true },
          })
        ).map((i) => ({ label: i.label, amount: i.amount, dueDate: i.dueDate.toISOString().slice(0, 10) }))
      : [];
    const claims = await coupleMoneyService.claims(weddingId).catch((err) => {
      console.error(`My Wedding payment claims for ${weddingId} could not be loaded —`, err instanceof Error ? err.message : err);
      return { claims: [], canClaim: false, inReview: 0 };
    });
    // The couple's own budget never takes My Wedding down: if it cannot be read, the Budget section is simply not shown.
    const budgetRecords = await coupleBudgetService.records(weddingId).catch((err) => {
      console.error(`My Wedding budget for ${weddingId} could not be loaded —`, err instanceof Error ? err.message : err);
      return null;
    });
    return [workspace].map((workspace) => {
      const { wedding, couple, events, tasks, timeline, finance, documents, activity, guests } = workspace;
      const services = events.flatMap((event) =>
        event.vendorBookings.map((booking) => ({
          name: booking.serviceCategory || booking.vendorCategory || 'Service', // what was booked (the quotation line), else the vendor's kind
          functionName: event.label || event.type,
          status: booking.status,
          provider: booking.vendorName || null,
        }))
      );
      // A cancelled invoice was never paid and counts for nothing: the couple does not see it (PR 7).
      const invoices = finance.invoices.filter((invoice) => !invoice.voidedAt).map((invoice) => {
        const activeLink = invoice.paymentLinks.find((link) => link.status === 'CREATED');
        return {
          id: invoice.id,
          number: invoice.invoiceNumber,
          total: invoice.total,
          paid: invoice.amountPaid,
          pending: Math.max(0, invoice.outstanding),
          status: invoice.status,
          paymentUrl: activeLink?.shortUrl ?? null,
          kind: invoice.kind,
          issuedAt: (invoice.issuedAt ?? invoice.createdAt).toISOString(),
          subtotal: invoice.subtotal,
          discount: invoice.discount,
          gstAmount: invoice.gstEnabled ? invoice.gstAmount : 0,
          sellerGstin: invoice.sellerGstin,
          lines: invoice.items.map((i) => ({ description: i.description, quantity: i.quantity, unitPrice: null, amount: i.amount })),
          credited: invoice.creditedAmount,
          creditNotes: invoice.creditNotes.map((c) => ({ id: c.id, number: c.number, amount: c.amount, gstAmount: c.gstAmount, reason: c.reason, issuedAt: c.issuedAt.toISOString() })),
          printable: documentForWorkspaceInvoice(invoice, finance.agreement, finance.payTo),
        };
      });
      // Every payment received, as receipts (the same grouping as the proposal link's receipts).
      const receipts = groupReceipts(
        finance.invoices.flatMap((invoice) =>
          invoice.payments
            .filter((p) => p.status === 'SUCCESS')
            .map((p) => ({ id: p.id, invoiceNumber: invoice.invoiceNumber, kind: invoice.kind, amount: p.amount, method: p.method, reference: p.reference, paidAt: p.paidAt.toISOString(), recordedByName: null, receiptId: p.receiptId }))
        )
      );
      const isPlatform = businessId === PLATFORM_BUSINESS_ID;
      const { issuer } = documentIssuer(businessId, biz); // lib/invoice/issuer.ts — the staff screen prints with the same letterhead
      const nextPayment = invoices
        .filter((invoice) => invoice.pending > 0)
        .sort((a, b) => a.pending - b.pending)[0];

      return {
        id: wedding.id,
        weddingNumber: wedding.weddingNumber,
        clientName: eventDisplayName(couple, wedding.customerName, 'Client'), // whose event it is first (lib/wedding/eventNames.ts)
        eventType: wedding.weddingType || 'Event',
        primaryDate: wedding.primaryDate.toISOString(),
        city: wedding.city,
        guestCount: wedding.guestCount,
        status: wedding.status,
        coordinatorName: wedding.coordinatorName,
        couple: couple ? { brideName: couple.brideName, groomName: couple.groomName } : null,
        functions: events.map((event) => ({
          id: event.id,
          name: event.label || event.type,
          date: event.date.toISOString(),
          startTime: event.startTime,
          location: event.venueName || event.venueAddress || event.city,
          status: event.vendorBookings.length > 0 ? 'SERVICES IN PROGRESS' : 'PLANNING',
          services: event.vendorBookings.map((booking) => ({
            name: booking.serviceCategory || booking.vendorCategory || 'Service', // what was booked (the quotation line), else the vendor's kind
            status: booking.status,
            provider: booking.vendorName || null,
          })),
          type: event.type,
          label: event.label,
          day: new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(event.date), // the India date (old rows may be stored at IST midnight)
          endTime: event.endTime,
          description: event.description,
          place: event.atBookedVenue || event.venueSpaceId ? ('BOOKED_VENUE' as const) : ('ELSEWHERE' as const),
          venueSpaceId: event.venueSpaceId,
          spaceName: hallNameOf(event),
          venueName: event.venueName,
          venueAddress: event.venueAddress,
          addedByCouple: event.addedByCouple,
          confirmation: event.confirmation,
          confirmationNote: event.confirmationNote,
          pendingChange: event.pendingChange,
        })),
        booking: {
          // a venue's wedding is at that venue; on Shaadi Shopping's, the venue vendor booked for it (7 Dec 2026), else the main
          // "Wedding" function's place (if staff set one)
          venueName:
            businessId !== PLATFORM_BUSINESS_ID
              ? (biz?.name ?? null)
              : (events.flatMap((e) => e.vendorBookings).find((b) => isVenueCategory(b.vendorCategory) && b.status !== 'CANCELLED' && b.status !== 'DECLINED')?.vendorName ??
                events.find((e) => e.type === 'WEDDING' && !e.addedByCouple)?.venueName ??
                null),
          spaces: spaces.filter((s) => s.active).map((s) => ({ id: s.id, name: s.name })),
        },
        services,
        tasks: tasks
          .filter((task) => task.context === 'WEDDING_TASK')
          .map((task) => ({ id: task.id, title: task.title, status: task.status, dueAt: task.dueAt?.toISOString() ?? null })),
        timeline: timeline.map((milestone) => ({
          id: milestone.id,
          label: milestone.label,
          status: milestone.status,
          dueDate: milestone.dueDate?.toISOString() ?? null,
        })),
        finance: {
          total: finance.totals.invoicedTotal,
          paid: finance.totals.collected,
          pending: finance.totals.outstanding,
          nextPayment: nextPayment ? { amount: nextPayment.pending, dueDate: null, url: nextPayment.paymentUrl } : null,
          invoices,
          payments: finance.invoices.flatMap((invoice) => invoice.payments
            .filter((payment) => payment.status === 'SUCCESS')
            .map((payment) => ({ id: payment.id, amount: payment.amount, method: payment.method, paidAt: payment.paidAt.toISOString() }))),
        },
        documents: documents
          .filter((document) => document.visibility === 'CUSTOMER_VISIBLE')
          .map((document) => ({ id: document.id, fileName: document.fileName, category: document.category, url: document.url, createdAt: document.createdAt.toISOString() })),
        // Fixed customer-safe sentences only — staff summaries can carry prices and commission (lib/customer/activityText.ts).
        activity: activity
          .map((entry) => ({ entry, text: customerActivityText(entry.type) }))
          .filter((x): x is { entry: (typeof activity)[number]; text: string } => x.text !== null)
          .map(({ entry, text }) => ({ id: entry.id, type: entry.type, summary: text, createdAt: entry.createdAt.toISOString() })),
        approvals: approvals.filter((approval) => approval.weddingId === wedding.id).map((approval) => ({
          id: approval.id,
          type: approval.subjectType,
          title: approval.title || 'Approval request',
          description: approval.description,
          amount: approval.amount,
          deadline: approval.deadline?.toISOString() ?? null,
          functionName: approval.weddingEvent?.label || approval.weddingEvent?.type || null,
          status: approval.status,
          clientComment: approval.clientComment,
        })),
        guests,
        business: {
          name: biz?.name ?? 'Shaadi Shopping',
          isShaadiShopping: businessId === PLATFORM_BUSINESS_ID,
          phone: businessId === PLATFORM_BUSINESS_ID ? null : biz?.contactPhone ?? null,
        },
        budget: wedding.totalBudget ?? null,
        money: (() => {
          const deal = finance.agreement;
          const agreed = deal?.money?.agreementTotal ?? deal?.total ?? finance.totals.invoicedTotal;
          const received = deal?.money ? deal.money.received : finance.totals.collected;
          const plan = paymentPlan({
            agreed,
            received,
            // the frozen confirmation rule (e.g. 25 %); a wedding from before the rule keeps the quotation's own advance
            confirmationAmount: deal?.money?.confirmationAmount ?? deal?.advance ?? null,
            confirmationPercent: deal?.money?.confirmationPercent ?? null,
            instalments,
            today: indiaToday(),
          });
          const next = plan.next?.amount ?? null;
          const payee = isPlatform ? upiPayeeFrom({ SHAADI_UPI_ID: process.env.SHAADI_UPI_ID, SHAADI_UPI_NAME: process.env.SHAADI_UPI_NAME }) : biz ? upiPayeeOf(biz) : null;
          return {
            agreed,
            received,
            due: plan.due,
            next,
            payTo: payee && plan.due > 0 ? { upiId: payee.vpa, payee: payee.payee, link: next ? upiLink(payee, next, `${wedding.weddingNumber} payment`) : null } : null,
            plan,
            receipts,
            billedTo: finance.billTo.history.some((r) => r.invoiceNumber === null) ? (finance.billTo.current?.name ?? null) : null,
            ...claims,
          };
        })(),
        quotation: finance.agreement
          ? {
              number: finance.agreement.quotationNumber,
              revision: finance.agreement.revision,
              acceptedAt: finance.agreement.acceptedAt?.toISOString() ?? null,
              subtotal: finance.agreement.subtotal,
              discount: finance.agreement.discount,
              gstAmount: finance.agreement.gstEnabled ? finance.agreement.gstAmount : 0,
              total: finance.agreement.total,
              sellerGstin: finance.agreement.sellerGstin,
              terms: finance.agreement.terms,
              lines: finance.agreement.lines.map((l) => ({ description: l.description, quantity: l.quantity, unitPrice: l.unitPrice, amount: l.quantity * l.unitPrice })),
            }
          : null,
        issuer,
        ownVendors,
        quoteRequests: quoteRequests.map((r) => ({ id: r.id, vendorName: r.vendor.name, vendorSlug: r.vendor.slug, category: r.vendor.category.name, functionId: r.weddingEventId, functionIds: r.functions.map((x) => x.weddingEventId), note: r.note, status: r.status, staffNote: r.staffNote, createdAt: r.createdAt.toISOString() })),
        canAskForQuotes: businessId === PLATFORM_BUSINESS_ID,
        coupleBudget: null as { records: BudgetRecords; summary: BudgetSummary } | null, // filled below from the same money figures
        access: { role: 'OWNER' as const, relation: null, canMoney: true, canPlan: true, canFamily: true }, // set per person by forRole
        banner: { theme: look?.bannerTheme ?? null, imageUrl: look?.bannerImageUrl ?? null },
      };
    }).map((event) => ({
      ...event,
      coupleBudget: budgetRecords
        ? {
            records: budgetRecords,
            summary: budgetSummary({
              total: budgetRecords.total,
              planned: budgetRecords.planned,
              booked: { agreed: event.money.agreed, paid: event.money.received },
              bookedLines: (workspace.finance.agreement?.lines ?? []).map((l) => ({ category: l.category, description: l.description, amount: l.quantity * l.unitPrice })),
              ownVendors: event.ownVendors,
              expenses: budgetRecords.expenses,
            }),
          }
        : null,
    }))[0];
  },
};
