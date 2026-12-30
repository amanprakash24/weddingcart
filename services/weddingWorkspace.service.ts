import { vendorWorkOrderService } from '@/services/vendorWorkOrder.service';
import { auditAs } from '@/lib/finance/audit';
import { generateInvoiceNumber } from '@/services/documentNumber.service';
import { prisma } from '@/lib/prisma';
import { resolveUserNames } from '@/lib/users';
import { weddingRepository } from '@/repositories/wedding.repository';
import { coupleRepository } from '@/repositories/couple.repository';
import { weddingEventRepository } from '@/repositories/weddingEvent.repository';
import { vendorBookingRepository } from '@/repositories/vendorBooking.repository';
import { vendorRepository } from '@/repositories/vendor.repository';
import { taskRepository } from '@/repositories/task.repository';
import { activityLogRepository } from '@/repositories/activityLog.repository';
import { timelineMilestoneRepository } from '@/repositories/timelineMilestone.repository';
import { documentRepository } from '@/repositories/document.repository';
import { invoiceRepository } from '@/repositories/invoice.repository';
import { payoutRepository } from '@/repositories/payout.repository';
import { computeWeddingHealth, type WeddingHealth } from '@/lib/wedding/health';
import { computeWeddingStage } from '@/lib/wedding/stage';
import { agreementFigures, invoiceMoney } from '@/lib/invoice/lifecycle';
import { findAgreementForWedding } from '@/services/invoiceWorkflow.service';
import { buildAgreementMoney, type AgreementMoneyView } from '@/lib/commercial/view';
import { canTransitionWedding, maybeActivateWedding, canTransitionVendorBooking } from '@/lib/wedding/lifecycle';
import { ConflictError, NotFoundError, InvalidTransitionError, ValidationError } from '@/lib/errors';
import { EVENT_KINDS, eventLabel } from '@/lib/venue/enquiry';
import { resolveSourceDate } from '@/lib/quotation/booking';
import { ADMIN_ROLES } from '@/lib/auth/roles';
import { unassignedServiceFromTask } from '@/lib/booking/unassigned';
import type { PendingFunctionChange } from '@/lib/wedding/coupleFunctions';
import { functionDeleteBlocker, functionProblem, normalizeFunction, primaryDateFor, FUNCTION_TYPE_LABELS, type FunctionFields, type FunctionType } from '@/lib/wedding/functions';
import { ActivityType, type TaskStatus, type WeddingStatus, type VendorBookingStatus, type InvoiceStatus, type PaymentStatus, type PaymentLinkStatus, type PayoutStatus } from '@/generated/prisma/enums';
import type { Wedding, Task, ActivityLog, Document, TimelineMilestone, Prisma } from '@/generated/prisma/client';
import { cancellationOf } from '@/lib/invoice/cancellation';
import { billToFor, currentBillTo, isIssuedTaxInvoice, type BillTo } from '@/lib/invoice/billTo';
import { documentIssuer, ISSUER_BUSINESS_SELECT } from '@/lib/invoice/issuer';
import type { ReceiptIssuer } from '@/components/proposal/PaymentReceipt';
import type { PayTo } from '@/lib/invoice/document';
import { eventPeopleNames } from '@/lib/wedding/eventNames';

// Milestone 6 Phase 6.2 — one aggregate read model, same Workspace Loader
// philosophy as services/leadWorkspace.service.ts's LeadWorkspace: every
// components/wedding/workspace/* component only ever sees this shape.

export interface WeddingWorkspaceEvent {
  id: string;
  type: string;
  label: string | null;
  date: Date;
  startTime: string | null;
  venueName: string | null;
  venueAddress: string | null;
  city: string;
  budget: number | null;
  // Couple-controlled functions (22 Nov 2026): a couple's own function, and whether it stands (WAITING = needs staff to confirm).
  endTime: string | null;
  description: string | null;
  atBookedVenue: boolean;
  venueSpaceId: string | null;
  addedByCouple: boolean;
  confirmation: 'CONFIRMED' | 'WAITING' | 'NOT_POSSIBLE';
  confirmationNote: string | null;
  pendingChange: PendingFunctionChange | null;
  updatedAt: Date; // the version staff decide on (a couple's later change makes their decision stale)
  tasks: { id: string; title: string; status: string; dueAt: Date | null }[];
  vendorBookings: WorkspaceService[];
}

// One service of the wedding (PR A correction): a vendor's, or arranged by Shaadi Shopping itself (vendorId null).
export type WorkspaceService = {
    id: string;
    vendorId: string | null;
    provider: 'VENDOR' | 'SHAADI_SHOPPING';
    vendorName: string;
    vendorCategory: string;
    // What the service is, from its quotation line (PR A); null on older services (the card then shows the vendor's category).
    description: string | null;
    serviceCategory: string | null;
    serviceDate: Date | null;
    quotedPrice: number | null;
    discountShare: number | null;
    status: VendorBookingStatus;
    agreedPrice: number;
    declineReason: string | null;
    respondedAt: Date | null;
    onTimeService: boolean | null;
    payout: {
      id: string;
      grossAmount: number;
      commissionRate: number;
      commissionAmount: number;
      netAmount: number;
      status: PayoutStatus;
      paidAt: Date | null;
    } | null;
};

// Sprint 7.1 — Payment/Invoice/Payout/CommissionRate were already modeled in
// the Phase B schema pass but never wired to any repository/route until now.
// `budget.committed` reuses the vendorBookings already fetched below (no
// duplicate query); `invoices[].amountPaid` is computed from `payments`
// rather than trusted from the stored Invoice.amountPaid column, per
// docs/wedding-os/06-finance.md §2's "computed-on-read" design. Payouts/
// commission are deliberately absent — Sprint 7.3's job, once a real
// CommissionRate exists to compute them from.
export interface WeddingWorkspaceFinance {
  budget: { planned: number | null; committed: number; variance: number | null };
  invoices: {
    id: string;
    invoiceNumber: string;
    clientName: string;
    status: InvoiceStatus;
    subtotal: number;
    discount: number;
    gstEnabled: boolean;
    gstAmount: number;
    total: number;
    amountPaid: number;
    outstanding: number;
    // Money design v1, PR 7: credit notes (never edits) and the cancelled state. outstanding = total − paid − credited (0 when
    // cancelled); refundOwed = what is owed back to the couple when payments and credits pass the total.
    creditedAmount: number;
    refundOwed: number;
    creditNotes: { id: string; number: string; amount: number; gstAmount: number; reason: string; issuedAt: Date }[];
    voidedAt: Date | null; // when it was cancelled (from its cancellation record)
    voidReason: string | null;
    cancellationNumber: string | null; // CXL-… (null for one cancelled the old way)
    createdAt: Date;
    // What the invoice is for and which accepted agreement it belongs to (null for a manual invoice).
    kind: 'ADVANCE' | 'BALANCE' | 'OTHER' | 'ADDITIONAL';
    changeRequestId: string | null; // ADDITIONAL: the approved change request it bills
    quotationId: string | null;
    bookingId: string | null;
    issuedAt: Date | null;
    sellerGstin: string | null; // the GSTIN printed on the invoice (null when it has no tax line)
    items: { id: string; description: string; vendorName: string | null; amount: number; quantity: number }[];
    // 16 Dec 2026: who it is billed to (lib/invoice/billTo.ts) — ORIGINAL = as it was made, WEDDING / INVOICE = from a billing record —
    // and whether that can still be corrected (never an issued tax invoice, never a cancelled one).
    billTo: BillTo & { source: 'INVOICE' | 'WEDDING' | 'ORIGINAL' };
    billToCorrectable: boolean;
    confirmationId: string | null;
    // the confirmed services an invoice of one confirmation bills (null otherwise: the agreement's lines are on `agreement`)
    confirmationLines: { description: string; functionLabel: string | null; quantity: number; unitPrice: number }[] | null;
    confirmationTotals: { number: string; subtotal: number; discount: number; gst: number; total: number } | null;
    payments: {
      id: string;
      amount: number;
      method: string;
      status: PaymentStatus;
      paidAt: Date;
      razorpayPaymentId: string | null;
      // Money v1: the bank / UPI reference and who recorded a payment received outside Razorpay.
      reference: string | null;
      recordedByName: string | null;
      receiptId: string | null;
      reversalReason: string | null; // 7 Dec 2026: set on a payment recorded by mistake and reversed (status REVERSED)
      reversedAt: Date | null;
      reversedByName: string | null;
    }[];
    paymentLinks: {
      id: string;
      shortUrl: string;
      status: PaymentLinkStatus;
      expiresAt: Date | null;
      createdAt: Date;
    }[];
  }[];
  totals: { invoicedTotal: number; collected: number; outstanding: number; credited: number; refundOwed: number };
  // 16 Dec 2026: who the wedding's invoices are billed to now (null = no invoice yet and no record), every billing record (newest
  // first), and the letterhead + UPI the printed invoice carries.
  billTo: {
    current: BillTo | null;
    history: { id: string; invoiceNumber: string | null; name: string; phone: string | null; email: string | null; address: string | null; gstin: string | null; reason: string | null; createdAt: Date; createdByName: string | null }[];
  };
  issuer: ReceiptIssuer;
  payTo: PayTo | null;
  // The accepted commercial agreement the wedding was booked on — the source of truth for what is owed. Null when the wedding
  // did not come from an accepted quotation.
  agreement: {
    quotationId: string;
    quotationNumber: string;
    revision: number;
    bookingId: string | null;
    acceptedAt: Date | null;
    customerName: string | null; // whose name the papers carry (it follows Edit details on the lead)
    subtotal: number;
    discount: number;
    gstEnabled: boolean;
    gstAmount: number;
    total: number;
    advance: number;
    balance: number;
    terms: string | null;
    sellerGstin: string | null;
    lines: { description: string; category: string | null; quantity: number; unitPrice: number; functionLabel?: string | null }[];
    hasBalanceInvoice: boolean;
    // Money v1: the frozen confirmation rule and what has been received against it (null for a wedding whose agreement predates the
    // rule — those keep the figures above, unchanged).
    money: AgreementMoneyView | null;
  } | null;
}

