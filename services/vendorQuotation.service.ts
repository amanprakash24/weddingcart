// The vendor quotation (PR B, 2 Dec 2026) — lib/vendorQuote/rules.ts has the rules; this file reads and writes them.
//
// Staff prepare it from the couple's current quotation (the vendor's lines only, never the couple's price), type our rate per line
// or leave it to the vendor, add a note and a vendor advance, and send it: a private link (only its hash is stored). Sending again
// makes a new link and keeps the earlier one working (6 Dec 2026): every link ever sent opens the same, current vendor quotation, and
// the database refuses to replace or clear a sent link without keeping it (migration 20261214100300). The vendor answers each line on the link; staff approve or counter a rate the
// vendor gave. The enquiry's overall answer (QUOTED / NOT_AVAILABLE) follows its lines, so the availability view and alerts stay right.
import { prisma } from '@/lib/prisma';
import type { Prisma } from '@/generated/prisma/client';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { subjectCreateData, subjectWhere } from '@/lib/crm/subject';
import { auditAs } from '@/lib/finance/audit';
import { activityLogRepository } from '@/repositories/activityLog.repository';
import { hashCustomerToken, isPreviewBot, isWellFormedToken, newCustomerToken } from '@/lib/quotation/proposal';
import type { SourceType } from '@/services/leadInbox.service';
import {
  advanceOf,
  enquiryAnswer,
  lineAmount,
  latestRate,
  linesFromServices,
  servicePricing,
  LINE_STATUS_LABEL,
  noteOf,
  planLines,
  rateOf,
  staffApprove,
  staffCounter,
  staffSetRate,
  suggestedAdvance,
  toVendorQuoteView,
  totals,
  vendorAnswer,
  parseVendorAnswers,
  type LineChange,
  type LineDifference,
  type LineStatus,
  type VendorQuoteView,
} from '@/lib/vendorQuote/rules';

export const VENDOR_LINK_CHANNEL = 'VENDOR_LINK';

export function vendorQuoteUrl(baseUrl: string, token: string): string {
  return `${baseUrl.replace(/\/+$/, '')}/vendor-quote/${token}`;
}

const inr = (n: number) => `₹${n.toLocaleString('en-IN')}`;

function parseSourceKey(key: string): { sourceType: SourceType; sourceId: string } {
  const i = key.indexOf(':');
  return { sourceType: key.slice(0, i) as SourceType, sourceId: key.slice(i + 1) };
}

export const weddingSourceKey = (weddingId: string) => `WEDDING:${weddingId}`;

// On the customer record's timeline (lead / enquiry / consultation) and, once there is one, the wedding's.
async function log(tx: Prisma.TransactionClient, e: { sourceKey: string; weddingId: string | null }, type: 'VENDOR_ENQUIRY_SENT' | 'VENDOR_ENQUIRY_ANSWERED', summary: string, detail: string | null, actorId: string | null) {
  const subject = e.sourceKey.startsWith('WEDDING:') ? {} : (({ sourceType, sourceId }) => subjectCreateData(sourceType, sourceId))(parseSourceKey(e.sourceKey));
  await activityLogRepository.create(
    { type, summary, detail, performedBy: actorId ? { connect: { id: actorId } } : undefined, ...subject, ...(e.weddingId ? { wedding: { connect: { id: e.weddingId } } } : {}) },
    tx
  );
}

// The fields a LineChange writes.
function lineData(change: LineChange, actorId: string | null): Prisma.VendorQuoteLineUpdateInput {
  const now = new Date();
  return {
    ...(change.status !== undefined ? { status: change.status } : {}),
    ...(change.ourRate !== undefined ? { ourRate: change.ourRate } : {}),
    ...(change.vendorRate !== undefined ? { vendorRate: change.vendorRate } : {}),
    ...(change.agreedRate !== undefined ? { agreedRate: change.agreedRate } : {}),
    ...(change.vendorNote !== undefined ? { vendorNote: change.vendorNote } : {}),
    ...(change.answered ? { answeredAt: now } : {}),
    ...(change.agreed ? { agreedAt: now, agreedById: change.agreed === 'staff' ? actorId : null } : {}),
  };
}

