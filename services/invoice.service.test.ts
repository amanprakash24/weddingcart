/// <reference types="bun-types" />
import { describe, test, expect, mock } from 'bun:test';

// The old global Invoices screen is read-only since PR #288 (6 Dec 2026). The service only reads: the invoices not on a wedding,
// each labelled with where it came from, exactly as stored (a typed "paid" amount included). `@/lib/prisma` is mocked wholesale.
function fakeInvoice(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    id: 'inv-1', weddingId: null, invoiceNumber: 'INV-001', clientName: 'Test Client', clientPhone: '9999999999', kind: 'OTHER', status: 'DRAFT',
    subtotal: 1000, discount: 0, gstEnabled: false, gstAmount: 0, total: 1000, amountPaid: 400, quotationId: null, confirmationId: null, changeRequestId: null,
    createdAt: new Date(), updatedAt: new Date(), items: [], payments: [], paymentLinks: [], creditNotes: [], cancellation: null,
    ...overrides,
  };
}

const legacy = fakeInvoice();
const advance = fakeInvoice({ id: 'inv-2', invoiceNumber: 'INV-002', kind: 'ADVANCE', quotationId: 'q1', amountPaid: 0 });
const onWedding = fakeInvoice({ id: 'inv-3', weddingId: 'w1' });
const findMany = mock(async (args: { where: { weddingId?: null } }) => [legacy, advance].filter(() => args.where.weddingId === null));
const prismaMock = {
  invoice: { findMany, count: mock(async () => 2), findUnique: mock(async (a: { where: { id: string } }) => [legacy, advance, onWedding].find((i) => i.id === a.where.id) ?? null) },
  quotation: { findMany: mock(async () => [{ id: 'q1', quotationNumber: 'QTN-1' }]) },
  confirmation: { findMany: mock(async () => []) },
  changeRequest: { findMany: mock(async () => []) },
};
mock.module('@/lib/prisma', () => ({ prisma: prismaMock }));
const { invoiceService } = await import('./invoice.service');

describe('invoiceService — the read-only Invoices list', () => {
  test('lists only invoices not on a wedding, each with its source', async () => {
    const { data } = await invoiceService.list();
    expect(findMany.mock.calls[0][0].where).toEqual({ weddingId: null });
    expect(data.map((i) => [i.invoiceNumber, i.source.kind, i.source.label])).toEqual([
      ['INV-001', 'LEGACY', 'Legacy invoice'],
      ['INV-002', 'AGREEMENT', 'Booking advance from quotation QTN-1'],
    ]);
  });

  test('a typed paid amount is shown exactly as stored', async () => {
    const { data } = await invoiceService.list();
    expect(data[0]).toMatchObject({ amountPaid: 400, total: 1000, status: 'DRAFT' });
  });

  test("a wedding's invoice is not shown here", async () => {
    expect(await invoiceService.getById('inv-3')).toBeNull();
    expect((await invoiceService.getById('inv-2'))?.source.kind).toBe('AGREEMENT');
  });

  test('nothing can be created, edited or deleted through it', () => {
    expect(Object.keys(invoiceService).sort()).toEqual(['getById', 'list']);
  });
});
