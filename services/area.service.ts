import { prisma } from '@/lib/prisma';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { Prisma } from '@/generated/prisma/client';
import { checkAreaName, cityKey, cleanAliases, exactArea, slugify, tidyName, type AreaChoice } from '@/lib/areas/areas';
import { PATNA_AREAS } from '@/lib/home/areas';

// Areas (10 Dec 2026): one list of localities per city, so the same place is always the same area.
//
// - A listing's area is `vendors.areaId`. `vendors.area` (text) is kept as that area's NAME on every write here — pick, rename,
//   merge, undo — so the area pages that read the text (app/venues/patna/<area>) keep working unchanged.
// - The team adds areas straight to the list. A vendor's typed name (registration, their own listing edit) becomes a SUGGESTED area
//   only when the team approves that registration or edit, and only if no area already has that name or spelling.
// - "Same as": a suggestion (or a duplicate) is merged into another area of the same city; its listings move there and its name
//   becomes one of that area's other spellings. Undo puts it all back.
// - The five areas with a hand-written page cannot be renamed, merged away or deleted: their page finds its venues by that name.

type Tx = Prisma.TransactionClient;
type Db = Tx | typeof prisma;

const hasOwnPage = (city: string, slug: string) => city === 'patna' && PATNA_AREAS.some((a) => a.slug === slug);

const PICK = { id: true, city: true, name: true, slug: true, aliases: true, status: true, mergedIntoId: true } as const;

async function freeSlug(db: Db, city: string, name: string, exceptId?: string): Promise<string> {
  const base = slugify(name);
  for (let n = 1; ; n++) {
    const slug = n === 1 ? base : `${base}-${n}`;
    const taken = await db.area.findFirst({ where: { city, slug, ...(exceptId ? { id: { not: exceptId } } : {}) }, select: { id: true } });
    if (!taken) return slug;
  }
}

/** Every area of a city that has this name or spelling (merged ones lead to the area they were merged into). */
async function sameNameIn(db: Db, city: string, name: string, exceptId?: string) {
  const all = await db.area.findMany({ where: { city, ...(exceptId ? { id: { not: exceptId } } : {}) }, select: PICK });
  const hit = exactArea(name, all);
  if (hit?.status === 'MERGED' && hit.mergedIntoId) return all.find((a) => a.id === hit.mergedIntoId) ?? null;
  return hit;
}

/**
 * The area a form's choice stands for, in this city: the picked one (a merged one leads to where it went), or for a typed name the
 * area that already has that name or spelling, else a new one — ACTIVE when the team typed it, SUGGESTED when a vendor did.
 * Null when no area was given.
 */
export async function resolveAreaChoice(tx: Tx, cityName: string, choice: AreaChoice, by: 'team' | 'vendor') {
  const city = cityKey(cityName);
  if (choice.areaId) {
    let a = await tx.area.findUnique({ where: { id: choice.areaId }, select: PICK });
    if (a?.status === 'MERGED' && a.mergedIntoId) a = await tx.area.findUnique({ where: { id: a.mergedIntoId }, select: PICK });
    if (!a) throw new ValidationError('That area is no longer in the list. Please pick it again.');
    if (a.city !== city) throw new ValidationError(`“${a.name}” is not in ${cityName}. Please pick an area in ${cityName}.`);
    return a;
  }
  if (!choice.suggestion) return null;
  if (!city) throw new ValidationError('Please choose the city first.');
  const same = await sameNameIn(tx, city, choice.suggestion);
  if (same) return same;
  const name = tidyName(choice.suggestion);
  return tx.area.create({ data: { city, name, slug: await freeSlug(tx, city, name), status: by === 'team' ? 'ACTIVE' : 'SUGGESTED' }, select: PICK });
}

/** Link a listing to an area (or none), keeping `vendors.area` as the area's name. */
export async function setVendorArea(tx: Tx, vendorId: string, area: { id: string; name: string } | null) {
  await tx.vendor.update({ where: { id: vendorId }, data: { areaId: area?.id ?? null, area: area?.name ?? null } });
}

