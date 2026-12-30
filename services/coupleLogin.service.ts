import { prisma } from '@/lib/prisma';
import { ConflictError, NotFoundError } from '@/lib/errors';
import { Role } from '@/lib/auth/roles';
import { COUPLE_SIGN_IN_TASK_TITLES, coupleMobile } from '@/lib/customer/weddingLink';
import { coupleWeddingSummaries } from '@/lib/customer/coupleEntry';
import { normalizeMobile } from '@/lib/auth/vendorCode';
import { hashLoginCode, newLoginCode, vendorLoginCodeService } from '@/services/vendorLoginCode.service';
import { invitationSwitchService } from '@/services/invitationSwitch.service';
import { codeEventWrite, codeHistory, VIA_COUPLE_SEARCH, weddingVia, type CodeEvent, type CodeHistoryEntry } from '@/services/loginCodeEvent';

// The couple's sign-in to My Wedding (28 Oct 2026): mobile number + their own 6-digit login code — the same sign-in as everyone
// else on Vivah OS (services/vendorLoginCode.service.ts). The WhatsApp one-time code is no longer used for couples.
//
// A couple gets their code from the business whose wedding it is: a venue on Vivah OS from its wedding page, Shaadi Shopping from
// the Command Center. Always called inside that business's scope, so the wedding is always the caller's own.
//
// THE RULES — whoever issues a code can sign in with it, so:
//   - A code is made only for a mobile number that has NO login yet. The new login is the couple's (CUSTOMER) and this wedding is
//     linked to it.
//   - A number that already has a login keeps its code; it is never replaced from here. This wedding is linked to that login, so it
//     shows on their My Wedding, and they sign in with the code they already have.
//   - Only the founder may replace an existing couple's code (a lost code, or a couple from before codes) — and never for a login
//     that is also a vendor's or a team member's; those people change their own code.
//   - A wedding is shown to a couple only when its own business links it (here), or when it is created for a number that already
//     has a couple login (lib/customer/weddingLink.ts). Nothing is linked "by phone" at sign-in: a code someone else issued must not
//     open other businesses' weddings.
//   - A wedding already linked to one login is never moved to another.

export type CoupleLoginStatus =
  | { state: 'NO_MOBILE' }
  | { state: 'NOT_SET_UP'; mobile: string }
  // hasCode: the login can sign in. linked: this wedding shows on their My Wedding. canReplace: the founder may make a new code.
  | { state: 'HAS_LOGIN'; mobile: string; hasCode: boolean; linked: boolean; canReplace: boolean }
  | { state: 'OTHER_LOGIN'; mobile: string }; // this wedding is already linked to a different login than the one with this number

// What the card is told (13 Dec 2026): the state plus the kind of event, so it names the right page (My Wedding, My Birthday…).
// invitation: the event's digital invitation while it takes replies (30 Dec 2026), so one message carries it too.
export type CoupleLoginStatusView = CoupleLoginStatus & { eventKind: string | null; invitation?: string | null; invitationOff?: boolean };

export type GiveResult =
  | { kind: 'NEW_CODE'; mobile: string; code: string } // shown once — only a hash is kept
  | { kind: 'LINKED'; mobile: string; hasCode: boolean }; // an existing login: this wedding now shows there; its code is unchanged

export interface CoupleLoginDeps {
  db: typeof prisma;
  hash: (code: string) => Promise<string>;
  newCode: () => string;
  issueForUser: (userId: string, event: CodeEvent) => Promise<{ code: string; mobile: string | null }>;
  now: () => Date;
  invitationOff: (slug: string) => Promise<boolean>;
}

const defaultDeps = (): CoupleLoginDeps => ({
  db: prisma,
  hash: hashLoginCode,
  newCode: newLoginCode,
  issueForUser: (userId, event) => vendorLoginCodeService.issueForUser(userId, event),
  now: () => new Date(),
  invitationOff: (slug) => invitationSwitchService.isOff(slug),
});

export const loginSelect = { id: true, loginCodeHash: true, roles: { select: { role: true } }, _count: { select: { businessMemberships: true } } } as const;
export type Login = { id: string; loginCodeHash: string | null; roles: { role: Role }[]; _count: { businessMemberships: number } };

// Only a couple's own login may have its code replaced by the founder: nothing but the couple door, and no business it works in.
export const coupleOnly = (l: Login) => l.roles.length > 0 && l.roles.every((r) => r.role === Role.CUSTOMER) && l._count.businessMemberships === 0;

