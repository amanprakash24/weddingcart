import { prisma } from '@/lib/prisma';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '@/lib/errors';
import { Prisma } from '@/generated/prisma/client';
import { Role } from '@/lib/auth/roles';
import { ownBusinessId } from '@/lib/ownership/business';
import { can } from '@/lib/auth/permissions';
import { effectiveScope } from '@/lib/ownership/scope';
import { changesOf, checkUpdate, type Current, type Proposed, type UpdateInput } from '@/lib/vendorProfile/update';
import { VENUE_SLUG } from '@/lib/vendorCategories/blocks';
import { writeCategoryPricing, ownPackageImage } from '@/services/vendorCategory.service';
import { applyVenueSection } from '@/services/venueProperty.service';
import { actorName, recordVersion } from '@/services/profileVersionRecord';
import { cityKey } from '@/lib/areas/areas';
import { relinkVendorArea, resolveAreaChoice, setVendorArea } from '@/services/area.service';

export { recordVersion };

type Tx = Prisma.TransactionClient;

// Approved profile versions (vendor registration plan, PR 8).
//
// - The public profile is always the last approved version. vendor_profile_snapshot() (a database function, the migration) is the
//   one definition of it; every version stores that snapshot.
// - recordVersion is called at the end of every change to a public profile: a registration's approval, a vendor's approved update,
//   a team member's edit, and a founder's restore. An edit that changes nothing public adds no version.
// - A vendor's update request never writes to the listing; approving it applies it and records the next version in ONE transaction.
// - Restore N makes a NEW version with N's content; old versions are never changed (the table refuses it).
// - Versions cover the public profile only: enquiries, bookings, quotations, invoices and work orders are never touched.

// The live listing as an update request is compared with (the review page's "only what changed").
async function currentOf(db: Tx | typeof prisma, vendorId: string): Promise<Current & { hasVenue: boolean; rows: { id: string; slug: string; name: string; packageIds: string[] }[]; businessId: string | null }> {
  const v = await db.vendor.findUnique({
    where: { id: vendorId },
    select: {
      name: true, description: true, address: true, city: true, mapLink: true, areaId: true, area: true,
      propertyType: true, facilities: true, parkingCars: true, powerBackup: true, alcoholAllowed: true, outsideCaterers: true, outsideDecorators: true,
      sameDayWeddings: true, sameDayShifts: true, concurrentSpaces: true, combinableSpaces: true, venueRestrictions: true,
      categories: { orderBy: [{ isPrimary: 'desc' }, { position: 'asc' }], select: { id: true, priceType: true, priceUnit: true, priceFrom: true, priceTo: true, answers: true, category: { select: { slug: true, name: true } }, packages: { where: { hidden: false }, select: { id: true, name: true, price: true } } } },
      business: { select: { id: true, spaces: { select: { id: true, publicName: true, seatedCapacity: true, floatingCapacity: true, showPublicly: true } }, roomTypes: { select: { name: true, count: true, active: true } } } },
    },
  });
  if (!v) throw new NotFoundError('Vendor', vendorId);
  return {
    profile: { name: v.name, description: v.description, address: v.address, city: v.city, mapLink: v.mapLink, area: { id: v.areaId, name: v.area ?? '' } },
    categories: v.categories.map((c) => ({ id: c.id, name: c.category.name, pricing: c, packages: c.packages, answers: c.answers })),
    spaces: v.business?.spaces ?? [],
    rooms: v.business?.roomTypes ?? [],
    property: { propertyType: v.propertyType, facilities: v.facilities, parkingCars: v.parkingCars, powerBackup: v.powerBackup, alcoholAllowed: v.alcoholAllowed, outsideCaterers: v.outsideCaterers, outsideDecorators: v.outsideDecorators },
    sameDay: { weddings: v.sameDayWeddings, shifts: v.sameDayShifts, concurrent: v.concurrentSpaces, combinable: v.combinableSpaces, restrictions: v.venueRestrictions ?? '' },
    hasVenue: v.categories.some((c) => c.category.slug === VENUE_SLUG),
    rows: v.categories.map((c) => ({ id: c.id, slug: c.category.slug, name: c.category.name, packageIds: c.packages.map((p) => p.id) })),
    businessId: v.business?.id ?? null,
  };
}

