/// <reference types="bun-types" />
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { runAsSystem, runInScope, type Scope } from '@/lib/ownership/scope';
import { dbDescribe, loadApp, type App } from './helpers/app';
import { createFixtures, type Fixtures } from './helpers/fixtures';

// Vendor edits after approval through approved profile versions (vendor registration plan, PR 8), on a real database through the
// real services: the plan's version tests. A vendor's change shows nothing until approved; approval applies it and records the next
// version in one transaction; rejection changes nothing; two requests on one version cannot silently undo each other; a failure
// mid-way changes nothing; restore makes a new version; versions cannot be changed; bookings, holds and sent quotations are untouched.
dbDescribe('approved profile versions (real database)', () => {
  let app: App;
  let fx: Fixtures;
  let listing: typeof import('@/services/vendorProfileVersion.service').vendorListingService;
  let versions: typeof import('@/services/vendorProfileVersion.service').vendorProfileVersionService;
  let applications: typeof import('@/services/vendorApplication.service').vendorApplicationService;
  let publicProperty: typeof import('@/services/venuePublicProperty.service').venuePublicPropertyService;
  let scope: Extract<Scope, { kind: 'BUSINESS' }>;
  let vendorId = '';
  let ownerId = '';
  let staffId = '';
  let founderId = '';
  let hall = '';
  let venueCat = '';
  const madeCategories: string[] = [];
  const vendorIds: string[] = [];
  const userIds: string[] = [];

  const inV = <T>(fn: () => Promise<T>) => runInScope(scope, fn);
  const sys = <T>(fn: () => Promise<T>) => runAsSystem('test', fn);
  const outcome = (p: Promise<unknown>) => p.then(() => null, (e: Error) => e);
  const live = () => app.prisma.vendor.findUniqueOrThrow({ where: { id: vendorId }, select: { name: true, description: true, profileVersion: true } });
  const rowOf = async () => (await app.prisma.vendorCategory.findFirstOrThrow({ where: { vendorId, isPrimary: true }, select: { id: true } })).id;
  const venueInput = (name: string, seated = 300) => ({ property: { propertyType: 'BANQUET' }, spaces: [{ id: hall, name, kind: 'HALL', seatedCapacity: seated }] });
  async function request(input: Record<string, unknown>) {
    return (await inV(() => listing.submit(input as never, ownerId))).id;
  }

  beforeAll(async () => {
    app = await loadApp();
    fx = createFixtures(app);
    await fx.purge();
    ({ vendorListingService: listing, vendorProfileVersionService: versions } = await import('@/services/vendorProfileVersion.service'));
    applications = (await import('@/services/vendorApplication.service')).vendorApplicationService;
    publicProperty = (await import('@/services/venuePublicProperty.service')).venuePublicPropertyService;
    const found = await app.prisma.category.findUnique({ where: { slug: 'venue' }, select: { id: true } });
    venueCat = found?.id ?? (await app.prisma.category.create({ data: { slug: 'venue', name: 'Venues', description: 'DBTEST', image: 'x', icon: 'x' }, select: { id: true } })).id;
    if (!found) madeCategories.push(venueCat);
    const v = await app.prisma.vendor.create({ data: { slug: `dbtest-versions-${fx.runId}`, name: `DBTEST Versions ${fx.runId}`, categoryId: venueCat, city: 'Patna', priceMin: 1, priceMax: 2, image: 'https://example.test/a.jpg', images: ['https://example.test/a.jpg'], description: 'DBTEST old about', status: 'PUBLISHED' } });
    vendorId = v.id;
    vendorIds.push(v.id);
    const owner = await app.prisma.user.create({ data: { name: 'DBTEST Owner', phone: `96000${fx.runId.replace(/\D/g, '').padEnd(5, '0').slice(0, 5)}`, roles: { create: { role: 'VENDOR' } } } });
    ownerId = owner.id;
    staffId = (await app.prisma.user.create({ data: { name: 'DBTEST Versions Staff', roles: { create: { role: 'SALES' } } } })).id;
    founderId = (await app.prisma.user.create({ data: { name: 'DBTEST Founder', roles: { create: { role: 'SUPER_ADMIN' } } } })).id;
    userIds.push(ownerId, staffId, founderId);
    await app.prisma.vendorProfile.create({ data: { userId: ownerId, vendorId } });
    const businessSvc = (await import('@/services/venueBusiness.service')).venueBusinessService;
    scope = (await businessSvc.scopeForVendorLogin(ownerId))!;
    const { venueSpaceService } = await import('@/services/venueSpace.service');
    const added = await inV(() => venueSpaceService.add({ name: 'DBTEST Royal Hall' }));
    if ('errors' in added) throw new Error('hall not added');
    hall = added.spaces[0].id;
    await sys(() => app.prisma.venueSpace.update({ where: { id: hall }, data: { publicName: 'DBTEST Royal Hall', showPublicly: true, seatedCapacity: 300 } }));
    // Version 1, as the migration gives every listing.
    await app.prisma.$transaction((tx) => import('@/services/profileVersionRecord').then((m) => m.recordVersion(tx, vendorId, { reason: 'Version 1' })));
  });

  afterAll(async () => {
    if (!app) return;
    if (fx) await fx.purge(); // the test quotation names this listing
    await sys(async () => {
      await app.prisma.vendorApplication.deleteMany({ where: { listingId: { in: vendorIds } } });
      const businesses = (await app.prisma.business.findMany({ where: { vendorId: { in: vendorIds } }, select: { id: true } })).map((b) => b.id);
      await app.prisma.venueSlot.deleteMany({ where: { space: { businessId: { in: businesses } } } });
      await app.prisma.consultation.deleteMany({ where: { businessId: { in: businesses } } });
      await app.prisma.venueSpace.deleteMany({ where: { businessId: { in: businesses } } });
      await app.prisma.venueRoomType.deleteMany({ where: { businessId: { in: businesses } } });
      await app.prisma.businessClient.deleteMany({ where: { businessId: { in: businesses } } });
      await app.prisma.businessMember.deleteMany({ where: { businessId: { in: businesses } } });
      await app.prisma.business.deleteMany({ where: { id: { in: businesses } } });
      await app.prisma.vendorProfile.deleteMany({ where: { vendorId: { in: vendorIds } } });
      await app.prisma.vendor.deleteMany({ where: { id: { in: vendorIds } } }); // its versions go with it
      await app.prisma.userRole.deleteMany({ where: { userId: { in: userIds } } });
      await app.prisma.user.deleteMany({ where: { id: { in: userIds } } });
      if (madeCategories.length) await app.prisma.category.deleteMany({ where: { id: { in: madeCategories } } });
    });
  });

  test('a public rename: nothing changes until approved; then the public name and a new version; the Venue OS name never changes', async () => {
    const before = await live();
    const id = await request({ venue: venueInput('DBTEST Grand Hall') });
    expect((await live()).profileVersion).toBe(before.profileVersion);
    const row = await app.prisma.vendor.findUniqueOrThrow({ where: { id: vendorId } });
    expect(JSON.stringify(await publicProperty.forListing(row))).toContain('DBTEST Royal Hall');
    expect((await versions.changes((await app.prisma.vendorApplication.findUniqueOrThrow({ where: { id } })))).lines).toContain('Public hall name: “DBTEST Royal Hall” → “DBTEST Grand Hall”');

    await applications.updateStatus(id, { to: 'APPROVED' }, staffId);
    const after = await live();
    expect(after.profileVersion).toBe((before.profileVersion ?? 0) + 1);
    const h = await sys(() => app.prisma.venueSpace.findUniqueOrThrow({ where: { id: hall } }));
    expect([h.name, h.publicName]).toEqual(['DBTEST Royal Hall', 'DBTEST Grand Hall']);
    expect(await sys(() => app.prisma.venueSpace.count({ where: { business: { vendorId } } }))).toBe(1);
    expect(JSON.stringify(await publicProperty.forListing(await app.prisma.vendor.findUniqueOrThrow({ where: { id: vendorId } })))).toContain('DBTEST Grand Hall');
  });

  test('a rejected update leaves the live profile, its version and its records as they were', async () => {
    const before = await live();
    const snap = await app.prisma.$queryRaw<{ s: unknown }[]>`SELECT vendor_profile_snapshot(${vendorId}) AS "s"`;
    const id = await request({ profile: { description: 'DBTEST rejected about' } });
    await applications.updateStatus(id, { to: 'REJECTED', reason: 'Not accurate' }, staffId);
    expect(await live()).toEqual(before);
    expect(await app.prisma.$queryRaw<{ s: unknown }[]>`SELECT vendor_profile_snapshot(${vendorId}) AS "s"`).toEqual(snap);
  });

  test('two requests on one version: the second cannot be approved blind; once seen against the current version, both are kept', async () => {
    const row = await rowOf();
    const first = await request({ profile: { description: 'DBTEST about from request one' } });
    const second = await request({ categories: { [row]: { pricing: { priceType: 'ON_QUOTE' }, answers: null } } });
    await applications.updateStatus(first, { to: 'APPROVED' }, staffId);
    expect((await outcome(applications.updateStatus(second, { to: 'APPROVED' }, staffId)))?.message).toContain('changed since');
    const app2 = await app.prisma.vendorApplication.findUniqueOrThrow({ where: { id: second } });
    expect(app2.status).toBe('NEW');
    expect((await versions.changes(app2)).stale).toBe(true);
    await applications.updateStatus(second, { to: 'APPROVED', acceptNewer: true }, staffId);
    const now = await app.prisma.vendor.findUniqueOrThrow({ where: { id: vendorId }, include: { categories: true } });
    expect(now.description).toBe('DBTEST about from request one'); // request one is not undone
    expect(now.categories.find((c) => c.id === row)!.priceType).toBe('ON_QUOTE');
  });

  test('an approval failing mid-way changes nothing: no record, no version', async () => {
    const before = await live();
    const id = await request({ profile: { description: 'DBTEST about that must not land' }, venue: venueInput('DBTEST Mid Hall') });
    // The listing loses its business after the request was sent: the venue step fails after the about text was written.
    const business = await sys(() => app.prisma.business.findUniqueOrThrow({ where: { vendorId } }));
    await sys(() => app.prisma.business.update({ where: { id: business.id }, data: { vendorId: null } }));
    try {
      expect((await outcome(applications.updateStatus(id, { to: 'APPROVED' }, staffId)))?.message).toBeTruthy();
    } finally {
      await sys(() => app.prisma.business.update({ where: { id: business.id }, data: { vendorId } }));
    }
    expect(await live()).toEqual(before);
    expect((await app.prisma.vendorApplication.findUniqueOrThrow({ where: { id } })).status).toBe('NEW');
    expect(await app.prisma.vendorProfileVersion.count({ where: { vendorId, version: { gt: before.profileVersion ?? 0 } } })).toBe(0);
  });

  test('restore N makes a new version with N’s content; versions cannot be changed; holds and sent quotations are untouched', async () => {
    const { venueEnquiryService } = await import('@/services/venueEnquiry.service');
    const { venueSpaceService } = await import('@/services/venueSpace.service');
    const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(Date.now() + 40 * 86_400_000));
    const enquiry = (await inV(() => venueEnquiryService.create({ name: 'DBTEST Versions Couple', phone: '9811100099', weddingDate: day, guestCount: '100', channel: 'PHONE' }, ownerId))) as { id: string };
    await inV(() => venueSpaceService.reserve(enquiry.id, { spaceId: hall, date: day, shift: 'NIGHT' }, ownerId));
    const slotsBefore = await sys(() => app.prisma.venueSlot.findMany({ where: { spaceId: hall }, orderBy: { id: 'asc' } }));
    const consultation = await fx.consultation();
    const quote = await fx.sentQuote(consultation.id, { items: [fx.atWedding(fx.line('DBTEST hall hire', 250000, 1, vendorId))] });
    const quoteBefore = await app.prisma.quotation.findUniqueOrThrow({ where: { id: quote.id }, include: { items: { orderBy: { id: 'asc' } } } });

    const v1 = await app.prisma.vendorProfileVersion.findUniqueOrThrow({ where: { vendorId_version: { vendorId, version: 1 } } });
    const latest = (await live()).profileVersion!;
    const restored = await versions.restore(vendorId, 1, founderId);
    expect(restored).toBe(latest + 1);
    const now = await live();
    expect(now.description).toBe('DBTEST old about');
    const h = await sys(() => app.prisma.venueSpace.findUniqueOrThrow({ where: { id: hall } }));
    expect([h.name, h.publicName]).toEqual(['DBTEST Royal Hall', 'DBTEST Royal Hall']);
    // Old versions unchanged; the restored one has version 1's content.
    expect((await app.prisma.vendorProfileVersion.findUniqueOrThrow({ where: { vendorId_version: { vendorId, version: 1 } } })).snapshot).toEqual(v1.snapshot);
    const newest = await app.prisma.vendorProfileVersion.findUniqueOrThrow({ where: { vendorId_version: { vendorId, version: restored } } });
    expect((newest.snapshot as { vendor: unknown }).vendor).toEqual((v1.snapshot as { vendor: unknown }).vendor);
    expect(newest.reason).toBe('Restored version 1');
    // Only the founder.
    expect((await outcome(versions.restore(vendorId, 2, staffId)))?.message).toContain('founder');
    // Append-only.
    expect((await outcome(app.prisma.vendorProfileVersion.update({ where: { id: v1.id }, data: { reason: 'x' } })))?.message).toContain('cannot be changed');
    expect((await outcome(app.prisma.vendorProfileVersion.delete({ where: { id: v1.id } })))?.message).toContain('cannot be changed');
    // Bookings and documents untouched.
    expect(await sys(() => app.prisma.venueSlot.findMany({ where: { spaceId: hall }, orderBy: { id: 'asc' } }))).toEqual(slotsBefore);
    expect(await app.prisma.quotation.findUniqueOrThrow({ where: { id: quote.id }, include: { items: { orderBy: { id: 'asc' } } } })).toEqual(quoteBefore);
  });

  test('only the owner or a manager sends changes; nothing unchanged is sent', async () => {
    expect((await outcome(request({ profile: { description: (await live()).description } })))?.message).toContain('Nothing was changed');
    const viewer = { ...scope, role: 'EMPLOYEE', permissions: [] } as typeof scope;
    expect((await outcome(runInScope(viewer, () => listing.submit({ profile: { description: 'DBTEST by employee' } }, ownerId))))?.message).toContain('owner or a manager');
  });

  test('taking things off the page is immediate (approved plan): each makes a version; hidden packages survive a reviewed price change; bookings are untouched', async () => {
    const { vendorRepository } = await import('@/repositories/vendor.repository');
    const { venueSpaceService } = await import('@/services/venueSpace.service');
    const row = await rowOf();
    await sys(() => app.prisma.vendorCategory.update({ where: { id: row }, data: { priceType: 'STARTING_FROM', priceUnit: 'PER_PLATE', priceFrom: 900, priceTo: null } }));
    const [gold, silver] = await sys(() => Promise.all([
      app.prisma.vendorPackage.create({ data: { vendorId, vendorCategoryId: row, name: 'DBTEST Gold', description: 'x', price: 1500, unit: 'PER_PLATE', isPerPlate: true } }),
      app.prisma.vendorPackage.create({ data: { vendorId, vendorCategoryId: row, name: 'DBTEST Silver', description: 'x', price: 1100, unit: 'PER_PLATE', isPerPlate: true } }),
    ]));
    await sys(() => app.prisma.vendor.update({ where: { id: vendorId }, data: { images: ['https://example.test/a.jpg', 'https://example.test/b.jpg'] } }));
    await sys(() => app.prisma.venueSpace.update({ where: { id: hall }, data: { photos: ['https://example.test/h1.jpg', 'https://example.test/h2.jpg'] } }));
    const room = await sys(() => app.prisma.venueRoomType.create({ data: { businessId: scope.businessId, name: 'DBTEST Deluxe', count: 8, sortOrder: 0 } }));
    const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(Date.now() + 70 * 86_400_000));
    const enquiry = (await inV(async () => (await import('@/services/venueEnquiry.service')).venueEnquiryService.create({ name: 'DBTEST Now Couple', phone: '9811100098', weddingDate: day, guestCount: '100', channel: 'PHONE' }, ownerId))) as { id: string };
    await inV(() => venueSpaceService.reserve(enquiry.id, { spaceId: hall, date: day, shift: 'DAY' }, ownerId));
    const slotsBefore = await sys(() => app.prisma.venueSlot.findMany({ where: { spaceId: hall }, orderBy: { id: 'asc' } }));
    const v0 = (await live()).profileVersion!;
    const pub = () => vendorRepository.findBySlug(`dbtest-versions-${fx.runId}`);

    // Hide a package: off the public read at once, kept in the database, a new version.
    expect((await inV(() => listing.now({ kind: 'hidePackage', packageId: gold.id }, ownerId))).version).toBe(v0 + 1);
    expect((await pub())!.packages.map((p) => p.name)).toEqual(['DBTEST Silver']);
    // A reviewed price change for the category (sent without the hidden package) keeps the hidden one.
    const id = await request({ categories: { [row]: { pricing: { priceType: 'STARTING_FROM', priceUnit: 'PER_PLATE', priceFrom: 950 }, packages: [{ id: silver.id, name: 'DBTEST Silver', description: 'x', price: 1100, unit: 'PER_PLATE' }] } } });
    await applications.updateStatus(id, { to: 'APPROVED' }, staffId);
    expect(await sys(() => app.prisma.vendorPackage.findUnique({ where: { id: gold.id }, select: { hidden: true } }))).toEqual({ hidden: true });
    // Show it again.
    await inV(() => listing.now({ kind: 'showPackage', packageId: gold.id }, ownerId));
    expect((await pub())!.packages.map((p) => p.name).sort()).toEqual(['DBTEST Gold', 'DBTEST Silver']);

    // Cover and photo removal (only the listing's own photos; never the last one).
    await inV(() => listing.now({ kind: 'setCover', url: 'https://example.test/b.jpg' }, ownerId));
    expect((await pub())!.image).toBe('https://example.test/b.jpg');
    await inV(() => listing.now({ kind: 'removePhoto', url: 'https://example.test/a.jpg' }, ownerId));
    expect((await pub())!.images).toEqual(['https://example.test/b.jpg']);
    expect((await outcome(inV(() => listing.now({ kind: 'removePhoto', url: 'https://example.test/b.jpg' }, ownerId))))?.message).toContain('at least one photo');
    expect((await outcome(inV(() => listing.now({ kind: 'setCover', url: 'https://elsewhere.example/x.jpg' }, ownerId))))?.message).toContain('not on your listing');

    // Hall photo, hall off the page (kept with its booking), room type out of use.
    await inV(() => listing.now({ kind: 'removeHallPhoto', spaceId: hall, url: 'https://example.test/h1.jpg' }, ownerId));
    await inV(() => listing.now({ kind: 'hideHall', spaceId: hall }, ownerId));
    await inV(() => listing.now({ kind: 'removeRoom', roomId: room.id }, ownerId));
    const h = await sys(() => app.prisma.venueSpace.findUniqueOrThrow({ where: { id: hall } }));
    expect([h.photos, h.showPublicly, h.active]).toEqual([['https://example.test/h2.jpg'], false, true]);
    expect((await sys(() => app.prisma.venueRoomType.findUniqueOrThrow({ where: { id: room.id } }))).active).toBe(false);
    expect(await sys(() => app.prisma.venueSlot.findMany({ where: { spaceId: hall }, orderBy: { id: 'asc' } }))).toEqual(slotsBefore);

    // "Contact for a quotation": no number left on the category, its packages or the listing's card price.
    await inV(() => listing.now({ kind: 'quoteOnly', categoryId: row }, ownerId));
    const after = (await pub())!;
    expect([after.priceMin, after.priceMax, after.packages.length]).toEqual([0, 0, 0]);
    expect(after.categories.find((c) => c.isPrimary)!.priceType).toBe('ON_QUOTE');

    // Every change is its own version, recorded with a reason.
    const rows = await sys(() => app.prisma.vendorProfileVersion.findMany({ where: { vendorId, version: { gt: v0 } }, orderBy: { version: 'asc' }, select: { reason: true } }));
    expect(rows.length).toBe(9);
    // Someone else's package, hall or room is never found; an employee cannot do it.
    expect((await outcome(inV(() => listing.now({ kind: 'hidePackage', packageId: 'not-mine' }, ownerId))))?.message).toBeTruthy();
    const viewer = { ...scope, role: 'EMPLOYEE', permissions: [] } as typeof scope;
    expect((await outcome(runInScope(viewer, () => listing.now({ kind: 'hidePackage', packageId: gold.id }, ownerId))))?.message).toContain('owner or a manager');
  });
});
