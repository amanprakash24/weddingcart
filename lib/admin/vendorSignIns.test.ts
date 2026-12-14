/// <reference types="bun-types" />
import { describe, expect, test } from 'bun:test';
import { afterAccess, afterNewCode, bySignInState, codeSignInIdentifier, signInState, type VendorSignInLogin, type VendorSignInRow } from './vendorSignIns';

const login = (over: Partial<VendorSignInLogin> = {}): VendorSignInLogin => ({
  mobile: '9000000001',
  hasCode: true,
  codeSetAt: '2026-11-01T06:30:00.000Z',
  codeGiven: false,
  onTeam: false,
  lastSignInAt: null,
  lastChange: null,
  ...over,
});
const row = (name: string, l: VendorSignInLogin | null): VendorSignInRow => ({
  vendorId: name,
  name,
  slug: name.toLowerCase(),
  city: 'Patna',
  category: 'Venues',
  listed: true,
  login: l,
  teamCount: 0,
  ownerMobile: null,
});

describe('vendor sign-in list', () => {
  test('state: no login, no code, a code but no sign-in, signed in', () => {
    expect(signInState(row('A', null))).toBe('NO_LOGIN');
    expect(signInState(row('A', login({ hasCode: false })))).toBe('NO_CODE');
    expect(signInState(row('A', login()))).toBe('NEVER_SIGNED_IN');
    expect(signInState(row('A', login({ lastSignInAt: '2026-12-01T10:00:00.000Z' })))).toBe('SIGNED_IN');
  });

  test('sorted by what needs doing first, then by name', () => {
    const rows = [
      row('Zeta', login({ lastSignInAt: '2026-12-01T10:00:00.000Z' })),
      row('Beta', login()),
      row('Alpha', login()),
      row('Gamma', login({ hasCode: false })),
      row('Delta', null),
    ];
    expect([...rows].sort(bySignInState).map((r) => r.name)).toEqual(['Delta', 'Gamma', 'Alpha', 'Beta', 'Zeta']);
  });

  test('a code sign-in is looked up under the identifier the sign-in writes', () => {
    expect(codeSignInIdentifier('9000000001')).toBe('vendor-code:9000000001');
  });

  test('after a new code the row says so without reloading; a row with no login is left alone', () => {
    const at = new Date('2026-12-07T09:00:00.000Z');
    const next = afterNewCode(row('A', login({ hasCode: false, codeSetAt: null })), at);
    expect(next.login).toMatchObject({ hasCode: true, codeSetAt: at.toISOString(), codeGiven: true, lastChange: { kind: 'REPLACED', by: 'you', themselves: false } });
    expect(signInState(next)).toBe('NEVER_SIGNED_IN');
    const none = row('B', null);
    expect(afterNewCode(none, at)).toBe(none);
  });
});

describe('after "Give Vivah OS access"', () => {
  const at = new Date('2026-12-07T10:00:00.000Z');
  test('a fresh code: a login with a code given by you, never signed in', () => {
    expect(afterAccess(row('A', null), '9000000001', true, at).login).toMatchObject({ mobile: '9000000001', hasCode: true, codeGiven: true, codeSetAt: at.toISOString(), lastSignInAt: null, lastChange: { kind: 'GIVEN', by: 'you' } });
  });
  test('they kept their own code: a login with a code, nothing recorded as given', () => {
    expect(afterAccess(row('A', null), '9000000001', false, at).login).toMatchObject({ hasCode: true, codeGiven: false, codeSetAt: null, lastChange: null });
  });
  test('a row that already has a login is left as it is', () => {
    const r = row('A', login());
    expect(afterAccess(r, '9000000001', true, at)).toBe(r);
  });
});
