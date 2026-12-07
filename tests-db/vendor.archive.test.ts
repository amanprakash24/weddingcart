/// <reference types="bun-types" />
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { dbDescribe, loadApp, type App } from './helpers/app';
import { createFixtures, type Fixtures } from './helpers/fixtures';

// Archive / restore on a real database (7 Dec 2026): the new ARCHIVED status exists (migration), an archived vendor leaves the
// team's "all" list and the public list, shows only under ARCHIVED, and comes back as Draft.
dbDescribe('archive vendors (real database)', () => {
  let app: App;
  let fx: Fixtures;
  let archive: typeof import('@/services/vendorArchive.service').archiveVendors;
  let search: typeof import('@/services/vendor.service').vendorService.search;
  const ids: string[] = [];

  beforeAll(async () => {
    app = await loadApp();
    fx = createFixtures(app);
    await fx.purge();
    archive = (await import('@/services/vendorArchive.service')).archiveVendors;
    search = (await import('@/services/vendor.service')).vendorService.search;
    const [{ id: anyVendorId }] = await fx.vendors(1);
    const { categoryId } = await app.prisma.vendor.findUniqueOrThrow({ where: { id: anyVendorId }, select: { categoryId: true } });
    for (const [n, status] of [[1, 'PUBLISHED'], [2, 'DRAFT']] as const) {
      const v = await app.prisma.vendor.create({ data: { slug: `dbtest-archive-${fx.runId}-${n}`, name: `DBTEST Archive ${fx.runId} ${n}`, categoryId, city: 'Patna', priceMin: 1, priceMax: 2, image: 'x', description: 'x', status } });
      ids.push(v.id);
    }
  });

  afterAll(async () => {
    if (!app) return;
    await app.prisma.vendor.deleteMany({ where: { id: { in: ids } } });
    if (fx) await fx.purge();
  });

  const names = async (status?: 'PUBLISHED' | 'ARCHIVED') => (await search({ search: `DBTEST Archive ${fx.runId}`, status, take: 50 })).data.map((v) => v.id).sort();

  test('archive: gone from the team list and the public list, shown only under Archived', async () => {
    expect(await names()).toEqual([...ids].sort());
    const r = await archive(ids, 'archive');
    expect(r.changed).toHaveLength(2);
    expect(await names()).toEqual([]);
    expect(await names('PUBLISHED')).toEqual([]);
    expect(await names('ARCHIVED')).toEqual([...ids].sort());
  });

  test('restore: both come back as Draft (publishing again is a separate step)', async () => {
    await archive(ids, 'restore');
    const rows = await app.prisma.vendor.findMany({ where: { id: { in: ids } }, select: { status: true } });
    expect(rows.map((x) => x.status)).toEqual(['DRAFT', 'DRAFT']);
    expect(await names('PUBLISHED')).toEqual([]);
  });
});