// Keep the enquiry's overall answer in step with its lines (after the vendor or staff changed one).
async function syncEnquiryAnswer(tx: Prisma.TransactionClient, enquiryId: string, channel: string | null, actorId: string | null) {
  const lines = await tx.vendorQuoteLine.findMany({ where: { enquiryId } });
  const a = enquiryAnswer(lines);
  if (!a.status) return;
  await tx.vendorEnquiry.update({
    where: { id: enquiryId },
    data: { status: a.status, quotedAmount: a.quotedAmount, ...(channel ? { responseChannel: channel, respondedAt: new Date(), respondedById: actorId } : {}) },
  });
}

export interface StaffQuoteLine {
  id: string;
  position: number;
  functionLabel: string | null;
  eventDate: string | null;
  category: string | null;
  description: string;
  quantity: number;
  couplePrice: number | null; // reference for staff only: the couple's unit price on their quotation line — never sent to the vendor
  ourRate: number | null;
  vendorRate: number | null;
  agreedRate: number | null;
  amount: number | null; // at the latest rate on the table
  status: LineStatus;
  statusLabel: string;
  vendorNote: string | null;
}

export interface StaffQuoteView {
  enquiryId: string;
  vendorName: string;
  enquiryStatus: string;
  lines: StaffQuoteLine[];
  note: string | null;
  advance: number | null;
  suggestedAdvance: number;
  totals: { agreed: number; onTable: number; open: number };
  sentAt: string | null;
  viewedAt: string | null;
  // the couple's quotation (or, on a wedding, the vendor's services) changed since these lines were prepared, or there are none yet
  quotationChanged: boolean;
  differences: LineDifference[]; // what changed on the couple's quotation, line by line (empty on a wedding)
  quotationNumber: string | null; // the couple's quotation these lines should follow, and whether it is still being written
  quotationIsDraft: boolean;
  canPrepare: boolean;
  onWedding: boolean; // prepared from the wedding's services rather than the customer's quotation (PR B part 2)
}

async function loadEnquiry(enquiryId: string) {
  const e = await prisma.vendorEnquiry.findFirst({
    where: { id: enquiryId },
    include: {
      vendor: { select: { name: true } },
      quoteLines: { orderBy: { position: 'asc' }, include: { quotationItem: { select: { unitPrice: true, quotationId: true } }, vendorBooking: { select: { agreedPrice: true } } } },
    },
  });
  if (!e) throw new NotFoundError('Vendor enquiry', enquiryId);
  return e;
}

// The couple's quotation a vendor quotation follows: the accepted one, else the newest open one — looked up every time, never a stored
// pointer, so a revision can never be missed. null once it is on a wedding (that follows the services) or when none is open.
async function currentQuotation(db: Prisma.TransactionClient | typeof prisma, e: { sourceKey: string; weddingId: string | null }) {
  if (e.weddingId || e.sourceKey.startsWith('WEDDING:')) return null;
  const { sourceType, sourceId } = parseSourceKey(e.sourceKey);
  const where = subjectWhere(sourceType, sourceId);
  return (
    (await db.quotation.findFirst({ where: { ...where, status: 'ACCEPTED' }, include: { items: true } })) ??
    (await db.quotation.findFirst({ where: { ...where, status: { in: ['DRAFT', 'READY_TO_SHARE', 'SENT'] } }, orderBy: { createdAt: 'desc' }, include: { items: true } }))
  );
}

