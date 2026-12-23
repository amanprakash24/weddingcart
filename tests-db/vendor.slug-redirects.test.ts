/// <reference types="bun-types" />
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { runAsSystem } from '@/lib/ownership/scope';
import { dbDescribe, loadApp, type App } from './helpers/app';
import { createFixtures, type Fixtures } from './helpers/fixtures';

// Changing a listing's web address (24 Dec 2026) on a real database: the old address is kept and forwards to the current one,
// a chain of changes all forward to the latest, an address used by another listing (now or before) is refused, and a listing
// can take one of its own old addresses back.
dbDescribe('listing web address change (real database)', () => {
  let app: App;
  let fx: Fixtures;
  let slugs: typeof import('@/services/vendorSlug.service').vendorSlugService;
  const vendorIds: string[] = [];
  const sys = <T>(fn: () => Promise<T>) => runAsSystem('test', fn);
  const outcome = (p: Promise<unknown>) => p.then(() => null, (e: Error) => e);
  const slugOf = async (id: string) => (await app.prisma.vendor.findUniqueOrThrow({ where: { id }, select: { slug: true } })).slug;

  async function listing(n: number) {
    const cat = await app.prisma.category.findFirstOrThrow({ select: { id: true } });
    const v = await app.prisma.vendor.create({ data: { slug: `dbtest-slug-${fx.runId}-${n}`, name: `DBTEST slug ${n}`, categoryId: cat.id, city: 'Patna', priceMin: 1, priceMax: 2, image: 'https://example.test/a.jpg', description: 'DBTEST', status: 'PUBLISHED' } });
    vendorIds.push(v.id);
    return v.id;
  }

  beforeAll(async () => {
    app = await loadApp();
    fx = createFixtures(app);
    slugs = (await import('@/services/vendorSlug.service')).vendorSlugService;
  });

  afterAll(async () => {
    if (!app) return;
    await sys(() => app.prisma.vendor.deleteMany({ where: { id: { in: vendorIds } } })); // cascades the old addresses
  });

  test('a changed address forwards from the old one, through every later change, and can be taken back', async () => {
    const a = await sys(() => listing(1));
    const first = await slugOf(a);
    const second = `dbtest-slug-${fx.runId}-new`;
    const r = await sys(() => slugs.change(a, ` Dbtest Slug ${fx.runId} NEW `, { name: 'Test admin' }));
    expect(r).toEqual({ slug: second, previous: first, changed: true });
    expect(await slugOf(a)).toBe(second);
    expect(await sys(() => slugs.resolveOld(first))).toMatchObject({ slug: second, published: true });

    const third = `dbtest-slug-${fx.runId}-third`;
    await sys(() => slugs.change(a, third, {}));
    expect(await sys(() => slugs.resolveOld(first))).toMatchObject({ slug: third }); // the oldest address goes straight to the latest
    expect(await sys(() => slugs.resolveOld(second))).toMatchObject({ slug: third });
    expect((await sys(() => slugs.listOld(a))).map((o) => o.oldSlug).sort()).toEqual([first, second].sort());

    // the same address again changes nothing
    expect(await sys(() => slugs.change(a, third, {}))).toMatchObject({ changed: false });

    // taking back its first address: it no longer forwards, and the current one now does
    await sys(() => slugs.change(a, first, {}));
    expect(await slugOf(a)).toBe(first);
    expect(await sys(() => slugs.resolveOld(first))).toBeNull();
    expect(await sys(() => slugs.resolveOld(third))).toMatchObject({ slug: first });
  });

  test('an address another listing uses, or used before, is refused and nothing changes', async () => {
    const a = await sys(() => listing(2));
    const b = await sys(() => listing(3));
    const aSlug = await slugOf(a);
    const bSlug = await slugOf(b);
    const taken = await outcome(sys(() => slugs.change(a, bSlug, {})));
    expect(taken?.name).toBe('ConflictError');

    await sys(() => slugs.change(b, `dbtest-slug-${fx.runId}-b2`, {}));
    const usedBefore = await outcome(sys(() => slugs.change(a, bSlug, {}))); // b's old address still forwards to b
    expect(usedBefore?.name).toBe('ConflictError');
    expect(await slugOf(a)).toBe(aSlug);
    expect(await sys(() => slugs.resolveOld(bSlug))).toMatchObject({ slug: `dbtest-slug-${fx.runId}-b2` });

    expect((await outcome(sys(() => slugs.change(a, '!!', {}))))?.name).toBe('ValidationError');
    expect((await outcome(sys(() => slugs.change('no-such-listing', 'dbtest-x-y', {}))))?.name).toBe('NotFoundError');
  });
});
