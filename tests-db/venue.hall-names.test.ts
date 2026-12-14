/// <reference types="bun-types" />
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { runAsSystem, runInScope, type Scope } from '@/lib/ownership/scope';
import { dbDescribe, loadApp, type App } from './helpers/app';
import { createFixtures, type Fixtures } from './helpers/fixtures';

// Vendor registration plan, PR 5b, on a real database through the real services.
// Hall name history (decision 9): every name a hall has had is recorded by the database, whichever screen or script renames it; each
// reserved date shows the name it was booked under; the history cannot be changed; an internal rename never changes the public page.
// The tool for existing venues: proposes from the old text, matches existing halls (never duplicates), makes one business when
// there is none, and only hides — never retires or renames — a hall left off the list.
dbDescribe('hall name history and the existing-venue tool (real database)', () => {
  let app: App;
  let fx: Fixtures;
  let spaces: typeof import('@/services/venueSpace.service').venueSpaceService;
  let enquiries: typeof import('@/services/venueEnquiry.service').venueEnquiryService;
  let businessSvc: typeof import('@/services/venueBusiness.service').venueBusinessService;
  let property: typeof import('@/services/venueProperty.service').venuePropertyService;
  let publicProperty: typeof import('@/services/venuePublicProperty.service').venuePublicPropertyService;
  let scope: Extract<Scope, { kind: 'BUSINESS' }>;
  let user = '';
  let vendorId = '';
  let categoryId = '';
  let hall = '';
  let n = 0;
  const vendorIds: string[] = [];
  const userIds: string[] = [];

  const inV = <T>(fn: () => Promise<T>) => runInScope(scope, fn);
  const sys = <T>(fn: () => Promise<T>) => runAsSystem('test', fn);
  const outcome = (p: Promise<unknown>) => p.then(() => null, (e: Error) => e);
  const later = (days: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(Date.now() + days * 86_400_000));
  const rename = async (name: string) => {
    const r = await inV(() => spaces.update(hall, { name }));
    if ('errors' in r) throw new Error(JSON.stringify(r.errors));
  };
  async function reserve(days: number) {
    n += 1;
    const enquiryId = ((await inV(() => enquiries.create({ name: `DBTEST Names Couple ${n}`, phone: `98${String(30000000 + n)}`, weddingDate: later(days), guestCount: '100', channel: 'PHONE' }, user))) as { id: string }).id;
    const r = await inV(() => spaces.reserve(enquiryId, { spaceId: hall, date: later(days), shift: 'NIGHT' }, user));
    if ('errors' in r) throw new Error(JSON.stringify(r.errors));
    return enquiryId;
  }
  const label = async (enquiryId: string) => (await inV(() => spaces.forEnquiry(enquiryId))).slots[0].bookedAs ?? null;

  async function listing(tag: string, features: string[] = []) {
    const v = await app.prisma.vendor.create({ data: { slug: `dbtest-names-${fx.runId}-${tag}`, name: `DBTEST Names ${fx.runId} ${tag}`, categoryId, city: 'Patna', priceMin: 1, priceMax: 2, image: 'https://example.test/a.jpg', images: ['https://example.test/a.jpg', 'https://example.test/b.jpg'], description: 'x', features, guestCapacity: 900 } });
    vendorIds.push(v.id);
    return v;
  }

  beforeAll(async () => {
    app = await loadApp();
    fx = createFixtures(app);
    await fx.purge();
    spaces = (await import('@/services/venueSpace.service')).venueSpaceService;
    enquiries = (await import('@/services/venueEnquiry.service')).venueEnquiryService;
    businessSvc = (await import('@/services/venueBusiness.service')).venueBusinessService;
    property = (await import('@/services/venueProperty.service')).venuePropertyService;
    publicProperty = (await import('@/services/venuePublicProperty.service')).venuePublicPropertyService;
    const [{ id: anyVendorId }] = await fx.vendors(1);
    categoryId = (await app.prisma.vendor.findUniqueOrThrow({ where: { id: anyVendorId }, select: { categoryId: true } })).categoryId;
    const v = await listing('main', ['Hall A Capacity: 200 Seated / 300 Max', 'Garden Lawn Capacity: 400 Seated / 900 Max']);
    vendorId = v.id;
    const u = await app.prisma.user.create({ data: { phone: `97000${fx.runId.replace(/\D/g, '').padEnd(5, '0').slice(0, 5)}`, roles: { create: { role: 'VENDOR' } } } });
    user = u.id;
    userIds.push(u.id);
    await app.prisma.vendorProfile.create({ data: { userId: u.id, vendorId: v.id } });
    scope = (await businessSvc.scopeForVendorLogin(user))!;
    const added = await inV(() => spaces.add({ name: 'Hall A' }));
    if ('errors' in added) throw new Error('hall not added');
    hall = added.spaces[0].id;
  });

  afterAll(async () => {
    if (!app) return;
    await sys(async () => {
      const businesses = (await app.prisma.business.findMany({ where: { vendorId: { in: vendorIds } }, select: { id: true } })).map((b) => b.id);
      await app.prisma.activityLog.deleteMany({ where: { consultation: { businessId: { in: businesses } } } });
      await app.prisma.task.deleteMany({ where: { consultation: { businessId: { in: businesses } } } });
      await app.prisma.consultation.deleteMany({ where: { businessId: { in: businesses } } });
      await app.prisma.businessClient.deleteMany({ where: { businessId: { in: businesses } } });
      await app.prisma.businessMember.deleteMany({ where: { businessId: { in: businesses } } });
      await app.prisma.business.deleteMany({ where: { id: { in: businesses } } }); // halls and their name history go with it
      await app.prisma.vendorProfile.deleteMany({ where: { vendorId: { in: vendorIds } } });
      await app.prisma.vendor.deleteMany({ where: { id: { in: vendorIds } } });
      await app.prisma.userRole.deleteMany({ where: { userId: { in: userIds } } });
      await app.prisma.user.deleteMany({ where: { id: { in: userIds } } });
    });
    if (fx) await fx.purge();
  });

  test('A → B → C: each date shows the name it was booked under; back to A shows plain A again; all four names are kept', async () => {
    const underA = await reserve(30);
    await rename('Hall B');
    const underB = await reserve(31);
    await rename('Hall C');
    const underC = await reserve(32);
    const got = [await label(underA), await label(underB), await label(underC)];
    expect(got).toEqual(['Hall A', 'Hall B', null]);
    // The calendar reads the same.
    const cal = await inV(() => spaces.calendar({ gte: new Date(Date.now() + 20 * 86_400_000), lt: new Date(Date.now() + 40 * 86_400_000) }));
    expect(cal.slots.filter((s) => s.spaceId === hall).map((s) => s.bookedAs ?? null)).toEqual(['Hall A', 'Hall B', null]);

    await rename('Hall A');
    expect([await label(underA), await label(underB), await label(underC)]).toEqual([null, 'Hall B', 'Hall C']);
    const names = await sys(() => app.prisma.venueSpaceName.findMany({ where: { spaceId: hall }, orderBy: { validFrom: 'asc' } }));
    expect(names.map((r) => r.name)).toEqual(['Hall A', 'Hall B', 'Hall C', 'Hall A']);
    // Every date still on the same hall.
    expect(await sys(() => app.prisma.venueSlot.count({ where: { spaceId: hall } }))).toBe(3);
  });

  test('a rename by a script straight in the database is recorded; a history row cannot be changed or deleted', async () => {
    await sys(() => app.prisma.$executeRaw`UPDATE "venue_spaces" SET "name" = 'DBTEST Script Name' WHERE "id" = ${hall}`);
    const last = await sys(() => app.prisma.venueSpaceName.findFirstOrThrow({ where: { spaceId: hall }, orderBy: { validFrom: 'desc' } }));
    expect(last.name).toBe('DBTEST Script Name');
    expect((await outcome(sys(() => app.prisma.venueSpaceName.update({ where: { id: last.id }, data: { name: 'x' } }))))?.message).toContain('cannot be changed');
    expect((await outcome(sys(() => app.prisma.venueSpaceName.delete({ where: { id: last.id } }))))?.message).toContain('cannot be changed');
    await rename('Hall A');
  });

  test('the existing-venue tool: proposes from the old text with the existing hall first, saves without duplicating, and an internal rename never changes the public page', async () => {
    const draft = await property.draft(vendorId);
    expect(draft.saved).toBe(false);
    expect(draft.venue.spaces?.map((s) => [s.name, s.seatedCapacity, s.floatingCapacity])).toEqual([['Hall A', 200, 300], ['Garden Lawn', 400, 900]]);

    const before = await sys(() => app.prisma.venueSpace.findUniqueOrThrow({ where: { id: hall } }));
    const slotsBefore = await sys(() => app.prisma.venueSlot.findMany({ where: { spaceId: hall }, orderBy: { id: 'asc' } }));
    const input = { ...draft.venue, property: { propertyType: 'BANQUET' }, spaces: (draft.venue.spaces ?? []).map((s) => ({ ...s, photos: ['https://example.test/b.jpg'] })) };
    const saved = await property.save(vendorId, input);
    expect(saved.created).toBe(false);
    expect(saved.businessId).toBe(scope.businessId);
    const halls = await sys(() => app.prisma.venueSpace.findMany({ where: { businessId: scope.businessId }, orderBy: { sortOrder: 'asc' } }));
    expect(halls.map((h) => [h.name, h.publicName, h.showPublicly])).toEqual([['Hall A', 'Hall A', true], ['Garden Lawn', 'Garden Lawn', true]]);
    const after = await sys(() => app.prisma.venueSpace.findUniqueOrThrow({ where: { id: hall } }));
    expect([after.name, after.capacity, after.active, after.sortOrder]).toEqual([before.name, before.capacity, before.active, before.sortOrder]);
    expect(await sys(() => app.prisma.venueSlot.findMany({ where: { spaceId: hall }, orderBy: { id: 'asc' } }))).toEqual(slotsBefore);
    // A photo that is not the listing's own is refused.
    expect((await outcome(property.save(vendorId, { ...input, spaces: [{ ...input.spaces[0], photos: ['https://elsewhere.example/x.jpg'] }] })))?.message).toBeTruthy();

    // Saving again: still two halls.
    await property.save(vendorId, input);
    expect(await sys(() => app.prisma.venueSpace.count({ where: { businessId: scope.businessId } }))).toBe(2);

    // An internal rename in Venue OS: the public page reads exactly as before.
    const row = await app.prisma.vendor.findUniqueOrThrow({ where: { id: vendorId } });
    const publicBefore = JSON.stringify(await publicProperty.forListing(row));
    await rename('DBTEST Internal Only');
    expect(JSON.stringify(await publicProperty.forListing(row))).toBe(publicBefore);
    expect(publicBefore).not.toContain('DBTEST Internal Only');

    // A new public name for the same hall (the tool sends the hall's id): still one hall, internal name untouched.
    const reread = await property.draft(vendorId);
    const renamed = { ...reread.venue, spaces: (reread.venue.spaces ?? []).map((sp) => (sp.id === hall ? { ...sp, name: 'DBTEST Public Grand' } : sp)) };
    await property.save(vendorId, renamed);
    const afterPublic = await sys(() => app.prisma.venueSpace.findMany({ where: { businessId: scope.businessId } }));
    expect(afterPublic).toHaveLength(2);
    expect(afterPublic.find((h) => h.id === hall)!.publicName).toBe('DBTEST Public Grand');
    // Saving the re-read draft again (public name now differs from the internal one): still two halls.
    await property.save(vendorId, (await property.draft(vendorId)).venue);
    expect(await sys(() => app.prisma.venueSpace.count({ where: { businessId: scope.businessId } }))).toBe(2);

    // Left off the list: hidden from the page, still in use in Venue OS with its dates.
    await property.save(vendorId, { ...input, spaces: [input.spaces[1]] });
    const hidden = await sys(() => app.prisma.venueSpace.findUniqueOrThrow({ where: { id: hall } }));
    expect([hidden.showPublicly, hidden.active]).toEqual([false, true]);
    await rename('Hall A');
  });

  test('the tool on a listing with no business makes exactly one, with no members', async () => {
    const v = await listing('nobiz', ['Crystal Hall Capacity: 250 Seated / 400 Max']);
    const draft = await property.draft(v.id);
    expect(draft.hasBusiness).toBe(false);
    const input = { ...draft.venue, property: { propertyType: 'BANQUET' } };
    const [one, two] = await Promise.all([property.save(v.id, input), property.save(v.id, input)].map((p) => p.catch((e: Error) => e)));
    const ok = [one, two].filter((r) => !(r instanceof Error));
    expect(ok.length).toBeGreaterThanOrEqual(1);
    const businesses = await sys(() => app.prisma.business.findMany({ where: { vendorId: v.id }, include: { members: true, spaces: true } }));
    expect(businesses).toHaveLength(1);
    expect(businesses[0].members).toHaveLength(0);
    expect(businesses[0].spaces.map((s) => s.name)).toEqual(['Crystal Hall']);
  });
});
