/// <reference types="bun-types" />
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { dbDescribe, loadApp, type App } from './helpers/app';
import { createFixtures, type Fixtures } from './helpers/fixtures';

// Got ready on the lead before the money (30 Dec 2026): names and invitation wait there, and the event the 25% payment creates starts
// with them, taking guest replies at once.
dbDescribe('getting the event ready before the confirmation payment (real database)', () => {
  let app: App;
  let fx: Fixtures;
  let prep: typeof import('@/services/eventPreparation.service').eventPreparationService;
  let rsvp: typeof import('@/services/invitationRsvp.service').invitationRsvpService;
  let pay: typeof import('@/services/commercialFlow.service').recordPaymentForQuotation;
  let login: typeof import('@/services/coupleLogin.service').coupleLoginService;
  const refused = (p: Promise<unknown>) => p.then(() => 'accepted', (e: Error) => e.message);
  const slug = `dbtest-prep-${Date.now().toString(36)}`;

  beforeAll(async () => {
    app = await loadApp();
    fx = createFixtures(app);
    await fx.purge();
    prep = (await import('@/services/eventPreparation.service')).eventPreparationService;
    rsvp = (await import('@/services/invitationRsvp.service')).invitationRsvpService;
    pay = (await import('@/services/commercialFlow.service')).recordPaymentForQuotation;
    login = (await import('@/services/coupleLogin.service')).coupleLoginService;
  });
  afterAll(async () => { if (fx) await fx.purge(); });

  test('waits on the lead, then the payment creates an event that is ready', async () => {
    const c = await fx.consultation();
    const { quotation } = await fx.bookedQuote(c.id);
    expect(await prep.get('CONSULTATION', c.id)).toEqual({ brideName: null, groomName: null, invitationSlug: null });
    await prep.save('CONSULTATION', c.id, { brideName: ' TEST Asha ', groomName: 'TEST Ravi', invitationLink: `https://www.shaadishopping.com/invitations/${slug}` });
    expect(await prep.save('CONSULTATION', c.id, { brideName: 'TEST Asha K', groomName: 'TEST Ravi', invitationLink: slug })).toEqual({ brideName: 'TEST Asha K', groomName: 'TEST Ravi', invitationSlug: slug });
    expect(await rsvp.state(slug)).toBe('SOON'); // the form shows, but nothing is taken before the payment
    expect(await refused(rsvp.reply(slug, { name: 'TEST Guest', phone: '9000000103', coming: false }))).toContain('open soon');

    const agreement = await app.prisma.commercialAgreement.findFirstOrThrow({ where: { quotationId: quotation.id, confirmationId: null } });
    const early = await pay(quotation.id, { amount: agreement.confirmationAmount - 1000, method: 'CASH' }, null);
    expect(early.confirmation.weddingId).toBeNull();
    expect(await rsvp.state(slug)).toBe('SOON');

    const done = await pay(quotation.id, { amount: 1000, method: 'CASH' }, null);
    expect(done.confirmation).toMatchObject({ confirmed: true, error: null });
    const w = await app.prisma.wedding.findUniqueOrThrow({ where: { id: done.confirmation.weddingId! }, include: { couple: true } });
    expect(w).toMatchObject({ invitationSlug: slug, invitationRsvpOpen: true, couple: { brideName: 'TEST Asha K', groomName: 'TEST Ravi' } });
    expect(await rsvp.state(slug)).toBe('OPEN');
    expect(await login.status(w.id)).toMatchObject({ invitation: slug, invitationOff: false });
    const { invitationSwitchService: sw } = await import('@/services/invitationSwitch.service');
    await sw.set(slug, false, null);
    await sw.set(slug, false, null); // twice is fine
    expect(await login.status(w.id)).toMatchObject({ invitation: slug, invitationOff: true });
    await sw.set(slug, true, null);
    expect(await sw.isOff(slug)).toBe(false);
    expect(await refused(prep.save('CONSULTATION', c.id, { brideName: 'x' }))).toContain('already created');

    // Another customer cannot take the same invitation.
    const other = await fx.consultation();
    expect(await refused(prep.save('CONSULTATION', other.id, { invitationLink: slug }))).toContain('another customer');
    expect(await refused(prep.save('CONSULTATION', other.id, { invitationLink: 'not a link!' }))).toContain('Paste the invitation');
  }, 60000);

  test('an invitation another event took meanwhile never blocks the booking', async () => {
    const c = await fx.consultation();
    const { quotation } = await fx.bookedQuote(c.id);
    await prep.save('CONSULTATION', c.id, { invitationLink: `${slug}-b` });
    const first = await app.prisma.wedding.findFirstOrThrow({ where: { invitationSlug: slug } });
    await app.prisma.wedding.update({ where: { id: first.id }, data: { invitationSlug: `${slug}-b` } });
    const agreement = await app.prisma.commercialAgreement.findFirstOrThrow({ where: { quotationId: quotation.id, confirmationId: null } });
    const done = await pay(quotation.id, { amount: agreement.confirmationAmount, method: 'CASH' }, null);
    expect(done.confirmation).toMatchObject({ confirmed: true, error: null });
    const w = await app.prisma.wedding.findUniqueOrThrow({ where: { id: done.confirmation.weddingId! }, include: { tasks: true, couple: true } });
    expect(w.invitationSlug).toBeNull();
    expect(w.couple).toBeNull();
    expect(w.tasks.map((t) => t.title)).toContain('Connect the digital invitation');
  }, 60000);
});
