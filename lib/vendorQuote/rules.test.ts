/// <reference types="bun-types" />
import { describe, expect, test } from 'bun:test';
import {
  enquiryAnswer,
  linesFromServices,
  servicePricing,
  parseVendorAnswers,
  planLines,
  rateOf,
  staffApprove,
  staffCounter,
  staffSetRate,
  suggestedAdvance,
  toVendorQuoteView,
  totals,
  vendorAnswer,
  type QuoteLine,
} from './rules';

const ID = '11111111-1111-4111-8111-111111111111';
const line = (over: Partial<QuoteLine> = {}): QuoteLine => ({ id: ID, status: 'WAITING', quantity: 2, ourRate: 1000, vendorRate: null, agreedRate: null, ...over });
const fails = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return (e as Error).message;
  }
  return null;
};

describe('the vendor answers a line', () => {
  test('accepting our rate agrees it; accepting needs a rate of ours', () => {
    expect(vendorAnswer(line(), { lineId: ID, action: 'ACCEPT' })).toMatchObject({ status: 'AGREED', agreedRate: 1000, agreed: 'vendor' });
    expect(fails(() => vendorAnswer(line({ ourRate: null }), { lineId: ID, action: 'ACCEPT' }))).toContain('Give your rate');
  });
  test('their own rate goes to staff; the same rate as ours is simply agreed', () => {
    expect(vendorAnswer(line(), { lineId: ID, action: 'PROPOSE', rate: 1200, note: 'peak season' })).toEqual({ status: 'VENDOR_PROPOSED', vendorRate: 1200, answered: true, vendorNote: 'peak season' });
    expect(vendorAnswer(line(), { lineId: ID, action: 'PROPOSE', rate: 1000, note: null })).toMatchObject({ status: 'AGREED', agreedRate: 1000 });
    expect(vendorAnswer(line({ ourRate: null }), { lineId: ID, action: 'PROPOSE', rate: 900, note: null })).toMatchObject({ status: 'VENDOR_PROPOSED', vendorRate: 900 });
  });
  test('decline; and only a waiting line can be answered', () => {
    expect(vendorAnswer(line(), { lineId: ID, action: 'DECLINE', note: 'booked' })).toMatchObject({ status: 'DECLINED', vendorNote: 'booked' });
    for (const status of ['VENDOR_PROPOSED', 'AGREED', 'DECLINED'] as const) {
      expect(fails(() => vendorAnswer(line({ status, vendorRate: 5, agreedRate: 5 }), { lineId: ID, action: 'ACCEPT' }))).toContain('already answered');
    }
  });
  test('answers are checked: known shape, whole rupees, each line once', () => {
    expect(parseVendorAnswers([{ lineId: ID, action: 'PROPOSE', rate: '1,500', note: ' ok ' }])).toEqual([{ lineId: ID, action: 'PROPOSE', rate: 1500, note: 'ok' }]);
    expect(fails(() => parseVendorAnswers([]))).toContain('at least one');
    expect(fails(() => parseVendorAnswers([{ lineId: 'x', action: 'ACCEPT' }]))).toContain('Unknown line');
    expect(fails(() => parseVendorAnswers([{ lineId: ID, action: 'PROPOSE', rate: 10.5 }]))).toContain('whole number');
    expect(fails(() => parseVendorAnswers([{ lineId: ID, action: 'ACCEPT' }, { lineId: ID, action: 'DECLINE' }]))).toContain('once');
    expect(fails(() => parseVendorAnswers([{ lineId: ID, action: 'MAYBE' }]))).toContain('Choose');
    expect(fails(() => rateOf(0))).toContain('above zero');
  });
});

