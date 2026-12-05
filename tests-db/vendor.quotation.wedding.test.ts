/// <reference types="bun-types" />
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { dbDescribe, loadApp, type App } from './helpers/app';
import { createFixtures, type Fixtures } from './helpers/fixtures';

// PR B part 2 (2 Dec 2026) on a real database: vendor quotations on a wedding. A lead-stage quotation moves to the wedding when the
// booking becomes one, and its lines find the services they price; an agreed rate becomes the service's fixed vendor price — never
// confirming it, never above what the couple pays, never on a service whose work order is issued.
dbDescribe('Vendor quotations on a wedding (real database)', () => {
  let app: App;
  let fx: Fixtures;
  let vq: typeof import('@/services/vendorQuotation.service').vendorQuotationService;
  let enquiries: typeof import('@/services/vendorEnquiry.service').vendorEnquiryService;
  let ws: typeof import('@/services/weddingWorkspace.service').weddingWorkspaceService;
  let ownRateId: string | null = null;
  const errorOf = async (p: Promise<unknown>) => (await p.then(() => null, (e: Error) => e)) as Error | null;
  const tokenOf = (url: string) => url.split('/vendor-quote/')[1];
  type Line = ReturnType<Fixtures['line']>;
  const W = (l: Line) => fx.atWedding(l);

  beforeAll(async () => {
    app = await loadApp();
    fx = createFixtures(app);
    await fx.purge();
    vq = (await import('@/services/vendorQuotation.service')).vendorQuotationService;
    enquiries = (await import('@/services/vendorEnquiry.service')).vendorEnquiryService;
    ws = (await import('@/services/weddingWorkspace.service')).weddingWorkspaceService;
  });
  afterAll(async () => {
    if (fx) await fx.purge();
    if (app && ownRateId) await app.prisma.commissionRate.delete({ where: { id: ownRateId } }).catch(() => undefined);
  });

  async function consultationWithQuote(name: string, items: Line[]) {
    const c = await fx.consultation({ name, weddingDate: '2027-02-20', guestCount: 150 });
    const q = await fx.acceptedQuote(c.id, { items, advance: 10000 });
    await enquiries.syncForSource('CONSULTATION', c.id, null);
    return { c, q };
  }
  async function toWedding(quotationId: string) {
    const booking = await app.quotationService.createBooking(quotationId, {}, null);
    const money = await app.agreement.loadAgreementMoney(quotationId);
    await app.commercialFlow.recordPaymentForQuotation(quotationId, { amount: money.confirmationAmount, method: 'UPI' }, null);
    return app.prisma.wedding.findFirstOrThrow({ where: { sourceBookingId: booking.id } });
  }
  const serviceOf = (weddingId: string, words: string) => app.prisma.vendorBooking.findFirstOrThrow({ where: { weddingId, description: { startsWith: words } }, include: { workOrder: true } });

  test('a lead-stage quotation moves to the wedding; an agreed line prices its service — still waiting for the vendor’s date', async () => {
    const [v] = await fx.vendors(1);
    const { c, q } = await consultationWithQuote('DBTEST vq wedding A', [W(fx.line('Main hall', 60000, 1, v.id, 'Venue')), W(fx.line('Rooms', 3000, 4, v.id, 'Accommodation'))]);
    const e = await app.prisma.vendorEnquiry.findFirstOrThrow({ where: { consultationId: c.id, vendorId: v.id } });
    const [hall, rooms] = (await vq.prepare(e.id, null)).lines;
    await vq.save(e.id, { rates: [{ lineId: hall.id, ourRate: 45000 }, { lineId: rooms.id, ourRate: 2000 }] }, null);
    const token = tokenOf((await vq.send(e.id, 'https://example.test', null)).url);
    await vq.vendorAnswer(token, [{ lineId: hall.id, action: 'ACCEPT' }, { lineId: rooms.id, action: 'PROPOSE', rate: 2600 }]);

    const w = await toWedding(q.id);
    expect((await app.prisma.vendorEnquiry.findUniqueOrThrow({ where: { id: e.id } })).weddingId).toBe(w.id);
    const hallService = await serviceOf(w.id, 'Main hall');
    const roomsService = await serviceOf(w.id, 'Rooms');
    const lines = await app.prisma.vendorQuoteLine.findMany({ where: { enquiryId: e.id }, orderBy: { position: 'asc' } });
    expect(lines.map((l) => l.vendorBookingId)).toEqual([hallService.id, roomsService.id]);
    // the agreed hall: a fixed vendor price, NOT confirmed
    expect([hallService.pricingModel, hallService.vendorPrice, hallService.status]).toEqual(['FIXED', 45000, 'PENDING_VENDOR_CONFIRMATION']);
    expect([roomsService.pricingModel, roomsService.vendorPrice]).toEqual([null, null]); // the rooms rate is still with staff

    // staff approve the rooms rate on the wedding → that service is priced too (2 600 × 4)
    await vq.decide(e.id, rooms.id, { approve: true }, null);
    expect((await serviceOf(w.id, 'Rooms')).vendorPrice).toBe(10400);
    expect(await app.prisma.activityLog.findFirst({ where: { weddingId: w.id, summary: { contains: 'as agreed on the vendor quotation' } } })).not.toBeNull();

    // confirming the hall issues its work order at the agreed price
    await ws.updateVendorBookingStatus(w.id, hallService.id, 'CONFIRMED');
    expect((await serviceOf(w.id, 'Main hall')).workOrder?.vendorPayable).toBe(45000);
  });

  test('started on the wedding: lines from the vendor’s services; above the couple’s price it is not applied; one quotation per vendor', async () => {
    const [v] = await fx.vendors(1);
    const { q } = await consultationWithQuote('DBTEST vq wedding B', [W(fx.line('Stage decoration', 30000, 1, v.id, 'Decoration')), W(fx.line('Stage lights', 6000, 1, v.id, 'Decoration'))]);
    await app.prisma.vendorEnquiry.deleteMany({ where: { quotationId: q.id } }); // as if no lead-stage quotation was made
    const w = await toWedding(q.id);
    const list = await vq.listForWedding(w.id);
    expect(list.map((r) => [r.vendorId, r.services, r.enquiryId])).toEqual([[v.id, 2, null]]);
    const started = await vq.startForWedding(w.id, v.id, null);
    expect([started.onWedding, started.lines.map((l) => [l.description, l.couplePrice]).sort()]).toEqual([true, [['Stage decoration', 30000], ['Stage lights', 6000]]]);
    const deco = started.lines.find((l) => l.description === 'Stage decoration')!;
    const lights = started.lines.find((l) => l.description === 'Stage lights')!;
    expect((await vq.startForWedding(w.id, v.id, null)).enquiryId).toBe(started.enquiryId); // opened, not doubled

    const token = tokenOf((await vq.send(started.enquiryId, 'https://example.test', null)).url);
    await vq.vendorAnswer(token, [{ lineId: deco.id, action: 'PROPOSE', rate: 32000 }, { lineId: lights.id, action: 'PROPOSE', rate: 5000 }]);
    await vq.decide(started.enquiryId, deco.id, { approve: true }, null);
    await vq.decide(started.enquiryId, lights.id, { approve: true }, null); // re-checks every service: must not repeat the note
    const s = await serviceOf(w.id, 'Stage decoration');
    expect([s.pricingModel, s.vendorPrice]).toEqual([null, null]); // ₹32 000 > the couple's ₹30 000: the founder decides
    expect(await app.prisma.activityLog.count({ where: { weddingId: w.id, summary: { contains: 'not applied' } } })).toBe(1);
    expect((await serviceOf(w.id, 'Stage lights')).vendorPrice).toBe(5000);
  });

  // Regression (PR #284): on a wedding, "Customer price" showed the quotation price before discount, while the price check used
  // the couple's price after it.
  test('"Customer price" on a wedding is the couple’s price after discount, per unit — the figure the price check uses; lead stage unchanged', async () => {
    const [v] = await fx.vendors(1);
    const c = await fx.consultation({ name: 'DBTEST vq wedding discount', weddingDate: '2027-02-20', guestCount: 150 });
    const q = await fx.acceptedQuote(c.id, { items: [W(fx.line('Main hall', 50000, 1, v.id, 'Venue')), W(fx.line('Rooms', 3000, 4, v.id, 'Accommodation'))], advance: 10000, discount: 6200 });
    await enquiries.syncForSource('CONSULTATION', c.id, null);
    const e = await app.prisma.vendorEnquiry.findFirstOrThrow({ where: { consultationId: c.id, vendorId: v.id } });
    const atLead = await vq.prepare(e.id, null);
    expect(atLead.lines.map((l) => [l.description, l.couplePrice])).toEqual([['Main hall', 50000], ['Rooms', 3000]]); // quotation price per unit

    const w = await toWedding(q.id);
    const hall = await serviceOf(w.id, 'Main hall');
    const rooms = await serviceOf(w.id, 'Rooms');
    expect(hall.agreedPrice).toBeLessThan(50000); // the discount reached the services
    expect(rooms.agreedPrice).toBeLessThan(12000);
    const onWedding = await vq.staffView(e.id);
    const H = onWedding.lines.find((l) => l.description === 'Main hall')!;
    const R = onWedding.lines.find((l) => l.description === 'Rooms')!;
    expect([H.couplePrice, R.couplePrice, R.quantity]).toEqual([hall.agreedPrice, Math.round(rooms.agreedPrice / 4), 4]);

    // the check agrees with the figure shown: exactly the shown hall price is applied; one rupee a room above it is not
    const token = tokenOf((await vq.send(e.id, 'https://example.test', null)).url);
    await vq.vendorAnswer(token, [{ lineId: H.id, action: 'PROPOSE', rate: H.couplePrice! }, { lineId: R.id, action: 'PROPOSE', rate: R.couplePrice! + 1 }]);
    await vq.decide(e.id, H.id, { approve: true }, null);
    await vq.decide(e.id, R.id, { approve: true }, null);
    expect((await serviceOf(w.id, 'Main hall')).vendorPrice).toBe(hall.agreedPrice);
    expect((await serviceOf(w.id, 'Rooms')).vendorPrice).toBeNull();
  });

  test('a service whose work order is issued is not offered for quoting', async () => {
    const [v] = await fx.vendors(1);
    const cat = await app.prisma.vendor.findUniqueOrThrow({ where: { id: v.id }, select: { categoryId: true } });
    ownRateId = (await app.prisma.commissionRate.create({ data: { categoryId: cat.categoryId, rate: 10, effectiveFrom: new Date(Date.now() - 1000) } })).id;
    const { q } = await consultationWithQuote('DBTEST vq wedding C', [W(fx.line('DJ', 20000, 1, v.id, 'DJ'))]);
    await app.prisma.vendorEnquiry.deleteMany({ where: { quotationId: q.id } });
    const w = await toWedding(q.id);
    const dj = await serviceOf(w.id, 'DJ');
    await ws.updateVendorBookingStatus(w.id, dj.id, 'CONFIRMED'); // commission → work order issued
    expect((await serviceOf(w.id, 'DJ')).workOrder?.status).toBe('ISSUED');
    expect((await errorOf(vq.startForWedding(w.id, v.id, null)))?.message).toContain('can still be priced');
  });
});