// The listing's already-public photos: the only photos a hall may use without going through the photo queue.
async function publicPhotos(tx: Tx, vendorId: string) {
  const v = await tx.vendor.findUniqueOrThrow({ where: { id: vendorId }, select: { image: true, images: true, business: { select: { spaces: { select: { photos: true } } } } } });
  return new Set([v.image, ...v.images, ...(v.business?.spaces.flatMap((s) => s.photos) ?? [])].filter(Boolean));
}

// Applies an approved update request (called inside the approval transaction by vendorApplication.service).
export async function applyUpdate(tx: Tx, app: { id: string; listingId: string | null; proposed: unknown }, actorId: string | null) {
  if (!app.listingId) throw new ValidationError('This update is not linked to a listing any more.');
  const vendorId = app.listingId;
  const cur = await currentOf(tx, vendorId);
  const photos = await publicPhotos(tx, vendorId);
  // Checked again against the listing as it is NOW (a package removed since, a category taken away by the team …).
  const check = checkUpdate(toInput(app.proposed as Proposed), cur.rows, cur.hasVenue, (url) => photos.has(url) || ownPackageImage(url));
  if (!check.ok) throw new ValidationError(`This update no longer fits the listing: ${check.error}`);
  const p = check.value;
  if (p.profile) {
    const { area, ...fields } = p.profile;
    if (Object.keys(fields).length) await tx.vendor.update({ where: { id: vendorId }, data: fields });
    // The area (10 Dec 2026): resolved in the listing's city as it is now; a typed name becomes a suggestion on the Areas screen.
    if (area) {
      const city = (await tx.vendor.findUniqueOrThrow({ where: { id: vendorId }, select: { city: true } })).city;
      await setVendorArea(tx, vendorId, await resolveAreaChoice(tx, city, area.id ? { areaId: area.id, suggestion: '' } : { areaId: null, suggestion: area.name }, 'vendor'));
    } else if (fields.city !== undefined) {
      const v = await tx.vendor.findUniqueOrThrow({ where: { id: vendorId }, select: { city: true, areaRef: { select: { city: true } } } });
      if (v.areaRef && v.areaRef.city !== cityKey(v.city)) await setVendorArea(tx, vendorId, null);
    }
  }
  for (const [rowId, c] of Object.entries(p.categories ?? {})) {
    const row = await tx.vendorCategory.findFirstOrThrow({ where: { id: rowId, vendorId }, select: { id: true, vendorId: true, isPrimary: true } });
    await writeCategoryPricing(tx, row, c.pricing, c.packages, c.answers);
  }
  if (p.venue) {
    if (!cur.businessId) throw new ValidationError('This listing has no Vivah OS business yet; the team can set up its halls first.');
    await applyVenueSection(tx, { vendorId, businessId: cur.businessId, venue: p.venue, approvedPhotos: photos });
    // A space left off the update stops showing (Venue OS keeps it); a room type left off is taken out of use.
    const keepIds = new Set(p.venue.spaces.map((s) => s.id).filter(Boolean));
    const keepNames = new Set(p.venue.spaces.map((s) => s.name.toLowerCase()));
    const halls = await tx.venueSpace.findMany({ where: { businessId: cur.businessId }, select: { id: true, publicName: true } });
    const hide = halls.filter((h) => !keepIds.has(h.id) && !keepNames.has((h.publicName ?? '').toLowerCase())).map((h) => h.id);
    if (hide.length) await tx.venueSpace.updateMany({ where: { id: { in: hide } }, data: { showPublicly: false } });
    const roomNames = new Set(p.venue.rooms.map((r) => r.name.toLowerCase()));
    const rooms = await tx.venueRoomType.findMany({ where: { businessId: cur.businessId }, select: { id: true, name: true } });
    const off = rooms.filter((r) => !roomNames.has(r.name.toLowerCase())).map((r) => r.id);
    if (off.length) await tx.venueRoomType.updateMany({ where: { id: { in: off } }, data: { active: false } });
  }
  return recordVersion(tx, vendorId, { reason: 'Vendor update approved', actorId, sourceApplicationId: app.id });
}

