/// <reference types="bun-types" />
import { expect, test } from 'bun:test';
import { checkQuickAdd } from './rules';

const line = { description: 'Extra 50 plates', quantity: 50, rate: 400, gstPercent: '' };

test('one item, customer agreed on a call: the name comes from the item', () => {
  const r = checkQuickAdd({ lines: [line], clientAgreed: true, client: { channel: 'PHONE', givenBy: 'Customer’s father' } });
  expect(r).toMatchObject({ ok: true, value: { title: 'Extra 50 plates', affectsVenue: false, venue: null, client: { channel: 'PHONE', givenBy: 'Customer’s father' } } });
});

test('several items get a short name; "ask the customer" records no customer approval', () => {
  const r = checkQuickAdd({ lines: [line, { description: 'Stage flowers', quantity: 1, rate: 8000 }], clientAgreed: false });
  expect(r).toMatchObject({ ok: true, value: { title: 'Extra 50 plates and 1 more', client: null } });
});

test('checked before anything is saved: a missing price, who agreed, or the venue’s person', () => {
  expect(checkQuickAdd({ lines: [{ description: 'Plates', quantity: 1, rate: 0 }] })).toMatchObject({ ok: false });
  expect(checkQuickAdd({ lines: [line], clientAgreed: true, client: { channel: 'PHONE', givenBy: '' } })).toEqual({ ok: false, error: 'Name who agreed for the customer' });
  expect(checkQuickAdd({ lines: [line], clientAgreed: true, client: { channel: 'SMOKE', givenBy: 'Ravi' } })).toMatchObject({ ok: false });
  expect(checkQuickAdd({ lines: [line], affectsVenue: true, venue: { channel: 'WHATSAPP', givenBy: '' } })).toEqual({ ok: false, error: 'Name the person at the venue who agreed' });
});

test('the venue is asked only when the item changes the venue’s part', () => {
  const r = checkQuickAdd({ lines: [line], affectsVenue: true, venue: { channel: 'WHATSAPP', givenBy: 'Hall manager' } });
  expect(r).toMatchObject({ ok: true, value: { affectsVenue: true, venue: { channel: 'WHATSAPP', givenBy: 'Hall manager' } } });
});
