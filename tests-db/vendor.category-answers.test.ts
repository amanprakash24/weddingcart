/// <reference types="bun-types" />
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { dbDescribe, loadApp, type App } from './helpers/app';
import { createFixtures, type Fixtures } from './helpers/fixtures';

// Each category's question section (vendor registration plan, PR 6), on a real database: a registration's answers are checked and
// reach the category row on approval; the team edits them with the price; the public page reads only the answered public lines —
// never a team-only answer (a licence number), never the raw answers.
dbDescribe('category question sections (real database)', () => {
  let app: App;
  let fx: Fixtures;
  let catering: { id: string; slug: string; name: string };
  let security: { id: string; slug: string; name: string };
  let staffId = '';
  const madeCategories: string[] = [];
  const vendorIds: string[] = [];
  const applicationIds: string[] = [];
  const phones: string[] = [];
  const outcome = (p: Promise<unknown>) => p.then(() => null, (e: Error) => e);

  // The CI database seeds its own categories; the question sets are keyed by the real slugs, so use them, made here if missing.
  async function category(slug: string, name: string) {
    const found = await app.prisma.category.findUnique({ where: { slug }, select: { id: true, slug: true, name: true } });
    if (found) return found;
    const made = await app.prisma.category.create({ data: { slug, name, description: 'DBTEST', image: 'x', icon: 'x' } as never, select: { id: true, slug: true, name: true } });
    madeCategories.push(made.id);
    return made;
  }

  beforeAll(async () => {
    app = await loadApp();
    fx = createFixtures(app);
    await fx.purge();
    catering = await category('catering', 'Catering');
    security = await category('security', 'Security Guards & Bouncers');
    staffId = (await app.prisma.user.create({ data: { name: 'DBTEST Answers Staff', roles: { create: { role: 'SALES' } } } })).id;
  });

  afterAll(async () => {
    if (!app) return;
    const apps = await app.prisma.vendorApplication.findMany({ where: { id: { in: applicationIds } }, select: { vendorId: true } });
    const ids = [...vendorIds, ...apps.map((a) => a.vendorId).filter((v): v is string => Boolean(v))];
    await app.prisma.vendorApplication.deleteMany({ where: { id: { in: applicationIds } } });
    const owners = await app.prisma.user.findMany({ where: { phone: { in: phones } }, select: { id: true } });
    await app.prisma.vendorProfile.deleteMany({ where: { userId: { in: owners.map((o) => o.id) } } });
    await app.prisma.vendorCapability.deleteMany({ where: { vendorId: { in: ids } } });
    await app.prisma.businessMember.deleteMany({ where: { business: { vendorId: { in: ids } } } });
    await app.prisma.business.deleteMany({ where: { vendorId: { in: ids } } });
    await app.prisma.vendor.deleteMany({ where: { id: { in: ids } } });
    await app.prisma.userRole.deleteMany({ where: { userId: { in: [...owners.map((o) => o.id), staffId] } } });
    await app.prisma.user.deleteMany({ where: { id: { in: [...owners.map((o) => o.id), staffId] } } });
    if (madeCategories.length) await app.prisma.category.deleteMany({ where: { id: { in: madeCategories } } });
    if (fx) await fx.purge();
  });

  test("a registration's answers are checked, then written to the category row on approval", async () => {
    const { vendorApplicationService: service } = await import('@/services/vendorApplication.service');
    const phone = `92${fx.runId.replace(/\D/g, '').padEnd(6, '0').slice(0, 6)}06`;
    phones.push(phone);
    const photo = `https://res.cloudinary.com/dbtest/image/upload/v1/shaadishopping/vendor-onboarding/${fx.runId}-answers.jpg`;
    const base = { businessName: `DBTEST Answers Reg ${fx.runId}`, ownerName: 'DBTEST Owner', ownerPhone: phone, ownerEmail: '', category: catering.id, additionalCategoryIds: [], city: 'Patna', portfolioImages: [photo] };
    const pricing = { priceType: 'FIXED', priceUnit: 'PER_PLATE', priceFrom: 750 };

    expect((await outcome(service.create({ ...base, categoryBlocks: { [catering.id]: { pricing, answers: { cuisines: ['Martian'] } } } })))?.message).toContain('Cuisines');
    const a = await service.create({ ...base, categoryBlocks: { [catering.id]: { pricing, answers: { cuisines: ['Bihari'], minGuests: 100, maxGuests: 900, stray: 'dropped' } } } });
    applicationIds.push(a.id);
    await service.reviewMedia(a.id, { action: 'approve_all' }, staffId);
    await service.updateStatus(a.id, { to: 'APPROVED' }, staffId);
    const { vendorId } = await app.prisma.vendorApplication.findUniqueOrThrow({ where: { id: a.id } });
    const row = await app.prisma.vendorCategory.findFirstOrThrow({ where: { vendorId: vendorId!, isPrimary: true } });
    expect(row.answers).toEqual({ cuisines: ['Bihari'], minGuests: 100, maxGuests: 900 });
  });

  test('the team edits answers with the price; the public page shows public lines only, never a licence number or raw answers', async () => {
    const { vendorCategoryService } = await import('@/services/vendorCategory.service');
    const { vendorRepository } = await import('@/repositories/vendor.repository');
    const { toLegacyVendor } = await import('@/lib/serializers/vendor');
    const { toPublicVendor } = await import('@/lib/vendor/publicVendor');
    const v = await app.prisma.vendor.create({ data: { slug: `dbtest-answers-${fx.runId}`, name: `DBTEST Answers ${fx.runId}`, categoryId: security.id, city: 'Patna', priceMin: 1, priceMax: 2, image: 'x', images: ['x'], description: 'x', status: 'PUBLISHED' } });
    vendorIds.push(v.id);
    const row = await app.prisma.vendorCategory.findFirstOrThrow({ where: { vendorId: v.id, isPrimary: true } });
    const pricing = { priceType: 'ON_QUOTE' };

    expect((await outcome(vendorCategoryService.savePricing(v.id, row.id, { pricing, answers: { hours: 99 } })))?.message).toContain('Hours');
    await vendorCategoryService.savePricing(v.id, row.id, { pricing, answers: { staff: ['Guards', 'Bouncers'], uniform: true, licence: 'DBTEST-LIC-42' } });
    // Saving the price again without answers leaves them as they are.
    await vendorCategoryService.savePricing(v.id, row.id, { pricing });
    expect((await app.prisma.vendorCategory.findUniqueOrThrow({ where: { id: row.id } })).answers).toEqual({ staff: ['Guards', 'Bouncers'], uniform: true, licence: 'DBTEST-LIC-42' });

    const page = toPublicVendor(toLegacyVendor((await vendorRepository.findById(v.id))!, security.slug));
    const json = JSON.stringify(page);
    expect(json).not.toContain('DBTEST-LIC-42');
    expect(json).not.toContain('"answers"');
    expect((page as { categories?: { details?: unknown }[] }).categories?.[0].details).toEqual([
      { label: 'Staff', value: 'Guards, Bouncers' },
      { label: 'Uniformed', value: 'Yes' },
    ]);

    // Clearing: an empty set removes them.
    await vendorCategoryService.savePricing(v.id, row.id, { pricing, answers: {} });
    expect((await app.prisma.vendorCategory.findUniqueOrThrow({ where: { id: row.id } })).answers).toBeNull();
  });
});
