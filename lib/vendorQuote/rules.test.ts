/// <reference types="bun-types" />
import { describe, expect, test } from 'bun:test';
import {
  enquiryAnswer,
  linesFromQuotation,
  linesFromServices,
  servicePricing,
  parseVendorAnswers,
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

describe('lines from the couple’s quotation', () => {
  const d = new Date('2027-02-10T00:00:00Z');
  const items = [
    { id: 'i2', vendorId: 'v1', description: 'Rooms', category: 'Accommodation', functionLabel: null, eventDate: d, quantity: 5, sortOrder: 2 },
    { id: 'i1', vendorId: 'v1', description: 'Main hall', category: 'Venue', functionLabel: 'Wedding', eventDate: d, quantity: 1, sortOrder: 1 },
    { id: 'i3', vendorId: 'v2', description: 'Photos', category: null, functionLabel: null, eventDate: null, quantity: 1, sortOrder: 3 },
  ];
  test('only this vendor’s lines, in order, without the couple’s price; a rate typed before for the same line is kept', () => {
    const out = linesFromQuotation('v1', items, [{ description: 'rooms ', functionLabel: null, eventDate: d, quantity: 5, ourRate: 2000 }]);
    expect(out.map((l) => [l.quotationItemId, l.position, l.ourRate])).toEqual([['i1', 0, null], ['i2', 1, 2000]]);
    expect(Object.keys(out[0])).not.toContain('unitPrice');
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
