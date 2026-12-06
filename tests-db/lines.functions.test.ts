/// <reference types="bun-types" />
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { dbDescribe, loadApp, type App } from './helpers/app';
import { createFixtures, type Fixtures } from './helpers/fixtures';
import { quotedPriceFromTask } from '@/lib/booking/unassigned';

// PR A (corrected 26 Nov 2026) on a real database: each quotation line carries its day and, when it is part of one, its occasion
// (Haldi, Wedding …). Functions are made only for occasions; other services (Accommodation …) belong to the wedding with no function. Staff can
// move a service or change its day, category and words — but not the function or day once its work order is issued. Lines
// Shaadi Shopping arranges itself have no vendor.
dbDescribe('Quotation lines build the wedding functions (real database)', () => {
  let app: App;
  let fx: Fixtures;
  let ws: typeof import('@/services/weddingWorkspace.service').weddingWorkspaceService;
  let wo: typeof import('@/services/vendorWorkOrder.service').vendorWorkOrderService;
  let ownRateId: string | null = null;
  const errorOf = async (p: Promise<unknown>) => (await p.then(() => null, (e: Error) => e)) as Error | null;
  type Line = ReturnType<Fixtures['line']>;
  const at = (l: Line, functionLabel: string, eventDate: string) => ({ ...l, functionLabel, eventDate }) as Line;

  beforeAll(async () => {
    app = await loadApp();
    fx = createFixtures(app);
    await fx.purge();
    ws = (await import('@/services/weddingWorkspace.service')).weddingWorkspaceService;
    wo = (await import('@/services/vendorWorkOrder.service')).vendorWorkOrderService;
  });
  afterAll(async () => {
    if (app && ownRateId) await app.prisma.commissionRate.delete({ where: { id: ownRateId } });
    if (fx) await fx.purge();
  });

  async function weddingFrom(items: Line[], discount: number, weddingDate = '2027-02-10') {
    const c = await fx.consultation({ name: 'DBTEST lines-functions', weddingDate, guestCount: 300 });
    const q = await fx.acceptedQuote(c.id, { items, discount, advance: 10000 });
    const booking = await app.quotationService.createBooking(q.id, {}, null);
    const money = await app.agreement.loadAgreementMoney(q.id);
    await app.commercialFlow.recordPaymentForQuotation(q.id, { amount: money.confirmationAmount, method: 'UPI' }, null);
    return app.prisma.wedding.findFirstOrThrow({ where: { sourceBookingId: booking.id } });
  }
  const functionsOf = (weddingId: string) =>
    app.prisma.weddingEvent.findMany({ where: { weddingId }, orderBy: { date: 'asc' }, include: { vendorBookings: { orderBy: { createdAt: 'asc' } }, tasks: true } });

  const servicesOutside = (weddingId: string) =>
    app.prisma.vendorBooking.findMany({ where: { weddingId, weddingEventId: null }, orderBy: { createdAt: 'asc' } });

  test('functions only for the occasions lines name; a service like Accommodation stays a service of the wedding with no function', async () => {
    const [vendor] = await fx.vendors(1);
    const w = await weddingFrom(
      [
        at(fx.line('Rooms for 9 Feb', 2700, 5, vendor.id, 'Accommodation'), 'Accommodation', '2027-02-09'),
        at(fx.line('Food (B + L + D) for 9 Feb', 1150, 60, vendor.id, 'Food'), 'Accommodation', '2027-02-09'),
        at(fx.line('Main hall', 30000, 1, vendor.id, 'Hall'), 'Wedding', '2027-02-10'),
        at(fx.line('Haldi stage', 15000, 1, undefined, 'Decoration'), 'Haldi', '2027-02-08'),
      ],
      500
    );
    const fns = await functionsOf(w.id);
    // "Accommodation" is not an occasion: no function is made up from it
    expect(fns.map((f) => [f.type, f.label, f.date.toISOString().slice(0, 10)])).toEqual([
      ['HALDI', null, '2027-02-08'],
      ['WEDDING', null, '2027-02-10'],
    ]);
    const [haldi, wedding] = fns;
    const loose = await servicesOutside(w.id);
    expect(loose.map((b) => [b.description, b.serviceCategory, b.serviceDate?.toISOString().slice(0, 10), b.quotedPrice])).toEqual([
      ['Rooms for 9 Feb', 'Accommodation', '2027-02-09', 13500],
      ['Food (B + L + D) for 9 Feb', 'Food', '2027-02-09', 69000],
    ]);
    expect(wedding.vendorBookings.map((b) => b.description)).toEqual(['Main hall']);
    for (const b of [...loose, ...wedding.vendorBookings]) {
      expect(b.weddingId).toBe(w.id);
      expect(b.agreedPrice).toBe((b.quotedPrice ?? 0) - (b.discountShare ?? 0));
    }
    // the vendorless line waits under its own function, and every rupee of the agreed amount is placed
    const assign = haldi.tasks.find((t) => t.title.startsWith('Assign a vendor for'));
    expect(assign).toBeDefined();
    const placed = [...loose, ...wedding.vendorBookings].reduce((s, b) => s + b.agreedPrice, 0) + (quotedPriceFromTask(assign!.description) ?? 0);
    expect(placed).toBe(13500 + 69000 + 30000 + 15000 - 500);
    // the "confirm the vendor" tasks of services outside a function are tasks of the wedding, under no function
    const looseTasks = await app.prisma.task.findMany({ where: { weddingId: w.id, weddingEventId: null, title: { startsWith: 'Confirm booking with' } } });
    expect(looseTasks.length).toBe(2);
  });

  test('D6: a line marked as a custom-named function makes an "Other" function with that name, on that line’s day', async () => {
    const [vendor] = await fx.vendors(1);
    const w = await weddingFrom(
      [
        { ...at(fx.line('Mayra lunch', 400, 80, vendor.id, 'Food'), 'Mayra', '2027-02-07'), customFunction: true } as Line,
        { ...at(fx.line('Mayra decor', 9000, 1, vendor.id, 'Decoration'), '  mayra ', '2027-02-07'), customFunction: true } as Line,
        at(fx.line('Main hall', 30000, 1, vendor.id, 'Hall'), 'Wedding', '2027-02-10'),
        // the same words without the mark stay a service: a name is never guessed to be a function
        at(fx.line('Mayra gifts', 5000, 1, vendor.id, 'Gifts'), 'Mayra', '2027-02-07'),
      ],
      0
    );
    const fns = await functionsOf(w.id);
    expect(fns.map((f) => [f.type, f.label, f.date.toISOString().slice(0, 10)])).toEqual([
      ['OTHER', 'Mayra', '2027-02-07'],
      ['WEDDING', null, '2027-02-10'],
    ]);
    expect(fns[0].vendorBookings.map((b) => b.description)).toEqual(['Mayra lunch', 'Mayra decor']);
    expect((await servicesOutside(w.id)).map((b) => b.description)).toEqual(['Mayra gifts']);
  });

  test('lines with no occasion make no function; a line Shaadi Shopping arranges itself has no vendor, task or work order', async () => {
    const [vendor] = await fx.vendors(1);
    const w = await weddingFrom(
      [fx.line('Decoration', 40000, 1, vendor.id), { ...fx.line('Welcome drinks', 5000, 1, undefined, 'Food'), arrangedBySs: true } as Line],
      0
    );
    expect(await functionsOf(w.id)).toEqual([]);
    const loose = await servicesOutside(w.id);
    expect(loose.map((b) => [b.description, b.provider, b.vendorId === null, b.status])).toEqual([
      ['Decoration', 'VENDOR', false, 'PENDING_VENDOR_CONFIRMATION'],
      ['Welcome drinks', 'SHAADI_SHOPPING', true, 'CONFIRMED'],
    ]);
    const own = loose[1];
    expect(await app.prisma.task.count({ where: { weddingId: w.id, title: { startsWith: 'Assign a vendor for' } } })).toBe(0);
    expect(await app.prisma.task.count({ where: { vendorBookingId: own.id } })).toBe(0);
    // the database keeps provider and vendor in step
    expect(await errorOf(app.prisma.vendorBooking.update({ where: { id: own.id }, data: { provider: 'VENDOR' } }))).not.toBeNull();
    // nothing to pay or issue for it
    const { payoutService } = await import('@/services/payout.service');
    expect((await errorOf(payoutService.calculatePayoutForBooking(w.id, own.id, null)))?.message).toContain('arranged by Shaadi Shopping');
    // cancelled: simply no longer needed — nothing goes back to "Assign a vendor"
    await ws.cancelVendorBooking(w.id, own.id, 'couple dropped it', null);
    expect((await app.prisma.vendorBooking.findUniqueOrThrow({ where: { id: own.id } })).status).toBe('CANCELLED');
    expect(await app.prisma.task.count({ where: { weddingId: w.id, title: { startsWith: 'Assign a vendor for' } } })).toBe(0);
    expect(await app.prisma.activityLog.findFirst({ where: { vendorBookingId: own.id, summary: { startsWith: 'Service cancelled: Shaadi Shopping' } } })).not.toBeNull();
  });

  test('staff move a service, take it out of its function, change its day, category and words; never another wedding’s function', async () => {
    const [vendor] = await fx.vendors(1);
    const w = await weddingFrom(
      [
        at(fx.line('Snacks', 200, 150, vendor.id, 'Food'), 'Wedding', '2027-02-10'),
        at(fx.line('Haldi stage', 23000, 1, vendor.id, 'Decoration'), 'Haldi', '2027-02-09'),
      ],
      0
    );
    const [haldi, wedding] = await functionsOf(w.id);
    const snacks = wedding.vendorBookings[0];
    await ws.updateVendorBookingDetails(w.id, snacks.id, { weddingEventId: haldi.id, serviceDate: '2027-02-09', serviceCategory: 'Snacks', description: 'Evening snacks' }, null);
    const moved = await app.prisma.vendorBooking.findUniqueOrThrow({ where: { id: snacks.id } });
    expect([moved.weddingEventId, moved.serviceDate?.toISOString().slice(0, 10), moved.serviceCategory, moved.description, moved.agreedPrice]).toEqual([haldi.id, '2027-02-09', 'Snacks', 'Evening snacks', 30000]);
    expect((await app.prisma.task.findFirstOrThrow({ where: { vendorBookingId: snacks.id } })).weddingEventId).toBe(haldi.id);
    const log = await app.prisma.activityLog.findFirst({ where: { vendorBookingId: snacks.id, summary: { contains: 'moved to Haldi' } } });
    expect(log?.summary).toContain('date 2027-02-10 → 2027-02-09');

    // "Not part of a function": the service stays on the wedding, its task follows
    await ws.updateVendorBookingDetails(w.id, snacks.id, { weddingEventId: null, serviceDate: '2027-02-09', serviceCategory: 'Snacks', description: 'Evening snacks' }, null);
    const out = await app.prisma.vendorBooking.findUniqueOrThrow({ where: { id: snacks.id } });
    expect([out.weddingId, out.weddingEventId]).toEqual([w.id, null]);
    expect((await app.prisma.task.findFirstOrThrow({ where: { vendorBookingId: snacks.id } })).weddingEventId).toBeNull();
    expect(await app.prisma.activityLog.findFirst({ where: { vendorBookingId: snacks.id, summary: { contains: 'taken out of its function' } } })).not.toBeNull();

    const other = await weddingFrom([at(fx.line('Hall', 20000, 1, vendor.id), 'Wedding', '2027-03-01')], 0, '2027-03-01');
    const [otherFn] = await functionsOf(other.id);
    expect((await errorOf(ws.updateVendorBookingDetails(w.id, snacks.id, { weddingEventId: otherFn.id, serviceDate: null, serviceCategory: null, description: null }, null)))?.message).toContain("this wedding's functions");
    expect((await errorOf(ws.updateVendorBookingDetails(w.id, snacks.id, { weddingEventId: haldi.id, serviceDate: '2027-02-31', serviceCategory: null, description: null }, null)))?.message).toContain('does not look right');
    // the database refuses a function of another wedding even when the service layer is bypassed
    expect(await errorOf(app.prisma.vendorBooking.update({ where: { id: snacks.id }, data: { weddingEventId: otherFn.id } }))).not.toBeNull();
  });

  test('once the work order is issued, its function and day stay; category and words can still change; the work order names the line', async () => {
    const [vendor] = await fx.vendors(1);
    const v = await app.prisma.vendor.findUniqueOrThrow({ where: { id: vendor.id }, select: { categoryId: true } });
    ownRateId = (await app.prisma.commissionRate.create({ data: { categoryId: v.categoryId, rate: 10, effectiveFrom: new Date(Date.now() - 1000) } })).id;
    const w = await weddingFrom(
      [at(fx.line('Food (B + L) for 11 Feb', 475, 120, vendor.id, 'Food'), 'Wedding', '2027-02-11'), at(fx.line('Haldi stage', 15000, 1, vendor.id, 'Decoration'), 'Haldi', '2027-02-09')],
      0
    );
    const [haldi, wedding] = await functionsOf(w.id);
    const food = wedding.vendorBookings[0];
    await wo.setPricing(w.id, food.id, { model: 'COMMISSION' }, null);
    await ws.updateVendorBookingStatus(w.id, food.id, 'CONFIRMED');
    const order = await app.prisma.vendorWorkOrder.findUniqueOrThrow({ where: { vendorBookingId: food.id } });
    expect(order.scope).toMatchObject({ functionDate: '2027-02-11', service: 'Food', packageName: 'Food (B + L) for 11 Feb' });

    const refused = await errorOf(ws.updateVendorBookingDetails(w.id, food.id, { weddingEventId: haldi.id, serviceDate: '2027-02-11', serviceCategory: 'Food', description: 'Food (B + L) for 11 Feb' }, null));
    expect(refused?.message).toContain(`Work order ${order.number} is issued`);
    await ws.updateVendorBookingDetails(w.id, food.id, { weddingEventId: wedding.id, serviceDate: '2027-02-11', serviceCategory: 'Catering', description: 'Lunch for 120' }, null);
    expect(await app.prisma.vendorBooking.findUniqueOrThrow({ where: { id: food.id }, select: { serviceCategory: true, description: true, weddingEventId: true } })).toEqual({ serviceCategory: 'Catering', description: 'Lunch for 120', weddingEventId: wedding.id });
  });
});
