import { checkMapLink } from '@/lib/location/mapLink';
import { checkAreaChoice, cityKey } from '@/lib/areas/areas';
import { resolveAreaChoice, setVendorArea } from '@/services/area.service';
import {
  vendorApplicationRepository,
  type VendorApplicationWithCategory,
} from '@/repositories/vendorApplication.repository';
import { categoryRepository } from '@/repositories/category.repository';
import { vendorRepository } from '@/repositories/vendor.repository';
import { prisma } from '@/lib/prisma';
import { NotFoundError, DuplicateError, ConflictError, ValidationError, ForbiddenError } from '@/lib/errors';
import { slugify } from '@/lib/slug';
import { ADMIN_ROLES, Role } from '@/lib/auth/roles';
import { hashLoginCode, newLoginCode } from '@/services/vendorLoginCode.service';
import { Prisma } from '@/generated/prisma/client';
import type { ApplicationStatus, MediaReviewStatus, WeddingEventType } from '@/generated/prisma/client';
import { checkStatusChange, restoreTarget, type StatusChangeInput } from '@/lib/vendorApplication/status';
import { checkCategorySelection } from '@/lib/vendorCategories/limits';
import { blockFor, checkCategoryBlocks, keepBlocks, spacePhotos, type BlockInput } from '@/lib/vendorCategories/blocks';
import { listingPriceCopy } from '@/lib/vendorCategories/pricing';
import { isOnboardingImage } from '@/lib/onboardingUpload';
import { cloudName } from '@/lib/onboardingVideo';
import { writeCategoryPricing } from '@/services/vendorCategory.service';
import { findOrCreateListingBusiness } from '@/services/listingBusiness';
import { applyVenueSection } from '@/services/venueProperty.service';
import { applyUpdate, recordVersion } from '@/services/vendorProfileVersion.service';
import type { Venue } from '@/lib/venue/property';
import { readyToApprove, reviewSections, suggestedMessage } from '@/lib/vendorApplication/review';
import { readResumeToken, resumeExpiry, resumePath, resumeToken } from '@/lib/vendorApplication/resumeToken';
import { approvalBlocker, canReviewMedia, checkMediaAction, coverAfter, listingMedia, mediaFromSubmission, type MediaAction, type MediaItem } from '@/lib/vendorApplication/media';

type Tx = Prisma.TransactionClient;

export interface VendorApplicationCreateData {
  businessName: string;
  ownerName: string;
  ownerPhone: string;
  ownerEmail: string;
  category: string; // real Category id — VendorOnboardingClient.tsx's <select> already submits categories[].id
  additionalCategoryIds?: string[]; // "Also offer" (PR 3): checked against lib/vendorCategories/limits.ts
  categoryBlocks?: Record<string, BlockInput> | null; // each chosen category's price and packages (PR 4): lib/vendorCategories/blocks.ts
  city: string;
  address?: string; // full address (9 Dec 2026); required for a venue
  mapLink?: string; // own Google Maps link, checked by lib/location/mapLink.ts
  areaId?: string; // the area picked from the list (10 Dec 2026)
  areaSuggestion?: string; // or the area's name, typed when it is not in the list
  priceMin?: number;
  priceMax?: number;
  experience?: string;
  description?: string;
  instagram?: string;
  website?: string;
  coverImage?: string;
  portfolioImages?: string[];
  foodMenuImages?: string[];
  tourVideo?: string; // checked by the route: a video our signature put in our storage
  capabilities?: WeddingEventType[]; // which wedding functions this vendor/venue serves — see VendorCapability
}