export const vendorQuotationService = {
  async staffView(enquiryId: string): Promise<StaffQuoteView> {
    const e = await loadEnquiry(enquiryId);
    const t = totals(e.quoteLines);
    const quote = await currentQuotation(prisma, e);
    const plan = quote ? planLines(e.vendorId, quote.items, e.quoteLines) : null;
    // the couple's price now, for a line that is still on their current quotation
    const nowPrice = new Map((plan?.keep ?? []).map((k) => [k.id, quote!.items.find((i) => i.id === k.quotationItemId)?.unitPrice ?? null]));
    // on a wedding: the vendor's services that can still be priced, against what the lines price
    const eligible = e.weddingId ? (await servicesToQuote(prisma, e.weddingId, e.vendorId)).map((x) => x.id).sort().join() : null;
    const priced = e.quoteLines.map((l) => l.vendorBookingId ?? '').sort().join();
    return {
      enquiryId: e.id,
      vendorName: e.vendor.name,
      enquiryStatus: e.status,
      lines: e.quoteLines.map((l) => ({
        id: l.id,
        position: l.position,
        functionLabel: l.functionLabel,
        eventDate: l.eventDate ? l.eventDate.toISOString().slice(0, 10) : null,
        category: l.category,
        description: l.description,
        quantity: l.quantity,
        // on a wedding: what the couple pays for the service after any discount (the figure the price check uses), per unit
        couplePrice: l.vendorBooking ? Math.round(l.vendorBooking.agreedPrice / l.quantity) : (nowPrice.get(l.id) ?? l.quotationItem?.unitPrice ?? null),
        ourRate: l.ourRate,
        vendorRate: l.vendorRate,
        agreedRate: l.agreedRate,
        amount: lineAmount(latestRate(l), l.quantity),
        status: l.status,
        statusLabel: LINE_STATUS_LABEL[l.status],
        vendorNote: l.vendorNote,
      })),
      note: e.quoteNote,
      advance: e.vendorAdvance,
      suggestedAdvance: suggestedAdvance(t.agreed),
      totals: t,
      sentAt: e.quoteSentAt?.toISOString() ?? null,
      viewedAt: e.quoteViewedAt?.toISOString() ?? null,
      quotationChanged: e.weddingId
        ? e.quoteLines.length === 0 || (eligible !== priced && !e.quoteLines.some((l) => l.status === 'AGREED'))
        : !!plan && (e.quoteLines.length === 0 || plan.differences.length > 0),
      differences: e.quoteLines.length > 0 ? (plan?.differences ?? []) : [],
      quotationNumber: quote?.quotationNumber ?? null,
      quotationIsDraft: quote?.status === 'DRAFT',
      canPrepare: e.status !== 'WITHDRAWN' && (e.weddingId ? !e.quoteLines.some((l) => l.status === 'AGREED') : !!quote && quote.items.some((i) => i.vendorId === e.vendorId)),
      onWedding: !!e.weddingId,
    };
  },

  // Lines from the couple's current quotation — this vendor's lines only. An unchanged line keeps its rates and answer, agreed included;
  // a line whose count or day changed is asked again (lib/vendorQuote/rules.ts planLines).
  // On a wedding (PR B part 2): from the vendor's services on the wedding that can still be priced (waiting or confirmed, no work order
  // issued yet) — each line prices one service.
  async prepare(enquiryId: string, actorId: string | null): Promise<StaffQuoteView> {
    const e = await loadEnquiry(enquiryId);
    if (e.status === 'WITHDRAWN') throw new ConflictError('This vendor is no longer linked to the customer');
    if (!e.weddingId) {
      const quote = await currentQuotation(prisma, e);
      if (!quote) throw new ConflictError('Put this vendor on a quotation line first');
      const plan = planLines(e.vendorId, quote.items, e.quoteLines);
      if (plan.keep.length + plan.create.length === 0) throw new ConflictError('This vendor has no lines on the current quotation');
      const first = e.quoteLines.length === 0;
      await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
        for (const id of plan.remove) {
          // only as it was read — a vendor answering at the same moment wins
          const n = await tx.vendorQuoteLine.deleteMany({ where: { id, updatedAt: e.quoteLines.find((l) => l.id === id)!.updatedAt } });
          if (n.count !== 1) throw new ConflictError('The vendor just answered — reload to see it');
        }
        for (const { id, ...data } of plan.keep) await tx.vendorQuoteLine.update({ where: { id }, data });
        await tx.vendorQuoteLine.createMany({ data: plan.create.map((l) => ({ ...l, enquiryId })) });
        if (e.quotationId !== quote.id) await tx.vendorEnquiry.update({ where: { id: enquiryId }, data: { quotationId: quote.id } });
        if (plan.differences.length > 0) {
          const n = plan.keep.length + plan.create.length;
          await log(
            tx,
            e,
            'VENDOR_ENQUIRY_SENT',
            first ? `Vendor quotation for ${e.vendor.name} prepared: ${n} line${n === 1 ? '' : 's'}` : `Vendor quotation for ${e.vendor.name} updated to match ${quote.quotationNumber}`,
            first ? null : plan.differences.map((d) => `${d.description}: ${d.text}`).join('; '),
            actorId
          );
          // An amount that came from the lines follows them; with nothing answered any more, the vendor is being asked again.
          if (e.status === 'QUOTED' && e.quoteLines.some((l) => l.status !== 'WAITING')) {
            const now = enquiryAnswer(await tx.vendorQuoteLine.findMany({ where: { enquiryId } }));
            await tx.vendorEnquiry.update({ where: { id: enquiryId }, data: { status: now.status ?? 'PENDING', quotedAmount: now.quotedAmount } });
          }
        }
      });
      return this.staffView(enquiryId);
    }
    if (e.quoteLines.some((l) => l.status === 'AGREED')) throw new ConflictError('A line is already agreed with this vendor — it can no longer be prepared again');
    const lines = linesFromServices(await servicesToQuote(prisma, e.weddingId, e.vendorId), e.quoteLines);
    if (lines.length === 0) throw new ConflictError('This vendor has no service on the wedding that can still be priced (work orders already issued?)');
    await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      await tx.vendorQuoteLine.deleteMany({ where: { enquiryId } });
      await tx.vendorQuoteLine.createMany({ data: lines.map((l) => ({ ...l, enquiryId })) });
      await log(tx, e, 'VENDOR_ENQUIRY_SENT', `Vendor quotation for ${e.vendor.name} prepared: ${lines.length} line${lines.length === 1 ? '' : 's'}`, null, actorId);
    });
    return this.staffView(enquiryId);
  },

  // Every vendor quotation already prepared for a customer record is brought in step with the customer's quotation, once that is no longer
  // a draft (a half-written revision never reaches a vendor). Called after a quotation is saved, revised, shared or sent.
  async followQuotation(sourceType: SourceType, sourceId: string, actorId: string | null): Promise<void> {
    const key = `${sourceType}:${sourceId}`;
    const quote = await currentQuotation(prisma, { sourceKey: key, weddingId: null });
    if (!quote || quote.status === 'DRAFT') return;
    const rows = await prisma.vendorEnquiry.findMany({ where: { sourceKey: key, weddingId: null, status: { not: 'WITHDRAWN' }, quoteLines: { some: {} } }, select: { id: true, vendorId: true } });
    for (const r of rows) if (quote.items.some((i) => i.vendorId === r.vendorId)) await this.prepare(r.id, actorId);
  },

  // Our rate per line (null = ask the vendor's), the note and the advance. A new rate on a line the vendor answered with a rate is
  // a counter — the line goes back to the vendor.
  async save(enquiryId: string, input: { rates?: unknown; note?: unknown; advance?: unknown }, actorId: string | null): Promise<StaffQuoteView> {
    const e = await loadEnquiry(enquiryId);
    if (e.status === 'WITHDRAWN') throw new ConflictError('This vendor is no longer linked to the customer');
    const rates = input.rates === undefined ? [] : Array.isArray(input.rates) ? input.rates : null;
    if (!rates) throw new ValidationError('Rates must be a list');
    const changes: { id: string; change: LineChange; was: (typeof e.quoteLines)[number] }[] = [];
    for (const r of rates as { lineId?: unknown; ourRate?: unknown }[]) {
      const was = e.quoteLines.find((l) => l.id === r?.lineId);
      if (!was) throw new NotFoundError('Vendor quotation line', String(r?.lineId));
      const rate = r.ourRate == null || r.ourRate === '' ? null : rateOf(r.ourRate, 'Our rate');
      const change = staffSetRate(was, rate);
      if (change) changes.push({ id: was.id, change, was });
    }
    const note = input.note === undefined ? e.quoteNote : noteOf(input.note);
    const advance = input.advance === undefined ? e.vendorAdvance : advanceOf(input.advance);
    await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      for (const { id, change, was } of changes) {
        // only from the state it was read in — a vendor answering at the same moment wins, and this save is refused
        const n = await tx.vendorQuoteLine.updateMany({ where: { id, status: was.status, updatedAt: was.updatedAt }, data: lineData(change, actorId) as Prisma.VendorQuoteLineUpdateManyMutationInput });
        if (n.count !== 1) throw new ConflictError('The vendor just answered — reload to see it');
        if (change.status === 'WAITING' && was.status === 'VENDOR_PROPOSED') {
          await log(tx, e, 'VENDOR_ENQUIRY_SENT', `Counter to ${e.vendor.name}: ${was.description} at ${inr(change.ourRate!)} (they asked ${inr(was.vendorRate!)})`, null, actorId);
        }
      }
      await tx.vendorEnquiry.update({ where: { id: enquiryId }, data: { quoteNote: note, vendorAdvance: advance } });
    });
    return this.staffView(enquiryId);
  },

  // A new private link, shown to staff once to share with the vendor. A link sent earlier is kept and keeps working.
  async send(enquiryId: string, baseUrl: string, actorId: string | null): Promise<{ url: string; view: StaffQuoteView }> {
    const e = await loadEnquiry(enquiryId);
    if (e.status === 'WITHDRAWN') throw new ConflictError('This vendor is no longer linked to the customer');
    if (e.quoteLines.length === 0) throw new ConflictError('Prepare the lines first');
    const quote = await currentQuotation(prisma, e);
    if (quote && planLines(e.vendorId, quote.items, e.quoteLines).differences.length > 0) {
      throw new ConflictError('The customer’s quotation changed — press “Update to the latest quotation” before sending this to the vendor');
    }
    const token = newCustomerToken();
    await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      if (e.quoteTokenHash) {
        await tx.vendorQuoteEarlierLink.create({ data: { vendorEnquiryId: enquiryId, tokenHash: e.quoteTokenHash, createdAt: e.quoteSentAt ?? new Date() } });
      }
      await tx.vendorEnquiry.update({ where: { id: enquiryId }, data: { quoteTokenHash: hashCustomerToken(token), quoteSentAt: new Date(), quoteViewedAt: null } });
      await log(tx, e, 'VENDOR_ENQUIRY_SENT', `Vendor quotation link ${e.quoteSentAt ? 'made again' : 'made'} for ${e.vendor.name}`, null, actorId);
    });
    return { url: vendorQuoteUrl(baseUrl, token), view: await this.staffView(enquiryId) };
  },

  // Staff on a rate the vendor gave: approve it, or counter with ours.
  async decide(enquiryId: string, lineId: string, input: { approve?: unknown; counter?: unknown }, actorId: string | null): Promise<StaffQuoteView> {
    const e = await loadEnquiry(enquiryId);
    const was = e.quoteLines.find((l) => l.id === lineId);
    if (!was) throw new NotFoundError('Vendor quotation line', lineId);
    const change = input.approve === true ? staffApprove(was) : staffCounter(was, rateOf(input.counter, 'Counter rate'));
    await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const n = await tx.vendorQuoteLine.updateMany({ where: { id: lineId, status: 'VENDOR_PROPOSED' }, data: lineData(change, actorId) as Prisma.VendorQuoteLineUpdateManyMutationInput });
      if (n.count !== 1) throw new ConflictError('This line changed meanwhile — reload');
      const summary = change.status === 'AGREED'
        ? `${e.vendor.name}'s rate approved: ${was.description} at ${inr(change.agreedRate!)} × ${was.quantity}`
        : `Counter to ${e.vendor.name}: ${was.description} at ${inr(change.ourRate!)} (they asked ${inr(was.vendorRate!)})`;
      await log(tx, e, change.status === 'AGREED' ? 'VENDOR_ENQUIRY_ANSWERED' : 'VENDOR_ENQUIRY_SENT', summary, null, actorId);
      await syncEnquiryAnswer(tx, enquiryId, null, actorId);
      if (change.status === 'AGREED') await applyAgreedInTx(tx, enquiryId, actorId);
    });
    return this.staffView(enquiryId);
  },

  // ---- the vendor, on the private link ------------------------------------------------------------------------------------------

  // What the vendor sees, on any link ever sent for this request: the current lines. A request that is no longer needed (the vendor
  // was taken off the customer's quotation) shows as closed, read-only. Only an unknown link is "not found".
  async vendorView(token: unknown, userAgent: string | null): Promise<VendorQuoteView> {
    const e = await byToken(token);
    if (!e.quoteViewedAt && !isPreviewBot(userAgent)) await prisma.vendorEnquiry.update({ where: { id: e.id }, data: { quoteViewedAt: new Date() } });
    return toVendorQuoteView({ ...e, vendorName: e.vendor.name, lines: e.quoteLines, closed: e.status === 'WITHDRAWN' });
  },

  async vendorAnswer(token: unknown, raw: unknown): Promise<VendorQuoteView> {
    const answers = parseVendorAnswers(raw);
    const e = await byToken(token);
    if (e.status === 'WITHDRAWN') throw new ConflictError('This request is no longer needed, so there is nothing more to answer');
    // A line the customer's quotation no longer asks for (another count or day, or gone) takes no answer: it would agree to the wrong thing.
    const quote = await currentQuotation(prisma, e);
    const outdated = new Set(quote ? planLines(e.vendorId, quote.items, e.quoteLines).remove : []);
    const changes = answers.map((a) => {
      const was = e.quoteLines.find((l) => l.id === a.lineId);
      if (!was) throw new ConflictError('This quotation was updated — please reload the page to see the latest details');
      if (outdated.has(was.id)) throw new ConflictError(`The details of “${was.description}” are being updated — please open this link again a little later, or call us`);
      return { was, change: vendorAnswer(was, a) };
    });
    await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      for (const { was, change } of changes) {
        const n = await tx.vendorQuoteLine.updateMany({ where: { id: was.id, status: 'WAITING', enquiryId: e.id }, data: lineData(change, null) as Prisma.VendorQuoteLineUpdateManyMutationInput });
        if (n.count !== 1) throw new ConflictError('This quotation changed meanwhile — please reload the page');
      }
      const words = changes.map(({ was, change }) =>
        change.status === 'AGREED' ? `${was.description}: agreed at ${inr(change.agreedRate!)}` : change.status === 'VENDOR_PROPOSED' ? `${was.description}: asks ${inr(change.vendorRate!)}` : `${was.description}: declined`
      );
      await log(tx, e, 'VENDOR_ENQUIRY_ANSWERED', `${e.vendor.name} answered the quotation link — ${words.join('; ')}`, changes.map((c) => c.change.vendorNote).filter(Boolean).join(' · ') || null, null);
      await syncEnquiryAnswer(tx, e.id, VENDOR_LINK_CHANNEL, null);
      if (changes.some((c) => c.change.status === 'AGREED')) await applyAgreedInTx(tx, e.id, null);
    });
    return this.vendorView(token, 'bot'); // already viewed — do not touch "viewed"
  },

  // ---- on a wedding (PR B part 2) -----------------------------------------------------------------------------------------------

  // The wedding this vendor quotation belongs to, if any — the staff routes check money access on it.
  async weddingIdOf(enquiryId: string): Promise<string | null> {
    const e = await prisma.vendorEnquiry.findFirst({ where: { id: enquiryId }, select: { weddingId: true } });
    if (!e) throw new NotFoundError('Vendor enquiry', enquiryId);
    return e.weddingId;
  },

  // Every vendor with a live service on the wedding, and their vendor quotation if there is one.
  async listForWedding(weddingId: string) {
    const services = await prisma.vendorBooking.findMany({
      where: { weddingId, provider: 'VENDOR', status: { notIn: ['CANCELLED', 'DECLINED'] } },
      select: { vendorId: true, vendor: { select: { name: true } } },
    });
    const enquiries = await prisma.vendorEnquiry.findMany({ where: { weddingId }, include: { quoteLines: true } });
    const vendors = new Map<string, { vendorId: string; vendorName: string; services: number }>();
    for (const s of services) {
      if (!s.vendorId) continue;
      const v = vendors.get(s.vendorId) ?? { vendorId: s.vendorId, vendorName: s.vendor?.name ?? 'Vendor', services: 0 };
      v.services += 1;
      vendors.set(s.vendorId, v);
    }
    return [...vendors.values()]
      .sort((a, b) => a.vendorName.localeCompare(b.vendorName))
      .map((v) => {
        const e = enquiries.find((x) => x.vendorId === v.vendorId) ?? null;
        return {
          ...v,
          enquiryId: e?.id ?? null,
          lines: e?.quoteLines.length ?? 0,
          totals: e ? totals(e.quoteLines) : null,
          sentAt: e?.quoteSentAt?.toISOString() ?? null,
          viewedAt: e?.quoteViewedAt?.toISOString() ?? null,
        };
      });
  },

  // Start (or open) the vendor quotation for one vendor of the wedding: one per vendor per wedding — a lead-stage one that moved to the
  // wedding is that one.
  async startForWedding(weddingId: string, vendorId: string, actorId: string | null): Promise<StaffQuoteView> {
    const existing = await prisma.vendorEnquiry.findFirst({ where: { weddingId, vendorId }, select: { id: true } });
    if (existing) return this.staffView(existing.id);
    const wedding = await prisma.wedding.findFirst({ where: { id: weddingId }, select: { id: true, primaryDate: true, city: true, guestCount: true } });
    if (!wedding) throw new NotFoundError('Wedding', weddingId);
    const services = await servicesToQuote(prisma, weddingId, vendorId);
    if (services.length === 0) throw new ConflictError('This vendor has no service on the wedding that can still be priced');
    const vendor = await prisma.vendor.findUnique({ where: { id: vendorId }, select: { name: true } });
    const created = await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const e = await tx.vendorEnquiry.create({
        data: {
          vendor: { connect: { id: vendorId } },
          sourceKey: weddingSourceKey(weddingId),
          wedding: { connect: { id: weddingId } },
          services: [...new Set(services.map((s) => s.category ?? s.description))].join(', '),
          functions: [...new Set(services.map((s) => s.functionLabel).filter(Boolean))].join(', ') || null,
          eventDate: wedding.primaryDate.toISOString().slice(0, 10),
          guestCount: wedding.guestCount,
          city: wedding.city,
          eventType: 'Wedding',
        },
      });
      await tx.vendorQuoteLine.createMany({ data: linesFromServices(services).map((l) => ({ ...l, enquiryId: e.id })) });
      await log(tx, e, 'VENDOR_ENQUIRY_SENT', `Vendor quotation for ${vendor?.name ?? 'a vendor'} started on the wedding: ${services.length} service${services.length === 1 ? '' : 's'}`, null, actorId);
      return e;
    });
    return this.staffView(created.id);
  },
};

