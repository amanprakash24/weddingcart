/// <reference types="bun-types" />
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { dbDescribe, loadApp, type App } from './helpers/app';
import { createFixtures, type Fixtures } from './helpers/fixtures';

// Each category's own price and packages (vendor registration plan, PR 4, 8 Dec 2026), on a real database: the database refuses
// a price without a unit, a quotation with a number and an upside-down range; saving keeps package ids (so links to a package
// survive); the main category's price is copied onto the listing and an older screen cannot overwrite it; the Vendors form's
// package list no longer deletes other categories' packages; a registration's prices reach the listing on approval.
dbDescribe('vendor category pricing (real database)', () => {
  let app: App;
  let fx: Fixtures;
  let cats: { id: string; slug: string; name: string }[] = [];
  let staffId = '';
  const vendorIds: string[] = [];
  const applicationIds: string[] = [];
  const phones: string[] = [];
  const outcome = (p: Promise<unknown>) => p.then(() => null, (e: Error) => e);

  async function listing(n: number, categoryId: string) {
    const v = await app.prisma.vendor.create({
      data: { slug: `dbtest-price-${fx.runId}-${n}`, name: `DBTEST Pricing ${fx.runId} ${n}`, categoryId, city: 'Patna', priceMin: 11, priceMax: 22, image: 'x', images: ['x'], description: 'x', status: 'PUBLISHED' },
    });
    vendorIds.push(v.id);
    return v;
  }
  const primaryRow = (vendorId: string) => app.prisma.vendorCategory.findFirstOrThrow({ where: { vendorId, isPrimary: true } });

  beforeAll(async () => {
    app = await loadApp();
    fx = createFixtures(app);
    await fx.purge();
    cats = await app.prisma.category.findMany({ orderBy: { slug: 'asc' }, select: { id: true, slug: true, name: true }, take: 3 });
    if (cats.length < 3) throw new Error('the test database needs at least 3 categories');
    staffId = (await app.prisma.user.create({ data: { name: 'DBTEST Pricing Staff', roles: { create: { role: 'SALES' } } } })).id;
  });

  afterAll(async () => {
    if (!app) return;
    const apps = await app.prisma.vendorApplication.findMany({ where: { id: { in: applicationIds } }, select: { vendorId: true } });
    const ids = [...vendorIds, ...apps.map((a) => a.vendorId).filter((v): v is string => Boolean(v))];
    await app.prisma.vendorApplication.deleteMany({ where: { id: { in: applicationIds } } });
    const owners = await app.prisma.user.findMany({ where: { phone: { in: phones } }, select: { id: true } });
    await app.prisma.vendorProfile.deleteMany({ where: { userId: { in: owners.map((o) => o.id) } } });
    await app.prisma.vendorCapability.deleteMany({ where: { vendorId: { in: ids } } });
    // Approval makes the listing's business (PR 5): it goes with the listing; its members first.
    await app.prisma.businessMember.deleteMany({ where: { business: { vendorId: { in: ids } } } });
    await app.prisma.business.deleteMany({ where: { vendorId: { in: ids } } });
    await app.prisma.vendor.deleteMany({ where: { id: { in: ids } } });
    await app.prisma.userRole.deleteMany({ where: { userId: { in: [...owners.map((o) => o.id), staffId] } } });
    await app.prisma.user.deleteMany({ where: { id: { in: [...owners.map((o) => o.id), staffId] } } });
    if (fx) await fx.purge();
  });

  test('the database refuses a price without a unit, a quotation with a number, and an upside-down range', async () => {
    const v = await listing(1, cats[0].id);
    const row = await primaryRow(v.id);
    expect(await outcome(app.prisma.vendorCategory.update({ where: { id: row.id }, data: { priceType: 'FIXED', priceFrom: 100 } }))).toBeTruthy();
    expect(await outcome(app.prisma.vendorCategory.update({ where: { id: row.id }, data: { priceType: 'ON_QUOTE', priceUnit: 'PER_EVENT', priceFrom: 100 } }))).toBeTruthy();
    expect(await outcome(app.prisma.vendorCategory.update({ where: { id: row.id }, data: { priceType: 'RANGE', priceUnit: 'PER_EVENT', priceFrom: 200, priceTo: 100 } }))).toBeTruthy();
    expect(await outcome(app.prisma.vendorCategory.update({ where: { id: row.id }, data: { priceType: 'FIXED', priceUnit: 'PER_EVENT', priceFrom: -5 } }))).toBeTruthy();
    expect(await outcome(app.prisma.vendorCategory.update({ where: { id: row.id }, data: { priceType: 'RANGE', priceUnit: 'PER_EVENT', priceFrom: 100, priceTo: 200 } }))).toBeNull();
  });

  test('saving keeps package ids, copies the main price onto the listing, and an older screen cannot overwrite it', async () => {
    const { vendorCategoryService } = await import('@/services/vendorCategory.service');
    const { vendorService } = await import('@/services/vendor.service');
    const v = await listing(2, cats[0].id);
    const row = await primaryRow(v.id);
    const first = await vendorCategoryService.savePricing(v.id, row.id, {
      pricing: { priceType: 'RANGE', priceUnit: 'PACKAGE', priceFrom: 1000, priceTo: 5000, included: ['A'], notIncluded: ['B'] },
      packages: [{ name: 'Basic', price: 1000, unit: 'PACKAGE' }, { name: 'Gold', price: 5000, unit: 'PACKAGE', conditions: 'DBTEST condition' }],
    });
    const pk = first[0].packages;
    expect(pk.map((p) => p.name)).toEqual(['Basic', 'Gold']);
    expect(await app.prisma.vendor.findUniqueOrThrow({ where: { id: v.id }, select: { priceMin: true, priceMax: true, priceUnit: true } })).toEqual({ priceMin: 1000, priceMax: 5000, priceUnit: 'PACKAGE' });

    // Edit Gold in place, drop Basic, add Silver: Gold keeps its id.
    const second = await vendorCategoryService.savePricing(v.id, row.id, {
      pricing: { priceType: 'STARTING_FROM', priceUnit: 'PACKAGE', priceFrom: 2000 },
      packages: [{ id: pk[1].id, name: 'Gold plus', price: 6000, unit: 'PACKAGE' }, { name: 'Silver', price: 2000, unit: 'PACKAGE' }],
    });
    const gold = second[0].packages.find((p) => p.name === 'Gold plus');
    expect(gold?.id).toBe(pk[1].id);
    expect(second[0].packages.some((p) => p.id === pk[0].id)).toBe(false);

    // The older Vendors form sends its own price: the main category's price wins.
    await vendorService.update(v.id, { priceMin: 1, priceMax: 2, priceUnit: 'PER_PLATE' });
    expect(await app.prisma.vendor.findUniqueOrThrow({ where: { id: v.id }, select: { priceMin: true, priceMax: true, priceUnit: true } })).toEqual({ priceMin: 2000, priceMax: 2000, priceUnit: 'PACKAGE' });

    // A unit that does not fit the category is refused, and nothing changes.
    expect((await outcome(vendorCategoryService.savePricing(v.id, row.id, { pricing: { priceType: 'FIXED', priceUnit: 'PER_ROOM_NIGHT', priceFrom: 1 } })))?.message).toContain('does not fit');
  });

  test("the Vendors form's package list replaces only the main category's packages", async () => {
    const { vendorCategoryService } = await import('@/services/vendorCategory.service');
    const { vendorService } = await import('@/services/vendor.service');
    const v = await listing(3, cats[0].id);
    const extra = await app.prisma.vendorCategory.create({ data: { vendorId: v.id, categoryId: cats[1].id, position: 1 } });
    await vendorCategoryService.savePricing(v.id, extra.id, { pricing: { priceType: 'ON_QUOTE' }, packages: [{ name: 'DBTEST other category', price: 100 }] });
    await vendorService.update(v.id, {}, { packages: [{ name: 'Main one', description: '', price: 500 }] });
    const pkgs = await app.prisma.vendorPackage.findMany({ where: { vendorId: v.id }, orderBy: { name: 'asc' }, select: { name: true, vendorCategoryId: true } });
    const primary = await primaryRow(v.id);
    expect(pkgs).toEqual([{ name: 'DBTEST other category', vendorCategoryId: extra.id }, { name: 'Main one', vendorCategoryId: primary.id }]);
  });

  test("a registration's prices: checked on the form, kept through a category change, written to the listing on approval", async () => {
    const { vendorApplicationService: service } = await import('@/services/vendorApplication.service');
    const phone = `93${fx.runId.replace(/\D/g, '').padEnd(6, '0').slice(0, 6)}02`;
    phones.push(phone);
    const photo = `https://res.cloudinary.com/dbtest/image/upload/v1/shaadishopping/vendor-onboarding/${fx.runId}-price.jpg`;
    const base = { businessName: `DBTEST Pricing Reg ${fx.runId}`, ownerName: 'DBTEST Owner', ownerPhone: phone, ownerEmail: '', category: cats[0].id, additionalCategoryIds: [cats[1].id, cats[2].id], city: 'Patna', portfolioImages: [photo] };
    const p0 = { pricing: { priceType: 'FIXED', priceUnit: 'PER_SERVICE', priceFrom: 4000 }, packages: [{ name: 'DBTEST pack', price: 4500, unit: 'PACKAGE', notIncluded: ['Travel'] }] };
    const p1 = { pricing: { priceType: 'ON_QUOTE' } };
    // cats are sorted by slug; whatever they are, PER_SERVICE may not fit the first — use its first allowed unit.
    const { unitsFor } = await import('@/lib/vendorCategories/pricing');
    p0.pricing.priceUnit = unitsFor(cats[0].slug).find((u) => u !== 'COMPLIMENTARY')!;
    const p2 = { pricing: { priceType: 'STARTING_FROM', priceUnit: unitsFor(cats[2].slug).find((u) => u !== 'COMPLIMENTARY')!, priceFrom: 700 } };

    expect((await outcome(service.create({ ...base, categoryBlocks: { [cats[0].id]: p0, [cats[1].id]: p1 } })))?.message).toContain(cats[2].name);
    const a = await service.create({ ...base, categoryBlocks: { [cats[0].id]: p0, [cats[1].id]: p1, [cats[2].id]: p2 } });
    applicationIds.push(a.id);
    expect([a.priceMin, a.priceMax]).toEqual([4000, 4000]);

    // The team drops the third category: its prices go with it; the others stay.
    await service.setCategories(a.id, { primary: cats[0].id, additional: [cats[1].id] }, staffId);
    const stored = (await app.prisma.vendorApplication.findUniqueOrThrow({ where: { id: a.id } })).categoryBlocks as Record<string, unknown>;
    expect(Object.keys(stored).sort()).toEqual([cats[0].id, cats[1].id].sort());

    await service.reviewMedia(a.id, { action: 'approve_all' }, staffId);
    await service.updateStatus(a.id, { to: 'APPROVED' }, staffId);
    const { vendorId } = await app.prisma.vendorApplication.findUniqueOrThrow({ where: { id: a.id } });
    const rows = await app.prisma.vendorCategory.findMany({ where: { vendorId: vendorId! }, orderBy: [{ isPrimary: 'desc' }, { position: 'asc' }], include: { packages: true } });
    expect(rows.map((r) => [r.categoryId, r.priceType, r.priceFrom])).toEqual([[cats[0].id, 'FIXED', 4000], [cats[1].id, 'ON_QUOTE', null]]);
    expect(rows[0].packages.map((p) => [p.name, p.price, p.notIncluded])).toEqual([['DBTEST pack', 4500, ['Travel']]]);
    expect(await app.prisma.vendor.findUniqueOrThrow({ where: { id: vendorId! }, select: { priceMin: true, priceMax: true } })).toEqual({ priceMin: 4000, priceMax: 4000 });
  });
});