describe('staff', () => {
  test('set or clear our rate while waiting; a new rate after the vendor’s is a counter; agreed is final', () => {
    expect(staffSetRate(line(), 1100)).toEqual({ ourRate: 1100 });
    expect(staffSetRate(line(), null)).toEqual({ ourRate: null }); // ask for their rate
    expect(staffSetRate(line(), 1000)).toBeNull();
    expect(staffSetRate(line({ status: 'VENDOR_PROPOSED', vendorRate: 1300 }), 1150)).toEqual({ status: 'WAITING', ourRate: 1150 });
    expect(fails(() => staffSetRate(line({ status: 'AGREED', agreedRate: 1000 }), 900))).toContain('agreed');
    expect(fails(() => staffSetRate(line({ status: 'DECLINED' }), 900))).toContain('declined');
  });
  test('approve the vendor’s rate, or counter it (countering with their own rate approves it)', () => {
    const proposed = line({ status: 'VENDOR_PROPOSED', vendorRate: 1300 });
    expect(staffApprove(proposed)).toEqual({ status: 'AGREED', agreedRate: 1300, agreed: 'staff' });
    expect(staffCounter(proposed, 1200)).toEqual({ status: 'WAITING', ourRate: 1200 });
    expect(staffCounter(proposed, 1300)).toMatchObject({ status: 'AGREED', agreedRate: 1300 });
    expect(fails(() => staffApprove(line()))).toContain('no vendor rate');
  });
});

describe('totals and the overall answer', () => {
  const lines = [
    line({ status: 'AGREED', agreedRate: 1000 }), // 2 000
    line({ status: 'VENDOR_PROPOSED', vendorRate: 500, quantity: 4 }), // 2 000 on the table
    line({ status: 'DECLINED', quantity: 9 }),
    line({ ourRate: null }), // nothing on the table yet
  ];
  test('agreed, on the table, still open — declined lines do not count', () => {
    expect(totals(lines)).toEqual({ agreed: 2000, onTable: 4000, open: 2 });
    expect(suggestedAdvance(2001)).toBe(500);
  });
  test('the enquiry reads quoted, not available, or still waiting', () => {
    expect(enquiryAnswer(lines)).toEqual({ status: 'QUOTED', quotedAmount: 4000 });
    expect(enquiryAnswer([line({ status: 'DECLINED' })])).toEqual({ status: 'NOT_AVAILABLE', quotedAmount: null });
    expect(enquiryAnswer([line()])).toEqual({ status: null, quotedAmount: null });
  });
});

describe('planLines — the vendor quotation follows the couple’s current quotation', () => {
  const d = new Date('2027-05-20T00:00:00Z');
  const item = (id: string, description: string, quantity: number, sortOrder: number, over = {}) => ({ id, vendorId: 'v1', description, category: 'Food', functionLabel: 'Wedding', eventDate: d, quantity, sortOrder, ...over });
  const prev = (id: string, description: string, quantity: number, over = {}) => ({ ...line({ id, quantity, ourRate: null }), description, functionLabel: 'Wedding', eventDate: d, ...over });

  test('fewer guests, one line split into two: changed, added and removed; unchanged lines keep everything', () => {
    const p = planLines('v1', [item('i1', 'Venue', 1, 0), item('i2', 'Catering', 250, 1), item('i3', 'Breakfast', 100, 2), item('i4', 'Lunch', 100, 3), item('x', 'Photos', 1, 4, { vendorId: 'v2' })], [
      prev('a', 'Venue', 1, { status: 'AGREED', agreedRate: 150000 }), prev('b', 'Catering', 300, { ourRate: 699 }), prev('c', 'Breakfast & lunch', 150, { ourRate: 600 }),
    ]);
    expect(p.keep.map((k) => [k.id, k.quotationItemId, k.position])).toEqual([['a', 'i1', 0]]);
    expect(p.create.map((l) => [l.description, l.quantity, l.ourRate])).toEqual([['Catering', 250, 699], ['Breakfast', 100, null], ['Lunch', 100, null]]);
    expect(p.remove).toEqual(['b', 'c']);
    expect(p.differences.map((x) => [x.kind, x.text])).toEqual([['changed', '300 → 250'], ['added', 'new, × 100'], ['added', 'new, × 100'], ['removed', 'no longer on the quotation']]);
    expect(Object.keys(p.create[0])).not.toContain('unitPrice');
  });
  test('an agreed rate is the starting rate when the count or the day changes', () => {
    const later = new Date('2027-05-22T00:00:00Z');
    const p = planLines('v1', [item('i1', 'Catering', 250, 0, { eventDate: later })], [prev('a', 'Catering', 300, { status: 'AGREED', ourRate: 650, vendorRate: 699, agreedRate: 699 })]);
    expect(p.create.map((l) => [l.ourRate, l.vendorRate])).toEqual([[699, 699]]);
    expect(p.differences[0].text).toBe('300 → 250, 20 May 2027 → 22 May 2027');
  });
  test('two lines with the same words: the unchanged one is matched first', () => {
    const p = planLines('v1', [item('i1', 'Rooms', 8, 0), item('i2', 'Rooms', 5, 1)], [prev('a', 'Rooms', 5), prev('b', 'Rooms', 3)]);
    expect([p.keep.map((k) => k.id), p.remove]).toEqual([['a'], ['b']]);
  });
  test('nothing changed: no differences', () => {
    expect(planLines('v1', [item('i9', ' venue ', 1, 0)], [prev('a', 'Venue', 1)])).toMatchObject({ keep: [{ id: 'a', quotationItemId: 'i9' }], create: [], remove: [], differences: [] });
  });
});

