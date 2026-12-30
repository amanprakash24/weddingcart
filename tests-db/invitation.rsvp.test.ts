/// <reference types="bun-types" />
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { PLATFORM_SCOPE, runInScope } from '@/lib/ownership/scope';
import { dbDescribe, loadApp, type App } from './helpers/app';

// Replies from an event's digital invitation (30 Dec 2026) go straight into its guest list, one guest per mobile number.
dbDescribe('invitation RSVP (real database)', () => {
  let app: App;
  let rsvp: typeof import('@/services/invitationRsvp.service').invitationRsvpService;
  const run = Date.now().toString(36);
  const slug = `dbtest-${run}`;
  const ids: string[] = [];
  const inP = <T>(fn: () => Promise<T>) => runInScope(PLATFORM_SCOPE, fn);
  const event = async (n: number) => {
    const day = new Date('2027-02-14T12:00:00Z');
    const w = await inP(async () => await app.prisma.wedding.create({
      data: { weddingNumber: `DBTEST-INV-${run}-${n}`, source: 'CRM', primaryDate: day, city: 'Patna', events: { create: [{ type: 'ENGAGEMENT', date: day, city: 'Patna' }, { type: 'RECEPTION', date: day, city: 'Patna' }] } },
      include: { events: { orderBy: { type: 'asc' } } },
    }));
    ids.push(w.id);
    return w;
  };
  const guestsOf = (weddingId: string) => inP(async () => await app.prisma.guest.findMany({ where: { weddingId }, include: { functionResponses: true }, orderBy: { createdAt: 'asc' } }));
  const send = (over: Record<string, unknown> = {}) => inP(() => rsvp.reply(slug, { name: 'TEST Asha', phone: '9000000101', coming: true, adults: 3, children: 1, ...over }));
  const refused = (p: Promise<unknown>) => p.then(() => 'accepted', (e: Error) => e.message);

  beforeAll(async () => {
    app = await loadApp();
    rsvp = (await import('@/services/invitationRsvp.service')).invitationRsvpService;
  });
  afterAll(async () => {
    if (app) await inP(async () => { await app.prisma.wedding.deleteMany({ where: { id: { in: ids } } }); });
  });

  test('off until connected, then replies become guests; answering again changes the answer', async () => {
    const w = await event(1);
    expect(await inP(() => rsvp.state(slug))).toBe('OFF');
    expect(await refused(send())).not.toBe('accepted');
    expect(await inP(() => rsvp.turnOn(w.id, `https://www.shaadishopping.com/invitations/${slug}`))).toEqual({ slug, open: true });
    expect(await inP(() => rsvp.state(slug))).toBe('OPEN');

    await Promise.all([send(), send()]); // two taps at the same moment
    let list = await guestsOf(w.id);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ name: 'TEST Asha', phone: '9000000101', rsvpStatus: 'ATTENDING', accompanyingGuests: 2, childrenCount: 1 });
    expect(list[0].invitedAt).not.toBeNull();
    expect(list[0].functionResponses.map((r) => r.status)).toEqual(['ATTENDING', 'ATTENDING']);

    await send({ phone: '+91 90000 00101', coming: false });
    list = await guestsOf(w.id);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ rsvpStatus: 'NOT_ATTENDING', accompanyingGuests: 0, childrenCount: 0 });
    expect(list[0].functionResponses.map((r) => r.status)).toEqual(['NOT_ATTENDING', 'NOT_ATTENDING']);
  });

  test('a guest the couple already listed keeps their details and their invited functions', async () => {
    const [weddingId] = ids;
    const [first] = (await inP(async () => await app.prisma.weddingEvent.findMany({ where: { weddingId } })));
    await inP(async () => { await app.prisma.guest.create({ data: { weddingId, rsvpToken: `t-${run}`, name: 'TEST Mama ji', phone: '+91 9000000102', side: 'BRIDE', functionResponses: { create: { weddingEventId: first.id, status: 'PENDING' } } } }); });
    await send({ name: 'Someone', phone: '9000000102', adults: 1, children: 0 });
    const g = (await guestsOf(weddingId)).filter((x) => x.phone?.endsWith('9000000102'));
    expect(g).toHaveLength(1);
    expect(g[0]).toMatchObject({ name: 'TEST Mama ji', side: 'BRIDE', rsvpStatus: 'ATTENDING', accompanyingGuests: 0 });
    expect(g[0].functionResponses).toHaveLength(1);
    expect(g[0].functionResponses[0]).toMatchObject({ weddingEventId: first.id, status: 'ATTENDING' });
  });

  test('one invitation belongs to one event; stopped or cancelled takes no replies', async () => {
    const other = await event(2);
    expect(await refused(inP(() => rsvp.turnOn(other.id, slug)))).toContain('another event');
    await inP(() => rsvp.turnOff(ids[0]));
    expect(await inP(() => rsvp.state(slug))).toBe('CLOSED');
    expect(await refused(send())).toContain('closed');
    await inP(() => rsvp.turnOn(ids[0], slug));
    await inP(async () => { await app.prisma.wedding.update({ where: { id: ids[0] }, data: { status: 'CANCELLED' } }); });
    expect(await inP(() => rsvp.state(slug))).toBe('CLOSED');
    expect(await refused(inP(() => rsvp.turnOn(ids[0], slug)))).toContain('cancelled');
  });
});
