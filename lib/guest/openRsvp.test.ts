import { describe, expect, test } from 'bun:test';
import { guestPhone, invitationSlug, readOpenRsvp } from './openRsvp';

const good = { name: ' Asha  Verma ', phone: '+91 98765 43210', coming: true, adults: 3, children: 1 };

describe('a reply on the invitation', () => {
  test('is cleaned up', () => {
    expect(readOpenRsvp(good)).toEqual({ ok: true, value: { name: 'Asha Verma', phone: '919876543210', status: 'ATTENDING', adults: 3, children: 1 } });
  });
  test('not coming needs no counts and saves none', () => {
    expect(readOpenRsvp({ ...good, coming: false, adults: 9 })).toMatchObject({ ok: true, value: { status: 'NOT_ATTENDING', adults: 0, children: 0 } });
  });
  test('says what is missing', () => {
    const r = readOpenRsvp({ name: '', phone: '123' });
    expect(r.ok ? [] : Object.keys(r.errors).sort()).toEqual(['coming', 'name', 'phone']);
    for (const adults of [0, 21, 1.5, 'x', null, '']) expect(readOpenRsvp({ ...good, adults }).ok).toBe(false);
    expect(readOpenRsvp({ ...good, children: -1 }).ok).toBe(false);
  });
});

test('the invitation name from a pasted link', () => {
  for (const t of ['asha-ravi', 'https://www.shaadishopping.com/invitations/asha-ravi', 'www.shaadishopping.com/invitations/Asha-Ravi/?x=1#rsvp']) expect(invitationSlug(t)).toBe('asha-ravi');
  for (const t of ['', '../admin', 'asha ravi', 'https://example.com/', null, 5]) expect(invitationSlug(t)).toBeNull();
});

test('numbers are saved the way the guest list shows them', () => {
  expect(guestPhone('919876543210')).toBe('9876543210');
  expect(guestPhone('447700900123')).toBe('+447700900123');
});