export interface WeddingWorkspace {
  wedding: Wedding & { coordinatorName: string | null; customerName: string | null; enquiredByName: string | null };
  sourceLead: { sourceType: 'LEAD' | 'ENQUIRY' | 'CONSULTATION'; id: string } | null;
  health: WeddingHealth;
  couple: {
    brideName: string | null;
    bridePhone: string | null;
    groomName: string | null;
    groomPhone: string | null;
    preferredLanguage: string | null;
    preferences: string | null;
  } | null;
  events: WeddingWorkspaceEvent[];
  servicesWithoutFunction: WorkspaceService[]; // services not part of any function (PR A correction)
  timeline: TimelineMilestone[];
  activity: (ActivityLog & { performedByName: string | null })[];
  tasks: (Task & { assignedToName: string | null })[];
  documents: Document[];
  finance: WeddingWorkspaceFinance;
  guests: {
    id: string; name: string; phone: string | null; email: string | null; category: string | null;
    accompanyingGuests: number; childrenCount: number; rsvpStatus: string; rsvpToken: string; invitedAt?: Date | string | null;
    notes: string | null; side: string | null; familyGroup: string | null; relation: string | null; isVip: boolean; pairedGuestId: string | null;
    functionResponses: { status: string; weddingEvent: { id: string; type: string; label: string | null } }[];
  }[];
  // No backing entity yet — LeadInsight is hard-typed to lead/enquiry/
  // consultation, has no weddingId (checked against the real schema before
  // planning Milestone 6). Empty-safe placeholder, not faked data.
  insights: [];
}

async function findWeddingOrThrow(id: string): Promise<Wedding> {
  const wedding = await weddingRepository.findById(id);
  if (!wedding) throw new NotFoundError('Wedding', id);
  return wedding;
}

// A finished or cancelled wedding is history: its functions are not edited any more.
function assertPlanningOpen(wedding: Wedding) {
  if (wedding.status === 'COMPLETED' || wedding.status === 'CANCELLED') {
    throw new ValidationError(`This wedding is ${wedding.status.toLowerCase()} — its functions can no longer be changed`);
  }
}

const inr = (n: number) => `₹${n.toLocaleString('en-IN')}`;
const functionName = (e: { type: string; label: string | null }) => e.label || FUNCTION_TYPE_LABELS[e.type as FunctionType] || e.type;

// Wedding.primaryDate is a cache of the main function's date (schema note) — keep it following the "Wedding" function, because the stage
// engine counts it too and a stale date would put the wedding in the wrong stage.
async function syncPrimaryDate(weddingId: string, tx: Prisma.TransactionClient) {
  const [events, wedding] = await Promise.all([
    tx.weddingEvent.findMany({ where: { weddingId }, select: { type: true, date: true } }),
    tx.wedding.findUnique({ where: { id: weddingId }, select: { primaryDate: true } }),
  ]);
  if (!wedding) return;
  const next = primaryDateFor(events, wedding.primaryDate);
  if (next) await tx.wedding.update({ where: { id: weddingId }, data: { primaryDate: next } });
}

// The one place a vendor booking (and its "Confirm booking with…" task and log line) is created — used when adding a vendor and when
// replacing one.
// The quotation line behind an "Assign a vendor for "<name>"" task: the booking's vendorless item with that name. Only when exactly one
// matches — two lines with the same name stay unlinked rather than guessed.
async function quotedLineFacts(sourceBookingId: string | null, serviceName: string) {
  if (!sourceBookingId) return undefined;
  const items = await prisma.bookingItem.findMany({
    where: { bookingId: sourceBookingId, vendorId: null, packageName: serviceName, quotationItemId: { not: null } },
    select: { quotationItemId: true },
  });
  if (items.length !== 1) return undefined;
  const line = await prisma.quotationItem.findUnique({ where: { id: items[0].quotationItemId! }, select: { id: true, description: true, category: true, eventDate: true } });
  return line ? { quotationItemId: line.id, description: line.description, serviceCategory: line.category, serviceDate: line.eventDate } : undefined;
}

async function createVendorBookingInTx(
  tx: Prisma.TransactionClient,
  weddingId: string,
  // weddingEventId null = a service not part of any function; `service` carries what it is over to a replacement vendor (PR A correction)
  input: { weddingEventId: string | null; vendorId: string; agreedPrice: number; service?: { quotationItemId: string | null; description: string | null; serviceCategory: string | null; serviceDate: Date | null }; fixedVendorPrice?: number },
  vendorName: string,
  actorId: string | null,
  logSummary?: string
) {
  const vendorBooking = await vendorBookingRepository.create(
    {
      wedding: { connect: { id: weddingId } },
      ...(input.weddingEventId ? { weddingEvent: { connect: { id: input.weddingEventId } } } : {}),
      vendor: { connect: { id: input.vendorId } },
      agreedPrice: input.agreedPrice,
      status: 'PENDING_VENDOR_CONFIRMATION',
      ...(input.service ?? {}),
      // A venue's own job (22 Dec 2026): the venue pays one fixed amount it typed; no commission (decision 3).
      ...(input.fixedVendorPrice !== undefined ? { pricingModel: 'FIXED' as const, vendorPrice: input.fixedVendorPrice } : {}),
    },
    tx
  );
  await taskRepository.create(
    {
      context: 'WEDDING_TASK',
      title: `Confirm booking with ${vendorName}`,
      priority: 'MEDIUM',
      wedding: { connect: { id: weddingId } },
      ...(input.weddingEventId ? { weddingEvent: { connect: { id: input.weddingEventId } } } : {}),
      vendorBooking: { connect: { id: vendorBooking.id } },
    },
    tx
  );
  await activityLogRepository.create(
    {
      type: ActivityType.STATUS_CHANGED,
      summary: logSummary ?? `Vendor booking added: ${vendorName} (${inr(input.fixedVendorPrice ?? input.agreedPrice)}), pending confirmation`,
      wedding: { connect: { id: weddingId } },
      vendorBooking: { connect: { id: vendorBooking.id } },
      performedBy: actorId ? { connect: { id: actorId } } : undefined,
    },
    tx
  );
  return vendorBooking;
}

// Ends a vendor booking because the wedding team dropped or replaced that vendor. Its own "Confirm booking…" task is cancelled with it.
// Unless a replacement is being booked in the same step, the service goes back to "needs a vendor" (an "Assign a vendor for…" task), so
// a quoted service never silently disappears.
async function cancelVendorBookingInTx(
  tx: Prisma.TransactionClient,
  weddingId: string,
  booking: { id: string; weddingEventId: string | null; agreedPrice: number },
  vendor: { name: string; category: string },
  reason: string,
  actorId: string | null,
  options: { needsNewVendor: boolean; replacedBy?: string }
) {
  await vendorBookingRepository.update(booking.id, { status: 'CANCELLED' }, tx);
  // Its work order, if issued, is cancelled with it — kept, with who and why (money design v1, PR 4).
  await vendorWorkOrderService.cancelInTx(tx, booking.id, actorId, reason || 'Assignment cancelled');
  await tx.task.updateMany({ where: { vendorBookingId: booking.id, status: { in: ['PENDING', 'IN_PROGRESS'] } }, data: { status: 'CANCELLED', completedAt: null } });
  await activityLogRepository.create(
    {
      type: ActivityType.STATUS_CHANGED,
      summary: options.replacedBy
        ? `${vendor.name} replaced by ${options.replacedBy}${reason ? ` — ${reason}` : ''}`
        : `${options.needsNewVendor ? 'Vendor cancelled' : 'Service cancelled'}: ${vendor.name} (${vendor.category})${reason ? ` — ${reason}` : ''}`,
      wedding: { connect: { id: weddingId } },
      vendorBooking: { connect: { id: booking.id } },
      performedBy: actorId ? { connect: { id: actorId } } : undefined,
    },
    tx
  );
  if (options.needsNewVendor) {
    await taskRepository.create(
      {
        context: 'WEDDING_TASK',
        title: `Assign a vendor for "${vendor.category}"`,
        description: `${vendor.name} was cancelled${reason ? ` (${reason})` : ''}. Service value = ${inr(booking.agreedPrice)}. Choose the vendor and add the vendor booking.`,
        priority: 'HIGH',
        wedding: { connect: { id: weddingId } },
        ...(booking.weddingEventId ? { weddingEvent: { connect: { id: booking.weddingEventId } } } : {}),
      },
      tx
    );
  }
}

