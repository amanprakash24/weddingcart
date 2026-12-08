import type { Prisma } from '@/generated/prisma/client';
import { recordVersion } from '@/services/profileVersionRecord';
import type { Venue } from '@/lib/venue/property';
import { prisma } from '@/lib/prisma';
import { NotFoundError, ValidationError } from '@/lib/errors';
import { checkVenue, type VenueInput } from '@/lib/venue/property';
import { proposeVenue } from '@/lib/venue/conversion';
import { findOrCreateListingBusiness } from '@/services/listingBusiness';

type Tx = Prisma.TransactionClient;

// Writes an approved venue section onto the listing and its business (vendor registration plan, PR 5, decision 3).
//
// - Property and same-day capacity go on the listing (Vendor) as operating information; nothing booking-related reads them.
// - Spaces ARE the business's Venue OS halls (VenueSpace). Each is matched to an existing hall by name (any case); a match only
//   gains its public description — its name, capacity, "in use" and order are left as Venue OS has them. A hall is created only
//   where none matches, and then shows publicly under the name the venue gave it. Never deletes or retires a hall.
// - Room types are matched by name too; a match is updated, otherwise one is created.
// - Photos: only those approved in the registration's review (`approvedPhotos`) reach a hall.
export async function applyVenueSection(
  tx: Tx,
  input: { vendorId: string; businessId: string; venue: Venue; approvedPhotos: ReadonlySet<string> },
) {
  const { vendorId, businessId, venue, approvedPhotos } = input;
  await tx.vendor.update({
    where: { id: vendorId },
    data: {
      ...venue.property,
      sameDayWeddings: venue.sameDay.weddings,
      sameDayShifts: venue.sameDay.shifts,
      concurrentSpaces: venue.sameDay.concurrent,
      combinableSpaces: venue.sameDay.combinable,
      venueRestrictions: venue.sameDay.restrictions,
    },
  });

  const halls = await tx.venueSpace.findMany({ where: { businessId }, select: { id: true, name: true, publicName: true, sortOrder: true } });
  let nextOrder = halls.reduce((m, h) => Math.max(m, h.sortOrder), -1) + 1;
  for (const s of venue.spaces) {
    const publicPart = {
      publicName: s.name,
      showPublicly: true,
      spaceKind: s.kind,
      indoor: s.indoor,
      seatedCapacity: s.seatedCapacity,
      floatingCapacity: s.floatingCapacity,
      areaSqft: s.areaSqft,
      airConditioned: s.airConditioned,
      amenities: s.amenities,
      suitsFunctions: s.suitsFunctions,
      photos: s.photos.filter((u) => approvedPhotos.has(u)),
      priceType: s.pricing?.priceType ?? null,
      priceUnit: s.pricing?.priceUnit ?? null,
      priceFrom: s.pricing?.priceFrom ?? null,
      priceTo: s.pricing?.priceTo ?? null,
    };
    // The hall itself when the space names it (only one of THIS business's halls can match), else by public name, else by the
    // Venue OS name. Matching by name alone would add a second hall once a hall's public name differs from its internal one.
    const key = s.name.toLowerCase();
    const match =
      (s.id ? halls.find((h) => h.id === s.id) : undefined) ??
      halls.find((h) => (h.publicName ?? '').trim().toLowerCase() === key) ??
      halls.find((h) => h.name.trim().toLowerCase() === key);
    if (match) {
      // An existing hall keeps its Venue OS name; its public name was already approved separately if it differs.
      await tx.venueSpace.update({ where: { id: match.id }, data: publicPart });
    } else {
      const capacity = Math.max(s.seatedCapacity ?? 0, s.floatingCapacity ?? 0) || null;
      await tx.venueSpace.create({ data: { businessId, name: s.name, capacity, sortOrder: nextOrder++, ...publicPart } });
    }
  }

  const rooms = await tx.venueRoomType.findMany({ where: { businessId }, select: { id: true, name: true, sortOrder: true } });
  let roomOrder = rooms.reduce((m, r) => Math.max(m, r.sortOrder), -1) + 1;
  for (const r of venue.rooms) {
    const match = rooms.find((x) => x.name.trim().toLowerCase() === r.name.toLowerCase());
    if (match) await tx.venueRoomType.update({ where: { id: match.id }, data: { ...r, name: match.name, active: true } });
    else await tx.venueRoomType.create({ data: { businessId, ...r, sortOrder: roomOrder++ } });
  }
}

// ---- the team's "Property, halls and rooms" screen for an existing listing (PR 5b) ----


const PUBLIC_HALL = {
  id: true, name: true, capacity: true, active: true, sortOrder: true, publicName: true, showPublicly: true, spaceKind: true, indoor: true,
  seatedCapacity: true, floatingCapacity: true, areaSqft: true, airConditioned: true, amenities: true, suitsFunctions: true, photos: true,
  priceType: true, priceUnit: true, priceFrom: true, priceTo: true,
} as const;

