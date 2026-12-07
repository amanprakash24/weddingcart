// Shared by the founder's vendor sign-in list (components/admin/VendorSignInList.tsx) and its service
// (services/vendorSignIns.service.ts). No server imports here: the screen imports this file.

export type CodeChangeKind = 'GIVEN' | 'REPLACED' | 'RESET_ON_WHATSAPP' | 'CHANGED_BY_THEMSELVES';

export type VendorSignInLogin = {
  mobile: string | null;
  hasCode: boolean;
  codeSetAt: string | null;
  // true = the code was given to them and they have not chosen their own yet
  codeGiven: boolean;
  // this login is also on Shaadi Shopping's own team: its code is changed only by that person, from My sign-in
  onTeam: boolean;
  lastSignInAt: string | null;
  lastChange: { kind: CodeChangeKind; at: string; by: string; themselves: boolean } | null;
};

export type VendorSignInRow = {
  vendorId: string;
  name: string;
  slug: string;
  city: string;
  category: string;
  listed: boolean;
  login: VendorSignInLogin | null;
  teamCount: number;
  // The owner's mobile on the listing, when it is a valid 10-digit number — only to start the "Give Vivah OS access" form with.
  ownerMobile: string | null;
};

export type VendorSignInState = 'NO_LOGIN' | 'NO_CODE' | 'NEVER_SIGNED_IN' | 'SIGNED_IN';

// How far back "last sign-in" can see: successful sign-ins live in login_attempts, which keeps this many days
// (RETENTION_DAYS in lib/auth/rateLimit.ts — a unit test keeps the two equal).
export const LAST_SIGN_IN_DAYS = 30;

// What the founder most needs to act on, for sorting and the filter: no login at all, then no code, then a code but no sign-in in
// the last 30 days, then signed in.
export function signInState(row: Pick<VendorSignInRow, 'login'>): VendorSignInState {
  if (!row.login) return 'NO_LOGIN';
  if (!row.login.hasCode) return 'NO_CODE';
  return row.login.lastSignInAt ? 'SIGNED_IN' : 'NEVER_SIGNED_IN';
}

const STATE_ORDER: Record<VendorSignInState, number> = { NO_LOGIN: 0, NO_CODE: 1, NEVER_SIGNED_IN: 2, SIGNED_IN: 3 };
export const bySignInState = (a: VendorSignInRow, b: VendorSignInRow) =>
  STATE_ORDER[signInState(a)] - STATE_ORDER[signInState(b)] || a.name.localeCompare(b.name);

// The identifier a code sign-in is logged under (services/vendorLoginCode.service.ts → verify). It kept its first name.
export const codeSignInIdentifier = (phone: string) => `vendor-code:${phone}`;

// The row as it stands right after the founder made a new code for it, so the list is right without reloading it.
/** The row once the founder has given the vendor access: a login on `mobile`; `gotCode` false = they kept a code of their own. */
export function afterAccess(row: VendorSignInRow, mobile: string, gotCode: boolean, at: Date): VendorSignInRow {
  if (row.login) return row;
  const when = at.toISOString();
  return {
    ...row,
    login: {
      mobile,
      hasCode: true,
      codeSetAt: gotCode ? when : null,
      codeGiven: gotCode,
      onTeam: false,
      lastSignInAt: null,
      lastChange: gotCode ? { kind: 'GIVEN', at: when, by: 'you', themselves: false } : null,
    },
  };
}

export function afterNewCode(row: VendorSignInRow, at: Date): VendorSignInRow {
  if (!row.login) return row;
  return {
    ...row,
    login: { ...row.login, hasCode: true, codeSetAt: at.toISOString(), codeGiven: true, lastChange: { kind: 'REPLACED', at: at.toISOString(), by: 'you', themselves: false } },
  };
}
