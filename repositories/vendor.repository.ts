import { LISTED } from '@/lib/listing/complete';
import { prisma } from '@/lib/prisma';
import { Prisma, type Vendor } from '@/generated/prisma/client';
import { withPrismaErrors } from '@/lib/errors';

type Tx = Prisma.TransactionClient;

// Includes packages/faqs by default — every current Mongo vendor read
// (list + detail) embeds these subdocuments, so callers get the same shape
// without having to remember to ask for the relation.
// categories (PR 3): every category the listing is found under, primary first — only what a page shows (never the admin's
// reason for going past the limit).
const withRelations = {
  packages: { where: { hidden: false } }, // a package the vendor hid is never read for a page (PR 8)
  faqs: true,
  categories: {
    select: {
      id: true, isPrimary: true, position: true, category: { select: { slug: true, name: true } },
      // Each category's own price and what it includes (PR 4) — published information, never a negotiated rate.
      priceType: true, priceUnit: true, priceFrom: true, priceTo: true, included: true, notIncluded: true, extraCharges: true, customQuotes: true,
      // The question section's answers (PR 6): turned into public lines by the serializer, which leaves out team-only answers.
      answers: true,
    },
    orderBy: [{ isPrimary: 'desc' }, { position: 'asc' }],
  },
} satisfies Prisma.VendorInclude;

export type VendorWithRelations = Prisma.VendorGetPayload<{ include: typeof withRelations }>;

export interface FindManyParams {
  where?: Prisma.VendorWhereInput;
  skip?: number;
  take?: number;
  orderBy?: Prisma.VendorOrderByWithRelationInput | Prisma.VendorOrderByWithRelationInput[];
}

export const vendorRepository = {
  async findById(id: string, tx: Tx | typeof prisma = prisma): Promise<VendorWithRelations | null> {
    return tx.vendor.findUnique({ where: { id }, include: withRelations });
  },

  async findBySlug(slug: string, tx: Tx | typeof prisma = prisma): Promise<VendorWithRelations | null> {
    return tx.vendor.findUnique({ where: { slug }, include: withRelations });
  },

  async slugExists(slug: string, tx: Tx | typeof prisma = prisma): Promise<boolean> {
    const row = await tx.vendor.findUnique({ where: { slug }, select: { id: true } });
    return row !== null;
  },

  async findMany(
    { where, skip, take, orderBy }: FindManyParams,
    tx: Tx | typeof prisma = prisma
  ): Promise<{ data: VendorWithRelations[]; total: number }> {
    const [data, total] = await Promise.all([
      tx.vendor.findMany({ where, skip, take, orderBy, include: withRelations }),
      tx.vendor.count({ where }),
    ]);
    return { data, total };
  },

  async create(data: Prisma.VendorCreateInput, tx: Tx | typeof prisma = prisma): Promise<Vendor> {
    return withPrismaErrors('Vendor', () => tx.vendor.create({ data }));
  },

  async update(id: string, data: Prisma.VendorUpdateInput, tx: Tx | typeof prisma = prisma): Promise<Vendor> {
    return withPrismaErrors('Vendor', () => tx.vendor.update({ where: { id }, data }));
  },

  async delete(id: string, tx: Tx | typeof prisma = prisma): Promise<Vendor> {
    return withPrismaErrors('Vendor', () => tx.vendor.delete({ where: { id } }));
  },

  async count(where?: Prisma.VendorWhereInput, tx: Tx | typeof prisma = prisma): Promise<number> {
    return tx.vendor.count({ where });
  },

  // Every published listing's city and categories (main and "also offers"), for the sitemap's per-category count (24 Dec 2026).
  async publishedCategoryRows(categorySlugs: string[]): Promise<{ vendorId: string; city: string; categorySlug: string }[]> {
    const rows = await prisma.vendorCategory.findMany({
      where: { vendor: LISTED, category: { slug: { in: categorySlugs } } },
      select: { vendorId: true, vendor: { select: { city: true } }, category: { select: { slug: true } } },
    });
    return rows.map((r) => ({ vendorId: r.vendorId, city: r.vendor.city, categorySlug: r.category.slug }));
  },
};
