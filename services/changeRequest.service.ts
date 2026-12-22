import type { Prisma } from '@/generated/prisma/client';
import { ActivityType } from '@/generated/prisma/enums';
import { prisma } from '@/lib/prisma';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { auditAs } from '@/lib/finance/audit';
import { PLATFORM_BUSINESS_ID } from '@/lib/ownership/owned';
import {
  checkAsk,
  checkQuickAdd,
  checkNotBilledTwice,
  checkRecord,
  outcomeOf,
  PARTY_LABELS,
  priceLines,
  requiredParties,
  type Decision,
  type PricedLine,
} from '@/lib/changeRequest/rules';
import { generateChangeRequestNumber, generateInvoiceNumber } from '@/services/documentNumber.service';
import { findAgreementForWedding } from '@/services/invoiceWorkflow.service';

// Extras and changes after booking (PR #288, 6 Dec 2026) — rules in lib/changeRequest/rules.ts, enforced again by the database
// (migration 20261214100000_invoice_lifecycle). The accepted agreement, its advance / balance invoices and their payments are never
// touched: an approved change becomes its own ADDITIONAL invoice, made in the same transaction as the last approval, issued (and so
// final) from that moment.

type Tx = Prisma.TransactionClient;
const inr = (n: number) => `₹${n.toLocaleString('en-IN')}`;

export interface ChangeRequestView {
  id: string;
  number: string;
  type: string;
  title: string;
  description: string | null;
  agreementLine: string | null;
  functionLabel: string | null;
  requestedByClient: boolean;
  status: 'REQUESTED' | 'AWAITING_APPROVALS' | 'INVOICED' | 'REJECTED' | 'WITHDRAWN';
  lines: PricedLine[];
  subtotal: number | null;
  gstAmount: number | null;
  total: number | null;
  affectsVenue: boolean | null;
  // recordedByRole: COUPLE = the couple themselves in My Wedding; otherwise the staff role of whoever recorded it (with recordedByName)
  parties: { party: keyof typeof PARTY_LABELS; decision: 'APPROVED' | 'REJECTED' | null; channel: string | null; givenBy: string | null; note: string | null; at: string | null; recordedByRole: string | null; recordedByName: string | null }[];
  waitingFor: (keyof typeof PARTY_LABELS)[];
  invoice: { id: string; number: string; total: number; cancelledBy: string | null } | null; // cancelledBy: its CXL- (it then bills nothing)
  closedReason: string | null;
  createdAt: string;
}

const include = {
  approvals: { orderBy: { createdAt: 'asc' as const } },
  invoice: { select: { id: true, invoiceNumber: true, total: true, voidedAt: true, cancellation: { select: { number: true } } } },
  weddingEvent: { select: { label: true, type: true } },
} satisfies Prisma.ChangeRequestInclude;
type Row = Prisma.ChangeRequestGetPayload<{ include: typeof include }>;

function view(r: Row): ChangeRequestView {
  const decisions: Decision[] = r.approvals.map((a) => ({ party: a.party, decision: a.decision }));
  const outcome = r.status === 'AWAITING_APPROVALS' ? outcomeOf(r, decisions) : null;
  const parties = (['SHAADI_SHOPPING', 'VENUE', 'CLIENT'] as const)
    .filter((p) => (p === 'SHAADI_SHOPPING' ? r.needsShaadiShopping : p === 'VENUE' ? r.needsVenue : r.needsClient))
    .map((p) => {
      const a = r.approvals.find((x) => x.party === p);
      return { party: p, decision: a?.decision ?? null, channel: a?.channel ?? null, givenBy: a?.givenBy ?? null, note: a?.note ?? null, at: a?.createdAt.toISOString() ?? null, recordedByRole: a?.recordedByRole ?? null, recordedByName: a?.recordedByName ?? null };
    });
  return {
    id: r.id,
    number: r.number,
    type: r.type,
    title: r.title,
    description: r.description,
    agreementLine: r.agreementLine,
    functionLabel: r.weddingEvent ? r.weddingEvent.label || r.weddingEvent.type : null,
    requestedByClient: r.requestedByClient,
    status: r.status,
    lines: (r.lines as unknown as PricedLine[] | null) ?? [],
    subtotal: r.subtotal,
    gstAmount: r.gstAmount,
    total: r.total,
    affectsVenue: r.affectsVenue,
    parties: r.status === 'REQUESTED' ? [] : parties,
    waitingFor: outcome?.kind === 'WAITING' ? outcome.next : [],
    invoice: r.invoice ? { id: r.invoice.id, number: r.invoice.invoiceNumber, total: r.invoice.total, cancelledBy: r.invoice.cancellation?.number ?? (r.invoice.voidedAt ? 'cancelled' : null) } : null,
    closedReason: r.closedReason,
    createdAt: r.createdAt.toISOString(),
  };
}

