import { prisma } from '@/lib/prisma';
import { recordVersion } from '@/services/profileVersionRecord';
import { NotFoundError, ValidationError } from '@/lib/errors';
import { checkCategorySelection } from '@/lib/vendorCategories/limits';
import { checkPackages, checkPricing, listingPriceCopy, type CategoryPackage, type PackageInput, type Pricing, type PricingInput } from '@/lib/vendorCategories/pricing';
import { isOwnUpload } from '@/lib/venue/profile';
import { Prisma } from '@/generated/prisma/client';
import { checkAnswers, type Answers } from '@/lib/vendorCategories/questions';

type Tx = Prisma.TransactionClient;

// Package photos: an upload in our own Cloudinary account (any of our folders), never an address the browser merely claims.
export const ownPackageImage = (url: string) => isOwnUpload(url, process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME ?? process.env.CLOUDINARY_CLOUD_NAME ?? '', 'shaadishopping');

const PRICING_SELECT = {
  id: true, categoryId: true, isPrimary: true, position: true,
  priceType: true, priceUnit: true, priceFrom: true, priceTo: true, included: true, notIncluded: true, extraCharges: true, customQuotes: true, answers: true,
  category: { select: { slug: true, name: true } },
  packages: {
    where: { hidden: false }, // hidden by the vendor (PR 8): kept by every save, shown again only by the vendor
    orderBy: [{ price: 'asc' }, { id: 'asc' }],
    select: { id: true, name: true, description: true, price: true, unit: true, features: true, notIncluded: true, extraCharges: true, conditions: true, image: true, isPopular: true, isPerPlate: true },
  },
} satisfies Prisma.VendorCategorySelect;

// Writes one category's checked price and packages. Packages are matched by id and changed in place, so a booking or catalogue
// item that points at a package keeps pointing at it; a removed package is deleted (bookings keep their own agreed price and
// lose only the link, as before). The primary category's price is copied onto the listing (priceMin / priceMax / priceUnit).
export async function writeCategoryPricing(
  tx: Tx,
  row: { id: string; vendorId: string; isPrimary: boolean },
  pricing: Pricing,
  packages: (CategoryPackage & { id?: string | null })[],
  answers?: Answers | null, // undefined = leave the answers as they are; null = clear them
) {
  await tx.vendorCategory.update({ where: { id: row.id }, data: { ...pricing, ...(answers !== undefined && { answers: answers ?? Prisma.DbNull }) } });
  const existing = await tx.vendorPackage.findMany({ where: { vendorId: row.vendorId, vendorCategoryId: row.id }, select: { id: true, hidden: true } });
  const mine = new Set(existing.map((p) => p.id));
  const keep = new Set(packages.map((p) => p.id).filter((id): id is string => Boolean(id && mine.has(id))));
  // A package the vendor hid (PR 8) is not on the forms that send this list, so leaving it off never deletes it.
  const gone = existing.filter((p) => !p.hidden && !keep.has(p.id)).map((p) => p.id);
  if (gone.length) await tx.vendorPackage.deleteMany({ where: { id: { in: gone } } });
  for (const p of packages) {
    const data = {
      name: p.name, description: p.description, price: p.price, unit: p.unit, isPerPlate: p.unit === 'PER_PLATE',
      features: p.included, notIncluded: p.notIncluded, extraCharges: p.extraCharges, conditions: p.conditions, image: p.image,
    };
    if (p.id && keep.has(p.id)) await tx.vendorPackage.update({ where: { id: p.id }, data });
    else await tx.vendorPackage.create({ data: { ...data, vendorId: row.vendorId, vendorCategoryId: row.id } });
  }
  if (row.isPrimary) {
    const copy = listingPriceCopy(pricing);
    if (copy) await tx.vendor.update({ where: { id: row.vendorId }, data: copy });
  }
}

