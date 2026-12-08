/// <reference types="bun-types" />
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { dbDescribe, loadApp, type App } from './helpers/app';
import { createFixtures, type Fixtures } from './helpers/fixtures';

// The review page and the vendor's link (vendor registration plan, PR 7), on a real database through the real service.
// Request info gives a signed link tied to that request; the link shows the team's message and never the owner's phone or
// email; sending checks everything again, adds new photos as waiting, moves the application back to New with a history row,
// and then the link stops working. A newer request makes the older link stop working too.
dbDescribe('application review and the vendor link (real database)', () => {
  let app: App;
  let fx: Fixtures;
  let cat: { id: string; slug: string; name: string };
  let staffId = '';
  const applicationIds: string[] = [];
  const outcome = (p: Promise<unknown>) => p.then(() => null, (e: Error) => e);
  const photo = (n: string) => `https://res.cloudinary.com/dbtest/image/upload/v1/shaadishopping/vendor-onboarding/${fx.runId}-${n}.jpg`;
  const tokenOf = (path: string) => path.split('/').pop()!;

  beforeAll(async () => {
    process.env.CLOUDINARY_CLOUD_NAME ||= 'dbtest';
    process.env.NEXTAUTH_SECRET ||= 'dbtest-secret';
    app = await loadApp();
    fx = createFixtures(app);
    await fx.purge();
    cat = (await app.prisma.category.findFirst({ orderBy: { slug: 'asc' }, select: { id: true, slug: true, name: true } }))!;
    staffId = (await app.prisma.user.create({ data: { name: 'DBTEST Review Staff', roles: { create: { role: 'SALES' } } } })).id;
  });

  afterAll(async () => {
    if (!app) return;
    await app.prisma.vendorApplication.deleteMany({ where: { id: { in: applicationIds } } });
    await app.prisma.userRole.deleteMany({ where: { userId: staffId } });
    await app.prisma.user.deleteMany({ where: { id: staffId } });
    if (fx) await fx.purge();
  });

  async function register(tag: string) {
    const { vendorApplicationService: service } = await import('@/services/vendorApplication.service');
    const a = await service.create({
      businessName: `DBTEST Review ${fx.runId} ${tag}`, ownerName: 'DBTEST Owner', ownerPhone: `91${fx.runId.replace(/\D/g, '').padEnd(6, '0').slice(0, 6)}${tag.length}${tag.length}`,
      ownerEmail: 'owner@example.test', category: cat.id, city: 'Patna', description: 'Short', portfolioImages: [photo(`${tag}-1`)],
    });
    applicationIds.push(a.id);
    return { id: a.id, service };
  }

  test('review marks: one photo and no price are Missing, and the suggested message names them', async () => {
    const { id, service } = await register('marks');
    const r = (await service.review(id))!;
    expect(r.sections.find((s) => s.key === 'photos')!.mark).toBe('MISSING');
    expect(r.sections.find((s) => s.key === 'categories')!.missing).toEqual([`your price for ${cat.name}`]);
    expect(r.ready).toBe(false);
    expect(r.suggestedMessage).toContain('At least 3 photos');
    expect(r.resume).toBeNull();
  });

  test('request info → the link shows the message (no phone or email) → the vendor sends → back to New, photos waiting, link closed', async () => {
    const { id, service } = await register('loop');
    const asked = (await service.updateStatus(id, { to: 'INFO_NEEDED', message: 'Please send two more photos of the hall.' }, staffId))!;
    expect(asked.resumePath).toMatch(/^\/vendor-registration\/resume\//);
    const token = tokenOf(asked.resumePath!);
    expect((await service.review(id))!.resume?.path).toBe(asked.resumePath);

    const view = (await service.resumeView(token))!;
    expect(view.message).toBe('Please send two more photos of the hall.');
    expect(JSON.stringify(view)).not.toContain('owner@example.test');
    expect(JSON.stringify(view)).not.toContain('ownerPhone');

    // A photo from another website is refused, and nothing changes.
    expect((await outcome(service.resubmit(token, { newPhotos: ['https://elsewhere.example/x.jpg'] })))?.message).toContain('other websites');
    // Nothing changed at all is refused.
    expect((await outcome(service.resubmit(token, {})))?.message).toContain('Nothing was changed');
    expect((await app.prisma.vendorApplication.findUniqueOrThrow({ where: { id } })).status).toBe('INFO_NEEDED');

    const sent = await service.resubmit(token, { description: 'A longer description of our hall and our service.', newPhotos: [photo('loop-2'), photo('loop-3')] });
    expect(sent.changed).toEqual(['description', '2 new photos']);
    const after = await app.prisma.vendorApplication.findUniqueOrThrow({ where: { id }, include: { media: { orderBy: { position: 'asc' } } } });
    expect(after.status).toBe('NEW');
    expect(after.description).toBe('A longer description of our hall and our service.');
    expect(after.media.map((m) => [m.position, m.status])).toEqual([[1, 'PENDING'], [2, 'PENDING'], [3, 'PENDING']]);
    const last = await app.prisma.vendorApplicationEvent.findFirstOrThrow({ where: { applicationId: id }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] });
    expect([last.kind, last.fromStatus, last.toStatus, last.actorName]).toEqual(['RESUBMITTED', 'INFO_NEEDED', 'NEW', 'The vendor']);

    // The link is used up.
    expect(await service.resumeView(token)).toBeNull();
    expect((await outcome(service.resubmit(token, { description: 'Again' })))?.message).toContain('no longer in use');
  });

  test('a newer request closes the older link; a forged or other application link never opens', async () => {
    const { id, service } = await register('newer');
    const first = tokenOf((await service.updateStatus(id, { to: 'INFO_NEEDED', message: 'First request for more details.' }, staffId))!.resumePath!);
    await service.updateStatus(id, { to: 'ON_HOLD' }, staffId);
    const second = tokenOf((await service.updateStatus(id, { to: 'INFO_NEEDED', message: 'Second request for more details.' }, staffId))!.resumePath!);
    expect(await service.resumeView(first)).toBeNull();
    expect((await service.resumeView(second))!.message).toBe('Second request for more details.');
    expect(await service.resumeView(`${second.split('.')[0]}.AAAA`)).toBeNull();
    // Two sends at once: exactly one goes through.
    const results = await Promise.all([
      service.resubmit(second, { description: 'Send one, at the same time as send two.' }).then(() => 'ok', (e: Error) => e.message),
      service.resubmit(second, { description: 'Send two, at the same time as send one.' }).then(() => 'ok', (e: Error) => e.message),
    ]);
    expect(results.filter((r) => r === 'ok')).toHaveLength(1);
    expect(await app.prisma.vendorApplicationEvent.count({ where: { applicationId: id, kind: 'RESUBMITTED' } })).toBe(1);
  });
});