// The services of the accepted agreement(s) on this quotation, as worded there (whole booking or per confirmation).
async function agreementLinesOf(tx: Tx, quotationId: string): Promise<string[]> {
  const agreements = await tx.commercialAgreement.findMany({ where: { quotationId }, select: { itemsSnapshot: true } });
  const names = agreements.flatMap((a) => ((a.itemsSnapshot as unknown as { name?: string; description?: string }[] | null) ?? []).map((i) => i.description || i.name || ''));
  return [...new Set(names.filter((n) => n.trim().length > 0))];
}

async function weddingAndAgreement(tx: Tx, weddingId: string) {
  const wedding = await tx.wedding.findUnique({ where: { id: weddingId } });
  if (!wedding) throw new NotFoundError('Wedding', weddingId);
  const found = await findAgreementForWedding(tx, wedding);
  const agreement = found ? await tx.commercialAgreement.findFirst({ where: { quotationId: found.quotation.id }, orderBy: { acceptedAt: 'asc' } }) : null;
  if (!found || !agreement) throw new ConflictError('This wedding has no accepted agreement yet — extras are billed on top of one');
  return { wedding, quotation: found.quotation, agreement };
}

async function load(tx: Tx, weddingId: string, id: string, lock = false) {
  if (lock) await tx.$queryRaw`SELECT "id" FROM "change_requests" WHERE "id" = ${id} FOR UPDATE`;
  const r = await tx.changeRequest.findUnique({ where: { id }, include });
  if (!r || r.weddingId !== weddingId) throw new NotFoundError('Change request', id);
  return r;
}

async function log(tx: Tx, weddingId: string, summary: string, actorId: string | null, type: ActivityType = ActivityType.STATUS_CHANGED) {
  await tx.activityLog.create({ data: { type, summary, weddingId, performedById: actorId } });
}

// The client's approval, shown in My Wedding, once everyone who confirms before them has (the client approves last).
async function askClientIfDue(tx: Tx, r: Row, actorId: string | null) {
  const o = outcomeOf(r, r.approvals.map((a) => ({ party: a.party, decision: a.decision })));
  if (o.kind !== 'WAITING' || !o.next.includes('CLIENT')) return;
  const open = await tx.approvalRequest.count({ where: { subjectType: 'CHANGE_REQUEST', subjectId: r.id, status: { in: ['PENDING_CLIENT'] } } });
  if (open > 0) return;
  await tx.approvalRequest.create({
    data: {
      subjectType: 'CHANGE_REQUEST',
      subjectId: r.id,
      title: `${r.number}: ${r.title}`,
      description: ((r.lines as unknown as PricedLine[] | null) ?? []).map((l) => `${l.description} — ${l.quantity} × ${inr(l.rate)}${l.gstPercent ? ` + ${l.gstPercent}% GST` : ''}`).join('\n'),
      amount: r.total,
      weddingId: r.weddingId,
      weddingEventId: r.weddingEventId,
      requestedById: actorId,
      status: 'PENDING_CLIENT',
    },
  });
}