// ---- on a wedding (PR B part 2, 2 Dec 2026) ------------------------------------------------------------------------------------

type Db = Prisma.TransactionClient | typeof prisma;

// The vendor's services on the wedding that a vendor quotation can still price: waiting for the vendor or confirmed, with no work order
// issued (an issued work order's amount is locked). In the order the wedding runs.
async function servicesToQuote(db: Db, weddingId: string, vendorId: string) {
  const rows = await db.vendorBooking.findMany({
    where: { weddingId, vendorId, status: { in: ['PENDING_VENDOR_CONFIRMATION', 'CONFIRMED'] }, OR: [{ workOrder: null }, { workOrder: { status: { not: 'ISSUED' } } }] },
    include: { weddingEvent: { select: { type: true, label: true, date: true } }, vendor: { select: { category: { select: { name: true } } } }, vendorPackage: { select: { name: true } } },
    orderBy: { createdAt: 'asc' },
  });
  const items = await db.quotationItem.findMany({ where: { id: { in: rows.map((r) => r.quotationItemId).filter((x): x is string => !!x) } }, select: { id: true, quantity: true } });
  const qty = new Map(items.map((i) => [i.id, i.quantity]));
  return rows
    .map((r) => ({
      id: r.id,
      quotationItemId: r.quotationItemId,
      functionLabel: r.weddingEvent ? r.weddingEvent.label?.trim() || r.weddingEvent.type.charAt(0) + r.weddingEvent.type.slice(1).toLowerCase().replace(/_/g, ' ') : null,
      eventDate: r.serviceDate ?? r.weddingEvent?.date ?? null,
      category: r.serviceCategory ?? r.vendor?.category?.name ?? null,
      description: r.description ?? r.vendorPackage?.name ?? r.serviceCategory ?? r.vendor?.category?.name ?? 'Service',
      quantity: (r.quotationItemId && qty.get(r.quotationItemId)) || 1,
    }))
    .sort((a, b) => (a.eventDate?.getTime() ?? 0) - (b.eventDate?.getTime() ?? 0));
}