export const venuePropertyService = {
  // What the screen starts from: the saved venue section when the listing has one (a hall shown publicly or a property type),
  // otherwise a proposal from its old text (lib/venue/conversion.ts), which is saved only when the team confirms it.
  async draft(vendorId: string) {
    const v = await prisma.vendor.findUnique({
      where: { id: vendorId },
      select: {
        features: true, guestCapacity: true, image: true, images: true, propertyType: true, facilities: true, parkingCars: true, powerBackup: true,
        alcoholAllowed: true, outsideCaterers: true, outsideDecorators: true, sameDayWeddings: true, sameDayShifts: true, concurrentSpaces: true,
        combinableSpaces: true, venueRestrictions: true,
        business: { select: { id: true, spaces: { select: PUBLIC_HALL, orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] }, roomTypes: { orderBy: { sortOrder: 'asc' } } } },
      },
    });
    if (!v) throw new NotFoundError('Vendor', vendorId);
    const halls = v.business?.spaces ?? [];
    const photoChoices = [...new Set([v.image, ...v.images].filter(Boolean))];
    const saved = Boolean(v.propertyType) || halls.some((h) => h.showPublicly);
    if (!saved) {
      const { notes, ...venue } = proposeVenue({ features: v.features, guestCapacity: v.guestCapacity, halls });
      return { saved: false, notes, venue, photoChoices, hasBusiness: Boolean(v.business) };
    }
    const venue: VenueInput = {
      property: { propertyType: v.propertyType, facilities: v.facilities, parkingCars: v.parkingCars, powerBackup: v.powerBackup, alcoholAllowed: v.alcoholAllowed, outsideCaterers: v.outsideCaterers, outsideDecorators: v.outsideDecorators },
      spaces: halls.filter((h) => h.active && h.showPublicly).map((h) => ({
        id: h.id,
        name: h.publicName ?? h.name, kind: h.spaceKind ?? 'HALL', indoor: h.indoor, seatedCapacity: h.seatedCapacity, floatingCapacity: h.floatingCapacity, areaSqft: h.areaSqft,
        airConditioned: h.airConditioned, amenities: h.amenities, suitsFunctions: h.suitsFunctions, photos: h.photos,
        pricing: h.priceType ? { priceType: h.priceType, priceUnit: h.priceUnit, priceFrom: h.priceFrom, priceTo: h.priceTo } : null,
      })),
      rooms: (v.business?.roomTypes ?? []).filter((r) => r.active).map((r) => ({ ...r })),
      sameDay: { weddings: v.sameDayWeddings, shifts: v.sameDayShifts, concurrent: v.concurrentSpaces, combinable: v.combinableSpaces, restrictions: v.venueRestrictions },
    };
    return { saved: true, notes: [] as string[], venue, photoChoices, hasBusiness: true };
  },

  // The team confirms the venue section. One transaction: the listing's one business (found or made), its halls matched by name and
  // never duplicated, rooms matched by name. Space photos are chosen from the listing's own photos only (already published). A hall
  // left off the list stops showing publicly (it stays in Venue OS as it is); a room type left off is taken out of use.
  async save(vendorId: string, input: VenueInput, actorId: string | null = null) {
    return prisma.$transaction(async (tx) => {
      const [v] = await tx.$queryRaw<{ id: string; name: string; image: string; images: string[] }[]>`SELECT "id", "name", "image", "images" FROM "vendors" WHERE "id" = ${vendorId} FOR UPDATE`;
      if (!v) throw new NotFoundError('Vendor', vendorId);
      const own = new Set([v.image, ...v.images].filter(Boolean));
      const checked = checkVenue(input, (url) => own.has(url));
      if (!checked.ok) throw new ValidationError(checked.error);
      const business = await findOrCreateListingBusiness(tx, { vendorId, name: v.name, cloudName: '' });
      if (business.kind !== 'VENDOR') throw new ValidationError('This listing is linked to Shaadi Shopping itself.');
      await applyVenueSection(tx, { vendorId, businessId: business.id, venue: checked.value, approvedPhotos: own });
      const listed = new Set(checked.value.spaces.map((s) => s.name.toLowerCase()));
      const listedIds = new Set(checked.value.spaces.map((s) => s.id).filter(Boolean));
      const halls = await tx.venueSpace.findMany({ where: { businessId: business.id }, select: { id: true, name: true, publicName: true } });
      const hide = halls.filter((h) => !listedIds.has(h.id) && !listed.has(h.name.trim().toLowerCase()) && !listed.has((h.publicName ?? '').trim().toLowerCase())).map((h) => h.id);
      if (hide.length) await tx.venueSpace.updateMany({ where: { id: { in: hide } }, data: { showPublicly: false } });
      const roomNames = new Set(checked.value.rooms.map((r) => r.name.toLowerCase()));
      const rooms = await tx.venueRoomType.findMany({ where: { businessId: business.id }, select: { id: true, name: true } });
      const off = rooms.filter((r) => !roomNames.has(r.name.trim().toLowerCase())).map((r) => r.id);
      if (off.length) await tx.venueRoomType.updateMany({ where: { id: { in: off } }, data: { active: false } });
      await recordVersion(tx, vendorId, { reason: 'Property, halls and rooms edited by the team', actorId });
      return { businessId: business.id, created: business.created };
    });
  },
};
