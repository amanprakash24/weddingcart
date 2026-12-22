/// <reference types="bun-types" />
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { PLATFORM_SCOPE, runAsSystem, runInScope, type Scope } from '@/lib/ownership/scope';
import { dbDescribe, loadApp, type App } from './helpers/app';
import { createFixtures, type Fixtures } from './helpers/fixtures';

// Venue → vendor jobs, step 1 (22 Dec 2026), on a real database through the real services and three real vendor logins: venue A
// books a Vivah OS photographer for its own event at a fixed amount (and a private customer price); the photographer sees the job in
// their own app — booked by venue A, their amount only — and confirms; the work order is issued under venue A's number prefix, with
// venue A's terms; the job shows on venue A's cost sheet; venue B and Shaadi Shopping see none of it, and the finance log files it
// under venue A. Cancelling needs a reason, cancels the work order, and puts no "assign a vendor" task back.
dbDescribe('a venue books a Vivah OS vendor for its own event (real database)', () => {
  let app: App;
  let fx: Fixtures;
  let jobs: typeof import('@/services/venueVendorJob.service').venueVendorJobService;
  let portal: typeof import('@/services/venuePortal.service').venuePortalService;
  let woService: typeof import('@/services/vendorWorkOrder.service').vendorWorkOrderService;
  let payments: typeof import('@/services/vendorPayment.service').vendorPaymentService;
  let costSheet: typeof import('@/services/venueCostSheet.service').venueCostSheetService;
  let businessSvc: typeof import('@/services/venueBusiness.service').venueBusinessService;
  let settings: typeof import('@/services/venueSettings.service').venueSettingsService;
  const users: string[] = [];
  const vendorIds: string[] = [];
  let scopeA: Extract<Scope, { kind: 'BUSINESS' }>;
  let scopeB: Extract<Scope, { kind: 'BUSINESS' }>;
  let scopeP: Extract<Scope, { kind: 'BUSINESS' }>;
  let photographerId = '';
  let outsideVendorId = ''; // a listing with no Vivah OS login
  let weddingId = '';
  let haldiId = '';
  let jobId = '';
  let prefixA = '';
  let nameA = '';
  const inA = <T>(fn: () => Promise<T>) => runInScope({ ...scopeA, userId: users[0] }, fn);
  const inB = <T>(fn: () => Promise<T>) => runInScope(scopeB, fn);
  const asPlatform = <T>(fn: () => Promise<T>) => runInScope(PLATFORM_SCOPE, fn);
  const errorOf = async (p: Promise<unknown>) => (await p.then(() => null, (e: Error) => e)) as Error | null;
  const later = (days: number) => new Date(Date.now() + days * 86_400_000);

  beforeAll(async () => {
    app = await loadApp();
    fx = createFixtures(app);
    await runAsSystem('test set-up', () => fx.purge());
    jobs = (await import('@/services/venueVendorJob.service')).venueVendorJobService;
    portal = (await import('@/services/venuePortal.service')).venuePortalService;
    woService = (await import('@/services/vendorWorkOrder.service')).vendorWorkOrderService;
    payments = (await import('@/services/vendorPayment.service')).vendorPaymentService;
    costSheet = (await import('@/services/venueCostSheet.service')).venueCostSheetService;
    businessSvc = (await import('@/services/venueBusiness.service')).venueBusinessService;
    settings = (await import('@/services/venueSettings.service')).venueSettingsService;
    const [{ id: anyVendorId }] = await runAsSystem('test set-up', () => fx.vendors(1));
    const { categoryId } = await app.prisma.vendor.findUniqueOrThrow({ where: { id: anyVendorId }, select: { categoryId: true } });
    // Venue A, venue B and a photographer — each the test's own listing with its own login.
    for (const [i, label] of ['A', 'B', 'P'].entries()) {
      const v = await app.prisma.vendor.create({ data: { slug: `dbtest-vj-${label.toLowerCase()}-${fx.runId}`, name: `DBTEST VJ ${label === 'P' ? 'Photographer' : `Venue ${label}`} ${fx.runId}`, categoryId, city: 'Patna', priceMin: 1, priceMax: 2, image: 'x', description: 'x', status: 'PUBLISHED' } });
      vendorIds.push(v.id);
      const u = await app.prisma.user.create({ data: { phone: `94100${fx.runId.replace(/\D/g, '').padEnd(4, '0').slice(0, 4)}${i}`, roles: { create: { role: 'VENDOR' } } } });
      users.push(u.id);
      await app.prisma.vendorProfile.create({ data: { userId: u.id, vendorId: v.id } });
    }
    photographerId = vendorIds[2];
    scopeA = (await businessSvc.scopeForVendorLogin(users[0]))!;
    scopeB = (await businessSvc.scopeForVendorLogin(users[1]))!;
    scopeP = (await businessSvc.scopeForVendorLogin(users[2]))!;
    expect(scopeP.businessId).toBeTruthy(); // the photographer is on Vivah OS: a business stands behind the listing
    prefixA = (await inA(() => settings.get())).numberPrefix ?? '';
    nameA = (await app.prisma.business.findUniqueOrThrow({ where: { id: scopeA.businessId }, select: { name: true } })).name;
    outsideVendorId = (await app.prisma.vendor.create({ data: { slug: `dbtest-vj-out-${fx.runId}`, name: `DBTEST VJ Outside ${fx.runId}`, categoryId, city: 'Patna', priceMin: 1, priceMax: 2, image: 'x', description: 'x', status: 'PUBLISHED' } })).id;
    vendorIds.push(outsideVendorId);

    // Venue A's own event, with a Haldi.
    const w = await inA(() =>
      app.prisma.wedding.create({
        data: { weddingNumber: `DBTEST-VJ-${fx.runId}`, source: 'CRM', primaryDate: later(40), city: 'Patna', business: { connect: { id: scopeA.businessId } }, events: { create: [{ type: 'HALDI', date: later(39), city: 'Patna' }] } },
        select: { id: true, events: { select: { id: true } } },
      })
    );
    weddingId = w.id;
    haldiId = w.events[0].id;
  });

  afterAll(async () => {
    if (!app) return;
    const ids = [scopeA?.businessId, scopeB?.businessId, scopeP?.businessId].filter(Boolean) as string[];
    await runAsSystem('test clean-up', async () => {
      await app.prisma.vendorPayment.deleteMany({ where: { vendorBooking: { weddingId } } });
      await app.prisma.wedding.deleteMany({ where: { businessId: { in: ids } } }); // cascades its functions, jobs, work orders, tasks, history
    });
    await app.prisma.businessMember.deleteMany({ where: { userId: { in: users } } });
    await app.prisma.business.deleteMany({ where: { id: { in: ids } } });
    await app.prisma.vendorProfile.deleteMany({ where: { userId: { in: users } } });
    await app.prisma.user.deleteMany({ where: { id: { in: users } } });
    await app.prisma.vendor.deleteMany({ where: { id: { in: vendorIds } } });
    if (fx) await runAsSystem('test clean-up', () => fx.purge());
  });

  test('the venue finds Vivah OS vendors by name — never its own listing, never one without a login', async () => {
    const found = await inA(() => jobs.searchVendors(`DBTEST VJ`));
    const ids = found.map((v) => v.id);
    expect(ids).toContain(photographerId);
    expect(ids).toContain(vendorIds[1]); // venue B is on Vivah OS too
    expect(ids).not.toContain(vendorIds[0]); // its own
    expect(ids).not.toContain(outsideVendorId); // no login
  });

  test('books the photographer for the Haldi: waiting for them, what the venue pays, its private customer price', async () => {
    const refused = await inA(() => jobs.add(weddingId, { vendorId: outsideVendorId, service: 'Photography', pay: '25000' }));
    expect(refused).toEqual({ errors: { vendorId: 'This vendor is not on Vivah OS yet — add them as a supplier instead' } });
    expect(await inA(() => jobs.add(weddingId, { vendorId: photographerId, service: '', pay: '' }))).toMatchObject({ errors: { service: expect.any(String), pay: expect.any(String) } });

    const r = await inA(() => jobs.add(weddingId, { vendorId: photographerId, weddingEventId: haldiId, service: 'Photography', description: 'Candid, 200 photos', pay: '25,000', charge: '30000' }));
    if ('errors' in r) throw new Error(JSON.stringify(r.errors));
    expect(r.data.jobs).toHaveLength(1);
    const job = r.data.jobs[0];
    jobId = job.id;
    expect(job).toMatchObject({ service: 'Photography', description: 'Candid, 200 photos', function: { id: haldiId, name: 'Haldi' }, standing: 'WAITING', pay: 25000, charge: 30000, paid: 0, owed: 0, workOrder: null, canCancel: true });
    expect(r.data.totals).toEqual({ cost: 0, paid: 0, owed: 0 }); // nothing is owed until the vendor confirms
    const row = await inA(() => app.prisma.vendorBooking.findUniqueOrThrow({ where: { id: jobId }, select: { pricingModel: true, vendorPrice: true, agreedPrice: true, status: true } }));
    expect(row).toEqual({ pricingModel: 'FIXED', vendorPrice: 25000, agreedPrice: 30000, status: 'PENDING_VENDOR_CONFIRMATION' });
  });

  test('venue B and Shaadi Shopping see none of it', async () => {
    expect((await errorOf(inB(() => jobs.list(weddingId))))?.name).toBe('NotFoundError');
    expect(await inB(() => app.prisma.vendorBooking.count({ where: { vendorId: photographerId } }))).toBe(0);
    expect(await asPlatform(() => app.prisma.vendorBooking.count({ where: { vendorId: photographerId } }))).toBe(0);
    expect((await asPlatform(() => payments.forWedding(weddingId, { seesCommission: true }))).vendors).toEqual([]);
  });

  test('the photographer sees the job in their own app — booked by venue A, their amount only, never the customer price', async () => {
    const dash = await asPlatform(() => portal.getDashboard(photographerId, { seesMoney: true }));
    const mine = dash.bookings.filter((b) => b.id === jobId);
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ bookingStatus: 'PENDING_VENDOR_CONFIRMATION', amount: 25000, bookedBy: nameA, event: { function: 'HALDI', service: 'Photography' } });
    expect(JSON.stringify(dash)).not.toContain('30000');
    const money = await asPlatform(() => payments.forVendor(photographerId));
    expect(money.works.find((w) => w.id === jobId)).toMatchObject({ payable: 25000, bookedBy: nameA });
    expect(JSON.stringify(money)).not.toContain('30000');
    // another vendor cannot answer it
    expect((await errorOf(asPlatform(() => portal.respond({ vendorId: vendorIds[1], userId: users[1] }, jobId, { answer: 'CONFIRM' }))))?.name).toBe('NotFoundError');
  });

  test('confirming issues the work order under venue A’s prefix, naming venue A as the payer', async () => {
    const answered = await asPlatform(() => portal.respond({ vendorId: photographerId, userId: users[2] }, jobId, { answer: 'CONFIRM' }));
    expect(answered.status).toBe('CONFIRMED');
    const wo = await runAsSystem('test: read the work order', () => app.prisma.vendorWorkOrder.findUniqueOrThrow({ where: { vendorBookingId: jobId } }));
    expect(prefixA).toBeTruthy();
    expect(wo.number.startsWith(`${prefixA}-WO-`)).toBe(true);
    expect(wo).toMatchObject({ pricingModel: 'FIXED', vendorPayable: 25000, clientPrice: 30000, margin: 5000, commissionAmount: null, issuedById: users[2] });
    expect((wo.scope as { terms: string }).terms).toContain(`Payments are made by ${nameA}`);

    const view = await asPlatform(() => woService.forVendor(photographerId, wo.id));
    expect(view).toMatchObject({ number: wo.number, vendorPayable: 25000, issuer: { name: nameA, isPlatform: false } });
    expect(JSON.stringify(view)).not.toContain('30000');
    expect(JSON.stringify(view)).not.toContain('margin');
    expect((await errorOf(asPlatform(() => woService.forVendor(vendorIds[1], wo.id))))?.name).toBe('NotFoundError');

    // the venue sees it confirmed, owed, and on the event's cost sheet
    const screen = await inA(() => jobs.list(weddingId));
    expect(screen.jobs[0]).toMatchObject({ standing: 'CONFIRMED', pay: 25000, owed: 25000, workOrder: { number: wo.number, cancelled: false } });
    expect(screen.totals).toEqual({ cost: 25000, paid: 0, owed: 25000 });
    const sheet = await inA(() => costSheet.get(weddingId));
    expect(sheet.vendors).toEqual({ count: 1, cost: 25000, paid: 0, owed: 25000 });
    expect(sheet.totals.actual).toBe(25000);
  });

  test('the finance log files the job under venue A — not in front of the founder', async () => {
    const events = await runAsSystem('test: read the finance log', () => app.prisma.financeEvent.findMany({ where: { tableName: { in: ['vendor_bookings', 'vendor_work_orders'] }, rowId: { in: [jobId] } }, select: { businessId: true } }));
    expect(events.length).toBeGreaterThan(0);
    expect(new Set(events.map((e) => e.businessId))).toEqual(new Set([scopeA.businessId]));
    const woEvents = await runAsSystem('test: read the finance log', async () => {
      const wo = await app.prisma.vendorWorkOrder.findUniqueOrThrow({ where: { vendorBookingId: jobId }, select: { id: true } });
      return app.prisma.financeEvent.findMany({ where: { tableName: 'vendor_work_orders', rowId: wo.id }, select: { businessId: true } });
    });
    expect(woEvents.map((e) => e.businessId)).toEqual([scopeA.businessId]);
  });

  test('the vendor marks the work done, as venue A', async () => {
    await asPlatform(() => portal.markDone({ vendorId: photographerId, userId: users[2] }, jobId, 'All photos delivered'));
    expect((await inA(() => jobs.list(weddingId))).jobs[0].standing).toBe('DONE_BY_VENDOR');
  });

  test('cancelling needs a reason; it cancels the work order and puts no “assign a vendor” task back', async () => {
    expect((await errorOf(inA(() => jobs.cancel(weddingId, jobId, 'no'))))?.name).toBe('ValidationError');
    expect((await errorOf(inB(() => jobs.cancel(weddingId, jobId, 'Not needed any more'))))?.name).toBe('NotFoundError');
    const after = await inA(() => jobs.cancel(weddingId, jobId, 'Customer brought their own photographer'));
    expect(after.jobs[0]).toMatchObject({ standing: 'CANCELLED', workOrder: { cancelled: true }, canCancel: false });
    expect(after.totals).toEqual({ cost: 0, paid: 0, owed: 0 });
    const wo = await runAsSystem('test: read the work order', () => app.prisma.vendorWorkOrder.findUniqueOrThrow({ where: { vendorBookingId: jobId }, select: { status: true, cancelReason: true } }));
    expect(wo).toEqual({ status: 'CANCELLED', cancelReason: 'Customer brought their own photographer' });
    expect(await inA(() => app.prisma.task.count({ where: { weddingId, title: { startsWith: 'Assign a vendor' } } }))).toBe(0);
  });
});