/** After a version restore put back an area NAME: link the listing to the area with that name in its city, if there is one. */
export async function relinkVendorArea(tx: Tx, vendorId: string) {
  const v = await tx.vendor.findUnique({ where: { id: vendorId }, select: { city: true, area: true } });
  if (!v) return;
  const a = v.area ? await sameNameIn(tx, cityKey(v.city), v.area) : null;
  await tx.vendor.update({ where: { id: vendorId }, data: { areaId: a?.id ?? null, ...(a ? { area: a.name } : {}) } });
}

export const areaService = {
  /** The picker's list for a city: areas people can pick (approved ones). Small; the picker searches it as you type. */
  async pickable(cityName: string) {
    const city = cityKey(cityName);
    if (!city) return [];
    return prisma.area.findMany({ where: { city, status: 'ACTIVE' }, orderBy: { name: 'asc' }, select: { id: true, name: true, slug: true, aliases: true } });
  },

  /** The team's Areas screen for one city: every area with its listings, and the listings that have no area yet. */
  async forTeam(cityName: string) {
    const city = cityKey(cityName);
    if (!city) throw new ValidationError('Please choose a city.');
    const areas = await prisma.area.findMany({
      where: { city },
      orderBy: [{ status: 'asc' }, { name: 'asc' }],
      select: {
        ...PICK,
        mergedVendorIds: true,
        updatedAt: true,
        mergedInto: { select: { name: true } },
        vendors: { orderBy: { name: 'asc' }, select: { id: true, name: true, status: true, category: { select: { slug: true } } } },
      },
    });
    const cities = await prisma.vendor.findMany({ distinct: ['city'], select: { city: true } });
    const unset = (
      await prisma.vendor.findMany({
        where: { areaId: null, status: { not: 'ARCHIVED' } },
        orderBy: { name: 'asc' },
        select: { id: true, name: true, city: true, area: true, address: true, status: true, category: { select: { slug: true } } },
      })
    ).filter((v) => cityKey(v.city) === city);
    return {
      city,
      cities: [...new Set(cities.map((c) => tidyName(c.city)).filter(Boolean))].sort(),
      areas: areas.map((a) => ({
        id: a.id,
        name: a.name,
        slug: a.slug,
        aliases: a.aliases,
        status: a.status,
        hasOwnPage: hasOwnPage(a.city, a.slug),
        mergedInto: a.mergedInto?.name ?? null,
        mergedCount: a.mergedVendorIds.length,
        listings: a.vendors.map((v) => ({ id: v.id, name: v.name, status: v.status, isVenue: v.category.slug === 'venue' })),
        publishedVenues: a.vendors.filter((v) => v.status === 'PUBLISHED' && v.category.slug === 'venue').length,
      })),
      // "Area" typed before the list existed is shown, so the team can pick the right area for each listing.
      noArea: unset.map((v) => ({ id: v.id, name: v.name, oldArea: v.area ?? '', address: v.address, status: v.status, isVenue: v.category.slug === 'venue' })),
    };
  },

  /** The team adds an area. Refused when the city already has an area with that name or spelling. */
  async create(cityName: string, input: { name?: unknown; aliases?: unknown }) {
    const city = cityKey(cityName);
    if (!city) throw new ValidationError('Please choose a city.');
    const name = checkAreaName(input.name);
    if (!name.ok) throw new ValidationError(name.error);
    const aliases = cleanAliases(input.aliases, name.value);
    if (!aliases.ok) throw new ValidationError(aliases.error);
    return prisma.$transaction(async (tx) => {
      for (const n of [name.value, ...aliases.value]) {
        const same = await sameNameIn(tx, city, n);
        if (same) throw new ConflictError(`${cityName} already has “${same.name}”${same.name === n ? '' : ` (also written “${n}”)`}.`);
      }
      return tx.area.create({ data: { city, name: name.value, slug: await freeSlug(tx, city, name.value), aliases: aliases.value, status: 'ACTIVE' }, select: PICK });
    });
  },

  /** Rename, change the other spellings, or approve a suggestion. A rename renames it on every listing in it. */
  async update(id: string, input: { name?: unknown; aliases?: unknown; approve?: unknown }) {
    return prisma.$transaction(async (tx) => {
      const [locked] = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "areas" WHERE "id" = ${id} FOR UPDATE`;
      if (!locked) throw new NotFoundError('Area', id);
      const a = await tx.area.findUniqueOrThrow({ where: { id }, select: PICK });
      if (a.status === 'MERGED') throw new ConflictError('This area was merged. Undo the merge first.');
      let name = a.name;
      if (input.name !== undefined) {
        const n = checkAreaName(input.name);
        if (!n.ok) throw new ValidationError(n.error);
        if (n.value !== a.name && hasOwnPage(a.city, a.slug)) throw new ConflictError(`“${a.name}” has its own page, which finds its venues by this name, so it cannot be renamed. Add other spellings instead.`);
        name = n.value;
      }
      const aliases = input.aliases === undefined ? { ok: true as const, value: a.aliases } : cleanAliases(input.aliases, name);
      if (!aliases.ok) throw new ValidationError(aliases.error);
      for (const n of [name, ...aliases.value]) {
        const same = await sameNameIn(tx, a.city, n, a.id);
        if (same) throw new ConflictError(`“${n}” is already “${same.name}”. Use “Same as” to join the two.`);
      }
      const renamed = name !== a.name;
      const out = await tx.area.update({
        where: { id },
        data: {
          name,
          aliases: aliases.value,
          // A suggestion has no page yet, so its address may follow its name; an approved area keeps its address.
          ...(renamed && a.status === 'SUGGESTED' ? { slug: await freeSlug(tx, a.city, name, a.id) } : {}),
          ...(input.approve === true ? { status: 'ACTIVE' as const } : {}),
        },
        select: PICK,
      });
      if (renamed) await tx.vendor.updateMany({ where: { areaId: id }, data: { area: name } });
      return out;
    });
  },

  /** "Same as": this area is another area of the same city. Its listings move there; its names become that area's other spellings. */
  async merge(id: string, intoId: unknown) {
    if (typeof intoId !== 'string' || intoId === id) throw new ValidationError('Please pick the area it is the same as.');
    return prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "areas" WHERE "id" IN (${id}, ${intoId}) ORDER BY "id" FOR UPDATE`;
      if (locked.length !== 2) throw new NotFoundError('Area', locked.some((r) => r.id === id) ? intoId : id);
      const from = await tx.area.findUniqueOrThrow({ where: { id }, select: PICK });
      const into = await tx.area.findUniqueOrThrow({ where: { id: intoId }, select: PICK });
      if (from.status === 'MERGED' || into.status === 'MERGED') throw new ConflictError('One of these areas was already merged.');
      if (from.city !== into.city) throw new ValidationError('Both areas must be in the same city.');
      if (hasOwnPage(from.city, from.slug)) throw new ConflictError(`“${from.name}” has its own page, so it cannot be merged away. Merge the other area into it instead.`);
      const moved = await tx.vendor.findMany({ where: { areaId: id }, select: { id: true } });
      await tx.vendor.updateMany({ where: { areaId: id }, data: { areaId: into.id, area: into.name } });
      await tx.vendorApplication.updateMany({ where: { areaId: id }, data: { areaId: into.id } });
      const spellings = cleanAliases([...into.aliases, from.name, ...from.aliases], into.name);
      await tx.area.update({ where: { id: into.id }, data: { aliases: spellings.ok ? spellings.value : into.aliases } });
      await tx.area.update({ where: { id }, data: { status: 'MERGED', mergedIntoId: into.id, mergedVendorIds: moved.map((v) => v.id), statusBeforeMerge: from.status } });
      return { moved: moved.length, into: into.name };
    });
  },

  /** Undo "Same as": the area comes back as it was, with the listings that were moved (those still in the other area). */
  async undoMerge(id: string) {
    return prisma.$transaction(async (tx) => {
      const [locked] = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "areas" WHERE "id" = ${id} FOR UPDATE`;
      if (!locked) throw new NotFoundError('Area', id);
      const a = await tx.area.findUniqueOrThrow({ where: { id }, select: { ...PICK, mergedVendorIds: true, statusBeforeMerge: true } });
      if (a.status !== 'MERGED' || !a.mergedIntoId) throw new ConflictError('This area is not merged.');
      const into = await tx.area.findUnique({ where: { id: a.mergedIntoId }, select: PICK });
      if (into) {
        const back = await tx.vendor.updateMany({ where: { id: { in: a.mergedVendorIds }, areaId: into.id }, data: { areaId: a.id, area: a.name } });
        const mine = new Set([a.name, ...a.aliases].map((n) => slugify(n)));
        await tx.area.update({ where: { id: into.id }, data: { aliases: into.aliases.filter((x) => !mine.has(slugify(x))) } });
        await tx.area.update({ where: { id }, data: { status: a.statusBeforeMerge ?? 'SUGGESTED', mergedIntoId: null, mergedVendorIds: [], statusBeforeMerge: null } });
        return { movedBack: back.count };
      }
      await tx.area.update({ where: { id }, data: { status: a.statusBeforeMerge ?? 'SUGGESTED', mergedIntoId: null, mergedVendorIds: [], statusBeforeMerge: null } });
      return { movedBack: 0 };
    });
  },

  /** Remove an area nobody uses (a wrong suggestion, a mistake). One in use must be merged instead. */
  async remove(id: string) {
    return prisma.$transaction(async (tx) => {
      const [locked] = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "areas" WHERE "id" = ${id} FOR UPDATE`;
      if (!locked) throw new NotFoundError('Area', id);
      const a = await tx.area.findUniqueOrThrow({ where: { id }, select: PICK });
      if (hasOwnPage(a.city, a.slug)) throw new ConflictError(`“${a.name}” has its own page, so it cannot be removed.`);
      if (a.status === 'MERGED') throw new ConflictError('Undo the merge first, then remove it.');
      const used = await tx.vendor.count({ where: { areaId: id } });
      if (used) throw new ConflictError(`${used} listing${used === 1 ? ' is' : 's are'} in “${a.name}”. Use “Same as” to move them to the right area.`);
      const mergedHere = await tx.area.count({ where: { mergedIntoId: id } });
      if (mergedHere) throw new ConflictError(`Other areas were merged into “${a.name}”. Undo those first.`);
      await tx.vendorApplication.updateMany({ where: { areaId: id }, data: { areaId: null, areaSuggestion: a.name } });
      await tx.area.delete({ where: { id } });
      return { removed: a.name };
    });
  },

  /** Before a listing is saved: a picked area must be in the listing's city (a typed name is always for that city). */
  async checkForCity(choice: AreaChoice, cityName: unknown) {
    if (!choice.areaId) return;
    const city = cityKey(typeof cityName === 'string' ? cityName : '');
    const a = await prisma.area.findUnique({ where: { id: choice.areaId }, select: { name: true, city: true, status: true, mergedIntoId: true } });
    if (!a) throw new ValidationError('That area is no longer in the list. Please pick it again.');
    if (a.city !== city) throw new ValidationError(`“${a.name}” is not in ${String(cityName)}. Please pick an area in ${String(cityName)}.`);
  },

  /** The listing moved to another city without a new area: its old area no longer applies. */
  async dropIfOtherCity(vendorId: string) {
    const v = await prisma.vendor.findUnique({ where: { id: vendorId }, select: { city: true, areaRef: { select: { city: true } } } });
    if (v?.areaRef && v.areaRef.city !== cityKey(v.city)) await prisma.vendor.update({ where: { id: vendorId }, data: { areaId: null, area: null } });
  },

  /** The team sets one listing's area from the Areas screen (the same rules as the Vendors form). */
  async setForListing(vendorId: string, choice: AreaChoice) {
    return prisma.$transaction(async (tx) => {
      const v = await tx.vendor.findUnique({ where: { id: vendorId }, select: { id: true, city: true } });
      if (!v) throw new NotFoundError('Listing', vendorId);
      const a = await resolveAreaChoice(tx, v.city, choice, 'team');
      await setVendorArea(tx, v.id, a);
      return a;
    });
  },
};
