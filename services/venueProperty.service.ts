import type { Prisma } from '@/generated/prisma/client';
import type { Venue } from '@/lib/venue/property';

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

  const halls = await tx.venueSpace.findMany({ where: { businessId }, select: { id: true, name: true, sortOrder: true } });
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
    const match = halls.find((h) => h.name.trim().toLowerCase() === s.name.toLowerCase());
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