// A stored proposal read back as input (so it is checked once more at approval).
function toInput(p: Proposed): UpdateInput {
  return {
    profile: p.profile ? (({ area, ...rest }) => ({ ...rest, ...(area ? { areaId: area.id ?? '', areaSuggestion: area.id ? '' : area.name } : {}) }))(p.profile) : null,
    categories: p.categories ? Object.fromEntries(Object.entries(p.categories).map(([k, c]) => [k, { pricing: c.pricing, packages: c.packages.map((x) => ({ ...x, id: x.id })), answers: c.answers }])) : null,
    venue: p.venue ? (p.venue as unknown as UpdateInput['venue']) : null,
    note: p.note,
  };
}

export const vendorProfileVersionService = {
  // The team's view of one listing's versions, newest first (no snapshots: they are large).
  async list(vendorId: string) {
    return prisma.vendorProfileVersion.findMany({
      where: { vendorId },
      orderBy: { version: 'desc' },
      select: { version: true, reason: true, approvedByName: true, sourceApplicationId: true, createdAt: true },
    });
  },

  // What an update request changes, against the live listing now; and whether another update was approved since it was made.
  async changes(app: { listingId: string | null; proposed: unknown; baseVersion: number | null }) {
    if (!app.listingId) return { lines: [], stale: false, currentVersion: null };
    const cur = await currentOf(prisma, app.listingId);
    const v = await prisma.vendor.findUnique({ where: { id: app.listingId }, select: { profileVersion: true } });
    return { lines: changesOf(app.proposed as Proposed, cur), stale: (v?.profileVersion ?? null) !== app.baseVersion, currentVersion: v?.profileVersion ?? null };
  },

  // Founder only: version N's content becomes a NEW version. Public profile only; internal hall names, hall use and every
  // booking, quotation, invoice and work order are untouched. Categories added or removed since stay as they are now.
  async restore(vendorId: string, version: number, actorId: string) {
    return prisma.$transaction(async (tx) => {
      const actor = await tx.user.findUnique({ where: { id: actorId }, select: { roles: { select: { role: true } } } });
      if (!actor?.roles.some((r) => r.role === Role.SUPER_ADMIN)) throw new ForbiddenError('Only the founder can restore a version.');
      await tx.$queryRaw`SELECT "id" FROM "vendors" WHERE "id" = ${vendorId} FOR UPDATE`;
      const row = await tx.vendorProfileVersion.findUnique({ where: { vendorId_version: { vendorId, version } } });
      if (!row) throw new NotFoundError('Version', String(version));
      const snap = row.snapshot as unknown as Snapshot;
      const { name, city, address, area, description, features, image, images, virtualTourVideo, priceMin, priceMax, priceUnit, guestCapacity, venueType, mapLink, ...venueFields } = snap.vendor;
      await tx.vendor.update({
        where: { id: vendorId },
        // a version without a map link (older, or none set) restores to none (9 Dec 2026)
        data: { name, city, address, area, description, features, image, images, virtualTourVideo, priceMin, priceMax, priceUnit: priceUnit as never, guestCapacity, venueType, mapLink: mapLink ?? '', ...(venueFields as object) },
      });
      // Versions keep the area's NAME: link the listing to the area with that name in its city (none if there is no such area).
      await relinkVendorArea(tx, vendorId);
      const rows = await tx.vendorCategory.findMany({ where: { vendorId }, select: { id: true, categoryId: true } });
      for (const c of snap.categories) {
        const r = rows.find((x) => x.categoryId === c.categoryId);
        if (!r) continue;
        await tx.vendorCategory.update({
          where: { id: r.id },
          data: { priceType: c.priceType as never, priceUnit: c.priceUnit as never, priceFrom: c.priceFrom, priceTo: c.priceTo, included: c.included, notIncluded: c.notIncluded, extraCharges: c.extraCharges, customQuotes: c.customQuotes, answers: c.answers ?? Prisma.DbNull },
        });
      }
      const existing = await tx.vendorPackage.findMany({ where: { vendorId }, select: { id: true } });
      const snapIds = new Set(snap.packages.map((p) => p.id));
      const gone = existing.filter((p) => !snapIds.has(p.id)).map((p) => p.id);
      if (gone.length) await tx.vendorPackage.deleteMany({ where: { id: { in: gone } } });
      for (const p of snap.packages) {
        const vendorCategoryId = rows.find((x) => x.categoryId === p.categoryId)?.id ?? null;
        const data = { name: p.name, description: p.description, price: p.price, unit: p.unit as never, isPerPlate: p.isPerPlate, features: p.features, notIncluded: p.notIncluded, extraCharges: p.extraCharges, conditions: p.conditions, image: p.image, isPopular: p.isPopular, hidden: p.hidden ?? false, vendorCategoryId };
        if (existing.some((e) => e.id === p.id)) await tx.vendorPackage.update({ where: { id: p.id }, data });
        else await tx.vendorPackage.create({ data: { ...data, vendorId } });
      }
      const business = await tx.business.findUnique({ where: { vendorId }, select: { id: true } });
      if (business) {
        const halls = await tx.venueSpace.findMany({ where: { businessId: business.id }, select: { id: true } });
        for (const h of halls) {
          const s = snap.spaces.find((x) => x.id === h.id);
          const { id: _id, ...pub } = s ?? ({} as Snapshot['spaces'][number]);
          await tx.venueSpace.update({ where: { id: h.id }, data: s ? (pub as never) : { showPublicly: false } });
        }
        const rooms = await tx.venueRoomType.findMany({ where: { businessId: business.id }, select: { id: true, name: true } });
        for (const r of snap.rooms) {
          const hit = rooms.find((x) => x.name === r.name);
          if (hit) await tx.venueRoomType.update({ where: { id: hit.id }, data: r as never });
          else await tx.venueRoomType.create({ data: { ...(r as object), businessId: business.id } as never });
        }
        const off = rooms.filter((x) => !snap.rooms.some((r) => r.name === x.name)).map((x) => x.id);
        if (off.length) await tx.venueRoomType.updateMany({ where: { id: { in: off } }, data: { active: false } });
      }
      return recordVersion(tx, vendorId, { reason: `Restored version ${version}`, actorId });
    });
  },
};