// Cross-repository composition (VendorApplication + Category + Vendor) — per
// docs/architecture/architecture-review.md's own named example,
// approveVendorApplication() belongs in the service, not the route.
//
// Fixes a currently-live bug: the old Mongo route created the approved
// vendor in MongoDB, which is invisible everywhere the rest of the app now
// reads from Postgres (admin vendor list/edit, search, city/category
// pages). This creates a real Prisma Vendor instead, linked through the
// schema's own vendorId FK.
//
// The generated slug uses the category's real slug (e.g. "venue") rather
// than the old Mongo code's literal `${app.category}` — today that value is
// actually a raw Category UUID (the onboarding form submits categories[].id,
// not a readable string), so preserving it byte-for-byte would embed a UUID
// in every newly-generated vendor slug. Using category.slug is a strict
// improvement with no contract to preserve — this string was never exposed
// to any caller, just generated fresh at approval time.
async function approveVendorApplication(app: VendorApplicationWithCategory, media: readonly MediaItem[], tx: Tx) {
  // Only what the team approved, one photo at a time (vendor registration plan, PR 2): the cover first, the video only if approved.
  const shown = listingMedia(media);
  const slug = `${app.category.slug}-${slugify(app.businessName)}-${Date.now()}`;

  const features: string[] = [];
  if (app.experience) features.push(`${app.experience} of experience`);
  if (app.instagram) features.push(`Instagram: ${app.instagram}`);
  if (app.website) features.push(`Website: ${app.website}`);

  return vendorRepository.create({
    slug,
    name: app.businessName,
    ownerName: app.ownerName,
    ownerPhone: app.ownerPhone,
    ownerEmail: app.ownerEmail,
    category: { connect: { id: app.categoryId } },
    city: app.city,
    // the registration's address and own Google Maps link (9 Dec 2026)
    address: app.address,
    mapLink: app.mapLink,
    priceMin: app.priceMin,
    priceMax: app.priceMax,
    // Explicit, not the Prisma default (4.5) — a freshly-onboarded, unproven
    // vendor starts unrated, matching the original Mongo behavior exactly.
    rating: 0,
    reviewCount: 0,
    image: shown.image,
    images: shown.images,
    description: app.description || `${app.businessName} — a verified ShaadiShopping vendor.`,
    features,
    // The registration's tour video becomes the listing's video only if the team approved it.
    ...(shown.video ? { virtualTourVideo: shown.video } : {}),
    // Explicit, not the Vendor.status column default (DRAFT) — approving an
    // application already IS this flow's review step, so the resulting
    // vendor should go live immediately, matching pre-status-field behavior,
    // not sit in Draft awaiting a second separate publish action.
    status: 'PUBLISHED',
  }, tx);
}

// Links the approved vendor's phone number to a real login: find-or-create
// the User, add VENDOR to their roles (existing roles — e.g. CUSTOMER, if
// this phone already booked their own wedding — are left untouched, since
// one phone can hold multiple roles per the Step 4 schema review), and
// create the VendorProfile that ties that login to this Vendor. Runs inside
// the same transaction as the Vendor creation and application update, so a
// partial failure never leaves an orphaned Vendor or a stuck application.
// It also issues the vendor's first login code (6 Oct 2026): the vendor signs in with this mobile number + the code. Only its hash
// is stored; the code is returned so the admin who accepted the registration can pass it on — it is never readable again.
//
// It NEVER replaces a code: if the mobile number already belongs to a person who has a login code — another vendor's owner, a
// manager somewhere, a member of Shaadi Shopping's own team — that person keeps their code and signs in with it; nothing is issued
// and nothing is shown. (Otherwise a registration typed with someone else's number would, on approval, hand their login to
// whoever approved it.) The same holds for any login on the internal team, code or not. Returns null in those cases.
export async function provisionVendorAccount(ownerPhone: string, vendorId: string, tx: Tx): Promise<string | null> {
  const user = await tx.user.findUnique({
    where: { phone: ownerPhone },
    include: { vendorProfile: true, roles: true },
  });

  // Never reassign an existing VendorProfile to a different vendor — fail
  // safely (rolls back the whole transaction) instead of silently changing
  // who this phone number logs in as.
  if (user?.vendorProfile && user.vendorProfile.vendorId !== vendorId) {
    throw new DuplicateError('VendorProfile', 'phone');
  }

  const resolvedUser = user ?? (await tx.user.create({ data: { phone: ownerPhone } }));

  await tx.userRole.upsert({
    where: { userId_role: { userId: resolvedUser.id, role: Role.VENDOR } },
    create: { userId: resolvedUser.id, role: Role.VENDOR },
    update: {},
  });

  if (!user?.vendorProfile) {
    await tx.vendorProfile.create({ data: { userId: resolvedUser.id, vendorId } });
  }
  // An existing person with a code, or anyone on the internal team: their sign-in is theirs. Nothing is issued here.
  const onTeam = (user?.roles ?? []).some((r) => ADMIN_ROLES.includes(r.role));
  if (user?.loginCodeHash || onTeam) return null;

  // The code belongs to the person (7 Oct 2026) — the same code signs them in wherever they are a member.
  const loginCode = newLoginCode();
  await tx.user.update({ where: { id: resolvedUser.id }, data: { loginCodeHash: await hashLoginCode(loginCode), loginCodeSetAt: new Date() } });
  return loginCode;
}

// Copies the application's draft `capabilities` array onto real VendorCapability rows for the newly
// created vendor — the "capabilities copied/created on Vendor" step of the onboarding flow, so a
// vendor's selections don't just disappear at approval. No-op (no query at all) when the applicant
// selected nothing, same as portfolioImages/foodMenuImages already tolerate being empty.
async function provisionVendorCapabilities(capabilities: WeddingEventType[], vendorId: string, tx: Tx) {
  if (capabilities.length === 0) return;
  await tx.vendorCapability.createMany({
    data: capabilities.map((functionType) => ({ vendorId, function: functionType })),
    skipDuplicates: true,
  });
}

