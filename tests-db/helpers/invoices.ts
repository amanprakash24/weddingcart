import type { Prisma, PrismaClient } from '@/generated/prisma/client';

// Issued invoices, their cancellations and change requests can never be deleted, and an invoice's payments / payment links / credit
// notes block deleting it (migration 20261214100000_invoice_lifecycle). Test clean-up only: the rules are lifted for this one
// transaction, as the table owner, and are back on before it commits — no other connection ever sees them off. Never use this outside
// tests-db.
const LIFTED: [table: string, trigger: string][] = [
  ['invoices', 'invoice_lifecycle_rules'],
  ['invoice_items', 'invoice_items_rules'],
  ['invoice_cancellations', 'invoice_cancellation_rules'],
  ['invoice_bill_to', 'invoice_bill_to_rules'],
  ['change_requests', 'change_request_rules'],
  ['change_request_approvals', 'change_request_approval_rules'],
];

export async function deleteTestInvoices(prisma: PrismaClient, where: Prisma.InvoiceWhereInput, changeRequests?: Prisma.ChangeRequestWhereInput) {
  return prisma.$transaction(async (tx) => {
    for (const [t, g] of LIFTED) await tx.$executeRawUnsafe(`ALTER TABLE "${t}" DISABLE TRIGGER "${g}"`);
    const ids = (await tx.invoice.findMany({ where, select: { id: true } })).map((i) => i.id);
    const crWhere: Prisma.ChangeRequestWhereInput = { OR: [{ invoice: { id: { in: ids } } }, ...(changeRequests ? [changeRequests] : [])] };
    const crIds = (await tx.changeRequest.findMany({ where: crWhere, select: { id: true } })).map((c) => c.id);
    await tx.payment.deleteMany({ where: { invoiceId: { in: ids } } });
    await tx.paymentLink.deleteMany({ where: { invoiceId: { in: ids } } });
    await tx.creditNote.deleteMany({ where: { invoiceId: { in: ids } } });
    await tx.invoiceCancellation.deleteMany({ where: { invoiceId: { in: ids } } });
    await tx.invoiceBillTo.deleteMany({ where: { OR: [{ invoiceId: { in: ids } }, { wedding: { invoices: { some: { id: { in: ids } } } } }] } });
    const result = await tx.invoice.deleteMany({ where: { id: { in: ids } } });
    await tx.changeRequestApproval.deleteMany({ where: { changeRequestId: { in: crIds } } });
    await tx.changeRequest.deleteMany({ where: { id: { in: crIds } } });
    for (const [t, g] of LIFTED) await tx.$executeRawUnsafe(`ALTER TABLE "${t}" ENABLE TRIGGER "${g}"`);
    return result;
  });
}