export type NowAction =
  | { kind: 'hidePackage' | 'showPackage'; packageId: string }
  | { kind: 'quoteOnly'; categoryId: string }
  | { kind: 'removePhoto' | 'setCover'; url: string }
  | { kind: 'removeHallPhoto'; spaceId: string; url: string }
  | { kind: 'hideHall'; spaceId: string }
  | { kind: 'removeRoom'; roomId: string };

type Snapshot = {
  vendor: Record<string, never> & { name: string; city: string; address: string; area: string | null; description: string; features: string[]; image: string; images: string[]; virtualTourVideo: string; priceMin: number; priceMax: number; priceUnit: string | null; guestCapacity: number | null; venueType: string | null; mapLink?: string };
  categories: { categoryId: string; priceType: string | null; priceUnit: string | null; priceFrom: number | null; priceTo: number | null; included: string[]; notIncluded: string[]; extraCharges: string[]; customQuotes: boolean; answers: Prisma.InputJsonValue | null }[];
  packages: { id: string; categoryId: string | null; name: string; description: string; price: number; unit: string | null; isPerPlate: boolean; features: string[]; notIncluded: string[]; extraCharges: string[]; conditions: string; image: string; isPopular: boolean; hidden?: boolean }[];
  spaces: { id: string; [k: string]: unknown }[];
  rooms: { name: string; [k: string]: unknown }[];
};

// ---------- the vendor's own screen (Vendor OS) ----------