// The registration's "also offer" categories become the listing's additional category rows (PR 3). Categories removed since the
// registration are skipped rather than failing the approval.
async function provisionVendorCategories(additional: string[], primary: string, vendorId: string, tx: Tx) {
  const wanted = [...new Set(additional)].filter((c) => c !== primary);
  if (wanted.length === 0) return;
  const existing = new Set((await tx.category.findMany({ where: { id: { in: wanted } }, select: { id: true } })).map((c) => c.id));
  const rows = wanted.filter((c) => existing.has(c)).map((categoryId, i) => ({ vendorId, categoryId, position: i + 1 }));
  if (rows.length) await tx.vendorCategory.createMany({ data: rows, skipDuplicates: true });
}

// A main + "also offer" choice against the categories that exist and the limit (no admin override on an application).
async function checkCategories(db: Tx | typeof prisma, primary: string, additional: string[]) {
  const ids = [primary, ...additional];
  const known = new Set((await db.category.findMany({ where: { id: { in: ids } }, select: { id: true } })).map((c) => c.id));
  const check = checkCategorySelection({ primary, additional }, known);
  if (!check.ok) throw new ValidationError(check.error);
  return check;
}

export const vendorApplicationService = {
  // Archived applications are left out unless asked for by status or with includeArchived (the admin screen's Archived filter).
  async list(params: { status?: ApplicationStatus; includeArchived?: boolean }) {
    return vendorApplicationRepository.findMany({
      where: params.status ? { status: params.status } : params.includeArchived ? {} : { status: { not: 'ARCHIVED' } },
      orderBy: { createdAt: 'desc' },
    });
  },

  getById: vendorApplicationRepository.findById,

  // category is submitted as a real Category id already (see
  // VendorApplicationCreateData) — pre-checked here for a clean 404 instead
  // of Prisma's generic nested-connect error, same pattern as the
  // Vendor.category / Enquiry.vendor fixes.
  async create(data: VendorApplicationCreateData) {
    const category = await categoryRepository.findById(data.category);
    if (!category) throw new NotFoundError('Category', data.category);
    const selection = await checkCategories(prisma, data.category, data.additionalCategoryIds ?? []);
    const chosen = await prisma.category.findMany({ where: { id: { in: [selection.primary, ...selection.additional] } }, select: { id: true, slug: true, name: true } });
    const order = [selection.primary, ...selection.additional];
    chosen.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
    const blocks = checkCategoryBlocks(data.categoryBlocks, chosen, (url) => isOnboardingImage(url, cloudName()));
    if (!blocks.ok) throw new ValidationError(blocks.error);
    // The old single price range now comes from the main category's price, when given (PR 4).
    const mainPrice = listingPriceCopy(blocks.value?.[selection.primary]?.pricing);
    // A venue's page shows its address and map, so a venue must give its address; the map link is optional and must be Google Maps.
    const address = (data.address ?? '').replace(/\s+/g, ' ').trim();
    if (chosen[0]?.slug === 'venue' && address.length < 5) throw new ValidationError("Please add the venue's full address.");
    const mapLink = checkMapLink(data.mapLink);
    if (!mapLink.ok) throw new ValidationError(mapLink.error);
    // The area: a picked one must be an approved area of this city; a typed name waits for the team (made a suggestion on approval).
    const areaChoice = checkAreaChoice({ areaId: data.areaId, areaSuggestion: data.areaSuggestion });
    if (!areaChoice.ok) throw new ValidationError(areaChoice.error);
    if (areaChoice.value.areaId) {
      const a = await prisma.area.findUnique({ where: { id: areaChoice.value.areaId }, select: { city: true, status: true } });
      if (!a || a.status !== 'ACTIVE' || a.city !== cityKey(data.city)) throw new ValidationError('Please pick your area again: it is not in the list for this city.');
    }

    return vendorApplicationRepository.create({
      businessName: data.businessName,
      ownerName: data.ownerName,
      ownerPhone: data.ownerPhone,
      ownerEmail: data.ownerEmail,
      category: { connect: { id: data.category } },
      additionalCategoryIds: selection.additional,
      ...(blocks.value && { categoryBlocks: blocks.value as unknown as Prisma.InputJsonValue }),
      city: data.city,
      address,
      mapLink: mapLink.value,
      ...(areaChoice.value.areaId ? { areaRef: { connect: { id: areaChoice.value.areaId } } } : {}),
      areaSuggestion: areaChoice.value.suggestion,
      priceMin: mainPrice?.priceMin ?? data.priceMin,
      priceMax: mainPrice?.priceMax ?? data.priceMax,
      experience: data.experience,
      description: data.description,
      instagram: data.instagram,
      website: data.website,
      coverImage: data.coverImage,
      portfolioImages: data.portfolioImages,
      foodMenuImages: data.foodMenuImages,
      tourVideo: data.tourVideo,
      capabilities: data.capabilities,
      // One row per photo, menu card and video, each waiting for its own review (PR 2). Space photos (PR 5) are photos too.
      media: { create: mediaFromSubmission({ ...data, portfolioImages: [...(data.portfolioImages ?? []), ...spacePhotos(blocks.value)] }) },
    });
  },

  // One status change, with its history row, in one transaction (vendor registration plan, PR 1, 8 Dec 2026). The rules —
  // which moves are allowed, when a reason or a message is needed — are lib/vendorApplication/status.ts.
  //
  // The change is claimed with a conditional update ("only if it is still in the status I read"), so two people acting on the
  // same application at once cannot both succeed: the second gets a conflict and nothing of theirs is saved. That also means two
  // simultaneous approvals can never create two listings.
  //
  // The first approval (no listing yet) creates the Vendor + login account exactly as before. On that approval the answer also
  // carries `issuedLoginCode` — the vendor's first login code, readable only here — or `existingLogin: true` when that mobile
  // number already had a sign-in of its own (its code is never replaced).
  async updateStatus(
    id: string,
    input: StatusChangeInput & { acceptNewer?: boolean },
    actorId: string | null,
  ): Promise<(VendorApplicationWithCategory & { issuedLoginCode?: string; existingLogin?: boolean; resumePath?: string }) | null> {
    const existing = await vendorApplicationRepository.findById(id);
    if (!existing) return null;
    const check = checkStatusChange(existing.status, input);
    if (!check.ok) throw new ValidationError(check.error);

    return prisma.$transaction(async (tx) => {
      await claim(tx, id, existing.status, check.to);
      const event = await recordEvent(tx, { applicationId: id, kind: 'STATUS', fromStatus: existing.status, toStatus: check.to, reason: check.reason, message: check.message, actorId });

      // Request info (PR 7): the vendor's own signed link to add what is missing, tied to this request.
      // If the link cannot be signed (no secret set), the request still stands and the team sends the message without a link.
      if (check.to === 'INFO_NEEDED') {
        const updated = (await vendorApplicationRepository.findById(id, tx))!;
        try {
          return { ...updated, resumePath: resumePath(resumeToken(id, event.id, event.createdAt)) };
        } catch (err) {
          console.error('vendor resume link could not be signed:', err);
          return updated;
        }
      }
      // A vendor's update to their live listing (PR 8): applied and recorded as the next version, in this same transaction. If
      // another update was approved since this one was made, the team must have seen it against the current version first.
      if (check.to === 'APPROVED' && existing.kind === 'UPDATE') {
        const [row] = await tx.$queryRaw<{ profileVersion: number | null }[]>`SELECT "profileVersion" FROM "vendors" WHERE "id" = ${existing.listingId} FOR UPDATE`;
        if (row && row.profileVersion !== existing.baseVersion && !input.acceptNewer) {
          throw new ConflictError('The listing changed since this update was sent. Review it against the current version, then approve again.');
        }
        await applyUpdate(tx, existing, actorId);
        return (await vendorApplicationRepository.findById(id, tx))!;
      }
      if (check.to !== 'APPROVED' || existing.vendorId) {
        return (await vendorApplicationRepository.findById(id, tx))!;
      }
      // Vendor creation, user/role/profile provisioning and the link back to the application all happen in this same
      // transaction — a failure in any part (e.g. this phone is already linked to a different vendor) rolls everything back,
      // the status change and its history row included, so nothing is left orphaned or half-approved.
      // The photos as they are now, read in this transaction after the claim: a photo decision made a moment ago is seen, and one
      // made from now on waits for this to finish and is then refused (the application is approved).
      const media = await tx.vendorApplicationMedia.findMany({ where: { applicationId: id }, orderBy: [{ position: 'asc' }, { id: 'asc' }] });
      const blocker = approvalBlocker(media);
      if (blocker) throw new ValidationError(blocker);
      const vendor = await approveVendorApplication(existing, media, tx);
      // The registration's area (10 Dec 2026): the picked one, or the typed name — an existing area with that name or spelling,
      // else a new suggestion for the team's Areas screen.
      const area = await resolveAreaChoice(tx, existing.city, existing.areaId ? { areaId: existing.areaId, suggestion: '' } : { areaId: null, suggestion: existing.areaSuggestion }, 'vendor');
      if (area) await setVendorArea(tx, vendor.id, area);
      const issuedLoginCode = await provisionVendorAccount(existing.ownerPhone, vendor.id, tx);
      await provisionVendorCapabilities(existing.capabilities, vendor.id, tx);
      // The primary category row is written by the database when the listing is created; the "also offer" ones are added here.
      await provisionVendorCategories(existing.additionalCategoryIds, existing.categoryId, vendor.id, tx);
      // Each category's price and packages from the registration go onto its row (PR 4); the main one's also onto the listing.
      if (existing.categoryBlocks) {
        const rows = await tx.vendorCategory.findMany({ where: { vendorId: vendor.id }, select: { id: true, vendorId: true, isPrimary: true, categoryId: true } });
        for (const row of rows) {
          const block = blockFor(existing.categoryBlocks, row.categoryId);
          if (block) await writeCategoryPricing(tx, row, block.pricing, block.packages, block.answers ?? undefined);
        }
      }
      // The listing's one Vivah OS business is made now (PR 5, decision 3), through the one find-or-create step; first sign-in later
      // only adds the owner. A venue's halls, rooms and property are written onto it.
      const shown = listingMedia(media);
      const business = await findOrCreateListingBusiness(tx, { vendorId: vendor.id, name: vendor.name, images: shown.images, video: shown.video, cloudName: cloudName() });
      const venueBlock = Object.values((existing.categoryBlocks ?? {}) as Record<string, unknown>)
        .map((b) => b as { venue?: Venue })
        .find((b) => b?.venue)?.venue;
      if (venueBlock && business.kind === 'VENDOR') {
        const approvedPhotos = new Set(media.filter((m) => m.kind === 'PHOTO' && m.status === 'APPROVED').map((m) => m.url));
        await applyVenueSection(tx, { vendorId: vendor.id, businessId: business.id, venue: venueBlock, approvedPhotos });
      }
      const updated = await vendorApplicationRepository.update(id, { vendor: { connect: { id: vendor.id } } }, tx);
      // Version 1 of the new listing's public profile (PR 8).
      await recordVersion(tx, vendor.id, { reason: 'Registration approved', actorId, sourceApplicationId: id });
      return issuedLoginCode ? { ...updated, issuedLoginCode } : { ...updated, existingLogin: true };
    });
  },

  // The founder's Restore of an archived application: back to the status it was archived from. The route lets only a founder
  // in; this checks again against the database, as the team and lead-delete services do.
  async restore(id: string, actorId: string): Promise<VendorApplicationWithCategory | null> {
    const existing = await vendorApplicationRepository.findById(id);
    if (!existing) return null;
    if (existing.status !== 'ARCHIVED') throw new ValidationError('Only an archived application can be restored.');

    return prisma.$transaction(async (tx) => {
      const actor = await tx.user.findUnique({ where: { id: actorId }, select: { roles: { select: { role: true } } } });
      if (!actor?.roles.some((r) => r.role === Role.SUPER_ADMIN)) throw new ForbiddenError('Only the founder can restore an application.');
      const lastArchive = await tx.vendorApplicationEvent.findFirst({
        where: { applicationId: id, toStatus: 'ARCHIVED' },
        orderBy: { createdAt: 'desc' },
        select: { fromStatus: true },
      });
      const to = restoreTarget(lastArchive?.fromStatus);
      await claim(tx, id, 'ARCHIVED', to);
      await recordEvent(tx, { applicationId: id, kind: 'RESTORED', fromStatus: 'ARCHIVED', toStatus: to, reason: null, message: null, actorId });
      return (await vendorApplicationRepository.findById(id, tx))!;
    });
  },

  // One photo / video decision, or Approve all, with its history row, in one transaction (PR 2). The application row is locked
  // first, so a decision and an approval of the same application never interleave: whichever comes second sees the other.
  async reviewMedia(id: string, input: MediaAction, actorId: string | null) {
    return prisma.$transaction(async (tx) => {
      const [app] = await tx.$queryRaw<{ status: ApplicationStatus }[]>`SELECT "status" FROM "vendor_applications" WHERE "id" = ${id} FOR UPDATE`;
      if (!app) return null;
      const media = await tx.vendorApplicationMedia.findMany({ where: { applicationId: id }, orderBy: [{ position: 'asc' }, { id: 'asc' }] });
      const check = checkMediaAction(app.status, media, input);
      if (!check.ok) throw new ValidationError(check.error);

      const actorName = await actorNameOf(tx, actorId);
      const reviewed = { reviewedById: actorId, reviewedByName: actorName, reviewedAt: new Date() };
      if (input.action === 'cover') {
        await tx.vendorApplicationMedia.updateMany({ where: { applicationId: id, isCover: true }, data: { isCover: false } });
        await tx.vendorApplicationMedia.update({ where: { id: input.mediaId }, data: { isCover: true } });
      } else {
        const status: MediaReviewStatus = input.action === 'reject' ? 'REJECTED' : 'APPROVED';
        await tx.vendorApplicationMedia.updateMany({ where: { id: { in: check.targets }, applicationId: id }, data: { status, reason: check.reason, ...reviewed } });
        // Keep exactly one cover among the approved photos (or none): a rejected cover hands it on, a first approval takes it.
        const after = media.map((m) => (check.targets.includes(m.id) ? { ...m, status } : m));
        const cover = coverAfter(after);
        if (cover !== (media.find((m) => m.isCover)?.id ?? null)) {
          await tx.vendorApplicationMedia.updateMany({ where: { applicationId: id, isCover: true }, data: { isCover: false } });
          if (cover) await tx.vendorApplicationMedia.update({ where: { id: cover }, data: { isCover: true } });
        }
      }
      await tx.vendorApplicationEvent.create({
        data: { applicationId: id, kind: 'MEDIA', fromStatus: null, toStatus: app.status, reason: check.reason, message: check.summary, actorId, actorName },
      });
      return tx.vendorApplicationMedia.findMany({ where: { applicationId: id }, orderBy: [{ position: 'asc' }, { id: 'asc' }] });
    });
  },

  // The team corrects a registration's main and "also offer" categories before approving it (PR 3). Same rules as the form;
  // recorded in the history. Locked once approved or archived (the listing's categories are changed on the Vendors screen).
  async setCategories(id: string, input: { primary: string; additional: string[] }, actorId: string | null) {
    return prisma.$transaction(async (tx) => {
      const [app] = await tx.$queryRaw<{ status: ApplicationStatus; categoryId: string; additionalCategoryIds: string[] }[]>`SELECT "status", "categoryId", "additionalCategoryIds" FROM "vendor_applications" WHERE "id" = ${id} FOR UPDATE`;
      if (!app) return null;
      if (!canReviewMedia(app.status)) {
        throw new ValidationError(app.status === 'ARCHIVED' ? 'This application is archived.' : 'This application is approved. Change the listing’s categories from the Vendors screen.');
      }
      const check = await checkCategories(tx, input.primary, input.additional);
      if (check.primary === app.categoryId && check.additional.join() === app.additionalCategoryIds.join()) return (await vendorApplicationRepository.findById(id, tx))!;
      const names = new Map((await tx.category.findMany({ where: { id: { in: [check.primary, ...check.additional] } }, select: { id: true, name: true } })).map((c) => [c.id, c.name]));
      const summary = `Categories changed: ${names.get(check.primary)}${check.additional.length ? `; also ${check.additional.map((c) => names.get(c)).join(', ')}` : ''}`;
      // Prices given for a category that is no longer chosen go with it; the others stay (PR 4).
      const [blocksRow] = await tx.$queryRaw<{ categoryBlocks: unknown }[]>`SELECT "categoryBlocks" FROM "vendor_applications" WHERE "id" = ${id}`;
      const kept = keepBlocks(blocksRow?.categoryBlocks, [check.primary, ...check.additional]);
      await tx.vendorApplication.update({
        where: { id },
        data: { categoryId: check.primary, additionalCategoryIds: check.additional, categoryBlocks: kept ? (kept as unknown as Prisma.InputJsonValue) : Prisma.DbNull },
      });
      await tx.vendorApplicationEvent.create({ data: { applicationId: id, kind: 'EDIT', fromStatus: null, toStatus: app.status, reason: null, message: summary, actorId, actorName: await actorNameOf(tx, actorId) } });
      return (await vendorApplicationRepository.findById(id, tx))!;
    });
  },

  // ---------- the review page (PR 7) ----------

  // Everything the team's review page shows: the registration, its categories by name, each photo, the history, the sections
  // marked Complete / Missing / Check, a suggested message, and — while info is requested — the vendor's current link.
  async review(id: string) {
    const app = await prisma.vendorApplication.findUnique({
      where: { id },
      include: { category: { select: { id: true, slug: true, name: true } }, media: { orderBy: [{ kind: 'asc' }, { position: 'asc' }, { id: 'asc' }] }, vendor: { select: { slug: true, category: { select: { slug: true } } } }, areaRef: { select: { name: true, status: true } } },
    });
    if (!app) return null;
    const extra = await prisma.category.findMany({ where: { id: { in: app.additionalCategoryIds } }, select: { id: true, slug: true, name: true } });
    const categories = [app.category, ...app.additionalCategoryIds.map((cid) => extra.find((c) => c.id === cid)).filter((c): c is { id: string; slug: string; name: string } => Boolean(c))];
    const sections = reviewSections({ ...app, categories, categoryBlocks: app.categoryBlocks, media: app.media });
    const history = await this.history(id);
    const request = app.status === 'INFO_NEEDED' ? await latestRequest(prisma, id) : null;
    return {
      app, categories, sections, ready: readyToApprove(sections), suggestedMessage: suggestedMessage(app, sections), history: history ?? [],
      resume: request ? signedLink(id, request) : null,
    };
  },

  // ---------- the vendor's resume link (PR 7) ----------

  // What the vendor's link shows: the team's message, what they sent, and which photos were not used — never another vendor's
  // data and never the owner's phone or email (the link may be forwarded). Null when the link is not (or no longer) valid.
  async resumeView(token: string) {
    const t = readResumeToken(token);
    if (!t) return null;
    const app = await prisma.vendorApplication.findUnique({
      where: { id: t.applicationId },
      include: { category: { select: { id: true, slug: true, name: true } }, media: { where: { kind: 'PHOTO' }, orderBy: [{ position: 'asc' }, { id: 'asc' }] } },
    });
    if (!app || app.status !== 'INFO_NEEDED') return null;
    const request = await latestRequest(prisma, app.id);
    if (request?.id !== t.eventId) return null;
    const extra = await prisma.category.findMany({ where: { id: { in: app.additionalCategoryIds } }, select: { id: true, slug: true, name: true } });
    const categories = [app.category, ...app.additionalCategoryIds.map((cid) => extra.find((c) => c.id === cid)).filter((c): c is { id: string; slug: string; name: string } => Boolean(c))];
    return {
      businessName: app.businessName, city: app.city, message: request.message ?? '', expiresAt: t.expiresAt,
      description: app.description, experience: app.experience, instagram: app.instagram, website: app.website,
      categories, categoryBlocks: app.categoryBlocks,
      photos: app.media.map((m) => ({ url: m.url, status: m.status, reason: m.status === 'REJECTED' ? m.reason : null })),
    };
  },

  // The vendor sends the missing information. One transaction with the application locked: the link is checked again (still the
  // newest request, still "Info requested"), the answers are checked as on the form, new photos join the review queue as waiting,
  // and the application goes back to New with a history row. Name, mobile, email and categories stay as the team has them.
  async resubmit(token: string, input: ResubmitInput) {
    const t = readResumeToken(token);
    if (!t) throw new ForbiddenError('This link has expired or is not valid. Please ask Shaadi Shopping for a new one.');
    return prisma.$transaction(async (tx) => {
      const [locked] = await tx.$queryRaw<{ status: ApplicationStatus }[]>`SELECT "status" FROM "vendor_applications" WHERE "id" = ${t.applicationId} FOR UPDATE`;
      const request = locked ? await latestRequest(tx, t.applicationId) : null;
      if (!locked || locked.status !== 'INFO_NEEDED' || request?.id !== t.eventId) {
        throw new ForbiddenError('This link is no longer in use: your details were already sent, or Shaadi Shopping sent you a newer link.');
      }
      const app = (await tx.vendorApplication.findUnique({ where: { id: t.applicationId }, include: { media: true } }))!;
      const chosen = await tx.category.findMany({ where: { id: { in: [app.categoryId, ...app.additionalCategoryIds] } }, select: { id: true, slug: true, name: true } });
      const order = [app.categoryId, ...app.additionalCategoryIds];
      chosen.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
      const own = (url: string) => isOnboardingImage(url, cloudName());
      const blocks = input.categoryBlocks === undefined ? null : checkCategoryBlocks(input.categoryBlocks, chosen, own);
      if (blocks && !blocks.ok) throw new ValidationError(blocks.error);

      const known = new Set(app.media.map((m) => m.url));
      const newPhotos = [...new Set([...(input.newPhotos ?? []), ...(blocks?.ok ? spacePhotos(blocks.value) : [])].map((u) => u.trim()).filter(Boolean))].filter((u) => !known.has(u));
      const notOurs = newPhotos.find((u) => !own(u));
      if (notOurs) throw new ValidationError('Please upload photos from your phone or computer; links to other websites are not accepted.');
      if (app.media.filter((m) => m.kind === 'PHOTO').length + newPhotos.length > MAX_APPLICATION_PHOTOS) throw new ValidationError(`Please send at most ${MAX_APPLICATION_PHOTOS} photos in all.`);
      const last = Math.max(0, ...app.media.filter((m) => m.kind === 'PHOTO').map((m) => m.position));

      const changed: string[] = [];
      const text = (k: 'description' | 'experience' | 'instagram' | 'website') => {
        const v = input[k];
        if (typeof v !== 'string' || v.trim() === app[k]) return {};
        changed.push(k === 'description' ? 'description' : k);
        return { [k]: v.trim() };
      };
      const data = { ...text('description'), ...text('experience'), ...text('instagram'), ...text('website') };
      if (blocks?.ok) {
        changed.push('prices and details');
        const mainPrice = listingPriceCopy(blocks.value?.[app.categoryId]?.pricing);
        Object.assign(data, { categoryBlocks: blocks.value ? (blocks.value as unknown as Prisma.InputJsonValue) : Prisma.DbNull, ...(mainPrice && { priceMin: mainPrice.priceMin, priceMax: mainPrice.priceMax }) });
      }
      if (newPhotos.length) changed.push(`${newPhotos.length} new photo${newPhotos.length === 1 ? '' : 's'}`);
      if (changed.length === 0) throw new ValidationError('Nothing was changed. Please add what Shaadi Shopping asked for.');

      await tx.vendorApplication.update({ where: { id: app.id }, data });
      if (newPhotos.length) await tx.vendorApplicationMedia.createMany({ data: newPhotos.map((url, i) => ({ applicationId: app.id, kind: 'PHOTO' as const, url, position: last + i + 1 })) });
      await claim(tx, app.id, 'INFO_NEEDED', 'NEW');
      await tx.vendorApplicationEvent.create({
        data: { applicationId: app.id, kind: 'RESUBMITTED', fromStatus: 'INFO_NEEDED', toStatus: 'NEW', reason: null, message: `The vendor sent: ${changed.join(', ')}`, actorId: null, actorName: 'The vendor' },
      });
      return { changed };
    });
  },

  // The application's review history, oldest first.
  async history(id: string) {
    const exists = await prisma.vendorApplication.findUnique({ where: { id }, select: { id: true } });
    if (!exists) return null;
    return prisma.vendorApplicationEvent.findMany({
      where: { applicationId: id },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: { id: true, kind: true, fromStatus: true, toStatus: true, reason: true, message: true, actorName: true, createdAt: true },
    });
  },
};

