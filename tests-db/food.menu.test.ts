/// <reference types="bun-types" />
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { dbDescribe, loadApp, type App } from './helpers/app';
import { createFixtures, type Fixtures } from './helpers/fixtures';

// The client's food menu (2 Jan 2027) on a real database: the 25% from real payments, the last month, this client's own numbers, who may
// choose, and that nobody overwrites or confirms something they have not seen.
dbDescribe('Food menu (real database)', () => {
  let app: App;
  let fx: Fixtures;
  let food: typeof import('@/services/foodMenu.service').foodMenuService;
  let asCouple: typeof import('@/lib/customer/coupleEntry').asCoupleWedding;
  let inScope: typeof import('@/lib/ownership/scope').runInScope;
  let weddingId = '';
  let couple = '';
  let advancePaymentId = '';
  const phone = `9${String(Date.now()).slice(-9)}`;
  const day = (n: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(Date.now() + n * 86_400_000));
  const errorOf = async (p: Promise<unknown>) => (await p.then(() => null, (e: Error) => e))?.message ?? null;
  const client = (menuId: string, body: Record<string, unknown>) => asCouple(weddingId, couple, () => food.clientAction(weddingId, menuId, body, couple), 'menu');
  const mine = async () => (await asCouple(weddingId, couple, () => food.forClient(weddingId), 'view'))[0];
  const moveTo = async (n: number) => {
    await app.prisma.wedding.update({ where: { id: weddingId }, data: { primaryDate: new Date(`${day(n)}T00:00:00Z`) } });
    await app.prisma.weddingEvent.updateMany({ where: { weddingId }, data: { date: new Date(`${day(n)}T00:00:00Z`) } });
  };
  const form = { name: `DBTEST card ${Date.now()}`, functionId: null, sections: [{ title: 'Starters', choose: 2, dishes: ['A', 'B', 'C'] }, { title: 'Fish', choose: 0, dishes: ['F'] }], included: ['Salad'], saveCard: true };

  beforeAll(async () => {
    app = await loadApp();
    fx = createFixtures(app);
    await fx.purge();
    food = (await import('@/services/foodMenu.service')).foodMenuService;
    asCouple = (await import('@/lib/customer/coupleEntry')).asCoupleWedding;
    inScope = (await import('@/lib/ownership/scope')).runInScope;
    couple = (await app.prisma.user.create({ data: { name: `DBTEST food ${fx.runId}`, phone, roles: { create: { role: 'CUSTOMER' } } } })).id;
    const c = await fx.consultation({ name: 'DBTEST food', weddingDate: day(90), guestCount: 200 });
    const q = await fx.acceptedQuote(c.id, { items: [fx.line('Veg buffet, 200 plates', 100000, 1, undefined, 'Catering')], advance: 5000 });
    const booking = await app.quotationService.createBooking(q.id, {}, null);
    await app.commercialFlow.recordPaymentForQuotation(q.id, { amount: 25000, method: 'UPI' }, null);
    weddingId = (await app.prisma.wedding.findFirstOrThrow({ where: { sourceBookingId: booking.id } })).id;
    await app.prisma.wedding.update({ where: { id: weddingId }, data: { customerId: couple } });
    advancePaymentId = (await app.prisma.payment.findFirstOrThrow({ where: { invoice: { quotationId: q.id } } })).id;
  });
  afterAll(async () => {
    if (app) {
      await app.prisma.foodMenuCard.deleteMany({ where: { name: form.name } });
      if (fx) await fx.purge();
      await app.prisma.user.deleteMany({ where: { phone } });
    }
  });

  test('before any menu: food is booked, so the client sees when it opens; then that it is being prepared', async () => {
    expect(await mine()).toMatchObject({ id: null, stage: 'NOT_YET', sections: [] });
    await moveTo(20);
    expect((await mine()).stage).toBe('PREPARING');
    expect((await food.due()).find((d) => d.weddingId === weddingId)).toMatchObject({ text: 'Add the food menu', urgent: true });
  });

  test('the whole way: add, choose, limits, send, ask, send, confirm, change request', async () => {
    const added = await food.save(weddingId, form, null);
    const id = added.menus[0].id;
    expect(added.cards.find((c) => c.name === form.name)?.sections.every((s) => s.choose === 0)).toBe(true); // the card keeps no numbers
    expect(await errorOf(food.save(weddingId, form, null))).toContain('already has a food menu');
    expect(added.cards[0]).toMatchObject({ id: 'standard', name: 'Standard menu' }); // offered to everyone
    let m = await mine();
    expect(m.stage).toBe('OPEN');
    expect(m.sections.map((s) => s.title)).toEqual(['Starters']); // a course at 0 is not shown
    expect(await errorOf(client(id, { action: 'send', version: m.version, picks: { Starters: ['A'] } }))).toContain('Starters (1)');
    await client(id, { action: 'save', version: m.version, picks: { Starters: ['A', 'B', 'C'], Fish: ['F'] } });
    expect(await errorOf(client(id, { action: 'save', version: m.version, picks: {} }))).toContain('just changed'); // an old screen
    m = await mine();
    expect(m.picks).toEqual({ Starters: ['A', 'B'], Fish: [] });
    await client(id, { action: 'send', version: m.version, picks: m.picks, request: 'Less oil' });
    expect(await errorOf(food.save(weddingId, { ...form, id, version: m.version + 1 }, null))).toContain('has sent');
    let t = (await food.forTeam(weddingId)).menus[0];
    expect(t).toMatchObject({ stage: 'SENT', request: 'Less oil' });
    expect(await errorOf(food.teamAction(weddingId, id, { action: 'confirm', version: t.version - 1 }, null))).toContain('just changed');
    await food.teamAction(weddingId, id, { action: 'ask', version: t.version, note: 'C is not available' }, null);
    m = await mine();
    expect(m).toMatchObject({ stage: 'OPEN', teamNote: 'C is not available' });
    await client(id, { action: 'send', version: m.version, picks: m.picks });
    t = (await food.forTeam(weddingId)).menus[0];
    await food.teamAction(weddingId, id, { action: 'confirm', version: t.version }, null);
    m = await mine();
    expect(m.stage).toBe('CONFIRMED');
    expect(await errorOf(client(id, { action: 'send', version: m.version, picks: m.picks }))).toContain('not open');
    await client(id, { action: 'ask-change', version: m.version, note: 'Swap A for C' });
    expect((await food.due()).find((d) => d.weddingId === weddingId)?.text).toBe('The client asks for a change');
    expect(await errorOf(food.remove(weddingId, id, null))).toContain('already sent');
    t = (await food.forTeam(weddingId)).menus[0];
    await food.teamAction(weddingId, id, { action: 'ask', version: t.version, note: 'Open again' }, null);
  });

  test('the 25%: a reversed payment locks it again and the dishes do not leave the server', async () => {
    await app.prisma.payment.update({ where: { id: advancePaymentId }, data: { status: 'REVERSED', reversedAt: new Date(), reversalReason: 'DBTEST' } });
    const m = await mine();
    expect(m).toMatchObject({ stage: 'NOT_CONFIRMED', sections: [], picks: {} });
    expect(await errorOf(client(m.id!, { action: 'save', version: m.version, picks: {} }))).toContain('once your booking is confirmed');
    const t = (await food.forTeam(weddingId)).menus[0];
    expect(await errorOf(food.teamAction(weddingId, t.id, { action: 'choose', version: t.version, picks: { Starters: ['A', 'B'] } }, null))).toContain('25% is not received');
  });

  test('another business, another couple and family cannot reach it', async () => {
    const venue = { kind: 'BUSINESS' as const, businessId: 'dbtest-other', role: 'OWNER' as const };
    expect(await errorOf(inScope(venue, () => food.forTeam(weddingId)))).toContain('not found');
    expect(await errorOf(asCouple(weddingId, 'someone-else', () => food.forClient(weddingId), 'view'))).toContain('not found');
    const { can } = await import('@/lib/customer/familyAccess');
    expect([can('OWNER', 'menu'), can('FULL', 'menu'), can('VIEW', 'menu')]).toEqual([true, false, false]);
  });
});
