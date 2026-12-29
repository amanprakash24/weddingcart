/// <reference types="bun-types" />
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { dbDescribe, inDays, loadApp, type App } from './helpers/app';
import { createFixtures, type Fixtures } from './helpers/fixtures';

// 29 Dec 2026 (founder): the vendor quotation always follows the customer's latest quotation. The case that failed: the vendor said
// "Available", then the guests went down and one food line became two — the vendor quotation stayed on the old count and lines.
dbDescribe('The vendor quotation follows the customer’s latest quotation (real database)', () => {
  let app: App;
  let fx: Fixtures;
  let vq: typeof import('@/services/vendorQuotation.service').vendorQuotationService;
  let enquiries: typeof import('@/services/vendorEnquiry.service').vendorEnquiryService;
  let after: typeof import('@/lib/vendorEnquiry/hook').afterVendorLinkChange;
  let consultationId: string;
  let vendorId: string;
  let enquiryId: string;
  let quotationId: string;
  let token: string;
  const errorOf = async (p: Promise<unknown>) => (await p.then(() => null, (e: Error) => e)) as Error | null;
  const shape = (v: { lines: { description: string; quantity: number; status: string; ourRate: number | null }[] }) => v.lines.map((l) => [l.description, l.quantity, l.status, l.ourRate]);
  const food = (description: string, price: number, quantity: number, functionLabel: string) => ({ ...fx.line(description, price, quantity, vendorId, 'Food'), functionLabel });
  // Revise and rewrite the lines, as staff do; the routes call the hook after each step.
  async function reviseTo(items: ReturnType<typeof food>[]) {
    const draft = await app.quotationService.revise(quotationId, null);
    await after('CONSULTATION', consultationId, null);
    await app.quotationService.update(draft.id, { items, advanceAmount: 0, validUntil: inDays(10) });
    await after('CONSULTATION', consultationId, null);
    quotationId = draft.id;
  }
  async function sendIt() {
    await app.quotationService.send(quotationId, null);
    await after('CONSULTATION', consultationId, null);
  }

  beforeAll(async () => {
    app = await loadApp();
    fx = createFixtures(app);
    await fx.purge();
    vq = (await import('@/services/vendorQuotation.service')).vendorQuotationService;
    enquiries = (await import('@/services/vendorEnquiry.service')).vendorEnquiryService;
    after = (await import('@/lib/vendorEnquiry/hook')).afterVendorLinkChange;
    vendorId = (await fx.vendors(1))[0].id;
    const c = await fx.consultation({ weddingDate: '2027-05-20', guestCount: 300 });
    consultationId = c.id;
    quotationId = (await fx.sentQuote(c.id, { items: [food('Venue', 175000, 1, 'Wedding'), food('Catering', 1000, 300, 'Wedding'), food('Breakfast & lunch', 350, 150, 'Haldi')], advance: 0 })).id;
    await after('CONSULTATION', c.id, null);
    enquiryId = (await app.prisma.vendorEnquiry.findFirstOrThrow({ where: { consultationId: c.id, vendorId } })).id;
    await vq.prepare(enquiryId, null);
    const [venue, catering] = (await vq.staffView(enquiryId)).lines;
    await vq.save(enquiryId, { rates: [{ lineId: venue.id, ourRate: 150000 }, { lineId: catering.id, ourRate: 699 }] }, null);
    token = (await vq.send(enquiryId, 'https://example.test', null)).url.split('/vendor-quote/')[1];
    await enquiries.answerAsStaff(enquiryId, { status: 'AVAILABLE', note: 'by phone' }, 'PHONE', null);
  });
  afterAll(async () => {
    if (fx) await fx.purge();
  });

  test('while the revision is a draft: staff see every difference; the vendor cannot agree to the old count, and nothing outdated is sent', async () => {
    await reviseTo([food('Venue', 175000, 1, 'Wedding'), food('Catering', 1000, 250, 'Wedding'), food('Breakfast', 200, 100, 'Haldi'), food('Lunch', 400, 100, 'Haldi')]);
    const v = await vq.staffView(enquiryId);
    expect([v.quotationChanged, v.quotationIsDraft, v.canPrepare]).toEqual([true, true, true]);
    expect(v.differences.map((d) => `${d.description}: ${d.text}`)).toEqual(['Catering: 300 → 250', 'Breakfast: new, × 100', 'Lunch: new, × 100', 'Breakfast & lunch: no longer on the quotation']);
    const catering = v.lines.find((l) => l.description === 'Catering')!;
    expect((await errorOf(vq.vendorAnswer(token, [{ lineId: catering.id, action: 'ACCEPT' }])))?.message).toContain('being updated');
    expect((await errorOf(vq.send(enquiryId, 'https://example.test', null)))?.message).toContain('quotation changed');
  });

  test('a line that did not change can still be agreed meanwhile', async () => {
    const venue = (await vq.staffView(enquiryId)).lines.find((l) => l.description === 'Venue')!;
    await vq.vendorAnswer(token, [{ lineId: venue.id, action: 'ACCEPT' }]);
  });

  test('sending the revision updates the vendor quotation by itself, on the link the vendor already has', async () => {
    await sendIt();
    const v = await vq.staffView(enquiryId);
    expect(shape(v)).toEqual([['Venue', 1, 'AGREED', 150000], ['Catering', 250, 'WAITING', 699], ['Breakfast', 100, 'WAITING', null], ['Lunch', 100, 'WAITING', null]]);
    expect(v.lines.map((l) => l.couplePrice)).toEqual([175000, 1000, 200, 400]);
    expect([v.quotationChanged, v.differences]).toEqual([false, []]);
    expect(shape(await vq.vendorView(token, 'bot'))).toEqual(shape(v));
    await vq.send(enquiryId, 'https://example.test', null);
  });

  test('each line is priced separately; an agreed line whose count changes is asked again from the agreed rate', async () => {
    const lines = (await vq.staffView(enquiryId)).lines;
    const id = (d: string) => lines.find((l) => l.description === d)!.id;
    await vq.vendorAnswer(token, [{ lineId: id('Catering'), action: 'ACCEPT' }, { lineId: id('Breakfast'), action: 'PROPOSE', rate: 150 }, { lineId: id('Lunch'), action: 'PROPOSE', rate: 300 }]);
    await reviseTo([food('Venue', 180000, 1, 'Wedding'), food('Catering', 1000, 220, 'Wedding'), food('Breakfast', 200, 100, 'Haldi'), food('Lunch', 400, 100, 'Haldi')]);
    await sendIt();
    const v = await vq.staffView(enquiryId);
    expect(shape(v)).toEqual([['Venue', 1, 'AGREED', 150000], ['Catering', 220, 'WAITING', 699], ['Breakfast', 100, 'VENDOR_PROPOSED', null], ['Lunch', 100, 'VENDOR_PROPOSED', null]]);
    expect(v.lines[0].couplePrice).toBe(180000); // the customer's price now, not the one it was prepared from
    const e = await app.prisma.vendorEnquiry.findUniqueOrThrow({ where: { id: enquiryId } });
    expect([e.quotationId, e.status, e.quotedAmount]).toEqual([quotationId, 'QUOTED', 150000 + 699 * 220 + 15000 + 30000]);
  });

  test('one already stuck on an old quotation (before this fix) shows the differences and is updated with one press', async () => {
    const old = await app.prisma.quotation.findFirstOrThrow({ where: { consultationId, revision: 1 } });
    await app.prisma.vendorEnquiry.update({ where: { id: enquiryId }, data: { quotationId: old.id, status: 'AVAILABLE' } });
    await app.prisma.vendorQuoteLine.updateMany({ where: { enquiryId, description: 'Catering' }, data: { quantity: 300 } });
    expect((await vq.staffView(enquiryId)).differences.map((d) => d.text)).toEqual(['300 → 220']);
    const v = await vq.prepare(enquiryId, null);
    expect(v.lines.find((l) => l.description === 'Catering')!.quantity).toBe(220);
    const e = await app.prisma.vendorEnquiry.findUniqueOrThrow({ where: { id: enquiryId } });
    expect([e.quotationId, e.status]).toEqual([quotationId, 'AVAILABLE']); // the phone answer stands
  });
});