export function createCoupleLoginService(deps: CoupleLoginDeps = defaultDeps()) {
  // The caller's own wedding (the scope filters out every other business's) and the couple's mobile on it.
  async function wedding(weddingId: string) {
    const w = await deps.db.wedding.findFirst({
      where: { id: weddingId },
      select: { id: true, weddingNumber: true, weddingType: true, customerId: true, customerPhone: true, invitationSlug: true, invitationRsvpOpen: true, business: { select: { name: true } }, sourceBooking: { select: { name: true, phone: true } } },
    });
    if (!w) throw new NotFoundError('Wedding', weddingId);
    return { ...w, mobile: coupleMobile(w.customerPhone) ?? coupleMobile(w.sourceBooking?.phone), via: weddingVia(w.business?.name, w.weddingNumber) };
  }

  const loginFor = (mobile: string) => deps.db.user.findUnique({ where: { phone: mobile }, select: loginSelect }) as Promise<Login | null>;

  // Link this wedding to the couple's login, once. Re-pointing a wedding already linked to someone else is refused.
  async function link(db: Pick<typeof prisma, 'wedding' | 'task'>, weddingId: string, userId: string, mobile: string) {
    const { count } = await db.wedding.updateMany({ where: { id: weddingId, OR: [{ customerId: null }, { customerId: userId }] }, data: { customerId: userId, customerPhone: mobile } });
    if (count === 0) throw new ConflictError('This wedding is already linked to another sign-in. Please ask Shaadi Shopping.');
    // the "give the couple their code" task from the wedding's creation is done now (lib/customer/weddingLink.ts)
    await db.task?.updateMany?.({ where: { weddingId, title: { in: COUPLE_SIGN_IN_TASK_TITLES }, status: { in: ['PENDING', 'IN_PROGRESS'] } }, data: { status: 'DONE' } });
  }

  return {
    // What the wedding page shows about the couple's sign-in. `founder`: the caller may replace a code.
    async status(weddingId: string, founder = false): Promise<CoupleLoginStatusView> {
      const w = await wedding(weddingId);
      const invitation = w.invitationRsvpOpen ? w.invitationSlug : null;
      // Turned off by staff: the card says so before the message is sent, and lets them turn it on.
      const invitationOff = invitation ? await deps.invitationOff(invitation) : false;
      const about = { eventKind: w.weddingType ?? null, ...(invitation ? { invitation, invitationOff } : {}) };
      if (!w.mobile) return { state: 'NO_MOBILE', ...about };
      const login = await loginFor(w.mobile);
      if (!login) return w.customerId ? { state: 'OTHER_LOGIN', mobile: w.mobile, ...about } : { state: 'NOT_SET_UP', mobile: w.mobile, ...about };
      if (w.customerId && w.customerId !== login.id) return { state: 'OTHER_LOGIN', mobile: w.mobile, ...about };
      return { state: 'HAS_LOGIN', mobile: w.mobile, hasCode: !!login.loginCodeHash, linked: w.customerId === login.id, canReplace: founder && coupleOnly(login), ...about };
    },

    // Give the couple My Wedding: a new login with a new code, or — when the number already has a login — this wedding linked to it.
    // byUserId: the signed-in person giving it — a new code is recorded with who gave it (services/loginCodeEvent.ts).
    async give(weddingId: string, byUserId: string | null): Promise<GiveResult> {
      const w = await wedding(weddingId);
      if (!w.mobile) throw new ConflictError("Add the couple's 10-digit mobile number to this wedding first");
      const mobile = w.mobile;
      return deps.db.$transaction(async (tx) => {
        const existing = (await tx.user.findUnique({ where: { phone: mobile }, select: loginSelect })) as Login | null;
        if (existing) {
          await tx.userRole.upsert({ where: { userId_role: { userId: existing.id, role: Role.CUSTOMER } }, create: { userId: existing.id, role: Role.CUSTOMER }, update: {} });
          await link(tx, w.id, existing.id, mobile);
          return { kind: 'LINKED' as const, mobile, hasCode: !!existing.loginCodeHash };
        }
        const code = deps.newCode();
        let userId: string;
        try {
          userId = (await tx.user.create({
            data: { phone: mobile, name: w.sourceBooking?.name?.trim() || null, loginCodeHash: await deps.hash(code), loginCodeSetAt: deps.now(), loginCodeGiven: true, roles: { create: { role: Role.CUSTOMER } }, ...codeEventWrite({ kind: 'GIVEN', byUserId, via: w.via }) },
            select: { id: true },
          })).id;
        } catch (err) {
          if ((err as { code?: string })?.code === 'P2002') throw new ConflictError('Someone signed up with this number a moment ago — please try again');
          throw err;
        }
        await link(tx, w.id, userId, mobile);
        return { kind: 'NEW_CODE' as const, mobile, code };
      });
    },

    // The founder replaces the couple's code (lost, or never had one). The old code stops working; they are signed out everywhere.
    // The route allows SUPER_ADMIN only. byUserId: the founder — recorded with the new code.
    async replace(weddingId: string, byUserId: string | null): Promise<{ mobile: string; code: string }> {
      const w = await wedding(weddingId);
      if (!w.mobile) throw new ConflictError("Add the couple's 10-digit mobile number to this wedding first");
      const login = await loginFor(w.mobile);
      if (!login) throw new ConflictError('This couple has no sign-in yet — give them one first');
      if (w.customerId && w.customerId !== login.id) throw new ConflictError('This wedding is linked to another sign-in. Please check the mobile number.');
      if (!coupleOnly(login)) throw new ConflictError('This number is also a vendor or team sign-in. Only that person can change its code.');
      await link(deps.db, w.id, login.id, w.mobile);
      const { code } = await deps.issueForUser(login.id, { kind: 'REPLACED', byUserId, via: w.via });
      return { mobile: w.mobile, code };
    },
  };
}

