/// <reference types="bun-types" />
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { dbDescribe, loadApp, type App } from './helpers/app';
import { createFixtures, type Fixtures } from './helpers/fixtures';

// Vendor registration review history (vendor registration plan, PR 1, 8 Dec 2026) on a real database: every decision is one
// history row written with the change; the database refuses to change or delete a history row on its own; two approvals at the
// same moment make exactly one listing; only a founder (checked in the database) can restore an archived application.
dbDescribe('vendor application review history (real database)', () => {
  let app: App;
  let fx: Fixtures;
  let service: typeof import('@/services/vendorApplication.service').vendorApplicationService;
  let categoryId = '';
  let staffId = '';
  let founderId = '';
  const applicationIds: string[] = [];
  const phones: string[] = [];

  const outcome = (p: Promise<unknown>) => p.then(() => null, (e: Error) => e);
  const events = (applicationId: string) => app.prisma.vendorApplicationEvent.findMany({ where: { applicationId }, orderBy: { createdAt: 'asc' } });

  async function newApplication(n: number) {
    const ownerPhone = `94${fx.runId.replace(/\D/g, '').padEnd(6, '0').slice(0, 6)}${String(n).padStart(2, '0')}`;
    phones.push(ownerPhone);
    // One photo, approved, so an approval can make a listing (PR 2: a listing needs an approved photo).
    const a = await service.create({ businessName: `DBTEST Registration ${fx.runId} ${n}`, ownerName: 'DBTEST Owner', ownerPhone, ownerEmail: '', category: categoryId, city: 'Patna', portfolioImages: [`https://res.cloudinary.com/dbtest/image/upload/v1/shaadishopping/vendor-onboarding/${fx.runId}-${n}.jpg`] });
    await service.reviewMedia(a.id, { action: 'approve_all' }, staffId);
    applicationIds.push(a.id);
    return a;
  }

  beforeAll(async () => {
    app = await loadApp();
    fx = createFixtures(app);
    await fx.purge();
    service = (await import('@/services/vendorApplication.service')).vendorApplicationService;
    const [{ id: anyVendorId }] = await fx.vendors(1);
    categoryId = (await app.prisma.vendor.findUniqueOrThrow({ where: { id: anyVendorId }, select: { categoryId: true } })).categoryId;
    // People of the test's own: one team member, one founder.
    staffId = (await app.prisma.user.create({ data: { name: 'DBTEST Staff', roles: { create: { role: 'SALES' } } } })).id;
    founderId = (await app.prisma.user.create({ data: { name: 'DBTEST Founder', roles: { create: { role: 'SUPER_ADMIN' } } } })).id;
  });

  afterAll(async () => {
    if (!app) return;
    const apps = await app.prisma.vendorApplication.findMany({ where: { id: { in: applicationIds } }, select: { vendorId: true } });
    const vendorIds = apps.map((a) => a.vendorId).filter((v): v is string => Boolean(v));
    // Deleting the application takes its history with it (the one delete the database allows: see the migration).
    await app.prisma.vendorApplication.deleteMany({ where: { id: { in: applicationIds } } });
    const owners = await app.prisma.user.findMany({ where: { phone: { in: phones } }, select: { id: true } });
    await app.prisma.vendorProfile.deleteMany({ where: { userId: { in: owners.map((o) => o.id) } } });
    await app.prisma.vendorCapability.deleteMany({ where: { vendorId: { in: vendorIds } } });
    // Approval makes the listing's business (PR 5): it goes with the listing; its members first.
    await app.prisma.businessMember.deleteMany({ where: { business: { vendorId: { in: vendorIds } } } });
    await app.prisma.business.deleteMany({ where: { vendorId: { in: vendorIds } } });
    await app.prisma.vendor.deleteMany({ where: { id: { in: vendorIds } } });
    await app.prisma.userRole.deleteMany({ where: { userId: { in: [...owners.map((o) => o.id), staffId, founderId] } } });
    await app.prisma.user.deleteMany({ where: { id: { in: [...owners.map((o) => o.id), staffId, founderId] } } });
    if (fx) await fx.purge();
  });

  test('a rejection is saved with one history row: who, from, to and why', async () => {
    const a = await newApplication(1);
    await service.updateStatus(a.id, { to: 'REJECTED', reason: 'DBTEST photos are not of this venue' }, staffId);
    const row = await app.prisma.vendorApplication.findUniqueOrThrow({ where: { id: a.id } });
    expect(row.status).toBe('REJECTED');
    const log = (await events(a.id)).filter((e) => e.kind === 'STATUS');
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ kind: 'STATUS', fromStatus: 'NEW', toStatus: 'REJECTED', reason: 'DBTEST photos are not of this venue', actorId: staffId, actorName: 'DBTEST Staff' });
  });

  test('the database refuses to change or delete a history row on its own', async () => {
    const [row] = (await events(applicationIds[0])).filter((e) => e.kind === 'STATUS');
    const change = await outcome(app.prisma.vendorApplicationEvent.update({ where: { id: row.id }, data: { reason: 'rewritten' } }));
    expect(change?.message).toContain('append-only');
    const remove = await outcome(app.prisma.vendorApplicationEvent.delete({ where: { id: row.id } }));
    expect(remove?.message).toContain('append-only');
    const raw = await outcome(app.prisma.$executeRawUnsafe(`DELETE FROM "vendor_application_events" WHERE "id" = '${row.id}'`));
    expect(raw?.message).toContain('append-only');
    expect((await events(applicationIds[0])).find((e) => e.id === row.id)?.reason).toBe('DBTEST photos are not of this venue');
  });

  test('two approvals at the same moment: one succeeds, one is told someone else changed it, and there is exactly one listing', async () => {
    const a = await newApplication(2);
    const results = await Promise.all([
      outcome(service.updateStatus(a.id, { to: 'APPROVED' }, staffId)),
      outcome(service.updateStatus(a.id, { to: 'APPROVED' }, founderId)),
    ]);
    const failures = results.filter((r) => r !== null);
    expect(failures).toHaveLength(1);
    expect(failures[0]!.message).toMatch(/Someone else changed this application|already approved/);
    const vendors = await app.prisma.vendor.count({ where: { name: `DBTEST Registration ${fx.runId} 2` } });
    expect(vendors).toBe(1);
    const log = await events(a.id);
    expect(log.filter((e) => e.toStatus === 'APPROVED')).toHaveLength(1);
  });

  test('archive keeps the application and its listing; only a founder can restore it, back to where it was', async () => {
    const approvedId = applicationIds[1];
    const before = await app.prisma.vendorApplication.findUniqueOrThrow({ where: { id: approvedId }, select: { vendorId: true } });
    await service.updateStatus(approvedId, { to: 'ARCHIVED', reason: 'DBTEST duplicate registration' }, staffId);
    const archived = await app.prisma.vendorApplication.findUniqueOrThrow({ where: { id: approvedId }, select: { status: true, vendorId: true } });
    expect(archived).toEqual({ status: 'ARCHIVED', vendorId: before.vendorId });
    expect((await app.prisma.vendor.findUniqueOrThrow({ where: { id: before.vendorId! } })).status).toBe('PUBLISHED');

    expect((await outcome(service.restore(approvedId, staffId)))?.message).toContain('Only the founder');
    expect((await app.prisma.vendorApplication.findUniqueOrThrow({ where: { id: approvedId } })).status).toBe('ARCHIVED');

    await service.restore(approvedId, founderId);
    expect((await app.prisma.vendorApplication.findUniqueOrThrow({ where: { id: approvedId } })).status).toBe('APPROVED');
    const log = (await events(approvedId)).filter((e) => e.kind !== 'MEDIA');
    expect(log.map((e) => [e.kind, e.toStatus])).toEqual([['STATUS', 'APPROVED'], ['STATUS', 'ARCHIVED'], ['RESTORED', 'APPROVED']]);
    expect(log[2].actorName).toBe('DBTEST Founder');
  });

  test('the default list leaves archived applications out; asking for them shows them', async () => {
    const a = await newApplication(3);
    await service.updateStatus(a.id, { to: 'ARCHIVED', reason: 'DBTEST test entry' }, staffId);
    const ids = (r: { data: { id: string }[] }) => r.data.map((x) => x.id);
    expect(ids(await service.list({}))).not.toContain(a.id);
    expect(ids(await service.list({ includeArchived: true }))).toContain(a.id);
    expect(ids(await service.list({ status: 'ARCHIVED' }))).toContain(a.id);
  });
});