// Re-issue a work order with corrected details (2 Dec 2026 — the founder's "Option A": cancel the work order keeping its history,
// correct the service, issue a replacement with a new number). A work order belongs to one service for good, so the corrected service
// is a new one: same vendor, price, pricing and quoted line, now with the new function / day / category / words, confirmed, with its
// new work order; the old service and its work order are cancelled and kept, each pointing at the other in the timeline.
// Refused when anything already hangs on the old one — a payment, an adjustment, a payout, a review, the vendor's "work done" — and
// when the vendor's amount would come out different (e.g. the commission rate changed since): the amount is never changed here.
async function reissueWithDetails(
  weddingId: string,
  booking: Awaited<ReturnType<typeof vendorBookingRepository.findById>> & object,
  vendorName: string,
  next: { target: { id: string; label: string | null; type: string } | null; serviceDate: Date | null; serviceCategory: string | null; description: string | null },
  actorId: string | null
) {
  const vendorId = booking.vendorId;
  if (booking.status !== 'CONFIRMED' || !vendorId) throw new InvalidTransitionError('Only a confirmed vendor’s work order can be re-issued');
  return prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    await auditAs(tx, actorId, 'Work order re-issued with corrected details');
    // locked: nobody records a payment on it while it is being replaced
    await tx.$queryRaw`SELECT "id" FROM "vendor_bookings" WHERE "id" = ${booking.id} FOR UPDATE`;
    const old = await tx.vendorWorkOrder.findUnique({ where: { vendorBookingId: booking.id }, include: { adjustments: { select: { id: true } } } });
    if (!old || old.status !== 'ISSUED') throw new ConflictError('This work order changed meanwhile — reload');
    const [payments, payouts, review] = await Promise.all([
      tx.vendorPayment.count({ where: { vendorBookingId: booking.id } }),
      tx.payout.count({ where: { vendorBookingId: booking.id } }),
      tx.review.count({ where: { vendorBookingId: booking.id } }),
    ]);
    const blocker =
      payments > 0 ? 'a payment is already recorded on it'
      : old.adjustments.length > 0 ? 'its amount was already adjusted'
      : payouts > 0 ? 'a payout is already recorded on it'
      : review > 0 ? 'the couple already reviewed it'
      : booking.vendorDoneAt ? 'the vendor already marked the work done'
      : null;
    if (blocker) throw new ConflictError(`Work order ${old.number} cannot be re-issued — ${blocker}. Change the function or date with the vendor directly instead.`);

    const fresh = await tx.vendorBooking.create({
      data: {
        wedding: { connect: { id: weddingId } },
        ...(next.target ? { weddingEvent: { connect: { id: next.target.id } } } : {}),
        provider: 'VENDOR',
        vendor: { connect: { id: vendorId } },
        ...(booking.vendorPackageId ? { vendorPackage: { connect: { id: booking.vendorPackageId } } } : {}),
        status: 'CONFIRMED',
        venueStatus: booking.venueStatus,
        agreedPrice: booking.agreedPrice,
        respondedAt: booking.respondedAt,
        pricingModel: booking.pricingModel,
        vendorPrice: booking.vendorPrice,
        quotationItemId: booking.quotationItemId,
        quotedPrice: booking.quotedPrice,
        discountShare: booking.discountShare,
        serviceDate: next.serviceDate,
        serviceCategory: next.serviceCategory,
        description: next.description,
      },
    });
    const issued = await vendorWorkOrderService.issueInTx(tx, fresh.id, actorId, { expectPayable: old.vendorPayable });
    if (!issued.workOrder) throw new ConflictError(`A new work order could not be issued for ${vendorName}${'reason' in issued && issued.reason ? ` — ${issued.reason}` : ''}`);
    const reason = `Re-issued as ${issued.workOrder.number} with corrected details`;
    await vendorWorkOrderService.cancelInTx(tx, booking.id, actorId, reason);
    await tx.vendorBooking.update({ where: { id: booking.id }, data: { status: 'CANCELLED' } });
    // its open follow-ups belong to the corrected service now
    await tx.task.updateMany({ where: { vendorBookingId: booking.id, status: { in: ['PENDING', 'IN_PROGRESS'] } }, data: { vendorBookingId: fresh.id, weddingEventId: next.target?.id ?? null } });
    const where = next.target ? next.target.label?.trim() || next.target.type.charAt(0) + next.target.type.slice(1).toLowerCase().replace(/_/g, ' ') : 'not part of a function';
    const day = next.serviceDate ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(next.serviceDate) : 'no date';
    await activityLogRepository.create(
      {
        type: ActivityType.STATUS_CHANGED,
        summary: `${vendorName}: work order ${old.number} cancelled and re-issued as ${issued.workOrder.number} — ${where}, ${day}${next.serviceCategory ? `, ${next.serviceCategory}` : ''}${next.description ? `, “${next.description}”` : ''} (same amount)`,
        wedding: { connect: { id: weddingId } },
        vendorBooking: { connect: { id: fresh.id } },
        performedBy: actorId ? { connect: { id: actorId } } : undefined,
      },
      tx
    );
    return tx.vendorBooking.findUniqueOrThrow({ where: { id: fresh.id } });
  });
}

// A vendor booking of this wedding, with the vendor's name and category (a booking of another wedding is "not found").
async function loadBookingForChange(weddingId: string, vendorBookingId: string) {
  const booking = await vendorBookingRepository.findById(vendorBookingId);
  if (!booking) throw new NotFoundError('VendorBooking', vendorBookingId);
  if (booking.weddingId !== weddingId) throw new NotFoundError('VendorBooking', vendorBookingId);
  if (!booking.vendorId) return { booking, vendor: { name: 'Shaadi Shopping', category: booking.serviceCategory ?? 'Service' } }; // arranged by us
  const found = await prisma.vendor.findUnique({ where: { id: booking.vendorId }, select: { name: true, category: { select: { name: true } } } });
  return { booking, vendor: { name: found?.name ?? 'the vendor', category: found?.category.name ?? 'Service' } };
}

// INV-YYYYMM-NNNN, sequential within the month — the same format already live in the database. The
// generator is race-safe (highest existing + 1 under an advisory lock, not a row count) and lives in
// services/documentNumber.service.ts; re-exported here so existing importers (invoice.service.ts) are unchanged.
export { generateInvoiceNumber };