// After a line is agreed: each wedding service whose lines are all settled takes the agreed amount as its fixed vendor price — unless
// that is unsafe (lib/vendorQuote/rules.ts servicePricing). Never confirms anything: staff still press "Confirmed" once the vendor
// confirms the date, and the work order is issued then, at this price.
async function applyAgreedInTx(tx: Prisma.TransactionClient, enquiryId: string, actorId: string | null) {
  const lines = await tx.vendorQuoteLine.findMany({ where: { enquiryId, vendorBookingId: { not: null } } });
  const byService = new Map<string, typeof lines>();
  for (const l of lines) byService.set(l.vendorBookingId!, [...(byService.get(l.vendorBookingId!) ?? []), l]);
  for (const [vbId, own] of byService) {
    await tx.$queryRaw`SELECT "id" FROM "vendor_bookings" WHERE "id" = ${vbId} FOR UPDATE`;
    const b = await tx.vendorBooking.findUnique({ where: { id: vbId }, include: { vendor: { select: { name: true } }, workOrder: { select: { status: true } } } });
    if (!b || !b.vendor) continue;
    const p = servicePricing(own, { status: b.status, clientPrice: b.agreedPrice, workOrderIssued: b.workOrder?.status === 'ISSUED', vendorPrice: b.vendorPrice, pricingModel: b.pricingModel });
    if (p.kind === 'wait') continue;
    const what = b.description ?? 'the service';
    if (p.kind === 'skip') {
      // every approval re-checks all the vendor's services: say it once, not again on each later approval
      const summary = `Vendor quotation agreed with ${b.vendor.name} for ${what}, but not applied: ${p.reason}`;
      if (await tx.activityLog.findFirst({ where: { vendorBookingId: b.id, summary }, select: { id: true } })) continue;
      await tx.activityLog.create({ data: { type: 'NOTE', summary, wedding: { connect: { id: b.weddingId } }, vendorBooking: { connect: { id: b.id } }, ...(actorId ? { performedBy: { connect: { id: actorId } } } : {}) } });
      continue;
    }
    await auditAs(tx, actorId, 'Vendor quotation agreed');
    await tx.vendorBooking.update({ where: { id: b.id }, data: { pricingModel: 'FIXED', vendorPrice: p.vendorPrice } });
    await tx.activityLog.create({
      data: {
        type: 'NOTE',
        summary: `Pricing for ${b.vendor.name}: fixed vendor price ${inr(p.vendorPrice)} for ${what}, as agreed on the vendor quotation${b.status === 'PENDING_VENDOR_CONFIRMATION' ? ' — press Confirmed once they confirm the date' : ''}`,
        wedding: { connect: { id: b.weddingId } },
        vendorBooking: { connect: { id: b.id } },
        ...(actorId ? { performedBy: { connect: { id: actorId } } } : {}),
      },
    });
  }
}