// Every approval in → the additional invoice, issued now, in this same transaction (the database checks the approvals again).
async function invoiceIfReady(tx: Tx, r: Row, actorId: string | null) {
  const o = outcomeOf(r, r.approvals.map((a) => ({ party: a.party, decision: a.decision })));
  if (o.kind === 'REJECTED') {
    await tx.changeRequest.update({ where: { id: r.id }, data: { status: 'REJECTED', closedReason: `${PARTY_LABELS[o.party]} did not approve` } });
    await tx.approvalRequest.updateMany({ where: { subjectType: 'CHANGE_REQUEST', subjectId: r.id, status: 'PENDING_CLIENT' }, data: { status: 'CANCELLED' } });
    await log(tx, r.weddingId, `${r.number} "${r.title}" closed: ${PARTY_LABELS[o.party]} did not approve. Nothing is billed.`, actorId);
    return null;
  }
  if (o.kind !== 'READY') return null;
  const { agreement } = await weddingAndAgreement(tx, r.weddingId);
  const wedding = await tx.wedding.findUniqueOrThrow({ where: { id: r.weddingId }, select: { customerId: true, primaryDate: true, weddingType: true, businessId: true, business: { select: { gstin: true } } } });
  // A venue's own event (22 Dec 2026): an extra with GST is the venue's tax invoice, so it carries the venue's GST number.
  const sellerGstin = (r.gstAmount ?? 0) > 0 && wedding.businessId !== PLATFORM_BUSINESS_ID ? (wedding.business?.gstin ?? null) : null;
  const lines = (r.lines as unknown as PricedLine[]) ?? [];
  const invoice = await tx.invoice.create({
    data: {
      invoiceNumber: await generateInvoiceNumber(tx),
      kind: 'ADDITIONAL',
      status: 'SENT', // issued at creation: final from this moment
      clientName: agreement.customerName,
      clientPhone: agreement.customerPhone,
      eventDate: wedding.primaryDate.toISOString().slice(0, 10),
      eventType: wedding.weddingType ?? undefined,
      subtotal: r.subtotal ?? 0,
      discount: 0,
      gstEnabled: (r.gstAmount ?? 0) > 0,
      gstAmount: r.gstAmount ?? 0,
      ...(sellerGstin ? { sellerGstin } : {}),
      total: r.total ?? 0,
      notes: `${r.number}: ${r.title} — an approved change on top of the agreement on quotation ${(await tx.quotation.findUniqueOrThrow({ where: { id: r.quotationId }, select: { quotationNumber: true } })).quotationNumber}`,
      customerId: wedding.customerId ?? undefined,
      wedding: { connect: { id: r.weddingId } },
      changeRequest: { connect: { id: r.id } },
      items: { create: lines.map((l) => ({ description: l.gstPercent ? `${l.description} (GST ${l.gstPercent}%)` : l.description, amount: l.rate, quantity: l.quantity })) },
    },
  });
  await tx.changeRequest.update({ where: { id: r.id }, data: { status: 'INVOICED' } });
  await log(tx, r.weddingId, `${r.number} "${r.title}" approved by ${r.approvals.map((a) => PARTY_LABELS[a.party]).join(', ')} — additional invoice ${invoice.invoiceNumber} for ${inr(invoice.total)}`, actorId);
  return invoice;
}

