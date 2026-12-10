/// <reference types="bun-types" />
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { runAsSystem } from '@/lib/ownership/scope';
import { dbDescribe, loadApp, type App } from './helpers/app';
import { createFixtures, type Fixtures } from './helpers/fixtures';

// The Areas list (10 Dec 2026) on a real database through the real service: one area per place, typed names matched to the area
// with that name or spelling, a vendor's new name kept as a suggestion, rename/merge keep every listing's `area` text in step,
// "Same as" can be undone exactly, the five areas with their own page are protected, and a registration's area lands on its listing.
dbDescribe('areas (real database)', () => {
  let app: App;
  let fx: Fixtures;
  let areas: typeof import('@/services/area.service').areaService;
  let resolve: typeof import('@/services/area.service').resolveAreaChoice;
  let city = '';
  let cityKey = '';
  const vendorIds: string[] = [];
  const sys = <T>(fn: () => Promise<T>) => runAsSystem('test', fn);
  const outcome = (p: Promise<unknown>) => p.then(() => null, (e: Error) => e);

  async function listing(name: string, cityName = city) {
    const cat = await app.prisma.category.findFirstOrThrow({ select: { id: true } });
    const v = await app.prisma.vendor.create({ data: { slug: `dbtest-area-${fx.runId}-${vendorIds.length}`, name: `DBTEST ${name}`, categoryId: cat.id, city: cityName, priceMin: 1, priceMax: 2, image: 'https://example.test/a.jpg', description: 'DBTEST', status: 'PUBLISHED' } });
    vendorIds.push(v.id);
    return v.id;
  }
  const areaOf = (id: string) => app.prisma.vendor.findUniqueOrThrow({ where: { id }, select: { areaId: true, area: true } });

  beforeAll(async () => {
    app = await loadApp();
    fx = createFixtures(app);
    ({ areaService: areas, resolveAreaChoice: resolve } = await import('@/services/area.service'));
    city = `Dbtest City ${fx.runId.replace(/[^a-z0-9]/gi, '')}`;
    cityKey = city.toLowerCase().replace(/\s+/g, '-');
  });

  afterAll(async () => {
    if (!app) return;
    await sys(async () => {
      await app.prisma.vendor.deleteMany({ where: { id: { in: vendorIds } } });
      await app.prisma.area.updateMany({ where: { city: cityKey }, data: { mergedIntoId: null, status: 'ACTIVE' } });
      await app.prisma.area.deleteMany({ where: { city: cityKey } });
    });
  });

  test('the team adds areas; a name or spelling already in the city is refused', async () => {
    const a = await sys(() => areas.create(city, { name: ' rukanpura ', aliases: ['Rukunpura'] }));
    expect([a.name, a.slug, a.city, a.aliases, a.status]).toEqual(['Rukanpura', 'rukanpura', cityKey, ['Rukunpura'], 'ACTIVE']);
    expect((await outcome(sys(() => areas.create(city, { name: 'RUKANPURA' }))))?.name).toBe('ConflictError');
    expect((await outcome(sys(() => areas.create(city, { name: 'Rukun-pura' }))))?.name).toBe('ConflictError');
    expect((await outcome(sys(() => areas.create(city, { name: 'https://x.y' }))))?.name).toBe('ValidationError');
    // Another city may have its own Rukanpura.
    const other = await sys(() => areas.create(`${city} Two`, { name: 'Rukanpura' }));
    await sys(() => app.prisma.area.delete({ where: { id: other.id } }));
  });

  test('a typed name: the area with that name or spelling; else new — suggested for a vendor, approved for the team', async () => {
    const r = await sys(() => app.prisma.$transaction((tx) => resolve(tx, city, { areaId: null, suggestion: 'rukunpura' }, 'vendor')));
    expect(r?.name).toBe('Rukanpura');
    const v = await sys(() => app.prisma.$transaction((tx) => resolve(tx, city, { areaId: null, suggestion: 'Naya Tola' }, 'vendor')));
    expect([v?.name, v?.status]).toEqual(['Naya Tola', 'SUGGESTED']);
    const again = await sys(() => app.prisma.$transaction((tx) => resolve(tx, city, { areaId: null, suggestion: 'naya  tola' }, 'vendor')));
    expect(again?.id).toBe(v?.id); // the same suggestion is not made twice
    const t = await sys(() => app.prisma.$transaction((tx) => resolve(tx, city, { areaId: null, suggestion: 'Kurji' }, 'team')));
    expect(t?.status).toBe('ACTIVE');
    expect(await sys(() => app.prisma.$transaction((tx) => resolve(tx, city, { areaId: null, suggestion: '' }, 'vendor')))).toBeNull();
    // A picked area must be in the listing's city.
    const patnaDanapur = await app.prisma.area.findUniqueOrThrow({ where: { city_slug: { city: 'patna', slug: 'danapur' } } });
    expect((await outcome(sys(() => app.prisma.$transaction((tx) => resolve(tx, city, { areaId: patnaDanapur.id, suggestion: '' }, 'team')))))?.name).toBe('ValidationError');
    expect((await outcome(sys(() => areas.checkForCity({ areaId: patnaDanapur.id, suggestion: '' }, city))))?.name).toBe('ValidationError');
    expect(await outcome(sys(() => areas.checkForCity({ areaId: patnaDanapur.id, suggestion: '' }, ' patna ')))).toBeNull();
  });

  test('a listing’s area text is always the area’s name: set, rename, clear', async () => {
    const id = await listing('Hall One');
    const a = await sys(() => areas.setForListing(id, { areaId: null, suggestion: 'rukunpura' }));
    expect(await areaOf(id)).toEqual({ areaId: a!.id, area: 'Rukanpura' });
    await sys(() => areas.update(a!.id, { name: 'Rukanpura Digha' }));
    expect((await areaOf(id)).area).toBe('Rukanpura Digha');
    // An approved area keeps its address when renamed (its page later lives there).
    expect((await app.prisma.area.findUniqueOrThrow({ where: { id: a!.id } })).slug).toBe('rukanpura');
    await sys(() => areas.update(a!.id, { name: 'Rukanpura' }));
    await sys(() => areas.setForListing(id, { areaId: null, suggestion: '' }));
    expect(await areaOf(id)).toEqual({ areaId: null, area: null });
  });

  test('“Same as” moves the listings and spellings; undo puts back exactly what it moved', async () => {
    const target = await app.prisma.area.findUniqueOrThrow({ where: { city_slug: { city: cityKey, slug: 'rukanpura' } } });
    const typo = await sys(() => app.prisma.$transaction((tx) => resolve(tx, city, { areaId: null, suggestion: 'Ruknpura Mor' }, 'vendor')));
    const a = await listing('Hall Two');
    const b = await listing('Hall Three');
    await sys(() => areas.setForListing(a, { areaId: typo!.id, suggestion: '' }));
    await sys(() => areas.setForListing(b, { areaId: typo!.id, suggestion: '' }));
    const r = await sys(() => areas.merge(typo!.id, target.id));
    expect(r).toEqual({ moved: 2, into: 'Rukanpura' });
    expect(await areaOf(a)).toEqual({ areaId: target.id, area: 'Rukanpura' });
    const after = await app.prisma.area.findUniqueOrThrow({ where: { id: target.id } });
    expect(after.aliases).toEqual(['Rukunpura', 'Ruknpura Mor']);
    // The old name now finds the target, even typed again.
    const found = await sys(() => app.prisma.$transaction((tx) => resolve(tx, city, { areaId: null, suggestion: 'ruknpura mor' }, 'vendor')));
    expect(found?.id).toBe(target.id);
    // A listing moved off since keeps its new area on undo; the others come back.
    await sys(() => areas.setForListing(b, { areaId: null, suggestion: 'Kurji' }));
    expect(await sys(() => areas.undoMerge(typo!.id))).toEqual({ movedBack: 1 });
    expect(await areaOf(a)).toEqual({ areaId: typo!.id, area: 'Ruknpura Mor' });
    expect((await areaOf(b)).area).toBe('Kurji');
    expect((await app.prisma.area.findUniqueOrThrow({ where: { id: typo!.id } })).status).toBe('SUGGESTED');
    expect((await app.prisma.area.findUniqueOrThrow({ where: { id: target.id } })).aliases).toEqual(['Rukunpura']);
    // Not across cities, not twice, not into itself.
    const elsewhere = await sys(() => areas.create(`${city} Three`, { name: 'Elsewhere Nagar' }));
    expect((await outcome(sys(() => areas.merge(typo!.id, elsewhere.id))))?.name).toBe('ValidationError');
    expect((await outcome(sys(() => areas.merge(typo!.id, typo!.id))))?.name).toBe('ValidationError');
    await sys(() => app.prisma.area.delete({ where: { id: elsewhere.id } }));
  });

  test('a rename or new spelling that is already another area is refused; remove only when unused', async () => {
    const kurji = await app.prisma.area.findUniqueOrThrow({ where: { city_slug: { city: cityKey, slug: 'kurji' } } });
    expect((await outcome(sys(() => areas.update(kurji.id, { name: 'Rukanpura' }))))?.name).toBe('ConflictError');
    expect((await outcome(sys(() => areas.update(kurji.id, { aliases: ['Rukunpura'] }))))?.name).toBe('ConflictError');
    expect((await outcome(sys(() => areas.remove(kurji.id))))?.name).toBe('ConflictError'); // Hall Three is in it
    const naya = await app.prisma.area.findUniqueOrThrow({ where: { city_slug: { city: cityKey, slug: 'naya-tola' } } });
    await sys(() => areas.update(naya.id, { approve: true }));
    expect((await app.prisma.area.findUniqueOrThrow({ where: { id: naya.id } })).status).toBe('ACTIVE');
    expect(await sys(() => areas.remove(naya.id))).toEqual({ removed: 'Naya Tola' });
  });

  test('the five areas with their own page: never renamed, merged away or removed; spellings may be added', async () => {
    const danapur = await app.prisma.area.findUniqueOrThrow({ where: { city_slug: { city: 'patna', slug: 'danapur' } } });
    const boring = await app.prisma.area.findUniqueOrThrow({ where: { city_slug: { city: 'patna', slug: 'boring-road' } } });
    expect((await outcome(sys(() => areas.update(danapur.id, { name: 'Danapur Cantt' }))))?.name).toBe('ConflictError');
    expect((await outcome(sys(() => areas.merge(danapur.id, boring.id))))?.name).toBe('ConflictError');
    expect((await outcome(sys(() => areas.remove(danapur.id))))?.name).toBe('ConflictError');
    await sys(() => areas.update(danapur.id, { aliases: ['Danapur Cantt'] }));
    await sys(() => areas.update(danapur.id, { aliases: danapur.aliases }));
  });

  test('the database refuses a broken area row', async () => {
    const bad = (data: Record<string, unknown>) => outcome(app.prisma.area.create({ data: { city: cityKey, name: 'Bad Row', slug: 'bad-row', ...data } as never }));
    expect(await bad({ city: 'Patna' })).toBeTruthy(); // city must be the lower-case key
    expect(await bad({ slug: 'Bad Row' })).toBeTruthy();
    expect(await bad({ name: ' ' })).toBeTruthy();
    expect(await bad({ status: 'MERGED' })).toBeTruthy(); // merged needs the area it went into
  });

  test('registration: the typed area becomes a suggestion on approval and lands on the listing', async () => {
    const { vendorApplicationService: service } = await import('@/services/vendorApplication.service');
    const cat = await app.prisma.category.findFirstOrThrow({ where: { slug: { not: 'venue' } }, select: { id: true } });
    const staffId = (await app.prisma.user.create({ data: { name: 'DBTEST Areas Staff', roles: { create: { role: 'SUPER_ADMIN' } } } })).id;
    const phone = `95${fx.runId.replace(/\D/g, '').padEnd(6, '0').slice(0, 6)}07`;
    const pic = (n: string) => `https://res.cloudinary.com/${process.env.CLOUDINARY_CLOUD_NAME || 'dbtest'}/image/upload/v1/shaadishopping/vendor-onboarding/${fx.runId}-area-${n}.jpg`;
    // A picked area from another city is refused at once.
    const patnaDanapur = await app.prisma.area.findUniqueOrThrow({ where: { city_slug: { city: 'patna', slug: 'danapur' } } });
    expect((await outcome(service.create({ businessName: `DBTEST Area Reg ${fx.runId}`, ownerName: 'DBTEST', ownerPhone: phone, ownerEmail: '', category: cat.id, city, areaId: patnaDanapur.id, portfolioImages: [pic('a')] })))?.name).toBe('ValidationError');
    const a = await service.create({ businessName: `DBTEST Area Reg ${fx.runId}`, ownerName: 'DBTEST', ownerPhone: phone, ownerEmail: '', category: cat.id, city, areaSuggestion: '  bhatta   bazar ', portfolioImages: [pic('a')] });
    expect(await app.prisma.area.findFirst({ where: { city: cityKey, slug: 'bhatta-bazar' } })).toBeNull(); // nothing until approval
    expect((await app.prisma.vendorApplication.findUniqueOrThrow({ where: { id: a.id } })).areaSuggestion).toBe('Bhatta Bazar');
    await service.reviewMedia(a.id, { action: 'approve_all' }, staffId);
    await sys(() => service.updateStatus(a.id, { to: 'APPROVED' }, staffId));
    const { vendorId } = await app.prisma.vendorApplication.findUniqueOrThrow({ where: { id: a.id } });
    vendorIds.push(vendorId!);
    const area = await app.prisma.area.findFirstOrThrow({ where: { city: cityKey, slug: 'bhatta-bazar' } });
    expect(area.status).toBe('SUGGESTED');
    expect(await areaOf(vendorId!)).toEqual({ areaId: area.id, area: 'Bhatta Bazar' });
    await sys(async () => {
      await app.prisma.vendorApplication.deleteMany({ where: { id: a.id } });
      const u = await app.prisma.user.findFirst({ where: { phone }, select: { id: true } });
      if (u) {
        await app.prisma.vendorProfile.deleteMany({ where: { userId: u.id } });
        await app.prisma.business.deleteMany({ where: { vendorId: vendorId! } });
      }
      await app.prisma.user.deleteMany({ where: { id: staffId } });
    });
  });
});
