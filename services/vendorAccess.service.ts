import { prisma } from '@/lib/prisma';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { normalizeMobile } from '@/lib/auth/vendorCode';
import { provisionVendorAccount } from '@/services/vendorApplication.service';
import { venueBusinessService } from '@/services/venueBusiness.service';
import { VIA_VENDOR_LIST } from '@/services/loginCodeEvent';

// "Give Vivah OS access" (7 Dec 2026) — the founder gives a vendor that has no login its owner's login and its own Vivah OS business.
//
// Until now only an approved self-registration made a vendor login, so a vendor added by the team (most venues booked through
// Shaadi Shopping) had nowhere to land after accepting a booking on its link. This is the same account step registration approval
// runs (provisionVendorAccount), with the same safety rules: a mobile that already belongs to another vendor's login is refused; a
// person who already has a code, or anyone on Shaadi Shopping's team, keeps their own code (nothing is issued or shown).
//
// The business (Vivah OS, with the owner as OWNER) is made straight away, not at their first sign-in, so the founder sees it at once.
// Partners get the full product (the "Starter included" decision of 10 Nov); there are no plan tiers in the code yet.

export type GiveAccessResult = { mobile: string; code: string | null; keptOwnCode: boolean; businessReady: boolean };

export async function giveVendorAccess(vendorId: string, mobileInput: unknown, byUserId: string): Promise<GiveAccessResult> {
  const mobile = normalizeMobile(mobileInput);
  if (!mobile) throw new ValidationError('Enter the owner’s 10-digit mobile number');

  // The refusals are read before anything is written (clear messages; no transaction is opened for them). The same rules are
  // checked again inside the write: provisionVendorAccount refuses a mobile tied to another vendor, and the unique vendorId on
  // VendorProfile refuses a second login for this vendor if two founders press at once.
  const vendor = await prisma.vendor.findUnique({ where: { id: vendorId }, select: { id: true, vendorProfile: { select: { id: true } } } });
  if (!vendor) throw new NotFoundError('Vendor', vendorId);
  if (vendor.vendorProfile) throw new ConflictError('This vendor already has a login — use “New code” instead');
  const taken = await prisma.vendorProfile.findFirst({ where: { user: { phone: mobile } }, select: { vendor: { select: { name: true } } } });
  if (taken) throw new ConflictError(`This mobile already signs in as ${taken.vendor.name}. Use the owner’s own number.`);

  const { userId, code } = await prisma.$transaction(async (tx) => {
    const issued = await provisionVendorAccount(mobile, vendorId, tx);
    const user = await tx.user.findUniqueOrThrow({ where: { phone: mobile }, select: { id: true } });
    if (issued) {
      // Given by someone else: the vendor is asked to choose their own code; the record says who gave it, from where.
      await tx.user.update({
        where: { id: user.id },
        data: { loginCodeGiven: true, loginCodeEvents: { create: { kind: 'GIVEN', byUserId, via: VIA_VENDOR_LIST } } },
      });
    }
    return { userId: user.id, code: issued };
  });

  // Their Vivah OS business and the owner's membership (idempotent). A failure here does not undo the login: the same step runs
  // again by itself at the owner's first sign-in.
  let businessReady = true;
  try {
    const spaces = await venueBusinessService.workspaces(userId);
    businessReady = spaces.some((w) => w.kind === 'VENDOR' && w.vendorId === vendorId);
  } catch (err) {
    console.error('Give Vivah OS access: the business will be made at first sign-in —', err instanceof Error ? err.message : err);
    businessReady = false;
  }
  return { mobile, code, keptOwnCode: code === null, businessReady };
}
