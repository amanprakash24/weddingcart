import { invoiceRepository } from '@/repositories/invoice.repository';
import { prisma } from '@/lib/prisma';
import type { Prisma } from '@/generated/prisma/client';
import { legacyInvoiceSource, type LegacySource } from '@/lib/invoice/legacy';

// The old global Admin → Invoices screen — READ ONLY since PR #288 (6 Dec 2026). It lists the invoices that are not on a wedding
// ("standalone", weddingId: null): ones typed by hand on that screen before, and a booking's advance / balance before its wedding
// exists. Nothing here creates, edits or deletes an invoice; every record is shown exactly as stored (the old typed "paid" amount
// included — it is never turned into payment records). A wedding's invoices live in that wedding's Money section; an agreement's are
// made by the agreement (services/agreement.service.ts), extras by an approved change request (services/changeRequest.service.ts).
const STANDALONE: Prisma.InvoiceWhereInput = { weddingId: null };

async function sourcesFor(rows: { id: string; kind: string; quotationId: string | null; confirmationId: string | null; changeRequestId: string | null }[]) {
  const [quotes, confirmations, changes] = await Promise.all([
    prisma.quotation.findMany({ where: { id: { in: rows.map((r) => r.quotationId).filter((x): x is string => !!x) } }, select: { id: true, quotationNumber: true } }),
    prisma.confirmation.findMany({ where: { id: { in: rows.map((r) => r.confirmationId).filter((x): x is string => !!x) } }, select: { id: true, number: true } }),
    prisma.changeRequest.findMany({ where: { id: { in: rows.map((r) => r.changeRequestId).filter((x): x is string => !!x) } }, select: { id: true, number: true } }),
  ]);
  const map = new Map<string, LegacySource>();
  for (const r of rows) {
    map.set(
      r.id,
      legacyInvoiceSource({
        kind: r.kind,
        quotationNumber: quotes.find((q) => q.id === r.quotationId)?.quotationNumber ?? null,
        confirmationNumber: confirmations.find((c) => c.id === r.confirmationId)?.number ?? null,
        changeRequestNumber: changes.find((c) => c.id === r.changeRequestId)?.number ?? null,
      })
    );
  }
  return map;
}

export const invoiceService = {
  async list() {
    const { data, ...rest } = await invoiceRepository.findMany({ where: STANDALONE, orderBy: { createdAt: 'desc' } });
    const sources = await sourcesFor(data);
    return { ...rest, data: data.map((i) => ({ ...i, source: sources.get(i.id)! })) };
  },

  async getById(id: string) {
    const invoice = await invoiceRepository.findById(id);
    if (!invoice || invoice.weddingId) return null;
    const sources = await sourcesFor([invoice]);
    return { ...invoice, source: sources.get(invoice.id)! };
  },
};
