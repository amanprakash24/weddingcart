/// <reference types="bun-types" />
import { describe, expect, test } from 'bun:test';
import { checkAsk, checkNotBilledTwice, checkRecord, outcomeOf, priceLines, requiredParties, staffRole } from './rules';

const lines = ['Banquet hall', 'Veg buffet'];

describe('requiredParties — only the parties a change affects (D5)', () => {
  test('client always; Shaadi Shopping on its own weddings; the venue only when the change touches it', () => {
    expect(requiredParties({ managedByShaadiShopping: true, affectsVenue: false })).toEqual({ needsShaadiShopping: true, needsVenue: false, needsClient: true });
    expect(requiredParties({ managedByShaadiShopping: true, affectsVenue: true })).toEqual({ needsShaadiShopping: true, needsVenue: true, needsClient: true });
    expect(requiredParties({ managedByShaadiShopping: false, affectsVenue: false })).toEqual({ needsShaadiShopping: false, needsVenue: false, needsClient: true });
  });
});

describe('checkAsk', () => {
  test('more guests / upgrade must name a service of the agreement', () => {
    expect(checkAsk({ type: 'MORE_GUESTS', title: 'More plates' }, lines, { byClient: false })).toMatchObject({ ok: false });
    expect(checkAsk({ type: 'MORE_GUESTS', title: 'More plates', agreementLine: 'veg  BUFFET' }, lines, { byClient: false })).toMatchObject({ ok: true, value: { agreementLine: 'Veg buffet' } });
  });
  test('a couple cannot choose the kind: theirs comes in as "other" for staff to set', () => {
    expect(checkAsk({ type: 'UPGRADE', title: 'Bigger stage' }, lines, { byClient: true })).toMatchObject({ ok: true, value: { type: 'OTHER', agreementLine: null } });
  });
  test('a name is needed', () => {
    expect(checkAsk({ type: 'OTHER', title: ' a ' }, lines, { byClient: false })).toMatchObject({ ok: false });
  });
});

describe('priceLines — GST % typed per line, blank = none', () => {
  test('totals are worked out by the server', () => {
    const p = priceLines([{ description: 'DJ', quantity: 1, rate: 10000, gstPercent: 18 }, { description: 'Lights', quantity: 2, rate: 2500, gstPercent: '' }]);
    expect(p).toEqual({ ok: true, value: { lines: [{ description: 'DJ', quantity: 1, rate: 10000, gstPercent: 18, amount: 10000, gstAmount: 1800 }, { description: 'Lights', quantity: 2, rate: 2500, gstPercent: 0, amount: 5000, gstAmount: 0 }], subtotal: 15000, gstAmount: 1800, total: 16800 } });
  });
  test('refuses no lines, a zero or fractional rate, and GST above 28%', () => {
    expect(priceLines([]).ok).toBe(false);
    expect(priceLines([{ description: 'DJ', rate: 0 }]).ok).toBe(false);
    expect(priceLines([{ description: 'DJ', rate: 99.5 }]).ok).toBe(false);
    expect(priceLines([{ description: 'DJ', rate: 100, gstPercent: 40 }]).ok).toBe(false);
  });
});

describe('checkNotBilledTwice', () => {
  test('an extra may not repeat an agreed service', () => {
    expect(checkNotBilledTwice({ type: 'EXTRA_SERVICE', lines: [{ description: 'banquet hall' }], agreementLines: lines, otherRequests: [] })).toContain('already in the accepted agreement');
    expect(checkNotBilledTwice({ type: 'MORE_GUESTS', lines: [{ description: 'Veg buffet' }], agreementLines: lines, otherRequests: [] })).toBeNull();
  });
  test('a line already on an open or invoiced request is refused; a closed one is not counted', () => {
    const other = (status: string) => [{ number: 'CHG-1', status, lines: [{ description: 'Photo booth' }] }];
    expect(checkNotBilledTwice({ type: 'EXTRA_SERVICE', lines: [{ description: 'photo booth' }], agreementLines: lines, otherRequests: other('INVOICED') })).toContain('billed twice');
    expect(checkNotBilledTwice({ type: 'EXTRA_SERVICE', lines: [{ description: 'photo booth' }], agreementLines: lines, otherRequests: other('AWAITING_APPROVALS') })).toContain('billed twice');
    expect(checkNotBilledTwice({ type: 'EXTRA_SERVICE', lines: [{ description: 'photo booth' }], agreementLines: lines, otherRequests: other('REJECTED') })).toBeNull();
  });
});