export const coupleLoginService = createCoupleLoginService();

// The founder's "Couple sign-in" search (28 Oct 2026, Command Center → More → Couple sign-in). A couple who forgot their code and
// could not reset it on WhatsApp asks Shaadi Shopping; their wedding may be a venue's, which no Command Center wedding page shows,
// so the founder finds the sign-in by mobile number instead. SUPER_ADMIN only (checked by the route). Same rule as everywhere:
// only a couple-only login's code is ever replaced here. `history` (10 Nov 2026): who set the code, and when — newest first.
export type CoupleLookup =
  | { found: false; mobile: string }
  | {
      found: true;
      mobile: string;
      name: string | null;
      hasCode: boolean;
      canReplace: boolean;
      weddings: { weddingNumber: string; date: string; businessName: string }[];
      history: CodeHistoryEntry[];
    };

export interface CoupleLookupDeps {
  db: Pick<typeof prisma, 'user'>;
  weddings: (userId: string) => Promise<{ weddingNumber: string; primaryDate: Date; businessName: string }[]>;
  history: (userId: string) => Promise<CodeHistoryEntry[]>;
  issueForUser: (userId: string, event: CodeEvent) => Promise<{ code: string; mobile: string | null }>;
}

export function createCoupleLookupService(deps: CoupleLookupDeps) {
  async function login(mobileInput: unknown) {
    const mobile = normalizeMobile(mobileInput);
    if (!mobile) throw new ConflictError('Enter a 10-digit mobile number');
    const user = (await deps.db.user.findUnique({ where: { phone: mobile }, select: { ...loginSelect, name: true } })) as (Login & { name: string | null }) | null;
    return { mobile, user };
  }

  return {
    async find(mobileInput: unknown): Promise<CoupleLookup> {
      const { mobile, user } = await login(mobileInput);
      if (!user || !user.roles.some((r) => r.role === Role.CUSTOMER)) return { found: false, mobile };
      const [weddings, history] = await Promise.all([deps.weddings(user.id), deps.history(user.id)]);
      return {
        found: true,
        mobile,
        name: user.name,
        hasCode: !!user.loginCodeHash,
        canReplace: coupleOnly(user),
        weddings: weddings.map((w) => ({ weddingNumber: w.weddingNumber, date: w.primaryDate.toISOString(), businessName: w.businessName })),
        history,
      };
    },

    // A new code for the couple. The old one stops working and they are signed out everywhere. Shown once, in this answer.
    // byUserId: the founder — recorded with the new code (services/loginCodeEvent.ts).
    async replace(mobileInput: unknown, byUserId: string | null): Promise<{ mobile: string; code: string }> {
      const { mobile, user } = await login(mobileInput);
      if (!user || !user.roles.some((r) => r.role === Role.CUSTOMER)) throw new ConflictError('No couple sign-in has this number');
      if (!coupleOnly(user)) throw new ConflictError('This number is also a vendor or team sign-in. Only that person can change its code.');
      const { code } = await deps.issueForUser(user.id, { kind: 'REPLACED', byUserId, via: VIA_COUPLE_SEARCH });
      return { mobile, code };
    },
  };
}

export const coupleLookupService = createCoupleLookupService({
  db: prisma,
  weddings: (userId) => coupleWeddingSummaries(userId),
  history: (userId) => codeHistory(prisma, userId),
  issueForUser: (userId, event) => vendorLoginCodeService.issueForUser(userId, event),
});