test('the vendor’s view is an allow-list: no couple, no couple price, no internal ids beyond the line', () => {
  const v = toVendorQuoteView({
    vendorName: 'V',
    eventDate: '10 Feb 2027',
    city: 'Patna',
    guestCount: 200,
    eventType: 'Wedding',
    quoteNote: null,
    vendorAdvance: 500,
    quoteSentAt: null,
    lines: [{ ...line({ status: 'AGREED', agreedRate: 1000 }), functionLabel: 'Wedding', eventDate: new Date('2027-02-10T00:00:00Z'), category: 'Venue', description: 'Hall', vendorNote: null, position: 0 }],
  });
  expect(Object.keys(v).sort()).toEqual(['advance', 'closed', 'facts', 'lines', 'note', 'sentAt', 'totals', 'vendorName']);
  expect(Object.keys(v.lines[0]).sort()).toEqual(['agreedRate', 'category', 'description', 'eventDate', 'functionLabel', 'id', 'note', 'ourRate', 'quantity', 'status', 'statusLabel', 'yourRate']);
  expect(v.totals.agreed).toBe(2000);
});

test('after a counter, the counter is what is on the table — not the vendor’s earlier ask', () => {
  const countered = line({ status: 'WAITING', ourRate: 2400, vendorRate: 2500, quantity: 6 });
  expect(totals([countered]).onTable).toBe(14400);
  expect(totals([line({ status: 'WAITING', ourRate: null, vendorRate: null })]).onTable).toBe(0);
});

describe('on a wedding', () => {
  test('lines from the vendor’s services keep a rate typed before for the same service', () => {
    const s = { quotationItemId: null, functionLabel: null, eventDate: null, category: 'Hall', description: 'Main hall', quantity: 1 };
    expect(linesFromServices([{ ...s, id: 'b1' }, { ...s, id: 'b2' }], [{ vendorBookingId: 'b2', ourRate: 900 }]).map((l) => [l.vendorBookingId, l.position, l.ourRate])).toEqual([['b1', 0, null], ['b2', 1, 900]]);
  });
  test('an agreed rate becomes the service’s fixed vendor price — only when it is safe', () => {
    const open = { status: 'PENDING_VENDOR_CONFIRMATION', clientPrice: 50000, workOrderIssued: false, vendorPrice: null, pricingModel: null };
    const agreed = [line({ status: 'AGREED', agreedRate: 20000 }), line({ status: 'DECLINED' })]; // 2 × 20 000
    expect(servicePricing(agreed, open)).toEqual({ kind: 'apply', vendorPrice: 40000 });
    expect(servicePricing([line({ status: 'AGREED', agreedRate: 1 }), line()], open)).toEqual({ kind: 'wait' }); // a line still open
    expect(servicePricing(agreed, { ...open, workOrderIssued: true })).toMatchObject({ kind: 'skip', reason: expect.stringContaining('Adjust the amount') });
    expect(servicePricing(agreed, { ...open, clientPrice: 39999 })).toMatchObject({ kind: 'skip', reason: expect.stringContaining('above what the couple pays') });
    expect(servicePricing(agreed, { ...open, status: 'CANCELLED' })).toMatchObject({ kind: 'skip' });
    expect(servicePricing(agreed, { ...open, pricingModel: 'FIXED', vendorPrice: 40000 })).toEqual({ kind: 'wait' });
  });
});
