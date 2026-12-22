import { prisma } from '@/lib/prisma';
import { NotFoundError, ValidationError } from '@/lib/errors';
import { ownBusinessId } from '@/lib/ownership/business';
import { effectiveScope } from '@/lib/ownership/scope';
import { can } from '@/lib/auth/permissions';
import { priceLines } from '@/lib/changeRequest/rules';
import { changeRequestService, type ChangeRequestView } from '@/services/changeRequest.service';

// "Add to bill" in Venue OS (22 Dec 2026): an extra on top of what the customer agreed is billed as its own additional invoice, never
// by editing the agreement. The same change-request flow as Shaadi Shopping's (services/changeRequest.service.ts) — on a venue's own
// event only the customer has to agree: the venue records how and who ("on WhatsApp, the bride's father"), and the invoice is made at
// once; or the customer is asked in My Wedding and the invoice is made when they approve. Runs in the venue's scope.

export interface VenueExtraView {
  id: string;
  number: string;
  title: string;
  total: number | null;
  status: ChangeRequestView['status'];
  statusLabel: string;
  invoice: { id: string; number: string; cancelled: boolean } | null;
  createdAt: string;
}

export interface VenueExtrasScreen {
  extras: VenueExtraView[];
  canAdd: boolean; // edit_financials, and the event has an accepted quotation to bill on top of
  hasAgreement: boolean;
  hasGstin: boolean; // GST on an extra needs the venue's GST number
}

const STATUS_WORDS: Record<ChangeRequestView['status'], string> = {
  REQUESTED: 'Not priced yet',
  AWAITING_APPROVALS: 'Waiting for the customer to approve in My Wedding',
  INVOICED: 'Billed',
  REJECTED: 'Not approved — nothing billed',
  WITHDRAWN: 'Withdrawn',
};

function actor(): { id: string | null; role: string } {
  const s = effectiveScope();
  return s.kind === 'BUSINESS' ? { id: s.userId ?? null, role: `VENUE_${s.role}` } : { id: null, role: 'STAFF' };
}

// One of this business's own events — another business's is simply not found (the guard scopes the read).
async function ownEvent(weddingId: string) {
  if (!(await prisma.wedding.findFirst({ where: { id: weddingId }, select: { id: true } }))) throw new NotFoundError('Event', weddingId);
}

export const venueExtrasService = {
  async list(weddingId: string): Promise<VenueExtrasScreen> {
    const businessId = ownBusinessId();
    await ownEvent(weddingId);
    const [r, biz] = await Promise.all([changeRequestService.listForWedding(weddingId), prisma.business.findUnique({ where: { id: businessId }, select: { gstin: true } })]);
    return {
      extras: r.requests.map((x) => ({
        id: x.id,
        number: x.number,
        title: x.title,
        total: x.total,
        status: x.status,
        statusLabel: x.invoice?.cancelledBy ? `Invoice cancelled (${x.invoice.cancelledBy})` : STATUS_WORDS[x.status],
        invoice: x.invoice ? { id: x.invoice.id, number: x.invoice.number, cancelled: Boolean(x.invoice.cancelledBy) } : null,
        createdAt: x.createdAt,
      })),
      canAdd: can(effectiveScope(), 'edit_financials') && r.hasAgreement,
      hasAgreement: r.hasAgreement,
      hasGstin: Boolean(biz?.gstin),
    };
  },

  // { lines: [{ description, quantity, rate, gstPercent }], title?, weddingEventId?, clientAgreed, client?: { channel, givenBy } }
  async add(weddingId: string, raw: Record<string, unknown>): Promise<VenueExtrasScreen> {
    const businessId = ownBusinessId();
    if (!can(effectiveScope(), 'edit_financials')) throw new ValidationError('You can see this event’s money but not change it');
    await ownEvent(weddingId);
    const priced = priceLines(raw.lines);
    if (priced.ok && priced.value.gstAmount > 0) {
      const biz = await prisma.business.findUnique({ where: { id: businessId }, select: { gstin: true } });
      if (!biz?.gstin) throw new ValidationError('Add your GST number in Business profile to charge GST — or set GST to 0 on these lines');
    }
    const who = actor();
    const user = who.id ? await prisma.user.findUnique({ where: { id: who.id }, select: { name: true } }) : null;
    // the venue is the seller here, not a party to approve its own extra
    await changeRequestService.addToBill(weddingId, { ...raw, affectsVenue: false, venue: undefined }, who.id, { role: who.role, name: user?.name ?? null });
    return this.list(weddingId);
  },
};