export interface ResubmitInput {
  description?: string;
  experience?: string;
  instagram?: string;
  website?: string;
  newPhotos?: string[];
  categoryBlocks?: Record<string, BlockInput> | null;
}

export const MAX_APPLICATION_PHOTOS = 30;

// The vendor's link for a request, or null when it cannot be signed (no secret set; logged).
function signedLink(id: string, request: { id: string; createdAt: Date }) {
  try {
    return { path: resumePath(resumeToken(id, request.id, request.createdAt)), expiresAt: resumeExpiry(request.createdAt), expired: resumeExpiry(request.createdAt) <= new Date() };
  } catch (err) {
    console.error('vendor resume link could not be signed:', err);
    return null;
  }
}

// The newest "Request info" of an application: its link is the only one that works.
async function latestRequest(db: Tx | typeof prisma, applicationId: string) {
  return db.vendorApplicationEvent.findFirst({
    where: { applicationId, kind: 'STATUS', toStatus: 'INFO_NEEDED' },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    select: { id: true, createdAt: true, message: true },
  });
}

// Move the application from `from` to `to` only if nobody moved it first.
async function claim(tx: Tx, id: string, from: ApplicationStatus, to: ApplicationStatus) {
  const { count } = await tx.vendorApplication.updateMany({ where: { id, status: from }, data: { status: to } });
  if (count === 0) throw new ConflictError('Someone else changed this application just now. Please refresh and try again.');
}

interface EventInput {
  applicationId: string;
  kind: 'STATUS' | 'RESTORED';
  fromStatus: ApplicationStatus;
  toStatus: ApplicationStatus;
  reason: string | null;
  message: string | null;
  actorId: string | null;
}

// Who acted is stored with their name at that moment, so the history keeps reading right if the name changes later.
async function recordEvent(tx: Tx, e: EventInput) {
  return tx.vendorApplicationEvent.create({ data: { ...e, actorName: await actorNameOf(tx, e.actorId) }, select: { id: true, createdAt: true } });
}

async function actorNameOf(tx: Tx, actorId: string | null): Promise<string | null> {
  if (!actorId) return null;
  const actor = await tx.user.findUnique({ where: { id: actorId }, select: { name: true } });
  return actor?.name?.trim() || 'Shaadi Shopping team';
}