export const changeRequestService = {
  async listForWedding(weddingId: string): Promise<{ requests: ChangeRequestView[]; agreementLines: string[]; hasAgreement: boolean; managedByShaadiShopping: boolean }> {
    const rows = await prisma.changeRequest.findMany({ where: { weddingId }, include, orderBy: { createdAt: 'desc' } });
    const ctx = await prisma.$transaction(async (tx) => weddingAndAgreement(tx, weddingId).then((x) => ({ ok: true as const, ...x })).catch(() => ({ ok: false as const })));
    const agreementLines = ctx.ok ? await prisma.$transaction((tx) => agreementLinesOf(tx, ctx.quotation.id)) : [];
    const wedding = await prisma.wedding.findUnique({ where: { id: weddingId }, select: { businessId: true } });
    return { requests: rows.map(view), agreementLines, hasAgreement: ctx.ok, managedByShaadiShopping: wedding?.businessId === PLATFORM_BUSINESS_ID };
  },

  // The couple's own requests, as they see them (no internal notes).
  async listForCouple(weddingId: string) {
    const rows = await prisma.changeRequest.findMany({ where: { weddingId }, include, orderBy: { createdAt: 'desc' } });
    return rows.map((r) => {
      const v = view(r);
      // a cancelled invoice is not the couple's to pay: its number is not shown, only that nothing is billed for it now
      const invoiceCancelled = Boolean(v.invoice?.cancelledBy);
      return { id: v.id, number: v.number, title: v.title, description: v.description, status: v.status, total: v.total, invoiceNumber: invoiceCancelled ? null : v.invoice?.number ?? null, invoiceCancelled, waitingForYou: v.waitingFor.includes('CLIENT'), closedReason: v.closedReason, createdAt: v.createdAt };
    });
  },

  // "Add to the bill" in one step (19 Dec 2026): the items, and how the customer (and the venue, when it touches the venue) agreed.
  // Runs the usual steps in order, each with its own checks and record; with the customer's agreement recorded, the additional
  // invoice is made at the end. Without it, the customer is asked in My Event. Checked up front, so a typo never leaves half a request.
  async addToBill(weddingId: string, raw: Record<string, unknown>, actorId: string | null, by: { role: string; name: string | null }) {
    const q = checkQuickAdd(raw);
    if (!q.ok) throw new ValidationError(q.error);
    const asked = await this.create(weddingId, { type: 'EXTRA_SERVICE', title: q.value.title, description: q.value.description, weddingEventId: q.value.weddingEventId }, actorId, { byClient: false });
    let r = await this.price(weddingId, asked.id, { lines: q.value.lines, affectsVenue: q.value.affectsVenue }, actorId);
    if (r.parties.some((p) => p.party === 'SHAADI_SHOPPING')) r = await this.record(weddingId, r.id, { party: 'SHAADI_SHOPPING', decision: 'APPROVED', channel: null, givenBy: null, note: null }, actorId, by);
    if (q.value.venue) r = await this.record(weddingId, r.id, { party: 'VENUE', decision: 'APPROVED', channel: q.value.venue.channel, givenBy: q.value.venue.givenBy, note: null }, actorId, by);
    if (q.value.client) r = await this.record(weddingId, r.id, { party: 'CLIENT', decision: 'APPROVED', channel: q.value.client.channel, givenBy: q.value.client.givenBy, note: null }, actorId, by);
    return r;
  },

  // Staff (or the couple, byClient) ask for an extra or a change. Not priced yet.
  async create(weddingId: string, raw: Record<string, unknown>, actorId: string | null, opts: { byClient: boolean }) {
    return prisma.$transaction(async (tx) => {
      await auditAs(tx, actorId, 'extra or change requested');
      const { quotation } = await weddingAndAgreement(tx, weddingId);
      const c = checkAsk(raw, await agreementLinesOf(tx, quotation.id), opts);
      if (!c.ok) throw new ValidationError(c.error);
      if (c.value.weddingEventId && !(await tx.weddingEvent.findFirst({ where: { id: c.value.weddingEventId, weddingId }, select: { id: true } }))) {
        throw new ValidationError('That function is not on this wedding');
      }
      const r = await tx.changeRequest.create({
        data: {
          number: await generateChangeRequestNumber(tx),
          wedding: { connect: { id: weddingId } },
          quotation: { connect: { id: quotation.id } },
          weddingEvent: c.value.weddingEventId ? { connect: { id: c.value.weddingEventId } } : undefined,
          type: c.value.type,
          title: c.value.title,
          description: c.value.description,
          agreementLine: c.value.agreementLine,
          requestedByClient: opts.byClient,
          requestedById: actorId,
        },
        include,
      });
      await log(tx, weddingId, `${r.number}: ${opts.byClient ? 'the couple asked for' : 'requested'} "${r.title}"`, actorId);
      return view(r);
    });
  },

  // Staff price it and say whether it touches the venue. From here its terms are frozen and the parties are asked.
  async price(weddingId: string, id: string, raw: { lines: unknown; affectsVenue: unknown; type?: unknown; agreementLine?: unknown }, actorId: string | null) {
    return prisma.$transaction(async (tx) => {
      await auditAs(tx, actorId, 'extra or change priced');
      const r = await load(tx, weddingId, id, true);
      if (r.status !== 'REQUESTED') throw new ConflictError(`${r.number} is already with the parties — withdraw it and raise a new one to change it`);
      if (typeof raw.affectsVenue !== 'boolean') throw new ValidationError('Say whether this touches the venue (its spaces, rooms, food, facilities or commitments)');
      const p = priceLines(raw.lines);
      if (!p.ok) throw new ValidationError(p.error);
      const agreementLines = await agreementLinesOf(tx, r.quotationId);
      // A couple's request comes in as "Other": staff may set what it really is when they price it.
      let type = r.type;
      let agreementLine = r.agreementLine;
      if (raw.type !== undefined && raw.type !== r.type) {
        const c = checkAsk({ type: raw.type, title: r.title, agreementLine: raw.agreementLine }, agreementLines, { byClient: false });
        if (!c.ok) throw new ValidationError(c.error);
        type = c.value.type;
        agreementLine = c.value.agreementLine;
      }
      // A request whose additional invoice was cancelled bills nothing, so its lines may be raised again.
      const others = await tx.changeRequest.findMany({ where: { weddingId, id: { not: id } }, select: { number: true, status: true, lines: true, invoice: { select: { voidedAt: true, cancellation: { select: { id: true } } } } } });
      const twice = checkNotBilledTwice({
        type,
        lines: p.value.lines,
        agreementLines,
        otherRequests: others.map((o) => ({ number: o.number, status: o.invoice && (o.invoice.cancellation || o.invoice.voidedAt) ? 'CANCELLED' : o.status, lines: o.lines as unknown as { description: string }[] | null })),
      });
      if (twice) throw new ConflictError(twice);
      const wedding = await tx.wedding.findUniqueOrThrow({ where: { id: weddingId }, select: { businessId: true } });
      const parties = requiredParties({ managedByShaadiShopping: wedding.businessId === PLATFORM_BUSINESS_ID, affectsVenue: raw.affectsVenue });
      const updated = await tx.changeRequest.update({
        where: { id },
        data: {
          type,
          agreementLine,
          lines: p.value.lines as unknown as Prisma.InputJsonValue,
          subtotal: p.value.subtotal,
          gstAmount: p.value.gstAmount,
          total: p.value.total,
          affectsVenue: raw.affectsVenue,
          ...parties,
          pricedById: actorId,
          pricedAt: new Date(),
          status: 'AWAITING_APPROVALS',
        },
        include,
      });
      await askClientIfDue(tx, updated, actorId);
      await log(tx, weddingId, `${r.number} "${r.title}" priced at ${inr(p.value.total)} — needs ${[parties.needsShaadiShopping && 'Shaadi Shopping', parties.needsVenue && 'the venue', 'the client'].filter(Boolean).join(', ')}`, actorId);
      return view(updated);
    });
  },

  async withdraw(weddingId: string, id: string, reason: unknown, actorId: string | null) {
    const why = typeof reason === 'string' ? reason.trim() : '';
    if (why.length < 3) throw new ValidationError('Say why it is withdrawn');
    return prisma.$transaction(async (tx) => {
      await auditAs(tx, actorId, `change request withdrawn: ${why}`);
      const r = await load(tx, weddingId, id, true);
      if (r.status !== 'REQUESTED' && r.status !== 'AWAITING_APPROVALS') throw new ConflictError(`${r.number} is closed`);
      const updated = await tx.changeRequest.update({ where: { id }, data: { status: 'WITHDRAWN', closedReason: why }, include });
      await tx.approvalRequest.updateMany({ where: { subjectType: 'CHANGE_REQUEST', subjectId: id, status: 'PENDING_CLIENT' }, data: { status: 'CANCELLED' } });
      await log(tx, weddingId, `${r.number} "${r.title}" withdrawn: ${why}. Nothing is billed.`, actorId);
      return view(updated);
    });
  },

  // Staff record a decision: Shaadi Shopping's own (in the app), or the venue's / the client's given outside the app (how and who).
  // `by` is who pressed the button: their staff role (lib/changeRequest/rules.ts staffRole) and name, kept with the decision.
  async record(weddingId: string, id: string, raw: { party: unknown; decision: unknown; channel: unknown; givenBy: unknown; note: unknown }, actorId: string | null, by: { role: string; name: string | null }) {
    return prisma.$transaction(async (tx) => {
      await auditAs(tx, actorId, 'change request decision');
      const r = await load(tx, weddingId, id, true);
      if (r.status !== 'AWAITING_APPROVALS') throw new ConflictError(r.status === 'REQUESTED' ? `Price ${r.number} first` : `${r.number} is closed`);
      const c = checkRecord(raw, { required: r, decisions: r.approvals.map((a) => ({ party: a.party, decision: a.decision })) });
      if (!c.ok) throw new ValidationError(c.error);
      if (!by.role.trim() || by.role === 'COUPLE') throw new ValidationError('Staff record decisions under their own staff role');
      await tx.changeRequestApproval.create({ data: { changeRequest: { connect: { id } }, ...c.value, recordedById: actorId, recordedByRole: by.role, recordedByName: by.name?.trim() || null } });
      if (c.value.party === 'CLIENT') {
        // recorded for the client: their My Wedding request is answered too
        await tx.approvalRequest.updateMany({
          where: { subjectType: 'CHANGE_REQUEST', subjectId: id, status: 'PENDING_CLIENT' },
          data: c.value.decision === 'APPROVED' ? { status: 'APPROVED', approvedAt: new Date(), notes: `Recorded by staff (${c.value.channel.toLowerCase()}, ${c.value.givenBy})` } : { status: 'REJECTED', notes: c.value.note },
        });
      }
      await log(tx, weddingId, `${r.number}: ${PARTY_LABELS[c.value.party]} ${c.value.decision === 'APPROVED' ? 'approved' : 'rejected'}${c.value.givenBy ? ` (${c.value.givenBy}, ${c.value.channel.toLowerCase().replace('_', ' ')})` : ''} — recorded by ${by.name?.trim() || 'staff'} (${by.role})${c.value.note ? ` — ${c.value.note}` : ''}`, actorId);
      const fresh = await load(tx, weddingId, id);
      const invoice = await invoiceIfReady(tx, fresh, actorId);
      if (!invoice) await askClientIfDue(tx, fresh, actorId);
      return view(await load(tx, weddingId, id));
    });
  },

  // The couple decided in My Wedding (services/approval.service.ts decideForClient, same transaction). "Changes requested" = not approved:
  // the request closes and nothing is billed; staff raise a new one with the change.
  async clientDecidedInTx(tx: Tx, changeRequestId: string, decision: 'APPROVED' | 'CHANGES_REQUESTED', comment: string | null, userId: string) {
    await tx.$queryRaw`SELECT "id" FROM "change_requests" WHERE "id" = ${changeRequestId} FOR UPDATE`;
    const r = await tx.changeRequest.findUnique({ where: { id: changeRequestId }, include });
    if (!r) throw new NotFoundError('Change request', changeRequestId);
    if (r.status !== 'AWAITING_APPROVALS') throw new ConflictError('This change is no longer waiting for you');
    await auditAs(tx, userId, 'change request decision by the couple in My Wedding');
    const me = await tx.user.findUnique({ where: { id: userId }, select: { name: true } });
    await tx.changeRequestApproval.create({
      data: {
        changeRequest: { connect: { id: changeRequestId } },
        party: 'CLIENT',
        decision: decision === 'APPROVED' ? 'APPROVED' : 'REJECTED',
        channel: 'IN_APP',
        recordedById: userId,
        recordedByRole: 'COUPLE',
        recordedByName: me?.name?.trim() || null,
        note: comment,
      },
    });
    await log(tx, r.weddingId, `${r.number}: the couple ${decision === 'APPROVED' ? 'approved' : 'did not approve'} in My Wedding${comment ? ` — ${comment}` : ''}`, userId);
    const fresh = await tx.changeRequest.findUniqueOrThrow({ where: { id: changeRequestId }, include });
    return invoiceIfReady(tx, fresh, userId);
  },
};
