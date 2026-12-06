/// <reference types="bun-types" />
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { dbDescribe, loadApp, type App } from './helpers/app';
import { createFixtures, PLANTED_INVOICE_CLIENT, type Fixtures } from './helpers/fixtures';

// Master instruction §11–§13, D2 (6 Dec 2026, PR #288), on a real database:
//  - the old Invoices screen is a read-only list; its hand-typed invoices are kept exactly as stored;
//  - an agreement's advance / balance is fixed from the moment it is made — also before its wedding exists — and never deleted;
//  - any issued invoice is final; an additional invoice is final from creation; corrections are credit notes or cancellations;
//  - payments are never deleted with an invoice.
dbDescribe('Invoices are final; the old list is read-only (real database)', () => {
  let app: App;
  let fx: Fixtures;
  let inv: typeof import('@/services/invoice.service').invoiceService;
  let iw: typeof import('@/services/invoiceWorkflow.service').invoiceWorkflowService;
  let weddingId = '';
  let advanceId = '';
  let quotationId = '';
  let legacyId = '';
  const errorOf = async (p: Promise<unknown>) => (await p.then(() => null, (e: Error) => e)) as Error | null;
  let n = 0;
  // An old invoice as the retired screen left it: typed by hand, with a typed "paid" amount and no payment records.
  const planted = (status: 'DRAFT' | 'SENT', amountPaid = 0) =>
    app.prisma.invoice.create({
      data: {
        invoiceNumber: `INV-DBTEST-${Date.now()}-${++n}`,
        clientName: PLANTED_INVOICE_CLIENT,
        clientPhone: '9000000002',
        subtotal: 20000,
        total: 20000,
        amountPaid,
        status,
        items: { create: [{ description: 'DBTEST stage', amount: 15000 }, { description: 'DBTEST lights', amount: 5000 }] },
      },
    });

  beforeAll(async () => {
    app = await loadApp();
    fx = createFixtures(app);
    await fx.purge();
    inv = (await import('@/services/invoice.service')).invoiceService;
    iw = (await import('@/services/invoiceWorkflow.service')).invoiceWorkflowService;
    const c = await fx.consultation({ name: 'DBTEST frozen invoice', weddingDate: '2027-08-01', guestCount: 120 });
    const q = await fx.acceptedQuote(c.id, { items: [fx.line('Lawn', 60000)], advance: 15000 });
    quotationId = q.id;
    await app.quotationService.createBooking(q.id, {}, null); // the advance invoice is made here, as a draft
    advanceId = (await app.prisma.invoice.findFirstOrThrow({ where: { quotationId: q.id, kind: 'ADVANCE' } })).id;
    legacyId = (await planted('DRAFT', 8000)).id;
  });
  afterAll(async () => {
    if (fx) await fx.purge();
  });

  test('the old Invoices list is read-only: it shows a hand-typed draft as stored, typed paid amount included', async () => {
    expect(Object.keys(inv).sort()).toEqual(['getById', 'list']);
    const row = await inv.getById(legacyId);
    expect(row).toMatchObject({ status: 'DRAFT', amountPaid: 8000, total: 20000, source: { kind: 'LEGACY', label: 'Legacy invoice' } });
    expect(await app.prisma.payment.count({ where: { invoiceId: legacyId } })).toBe(0); // never turned into payment records
  });

  test("a booking's advance before its wedding exists: listed read-only with its source, fixed even as a draft", async () => {
    const listed = (await inv.list()).data.find((i) => i.id === advanceId);
    expect(listed?.source).toMatchObject({ kind: 'AGREEMENT' });
    expect(listed?.source.label).toContain('Booking advance from quotation');
    const adv = await app.prisma.invoice.findUniqueOrThrow({ where: { id: advanceId }, include: { items: true } });
    expect(adv).toMatchObject({ status: 'DRAFT', weddingId: null });
    expect((await errorOf(app.prisma.invoice.update({ where: { id: advanceId }, data: { total: adv.total + 1 } })))?.message).toContain('can never be changed');
    expect((await errorOf(app.prisma.invoice.delete({ where: { id: advanceId } })))?.message).toContain('never be deleted');
    if (adv.items[0]) {
      expect((await errorOf(app.prisma.invoiceItem.update({ where: { id: adv.items[0].id }, data: { amount: 1 } })))?.message).toContain('lines can never be changed');
    }
    expect((await errorOf(app.prisma.invoiceItem.create({ data: { invoiceId: advanceId, description: 'DBTEST sneaky', amount: 1 } })))?.message).toContain('lines can never be changed');
  });

  test('an issued invoice is final: the database refuses every change to what it says, and deleting it', async () => {
    const d = await planted('SENT');
    expect(d.issuedAt).toBeInstanceOf(Date); // the database stamps the moment it was issued
    expect((await errorOf(app.prisma.invoice.update({ where: { id: d.id }, data: { total: 1 } })))?.message).toContain('can never be changed');
    expect((await errorOf(app.prisma.invoice.update({ where: { id: d.id }, data: { clientName: 'Someone else' } })))?.message).toContain('can never be changed');
    expect((await errorOf(app.prisma.invoice.update({ where: { id: d.id }, data: { invoiceNumber: 'INV-FAKE' } })))?.message).toContain('can never be changed');
    expect((await errorOf(app.prisma.invoice.update({ where: { id: d.id }, data: { status: 'DRAFT', issuedAt: null } })))?.message).toContain('issued');
    expect((await errorOf(app.prisma.invoice.update({ where: { id: d.id }, data: { issuedAt: new Date('2020-01-01') } })))?.message).toContain('issue date');
    expect((await errorOf(app.prisma.invoice.delete({ where: { id: d.id } })))?.message).toContain('never be deleted');
    const line = await app.prisma.invoiceItem.findFirstOrThrow({ where: { invoiceId: d.id } });
    expect((await errorOf(app.prisma.invoiceItem.update({ where: { id: line.id }, data: { amount: 1 } })))?.message).toContain('lines can never be changed');
    expect((await errorOf(app.prisma.invoiceItem.delete({ where: { id: line.id } })))?.message).toContain('lines can never be changed');
    expect((await errorOf(app.prisma.invoiceItem.create({ data: { invoiceId: d.id, description: 'DBTEST extra', amount: 1 } })))?.message).toContain('lines can never be changed');
    const after = await app.prisma.invoice.findUniqueOrThrow({ where: { id: d.id }, include: { items: true } });
    expect(after).toMatchObject({ total: 20000, clientName: PLANTED_INVOICE_CLIENT, status: 'SENT' });
    expect(after.items.map((i) => i.amount).sort((a, b) => a - b)).toEqual([5000, 15000]);
  });

  test('the confirmation payment still goes through: it issues the advance and links it to the new wedding, figures untouched', async () => {
    const before = await app.prisma.invoice.findUniqueOrThrow({ where: { id: advanceId } });
    const money = await app.agreement.loadAgreementMoney(quotationId);
    await app.commercialFlow.recordPaymentForQuotation(quotationId, { amount: money.confirmationAmount, method: 'UPI' }, null);
    const after = await app.prisma.invoice.findUniqueOrThrow({ where: { id: advanceId } });
    expect(after.weddingId).not.toBeNull();
    weddingId = after.weddingId!;
    expect(after).toMatchObject({ total: before.total, subtotal: before.subtotal, invoiceNumber: before.invoiceNumber });
    expect(after.status).not.toBe('DRAFT');
    expect((await errorOf(app.prisma.invoice.update({ where: { id: advanceId }, data: { weddingId: null } })))?.message).toContain('cannot be moved');
    // now on its wedding, it leaves the old list
    expect((await inv.list()).data.some((i) => i.id === advanceId)).toBe(false);
  });

  test('payments are never deleted with an invoice: the database refuses the delete', async () => {
    const payments = await app.prisma.payment.count({ where: { invoiceId: advanceId } });
    expect(payments).toBeGreaterThan(0);
    expect(await errorOf(app.prisma.$executeRawUnsafe(`DELETE FROM "invoices" WHERE "id" = '${advanceId}'`))).not.toBeNull();
    expect(await app.prisma.payment.count({ where: { invoiceId: advanceId } })).toBe(payments);
    // nor by emptying the tables: TRUNCATE is refused on every money table (row rules do not fire on it)
    for (const table of ['invoices', 'invoice_items', 'payments', 'payment_links', 'credit_notes', 'change_requests', 'change_request_approvals', 'invoice_cancellations']) {
      expect((await errorOf(app.prisma.$executeRawUnsafe(`TRUNCATE "${table}" CASCADE`)))?.message).toContain('TRUNCATE refused');
    }
    expect(await app.prisma.payment.count({ where: { invoiceId: advanceId } })).toBe(payments);
  });

  test('an additional invoice is final from creation; corrections are a credit note; the agreement invoice never changes', async () => {
    const before = await app.prisma.invoice.findUniqueOrThrow({ where: { id: advanceId } });
    const { invoice: extra } = await fx.additionalInvoice(weddingId, [{ description: 'DBTEST extra chairs', rate: 300, quantity: 10 }]);
    expect(extra).toMatchObject({ kind: 'ADDITIONAL', status: 'SENT', total: 3000, weddingId });
    expect(extra.issuedAt).toBeInstanceOf(Date);
    expect((await errorOf(app.prisma.invoice.update({ where: { id: extra.id }, data: { total: 1 } })))?.message).toContain('can never be changed');
    expect((await errorOf(app.prisma.invoiceItem.create({ data: { invoiceId: extra.id, description: 'DBTEST later line', amount: 1 } })))?.message).toContain('lines can never be changed');
    const { creditNote } = await iw.issueCreditNote(weddingId, extra.id, { amount: 1000, reason: 'DBTEST fewer chairs' }, null);
    expect(creditNote.amount).toBe(1000);
    expect(await app.prisma.invoice.findUniqueOrThrow({ where: { id: extra.id } })).toMatchObject({ total: 3000, creditedAmount: 1000, status: 'SENT' });
    expect(await app.prisma.invoice.findUniqueOrThrow({ where: { id: advanceId } })).toMatchObject({ total: before.total, subtotal: before.subtotal, invoiceNumber: before.invoiceNumber, status: before.status });
  });

  test('a manual wedding invoice can no longer be made', async () => {
    const route = await import('@/app/api/weddings/[id]/invoices/route');
    expect((await route.POST()).status).toBe(410);
  });
});
