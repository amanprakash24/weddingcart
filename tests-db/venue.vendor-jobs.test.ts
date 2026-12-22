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
  let invoices: typeof import('@/services/vendorInvoice.service').vendorInvoiceService;
  let bills: typeof import('@/services/venueBill.service').venueBillService;
  let profileSvc: ReturnType<typeof import('@/services/venueProfile.service').createVenueProfileService>;
  let gstinCheck: typeof import('@/lib/venue/profile').gstinCheckCharacter;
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
    invoices = (await import('@/services/vendorInvoice.service')).vendorInvoiceService;
    bills = (await import('@/services/venueBill.service')).venueBillService;
    profileSvc = (await import('@/services/venueProfile.service')).createVenueProfileService();
    gstinCheck = (await import('@/lib/venue/profile')).gstinCheckCharacter;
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

  // ---- Steps 2 and 3: the vendor's own invoice, GST on top, payments in parts, Deductions / Extras, the final hold ----
  let job2 = '';
  let invoice2 = '';
  const inP = <T>(fn: () => Promise<T>) => runInScope({ ...scopeP, userId: users[2] }, fn);

  test('accepting made the vendor’s own invoice, in their own series — cancelled with the job', async () => {
    const inv = await runAsSystem('test: read the invoice', () => app.prisma.vendorInvoice.findUniqueOrThrow({ where: { vendorBookingId: jobId } }));
    const prefixP = (await app.prisma.business.findUniqueOrThrow({ where: { id: scopeP.businessId }, select: { numberPrefix: true } })).numberPrefix;
    expect(prefixP).toBeTruthy();
    expect(inv.number.startsWith(`${prefixP}-BILL-`)).toBe(true);
    expect(inv).toMatchObject({ gstRate: 0, status: 'CANCELLED', billedToBusinessId: scopeA.businessId, issuerBusinessId: scopeP.businessId });
    expect((inv.billedTo as { name: string }).name).toBe(nameA);
  });

  test('the vendor sets a GST number: the rate is asked for, then saved', async () => {
    const first14 = '10ABCDE1234F1Z';
    const gstin = first14 + gstinCheck(first14);
    const name = (await inP(() => profileSvc.get())).name;
    const refused = await inP(() => profileSvc.update({ name, gstin, gstRate: '' }));
    expect(refused).toMatchObject({ errors: { gstRate: expect.any(String) } });
    const saved = await inP(() => profileSvc.update({ name, gstin, gstRate: '18' }));
    expect(saved).toMatchObject({ gstin, gstRate: 18 });
  });

  test('a new job: the invoice adds 18% GST on top of the agreed amount', async () => {
    const r = await inA(() => jobs.add(weddingId, { vendorId: photographerId, weddingEventId: haldiId, service: 'Videography', pay: '20000' }));
    if ('errors' in r) throw new Error(JSON.stringify(r.errors));
    job2 = r.data.jobs.find((j) => j.service === 'Videography')!.id;
    await asPlatform(() => portal.respond({ vendorId: photographerId, userId: users[2] }, job2, { answer: 'CONFIRM' }));
    const j = (await inA(() => jobs.list(weddingId))).jobs.find((x) => x.id === job2)!;
    expect(j).toMatchObject({ pay: 23600, taxable: 20000, gst: 3600, gstRate: 18, owed: 23600, canPay: true, canAdjust: true, canCheck: true, verified: false });
    expect(j.invoice?.cancelled).toBe(false);
    invoice2 = j.invoice!.id;
  });

  test('the venue pays in parts; the final payment waits for “Work checked” or a reason', async () => {
    const after = await inA(() => jobs.pay(weddingId, job2, { amount: '10000', paidOn: new Date().toISOString().slice(0, 10), method: 'UPI', reference: 'UTR1' }));
    expect(after.jobs.find((x) => x.id === job2)).toMatchObject({ paid: 10000, owed: 13600 });
    expect((await errorOf(inA(() => jobs.pay(weddingId, job2, { amount: '20000', paidOn: new Date().toISOString().slice(0, 10), method: 'UPI' }))))?.message).toContain('more than is left');
    expect((await errorOf(inA(() => jobs.pay(weddingId, job2, { amount: '13600', paidOn: new Date().toISOString().slice(0, 10), method: 'UPI' }))))?.message).toContain('final payment');
    expect((await errorOf(inB(() => jobs.pay(weddingId, job2, { amount: '100', paidOn: new Date().toISOString().slice(0, 10), method: 'UPI' }))))?.name).toBe('NotFoundError');
    // Money → To pay lists what is still owed to the vendor — the same figure as the event's Vendors card — and counts it in the totals
    const toPay = await inA(() => bills.toPay({}));
    expect(toPay.vendorJobs.items.find((x) => x.jobId === job2)).toMatchObject({ owed: 13600, paid: 10000, pay: 23600, verified: false, event: { id: weddingId } });
    expect(toPay.summary.vendorOwed).toBe(toPay.vendorJobs.owed);
    expect(toPay.summary.owed).toBeGreaterThanOrEqual(13600);
    const summary = await inA(() => bills.summary());
    expect(summary).toMatchObject({ vendorOwed: toPay.vendorJobs.owed, vendorCount: toPay.vendorJobs.count });
    expect((await inA(() => bills.toPay({ weddingId: 'another-event' }))).vendorJobs.items).toHaveLength(0);
    // another venue sees none of it
    expect((await inB(() => bills.toPay({}))).vendorJobs).toEqual({ items: [], owed: 0, count: 0 });
    expect(await inB(() => bills.summary())).toMatchObject({ vendorOwed: 0, vendorCount: 0 });
  });

  test('a Deduction needs a note, is its own line, recalculates GST and never goes below what was paid', async () => {
    expect((await errorOf(inA(() => jobs.adjust(weddingId, job2, { kind: 'DECREASE', amount: '2000', reason: '' }))))?.message).toContain('note');
    expect((await errorOf(inA(() => jobs.adjust(weddingId, job2, { kind: 'INCREASE', amount: '2000', reason: 'Price up' }))))?.message).toContain('Deduction or Extra');
    const after = await inA(() => jobs.adjust(weddingId, job2, { kind: 'DECREASE', amount: '2000', reason: 'Arrived 2 hours late' }));
    expect(after.jobs.find((x) => x.id === job2)).toMatchObject({ taxable: 18000, gst: 3240, pay: 21240, owed: 11240, changes: [{ label: 'Deduction', amount: -2000, note: 'Arrived 2 hours late' }] });
    // 8,000 + 18% = 9,440 would be below the 10,000 already paid
    expect((await errorOf(inA(() => jobs.adjust(weddingId, job2, { kind: 'DECREASE', amount: '10000', reason: 'Too much' }))))?.message).toContain('below');
    const extra = await inA(() => jobs.adjust(weddingId, job2, { kind: 'EXTRA_WORK', amount: '1000', reason: 'One more hour' }));
    expect(extra.jobs.find((x) => x.id === job2)).toMatchObject({ taxable: 19000, pay: 22420 });
  });

  test('the vendor sees their invoice: their letterhead, each change with its note, GST, payments — never the customer side', async () => {
    const v = await asPlatform(() => invoices.forVendor(photographerId, invoice2));
    expect(v).toMatchObject({ gstRate: 18, taxable: 19000, gst: 3420, cgst: 1710, sgst: 1710, total: 22420, paid: 10000, balance: 12420, billedTo: { name: nameA } });
    expect(v.lines.map((l) => [l.label, l.amount, l.note])).toEqual([[expect.stringContaining('Videography'), 20000, expect.any(String)], ['Deduction', -2000, 'Arrived 2 hours late'], ['Extra', 1000, 'One more hour']]);
    expect(v.receipts).toHaveLength(1);
    expect((await errorOf(asPlatform(() => invoices.forVendor(vendorIds[1], invoice2))))?.name).toBe('NotFoundError');
    expect((await errorOf(inB(() => invoices.forBooker(weddingId, invoice2))))?.name).toBe('NotFoundError');
    expect((await inA(() => invoices.forBooker(weddingId, invoice2))).total).toBe(22420);
    const money = await asPlatform(() => payments.forVendor(photographerId));
    expect(money.works.find((w) => w.id === job2)).toMatchObject({ payable: 22420, gst: 3420, invoice: { id: invoice2 } });
  });

  test('a wrong payment is reversed with a reason; after “Work checked” the final payment goes through', async () => {
    const listed = (await inA(() => jobs.list(weddingId))).jobs.find((x) => x.id === job2)!;
    const pid = listed.payments[0].id;
    expect((await errorOf(inA(() => jobs.reversePayment(weddingId, pid, ''))))?.name).toBe('ValidationError');
    const rev = await inA(() => jobs.reversePayment(weddingId, pid, 'Typed the wrong UTR'));
    expect(rev.jobs.find((x) => x.id === job2)).toMatchObject({ paid: 0, owed: 22420, payments: [{ voided: true, voidReason: 'Typed the wrong UTR' }] });
    const checked = await inA(() => jobs.checkWork(weddingId, job2));
    expect(checked.jobs.find((x) => x.id === job2)).toMatchObject({ verified: true, standing: 'COMPLETED', canCheck: false });
    const paid = await inA(() => jobs.pay(weddingId, job2, { amount: '22420', paidOn: new Date().toISOString().slice(0, 10), method: 'BANK_TRANSFER' }));
    expect(paid.jobs.find((x) => x.id === job2)).toMatchObject({ paid: 22420, owed: 0, canPay: false });
    // paid in full: off Money → To pay
    expect((await inA(() => bills.toPay({}))).vendorJobs.items.some((x) => x.jobId === job2)).toBe(false);
    const v = await asPlatform(() => invoices.forVendor(photographerId, invoice2));
    expect(v).toMatchObject({ balance: 0, workVerified: true });
    // the invoice itself can never be edited
    expect(await errorOf(runAsSystem('test: try to edit', () => app.prisma.vendorInvoice.update({ where: { id: invoice2 }, data: { gstRate: 5 } })))).toBeTruthy();
  });

  test('the venue’s own invoices to its customer are listed for venue A only', async () => {
    const svc = (await import('@/services/venueClientInvoice.service')).venueClientInvoiceService;
    expect(await inA(() => svc.list(weddingId))).toEqual([]); // this test event has no customer invoices
    expect((await errorOf(inB(() => svc.list(weddingId))))?.name).toBe('NotFoundError');
    expect((await errorOf(inA(() => svc.printable(weddingId, 'no-such-invoice'))))?.name).toBe('NotFoundError');
  });
});
