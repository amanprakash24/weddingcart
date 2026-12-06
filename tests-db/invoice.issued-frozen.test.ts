/// <reference types="bun-types" />
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { dbDescribe, loadApp, type App } from './helpers/app';
import { createFixtures, PLANTED_INVOICE_CLIENT, type Fixtures } from './helpers/fixtures';

// Master instruction §12 + decision D2 (6 Dec 2026): an issued invoice is final. Nobody — the founder through the old invoice editor,
// any service, or a direct database write — can change what it says or delete it. Corrections go through a credit note.
dbDescribe('Issued invoices are final (real database)', () => {
  let app: App;
  let fx: Fixtures;
  let inv: typeof import('@/services/invoice.service').invoiceService;
  let iw: typeof import('@/services/invoiceWorkflow.service').invoiceWorkflowService;
  let weddingId = '';
  let advanceId = '';
  let quotationId = '';
  const errorOf = async (p: Promise<unknown>) => (await p.then(() => null, (e: Error) => e)) as Error | null;
  const standalone = () =>
    inv.create({
      clientName: PLANTED_INVOICE_CLIENT,
      clientPhone: '9000000002',
      subtotal: 20000,
      total: 20000,
      items: [{ description: 'DBTEST stage', amount: 15000 }, { description: 'DBTEST lights', amount: 5000 }],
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
  });
  afterAll(async () => {
    if (fx) await fx.purge();
  });

  test('a draft stays open: it can be edited, its lines replaced, and deleted', async () => {
    const d = await standalone();
    const edited = await inv.update(d.id, { total: 21000, subtotal: 21000, notes: 'DBTEST changed' }, [{ description: 'DBTEST stage', amount: 21000 }]);
    expect(edited).toMatchObject({ total: 21000, notes: 'DBTEST changed', status: 'DRAFT', issuedAt: null });
    expect(edited?.items).toHaveLength(1);
    await inv.delete(d.id);
    expect(await app.prisma.invoice.findUnique({ where: { id: d.id } })).toBeNull();
  });

  test('issuing locks it: the old editor refuses changes and delete, and so does the database', async () => {
    const d = await standalone();
    const sent = await inv.update(d.id, { status: 'SENT' });
    expect(sent?.issuedAt).toBeInstanceOf(Date); // the database stamps the moment it was issued

    expect((await errorOf(inv.update(d.id, { total: 1 })))?.message).toContain('can never be changed');
    expect((await errorOf(inv.update(d.id, { notes: 'x' })))?.message).toContain('can never be changed');
    expect((await errorOf(inv.update(d.id, {}, [{ description: 'DBTEST sneaky', amount: 1 }])))?.message).toContain('can never be changed');
    expect((await errorOf(inv.update(d.id, { status: 'DRAFT' })))?.message).toContain('cannot go back to draft');
    expect((await errorOf(inv.delete(d.id)))?.message).toContain('never be deleted');

    // Straight to the database, past every app check.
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

  test('money received still moves on an issued invoice, forward only', async () => {
    const d = await standalone();
    await inv.update(d.id, { status: 'SENT' });
    expect(await inv.update(d.id, { amountPaid: 5000 })).toMatchObject({ amountPaid: 5000, total: 20000 });
    expect(await inv.update(d.id, { amountPaid: 20000, status: 'PAID' })).toMatchObject({ status: 'PAID', total: 20000 });
  });

  test('an invoice made from an accepted quotation is fixed from the start, even as a draft', async () => {
    const adv = await app.prisma.invoice.findUniqueOrThrow({ where: { id: advanceId }, include: { items: true } });
    expect(adv.status).toBe('DRAFT');
    expect((await errorOf(app.prisma.invoice.update({ where: { id: advanceId }, data: { total: adv.total + 1 } })))?.message).toContain('can never be changed');
    expect((await errorOf(app.prisma.invoice.delete({ where: { id: advanceId } })))?.message).toContain('never be deleted');
    if (adv.items[0]) {
      expect((await errorOf(app.prisma.invoiceItem.update({ where: { id: adv.items[0].id }, data: { amount: 1 } })))?.message).toContain('lines can never be changed');
    }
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
  });

  test('corrections still work the proper way: payment, issue, credit note — the invoice itself never changes', async () => {
    const before = await app.prisma.invoice.findUniqueOrThrow({ where: { id: advanceId } });
    const ws = (await import('@/services/weddingWorkspace.service')).weddingWorkspaceService;
    const extra = (await ws.createInvoice(weddingId, { clientName: 'DBTEST couple', clientPhone: '9000000003', gstEnabled: false, gstAmount: 0, discount: 0, items: [{ description: 'DBTEST extra chairs', amount: 3000, quantity: 1 }] }, null));
    await iw.issueInvoice(weddingId, extra.id, null);
    const { creditNote } = await iw.issueCreditNote(weddingId, extra.id, { amount: 1000, reason: 'DBTEST fewer chairs' }, null);
    expect(creditNote.amount).toBe(1000);
    const credited = await app.prisma.invoice.findUniqueOrThrow({ where: { id: extra.id } });
    expect(credited).toMatchObject({ total: 3000, creditedAmount: 1000, status: 'SENT' });
    const advance = await app.prisma.invoice.findUniqueOrThrow({ where: { id: advanceId } });
    expect(advance).toMatchObject({ total: before.total, subtotal: before.subtotal, invoiceNumber: before.invoiceNumber });
  });
});
