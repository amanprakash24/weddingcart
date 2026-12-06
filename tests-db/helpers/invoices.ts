import type { Prisma, PrismaClient } from '@/generated/prisma/client';

// Issued invoices can never be deleted (migration 20261206120000). Test clean-up only: the rule is lifted for this one transaction, as
// the table owner, and is back on before it commits — no other connection ever sees it off. Never use this outside tests-db.
export async function deleteTestInvoices(prisma: PrismaClient, where: Prisma.InvoiceWhereInput) {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe('ALTER TABLE "invoices" DISABLE TRIGGER "invoice_issued_frozen"');
    const result = await tx.invoice.deleteMany({ where });
    await tx.$executeRawUnsafe('ALTER TABLE "invoices" ENABLE TRIGGER "invoice_issued_frozen"');
    return result;
  });
}
