/// <reference types="bun-types" />
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { dbDescribe, loadApp, type App } from './helpers/app';
import { createFixtures, type Fixtures } from './helpers/fixtures';

// "Give Vivah OS access" on a real database (7 Dec 2026): a vendor added by the team, with no login, gets its owner's login, a first
// code that really signs in, and its own Vivah OS business with the owner as OWNER. The same safety rules as registration approval:
// a mobile that already signs in as another vendor is refused; a person who already has a code keeps it; a vendor with a login is refused.
dbDescribe('give a vendor Vivah OS access (real database)', () => {
  let app: App;
  let fx: Fixtures;
  let give: typeof import('@/services/vendorAccess.service').giveVendorAccess;
  let asPlatform: <T>(fn: () => Promise<T>) => Promise<T>;
  let codes: typeof import('@/services/vendorLoginCode.service').vendorLoginCodeService;
  const vendorIds: string[] = [];
  const phones: string[] = [];
  let founderId = '';
  let digits = '';
  let categoryId = '';

  // The error a refused call ends with (awaited here, not with expect().rejects, which left a Prisma call waiting under bun test).
  const failure = (p: Promise<unknown>) => p.then(() => 'no error', (e: Error) => e.message);
  const phone = (n: number) => {
    const p = `932${digits}${n}00`.slice(0, 10);
    phones.push(p);
    return p;
  };
  const vendor = async (n: number) => {
    const v = await app.prisma.vendor.create({
      data: { slug: `dbtest-access-${fx.runId}-${n}`, name: `DBTEST Access ${fx.runId} ${n}`, categoryId, city: 'Patna', priceMin: 1, priceMax: 2, image: 'x', description: 'x' },
    });
    vendorIds.push(v.id);
    return v.id;
  };

  beforeAll(async () => {
    app = await loadApp();
    fx = createFixtures(app);
    await fx.purge();
    const realGive = (await import('@/services/vendorAccess.service')).giveVendorAccess;
    const scope = await import('@/lib/ownership/scope');
    // As the route runs it: as Shaadi Shopping (platformScoped).
    asPlatform = (fn) => scope.runInScope(scope.PLATFORM_SCOPE, fn);
    give = (...a) => asPlatform(() => realGive(...a));
    codes = (await import('@/services/vendorLoginCode.service')).vendorLoginCodeService;
    const [{ id: anyVendorId }] = await fx.vendors(1);
    categoryId = (await app.prisma.vendor.findUniqueOrThrow({ where: { id: anyVendorId }, select: { categoryId: true } })).categoryId;
    digits = fx.runId.replace(/\D/g, '').padEnd(4, '0').slice(0, 4);
    const f = await app.prisma.user.create({ data: { phone: phone(9), name: `DBTEST Founder ${fx.runId}`, roles: { create: [{ role: 'SUPER_ADMIN' }] } } });
    founderId = f.id;
  });

  afterAll(async () => {
    if (!app) return;
    const users = await app.prisma.user.findMany({ where: { phone: { in: phones } }, select: { id: true } });
    const userIds = users.map((u) => u.id);
    await app.prisma.loginAttempt.deleteMany({ where: { identifier: { in: phones.map((p) => `vendor-code:${p}`) } } });
    await app.prisma.businessMember.deleteMany({ where: { business: { vendorId: { in: vendorIds } } } });
    await app.prisma.business.deleteMany({ where: { vendorId: { in: vendorIds } } });
    await app.prisma.vendorProfile.deleteMany({ where: { vendorId: { in: vendorIds } } });
    await app.prisma.user.deleteMany({ where: { id: { in: userIds } } }); // roles and code records go with them
    await app.prisma.vendor.deleteMany({ where: { id: { in: vendorIds } } });
    if (fx) await fx.purge();
  });

  test('a vendor with no login: login + first code that signs in + its own business with the owner as OWNER', async () => {
    const v = await vendor(1);
    const mobile = phone(1);
    const r = await give(v, `+91 ${mobile.slice(0, 5)} ${mobile.slice(5)}`, founderId);
    expect(r).toMatchObject({ mobile, keptOwnCode: false, businessReady: true });
    expect(r.code).toMatch(/^\d{6}$/);

    const user = await app.prisma.user.findUniqueOrThrow({ where: { phone: mobile }, include: { roles: true, vendorProfile: true, loginCodeEvents: true } });
    expect(user.roles.map((x) => x.role)).toContain('VENDOR');
    expect(user.vendorProfile?.vendorId).toBe(v);
    expect(user.loginCodeGiven).toBe(true);
    expect(user.loginCodeEvents).toMatchObject([{ kind: 'GIVEN', byUserId: founderId, via: 'Command Center · Vendors' }]);
    expect(user.loginCodeHash).not.toBe(r.code);

    const business = await app.prisma.business.findUniqueOrThrow({ where: { vendorId: v }, include: { members: true } });
    expect(business.kind).toBe('VENDOR');
    expect(business.members).toMatchObject([{ userId: user.id, role: 'OWNER', removedAt: null }]);

    expect(await codes.verify(mobile, r.code)).not.toBeNull();
  });

  test('refused: a vendor that already has a login, a mobile that signs in as another vendor, a bad number', async () => {
    const [first] = vendorIds;
    expect(await failure(give(first, phone(2), founderId))).toMatch(/already has a login/);
    const second = await vendor(2);
    expect(await failure(give(second, phones[1], founderId))).toMatch(/already signs in as/);
    expect(await failure(give(second, '12345', founderId))).toMatch(/10-digit/);
    expect(await app.prisma.vendorProfile.findUnique({ where: { vendorId: second } })).toBeNull();
    expect(await app.prisma.business.findUnique({ where: { vendorId: second } })).toBeNull();
  });

  test('a person who already has a code keeps it: nothing is issued or shown, the business is still made', async () => {
    const v = await vendor(3);
    const mobile = phone(3);
    const existing = await app.prisma.user.create({ data: { phone: mobile, loginCodeHash: '$2a$10$existingexistingexistingexistingexistingexistingexist', roles: { create: [{ role: 'CUSTOMER' }] } } });
    const r = await give(v, mobile, founderId);
    expect(r).toMatchObject({ code: null, keptOwnCode: true, businessReady: true });
    const after = await app.prisma.user.findUniqueOrThrow({ where: { id: existing.id }, include: { roles: true, loginCodeEvents: true } });
    expect(after.loginCodeHash).toBe(existing.loginCodeHash);
    expect(after.loginCodeEvents).toEqual([]);
    expect(after.roles.map((x) => x.role).sort()).toEqual(['CUSTOMER', 'VENDOR']);
  });
});