describe('outcomeOf / checkRecord — the client approves last; nobody else is asked', () => {
  const all = { needsShaadiShopping: true, needsVenue: true, needsClient: true };
  test('waiting order: Shaadi Shopping and the venue, then the client; any rejection closes it', () => {
    expect(outcomeOf(all, [])).toEqual({ kind: 'WAITING', next: ['SHAADI_SHOPPING', 'VENUE'] });
    expect(outcomeOf(all, [{ party: 'SHAADI_SHOPPING', decision: 'APPROVED' }, { party: 'VENUE', decision: 'APPROVED' }])).toEqual({ kind: 'WAITING', next: ['CLIENT'] });
    expect(outcomeOf(all, [{ party: 'SHAADI_SHOPPING', decision: 'APPROVED' }, { party: 'VENUE', decision: 'APPROVED' }, { party: 'CLIENT', decision: 'APPROVED' }])).toEqual({ kind: 'READY' });
    expect(outcomeOf(all, [{ party: 'VENUE', decision: 'REJECTED' }])).toEqual({ kind: 'REJECTED', party: 'VENUE' });
  });
  const raw = (o: Record<string, unknown>) => ({ party: 'CLIENT', decision: 'APPROVED', channel: 'PHONE', givenBy: 'Bride', note: null, ...o });
  test('a party the change does not need is refused, and so is a second decision', () => {
    expect(checkRecord(raw({ party: 'VENUE' }), { required: { ...all, needsVenue: false }, decisions: [] })).toMatchObject({ ok: false });
    expect(checkRecord(raw({ party: 'SHAADI_SHOPPING' }), { required: all, decisions: [{ party: 'SHAADI_SHOPPING', decision: 'APPROVED' }] })).toMatchObject({ ok: false });
  });
  test('the client cannot approve before the others; may reject any time, with a reason', () => {
    expect(checkRecord(raw({}), { required: all, decisions: [] })).toMatchObject({ ok: false });
    expect(checkRecord(raw({ decision: 'REJECTED' }), { required: all, decisions: [] })).toMatchObject({ ok: false });
    expect(checkRecord(raw({ decision: 'REJECTED', note: 'Too costly' }), { required: all, decisions: [] })).toMatchObject({ ok: true });
  });
  test("Shaadi Shopping's own decision is in the app; the venue's and the client's say how and who", () => {
    expect(checkRecord(raw({ party: 'SHAADI_SHOPPING', channel: 'PHONE' }), { required: all, decisions: [] })).toMatchObject({ ok: true, value: { channel: 'IN_APP', givenBy: null } });
    expect(checkRecord(raw({ party: 'VENUE', channel: null }), { required: all, decisions: [] })).toMatchObject({ ok: false });
    expect(checkRecord(raw({ party: 'VENUE', givenBy: '' }), { required: all, decisions: [] })).toMatchObject({ ok: false });
    expect(checkRecord(raw({ party: 'VENUE', givenBy: 'Manager' }), { required: all, decisions: [] })).toMatchObject({ ok: true, value: { channel: 'PHONE', givenBy: 'Manager' } });
  });
});

describe('staffRole — the role kept with a decision staff record', () => {
  test('founder, else their team roles; never the couple', () => {
    expect(staffRole(['SUPER_ADMIN'], true)).toBe('FOUNDER');
    expect(staffRole(['SALES', 'OPERATIONS', 'SALES'], false)).toBe('OPERATIONS+SALES');
    expect(staffRole(['CUSTOMER'], false)).toBe('STAFF');
    expect(staffRole(undefined, false)).toBe('STAFF');
  });
});
