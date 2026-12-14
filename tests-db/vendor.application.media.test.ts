/// <reference types="bun-types" />
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { dbDescribe, loadApp, type App } from './helpers/app';
import { createFixtures, type Fixtures } from './helpers/fixtures';

// Each registration photo and the video approved or rejected on its own (vendor registration plan, PR 2, 8 Dec 2026), on a real
// database: approval publishes only the approved photos, cover first, and the video only if approved; every decision is in the
// history; a decision and an approval at the same moment never interleave; an approved application's photos are locked.
dbDescribe('vendor application photo review (real database)', () => {
  let app: App;
  let fx: Fixtures;
  let service: typeof import('@/services/vendorApplication.service').vendorApplicationService;
  let categoryId = '';
  let staffId = '';
  const applicationIds: string[] = [];
  const phones: string[] = [];
  const up = (n: string) => `https://res.cloudinary.com/dbtest/image/upload/v1/shaadishopping/vendor-onboarding/${fx.runId}-${n}.jpg`;
  const tour = () => `https://res.cloudinary.com/dbtest/video/upload/v1/shaadishopping/vendor-onboarding/${fx.runId}-tour.mp4`;
  const outcome = (p: Promise<unknown>) => p.then(() => null, (e: Error) => e);
  const mediaOf = (id: string) => app.prisma.vendorApplicationMedia.findMany({ where: { applicationId: id }, orderBy: [{ position: 'asc' }, { id: 'asc' }] });

  async function newApplication(n: number) {
    const ownerPhone = `93${fx.runId.replace(/\D/g, '').padEnd(6, '0').slice(0, 6)}${String(n).padStart(2, '0')}`;
    phones.push(ownerPhone);
    const a = await service.create({
      businessName: `DBTEST Media ${fx.runId} ${n}`, ownerName: 'DBTEST Owner', ownerPhone, ownerEmail: '', category: categoryId, city: 'Patna',
      address: 'DBTEST Road, Patna', mapLink: 'https://maps.app.goo.gl/dbtest',
      portfolioImages: [up(`${n}a`), up(`${n}b`), up(`${n}c`)], foodMenuImages: [up(`${n}menu`)], tourVideo: tour(),
    });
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
    staffId = (await app.prisma.user.create({ data: { name: 'DBTEST Media Staff', roles: { create: { role: 'SALES' } } } })).id;
  });

  afterAll(async () => {
    if (!app) return;
    const apps = await app.prisma.vendorApplication.findMany({ where: { id: { in: applicationIds } }, select: { vendorId: true } });
    const vendorIds = apps.map((a) => a.vendorId).filter((v): v is string => Boolean(v));
    await app.prisma.vendorApplication.deleteMany({ where: { id: { in: applicationIds } } }); // media + history go with it
    const owners = await app.prisma.user.findMany({ where: { phone: { in: phones } }, select: { id: true } });
    await app.prisma.vendorProfile.deleteMany({ where: { userId: { in: owners.map((o) => o.id) } } });
    await app.prisma.vendorCapability.deleteMany({ where: { vendorId: { in: vendorIds } } });
    // Approval makes the listing's business (PR 5): it goes with the listing; its members first.
    await app.prisma.businessMember.deleteMany({ where: { business: { vendorId: { in: vendorIds } } } });
    await app.prisma.business.deleteMany({ where: { vendorId: { in: vendorIds } } });
    await app.prisma.vendor.deleteMany({ where: { id: { in: vendorIds } } });
    await app.prisma.userRole.deleteMany({ where: { userId: { in: [...owners.map((o) => o.id), staffId] } } });
    await app.prisma.user.deleteMany({ where: { id: { in: [...owners.map((o) => o.id), staffId] } } });
    if (fx) await fx.purge();
  });

  test('a new registration starts with one waiting row per photo, menu card and the video; approval waits for them', async () => {
    const a = await newApplication(1);
    const media = await mediaOf(a.id);
    expect(media.map((m) => m.kind).sort()).toEqual(['MENU', 'PHOTO', 'PHOTO', 'PHOTO', 'VIDEO']);
    expect(media.filter((m) => m.kind === 'PHOTO')).toHaveLength(3);
    expect(media.every((m) => m.status === 'PENDING')).toBe(true);
    const refused = await outcome(service.updateStatus(a.id, { to: 'APPROVED' }, staffId));
    expect(refused?.message).toContain('still waiting');
    expect((await app.prisma.vendorApplication.findUniqueOrThrow({ where: { id: a.id } })).status).toBe('NEW');
    expect(await app.prisma.vendor.count({ where: { name: `DBTEST Media ${fx.runId} 1` } })).toBe(0);
  });

  test('reject one photo with a reason, approve the rest, move the cover: the listing shows only approved photos, cover first, no video', async () => {
    const id = applicationIds[0];
    const byUrl = async (u: string) => (await mediaOf(id)).find((m) => m.url === u)!;
    expect((await outcome(service.reviewMedia(id, { action: 'reject', mediaId: (await byUrl(up('1a'))).id, reason: '' }, staffId)))?.message).toContain('reason');
    await service.reviewMedia(id, { action: 'reject', mediaId: (await byUrl(up('1a'))).id, reason: 'DBTEST not this venue' }, staffId);
    await service.reviewMedia(id, { action: 'reject', mediaId: (await byUrl(tour())).id, reason: 'DBTEST shaky video' }, staffId);
    await service.reviewMedia(id, { action: 'approve_all' }, staffId);
    // The first approved photo took the cover; the team moves it to the third.
    expect((await byUrl(up('1b'))).isCover).toBe(true);
    await service.reviewMedia(id, { action: 'cover', mediaId: (await byUrl(up('1c'))).id }, staffId);
    expect((await mediaOf(id)).filter((m) => m.isCover).map((m) => m.url)).toEqual([up('1c')]);
    expect((await byUrl(up('1a')))).toMatchObject({ status: 'REJECTED', reason: 'DBTEST not this venue', reviewedById: staffId, reviewedByName: 'DBTEST Media Staff' });

    await service.updateStatus(id, { to: 'APPROVED' }, staffId);
    const { vendorId } = await app.prisma.vendorApplication.findUniqueOrThrow({ where: { id } });
    const listing = await app.prisma.vendor.findUniqueOrThrow({ where: { id: vendorId! } });
    expect(listing.image).toBe(up('1c'));
    expect(listing.images).toEqual([up('1c'), up('1b')]);
    expect(listing.virtualTourVideo).toBe('');
    // the registration's address and own Google Maps link go onto the listing (9 Dec 2026)
    expect(listing).toMatchObject({ address: 'DBTEST Road, Patna', mapLink: 'https://maps.app.goo.gl/dbtest' });
    expect(listing.images).not.toContain(up('1menu'));

    const log = await app.prisma.vendorApplicationEvent.findMany({ where: { applicationId: id, kind: 'MEDIA' }, orderBy: { createdAt: 'asc' } });
    expect(log.map((e) => e.message)).toEqual(['Photo 1 rejected', 'Video rejected', 'Approved 2 photos', 'Photo 3 set as cover']);
    expect(log[0]).toMatchObject({ reason: 'DBTEST not this venue', actorName: 'DBTEST Media Staff' });
  });

  test('once approved, the photos are locked; rejecting the cover photo before approval hands the cover on', async () => {
    const locked = await outcome(service.reviewMedia(applicationIds[0], { action: 'approve_all' }, staffId));
    expect(locked?.message).toContain('approved');

    const b = await newApplication(2);
    await service.reviewMedia(b.id, { action: 'approve_all' }, staffId);
    const cover = (await mediaOf(b.id)).find((m) => m.isCover)!;
    await service.reviewMedia(b.id, { action: 'reject', mediaId: cover.id, reason: 'DBTEST blurry' }, staffId);
    const after = await mediaOf(b.id);
    expect(after.filter((m) => m.isCover)).toHaveLength(1);
    expect(after.find((m) => m.isCover)!.id).not.toBe(cover.id);
    // At most one cover, even straight in the database.
    const second = after.find((m) => m.kind === 'PHOTO' && !m.isCover && m.status === 'APPROVED')!;
    expect((await outcome(app.prisma.vendorApplicationMedia.update({ where: { id: second.id }, data: { isCover: true } })))?.message).toBeTruthy();
  });

  test('a photo rejected at the same moment as the approval: one waits for the other, and the listing never shows a rejected photo', async () => {
    const c = await newApplication(3);
    await service.reviewMedia(c.id, { action: 'approve_all' }, staffId);
    const victim = (await mediaOf(c.id)).find((m) => m.url === up('3b'))!;
    const [approval, rejection] = await Promise.all([
      outcome(service.updateStatus(c.id, { to: 'APPROVED' }, staffId)),
      outcome(service.reviewMedia(c.id, { action: 'reject', mediaId: victim.id, reason: 'DBTEST race' }, staffId)),
    ]);
    expect(approval).toBeNull(); // the approval always succeeds: either way two approved photos remain
    const row = await app.prisma.vendorApplication.findUniqueOrThrow({ where: { id: c.id } });
    const status = (await app.prisma.vendorApplicationMedia.findUniqueOrThrow({ where: { id: victim.id } })).status;
    // Whichever went first, the listing matches the photo's final decision: rejected first → left out; approved first → the
    // rejection is refused and the photo stays approved and listed.
    expect(row.vendorId).toBeTruthy();
    const listing = await app.prisma.vendor.findUniqueOrThrow({ where: { id: row.vendorId! } });
    expect(listing.images.includes(up('3b'))).toBe(status === 'APPROVED');
    if (rejection) expect(rejection.message).toContain('approved');
  });
});
