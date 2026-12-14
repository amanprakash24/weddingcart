import { normalizeMobile } from '@/lib/auth/vendorCode';
import { prisma } from '@/lib/prisma';
import { ADMIN_ROLES, type Role } from '@/lib/auth/roles';
import { bySignInState, codeSignInIdentifier, type CodeChangeKind, type VendorSignInRow } from '@/lib/admin/vendorSignIns';

// The founder's sign-in list on the Vendors page (7 Dec 2026): for every vendor, the login that signs in for it and the state of
// its 6-digit code — never the code itself. Codes are stored only as a one-way hash, so no screen can show one; a new code is
// shown once, when the founder makes it (POST /api/vendors/[id]/login-code).
//
// Where each column comes from (nothing new is stored for this list):
//   mobile, code set, when       users.phone / loginCodeHash (only "is there one") / loginCodeSetAt
//   who set it                   the latest login_code_events row; recorded for vendor codes since 7 Dec 2026, so older codes say
//                                "not recorded"
//   last sign-in                 the latest successful code sign-in in login_attempts, which keeps 30 days
//   team                         other people signed in to the vendor's own Vivah OS business; each has a code of their own

type Db = Pick<typeof prisma, 'vendor' | 'loginCodeEvent' | 'loginAttempt'>;

export async function listVendorSignIns(db: Db = prisma): Promise<VendorSignInRow[]> {
  const vendors = await db.vendor.findMany({
    where: { status: { not: 'ARCHIVED' } }, // archived vendors are put away here too, as on the rest of the Vendors page
    select: {
      id: true,
      name: true,
      slug: true,
      ownerPhone: true,
      city: true,
      status: true,
      category: { select: { name: true } },
      vendorProfile: {
        select: {
          user: { select: { id: true, phone: true, loginCodeHash: true, loginCodeSetAt: true, loginCodeGiven: true, roles: { select: { role: true } } } },
        },
      },
      business: { select: { members: { where: { removedAt: null }, select: { userId: true } } } },
    },
  });

  const users = vendors.flatMap((v) => (v.vendorProfile ? [v.vendorProfile.user] : []));
  const userIds = users.map((u) => u.id);
  const phones = users.flatMap((u) => (u.phone ? [u.phone] : []));

  // The newest code record per person (one row each).
  const events = userIds.length
    ? await db.loginCodeEvent.findMany({
        where: { userId: { in: userIds } },
        orderBy: [{ userId: 'asc' }, { createdAt: 'desc' }],
        distinct: ['userId'],
        select: { userId: true, kind: true, createdAt: true, byUserId: true, by: { select: { name: true, phone: true, email: true } } },
      })
    : [];
  const lastEvent = new Map(events.map((e) => [e.userId, e]));

  const signIns = phones.length
    ? await db.loginAttempt.groupBy({
        by: ['identifier'],
        where: { identifier: { in: phones.map(codeSignInIdentifier) }, success: true },
        _max: { createdAt: true },
      })
    : [];
  const lastSignIn = new Map(signIns.map((s) => [s.identifier, s._max.createdAt]));

  return vendors
    .map((v): VendorSignInRow => {
      const u = v.vendorProfile?.user;
      const e = u ? lastEvent.get(u.id) : undefined;
      const signedIn = u?.phone ? lastSignIn.get(codeSignInIdentifier(u.phone)) : null;
      return {
        vendorId: v.id,
        name: v.name,
        slug: v.slug,
        city: v.city,
        category: v.category.name,
        listed: v.status === 'PUBLISHED',
        login: u
          ? {
              mobile: u.phone,
              hasCode: !!u.loginCodeHash,
              codeSetAt: u.loginCodeSetAt?.toISOString() ?? null,
              codeGiven: u.loginCodeGiven,
              onTeam: u.roles.some((r) => ADMIN_ROLES.includes(r.role as Role)),
              lastSignInAt: signedIn?.toISOString() ?? null,
              lastChange: e
                ? {
                    kind: e.kind as CodeChangeKind,
                    at: e.createdAt.toISOString(),
                    by: e.by ? e.by.name?.trim() || e.by.phone || e.by.email || 'Unnamed sign-in' : 'A sign-in that no longer exists',
                    themselves: e.byUserId === u.id,
                  }
                : null,
            }
          : null,
        teamCount: (v.business?.members ?? []).filter((m) => m.userId !== u?.id).length,
        ownerMobile: normalizeMobile(v.ownerPhone),
      };
    })
    .sort(bySignInState);
}
