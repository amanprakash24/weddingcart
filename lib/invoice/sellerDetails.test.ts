/// <reference types="bun-types" />
import { expect, test } from 'bun:test';
import { checkSellerDetails } from './sellerDetails';

test('keeps the address line by line, tidies spaces, lower-cases the email', () => {
  const r = checkSellerDetails({ gstin: '', address: '  Shop 4,  Boring Road \n\n Patna 800001 ', email: ' Care@Example.COM ' });
  expect(r).toEqual({ ok: true, value: { gstin: null, address: 'Shop 4, Boring Road\nPatna 800001', email: 'care@example.com' } });
});

test('everything is optional', () => {
  expect(checkSellerDetails({})).toEqual({ ok: true, value: { gstin: null, address: null, email: null } });
});

test('refuses a wrong GST number, a bad email and a very long address', () => {
  const r = checkSellerDetails({ gstin: '12ABC', email: 'not-an-email', address: 'x'.repeat(401) });
  expect(r.ok).toBe(false);
  if (!r.ok) expect(Object.keys(r.errors).sort()).toEqual(['address', 'email', 'gstin']);
});

test('accepts a real-format GST number', () => {
  const r = checkSellerDetails({ gstin: '10aaact9999d1z6' });
  expect(r.ok && r.value.gstin).toBe('10AAACT9999D1Z6');
});