export const weddingWorkspaceService = {
  async getWorkspace(id: string): Promise<WeddingWorkspace> {
    const wedding = await findWeddingOrThrow(id);

    const [couple, { data: events }, { data: tasks }, { data: activity }, timeline, { data: documents }, { data: invoices }, guests] =
      await Promise.all([
        coupleRepository.findByWeddingId(id),
        weddingEventRepository.findMany({ where: { weddingId: id }, orderBy: { date: 'asc' } }),
        taskRepository.findMany({ where: { weddingId: id }, orderBy: { createdAt: 'desc' } }),
        activityLogRepository.findMany({ where: { weddingId: id } }),
        timelineMilestoneRepository.findMany({ where: { weddingId: id }, orderBy: { sortOrder: 'asc' } }),
        documentRepository.findMany({ where: { weddingId: id }, orderBy: { createdAt: 'desc' } }),
        invoiceRepository.findMany({ where: { weddingId: id }, orderBy: { createdAt: 'desc' } }),
        prisma.guest.findMany({ where: { weddingId: id }, include: { functionResponses: { include: { weddingEvent: { select: { id: true, type: true, label: true } } } } }, orderBy: { name: 'asc' } }),
      ]);

    // Every service of the wedding — with or without a function (PR A correction).
    const { data: vendorBookings } = await vendorBookingRepository.findMany({ where: { weddingId: id } });

    const vendorIds = [...new Set(vendorBookings.map((vb) => vb.vendorId).filter((v): v is string => !!v))];
    // Which bookings have an issued work order (their price is fixed by it — the card says so instead of offering "Edit price").
    const issuedOrders = vendorBookings.length
      ? await prisma.vendorWorkOrder.findMany({ where: { vendorBookingId: { in: vendorBookings.map((vb) => vb.id) }, status: 'ISSUED' }, select: { vendorBookingId: true, number: true } })
      : [];
    const workOrderByBooking = new Map(issuedOrders.map((w) => [w.vendorBookingId, w.number]));
    // Deliberately not vendorRepository.findMany — that forces a
    // packages/faqs include this view doesn't need, and doesn't expose
    // category (a relation, not a string field on Vendor). A minimal direct
    // query is the lighter, correct fit here.
    const vendors = vendorIds.length
      ? await prisma.vendor.findMany({
          where: { id: { in: vendorIds } },
          select: { id: true, name: true, category: { select: { name: true } } },
        })
      : [];
    const vendorById = new Map(vendors.map((v) => [v.id, v]));

    const vendorBookingIds = vendorBookings.map((vb) => vb.id);
    const { data: payouts } = vendorBookingIds.length
      ? await payoutRepository.findMany({ where: { vendorBookingId: { in: vendorBookingIds } } })
      : { data: [] };
    const payoutByBookingId = new Map(payouts.map((p) => [p.vendorBookingId, p]));

    const nameById = await resolveUserNames([
      wedding.coordinatorId,
      wedding.customerId,
      ...tasks.map((t) => t.assignedToId),
      ...activity.map((a) => a.performedById),
    ]);

    // One service as the wedding page shows it (under its function, or among the services with no function).
    const serviceView = (vb: (typeof vendorBookings)[number]) => {
      const vendor = vb.vendorId ? vendorById.get(vb.vendorId) : undefined;
      const ours = vb.provider === 'SHAADI_SHOPPING'; // arranged by Shaadi Shopping itself — no vendor
      return {
        id: vb.id,
        vendorId: vb.vendorId,
        vendorName: ours ? 'Shaadi Shopping' : (vendor?.name ?? 'Unknown vendor'),
        provider: vb.provider,
        vendorCategory: ours ? '' : (vendor?.category.name ?? ''),
        description: vb.description,
        serviceCategory: vb.serviceCategory,
        serviceDate: vb.serviceDate,
        quotedPrice: vb.quotedPrice,
        discountShare: vb.discountShare,
        status: vb.status,
        agreedPrice: vb.agreedPrice,
        workOrderNumber: workOrderByBooking.get(vb.id) ?? null,
        declineReason: vb.declineReason,
        respondedAt: vb.respondedAt,
        onTimeService: vb.onTimeService,
        payout: (() => {
          const p = payoutByBookingId.get(vb.id);
          if (!p) return null;
          return {
            id: p.id,
            grossAmount: p.grossAmount,
            commissionRate: p.commissionRate,
            commissionAmount: p.commissionAmount,
            netAmount: p.netAmount,
            status: p.status,
            paidAt: p.paidAt,
          };
        })(),
      };
    };

    const eventsWithBookings: WeddingWorkspaceEvent[] = events.map((event) => ({
      id: event.id,
      type: event.type,
      label: event.label,
      date: event.date,
      startTime: event.startTime,
      venueName: event.venueName,
      venueAddress: event.venueAddress,
      city: event.city,
      budget: event.budget,
      endTime: event.endTime,
      description: event.description,
      atBookedVenue: event.atBookedVenue,
      venueSpaceId: event.venueSpaceId,
      addedByCouple: event.addedByCouple,
      confirmation: event.confirmation,
      confirmationNote: event.confirmationNote,
      pendingChange: (event.pendingChange ?? null) as unknown as PendingFunctionChange | null,
      updatedAt: event.updatedAt,
      tasks: tasks
        .filter((task) => task.weddingEventId === event.id)
        .map((task) => ({ id: task.id, title: task.title, status: task.status, dueAt: task.dueAt })),
      vendorBookings: vendorBookings.filter((vb) => vb.weddingEventId === event.id).map(serviceView),
    }));
    // Services that are not part of any function — Accommodation, Catering, a hall … (PR A correction)
    const servicesWithoutFunction = vendorBookings.filter((vb) => !vb.weddingEventId).map(serviceView);

    const health = computeWeddingHealth({
      status: wedding.status,
      tasks: tasks.map((t) => ({ status: t.status, dueAt: t.dueAt })),
      vendorBookings: vendorBookings.map((vb) => ({
        status: vb.status,
        eventDate: events.find((e) => e.id === vb.weddingEventId)?.date ?? wedding.primaryDate,
      })),
    });

    // committed = agreed vendor spend still on the books. Excludes CANCELLED/
    // DECLINED bookings — a judgment call, since 03-wedding-workspace.md §6
    // doesn't specify a status filter for "sum of VendorBooking.price".
    const committed = vendorBookings
      .filter((vb) => vb.status !== 'CANCELLED' && vb.status !== 'DECLINED')
      .reduce((sum, vb) => sum + vb.agreedPrice, 0);

    // Who the invoices are billed to (16 Dec 2026), the confirmed services of per-confirmation invoices, and the letterhead.
    const confirmationIds = [...new Set(invoices.map((inv) => inv.confirmationId).filter((c): c is string => !!c))];
    const [billToRecords, confirmations, issuerBusiness] = await Promise.all([
      prisma.invoiceBillTo.findMany({ where: { weddingId: id }, orderBy: { createdAt: 'desc' } }),
      confirmationIds.length
        ? prisma.confirmation.findMany({ where: { id: { in: confirmationIds } }, include: { lines: { where: { live: true }, orderBy: { sortOrder: 'asc' } } } })
        : Promise.resolve([]),
      prisma.business.findUnique({ where: { id: wedding.businessId }, select: ISSUER_BUSINESS_SELECT }),
    ]);
    const confirmationById = new Map(confirmations.map((c) => [c.id, c]));
    const payerNames = await resolveUserNames([
      ...invoices.flatMap((inv) => inv.payments.flatMap((p) => [p.recordedById, p.reversedById])),
      ...billToRecords.map((r) => r.createdById),
    ]);
    const financeInvoices = invoices.map((inv) => {
      const amountPaid = inv.payments
        .filter((p) => p.status === 'SUCCESS')
        .reduce((sum, p) => sum + p.amount, 0);
      return {
        id: inv.id,
        invoiceNumber: inv.invoiceNumber,
        clientName: inv.clientName,
        status: inv.status,
        subtotal: inv.subtotal,
        discount: inv.discount,
        gstEnabled: inv.gstEnabled,
        gstAmount: inv.gstAmount,
        total: inv.total,
        amountPaid,
        ...(({ outstanding, refundOwed }) => ({ outstanding, refundOwed }))(invoiceMoney({ total: inv.total, paid: amountPaid, credited: inv.creditedAmount, voided: cancellationOf(inv) !== null })),
        creditedAmount: inv.creditedAmount,
        creditNotes: inv.creditNotes.map((c) => ({ id: c.id, number: c.number, amount: c.amount, gstAmount: c.gstAmount, reason: c.reason, issuedAt: c.issuedAt })),
        voidedAt: cancellationOf(inv)?.at ?? null,
        voidReason: cancellationOf(inv)?.reason ?? null,
        cancellationNumber: cancellationOf(inv)?.number ?? null,
        createdAt: inv.createdAt,
        kind: inv.kind,
        changeRequestId: inv.changeRequestId,
        quotationId: inv.quotationId,
        bookingId: inv.bookingId,
        issuedAt: inv.issuedAt,
        sellerGstin: inv.sellerGstin ?? null,
        billTo: (({ recordId: _r, ...b }) => b)(billToFor(inv, billToRecords)),
        billToCorrectable: cancellationOf(inv) === null && !isIssuedTaxInvoice(inv),
        confirmationId: inv.confirmationId,
        confirmationLines: inv.confirmationId
          ? (confirmationById.get(inv.confirmationId)?.lines ?? []).map((l) => ({ description: l.description, functionLabel: l.functionLabel, quantity: l.quantity, unitPrice: l.unitPrice }))
          : null,
        confirmationTotals: (() => {
          const c = inv.confirmationId ? confirmationById.get(inv.confirmationId) : undefined;
          return c ? { number: c.number, subtotal: c.subtotal, discount: c.discount, gst: c.gst, total: c.total } : null;
        })(),
        items: inv.items.map((i) => ({
          id: i.id,
          description: i.description,
          vendorName: i.vendorName,
          amount: i.amount,
          quantity: i.quantity,
        })),
        payments: inv.payments.map((p) => ({
          id: p.id,
          amount: p.amount,
          method: p.method,
          status: p.status,
          paidAt: p.paidAt,
          razorpayPaymentId: p.razorpayPaymentId,
          reference: p.reference,
          recordedByName: p.recordedById ? (payerNames.get(p.recordedById) ?? null) : null,
          receiptId: p.receiptId,
          reversalReason: p.reversalReason,
          reversedAt: p.reversedAt,
          reversedByName: p.reversedById ? (payerNames.get(p.reversedById) ?? null) : null,
        })),
        paymentLinks: inv.paymentLinks.map((l) => ({
          id: l.id,
          shortUrl: l.shortUrl,
          status: l.status,
          expiresAt: l.expiresAt,
          createdAt: l.createdAt,
        })),
      };
    });

    const found = await findAgreementForWedding(prisma, wedding);
    // Where the wedding came from, for a link back: directly, or through the booking it was made from.
    const viaBooking = !wedding.sourceLeadId && !wedding.sourceEnquiryId && !wedding.sourceConsultationId && wedding.sourceBookingId
      ? (found?.booking ?? (await prisma.booking.findUnique({ where: { id: wedding.sourceBookingId }, select: { enquiryId: true, consultationId: true } })))
      : null;
    const sourceLead: WeddingWorkspace['sourceLead'] = wedding.sourceLeadId
      ? { sourceType: 'LEAD', id: wedding.sourceLeadId }
      : wedding.sourceEnquiryId ?? viaBooking?.enquiryId
        ? { sourceType: 'ENQUIRY', id: (wedding.sourceEnquiryId ?? viaBooking?.enquiryId) as string }
        : wedding.sourceConsultationId ?? viaBooking?.consultationId
          ? { sourceType: 'CONSULTATION', id: (wedding.sourceConsultationId ?? viaBooking?.consultationId) as string }
          : null;
    // Who enquired (19 Dec 2026): the contact shown on the People tab apart from whose event it is — the signed-in customer's name,
    // else the name typed on the enquiry, consultation, booking or lead the event came from.
    const enquiredByName = wedding.customerId && nameById.has(wedding.customerId)
      ? (nameById.get(wedding.customerId) ?? null)
      : sourceLead?.sourceType === 'ENQUIRY'
        ? ((await prisma.enquiry.findUnique({ where: { id: sourceLead.id }, select: { name: true } }))?.name ?? null)
        : sourceLead?.sourceType === 'CONSULTATION'
          ? ((await prisma.consultation.findUnique({ where: { id: sourceLead.id }, select: { name: true } }))?.name ?? null)
          : wedding.sourceBookingId
            ? ((await prisma.booking.findUnique({ where: { id: wedding.sourceBookingId }, select: { name: true } }))?.name ?? null)
            : sourceLead?.sourceType === 'LEAD'
              ? await (async () => {
                  const lead = await prisma.lead.findUnique({ where: { id: sourceLead.id }, select: { customerId: true } });
                  return lead?.customerId ? ((await prisma.user.findUnique({ where: { id: lead.customerId }, select: { name: true } }))?.name ?? null) : null;
                })()
              : null;
    // Money v1: the terms the booking was made on (frozen at booking time), when this wedding's agreement has them.
    const frozen = found ? await prisma.commercialAgreement.findFirst({ where: { confirmationId: null, quotationId: found.quotation.id } }) : null;
    const money = found && frozen
      ? buildAgreementMoney({
          quotationId: found.quotation.id,
          quotationNumber: found.quotation.quotationNumber,
          agreement: frozen,
          invoices: financeInvoices.filter((i) => i.quotationId === found.quotation.id),
          bookingConfirmed: true, // the wedding exists, so the booking was confirmed
          weddingId: wedding.id,
        })
      : null;
    const agreement: WeddingWorkspaceFinance['agreement'] = found
      ? {
          quotationId: found.quotation.id,
          quotationNumber: found.quotation.quotationNumber,
          revision: found.quotation.revision,
          bookingId: found.booking?.id ?? null,
          acceptedAt: found.quotation.acceptedAt,
          customerName: frozen?.customerName ?? null,
          subtotal: found.quotation.subtotal,
          discount: found.quotation.discount,
          gstEnabled: found.quotation.gstEnabled,
          gstAmount: found.quotation.gstAmount,
          total: found.quotation.total,
          // the agreement's frozen confirmation amount is the advance; a wedding from before the rule keeps the quotation's own advance
          ...(({ advance, balance }) => ({ advance, balance }))(agreementFigures({ total: found.quotation.total, advanceAmount: frozen?.confirmationAmount ?? found.quotation.advanceAmount })),
          terms: found.quotation.terms,
          sellerGstin: found.quotation.sellerGstin ?? null,
          lines: found.quotation.items.map((i) => ({ description: i.description, category: i.category, quantity: i.quantity, unitPrice: i.unitPrice, functionLabel: i.functionLabel })),
          hasBalanceInvoice: financeInvoices.some((i) => i.kind === 'BALANCE'),
          money,
        }
      : null;

    const finance: WeddingWorkspaceFinance = {
      budget: {
        planned: wedding.totalBudget,
        committed,
        variance: wedding.totalBudget !== null ? wedding.totalBudget - committed : null,
      },
      invoices: financeInvoices,
      totals: {
        // a cancelled invoice counts for nothing; credit notes lower what was invoiced (PR 7)
        invoicedTotal: financeInvoices.filter((i) => !i.voidedAt).reduce((sum, i) => sum + i.total - i.creditedAmount, 0),
        credited: financeInvoices.reduce((sum, i) => sum + i.creditedAmount, 0),
        refundOwed: financeInvoices.reduce((sum, i) => sum + i.refundOwed, 0),
        collected: financeInvoices.reduce((sum, i) => sum + i.amountPaid, 0),
        outstanding: financeInvoices.reduce((sum, i) => sum + i.outstanding, 0),
      },
      agreement,
      billTo: {
        // the newest wedding record; else who the newest invoice is billed to
        current: currentBillTo(billToRecords, financeInvoices[0] ? (({ source: _s, ...b }) => b)(financeInvoices[0].billTo) : null),
        history: billToRecords.map((r) => ({
          id: r.id,
          invoiceNumber: r.invoiceId ? (invoices.find((i) => i.id === r.invoiceId)?.invoiceNumber ?? null) : null,
          name: r.name,
          phone: r.phone,
          email: r.email,
          address: r.address,
          gstin: r.gstin,
          reason: r.reason,
          createdAt: r.createdAt,
          createdByName: r.createdById ? (payerNames.get(r.createdById) ?? null) : null,
        })),
      },
      ...documentIssuer(wedding.businessId, issuerBusiness),
    };

    return {
      sourceLead,
      wedding: {
        ...wedding,
        coordinatorName: wedding.coordinatorId ? (nameById.get(wedding.coordinatorId) ?? null) : null,
        customerName: wedding.customerId ? (nameById.get(wedding.customerId) ?? null) : null,
        enquiredByName,
      },
      health,
      couple: couple
        ? {
            brideName: couple.brideName,
            bridePhone: couple.bridePhone,
            groomName: couple.groomName,
            groomPhone: couple.groomPhone,
            preferredLanguage: couple.preferredLanguage,
            preferences: couple.preferences,
          }
        : null,
      events: eventsWithBookings,
      servicesWithoutFunction,
      timeline,
      activity: activity.map((a) => ({
        ...a,
        performedByName: a.performedById ? (nameById.get(a.performedById) ?? null) : null,
      })),
      tasks: tasks.map((t) => ({
        ...t,
        assignedToName: t.assignedToId ? (nameById.get(t.assignedToId) ?? null) : null,
      })),
      documents,
      finance,
      guests,
      insights: [],
    };
  },

  async upsertCouple(
    weddingId: string,
    input: {
      brideName?: string;
      bridePhone?: string;
      groomName?: string;
      groomPhone?: string;
      preferredLanguage?: string;
      preferences?: string;
    },
    performedById: string | null = null
  ) {
    await findWeddingOrThrow(weddingId);
    // '' clears a field; a field left out stays as it is.
    const data = Object.fromEntries(
      Object.entries(input)
        .filter(([, v]) => v !== undefined)
        .map(([k, v]) => [k, typeof v === 'string' && v.trim() === '' ? null : typeof v === 'string' ? v.trim() : v])
    ) as Record<string, string | null>;
    const existing = await coupleRepository.findByWeddingId(weddingId);
    const before = eventPeopleNames(existing);
    const saved = existing ? await coupleRepository.update(weddingId, data) : await coupleRepository.create({ wedding: { connect: { id: weddingId } }, ...data });
    const after = eventPeopleNames(saved);
    // Every name change is kept on the event's history: who changed it, from what, to what.
    if (before !== after) {
      await prisma.activityLog.create({
        data: { type: ActivityType.NOTE, summary: `Names changed: ${before ?? '(none)'} → ${after ?? '(none)'}`, wedding: { connect: { id: weddingId } }, performedBy: performedById ? { connect: { id: performedById } } : undefined },
      });
    }
    return saved;
  },

  // What is being celebrated (19 Dec 2026): staff correct it here, and every customer document, message and screen follows it
  // (lib/customer/eventWords.ts). Before this an event made from a plain lead stayed "wedding" for good.
  async setEventType(weddingId: string, kind: unknown, performedById: string | null) {
    const wedding = await findWeddingOrThrow(weddingId);
    const next = typeof kind === 'string' ? EVENT_KINDS.find((k) => k.id === kind.trim().toLowerCase()) : undefined;
    if (!next) throw new ValidationError('Choose what the event is');
    if ((wedding.weddingType ?? '').toLowerCase() === next.id) return { weddingType: next.id };
    await prisma.$transaction(async (tx) => {
      await tx.wedding.update({ where: { id: weddingId }, data: { weddingType: next.id } });
      await tx.activityLog.create({
        data: { type: ActivityType.NOTE, summary: `Event type changed: ${eventLabel(wedding.weddingType)} → ${next.label}`, wedding: { connect: { id: weddingId } }, performedBy: performedById ? { connect: { id: performedById } } : undefined },
      });
    });
    return { weddingType: next.id };
  },

  async addNote(weddingId: string, { detail, performedById }: { detail: string; performedById: string | null }) {
    await findWeddingOrThrow(weddingId);
    return activityLogRepository.create({
      type: ActivityType.NOTE,
      summary: detail.length > 80 ? `${detail.slice(0, 77)}...` : detail,
      detail,
      performedBy: performedById ? { connect: { id: performedById } } : undefined,
      wedding: { connect: { id: weddingId } },
    });
  },

  async addTask(
    weddingId: string,
    input: {
      title: string;
      description?: string;
      dueAt?: Date;
      priority?: Task['priority'];
      assignedToId?: string;
      weddingEventId?: string;
      createdById: string | null;
    }
  ) {
    await findWeddingOrThrow(weddingId);
    return taskRepository.create({
      context: 'WEDDING_TASK',
      title: input.title,
      description: input.description,
      dueAt: input.dueAt,
      priority: input.priority,
      assignedTo: input.assignedToId ? { connect: { id: input.assignedToId } } : undefined,
      createdBy: input.createdById ? { connect: { id: input.createdById } } : undefined,
      wedding: { connect: { id: weddingId } },
      weddingEvent: input.weddingEventId ? { connect: { id: input.weddingEventId } } : undefined,
    });
  },

  // Anyone who can work weddings (the same people the lead pages let you assign) — never a customer or a vendor.
  async findStaff(userId: string) {
    return prisma.user.findFirst({ where: { id: userId, roles: { some: { role: { in: ADMIN_ROLES } } } }, select: { id: true, name: true } });
  },

  // Who is looking after this wedding. Before this, only the CRM conversion could set it (and only optionally), so a wedding made from a
  // booking — the normal path — could never have a coordinator.
  async assignCoordinator(weddingId: string, coordinatorId: string | null, actorId: string | null) {
    await findWeddingOrThrow(weddingId);
    const staff = coordinatorId ? await this.findStaff(coordinatorId) : null;
    if (coordinatorId && !staff) throw new NotFoundError('Staff member', coordinatorId);
    return prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const updated = await weddingRepository.update(
        weddingId,
        { coordinator: staff ? { connect: { id: staff.id } } : { disconnect: true } },
        tx
      );
      await activityLogRepository.create(
        {
          type: ActivityType.STATUS_CHANGED,
          summary: staff ? `Coordinator assigned: ${staff.name ?? 'team member'}` : 'Coordinator removed',
          wedding: { connect: { id: weddingId } },
          performedBy: actorId ? { connect: { id: actorId } } : undefined,
        },
        tx
      );
      return updated;
    });
  },

  // Edit a wedding task: what it says, when it is due, how important, who has it — and its status, so a finished or cancelled task can be
  // reopened. Only the fields that are sent change.
  async updateTask(
    weddingId: string,
    taskId: string,
    patch: { title?: string; description?: string | null; dueAt?: Date | null; priority?: Task['priority']; assignedToId?: string | null; status?: TaskStatus }
  ) {
    const task = await taskRepository.findById(taskId);
    if (!task || task.weddingId !== weddingId) throw new NotFoundError('Task', taskId);
    if (patch.title !== undefined && !patch.title.trim()) throw new ValidationError('A task needs a title');
    if (patch.assignedToId && !(await this.findStaff(patch.assignedToId))) throw new NotFoundError('Staff member', patch.assignedToId);
    return taskRepository.update(taskId, {
      ...(patch.title !== undefined ? { title: patch.title.trim() } : {}),
      ...(patch.description !== undefined ? { description: patch.description } : {}),
      ...(patch.dueAt !== undefined ? { dueAt: patch.dueAt } : {}),
      ...(patch.priority !== undefined ? { priority: patch.priority } : {}),
      ...(patch.assignedToId !== undefined ? { assignedTo: patch.assignedToId ? { connect: { id: patch.assignedToId } } : { disconnect: true } } : {}),
      ...(patch.status !== undefined ? { status: patch.status, completedAt: patch.status === 'DONE' ? new Date() : null } : {}),
    });
  },

  async completeTask(weddingId: string, taskId: string, status: TaskStatus) {
    const task = await taskRepository.findById(taskId);
    if (!task || task.weddingId !== weddingId) throw new NotFoundError('Task', taskId);
    return taskRepository.update(taskId, { status, completedAt: status === 'DONE' ? new Date() : null });
  },

  async updateMilestone(weddingId: string, milestoneId: string, status: TimelineMilestone['status']) {
    const milestone = await timelineMilestoneRepository.findById(milestoneId);
    if (!milestone || milestone.weddingId !== weddingId) throw new NotFoundError('TimelineMilestone', milestoneId);
    return timelineMilestoneRepository.update(milestoneId, { status });
  },

  // domain-model.md §5.2 — the only route that can move a VendorBooking to
  // CONFIRMED, which is also the automatic PLANNING->ACTIVE trigger. Two callers: Operations recording a real confirmation (phone
  // call, WhatsApp, etc.), and since 12 Oct 2026 the vendor answering in Vendor OS (venuePortalService.respond) — `by` says
  // who, so the wedding's timeline names them. Two answers at the same moment cannot both land: the status is claimed first.
  async updateVendorBookingStatus(
    weddingId: string,
    vendorBookingId: string,
    status: VendorBookingStatus,
    declineReason?: string,
    onTimeService?: boolean,
    by?: { actorId: string | null; vendorOs?: boolean }
  ) {
    const vendorBooking = await vendorBookingRepository.findById(vendorBookingId);
    if (!vendorBooking) throw new NotFoundError('VendorBooking', vendorBookingId);
    if (vendorBooking.weddingId !== weddingId) throw new NotFoundError('VendorBooking', vendorBookingId);

    // Cancelling has its own path: it also puts the service back on the "needs a vendor" list.
    if (status === 'CANCELLED') throw new ValidationError('Use “Cancel vendor” to drop a vendor — it also puts the service back on the list of things to assign');

    if (!canTransitionVendorBooking(vendorBooking.status, status)) {
      throw new InvalidTransitionError(`Cannot move a vendor booking from ${vendorBooking.status} to ${status}`);
    }

    return prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      await auditAs(tx, by?.actorId ?? null); // finance audit: who is acting (lib/finance/audit.ts)
      // Claim the change: only if the booking is still in the status read above (staff and the vendor may answer at once).
      const claimed = await tx.vendorBooking.updateMany({ where: { id: vendorBookingId, status: vendorBooking.status }, data: { status } });
      if (claimed.count === 0) throw new InvalidTransitionError('This booking was answered a moment ago — reload to see the answer');

      const updated = await vendorBookingRepository.update(
        vendorBookingId,
        {
          status,
          declineReason: status === 'DECLINED' ? (declineReason ?? null) : null,
          // respondedAt is specifically the vendor's accept/decline
          // timestamp — Sprint 7.3 leaves it untouched on a COMPLETED
          // transition rather than overloading it as a completion time.
          respondedAt: status === 'CONFIRMED' || status === 'DECLINED' ? new Date() : vendorBooking.respondedAt,
          // Sprint 7.3 — captured only on COMPLETED, cheap to record now for
          // the future Vendor Score (docs/wedding-os/04-vendor-os.md §7).
          onTimeService: status === 'COMPLETED' ? onTimeService ?? null : vendorBooking.onTimeService,
          // "Mark completed" is the staff check of the vendor's work (money design v1, PR 6): who verified it and when — the final payment waits for it.
          ...(status === 'COMPLETED' ? { verifiedAt: new Date(), verifiedById: by?.actorId ?? null } : {}),
        },
        tx
      );

      await activityLogRepository.create(
        {
          type:
            status === 'CONFIRMED'
              ? ActivityType.VENDOR_CONFIRMED
              : status === 'DECLINED'
                ? ActivityType.VENDOR_DECLINED
                : ActivityType.STATUS_CHANGED,
          summary:
            status === 'CONFIRMED'
              ? by?.vendorOs
                ? 'The vendor confirmed the booking in Vendor OS'
                : 'Vendor booking confirmed'
              : status === 'DECLINED'
                ? by?.vendorOs
                  ? `The vendor declined in Vendor OS${declineReason ? `: ${declineReason}` : ''}`
                  : 'Vendor booking declined'
                : status === 'COMPLETED'
                  ? `Vendor booking marked completed${onTimeService === false ? ' (late)' : ''}`
                  : `Vendor booking set to ${status}`,
          wedding: { connect: { id: weddingId } },
          vendorBooking: { connect: { id: vendorBookingId } },
          ...(by?.actorId ? { performedBy: { connect: { id: by.actorId } } } : {}),
        },
        tx
      );

      // The "Confirm booking with…" task only mirrors this status: once the vendor has answered it is finished (confirmed) or moot
      // (declined), so nobody has to tick it separately.
      if (status === 'CONFIRMED' || status === 'DECLINED') {
        await tx.task.updateMany({
          where: { vendorBookingId, status: { in: ['PENDING', 'IN_PROGRESS'] } },
          data: { status: status === 'CONFIRMED' ? 'DONE' : 'CANCELLED', completedAt: status === 'CONFIRMED' ? new Date() : null },
        });
      }

      if (status === 'CONFIRMED') {
        // The vendor said yes: their numbered work order is issued now, in this same transaction (money design v1, PR 4).
        await vendorWorkOrderService.issueInTx(tx, vendorBookingId, by?.actorId ?? null);
        await maybeActivateWedding(weddingId, tx);
      }

      return updated;
    });
  },

  // Milestone 6 follow-up (2026-07-26 verification found the gap): the only
  // way a VendorBooking previously came to exist was convertBookingToWedding's
  // per-item loop (Track B, Booking-sourced weddings) — a CRM-sourced Wedding
  // had no path to ever get its first VendorBooking, so it could never reach
  // ACTIVE. Mirrors that same per-item block (VendorBooking + confirm Task +
  // ActivityLog, one transaction) rather than inventing a new shape.
  async addVendorBooking(
    weddingId: string,
    // resolvesTaskId: the "Assign a vendor for …" task this booking answers — it closes when the booking is made.
    // weddingEventId null = a service not part of any function (PR A correction, 2 Dec 2026: Assign a vendor works for those too).
    // venueJob (22 Dec 2026): a venue books a Vivah OS vendor for its own event — what it is and the fixed amount the venue pays.
    input: { weddingEventId: string | null; vendorId: string; agreedPrice: number; resolvesTaskId?: string; venueJob?: { serviceCategory: string; description: string | null; vendorPrice: number } },
    actorId: string | null
  ) {
    const wedding = await findWeddingOrThrow(weddingId);
    let serviceName: string | null = null;
    if (input.resolvesTaskId) {
      const resolves = await taskRepository.findById(input.resolvesTaskId);
      serviceName = resolves ? unassignedServiceFromTask(resolves.title) : null;
      if (!resolves || resolves.weddingId !== weddingId || !serviceName) throw new NotFoundError('Task', input.resolvesTaskId);
    }

    if (input.weddingEventId) {
      const event = await weddingEventRepository.findById(input.weddingEventId);
      if (!event || event.weddingId !== weddingId) {
        throw new NotFoundError('WeddingEvent', input.weddingEventId);
      }
    }

    const vendor = await vendorRepository.findById(input.vendorId);
    if (!vendor) throw new NotFoundError('Vendor', input.vendorId);

    // The quoted line this answers keeps what it is — its words, category and day — on the new service (PR A).
    const service = serviceName
      ? await quotedLineFacts(wedding.sourceBookingId, serviceName)
      : input.venueJob
        ? { quotationItemId: null, description: input.venueJob.description, serviceCategory: input.venueJob.serviceCategory, serviceDate: null }
        : undefined;

    return prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      await auditAs(tx, actorId); // finance audit: who is acting (lib/finance/audit.ts)
      const vendorBooking = await createVendorBookingInTx(tx, weddingId, { ...input, service, fixedVendorPrice: input.venueJob?.vendorPrice }, vendor.name, actorId);
      if (input.resolvesTaskId) {
        await tx.task.updateMany({ where: { id: input.resolvesTaskId, status: { in: ['PENDING', 'IN_PROGRESS'] } }, data: { status: 'DONE', completedAt: new Date() } });
      }
      return vendorBooking;
    });
  },

  // ---------- functions ----------

  async addFunction(weddingId: string, input: FunctionFields, actorId: string | null) {
    const wedding = await findWeddingOrThrow(weddingId);
    assertPlanningOpen(wedding);
    const fields = normalizeFunction(input);
    const problem = functionProblem(fields);
    if (problem) throw new ValidationError(problem);
    return prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const created = await weddingEventRepository.create(
        {
          wedding: { connect: { id: weddingId } },
          type: fields.type,
          label: fields.label ?? null,
          date: fields.date,
          startTime: fields.startTime ?? null,
          venueName: fields.venueName ?? null,
          venueAddress: fields.venueAddress ?? null,
          city: fields.city || wedding.city,
          budget: fields.budget ?? null,
        },
        tx
      );
      await syncPrimaryDate(weddingId, tx);
      await activityLogRepository.create(
        {
          type: ActivityType.STATUS_CHANGED,
          summary: `Function added: ${functionName(created)} on ${created.date.toISOString().slice(0, 10)}`,
          wedding: { connect: { id: weddingId } },
          performedBy: actorId ? { connect: { id: actorId } } : undefined,
        },
        tx
      );
      return created;
    });
  },

  // Only the fields that are sent change. Moving the Wedding function moves the wedding's date with it.
  async updateFunction(weddingId: string, eventId: string, patch: Partial<FunctionFields>, actorId: string | null) {
    const wedding = await findWeddingOrThrow(weddingId);
    assertPlanningOpen(wedding);
    const event = await weddingEventRepository.findById(eventId);
    if (!event || event.weddingId !== weddingId) throw new NotFoundError('WeddingEvent', eventId);
    const fields = normalizeFunction(patch);
    const type = (fields.type ?? event.type) as FunctionType;
    const label = fields.label !== undefined ? fields.label : event.label;
    const problem = functionProblem({ type, label, startTime: fields.startTime, budget: fields.budget, city: fields.city });
    if (problem) throw new ValidationError(problem);
    return prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const updated = await weddingEventRepository.update(
        eventId,
        {
          ...(fields.type !== undefined ? { type: fields.type } : {}),
          ...(fields.type !== undefined || fields.label !== undefined ? { label: type === 'OTHER' ? label ?? null : null } : {}),
          ...(fields.date !== undefined ? { date: fields.date } : {}),
          ...(fields.startTime !== undefined ? { startTime: fields.startTime } : {}),
          ...(fields.venueName !== undefined ? { venueName: fields.venueName } : {}),
          ...(fields.venueAddress !== undefined ? { venueAddress: fields.venueAddress } : {}),
          ...(fields.city ? { city: fields.city } : {}),
          ...(fields.budget !== undefined ? { budget: fields.budget } : {}),
        },
        tx
      );
      await syncPrimaryDate(weddingId, tx);
      await activityLogRepository.create(
        {
          type: ActivityType.STATUS_CHANGED,
          summary: `Function updated: ${functionName(updated)}${updated.date.getTime() !== event.date.getTime() ? ` — date now ${updated.date.toISOString().slice(0, 10)}` : ''}`,
          wedding: { connect: { id: weddingId } },
          performedBy: actorId ? { connect: { id: actorId } } : undefined,
        },
        tx
      );
      return updated;
    });
  },

  // Deleting a function (see functionDeleteBlocker): a vendor still in play or guest replies block it. Since functions are optional
  // (PR A correction, 2 Dec 2026) the last one can go too, and quoted services still waiting for a vendor — like cancelled or declined
  // services — simply stay on the wedding, not part of a function. The event row is locked first so a vendor cannot be booked into it
  // while it is being removed. A venue's own wedding (Venue OS) keeps its earlier rules — at least one function, and quoted services
  // waiting for a vendor block the delete — through `keepOne`.
  async deleteFunction(weddingId: string, eventId: string, actorId: string | null, opts: { keepOne?: boolean } = {}) {
    const wedding = await findWeddingOrThrow(weddingId);
    assertPlanningOpen(wedding);
    return prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      await auditAs(tx, actorId); // finance audit: who is acting (lib/finance/audit.ts)
      await tx.$queryRaw`SELECT "id" FROM "wedding_events" WHERE "id" = ${eventId} FOR UPDATE`;
      const event = await tx.weddingEvent.findUnique({ where: { id: eventId } });
      if (!event || event.weddingId !== weddingId) throw new NotFoundError('WeddingEvent', eventId);
      const [functions, vendorBookings, servicesWithoutVendor, guestReplies] = await Promise.all([
        tx.weddingEvent.count({ where: { weddingId } }),
        tx.vendorBooking.count({ where: { weddingEventId: eventId, status: { notIn: ['DECLINED', 'CANCELLED'] } } }),
        tx.task.count({
          where: {
            weddingEventId: eventId,
            status: { in: ['PENDING', 'IN_PROGRESS'] },
            OR: [{ title: { startsWith: 'Assign a vendor for "' } }, { title: { startsWith: 'Assign replacement vendor for "' } }],
          },
        }),
        tx.guestFunctionResponse.count({ where: { weddingEventId: eventId, status: { not: 'PENDING' } } }),
      ]);
      const blocker = functionDeleteBlocker({
        isLastFunction: !!opts.keepOne && functions <= 1,
        vendorBookings,
        servicesWithoutVendor: opts.keepOne ? servicesWithoutVendor : 0,
        guestReplies,
      });
      if (blocker) throw new ValidationError(blocker);
      // Kept on the wedding: its cancelled / declined services (with their work-order history) and every task of the function.
      await tx.vendorBooking.updateMany({ where: { weddingEventId: eventId }, data: { weddingEventId: null } });
      await tx.task.updateMany({ where: { weddingEventId: eventId }, data: { weddingEventId: null } });
      await weddingEventRepository.delete(eventId, tx);
      await syncPrimaryDate(weddingId, tx);
      await activityLogRepository.create(
        {
          type: ActivityType.STATUS_CHANGED,
          summary: `Function deleted: ${functionName(event)}`,
          wedding: { connect: { id: weddingId } },
          performedBy: actorId ? { connect: { id: actorId } } : undefined,
        },
        tx
      );
      return event;
    });
  },

  // ---------- vendor changes ----------

  // `opts.needsNewVendor: false` — a venue's own job (22 Dec 2026): the venue decides itself whether to book someone else.
  async cancelVendorBooking(weddingId: string, vendorBookingId: string, reason: string, actorId: string | null, opts: { needsNewVendor?: boolean } = {}) {
    const { booking, vendor } = await loadBookingForChange(weddingId, vendorBookingId);
    if (!canTransitionVendorBooking(booking.status, 'CANCELLED')) throw new InvalidTransitionError(`Cannot cancel a vendor booking that is ${booking.status}`);
    return prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      await auditAs(tx, actorId, reason); // finance audit: who is acting (lib/finance/audit.ts)
      // A service Shaadi Shopping arranged itself is simply no longer needed: nothing goes back to "assign a vendor" (PR A correction).
      await cancelVendorBookingInTx(tx, weddingId, booking, vendor, reason.trim(), actorId, { needsNewVendor: (opts.needsNewVendor ?? true) && !!booking.vendorId });
      return { id: booking.id };
    });
  },

  // Cancel the old vendor and book the new one in a single step — the service never goes without an owner in between.
  async replaceVendorBooking(weddingId: string, vendorBookingId: string, input: { vendorId: string; agreedPrice: number; reason?: string }, actorId: string | null) {
    const { booking, vendor } = await loadBookingForChange(weddingId, vendorBookingId);
    if (!canTransitionVendorBooking(booking.status, 'CANCELLED')) throw new InvalidTransitionError(`Cannot replace a vendor booking that is ${booking.status}`);
    if (!Number.isInteger(input.agreedPrice) || input.agreedPrice <= 0) throw new ValidationError('The agreed price should be a whole number of rupees');
    if (input.vendorId === booking.vendorId) throw new ValidationError('That is the same vendor — pick someone else');
    const next = await vendorRepository.findById(input.vendorId);
    if (!next) throw new NotFoundError('Vendor', input.vendorId);
    return prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      await auditAs(tx, actorId, input.reason ?? null); // finance audit: who is acting (lib/finance/audit.ts)
      await cancelVendorBookingInTx(tx, weddingId, booking, vendor, (input.reason ?? '').trim(), actorId, { needsNewVendor: false, replacedBy: next.name });
      return createVendorBookingInTx(tx, weddingId, { weddingEventId: booking.weddingEventId, vendorId: input.vendorId, agreedPrice: input.agreedPrice, service: { quotationItemId: booking.quotationItemId, description: booking.description, serviceCategory: booking.serviceCategory, serviceDate: booking.serviceDate } }, next.name, actorId, `Vendor booking added: ${next.name} (${inr(input.agreedPrice)}), replacing ${vendor.name}, pending confirmation`);
    });
  },

  // The price can be corrected while the vendor is still pending or confirmed; once the work is done, declined or cancelled it is a record.
  async updateVendorBookingPrice(weddingId: string, vendorBookingId: string, agreedPrice: number, actorId: string | null) {
    const { booking, vendor } = await loadBookingForChange(weddingId, vendorBookingId);
    if (booking.status !== 'PENDING_VENDOR_CONFIRMATION' && booking.status !== 'CONFIRMED') throw new InvalidTransitionError(`The price of a ${booking.status.toLowerCase().replace(/_/g, ' ')} booking can no longer be changed`);
    if (!Number.isInteger(agreedPrice) || agreedPrice <= 0) throw new ValidationError('The agreed price should be a whole number of rupees');
    if (agreedPrice === booking.agreedPrice) return booking;
    const wo = await prisma.vendorWorkOrder.findUnique({ where: { vendorBookingId }, select: { number: true, status: true } });
    if (wo?.status === 'ISSUED') throw new ConflictError(`Work order ${wo.number} is issued — its amount is locked; changes are made as adjustments`);
    return prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      await auditAs(tx, actorId); // finance audit: who is acting (lib/finance/audit.ts)
      const updated = await vendorBookingRepository.update(vendorBookingId, { agreedPrice }, tx);
      await activityLogRepository.create(
        {
          type: ActivityType.STATUS_CHANGED,
          summary: `Agreed price for ${vendor.name} changed: ${inr(booking.agreedPrice)} → ${inr(agreedPrice)}`,
          wedding: { connect: { id: weddingId } },
          vendorBooking: { connect: { id: vendorBookingId } },
          performedBy: actorId ? { connect: { id: actorId } } : undefined,
        },
        tx
      );
      return updated;
    });
  },

  // What a service is (PR A, 26 Nov 2026): move it to another function of this wedding, or change its day, category or words. Not the
  // price (Edit price / adjustments). Once its work order is issued, the function and day are what the vendor was sent: they stay —
  // unless staff ask to re-issue it (reissueWorkOrder, 2 Dec 2026): see reissueWithDetails below.
  async updateVendorBookingDetails(
    weddingId: string,
    vendorBookingId: string,
    input: { weddingEventId: string | null; serviceDate: string | null; serviceCategory: string | null; description: string | null; reissueWorkOrder?: boolean }, // null function = not part of any
    actorId: string | null
  ) {
    const { booking, vendor } = await loadBookingForChange(weddingId, vendorBookingId);
    if (booking.status === 'CANCELLED' || booking.status === 'COMPLETED') {
      throw new InvalidTransitionError(`A ${booking.status.toLowerCase()} service can no longer be changed`);
    }
    const target = input.weddingEventId ? await weddingEventRepository.findById(input.weddingEventId) : null;
    if (input.weddingEventId && (!target || target.weddingId !== weddingId)) throw new ValidationError("Pick one of this wedding's functions");
    const serviceDate = input.serviceDate ? resolveSourceDate(input.serviceDate) : null;
    if (input.serviceDate && !serviceDate) throw new ValidationError('That date does not look right — please check it');
    const day = (d: Date | null) => (d ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(d) : null);
    const moved = (target?.id ?? null) !== booking.weddingEventId;
    const redated = day(serviceDate) !== day(booking.serviceDate);
    if (moved || redated) {
      const wo = await prisma.vendorWorkOrder.findUnique({ where: { vendorBookingId }, select: { number: true, status: true } });
      if (wo?.status === 'ISSUED') {
        if (!input.reissueWorkOrder) {
          throw new ConflictError(`Work order ${wo.number} is issued — its function and date are what the vendor was sent. Tick "re-issue the work order" to cancel it and send a new one.`);
        }
        return reissueWithDetails(weddingId, booking, vendor.name, { target, serviceDate, serviceCategory: input.serviceCategory, description: input.description }, actorId);
      }
    }
    const changes: string[] = [];
    if (moved) changes.push(target ? `moved to ${target.label?.trim() || target.type.charAt(0) + target.type.slice(1).toLowerCase().replace(/_/g, ' ')}` : 'taken out of its function');
    if (redated) changes.push(`date ${day(booking.serviceDate) ?? 'none'} → ${day(serviceDate) ?? 'none'}`);
    if ((input.serviceCategory ?? null) !== (booking.serviceCategory ?? null)) changes.push(`category “${input.serviceCategory ?? ''}”`);
    if ((input.description ?? null) !== (booking.description ?? null)) changes.push(`description “${input.description ?? ''}”`);
    if (changes.length === 0) return booking;
    return prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const updated = await vendorBookingRepository.update(
        vendorBookingId,
        { weddingEvent: target ? { connect: { id: target.id } } : { disconnect: true }, serviceDate, serviceCategory: input.serviceCategory, description: input.description },
        tx
      );
      // A move takes the service's open tasks (confirm the vendor …) with it, so they show under the right function.
      if (moved) await tx.task.updateMany({ where: { vendorBookingId, status: { in: ['PENDING', 'IN_PROGRESS'] } }, data: { weddingEventId: target?.id ?? null } });
      await activityLogRepository.create(
        {
          type: ActivityType.STATUS_CHANGED,
          summary: `${vendor.name}: ${changes.join(', ')}`,
          wedding: { connect: { id: weddingId } },
          vendorBooking: { connect: { id: vendorBookingId } },
          performedBy: actorId ? { connect: { id: actorId } } : undefined,
        },
        tx
      );
      return updated;
    });
  },

  // Admin-only vendor lookup for the "Add Vendor Booking" picker. Deliberately
  // not vendorRepository.findMany/vendorService.search — same reasoning
  // getWorkspace's own vendor lookup already documents: those force a
  // packages/faqs include this picker doesn't need and don't expose category
  // as a plain string. /api/vendors can't be reused either — it's still
  // Mongo-backed (module cutover hasn't reached Vendors yet) and
  // VendorBooking.vendorId is a Postgres Vendor.id FK, not a Mongo _id.
  async searchVendors(q: string) {
    if (q.trim().length < 2) return [];
    const vendors = await prisma.vendor.findMany({
      // An archived vendor (7 Dec 2026) is not offered for new bookings.
      where: { name: { contains: q.trim(), mode: 'insensitive' }, status: { not: 'ARCHIVED' } },
      select: { id: true, name: true, city: true, category: { select: { name: true } } },
      orderBy: { name: 'asc' },
      take: 10,
    });
    return vendors.map((v) => ({ id: v.id, name: v.name, city: v.city, category: v.category.name }));
  },

  // No manual invoice on a wedding (PR #288, 6 Dec 2026): a wedding's invoices come from its agreement (advance / balance) or from an
  // approved change request (services/changeRequest.service.ts). The old "+ Create Invoice" (Sprint 7.1) is gone.

  async transitionStatus(weddingId: string, toStatus: WeddingStatus) {
    const wedding = await findWeddingOrThrow(weddingId);
    if (!canTransitionWedding(wedding.status, toStatus)) {
      throw new InvalidTransitionError(`Cannot move Wedding from ${wedding.status} to ${toStatus}`);
    }

    // Completing straight from PLANNING (a wedding no vendor ever confirmed) is allowed only once the wedding has happened —
    // its last function day has arrived. Nothing else is checked: vendors, open tasks and unpaid money never block it.
    // ACTIVE -> COMPLETED keeps its existing behaviour, untouched.
    if (toStatus === 'COMPLETED' && wedding.status === 'PLANNING') {
      const { data: functions } = await weddingEventRepository.findMany({ where: { weddingId }, orderBy: { date: 'asc' } });
      const stage = computeWeddingStage({ status: wedding.status, primaryDate: wedding.primaryDate, functionDates: functions.map((f) => f.date) });
      if (!stage.canComplete) {
        throw new InvalidTransitionError('This wedding cannot be completed yet — it can be completed once its last day has arrived.');
      }
    }

    return prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const updated = await weddingRepository.update(
        weddingId,
        { status: toStatus, completedAt: toStatus === 'COMPLETED' ? new Date() : undefined },
        tx
      );
      await activityLogRepository.create(
        {
          type: ActivityType.STATUS_CHANGED,
          summary: `Wedding status changed: ${wedding.status} → ${toStatus}`,
          wedding: { connect: { id: weddingId } },
        },
        tx
      );
      return updated;
    });
  },
};
