import { prisma } from '@/lib/prisma';
import { Prisma } from '@/generated/prisma/client';
import { withPrismaErrors } from '@/lib/errors';

type Tx = Prisma.TransactionClient;

// Every read includes the line items in their saved order — a quotation is never
// meaningful without them.
const withItems = {
  // Each line's vendor — only its name and category, so staff see who a line is for (the quote editor and card).
  items: { orderBy: { sortOrder: 'asc' }, include: { vendor: { select: { id: true, name: true, city: true, category: { select: { name: true } } } } } },
  // The Booking created from this quotation, if any (Booking.quotationId is unique).
  booking: { select: { id: true, status: true } },
  // The advance invoice created automatically when the booking/lead converted to a wedding, if any.
  advanceInvoice: { select: { id: true, invoiceNumber: true, status: true } },
} satisfies Prisma.QuotationInclude;
export type QuotationWithItems = Prisma.QuotationGetPayload<{ include: typeof withItems }>;

export const quotationRepository = {
  async findById(id: string, tx: Tx | typeof prisma = prisma): Promise<QuotationWithItems | null> {
    return tx.quotation.findUnique({ where: { id }, include: withItems });
  },

  // The proposal page's only lookup: by the SHA-256 of the link token (unique indexes), never by id or number — the quotation's
  // newest link, or one the couple were given earlier and that was kept when another was made (a shared link never stops working).
  async findByCustomerTokenHash(hash: string, tx: Tx | typeof prisma = prisma): Promise<QuotationWithItems | null> {
    return (
      (await tx.quotation.findUnique({ where: { customerTokenHash: hash }, include: withItems })) ??
      (await tx.quotation.findFirst({ where: { earlierLinks: { some: { tokenHash: hash } } }, include: withItems }))
    );
  },

  async findMany(
    where: Prisma.QuotationWhereInput,
    tx: Tx | typeof prisma = prisma
  ): Promise<QuotationWithItems[]> {
    return tx.quotation.findMany({ where, include: withItems, orderBy: [{ createdAt: 'desc' }] });
  },

  async findFirst(
    where: Prisma.QuotationWhereInput,
    tx: Tx | typeof prisma = prisma
  ): Promise<QuotationWithItems | null> {
    return tx.quotation.findFirst({ where, include: withItems, orderBy: [{ createdAt: 'desc' }] });
  },

  async count(where: Prisma.QuotationWhereInput, tx: Tx | typeof prisma = prisma): Promise<number> {
    return tx.quotation.count({ where });
  },

  // Highest number in a QTN-YYYYMM- bucket — the input to lib/numbering.ts.
  async findLastNumber(bucket: string, tx: Tx | typeof prisma = prisma): Promise<string | null> {
    const last = await tx.quotation.findFirst({
      where: { quotationNumber: { startsWith: bucket } },
      orderBy: { quotationNumber: 'desc' },
      select: { quotationNumber: true },
    });
    return last?.quotationNumber ?? null;
  },

  async create(data: Prisma.QuotationCreateInput, tx: Tx | typeof prisma = prisma): Promise<QuotationWithItems> {
    return withPrismaErrors('Quotation', () => tx.quotation.create({ data, include: withItems }));
  },

  async update(
    id: string,
    data: Prisma.QuotationUpdateInput,
    tx: Tx | typeof prisma = prisma
  ): Promise<QuotationWithItems> {
    return withPrismaErrors('Quotation', () => tx.quotation.update({ where: { id }, data, include: withItems }));
  },

  async delete(id: string, tx: Tx | typeof prisma = prisma) {
    return withPrismaErrors('Quotation', () => tx.quotation.delete({ where: { id } }));
  },
};
