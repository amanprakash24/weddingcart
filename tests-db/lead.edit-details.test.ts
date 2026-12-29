/// <reference types="bun-types" />
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { dbDescribe, inDays, loadApp, type App } from './helpers/app';
import { createFixtures, type Fixtures } from './helpers/fixtures';

// "Edit details" on a lead being discussed (29 Dec 2026): the quotation in a parent's name, another date, fewer guests — no new lead.
dbDescribe('Edit details on a lead (real database)', () => {
  let app: App;
  let fx: Fixtures;
  let details: typeof import('@/services/leadDetails.service').leadDetailsService;
  let proposal: typeof import('@/services/proposal.service').proposalService;
  let after: typeof import('@/lib/vendorEnquiry/hook').afterVendorLinkChange;
  let vendorId: string;
  const errorOf = async (p: Promise<unknown>) => (await p.then(() => null, (e: Error) => e)) as Error | null;
  const quotesOf = (id: string) => app.prisma.quotation.findMany({ where: { consultationId: id }, orderBy: { revision: 'asc' }, include: { items: { orderBy: { sortOrder: 'asc' } } } });
  async function lead() {
    const c = await fx.consultation({ name: 'DBTEST Asha', weddingDate: '2027-05-20', guestCount: 300 });
    const l = (d: string, p: number, q: number, fn: string, day: string | null) => ({ ...fx.line(d, p, q, vendorId, 'Food'), functionLabel: fn, eventDate: day }) as ReturnType<typeof fx.line>;
    const q = await fx.sentQuote(c.id, { items: [l('Catering', 1000, 300, 'Wedding', '2027-05-20'), l('Breakfast', 200, 100, 'Haldi', '2027-05-19'), l('Fog entry', 15000, 1, 'Wedding', null)], advance: 50000, discount: 5000 });
    await after('CONSULTATION', c.id, null);
    return { id: c.id, quotationId: q.id };
  }

  beforeAll(async () => {
    app = await loadApp();
    fx = createFixtures(app);
    await fx.purge();
    details = (await import('@/services/leadDetails.service')).leadDetailsService;
    proposal = (await import('@/services/proposal.service')).proposalService;
    after = (await import('@/lib/vendorEnquiry/hook')).afterVendorLinkChange;
    vendorId = (await fx.vendors(1))[0].id;
  });
  afterAll(async () => {
    if (fx) await fx.purge();
  });

  test('a name or the guest count alone: no new quotation, and the customer’s existing link shows it', async () => {
    const { id, quotationId } = await lead();
    const { token } = await app.quotationService.issueCustomerLink(quotationId, null);
    const r = await details.edit('CONSULTATION', id, { quotationName: 'Ram Prasad', guestCount: 250 }, null);
    expect([r.quotation, r.changed.length]).toEqual([null, 2]);
    expect((await quotesOf(id)).length).toBe(1);
    const view = JSON.stringify(await proposal.view(token));
    expect(view).toContain('Ram Prasad');
    expect(view).not.toContain('Asha');
    expect(view).toContain('"guestCount":250');
    expect(await app.prisma.consultation.findUniqueOrThrow({ where: { id }, select: { name: true, quotationName: true, guestCount: true } })).toEqual({ name: 'DBTEST Asha', quotationName: 'Ram Prasad', guestCount: 250 });
    expect((await app.prisma.activityLog.findFirstOrThrow({ where: { consultationId: id, summary: { startsWith: 'Details changed' } } })).summary).toContain('Guests: 300 → 250');
  });

  test('a new date and count: a new revision, every dated line moved, prices kept; an available vendor is asked again', async () => {
    const { id, quotationId } = await lead();
    const enquiry = await app.prisma.vendorEnquiry.findFirstOrThrow({ where: { consultationId: id } });
    await app.prisma.vendorEnquiry.update({ where: { id: enquiry.id }, data: { status: 'AVAILABLE', responseNote: 'free on the 20th' } });
    const catering = (await quotesOf(id))[0].items[0].id;
    const r = await details.edit('CONSULTATION', id, { date: '2027-06-02', guestCount: 250, lineIds: [catering] }, null);
    await after('CONSULTATION', id, null);
    expect(r.quotation?.revised).toBe(true);
    const [old, now] = await quotesOf(id);
    expect([old.id, old.status, old.items[0].quantity]).toEqual([quotationId, 'SUPERSEDED', 300]); // what was sent never changes
    expect([now.status, now.total, now.discount, now.advanceAmount]).toEqual(['DRAFT', 250000 + 20000 + 15000 - 5000, 5000, 50000]);
    expect(now.items.map((i) => [i.quantity, i.eventDate?.toISOString().slice(0, 10) ?? null])).toEqual([[250, '2027-06-02'], [100, '2027-06-01'], [1, null]]);
    const e = await app.prisma.vendorEnquiry.findUniqueOrThrow({ where: { id: enquiry.id } });
    expect([e.status, e.eventDate, e.guestCount, e.responseNote]).toEqual(['PENDING', '2027-06-02', 250, null]);
    // again, now on the draft: changed in place, no third version
    await details.edit('CONSULTATION', id, { date: '2027-06-03' }, null);
    const all = await quotesOf(id);
    expect([all.length, all[1].items[0].eventDate?.toISOString().slice(0, 10)]).toEqual([2, '2027-06-03']);
  });

  test('refused changes leave everything as it was: the new revision is discarded and the sent quotation is current again', async () => {
    const { id } = await lead();
    const [q] = await quotesOf(id);
    // one guest: the advance would be above the total
    expect(await errorOf(details.edit('CONSULTATION', id, { guestCount: 1, lineIds: q.items.filter((i) => i.quantity > 1).map((i) => i.id) }, null))).not.toBeNull();
    const rows = await quotesOf(id);
    expect(rows.map((x) => x.status)).toEqual(['SENT']);
    expect((await app.prisma.consultation.findUniqueOrThrow({ where: { id } })).guestCount).toBe(300);
    expect((await errorOf(details.edit('CONSULTATION', id, { guestCount: 200, lineIds: ['not-a-line'] }, null)))?.message).toContain('reload');
  });

  test('once accepted the date and guests are fixed, the name is not; the agreement and invoice carry it, the booking keeps the contact', async () => {
    const { id, quotationId } = await lead();
    await app.quotationService.accept(quotationId, { channel: 'PHONE' }, null);
    expect((await errorOf(details.edit('CONSULTATION', id, { date: '2027-06-02' }, null)))?.message).toContain('already accepted');
    await details.edit('CONSULTATION', id, { quotationName: 'Ram Prasad' }, null);
    const booking = await app.quotationService.createBooking(quotationId, {}, null);
    expect(booking.name).toBe('DBTEST Asha');
    expect((await app.prisma.commercialAgreement.findFirstOrThrow({ where: { quotationId } })).customerName).toBe('Ram Prasad');
    expect((await app.prisma.invoice.findFirstOrThrow({ where: { quotationId } })).clientName).toBe('Ram Prasad');
    expect((await errorOf(details.edit('CONSULTATION', id, { quotationName: 'Someone Else' }, null)))?.message).toContain('already has a booking');
  });

  test('an expired quotation: the new date brings it back as a new draft', async () => {
    const { id, quotationId } = await lead();
    await app.prisma.quotation.update({ where: { id: quotationId }, data: { validUntil: inDays(-1) } });
    const r = await details.edit('CONSULTATION', id, { date: '2027-05-25' }, null);
    expect(r.quotation?.revised).toBe(true);
    expect((await quotesOf(id)).map((q) => q.status)).toEqual(['EXPIRED', 'DRAFT']);
  });
});