// The categories a listing is found under (vendor registration plan, PR 3). The primary one is the listing's own category
// (Vendor.categoryId, changed on the Vendors form as before); the database keeps its row in step. This sets the "also offers"
// ones. An admin may go past the limit only with a reason, which is kept on each category row added past it.
export const vendorCategoryService = {
  async forListing(vendorId: string) {
    return prisma.vendorCategory.findMany({
      where: { vendorId },
      orderBy: [{ isPrimary: 'desc' }, { position: 'asc' }, { createdAt: 'asc' }],
      select: { id: true, categoryId: true, isPrimary: true, position: true, addedReason: true, addedByName: true, createdAt: true, category: { select: { slug: true, name: true } } },
    });
  },

  // Every category's price and packages, primary first — the admin's "Pricing" editor and the vendor's own view.
  async pricing(vendorId: string) {
    return prisma.vendorCategory.findMany({ where: { vendorId }, orderBy: [{ isPrimary: 'desc' }, { position: 'asc' }, { createdAt: 'asc' }], select: PRICING_SELECT });
  },

  // The team sets one category's price and packages (vendor edits after approval are reviewed: plan PR 8).
  async savePricing(vendorId: string, vendorCategoryId: string, input: { pricing: PricingInput; packages?: (PackageInput & { id?: string | null })[]; answers?: unknown }, actorId?: string | null) {
    return prisma.$transaction(async (tx) => {
      const [locked] = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "vendors" WHERE "id" = ${vendorId} FOR UPDATE`;
      if (!locked) throw new NotFoundError('Vendor', vendorId);
      const row = await tx.vendorCategory.findFirst({ where: { id: vendorCategoryId, vendorId }, select: { id: true, vendorId: true, isPrimary: true, category: { select: { slug: true, name: true } } } });
      if (!row) throw new NotFoundError('Category', vendorCategoryId);
      const pricing = checkPricing(row.category.slug, row.category.name, input.pricing);
      if (!pricing.ok) throw new ValidationError(pricing.error);
      const pkgs = checkPackages(row.category.slug, row.category.name, input.packages ?? [], ownPackageImage);
      if (!pkgs.ok) throw new ValidationError(pkgs.error);
      const answers = input.answers === undefined ? undefined : checkAnswers(row.category.slug, row.category.name, input.answers);
      if (answers && !answers.ok) throw new ValidationError(answers.error);
      const ids = (input.packages ?? []).filter((p) => p && (p.name ?? '').trim()).map((p) => p.id ?? null);
      await writeCategoryPricing(tx, row, pricing.value, pkgs.value.map((p, i) => ({ ...p, id: ids[i] })), answers?.ok ? answers.value : undefined);
      await recordVersion(tx, vendorId, { reason: `Prices edited by the team (${row.category.name})`, actorId: actorId ?? null });
      return tx.vendorCategory.findMany({ where: { vendorId }, orderBy: [{ isPrimary: 'desc' }, { position: 'asc' }, { createdAt: 'asc' }], select: PRICING_SELECT });
    });
  },

  async setAdditional(vendorId: string, input: { additional: string[]; reason?: string | null }, actorId: string | null) {
    return prisma.$transaction(async (tx) => {
      const [vendor] = await tx.$queryRaw<{ categoryId: string }[]>`SELECT "categoryId" FROM "vendors" WHERE "id" = ${vendorId} FOR UPDATE`;
      if (!vendor) throw new NotFoundError('Vendor', vendorId);
      const ids = [vendor.categoryId, ...input.additional];
      const known = new Set((await tx.category.findMany({ where: { id: { in: ids } }, select: { id: true } })).map((c) => c.id));
      const check = checkCategorySelection({ primary: vendor.categoryId, additional: input.additional }, known, { admin: true, reason: input.reason });
      if (!check.ok) throw new ValidationError(check.error);

      const current = await tx.vendorCategory.findMany({ where: { vendorId, isPrimary: false }, select: { categoryId: true } });
      const keep = new Set(check.additional);
      const remove = current.map((c) => c.categoryId).filter((c) => !keep.has(c));
      if (remove.length) await tx.vendorCategory.deleteMany({ where: { vendorId, isPrimary: false, categoryId: { in: remove } } });

      const have = new Set(current.map((c) => c.categoryId));
      const added = check.additional.filter((c) => !have.has(c));
      if (added.length) {
        const actor = actorId ? await tx.user.findUnique({ where: { id: actorId }, select: { name: true } }) : null;
        const by = actorId ? { addedById: actorId, addedByName: actor?.name?.trim() || 'Shaadi Shopping team' } : {};
        await tx.vendorCategory.createMany({
          data: added.map((categoryId) => ({ vendorId, categoryId, ...by, addedReason: check.overLimit ? check.reason : null })),
          skipDuplicates: true,
        });
      }
      // Order follows the admin's list.
      for (const [i, categoryId] of check.additional.entries()) {
        await tx.vendorCategory.updateMany({ where: { vendorId, categoryId, isPrimary: false }, data: { position: i + 1 } });
      }
      await recordVersion(tx, vendorId, { reason: 'Categories edited by the team', actorId });
      return tx.vendorCategory.findMany({
        where: { vendorId },
        orderBy: [{ isPrimary: 'desc' }, { position: 'asc' }],
        select: { id: true, categoryId: true, isPrimary: true, position: true, addedReason: true, addedByName: true, createdAt: true, category: { select: { slug: true, name: true } } },
      });
    });
  },
};
