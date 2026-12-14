/// <reference types="bun-types" />
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { runAsSystem, runInScope, type Scope } from '@/lib/ownership/scope';
import { dbDescribe, loadApp, type App } from './helpers/app';
import { createFixtures, type Fixtures } from './helpers/fixtures';
import { deleteTestInvoices } from './helpers/invoices';
import type { Venue } from '@/lib/venue/property';

// Vendor registration plan, PR 5 — the Venue OS protection tests that must pass before merge (section "Business link and Venue OS
// safety"), on a real database through the real services:
//   - one business per listing: an existing one is reused untouched; callers at the same moment make exactly one;
//   - first sign-in after approval only adds the owner membership;
//   - the registration's spaces are matched to the existing Venue OS halls by name, never duplicated, and never change a hall's
//     name, capacity, "in use" or order;
//   - taking a hall out of use keeps its quoted, reserved and held date, which still shows the hall; the hall cannot be picked again;
//   - changing a hall's public price, renaming it, or changing the listing's prices changes no quotation, invoice or work order;
//   - a registration with a venue section reaches the hall, rooms and property on approval, with approved photos only.
dbDescribe('venue property and Venue OS protection (real database)', () => {
  let app: App;
  let fx: Fixtures;
  let spaces: typeof import('@/services/venueSpace.service').venueSpaceService;
  let enquiries: typeof import('@/services/venueEnquiry.service').venueEnquiryService;
  let quotes: typeof import('@/services/venueQuotation.service').venueQuotationService;
  let businessSvc: typeof import('@/services/venueBusiness.service').venueBusinessService;
  let findOrCreate: typeof import('@/services/listingBusiness').findOrCreateListingBusiness;
  let applyVenue: typeof import('@/services/venueProperty.service').applyVenueSection;
  let scope: Extract<Scope, { kind: 'BUSINESS' }>;
  let user = '';
  let vendorId = '';
  let categoryId = '';
  let hall = '';
  let staffId = '';
  let venueCategoryMadeHere: string | null = null;
  const vendorIds: string[] = [];
  const userIds: string[] = [];
  const applicationIds: string[] = [];
  const phones: string[] = [];

  const inV = <T>(fn: () => Promise<T>) => runInScope(scope, fn);
  const outcome = (p: Promise<unknown>) => p.then(() => null, (e: Error) => e);
  const later = (days: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(Date.now() + days * 86_400_000));
  const sys = <T>(fn: () => Promise<T>) => runAsSystem('test', fn);
  const hallRow = (id: string) => sys(() => app.prisma.venueSpace.findUniqueOrThrow({ where: { id } }));
  const businessesOf = (vid: string) => sys(() => app.prisma.business.findMany({ where: { vendorId: vid }, select: { id: true } }));
  const venue = (over: Partial<Venue> = {}): Venue => ({
    property: { propertyType: 'BANQUET_ROOMS', facilities: ['Halls'], parkingCars: 80, powerBackup: true, alcoholAllowed: false, outsideCaterers: false, outsideDecorators: true },
    spaces: [],
    rooms: [],
    sameDay: { weddings: '2', shifts: ['EVENING'], concurrent: [], combinable: [], restrictions: '' },
    ...over,
  });
  const space = (name: string, priceFrom: number | null) => ({
    name, kind: 'HALL' as const, indoor: true, seatedCapacity: 300, floatingCapacity: 600, areaSqft: 5000, airConditioned: true, amenities: ['Stage'], suitsFunctions: [], photos: [],
    pricing: priceFrom === null ? null : { priceType: 'FIXED' as const, priceUnit: 'PER_EVENT' as const, priceFrom, priceTo: null, included: [], notIncluded: [], extraCharges: [], customQuotes: false },
  });
  // Every quotation, quotation line, invoice, invoice line and work order in the database, as stored.
  const documents = () =>
    sys(async () => JSON.stringify(await Promise.all([
      app.prisma.quotation.findMany({ orderBy: { id: 'asc' } }),
      app.prisma.quotationItem.findMany({ orderBy: { id: 'asc' } }),
      app.prisma.invoice.findMany({ orderBy: { id: 'asc' } }),
      app.prisma.invoiceItem.findMany({ orderBy: { id: 'asc' } }),
      app.prisma.vendorWorkOrder.findMany({ orderBy: { id: 'asc' } }),
    ])));

  async function listing(tag: string) {
    const v = await app.prisma.vendor.create({ data: { slug: `dbtest-prop-${fx.runId}-${tag}`, name: `DBTEST Property ${fx.runId} ${tag}`, categoryId, city: 'Patna', priceMin: 1, priceMax: 2, image: 'x', description: 'x' } });
    vendorIds.push(v.id);
    return v;
  }

  beforeAll(async () => {
    // Space photos must be our own registration uploads (the cloud name decides what "ours" is).
    process.env.CLOUDINARY_CLOUD_NAME ||= 'dbtest';
    app = await loadApp();
    fx = createFixtures(app);
    await fx.purge();
    spaces = (await import('@/services/venueSpace.service')).venueSpaceService;
    enquiries = (await import('@/services/venueEnquiry.service')).venueEnquiryService;
    quotes = (await import('@/services/venueQuotation.service')).venueQuotationService;
    businessSvc = (await import('@/services/venueBusiness.service')).venueBusinessService;
    findOrCreate = (await import('@/services/listingBusiness')).findOrCreateListingBusiness;
    applyVenue = (await import('@/services/venueProperty.service')).applyVenueSection;
    const [{ id: anyVendorId }] = await fx.vendors(1);
    categoryId = (await app.prisma.vendor.findUniqueOrThrow({ where: { id: anyVendorId }, select: { categoryId: true } })).categoryId;
    const v = await listing('main');
    vendorId = v.id;
    const u = await app.prisma.user.create({ data: { phone: `95000${fx.runId.replace(/\D/g, '').padEnd(5, '0').slice(0, 5)}`, roles: { create: { role: 'VENDOR' } } } });
    user = u.id;
    userIds.push(u.id);
    await app.prisma.vendorProfile.create({ data: { userId: u.id, vendorId: v.id } });
    scope = (await businessSvc.scopeForVendorLogin(user))!;
    const added = await inV(() => spaces.add({ name: 'DBTEST Royal Hall', capacity: '400' }));
    if ('errors' in added) throw new Error('hall not added');
    hall = added.spaces[0].id;
    staffId = (await app.prisma.user.create({ data: { name: 'DBTEST Property Staff', roles: { create: { role: 'SALES' } } } })).id;
    userIds.push(staffId);
  });

  afterAll(async () => {
    if (!app) return;
    await sys(async () => {
      const apps = await app.prisma.vendorApplication.findMany({ where: { id: { in: applicationIds } }, select: { vendorId: true } });
      const ids = [...vendorIds, ...apps.map((a) => a.vendorId).filter((v): v is string => Boolean(v))];
      const businesses = (await app.prisma.business.findMany({ where: { vendorId: { in: ids } }, select: { id: true } })).map((b) => b.id);
      await app.prisma.commercialAgreement.deleteMany({ where: { businessId: { in: businesses } } });
      await deleteTestInvoices(app.prisma, { businessId: { in: businesses } }); // issued invoices can never be deleted outside test clean-up
      await app.prisma.booking.deleteMany({ where: { businessId: { in: businesses } } });
      await app.prisma.quotation.deleteMany({ where: { businessId: { in: businesses } } });
      await app.prisma.activityLog.deleteMany({ where: { consultation: { businessId: { in: businesses } } } });
      await app.prisma.task.deleteMany({ where: { consultation: { businessId: { in: businesses } } } });
      await app.prisma.consultation.deleteMany({ where: { businessId: { in: businesses } } });
      await app.prisma.businessClient.deleteMany({ where: { businessId: { in: businesses } } });
      await app.prisma.businessMember.deleteMany({ where: { businessId: { in: businesses } } });
      await app.prisma.business.deleteMany({ where: { id: { in: businesses } } });
      await app.prisma.vendorApplication.deleteMany({ where: { id: { in: applicationIds } } });
      const owners = (await app.prisma.user.findMany({ where: { phone: { in: phones } }, select: { id: true } })).map((o) => o.id);
      await app.prisma.vendorProfile.deleteMany({ where: { OR: [{ vendorId: { in: ids } }, { userId: { in: owners } }] } });
      await app.prisma.vendorCapability.deleteMany({ where: { vendorId: { in: ids } } });
      await app.prisma.vendor.deleteMany({ where: { id: { in: ids } } });
      await app.prisma.userRole.deleteMany({ where: { userId: { in: [...userIds, ...owners] } } });
      await app.prisma.user.deleteMany({ where: { id: { in: [...userIds, ...owners] } } });
      if (venueCategoryMadeHere) await app.prisma.category.deleteMany({ where: { id: venueCategoryMadeHere, vendors: { none: {} } } });
    });
    if (fx) await fx.purge();
  });

  test('one business per listing: an existing one is reused untouched; five callers at once make exactly one', async () => {
    const before = await sys(() => app.prisma.business.findUniqueOrThrow({ where: { id: scope.businessId }, include: { members: true, spaces: true } }));
    const again = await sys(() => findOrCreate(app.prisma, { vendorId, name: 'Another name', cloudName: 'x' }));
    expect(again).toEqual({ id: scope.businessId, kind: 'VENDOR', created: false });
    expect(await sys(() => app.prisma.business.findUniqueOrThrow({ where: { id: scope.businessId }, include: { members: true, spaces: true } }))).toEqual(before);

    const fresh = await listing('race');
    const results = await sys(() => Promise.all(Array.from({ length: 5 }, () => findOrCreate(app.prisma, { vendorId: fresh.id, name: fresh.name, cloudName: 'x' }))));
    expect(new Set(results.map((r) => r.id)).size).toBe(1);
    expect(results.filter((r) => r.created)).toHaveLength(1);
    expect(await businessesOf(fresh.id)).toHaveLength(1);
  });

  test('spaces are matched to existing halls by name (any case), never duplicated; a match keeps its Venue OS name, capacity, use and order', async () => {
    const before = await hallRow(hall);
    const members = await sys(() => app.prisma.businessMember.findMany({ where: { businessId: scope.businessId }, orderBy: { id: 'asc' } }));
    await sys(() => app.prisma.$transaction((tx) => applyVenue(tx, {
      vendorId, businessId: scope.businessId, approvedPhotos: new Set(),
      venue: venue({ spaces: [space('dbtest royal hall', 150000), { ...space('DBTEST Garden Lawn', null), kind: 'LAWN' as never }], rooms: [{ name: 'Deluxe', count: 10, guestsPerRoom: 2, airConditioned: true, pricePerNight: 3500, audience: 'BOTH', complimentary: false, complimentaryCount: null, complimentaryCondition: '' }] }),
    })));
    const after = await hallRow(hall);
    expect({ name: after.name, capacity: after.capacity, active: after.active, sortOrder: after.sortOrder }).toEqual({ name: before.name, capacity: before.capacity, active: before.active, sortOrder: before.sortOrder });
    expect(after).toMatchObject({ publicName: 'dbtest royal hall', showPublicly: true, seatedCapacity: 300, priceType: 'FIXED', priceFrom: 150000 });
    const halls = await sys(() => app.prisma.venueSpace.findMany({ where: { businessId: scope.businessId }, orderBy: { sortOrder: 'asc' } }));
    expect(halls.map((h) => h.name)).toEqual(['DBTEST Royal Hall', 'DBTEST Garden Lawn']);
    expect(await sys(() => app.prisma.venueRoomType.count({ where: { businessId: scope.businessId } }))).toBe(1);
    expect(await sys(() => app.prisma.businessMember.findMany({ where: { businessId: scope.businessId }, orderBy: { id: 'asc' } }))).toEqual(members);
    expect(await sys(() => app.prisma.vendor.findUniqueOrThrow({ where: { id: vendorId }, select: { propertyType: true, sameDayWeddings: true } }))).toEqual({ propertyType: 'BANQUET_ROOMS', sameDayWeddings: '2' });

    // Running it again changes nothing more: still two halls, one room type.
    await sys(() => app.prisma.$transaction((tx) => applyVenue(tx, { vendorId, businessId: scope.businessId, approvedPhotos: new Set(), venue: venue({ spaces: [space('DBTEST Royal Hall', 150000)] }) })));
    expect(await sys(() => app.prisma.venueSpace.count({ where: { businessId: scope.businessId } }))).toBe(2);
  });

  test('a quoted, reserved and held hall: renaming it, changing its public price, the listing prices, and taking it out of use change no document; the date stays on the hall', async () => {
    const date = later(40);
    const enquiryId = ((await inV(() => enquiries.create({ name: 'DBTEST Property Couple', phone: '9811111111', weddingDate: date, guestCount: '200', channel: 'PHONE' }, user))) as { id: string }).id;
    await inV(() => quotes.save(enquiryId, { items: [{ description: 'Hall hire', quantity: '1', unitPrice: '100000' }], validUntil: later(10) }, user));
    await inV(() => quotes.send(enquiryId, user));
    const reserved = await inV(() => spaces.reserve(enquiryId, { spaceId: hall, date, shift: 'NIGHT' }, user));
    if ('errors' in reserved) throw new Error(JSON.stringify(reserved.errors));
    const slotId = reserved.slots[0].id;
    await inV(() => spaces.hold(enquiryId, slotId, { days: 3 }, user));
    // A platform quotation with its advance invoice too, so invoices are covered.
    await fx.bookedQuote((await fx.consultation()).id);
    const slotBefore = await sys(() => app.prisma.venueSlot.findUniqueOrThrow({ where: { id: slotId } }));
    const docs = await documents();

    // Public price of the hall, the listing's prices, a rename in Venue OS, then out of use.
    const { vendorCategoryService } = await import('@/services/vendorCategory.service');
    const primary = await sys(() => app.prisma.vendorCategory.findFirstOrThrow({ where: { vendorId, isPrimary: true }, include: { category: true } }));
    const { unitsFor } = await import('@/lib/vendorCategories/pricing');
    await sys(() => app.prisma.$transaction((tx) => applyVenue(tx, { vendorId, businessId: scope.businessId, approvedPhotos: new Set(), venue: venue({ spaces: [space('DBTEST Royal Hall', 999999)] }) })));
    await sys(() => vendorCategoryService.savePricing(vendorId, primary.id, { pricing: { priceType: 'FIXED', priceUnit: unitsFor(primary.category.slug).find((u) => u !== 'COMPLIMENTARY')!, priceFrom: 777 } }));
    const renamed = await inV(() => spaces.update(hall, { name: 'DBTEST Grand Hall' }));
    expect('errors' in renamed).toBe(false);
    await inV(() => spaces.remove(hall));

    expect(await documents()).toBe(docs);
    const slotAfter = await sys(() => app.prisma.venueSlot.findUniqueOrThrow({ where: { id: slotId } }));
    expect(slotAfter).toEqual(slotBefore);
    expect(await hallRow(hall)).toMatchObject({ active: false, name: 'DBTEST Grand Hall', publicName: 'DBTEST Royal Hall' });
    // Still on the enquiry, still showing the hall.
    const theirs = await inV(() => spaces.forEnquiry(enquiryId));
    expect(JSON.stringify(theirs)).toContain('DBTEST Grand Hall');
    // Out of use: it cannot be picked for another enquiry.
    const other = ((await inV(() => enquiries.create({ name: 'DBTEST Property Other', phone: '9822222222', weddingDate: date, guestCount: '100', channel: 'PHONE' }, user))) as { id: string }).id;
    expect(await outcome(inV(() => spaces.reserve(other, { spaceId: hall, date: later(41), shift: 'DAY' }, user)))).toBeTruthy();
  });

  test('a registration with a venue section: approval makes one business with the halls, rooms and property, approved photos only; first sign-in only adds the owner', async () => {
    const { vendorApplicationService: service } = await import('@/services/vendorApplication.service');
    let venueCat = await app.prisma.category.findUnique({ where: { slug: 'venue' }, select: { id: true, slug: true, name: true } });
    if (!venueCat) {
      venueCat = await app.prisma.category.create({ data: { slug: 'venue', name: 'Venues', icon: 'x', description: 'x', image: 'https://example.test/v.jpg' }, select: { id: true, slug: true, name: true } });
      venueCategoryMadeHere = venueCat.id;
    }
    const phone = `96${fx.runId.replace(/\D/g, '').padEnd(6, '0').slice(0, 6)}03`;
    phones.push(phone);
    const pic = (n: string) => `https://res.cloudinary.com/${process.env.CLOUDINARY_CLOUD_NAME || 'dbtest'}/image/upload/v1/shaadishopping/vendor-onboarding/${fx.runId}-${n}.jpg`;
    const a = await service.create({
      businessName: `DBTEST Venue Reg ${fx.runId}`, ownerName: 'DBTEST Owner', ownerPhone: phone, ownerEmail: '', category: venueCat.id, city: 'Patna', address: 'DBTEST 1 Test Road, Patna', portfolioImages: [pic('cover')],
      categoryBlocks: {
        [venueCat.id]: {
          pricing: { priceType: 'STARTING_FROM', priceUnit: 'PER_PLATE', priceFrom: 900 },
          venue: {
            property: { propertyType: 'BANQUET_ROOMS', facilities: ['Halls', 'Wedding-only rooms'] },
            spaces: [{ name: 'Crystal Hall', kind: 'HALL', seatedCapacity: 250, floatingCapacity: 400, photos: [pic('hall-1'), pic('hall-2')] }],
            rooms: [{ name: 'Guest rooms', count: 5, audience: 'WEDDING_GUESTS', complimentary: true, complimentaryCondition: 'on the wedding day' }],
            sameDay: { weddings: '1', shifts: ['NIGHT'] },
          },
        },
      },
    });
    applicationIds.push(a.id);
    // The hall photos are reviewed with the others: one approved, one rejected.
    const media = await app.prisma.vendorApplicationMedia.findMany({ where: { applicationId: a.id, kind: 'PHOTO' } });
    expect(media.map((m) => m.url).sort()).toEqual([pic('cover'), pic('hall-1'), pic('hall-2')].sort());
    await service.reviewMedia(a.id, { action: 'reject', mediaId: media.find((m) => m.url === pic('hall-2'))!.id, reason: 'DBTEST blurry' }, staffId);
    await service.reviewMedia(a.id, { action: 'approve_all' }, staffId);
    await service.updateStatus(a.id, { to: 'APPROVED' }, staffId);

    const { vendorId: listingId } = await app.prisma.vendorApplication.findUniqueOrThrow({ where: { id: a.id } });
    const businesses = await sys(() => app.prisma.business.findMany({ where: { vendorId: listingId! }, include: { members: true, spaces: true, roomTypes: true } }));
    expect(businesses).toHaveLength(1);
    expect(businesses[0].members).toHaveLength(0);
    expect(businesses[0].spaces.map((s) => [s.name, s.publicName, s.showPublicly, s.capacity, s.photos])).toEqual([['Crystal Hall', 'Crystal Hall', true, 400, [pic('hall-1')]]]);
    expect(businesses[0].roomTypes.map((r) => [r.name, r.count, r.audience, r.complimentary])).toEqual([['Guest rooms', 5, 'WEDDING_GUESTS', true]]);
    expect(await app.prisma.vendor.findUniqueOrThrow({ where: { id: listingId! }, select: { propertyType: true, sameDayShifts: true } })).toEqual({ propertyType: 'BANQUET_ROOMS', sameDayShifts: ['NIGHT'] });

    // First sign-in: the owner membership is added, nothing else changes.
    const owner = await app.prisma.user.findFirstOrThrow({ where: { phone } });
    const halls = JSON.stringify(businesses[0].spaces);
    const spacesNow = await businessSvc.workspaces(owner.id);
    expect(spacesNow.filter((w) => w.vendorId === listingId).map((w) => w.role)).toEqual(['OWNER']);
    const after = await sys(() => app.prisma.business.findMany({ where: { vendorId: listingId! }, include: { members: true, spaces: true } }));
    expect(after).toHaveLength(1);
    expect(after[0].members.map((m) => [m.userId, m.role])).toEqual([[owner.id, 'OWNER']]);
    expect(JSON.stringify(after[0].spaces)).toBe(halls);
  });
});
