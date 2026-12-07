/// <reference types="bun-types" />
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { dbDescribe, loadApp, type App } from './helpers/app';
import { createFixtures, type Fixtures } from './helpers/fixtures';

// The founder's vendor sign-in list on a real database: three vendors of the test's own (a login with a code, a login with no
// code, no login at all), a founder who makes a code, a real sign-in and the vendor's own change. The list must say who set each
// code and when the vendor last signed in — and never carry a code or its hash.
dbDescribe('vendor sign-in list (real database)', () => {
  let app: App;
  let fx: Fixtures;
  let codes: typeof import('@/services/vendorLoginCode.service').vendorLoginCodeService;
  let list: typeof import('@/services/vendorSignIns.service').listVendorSignIns;
  const vendorIds: string[] = [];
  const userIds: string[] = [];
  const phones: string[] = [];
  let withCode = '';
  let noCode = '';
  let noLogin = '';
  let vendorUser = '';
  let founderId = '';

  const rowFor = async (vendorId: string) => {
    const row = (await list()).find((r) => r.vendorId === vendorId);
    if (!row) throw new Error('vendor missing from the list');
    return row;
  };

  beforeAll(async () => {
    app = await loadApp();
    fx = createFixtures(app);
    await fx.purge();
    codes = (await import('@/services/vendorLoginCode.service')).vendorLoginCodeService;
    list = (await import('@/services/vendorSignIns.service')).listVendorSignIns;
    const [{ id: anyVendorId }] = await fx.vendors(1);
    const { categoryId } = await app.prisma.vendor.findUniqueOrThrow({ where: { id: anyVendorId }, select: { categoryId: true } });
    const digits = fx.runId.replace(/\D/g, '').padEnd(4, '0').slice(0, 4);
    const vendor = async (n: number) => {
      const v = await app.prisma.vendor.create({
        data: { slug: `dbtest-signin-${fx.runId}-${n}`, name: `DBTEST Sign-in ${fx.runId} ${n}`, categoryId, city: 'Patna', priceMin: 1, priceMax: 2, image: 'x', description: 'x' },
      });
      vendorIds.push(v.id);
      return v.id;
    };
    const person = async (n: number, roles: ('VENDOR' | 'SUPER_ADMIN')[], name?: string) => {
      const phone = `931${digits}${n}00`.slice(0, 10);
      phones.push(phone);
      const u = await app.prisma.user.create({ data: { phone, name, roles: { create: roles.map((role) => ({ role })) } } });
      userIds.push(u.id);
      return u.id;
    };
    withCode = await vendor(1);
    noCode = await vendor(2);
    noLogin = await vendor(3);
    vendorUser = await person(1, ['VENDOR']);
    await app.prisma.vendorProfile.create({ data: { userId: vendorUser, vendorId: withCode } });
    await app.prisma.vendorProfile.create({ data: { userId: await person(2, ['VENDOR']), vendorId: noCode } });
    founderId = await person(3, ['SUPER_ADMIN'], `DBTEST Founder ${fx.runId}`);
  });

  afterAll(async () => {
    if (!app) return;
    await app.prisma.loginAttempt.deleteMany({ where: { identifier: { in: [...phones.map((p) => `vendor-code:${p}`), ...userIds.map((u) => `vendor-code-change:${u}`)] } } });
    await app.prisma.vendorProfile.deleteMany({ where: { userId: { in: userIds } } });
    await app.prisma.user.deleteMany({ where: { id: { in: userIds } } }); // code records go with them
    await app.prisma.vendor.deleteMany({ where: { id: { in: vendorIds } } });
    if (fx) await fx.purge();
  });

  test('before any code: no login, and a login with no code', async () => {
    expect((await rowFor(noLogin)).login).toBeNull();
    expect((await rowFor(noCode)).login).toMatchObject({ hasCode: false, codeSetAt: null, lastSignInAt: null, lastChange: null, onTeam: false });
  });

  test('the founder makes a code: the list says when and who, and the code is recorded with them', async () => {
    const { code } = await codes.issue(withCode, founderId);
    const row = await rowFor(withCode);
    expect(row.login).toMatchObject({ mobile: phones[0], hasCode: true, codeGiven: true, lastSignInAt: null });
    expect(row.login?.lastChange).toMatchObject({ kind: 'REPLACED', by: `DBTEST Founder ${fx.runId}`, themselves: false });
    expect(Date.now() - Date.parse(row.login!.codeSetAt!)).toBeLessThan(60_000);
    const sent = JSON.stringify(await list());
    expect(sent).not.toContain(code);
    expect(sent).not.toMatch(/\$2[aby]\$/);
    const events = await app.prisma.loginCodeEvent.findMany({ where: { userId: vendorUser } });
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ kind: 'REPLACED', byUserId: founderId, via: 'Command Center · Vendors' });

    // The vendor signs in: the list shows the sign-in.
    expect((await codes.verify(phones[0], code))?.vendorId).toBe(withCode);
    expect(Date.now() - Date.parse((await rowFor(withCode)).login!.lastSignInAt!)).toBeLessThan(60_000);

    // The vendor chooses their own code: the list says so.
    const next = code === '730518' ? '815204' : '730518';
    expect(await codes.change(vendorUser, { current: code, next, confirm: next }, { kind: 'CHANGED_BY_THEMSELVES', byUserId: vendorUser, via: 'Vivah OS · Settings' })).toEqual({ changed: true });
    expect((await rowFor(withCode)).login).toMatchObject({ codeGiven: false, lastChange: { kind: 'CHANGED_BY_THEMSELVES', themselves: true } });
  });

  test('a wrong code is not a sign-in', async () => {
    const before = (await rowFor(noCode)).login?.lastSignInAt;
    expect(await codes.verify(phones[1], '482913')).toBeNull();
    expect((await rowFor(noCode)).login?.lastSignInAt).toBe(before ?? null);
  });

  test('a code made without saying who (older callers) is still made, just not recorded', async () => {
    await codes.issue(noCode);
    expect((await rowFor(noCode)).login).toMatchObject({ hasCode: true, lastChange: null });
  });

  test('"last sign-in" looks back exactly as far as sign-ins are kept', async () => {
    const { LAST_SIGN_IN_DAYS } = await import('@/lib/admin/vendorSignIns');
    const { RETENTION_DAYS } = await import('@/lib/auth/rateLimit');
    expect(LAST_SIGN_IN_DAYS).toBe(RETENTION_DAYS);
  });
});