// "Your public listing": what couples see now, the update requests waiting, and sending a new one. Always the listing of the
// business in scope — never one named by the request.
export const vendorListingService = {
  async get() {
    const business = await prisma.business.findUnique({ where: { id: ownBusinessId() }, select: { vendorId: true } });
    if (!business?.vendorId) return { listing: null, canEdit: false, pending: [] as never[] };
    const vendorId = business.vendorId;
    const v = await prisma.vendor.findUniqueOrThrow({
      where: { id: vendorId },
      select: {
        slug: true, name: true, description: true, address: true, city: true, mapLink: true, areaId: true, area: true, profileVersion: true, image: true, images: true,
        category: { select: { slug: true } },
        categories: {
          orderBy: [{ isPrimary: 'desc' }, { position: 'asc' }],
          select: {
            id: true, isPrimary: true, priceType: true, priceUnit: true, priceFrom: true, priceTo: true, included: true, notIncluded: true, extraCharges: true, customQuotes: true, answers: true,
            category: { select: { slug: true, name: true } },
            packages: { orderBy: [{ price: 'asc' }, { id: 'asc' }], select: { id: true, name: true, description: true, price: true, unit: true, features: true, notIncluded: true, extraCharges: true, conditions: true, isPerPlate: true, hidden: true } },
          },
        },
      },
    });
    const pending = await prisma.vendorApplication.findMany({
      where: { kind: 'UPDATE', listingId: vendorId, status: { in: ['NEW', 'ON_HOLD', 'INFO_NEEDED'] } },
      orderBy: { createdAt: 'desc' },
      select: { id: true, status: true, createdAt: true, baseVersion: true },
    });
    const recent = await prisma.vendorApplication.findMany({
      where: { kind: 'UPDATE', listingId: vendorId, status: { in: ['APPROVED', 'REJECTED'] } },
      orderBy: { updatedAt: 'desc' },
      take: 5,
      select: { id: true, status: true, updatedAt: true, events: { where: { toStatus: 'REJECTED' }, select: { reason: true }, take: 1, orderBy: { createdAt: 'desc' } } },
    });
    const { venuePropertyService } = await import('@/services/venueProperty.service');
    const isVenue = v.categories.some((c) => c.category.slug === VENUE_SLUG);
    const venue = isVenue ? await venuePropertyService.draft(vendorId) : null;
    // What the immediate controls act on: halls on the page (with their photos) and room types in use.
    const own = await prisma.business.findUnique({
      where: { vendorId },
      select: {
        spaces: { where: { showPublicly: true, active: true }, orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }], select: { id: true, name: true, publicName: true, photos: true } },
        roomTypes: { where: { active: true }, orderBy: { sortOrder: 'asc' }, select: { id: true, name: true, count: true } },
      },
    });
    return {
      onPage: { halls: own?.spaces.map((h) => ({ id: h.id, name: h.publicName ?? h.name, photos: h.photos })) ?? [], rooms: own?.roomTypes ?? [] },
      listing: { ...v, path: `/${v.category.slug === VENUE_SLUG ? 'venues' : 'vendors'}/${v.slug}`, venue: venue ? { venue: venue.venue, photoChoices: venue.photoChoices } : null },
      canEdit: can(effectiveScope(), 'settings'),
      pending,
      recent: recent.map((r) => ({ id: r.id, status: r.status, at: r.updatedAt, reason: r.events[0]?.reason ?? null })),
    };
  },

  // Taking something OFF the public page is immediate (the approved plan): hide or show a package, show "Contact for a quotation"
  // instead of a category's prices, remove a photo (listing or hall), choose the cover from the listing's photos, take a hall off
  // the page, remove a room type. Nothing here can add or change what couples read beyond showing approved content again, so no
  // review is needed; each still makes a new version, so the team sees what changed and a pending update made before it is
  // flagged as made against an older version. Owner or manager only; always this business's own listing.
  async now(action: NowAction, actorId: string | null) {
    if (!can(effectiveScope(), 'settings')) throw new ForbiddenError('Only the owner or a manager can change the public listing.');
    const business = await prisma.business.findUnique({ where: { id: ownBusinessId() }, select: { id: true, vendorId: true } });
    if (!business?.vendorId) throw new NotFoundError('Listing', 'current');
    const vendorId = business.vendorId;
    const businessIdNow = business.id;
    const version = await prisma.$transaction(async (tx) => {
      const [locked] = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "vendors" WHERE "id" = ${vendorId} FOR UPDATE`;
      if (!locked) throw new NotFoundError('Listing', vendorId);
      const pkg = async (id: unknown) => {
        const p = typeof id === 'string' ? await tx.vendorPackage.findFirst({ where: { id, vendorId }, select: { id: true, name: true } }) : null;
        if (!p) throw new NotFoundError('Package', String(id));
        return p;
      };
      const hall = async (id: unknown) => {
        const h = typeof id === 'string' ? await tx.venueSpace.findFirst({ where: { id, businessId: businessIdNow }, select: { id: true, name: true, publicName: true, photos: true } }) : null;
        if (!h) throw new NotFoundError('Hall', String(id));
        return h;
      };
      let reason: string;
      switch (action?.kind) {
        case 'hidePackage':
        case 'showPackage': {
          const p = await pkg(action.packageId);
          await tx.vendorPackage.update({ where: { id: p.id }, data: { hidden: action.kind === 'hidePackage' } });
          reason = `${action.kind === 'hidePackage' ? 'Package hidden' : 'Package shown again'} by the vendor: ${p.name}`;
          break;
        }
        case 'quoteOnly': {
          const row = typeof action.categoryId === 'string' ? await tx.vendorCategory.findFirst({ where: { id: action.categoryId, vendorId }, select: { id: true, isPrimary: true, category: { select: { name: true } } } }) : null;
          if (!row) throw new NotFoundError('Category', String(action.categoryId));
          // No number shows for this category any more: its price and its packages' prices. Prices come back only through review.
          await tx.vendorCategory.update({ where: { id: row.id }, data: { priceType: 'ON_QUOTE', priceUnit: null, priceFrom: null, priceTo: null, customQuotes: true } });
          await tx.vendorPackage.updateMany({ where: { vendorId, vendorCategoryId: row.id }, data: { hidden: true } });
          if (row.isPrimary) await tx.vendor.update({ where: { id: vendorId }, data: { priceMin: 0, priceMax: 0, priceUnit: null } }); // "Price on request" on cards
          reason = `${row.category.name}: “Contact for a customised quotation” shown by the vendor`;
          break;
        }
        case 'removePhoto':
        case 'setCover': {
          const v = await tx.vendor.findUniqueOrThrow({ where: { id: vendorId }, select: { image: true, images: true } });
          const url = typeof action.url === 'string' ? action.url : '';
          const all = [...new Set([v.image, ...v.images].filter(Boolean))];
          if (!all.includes(url)) throw new ValidationError('That photo is not on your listing.');
          if (action.kind === 'setCover') {
            await tx.vendor.update({ where: { id: vendorId }, data: { image: url, images: [url, ...v.images.filter((x) => x !== url)] } });
            reason = 'Cover photo chosen by the vendor';
          } else {
            const left = all.filter((x) => x !== url);
            if (left.length === 0) throw new ValidationError('Your listing needs at least one photo. Add another on Business profile first.');
            await tx.vendor.update({ where: { id: vendorId }, data: { image: v.image === url ? left[0] : v.image, images: v.images.filter((x) => x !== url) } });
            reason = 'Photo removed by the vendor';
          }
          break;
        }
        case 'removeHallPhoto': {
          const h = await hall(action.spaceId);
          if (typeof action.url !== 'string' || !h.photos.includes(action.url)) throw new ValidationError('That photo is not on this hall.');
          await tx.venueSpace.update({ where: { id: h.id }, data: { photos: h.photos.filter((x) => x !== action.url) } });
          reason = `Photo removed from ${h.publicName ?? h.name} by the vendor`;
          break;
        }
        case 'hideHall': {
          const h = await hall(action.spaceId);
          // Off the public page only: the hall stays in Venue OS with every booking, hold and quoted date.
          await tx.venueSpace.update({ where: { id: h.id }, data: { showPublicly: false } });
          reason = `${h.publicName ?? h.name} taken off the page by the vendor`;
          break;
        }
        case 'removeRoom': {
          const r = typeof action.roomId === 'string' ? await tx.venueRoomType.findFirst({ where: { id: action.roomId, businessId: businessIdNow }, select: { id: true, name: true } }) : null;
          if (!r) throw new NotFoundError('Room type', String(action.roomId));
          await tx.venueRoomType.update({ where: { id: r.id }, data: { active: false } });
          reason = `Room type removed by the vendor: ${r.name}`;
          break;
        }
        default:
          throw new ValidationError('Unknown change.');
      }
      return recordVersion(tx, vendorId, { reason, actorId });
    });
    return { version };
  },

  // The vendor sends a change for review. Checked now (and again at approval); nothing on the listing changes until approved.
  async submit(input: UpdateInput, actorId: string | null) {
    if (!can(effectiveScope(), 'settings')) throw new ForbiddenError('Only the owner or a manager can change the public listing.');
    const business = await prisma.business.findUnique({ where: { id: ownBusinessId() }, select: { vendorId: true } });
    if (!business?.vendorId) throw new NotFoundError('Listing', 'current');
    const vendorId = business.vendorId;
    return prisma.$transaction(async (tx) => {
      const [locked] = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "vendors" WHERE "id" = ${vendorId} FOR UPDATE`;
      if (!locked) throw new NotFoundError('Listing', vendorId);
      const cur = await currentOf(tx, vendorId);
      const photos = await publicPhotos(tx, vendorId);
      const check = checkUpdate(input, cur.rows, cur.hasVenue, (url) => photos.has(url) || ownPackageImage(url));
      if (!check.ok) throw new ValidationError(check.error);
      // A picked area must be an approved area of the listing's city (or the city sent with it); its name is kept for the review page.
      const pickedArea = check.value.profile?.area?.id;
      if (pickedArea) {
        const a = await tx.area.findUnique({ where: { id: pickedArea }, select: { name: true, city: true, status: true } });
        if (!a || a.status !== 'ACTIVE' || a.city !== cityKey(check.value.profile?.city ?? cur.profile.city)) throw new ValidationError('Please pick your area again: it is not in the list for this city.');
        check.value.profile!.area = { id: pickedArea, name: a.name };
      }
      if (changesOf(check.value, cur).length === 0) throw new ValidationError('Nothing was changed.');
      const open = await tx.vendorApplication.count({ where: { kind: 'UPDATE', listingId: vendorId, status: { in: ['NEW', 'ON_HOLD', 'INFO_NEEDED'] } } });
      if (open >= 5) throw new ConflictError('Five changes are already waiting for review. Please wait for the team to look at them.');
      const v = await tx.vendor.findUniqueOrThrow({ where: { id: vendorId }, select: { name: true, ownerName: true, ownerPhone: true, ownerEmail: true, categoryId: true, city: true, profileVersion: true } });
      const app = await tx.vendorApplication.create({
        data: {
          kind: 'UPDATE', listingId: vendorId, baseVersion: v.profileVersion, proposed: check.value as unknown as Prisma.InputJsonValue,
          businessName: v.name, ownerName: v.ownerName, ownerPhone: v.ownerPhone, ownerEmail: v.ownerEmail, categoryId: v.categoryId, city: v.city,
          description: check.value.note ?? '',
        },
        select: { id: true },
      });
      await tx.vendorApplicationEvent.create({ data: { applicationId: app.id, kind: 'REQUESTED', fromStatus: null, toStatus: 'NEW', reason: null, message: check.value.note ?? 'Update to the public listing sent for review', actorId, actorName: await actorName(tx, actorId) } });
      return { id: app.id };
    });
  },
};
