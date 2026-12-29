/// <reference types="bun-types" />
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { dbDescribe, loadApp, type App } from './helpers/app';
import { createFixtures, type Fixtures } from './helpers/fixtures';

// PR B (2 Dec 2026) on a real database: the vendor quotation. Staff prepare it from the couple's quotation (the vendor's lines only,
// never the couple's price), offer our rate or ask theirs, and make a private link. The vendor accepts, gives their rate or declines
// per line; staff approve or counter. Agreed lines are final, and the availability answer follows the lines.
dbDescribe('Vendor quotations (real database)', () => {
  let app: App;
  let fx: Fixtures;
  let vq: typeof import('@/services/vendorQuotation.service').vendorQuotationService;
  let enquiries: typeof import('@/services/vendorEnquiry.service').vendorEnquiryService;
  let enquiryId: string;
  let token: string;
  let firstToken: string;
  const errorOf = async (p: Promise<unknown>) => (await p.then(() => null, (e: Error) => e)) as Error | null;
  const tokenOf = (url: string) => url.split('/vendor-quote/')[1];

  beforeAll(async () => {
    app = await loadApp();
    fx = createFixtures(app);
    await fx.purge();
    vq = (await import('@/services/vendorQuotation.service')).vendorQuotationService;
    enquiries = (await import('@/services/vendorEnquiry.service')).vendorEnquiryService;
    const [a, b] = await fx.vendors(2);
    const c = await fx.consultation({ name: 'DBTEST vendor quotation', weddingDate: '2027-02-11', guestCount: 200 });
    await fx.sentQuote(c.id, {
      items: [
        { ...fx.line('Main hall', 41537, 1, a.id, 'Venue'), functionLabel: 'Wedding' } as ReturnType<typeof fx.line>,
        fx.line('Rooms', 3000, 5, a.id, 'Accommodation'),
        fx.line('Food (B + L + D)', 1100, 60, a.id, 'Catering'),
        fx.line('Photography', 50000, 1, b.id, 'Photography'),
        fx.line('Welcome drinks', 4000, 1, undefined, 'Food'),
      ],
      advance: 10000,
    });
    await enquiries.syncForSource('CONSULTATION', c.id, null);
    enquiryId = (await app.prisma.vendorEnquiry.findFirstOrThrow({ where: { consultationId: c.id, vendorId: a.id } })).id;
  });
  afterAll(async () => {
    if (fx) await fx.purge();
  });

  test('prepared from the couple’s quotation: this vendor’s lines only, never the couple’s price', async () => {
    const empty = await vq.staffView(enquiryId);
    expect([empty.lines.length, empty.canPrepare, empty.quotationChanged]).toEqual([0, true, true]);
    const v = await vq.prepare(enquiryId, null);
    expect(v.lines.map((l) => [l.description, l.functionLabel, l.quantity, l.ourRate, l.couplePrice])).toEqual([
      ['Main hall', 'Wedding', 1, null, 41537],
      ['Rooms', null, 5, null, 3000],
      ['Food (B + L + D)', null, 60, null, 1100],
    ]);
    expect(v.quotationChanged).toBe(false);
    const row = await app.prisma.vendorQuoteLine.findFirstOrThrow({ where: { enquiryId } });
    expect(Object.keys(row)).not.toContain('unitPrice');
  });

  test('our rate per line (empty asks theirs), advance and note; a new link never stops the one sent earlier', async () => {
    const [hall, rooms, food] = (await vq.staffView(enquiryId)).lines;
    await vq.save(enquiryId, { rates: [{ lineId: hall.id, ourRate: '30,000' }, { lineId: rooms.id, ourRate: 2000 }, { lineId: food.id, ourRate: null }], advance: 9000, note: 'Please confirm by Friday' }, null);
    const first = await vq.send(enquiryId, 'https://example.test', null);
    expect(first.url).toMatch(/^https:\/\/example\.test\/vendor-quote\/[A-Za-z0-9_-]{43}$/);
    const again = await vq.send(enquiryId, 'https://example.test', null);
    token = tokenOf(again.url);
    firstToken = tokenOf(first.url);
    expect(token).not.toBe(firstToken);
    // both links open the same, current vendor quotation
    expect((await vq.vendorView(firstToken, 'bot')).lines.map((l) => [l.description, l.ourRate])).toEqual((await vq.vendorView(token, 'bot')).lines.map((l) => [l.description, l.ourRate]));
    expect(await app.prisma.vendorQuoteEarlierLink.count({ where: { vendorEnquiryId: enquiryId } })).toBe(1);
    const stored = await app.prisma.vendorEnquiry.findUniqueOrThrow({ where: { id: enquiryId } });
    expect(stored.quoteTokenHash).not.toContain(token); // only the hash is stored
    expect([stored.vendorAdvance, stored.quoteNote]).toEqual([9000, 'Please confirm by Friday']);
  });

  test('the vendor sees only their lines and amounts; a chat-app preview does not count as opening it', async () => {
    const preview = await vq.vendorView(token, 'WhatsApp/2.23');
    expect((await app.prisma.vendorEnquiry.findUniqueOrThrow({ where: { id: enquiryId } })).quoteViewedAt).toBeNull();
    expect(JSON.stringify(preview)).not.toContain('DBTEST'); // not the couple's name
    expect(JSON.stringify(preview)).not.toContain('41537'); // not the couple's price
    expect(preview.lines.map((l) => [l.description, l.ourRate])).toEqual([['Main hall', 30000], ['Rooms', 2000], ['Food (B + L + D)', null]]);
    await vq.vendorView(token, 'Mozilla/5.0');
    expect((await app.prisma.vendorEnquiry.findUniqueOrThrow({ where: { id: enquiryId } })).quoteViewedAt).not.toBeNull();
  });

  test('the vendor answers per line; the availability answer follows; a line is answered once', async () => {
    const [hall, rooms, food] = (await vq.staffView(enquiryId)).lines;
    const v = await vq.vendorAnswer(token, [
      { lineId: hall.id, action: 'ACCEPT' },
      { lineId: rooms.id, action: 'PROPOSE', rate: 2400, note: 'peak season' },
      { lineId: food.id, action: 'PROPOSE', rate: 800 },
    ]);
    expect(v.lines.map((l) => l.status)).toEqual(['AGREED', 'VENDOR_PROPOSED', 'VENDOR_PROPOSED']);
    expect(v.totals).toEqual({ agreed: 30000, onTable: 30000 + 2400 * 5 + 800 * 60, open: 2 });
    const e = await app.prisma.vendorEnquiry.findUniqueOrThrow({ where: { id: enquiryId } });
    expect([e.status, e.quotedAmount, e.responseChannel]).toEqual(['QUOTED', 30000 + 12000 + 48000, 'VENDOR_LINK']);
    expect((await errorOf(vq.vendorAnswer(token, [{ lineId: hall.id, action: 'DECLINE' }])))?.message).toContain('already answered');
    expect(await app.prisma.activityLog.count({ where: { summary: { contains: 'answered the quotation link' } } })).toBeGreaterThan(0);
  });

  test('staff approve one rate and counter another; the vendor accepts the counter; agreed is final', async () => {
    const [, rooms, food] = (await vq.staffView(enquiryId)).lines;
    await vq.decide(enquiryId, food.id, { approve: true }, null);
    let v = await vq.decide(enquiryId, rooms.id, { counter: 2200 }, null);
    expect(v.lines.map((l) => [l.status, l.ourRate, l.agreedRate])).toEqual([['AGREED', 30000, 30000], ['WAITING', 2200, null], ['AGREED', null, 800]]);
    // the overall amount follows our counter, not the vendor's earlier ask
    expect((await app.prisma.vendorEnquiry.findUniqueOrThrow({ where: { id: enquiryId } })).quotedAmount).toBe(30000 + 2200 * 5 + 48000);
    await vq.vendorAnswer(token, [{ lineId: rooms.id, action: 'ACCEPT' }]);
    v = await vq.staffView(enquiryId);
    expect(v.totals).toEqual({ agreed: 30000 + 11000 + 48000, onTable: 89000, open: 0 });
    expect(v.suggestedAdvance).toBe(22250);
    // agreed lines are final: the service refuses, and so does the database
    expect((await errorOf(vq.save(enquiryId, { rates: [{ lineId: rooms.id, ourRate: 1 }] }, null)))?.message).toContain('agreed');
    // the quotation did not change: updating keeps every agreed line
    expect((await vq.prepare(enquiryId, null)).lines.map((l) => [l.id, l.status])).toEqual(v.lines.map((l) => [l.id, 'AGREED']));
    expect(await errorOf(app.prisma.vendorQuoteLine.update({ where: { id: rooms.id }, data: { agreedRate: 1 } }))).not.toBeNull();
    expect(await errorOf(app.prisma.vendorQuoteLine.update({ where: { id: rooms.id }, data: { status: 'WAITING', agreedRate: null } }))).not.toBeNull();
  });

  test('the earlier link shows the current state: what was agreed on the newer one', async () => {
    const early = await vq.vendorView(firstToken, 'bot');
    expect(early.closed).toBe(false);
    expect(early.lines.every((l) => l.status === 'AGREED')).toBe(true);
    expect(early.totals).toEqual((await vq.vendorView(token, 'bot')).totals);
  });

  test('a vendor no longer on the customer: every link still opens, shows the request as closed, and takes no answer', async () => {
    await app.prisma.vendorEnquiry.update({ where: { id: enquiryId }, data: { status: 'WITHDRAWN' } });
    for (const t of [token, firstToken]) {
      const v = await vq.vendorView(t, 'bot');
      expect([v.closed, v.lines.length]).toEqual([true, 3]);
    }
    const [hall] = (await vq.vendorView(token, 'bot')).lines;
    expect((await errorOf(vq.vendorAnswer(token, [{ lineId: hall.id, action: 'DECLINE' }])))?.message).toContain('no longer needed');
    expect((await errorOf(vq.send(enquiryId, 'https://example.test', null)))?.message).toContain('no longer linked');
    expect((await errorOf(vq.vendorView('x'.repeat(43), 'bot')))?.name).toBe('NotFoundError'); // a link that was never sent
  });

  test('the database keeps every sent link: no replacing or clearing it unkept, no changing or removing a kept one', async () => {
    const before = await app.prisma.vendorEnquiry.findUniqueOrThrow({ where: { id: enquiryId }, select: { quoteTokenHash: true } });
    const kept = await app.prisma.vendorQuoteEarlierLink.findFirstOrThrow({ where: { vendorEnquiryId: enquiryId } });
    const refused = async (p: PromiseLike<unknown>) => (await Promise.resolve(p).then(() => 'no error', (e: Error) => e.message)) as string;
    expect(await refused(app.prisma.vendorEnquiry.update({ where: { id: enquiryId }, data: { quoteTokenHash: 'replaced-without-keeping' } }))).toContain('must keep working');
    expect(await refused(app.prisma.vendorEnquiry.update({ where: { id: enquiryId }, data: { quoteTokenHash: null } }))).toContain('must keep working');
    expect(await refused(app.prisma.vendorQuoteEarlierLink.update({ where: { id: kept.id }, data: { tokenHash: 'changed' } }))).toContain('never changed');
    expect(await refused(app.prisma.vendorQuoteEarlierLink.delete({ where: { id: kept.id } }))).toContain('never removed');
    expect(await refused(app.prisma.vendorEnquiry.delete({ where: { id: enquiryId } }))).toContain('it is kept');
    expect(await app.prisma.vendorEnquiry.findUniqueOrThrow({ where: { id: enquiryId }, select: { quoteTokenHash: true } })).toEqual(before);
    expect(await app.prisma.vendorQuoteEarlierLink.count({ where: { vendorEnquiryId: enquiryId } })).toBe(1);
  });
});
