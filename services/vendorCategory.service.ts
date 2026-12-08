import { prisma } from '@/lib/prisma';
import { NotFoundError, ValidationError } from '@/lib/errors';
import { checkCategorySelection } from '@/lib/vendorCategories/limits';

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
      return tx.vendorCategory.findMany({
        where: { vendorId },
        orderBy: [{ isPrimary: 'desc' }, { position: 'asc' }],
        select: { id: true, categoryId: true, isPrimary: true, position: true, addedReason: true, addedByName: true, createdAt: true, category: { select: { slug: true, name: true } } },
      });
    });
  },
};
