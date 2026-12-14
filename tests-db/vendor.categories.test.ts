/// <reference types="bun-types" />
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { dbDescribe, loadApp, type App } from './helpers/app';
import { createFixtures, type Fixtures } from './helpers/fixtures';

// A listing found under more than one category (vendor registration plan, PR 3, 8 Dec 2026), on a real database: the primary
// category row follows Vendor.categoryId (trigger) and cannot be removed or demoted while the listing exists; a registration's
// "also offer" categories become rows on approval; the limit is 4 in total unless an admin gives a reason; category search
// finds a listing by any of its categories.
dbDescribe('vendor categories (real database)', () => {
  let app: App;
  let fx: Fixtures;
  let cats: { id: string; slug: string }[] = [];
  let staffId = '';
  const vendorIds: string[] = [];
  const applicationIds: string[] = [];
  const phones: string[] = [];
  const outcome = (p: Promise<unknown>) => p.then(() => null, (e: Error) => e);
  const rows = (vendorId: string) => app.prisma.vendorCategory.findMany({ where: { vendorId }, orderBy: [{ isPrimary: 'desc' }, { position: 'asc' }] });

  async function listing(n: number, categoryId: string) {
    const v = await app.prisma.vendor.create({
      data: { slug: `dbtest-cat-${fx.runId}-${n}`, name: `DBTEST Categories ${fx.runId} ${n}`, categoryId, city: 'Patna', priceMin: 1, priceMax: 2, image: 'x', images: ['x'], description: 'x', status: 'PUBLISHED' },
    });
    vendorIds.push(v.id);
    return v;
  }

  beforeAll(async () => {
    app = await loadApp();
    fx = createFixtures(app);
    await fx.purge();
    cats = await app.prisma.category.findMany({ orderBy: { slug: 'asc' }, select: { id: true, slug: true }, take: 5 });
    if (cats.length < 5) throw new Error('the test database needs at least 5 categories');
    staffId = (await app.prisma.user.create({ data: { name: 'DBTEST Category Staff', roles: { create: { role: 'SALES' } } } })).id;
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
    await app.prisma.vendor.deleteMany({ where: { id: { in: ids } } }); // category rows go with the listing
    await app.prisma.userRole.deleteMany({ where: { userId: { in: [...owners.map((o) => o.id), staffId] } } });
    await app.prisma.user.deleteMany({ where: { id: { in: [...owners.map((o) => o.id), staffId] } } });
    if (fx) await fx.purge();
  });

  test('a new listing gets its primary category row from the database; changing the category moves the primary, keeping the old one as "also"', async () => {
    const v = await listing(1, cats[0].id);
    expect((await rows(v.id)).map((r) => [r.categoryId, r.isPrimary])).toEqual([[cats[0].id, true]]);
    await app.prisma.vendor.update({ where: { id: v.id }, data: { categoryId: cats[1].id } });
    expect((await rows(v.id)).map((r) => [r.categoryId, r.isPrimary])).toEqual([[cats[1].id, true], [cats[0].id, false]]);
    // Moving back to a category it already has makes that row primary again; still exactly one primary.
    await app.prisma.vendor.update({ where: { id: v.id }, data: { categoryId: cats[0].id } });
    const after = await rows(v.id);
    expect(after.filter((r) => r.isPrimary).map((r) => r.categoryId)).toEqual([cats[0].id]);
    expect(after).toHaveLength(2);
  });

  test('the primary row cannot be removed, demoted or moved while the listing exists; a second primary is refused', async () => {
    const v = await listing(2, cats[0].id);
    const [primary] = await rows(v.id);
    expect((await outcome(app.prisma.vendorCategory.delete({ where: { id: primary.id } })))?.message).toContain('primary category');
    expect((await outcome(app.prisma.vendorCategory.update({ where: { id: primary.id }, data: { isPrimary: false } })))?.message).toContain('primary category');
    expect((await outcome(app.prisma.vendorCategory.update({ where: { id: primary.id }, data: { categoryId: cats[1].id } })))?.message).toContain('primary category');
    expect((await outcome(app.prisma.vendorCategory.create({ data: { vendorId: v.id, categoryId: cats[1].id, isPrimary: true } })))?.message).toBeTruthy();
    // An additional one can be removed.
    await app.prisma.vendorCategory.create({ data: { vendorId: v.id, categoryId: cats[2].id } });
    await app.prisma.vendorCategory.deleteMany({ where: { vendorId: v.id, categoryId: cats[2].id } });
    expect(await rows(v.id)).toHaveLength(1);
  });

  test('admin "also listed under": up to 4 in total freely; past it only with a reason, kept on the row', async () => {
    const { vendorCategoryService } = await import('@/services/vendorCategory.service');
    const v = await listing(3, cats[0].id);
    await vendorCategoryService.setAdditional(v.id, { additional: [cats[1].id, cats[2].id, cats[3].id] }, staffId);
    expect((await rows(v.id)).map((r) => r.categoryId)).toEqual([cats[0].id, cats[1].id, cats[2].id, cats[3].id]);
    expect((await outcome(vendorCategoryService.setAdditional(v.id, { additional: [cats[1].id, cats[2].id, cats[3].id, cats[4].id] }, staffId)))?.message).toContain('reason');
    await vendorCategoryService.setAdditional(v.id, { additional: [cats[1].id, cats[2].id, cats[3].id, cats[4].id], reason: 'DBTEST full-service resort' }, staffId);
    const five = await rows(v.id);
    expect(five).toHaveLength(5);
    expect(five.find((r) => r.categoryId === cats[4].id)).toMatchObject({ addedReason: 'DBTEST full-service resort', addedByName: 'DBTEST Category Staff' });
    // Removing goes back down; the primary is untouched.
    await vendorCategoryService.setAdditional(v.id, { additional: [cats[2].id] }, staffId);
    expect((await rows(v.id)).map((r) => [r.categoryId, r.isPrimary])).toEqual([[cats[0].id, true], [cats[2].id, false]]);
  });

  test('search and the category pages find a listing by any of its categories; the public shape carries no admin reason', async () => {
    const { vendorService } = await import('@/services/vendor.service');
    const { toPublicVendor } = await import('@/lib/vendor/publicVendor');
    const v = await listing(4, cats[0].id);
    await app.prisma.vendorCategory.create({ data: { vendorId: v.id, categoryId: cats[3].id, position: 1, addedReason: 'DBTEST secret reason' } });
    const found = await vendorService.search({ category: cats[3].slug, status: 'PUBLISHED', take: 500 });
    const hit = found.data.find((x) => x.id === v.id);
    expect(hit).toBeTruthy();
    expect((await vendorService.search({ category: cats[0].slug, status: 'PUBLISHED', take: 500 })).data.some((x) => x.id === v.id)).toBe(true);
    expect((await vendorService.search({ category: cats[4].slug, status: 'PUBLISHED', take: 500 })).data.some((x) => x.id === v.id)).toBe(false);
    const pub = JSON.stringify(toPublicVendor(hit!));
    expect(pub).toContain(`"slug":"${cats[3].slug}"`);
    expect(pub).not.toContain('DBTEST secret reason');
  });

  test('a registration with "also offer" categories: the limit holds, the team can correct them, and approval makes the rows', async () => {
    const { vendorApplicationService: service } = await import('@/services/vendorApplication.service');
    const phone = `92${fx.runId.replace(/\D/g, '').padEnd(6, '0').slice(0, 6)}01`;
    phones.push(phone);
    const photo = `https://res.cloudinary.com/dbtest/image/upload/v1/shaadishopping/vendor-onboarding/${fx.runId}-cat.jpg`;
    const base = { businessName: `DBTEST Category Reg ${fx.runId}`, ownerName: 'DBTEST Owner', ownerPhone: phone, ownerEmail: '', category: cats[0].id, city: 'Patna', portfolioImages: [photo] };
    expect((await outcome(service.create({ ...base, additionalCategoryIds: [cats[1].id, cats[2].id, cats[3].id, cats[4].id] })))?.message).toContain('up to 4');
    // Exactly 4 in total, the main one included, is accepted.
    const four = await service.create({ ...base, ownerPhone: `${phone.slice(0, -2)}04`, additionalCategoryIds: [cats[1].id, cats[2].id, cats[3].id] });
    applicationIds.push(four.id);
    phones.push(`${phone.slice(0, -2)}04`);
    expect([four.categoryId, ...four.additionalCategoryIds]).toHaveLength(4);
    // The team's correction of a registration is held to 4 as well (no override there): going past it is done on the
    // live listing, with a reason (test above).
    expect((await outcome(service.setCategories(four.id, { primary: cats[0].id, additional: [cats[1].id, cats[2].id, cats[3].id, cats[4].id] }, staffId)))?.message).toContain('up to 4');
    const a = await service.create({ ...base, additionalCategoryIds: [cats[1].id, cats[0].id, cats[1].id] });
    applicationIds.push(a.id);
    expect(a.additionalCategoryIds).toEqual([cats[1].id]);

    await service.setCategories(a.id, { primary: cats[2].id, additional: [cats[1].id, cats[3].id] }, staffId);
    const edited = await app.prisma.vendorApplication.findUniqueOrThrow({ where: { id: a.id } });
    expect([edited.categoryId, edited.additionalCategoryIds]).toEqual([cats[2].id, [cats[1].id, cats[3].id]]);
    const log = await app.prisma.vendorApplicationEvent.findMany({ where: { applicationId: a.id, kind: 'EDIT' } });
    expect(log).toHaveLength(1);
    expect(log[0].message).toContain('Categories changed');

    await service.reviewMedia(a.id, { action: 'approve_all' }, staffId);
    await service.updateStatus(a.id, { to: 'APPROVED' }, staffId);
    const { vendorId } = await app.prisma.vendorApplication.findUniqueOrThrow({ where: { id: a.id } });
    expect((await rows(vendorId!)).map((r) => [r.categoryId, r.isPrimary])).toEqual([[cats[2].id, true], [cats[1].id, false], [cats[3].id, false]]);
    // Approved: the registration's categories are locked; the listing's are changed on the Vendors screen.
    expect((await outcome(service.setCategories(a.id, { primary: cats[0].id, additional: [] }, staffId)))?.message).toContain('Vendors screen');
  });
});
