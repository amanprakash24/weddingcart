/// <reference types="bun-types" />
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { dbDescribe, loadApp, type App } from './helpers/app';
import { createFixtures, type Fixtures } from './helpers/fixtures';

// 2 Dec 2026, on a real database: correcting a confirmed service whose work order is already issued — the shape of a wedding made before
// lines carried their function and day (everything under one function, empty description / category / date). Staff tick "re-issue the
// work order" in Edit details: the old work order is cancelled and kept, the corrected service gets a new one with a new number, same
// amount. Not possible once money hangs on it. Deleting the then-empty last function is allowed and keeps every service and its history.
dbDescribe('Re-issuing a work order with corrected details (real database)', () => {
  let app: App;
  let fx: Fixtures;
  let ws: typeof import('@/services/weddingWorkspace.service').weddingWorkspaceService;
  let wo: typeof import('@/services/vendorWorkOrder.service').vendorWorkOrderService;
  let pay: typeof import('@/services/vendorPayment.service').vendorPaymentService;
  let ownRateId: string | null = null;
  let weddingId: string;
  let fnId: string;
  const errorOf = async (p: Promise<unknown>) => (await p.then(() => null, (e: Error) => e)) as Error | null;
  const keep = { serviceCategory: null, description: null };

  beforeAll(async () => {
    app = await loadApp();
    fx = createFixtures(app);
    await fx.purge();
    ws = (await import('@/services/weddingWorkspace.service')).weddingWorkspaceService;
    wo = (await import('@/services/vendorWorkOrder.service')).vendorWorkOrderService;
    pay = (await import('@/services/vendorPayment.service')).vendorPaymentService;
    const [vendor] = await fx.vendors(1);
    const v = await app.prisma.vendor.findUniqueOrThrow({ where: { id: vendor.id }, select: { categoryId: true } });
    ownRateId = (await app.prisma.commissionRate.create({ data: { categoryId: v.categoryId, rate: 10, effectiveFrom: new Date(Date.now() - 1000) } })).id;
    const c = await fx.consultation({ name: 'DBTEST reissue', weddingDate: '2027-01-11', guestCount: 120 });
    // all lines under one function, as weddings made before PR A were
    const { booking } = await fx.confirmedBooking(c.id, {
      advance: 10000,
      items: [fx.atWedding(fx.line('Rooms', 2500, 5, vendor.id, 'Accommodation')), fx.atWedding(fx.line('Food', 900, 40, vendor.id, 'Catering')), fx.atWedding(fx.line('Snacks', 150, 100, undefined, 'Snacks'))],
    });
    weddingId = (await app.convertBookingToWedding(booking.id)).id;
    fnId = (await app.prisma.weddingEvent.findFirstOrThrow({ where: { weddingId } })).id;
    for (const b of await app.prisma.vendorBooking.findMany({ where: { weddingId } })) {
      await wo.setPricing(weddingId, b.id, { model: 'COMMISSION' }, null);
      await ws.updateVendorBookingStatus(weddingId, b.id, 'CONFIRMED');
    }
  });
  afterAll(async () => {
    if (fx) await fx.purge();
    if (app && ownRateId) await app.prisma.commissionRate.delete({ where: { id: ownRateId } }).catch(() => undefined);
  });

  const services = () => app.prisma.vendorBooking.findMany({ where: { weddingId }, include: { workOrder: true }, orderBy: { createdAt: 'asc' } });

  test('without the tick the function and date stay locked, and the message says how to change them', async () => {
    const [rooms] = await services();
    const e = await errorOf(ws.updateVendorBookingDetails(weddingId, rooms.id, { weddingEventId: null, serviceDate: '2027-01-10', ...keep }, null));
    expect(e?.message).toContain('re-issue the work order');
  });

  test('re-issue: the old work order is cancelled and kept; the corrected service has a new one, same amount', async () => {
    const [rooms] = await services();
    const oldNumber = rooms.workOrder!.number;
    const fresh = await ws.updateVendorBookingDetails(weddingId, rooms.id, { weddingEventId: null, serviceDate: '2027-01-10', serviceCategory: 'Accommodation', description: 'Rooms for 10 Jan', reissueWorkOrder: true }, null);
    const all = await services();
    const old = all.find((b) => b.id === rooms.id)!;
    const now = all.find((b) => b.id === fresh.id)!;
    expect([old.status, old.workOrder?.status, old.workOrder?.cancelReason]).toEqual(['CANCELLED', 'CANCELLED', `Re-issued as ${now.workOrder!.number} with corrected details`]);
    expect([now.status, now.weddingEventId, now.serviceDate?.toISOString().slice(0, 10), now.serviceCategory, now.description]).toEqual(['CONFIRMED', null, '2027-01-10', 'Accommodation', 'Rooms for 10 Jan']);
    expect(now.workOrder!.number).not.toBe(oldNumber);
    expect([now.workOrder!.status, now.workOrder!.vendorPayable, now.agreedPrice, now.vendorId]).toEqual(['ISSUED', old.workOrder!.vendorPayable, old.agreedPrice, old.vendorId]);
    expect((now.workOrder!.scope as { functionDate: string }).functionDate).toBe('2027-01-10');
    expect(await app.prisma.activityLog.findFirst({ where: { vendorBookingId: now.id, summary: { contains: `${oldNumber} cancelled and re-issued as ${now.workOrder!.number}` } } })).not.toBeNull();
    // the vendor's money view counts the work once
    const money = await pay.forWedding(weddingId, { seesCommission: true });
    const confirmed = all.filter((b) => b.status === 'CONFIRMED');
    expect([money.totals.works, money.totals.workValue]).toEqual([confirmed.length, confirmed.reduce((t, b) => t + b.agreedPrice, 0)]); // the cancelled one is not owed
  });

  test('once a payment or an adjustment is recorded, re-issuing is refused and nothing changes', async () => {
    const food = (await services()).find((b) => b.description === 'Food (Wedding)' || b.description === 'Food')!;
    await pay.record(weddingId, food.id, { amount: 1000, paidOn: '2026-12-01', method: 'UPI' }, null);
    const e = await errorOf(ws.updateVendorBookingDetails(weddingId, food.id, { weddingEventId: null, serviceDate: '2027-01-10', ...keep, reissueWorkOrder: true }, null));
    expect(e?.message).toContain('a payment is already recorded');
    expect((await app.prisma.vendorBooking.findUniqueOrThrow({ where: { id: food.id }, include: { workOrder: true } })).workOrder?.status).toBe('ISSUED');
  });

  test('the last function can be deleted once empty: cancelled services, their work orders and waiting quoted services stay on the wedding', async () => {
    const food = (await services()).find((b) => b.status === 'CONFIRMED' && b.weddingEventId === fnId)!;
    // a confirmed vendor still blocks it
    expect((await errorOf(ws.deleteFunction(weddingId, fnId, null)))?.message).toContain('booked for this function');
    await ws.updateVendorBookingDetails(weddingId, food.id, { weddingEventId: null, serviceDate: null, ...keep, reissueWorkOrder: true }, null).catch(() => undefined); // has a payment: refused
    await app.prisma.vendorBooking.update({ where: { id: food.id }, data: { weddingEventId: null } }); // (staff would move it via the vendor; here directly)
    const before = await services();
    await ws.deleteFunction(weddingId, fnId, null);
    expect(await app.prisma.weddingEvent.count({ where: { weddingId } })).toBe(0);
    const after = await services();
    expect(after.map((b) => b.id).sort()).toEqual(before.map((b) => b.id).sort());
    expect(after.filter((b) => b.status === 'CANCELLED').map((b) => b.workOrder?.status)).toEqual(['CANCELLED']);
    expect(after.every((b) => b.weddingEventId === null)).toBe(true);
    const snacks = await app.prisma.task.findFirstOrThrow({ where: { weddingId, title: { startsWith: 'Assign a vendor for' } } });
    expect([snacks.status, snacks.weddingEventId]).toEqual(['PENDING', null]);
  });
});