// When the customer's booking becomes a wedding: its vendor quotations move to the wedding, each line finds the wedding service it
// prices (the same quotation line, else the same words for the same vendor — only when exactly one matches), and lines already agreed
// are applied. Called inside the conversion's transaction.
export async function attachVendorQuotationsInTx(
  tx: Prisma.TransactionClient,
  weddingId: string,
  source: { leadId?: string | null; enquiryId?: string | null; consultationId?: string | null },
  actorId: string | null
) {
  const or = [
    source.leadId ? { leadId: source.leadId } : null,
    source.enquiryId ? { enquiryId: source.enquiryId } : null,
    source.consultationId ? { consultationId: source.consultationId } : null,
  ].filter((x): x is NonNullable<typeof x> => !!x);
  if (or.length === 0) return;
  const enquiries = await tx.vendorEnquiry.findMany({ where: { weddingId: null, status: { not: 'WITHDRAWN' }, OR: or }, include: { quoteLines: true } });
  if (enquiries.length === 0) return;
  const services = await tx.vendorBooking.findMany({ where: { weddingId }, select: { id: true, vendorId: true, quotationItemId: true, description: true } });
  const norm = (t: string | null) => (t ?? '').trim().toLowerCase();
  for (const e of enquiries) {
    await tx.vendorEnquiry.update({ where: { id: e.id }, data: { weddingId } });
    const mine = services.filter((s) => s.vendorId === e.vendorId);
    for (const l of e.quoteLines.filter((x) => !x.vendorBookingId)) {
      const byLine = l.quotationItemId ? mine.filter((s) => s.quotationItemId === l.quotationItemId) : [];
      const byWords = mine.filter((s) => norm(s.description) === norm(l.description) || norm(s.description).startsWith(`${norm(l.description)} (`));
      const match = byLine.length === 1 ? byLine[0] : byWords.length === 1 ? byWords[0] : null;
      if (match) await tx.vendorQuoteLine.update({ where: { id: l.id }, data: { vendorBookingId: match.id } });
    }
    await applyAgreedInTx(tx, e.id, actorId);
  }
}

async function byToken(token: unknown) {
  if (!isWellFormedToken(token)) throw new NotFoundError('Vendor quotation', 'unavailable');
  const hash = hashCustomerToken(token);
  const e = await prisma.vendorEnquiry.findFirst({
    where: { OR: [{ quoteTokenHash: hash }, { earlierQuoteLinks: { some: { tokenHash: hash } } }] },
    include: { vendor: { select: { name: true } }, quoteLines: true },
  });
  if (!e) throw new NotFoundError('Vendor quotation', 'unavailable');
  return e;
}
