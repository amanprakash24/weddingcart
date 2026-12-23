// Changing a listing's web address, keeping the old one forwarding (24 Dec 2026). The old address is saved in
// vendor_slug_redirects in the same transaction as the change, so there is never a moment when the old link is dead.
import { prisma } from '@/lib/prisma';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { checkSlug } from '@/lib/listing/slug';

export interface SlugActor {
  id?: string | null;
  name?: string | null;
}

export const vendorSlugService = {
  async change(vendorId: string, input: unknown, actor: SlugActor): Promise<{ slug: string; previous: string; changed: boolean }> {
    const check = checkSlug(input);
    if (!check.ok) throw new ValidationError(check.error);
    const slug = check.slug;
    return prisma.$transaction(async (tx) => {
      const vendor = await tx.vendor.findUnique({ where: { id: vendorId }, select: { id: true, slug: true } });
      if (!vendor) throw new NotFoundError('Vendor', vendorId);
      if (vendor.slug === slug) return { slug, previous: vendor.slug, changed: false };

      const owner = await tx.vendor.findUnique({ where: { slug }, select: { id: true } });
      if (owner) throw new ConflictError('Another listing already uses this web address. Choose a different one.');
      const redirect = await tx.vendorSlugRedirect.findUnique({ where: { oldSlug: slug }, select: { id: true, vendorId: true } });
      if (redirect && redirect.vendorId !== vendor.id) {
        throw new ConflictError('This web address used to belong to another listing and still forwards there. Choose a different one.');
      }
      // Taking back one of its own old addresses: it stops forwarding and becomes the address again.
      if (redirect) await tx.vendorSlugRedirect.delete({ where: { id: redirect.id } });

      await tx.vendorSlugRedirect.create({
        data: { oldSlug: vendor.slug, vendorId: vendor.id, changedById: actor.id ?? null, changedBy: actor.name ?? null },
      });
      await tx.vendor.update({ where: { id: vendor.id }, data: { slug } });
      return { slug, previous: vendor.slug, changed: true };
    });
  },

  // An old address → the listing's current address and category, or null. Never throws: a failed lookup is just a 404.
  async resolveOld(oldSlug: string): Promise<{ slug: string; category: string | null; published: boolean } | null> {
    try {
      const row = await prisma.vendorSlugRedirect.findUnique({
        where: { oldSlug },
        select: { vendor: { select: { slug: true, status: true, category: { select: { slug: true } } } } },
      });
      if (!row) return null;
      return { slug: row.vendor.slug, category: row.vendor.category.slug, published: row.vendor.status === 'PUBLISHED' };
    } catch (err) {
      console.error(`Old web address lookup failed for ${oldSlug}:`, err);
      return null;
    }
  },

  async listOld(vendorId: string): Promise<{ oldSlug: string; changedBy: string | null; createdAt: Date }[]> {
    return prisma.vendorSlugRedirect.findMany({ where: { vendorId }, select: { oldSlug: true, changedBy: true, createdAt: true }, orderBy: { createdAt: 'desc' } });
  },
};
