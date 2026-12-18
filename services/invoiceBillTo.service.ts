import { auditAs } from '@/lib/finance/audit';
import { ActivityType } from '@/generated/prisma/enums';
import { prisma } from '@/lib/prisma';
import { NotFoundError, ValidationError } from '@/lib/errors';
import { checkBillTo, isIssuedTaxInvoice } from '@/lib/invoice/billTo';
import { isCancelled, CANCELLATION_SELECT } from '@/lib/invoice/cancellation';
import { activityLogRepository } from '@/repositories/activityLog.repository';

// Saving who a wedding's invoices are billed to (16 Dec 2026; rules in lib/invoice/billTo.ts). One save = one wedding record (every
// invoice made from now on) plus one correction record for each existing invoice the staff member ticked. All in one transaction:
// if any ticked invoice cannot be corrected, nothing is saved.

export interface SaveBillToInput {
  name?: unknown;
  phone?: unknown;
  email?: unknown;
  address?: unknown;
  gstin?: unknown;
  reason?: unknown;
  invoiceIds?: unknown; // existing invoices to correct too
}

export const invoiceBillToService = {
  async save(weddingId: string, input: SaveBillToInput, actorId: string | null) {
    const checked = checkBillTo(input);
    if (!checked.ok) throw new ValidationError(checked.error);
    const invoiceIds = Array.isArray(input.invoiceIds) ? [...new Set(input.invoiceIds.filter((x): x is string => typeof x === 'string' && x.length > 0))] : [];
    if (invoiceIds.length > 50) throw new ValidationError('Too many invoices in one go');
    if (invoiceIds.length > 0 && !checked.value.reason) throw new ValidationError('Say why the invoices already made are being corrected (it is kept on record)');

    return prisma.$transaction(async (tx) => {
      await auditAs(tx, actorId, checked.value.reason);
      const wedding = await tx.wedding.findUnique({ where: { id: weddingId }, select: { id: true, businessId: true } });
      if (!wedding) throw new NotFoundError('Wedding', weddingId);
      const invoices = invoiceIds.length
        ? await tx.invoice.findMany({ where: { id: { in: invoiceIds } }, include: { cancellation: CANCELLATION_SELECT } })
        : [];
      for (const id of invoiceIds) {
        const inv = invoices.find((i) => i.id === id);
        if (!inv || inv.weddingId !== weddingId) throw new NotFoundError('Invoice', id);
        if (isCancelled(inv)) throw new ValidationError(`Invoice ${inv.invoiceNumber} is cancelled — it is not corrected`);
        if (isIssuedTaxInvoice(inv)) {
          throw new ValidationError(`Invoice ${inv.invoiceNumber} is an issued tax invoice (GST): its buyer cannot be changed. Issue a credit note and a new invoice instead.`);
        }
      }
      const { reason, ...details } = checked.value;
      const base = { ...details, reason, weddingId, businessId: wedding.businessId, createdById: actorId };
      const record = await tx.invoiceBillTo.create({ data: { ...base, invoiceId: null } });
      for (const inv of invoices) await tx.invoiceBillTo.create({ data: { ...base, invoiceId: inv.id } });

      const corrected = invoices.map((i) => i.invoiceNumber).join(', ');
      await activityLogRepository.create(
        {
          type: ActivityType.NOTE,
          summary: `Invoices now billed to ${details.name}${corrected ? ` — also corrected on ${corrected}` : ''}${reason ? ` (${reason})` : ''}`,
          wedding: { connect: { id: weddingId } },
          performedBy: actorId ? { connect: { id: actorId } } : undefined,
        },
        tx
      );
      return { id: record.id, corrected: invoices.map((i) => i.invoiceNumber) };
    });
  },
};
