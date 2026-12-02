// The vendor quotation (PR B, 2 Dec 2026) — lib/vendorQuote/rules.ts has the rules; this file reads and writes them.
//
// Staff prepare it from the couple's current quotation (the vendor's lines only, never the couple's price), type our rate per line
// or leave it to the vendor, add a note and a vendor advance, and send it: a private link (only its hash is stored; sending again
// makes a new link and the old one stops working). The vendor answers each line on the link; staff approve or counter a rate the
// vendor gave. The enquiry's overall answer (QUOTED / NOT_AVAILABLE) follows its lines, so the availability view and alerts stay right.
import { prisma } from '@/lib/prisma';
import type { Prisma } from '@/generated/prisma/client';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { subjectCreateData } from '@/lib/crm/subject';
import { activityLogRepository } from '@/repositories/activityLog.repository';
import { hashCustomerToken, isPreviewBot, isWellFormedToken, newCustomerToken } from '@/lib/quotation/proposal';
import type { SourceType } from '@/services/leadInbox.service';
import {
  advanceOf,
  enquiryAnswer,
  lineAmount,
  latestRate,
  linesFromQuotation,
  LINE_STATUS_LABEL,
  noteOf,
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

async function log(tx: Prisma.TransactionClient, sourceKey: string, type: 'VENDOR_ENQUIRY_SENT' | 'VENDOR_ENQUIRY_ANSWERED', summary: string, detail: string | null, actorId: string | null) {
  const { sourceType, sourceId } = parseSourceKey(sourceKey);
  await activityLogRepository.create({ type, summary, detail, performedBy: actorId ? { connect: { id: actorId } } : undefined, ...subjectCreateData(sourceType, sourceId) }, tx);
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
  // the couple's quotation changed since these lines were prepared (or there are none yet) — prepare again
  quotationChanged: boolean;
  canPrepare: boolean;
}

async function loadEnquiry(enquiryId: string) {
  const e = await prisma.vendorEnquiry.findFirst({
    where: { id: enquiryId },
    include: { vendor: { select: { name: true } }, quoteLines: { orderBy: { position: 'asc' }, include: { quotationItem: { select: { unitPrice: true, quotationId: true } } } } },
  });
  if (!e) throw new NotFoundError('Vendor enquiry', enquiryId);
  return e;
}

export const vendorQuotationService = {
  async staffView(enquiryId: string): Promise<StaffQuoteView> {
    const e = await loadEnquiry(enquiryId);
    const t = totals(e.quoteLines);
    const preparedFrom = new Set(e.quoteLines.map((l) => l.quotationItem?.quotationId ?? null));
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
        couplePrice: l.quotationItem?.unitPrice ?? null,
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
      quotationChanged: !!e.quotationId && (e.quoteLines.length === 0 || preparedFrom.size !== 1 || !preparedFrom.has(e.quotationId)),
      canPrepare: e.status !== 'WITHDRAWN' && !!e.quotationId && !e.quoteLines.some((l) => l.status === 'AGREED'),
    };
  },

  // Lines from the couple's current quotation — this vendor's lines only. Allowed until any line is agreed; a rate staff already
  // typed for the same line is kept. The vendor's earlier answers to replaced lines are dropped (the question changed).
  async prepare(enquiryId: string, actorId: string | null): Promise<StaffQuoteView> {
    const e = await loadEnquiry(enquiryId);
    if (e.status === 'WITHDRAWN') throw new ConflictError('This vendor is no longer linked to the customer');
    if (!e.quotationId) throw new ConflictError('Put this vendor on a quotation line first');
    if (e.quoteLines.some((l) => l.status === 'AGREED')) throw new ConflictError('A line is already agreed with this vendor — it can no longer be prepared again');
    const items = await prisma.quotationItem.findMany({ where: { quotationId: e.quotationId } });
    const lines = linesFromQuotation(e.vendorId, items, e.quoteLines);
    if (lines.length === 0) throw new ConflictError('This vendor has no lines on the current quotation');
    await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      await tx.vendorQuoteLine.deleteMany({ where: { enquiryId } });
      await tx.vendorQuoteLine.createMany({ data: lines.map((l) => ({ ...l, enquiryId })) });
      await log(tx, e.sourceKey, 'VENDOR_ENQUIRY_SENT', `Vendor quotation for ${e.vendor.name} prepared: ${lines.length} line${lines.length === 1 ? '' : 's'}`, null, actorId);
    });
    return this.staffView(enquiryId);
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
          await log(tx, e.sourceKey, 'VENDOR_ENQUIRY_SENT', `Counter to ${e.vendor.name}: ${was.description} at ${inr(change.ourRate!)} (they asked ${inr(was.vendorRate!)})`, null, actorId);
        }
      }
      await tx.vendorEnquiry.update({ where: { id: enquiryId }, data: { quoteNote: note, vendorAdvance: advance } });
    });
    return this.staffView(enquiryId);
  },

  // A new private link (the previous one stops working). Shown to staff once, to share with the vendor.
  async send(enquiryId: string, baseUrl: string, actorId: string | null): Promise<{ url: string; view: StaffQuoteView }> {
    const e = await loadEnquiry(enquiryId);
    if (e.status === 'WITHDRAWN') throw new ConflictError('This vendor is no longer linked to the customer');
    if (e.quoteLines.length === 0) throw new ConflictError('Prepare the lines first');
    const token = newCustomerToken();
    await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      await tx.vendorEnquiry.update({ where: { id: enquiryId }, data: { quoteTokenHash: hashCustomerToken(token), quoteSentAt: new Date(), quoteViewedAt: null } });
      await log(tx, e.sourceKey, 'VENDOR_ENQUIRY_SENT', `Vendor quotation link ${e.quoteSentAt ? 'made again' : 'made'} for ${e.vendor.name}`, null, actorId);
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
      await log(tx, e.sourceKey, change.status === 'AGREED' ? 'VENDOR_ENQUIRY_ANSWERED' : 'VENDOR_ENQUIRY_SENT', summary, null, actorId);
      await syncEnquiryAnswer(tx, enquiryId, null, actorId);
    });
    return this.staffView(enquiryId);
  },

  // ---- the vendor, on the private link ------------------------------------------------------------------------------------------

  // What the vendor sees. Unknown, replaced or withdrawn → "not found" (the page says only that the link is no longer valid).
  async vendorView(token: unknown, userAgent: string | null): Promise<VendorQuoteView> {
    const e = await byToken(token);
    if (!e.quoteViewedAt && !isPreviewBot(userAgent)) await prisma.vendorEnquiry.update({ where: { id: e.id }, data: { quoteViewedAt: new Date() } });
    return toVendorQuoteView({ ...e, vendorName: e.vendor.name, lines: e.quoteLines });
  },

  async vendorAnswer(token: unknown, raw: unknown): Promise<VendorQuoteView> {
    const answers = parseVendorAnswers(raw);
    const e = await byToken(token);
    const changes = answers.map((a) => {
      const was = e.quoteLines.find((l) => l.id === a.lineId);
      if (!was) throw new NotFoundError('Vendor quotation line', a.lineId);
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
      await log(tx, e.sourceKey, 'VENDOR_ENQUIRY_ANSWERED', `${e.vendor.name} answered the quotation link — ${words.join('; ')}`, changes.map((c) => c.change.vendorNote).filter(Boolean).join(' · ') || null, null);
      await syncEnquiryAnswer(tx, e.id, VENDOR_LINK_CHANNEL, null);
    });
    return this.vendorView(token, 'bot'); // already viewed — do not touch "viewed"
  },
};

async function byToken(token: unknown) {
  if (!isWellFormedToken(token)) throw new NotFoundError('Vendor quotation', 'unavailable');
  const e = await prisma.vendorEnquiry.findFirst({
    where: { quoteTokenHash: hashCustomerToken(token) },
    include: { vendor: { select: { name: true } }, quoteLines: true },
  });
  if (!e || e.status === 'WITHDRAWN' || e.quoteLines.length === 0) throw new NotFoundError('Vendor quotation', 'unavailable');
  return e;
}
